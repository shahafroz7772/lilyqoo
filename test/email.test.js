import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { createMailer } from '../server/mailer.js';

const url = process.env.TEST_DATABASE_URL;
const opts = { skip: !url && 'set TEST_DATABASE_URL to a disposable Postgres database' };

let db, server, base, mailer;
const APP_URL = 'https://www.lilyqoo.test';

function client() {
  let cookie = '';
  const call = async (path, { json, method = json ? 'POST' : 'GET', headers = {} } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(json ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: json ? JSON.stringify(json) : undefined
    });
    const set = res.headers.getSetCookie().find((c) => c.startsWith('lq_session='));
    if (set) cookie = set.split(';')[0];
    return res;
  };
  return { call, post: (p, json = {}) => call(p, { json }), get: (p) => call(p) };
}

// The newest email to an address, and the token in its link.
function lastMailTo(email) {
  const msg = mailer.outbox.filter((m) => m.to === email).at(-1);
  const link = msg?.text.match(/https:\/\/\S+\?token=([\w-]+)/);
  return msg && { ...msg, link: link?.[0], token: link?.[1] };
}
const settle = () => new Promise((r) => setTimeout(r, 50)); // background sends

const listing = { title: 'Lamp', price: 5, category: 'Household', college: 'GMU', description: 'Bright.' };

before(async () => {
  if (!url) return;
  db = createDb(url);
  await db.pool.query('DROP TABLE IF EXISTS email_tokens, flags, images, sessions, listings, users, schema_migrations CASCADE');
  await db.migrate();
  mailer = createMailer({ log: () => {} });
  server = createApp(db, { mailer, appUrl: APP_URL, requireVerified: true, authPerWindow: 100, emailsPerHour: 100 }).listen(0);
  base = `http://localhost:${server.address().port}`;
});
after(async () => { server?.close(); await db?.close(); });

test('signup emails a confirmation link; posting waits for it', opts, async () => {
  const c = client();
  const res = await c.post('/api/auth/signup', { email: 'kai@test.edu', name: 'Kai', password: 'kai-password' });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).verificationSent, true);

  const me = await (await c.get('/api/auth/me')).json();
  assert.equal(me.user.emailVerified, false);
  assert.equal(me.verificationRequired, true);

  const mail = lastMailTo('kai@test.edu');
  assert.equal(mail.subject, 'Confirm your email for lilyqoo');
  assert.ok(mail.link.startsWith(`${APP_URL}/verify?token=`), 'link uses APP_URL');
  assert.match(mail.html, /Confirm my email/);

  const blocked = await c.post('/api/listings', listing);
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).code, 'unverified');

  assert.equal((await client().post('/api/auth/verify', { token: 'nope' })).status, 400);
  const ok = await client().post('/api/auth/verify', { token: mail.token }); // works from any browser
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).user.emailVerified, true);
  assert.equal((await client().post('/api/auth/verify', { token: mail.token })).status, 400, 'single use');

  assert.equal((await c.post('/api/listings', listing)).status, 201);
});

test('resending replaces the old link and is throttled', opts, async () => {
  const c = client();
  await c.post('/api/auth/signup', { email: 'lee@test.edu', name: 'Lee', password: 'lee-password' });
  const first = lastMailTo('lee@test.edu');
  assert.equal((await c.post('/api/auth/resend-verification')).status, 429, 'too soon');
  await db.pool.query(`UPDATE email_tokens SET created_at = now() - interval '2 minutes'`);
  assert.equal((await c.post('/api/auth/resend-verification')).status, 204);
  const second = lastMailTo('lee@test.edu');
  assert.notEqual(first.token, second.token);
  assert.equal((await client().post('/api/auth/verify', { token: first.token })).status, 400, 'old link retired');
  assert.equal((await client().post('/api/auth/verify', { token: second.token })).status, 200);
  assert.equal((await client().post('/api/auth/resend-verification')).status, 401);
});

test('expired links are rejected', opts, async () => {
  const c = client();
  await c.post('/api/auth/signup', { email: 'max@test.edu', name: 'Max', password: 'max-password' });
  await db.pool.query(`UPDATE email_tokens SET expires_at = now() - interval '1 second'`);
  assert.equal((await client().post('/api/auth/verify', { token: lastMailTo('max@test.edu').token })).status, 400);
});

test('forgot password never reveals whether an account exists', opts, async () => {
  const before = mailer.outbox.length;
  const unknown = await client().post('/api/auth/forgot', { email: 'ghost@test.edu' });
  assert.equal(unknown.status, 204);
  await settle();
  assert.equal(mailer.outbox.length, before);

  const known = await client().post('/api/auth/forgot', { email: 'KAI@test.edu' });
  assert.equal(known.status, 204);
  await settle();
  const mail = lastMailTo('kai@test.edu');
  assert.equal(mail.subject, 'Reset your lilyqoo password');
  assert.ok(mail.link.startsWith(`${APP_URL}/reset?token=`));

  await client().post('/api/auth/forgot', { email: 'kai@test.edu' }); // within a minute: no second email
  await settle();
  assert.equal(lastMailTo('kai@test.edu').token, mail.token);
});

test('reset sets the password, signs out other devices, and logs you in', opts, async () => {
  const other = client();
  assert.equal((await other.post('/api/auth/login', { email: 'kai@test.edu', password: 'kai-password' })).status, 200);
  const { token } = lastMailTo('kai@test.edu');

  const weak = await client().post('/api/auth/reset', { token, password: 'short' });
  assert.equal(weak.status, 422);

  const c = client();
  const res = await c.post('/api/auth/reset', { token, password: 'brand-new-pass' });
  assert.equal(res.status, 200);
  assert.equal((await (await c.get('/api/auth/me')).json()).user.email, 'kai@test.edu');
  assert.equal((await (await other.get('/api/auth/me')).json()).user, null, 'old sessions end');
  await settle();
  assert.equal(lastMailTo('kai@test.edu').subject, 'Your lilyqoo password was changed');

  assert.equal((await client().post('/api/auth/reset', { token, password: 'another-pass' })).status, 400, 'single use');
  assert.equal((await client().post('/api/auth/login', { email: 'kai@test.edu', password: 'kai-password' })).status, 401);
  assert.equal((await client().post('/api/auth/login', { email: 'kai@test.edu', password: 'brand-new-pass' })).status, 200);
});

test('reset also confirms an unverified email', opts, async () => {
  const c = client();
  await c.post('/api/auth/signup', { email: 'ned@test.edu', name: 'Ned', password: 'ned-password' });
  await db.pool.query(`UPDATE email_tokens SET created_at = now() - interval '2 minutes'`);
  await client().post('/api/auth/forgot', { email: 'ned@test.edu' });
  await settle();
  const r = await client().post('/api/auth/reset', { token: lastMailTo('ned@test.edu').token, password: 'ned-new-pass' });
  assert.equal((await r.json()).user.emailVerified, true);
});

test('changing password needs the current one and keeps this session only', opts, async () => {
  const a = client();
  const b = client();
  await a.post('/api/auth/login', { email: 'kai@test.edu', password: 'brand-new-pass' });
  await b.post('/api/auth/login', { email: 'kai@test.edu', password: 'brand-new-pass' });

  const wrong = await a.post('/api/auth/password', { current: 'nope', password: 'next-password' });
  assert.equal(wrong.status, 401);
  assert.equal((await a.post('/api/auth/password', { current: 'brand-new-pass', password: 'tiny' })).status, 422);
  assert.equal((await a.post('/api/auth/password', { current: 'brand-new-pass', password: 'next-password' })).status, 204);

  assert.equal((await (await a.get('/api/auth/me')).json()).user.name, 'Kai', 'this device stays signed in');
  assert.equal((await (await b.get('/api/auth/me')).json()).user, null, 'others are signed out');
  assert.equal((await client().post('/api/auth/password', { current: 'x', password: 'next-password' })).status, 401);
});

test('email requests are rate-limited per IP', opts, async () => {
  const s = createApp(db, { mailer, appUrl: APP_URL, emailsPerHour: 2 }).listen(0);
  const send = () => fetch(`http://localhost:${s.address().port}/api/auth/forgot`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ghost@test.edu' })
  }).then((r) => r.status);
  try {
    assert.deepEqual([await send(), await send(), await send()], [204, 204, 429]);
  } finally { s.close(); }
});

test('a failing email provider does not break signup', opts, async () => {
  const broken = { configured: true, send: async () => { throw new Error('provider down'); } };
  const s = createApp(db, { mailer: broken, appUrl: APP_URL }).listen(0);
  const orig = console.error;
  console.error = () => {};
  try {
    const r = await fetch(`http://localhost:${s.address().port}/api/auth/signup`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'oz@test.edu', name: 'Oz', password: 'oz-password' })
    });
    assert.equal(r.status, 201);
    assert.equal((await r.json()).verificationSent, false);
  } finally {
    console.error = orig;
    s.close();
  }
});

test('Resend mailer sends the right request', opts, async () => {
  const realFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (u, init) => { captured = { u, init }; return new Response('{"id":"1"}', { status: 200 }); };
  try {
    const m = createMailer({ apiKey: 're_test_key', from: 'lilyqoo <no-reply@lilyqoo.com>' });
    assert.equal(m.configured, true);
    await m.send({ to: 'a@b.edu', subject: 'Hi', text: 't', html: '<p>h</p>' });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(captured.u, 'https://api.resend.com/emails');
  assert.equal(captured.init.headers.Authorization, 'Bearer re_test_key');
  assert.deepEqual(JSON.parse(captured.init.body), { from: 'lilyqoo <no-reply@lilyqoo.com>', to: ['a@b.edu'], subject: 'Hi', text: 't', html: '<p>h</p>' });
});
