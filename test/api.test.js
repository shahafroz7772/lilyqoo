import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { seedIfEmpty } from '../server/seed.js';

const url = process.env.TEST_DATABASE_URL;
const opts = { skip: !url && 'set TEST_DATABASE_URL to a disposable Postgres database' };

let db, server, base;
const lamp = { title: 'Desk lamp', price: 12, category: 'Household', college: 'GMU', description: 'Works great.' };

// A tiny cookie-keeping client, one per simulated person.
function client() {
  let cookie = '';
  const call = async (path, { json, form, ...init } = {}) => {
    const headers = { ...(cookie ? { Cookie: cookie } : {}), ...init.headers };
    let body = init.body;
    if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
    if (form) body = form;
    const res = await fetch(base + path, { ...init, headers, body, redirect: 'manual' });
    const set = res.headers.getSetCookie().find((c) => c.startsWith('lq_session='));
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    return res;
  };
  return {
    call,
    get: (p) => call(p),
    post: (p, json) => call(p, { method: 'POST', json }),
    put: (p, json) => call(p, { method: 'PUT', json }),
    del: (p) => call(p, { method: 'DELETE' }),
    json: async (p) => (await call(p)).json(),
    get cookie() { return cookie; }
  };
}

async function signup(name, extra = {}) {
  const c = client();
  const res = await c.post('/api/auth/signup', { email: `${name}@test.edu`, name, password: 'correct horse', ...extra });
  assert.equal(res.status, 201, await res.clone().text());
  return c;
}

const photo = (w = 2400, h = 1800, format = 'jpeg') =>
  sharp({ create: { width: w, height: h, channels: 3, background: '#3b5a45' } })
    .withMetadata({ exif: { IFD0: { Copyright: 'secret-gps-stand-in' } } })[format]().toBuffer();

function photoForm(buffers, name = 'p.jpg', type = 'image/jpeg') {
  const form = new FormData();
  for (const b of buffers) form.append('photos', new Blob([b], { type }), name);
  return form;
}

before(async () => {
  if (!url) return;
  db = createDb(url);
  await db.pool.query('DROP TABLE IF EXISTS email_tokens, flags, images, sessions, listings, users, schema_migrations CASCADE');
  await db.migrate();
  await db.migrate(); // idempotent
  server = createApp(db, { postsPerHour: 100, authPerWindow: 100 }).listen(0);
  base = `http://localhost:${server.address().port}`;
});
after(async () => { server?.close(); await db?.close(); });

test('seeds an empty database once, under an account nobody can sign into', opts, async () => {
  assert.equal(await seedIfEmpty(db), 5);
  assert.equal(await seedIfEmpty(db), 0);
  const { listings, total } = await client().json('/api/listings');
  assert.equal(total, 5);
  assert.equal(listings[0].title, 'IKEA desk + chair');
  for (const key of ['contact', 'email', 'token_hash']) assert.ok(!(key in listings[0]), `hides ${key}`);
});

test('signup, session, logout and login', opts, async () => {
  const c = await signup('ana', { college: 'UVA' });
  assert.match(c.cookie, /^lq_session=/);
  const me = await c.json('/api/auth/me');
  assert.equal(me.user.email, 'ana@test.edu');
  assert.ok(!('passwordHash' in me.user) && !('password_hash' in me.user));

  const dupe = await client().post('/api/auth/signup', { email: 'ANA@test.edu', name: 'x', password: '12345678' });
  assert.equal(dupe.status, 409);

  assert.equal((await c.post('/api/auth/logout')).status, 204);
  assert.equal((await c.json('/api/auth/me')).user, null);

  assert.equal((await c.post('/api/auth/login', { email: 'ana@test.edu', password: 'wrong pass' })).status, 401);
  assert.equal((await c.post('/api/auth/login', { email: 'nobody@test.edu', password: 'wrong pass' })).status, 401);
  assert.equal((await c.post('/api/auth/login', { email: 'Ana@Test.edu', password: 'correct horse' })).status, 200);
  assert.equal((await c.json('/api/auth/me')).user.name, 'ana');

  const bad = await client().post('/api/auth/signup', { email: 'nope', name: '', password: 'short' });
  assert.deepEqual(Object.keys((await bad.json()).fields).sort(), ['email', 'name', 'password']);
});

test('only signed-in users can post or see a seller email', opts, async () => {
  const anon = client();
  assert.equal((await anon.post('/api/listings', lamp)).status, 401);
  const { listings } = await anon.json('/api/listings');
  assert.equal((await anon.get(`/api/listings/${listings[0].id}/contact`)).status, 401);

  const bo = await signup('bo');
  const contact = await bo.json(`/api/listings/${listings[0].id}/contact`);
  assert.equal(contact.email, 'demo.seller@lilyqoo.example');
});

test('owners edit, renew and delete; others cannot', opts, async () => {
  const cy = await signup('cy');
  const dee = await signup('dee');
  const res = await cy.post('/api/listings', lamp);
  assert.equal(res.status, 201);
  const { id } = (await res.json()).listing;

  const detail = (await cy.json(`/api/listings/${id}`)).listing;
  assert.equal(detail.mine, true);
  assert.equal(detail.state, 'Virginia');
  assert.equal(detail.sellerName, 'cy');
  assert.equal((await dee.json(`/api/listings/${id}`)).listing.mine, false);

  assert.equal((await dee.put(`/api/listings/${id}`, { ...lamp, price: 1 })).status, 404);
  assert.equal((await dee.del(`/api/listings/${id}`)).status, 404);

  const edited = await cy.put(`/api/listings/${id}`, { ...lamp, price: 15, college: 'Towson' });
  assert.equal(edited.status, 200);
  const after = (await cy.json(`/api/listings/${id}`)).listing;
  assert.equal(after.price, 15);
  assert.equal(after.state, 'Maryland');

  assert.equal((await cy.post(`/api/listings/${id}/renew`)).status, 204);
  assert.equal((await cy.json('/api/me/listings')).listings.length, 1);
  assert.equal((await cy.del(`/api/listings/${id}`)).status, 204);
  assert.equal((await cy.get(`/api/listings/${id}`)).status, 404);
  assert.equal((await cy.json('/api/me/listings')).listings.length, 0);
});

test('photo upload: resized, metadata stripped, ordered, owner-only', opts, async () => {
  const eve = await signup('eve');
  const fay = await signup('fay');
  const { id } = (await (await eve.post('/api/listings', { ...lamp, title: 'Lamp with photos' })).json()).listing;

  assert.equal((await fay.call(`/api/listings/${id}/images`, { method: 'POST', form: photoForm([await photo()]) })).status, 404);
  assert.equal((await client().call(`/api/listings/${id}/images`, { method: 'POST', form: photoForm([await photo()]) })).status, 401);

  const up = await eve.call(`/api/listings/${id}/images`, { method: 'POST', form: photoForm([await photo(), await photo(800, 600, 'png')]) });
  assert.equal(up.status, 201, await up.clone().text());
  const { images } = await up.json();
  assert.equal(images.length, 2);
  assert.deepEqual([images[0].width, images[0].height], [1600, 1200]);

  const full = await fetch(`${base}/images/${images[0].id}/full`);
  assert.equal(full.headers.get('content-type'), 'image/webp');
  const buf = Buffer.from(await full.arrayBuffer());
  const meta = await sharp(buf).metadata();
  assert.equal(meta.format, 'webp');
  assert.equal(meta.exif, undefined, 'EXIF is stripped');
  assert.ok(!buf.includes('secret-gps-stand-in'));
  const thumb = await sharp(Buffer.from(await (await fetch(`${base}/images/${images[0].id}/thumb`)).arrayBuffer())).metadata();
  assert.deepEqual([thumb.width, thumb.height], [400, 300]);

  let detail = (await eve.json(`/api/listings/${id}`)).listing;
  assert.deepEqual(detail.images.map((i) => i.id), images.map((i) => i.id));
  assert.equal(detail.coverId, images[0].id);

  assert.equal((await eve.post(`/api/listings/${id}/images/${images[1].id}/cover`)).status, 204);
  detail = (await eve.json(`/api/listings/${id}`)).listing;
  assert.equal(detail.coverId, images[1].id);

  const fake = await eve.call(`/api/listings/${id}/images`, { method: 'POST', form: photoForm([Buffer.from('not really a jpeg')]) });
  assert.equal(fake.status, 422);
  const pdf = await eve.call(`/api/listings/${id}/images`, { method: 'POST', form: photoForm([Buffer.from('%PDF')], 'a.pdf', 'application/pdf') });
  assert.equal(pdf.status, 422);
  const tooMany = await eve.call(`/api/listings/${id}/images`, { method: 'POST', form: photoForm(await Promise.all(Array.from({ length: 7 }, () => photo(50, 50)))) });
  assert.equal(tooMany.status, 422);

  assert.equal((await fay.del(`/api/listings/${id}/images/${images[0].id}`)).status, 404);
  assert.equal((await eve.del(`/api/listings/${id}/images/${images[0].id}`)).status, 204);
  assert.equal((await fetch(`${base}/images/${images[0].id}/full`)).status, 404);

  const withPhoto = await client().json('/api/listings?photo=1');
  assert.deepEqual(withPhoto.listings.map((l) => l.id), [id]);

  await eve.del(`/api/listings/${id}`);
  assert.equal((await fetch(`${base}/images/${images[1].id}/thumb`)).status, 404, 'photos of removed listings are gone');
});

test('search: text, category, college, state, price range, sort, paging', opts, async () => {
  const c = client();
  const titles = async (qs) => (await c.json(`/api/listings?${qs}`)).listings.map((l) => l.title);
  assert.deepEqual(await titles('category=Bicycles'), ['Trek mountain bike']);
  assert.deepEqual(await titles('college=JMU'), ['Orgo textbook, 8th ed']);
  assert.deepEqual(await titles('state=Maryland'), ['Mini fridge']);
  assert.deepEqual(await titles('q=dual-monitor'), ['27" monitor, barely used']);
  assert.deepEqual(await titles('q=100%25'), []);
  assert.deepEqual(await titles('min=50&max=100&sort=price_asc'), ['IKEA desk + chair', '27" monitor, barely used']);
  assert.equal((await titles('sort=price_desc'))[0], 'Trek mountain bike');
  const p2 = await c.json('/api/listings?page=2');
  assert.equal(p2.listings.length, 0);
  assert.equal(p2.total, 5);
  const cat = await c.json('/api/catalog');
  assert.equal(cat.counts.byCategory.Furniture, 1);
  assert.equal(cat.counts.listings, 5);
});

test('three flags from different users hide a listing', opts, async () => {
  const seller = await signup('gus');
  const { id } = (await (await seller.post('/api/listings', { ...lamp, title: 'Too good to be true' })).json()).listing;
  assert.equal((await client().post(`/api/listings/${id}/flag`, { reason: 'scam' })).status, 401);
  await seller.post(`/api/listings/${id}/flag`, { reason: 'scam' }); // own flags don't count
  for (const n of ['h1', 'h2']) await (await signup(n)).post(`/api/listings/${id}/flag`, { reason: 'scam' });
  assert.equal((await client().get(`/api/listings/${id}`)).status, 200);
  const h3 = await signup('h3');
  await h3.post(`/api/listings/${id}/flag`, { reason: 'scam' });
  await h3.post(`/api/listings/${id}/flag`, { reason: 'scam' }); // repeat is a no-op
  assert.equal((await client().get(`/api/listings/${id}`)).status, 404);
  const mine = (await seller.json('/api/me/listings')).listings.find((l) => l.id === id);
  assert.equal(mine.hidden, true, 'the seller can see it was hidden');
});

test('validation, bad ids, honeypot, cross-site writes', opts, async () => {
  const c = await signup('ivy');
  const bad = await c.post('/api/listings', { ...lamp, title: '', price: -3, category: 'Boats', college: 'MIT' });
  assert.equal(bad.status, 422);
  assert.deepEqual(Object.keys((await bad.json()).fields).sort(), ['category', 'college', 'price', 'title']);
  assert.equal((await c.post('/api/listings', { ...lamp, price: 1.5 })).status, 422);
  assert.equal((await c.call('/api/listings', { method: 'POST', body: '{bad', headers: { 'Content-Type': 'application/json' } })).status, 400);
  assert.equal((await c.get('/api/listings/abc')).status, 404);

  const before = (await c.json('/api/listings')).total;
  assert.equal((await c.post('/api/listings', { ...lamp, website: 'http://spam' })).status, 201);
  assert.equal((await c.json('/api/listings')).total, before);

  const csrf = await c.call('/api/listings', { method: 'POST', json: lamp, headers: { Origin: 'https://evil.example' } });
  assert.equal(csrf.status, 403);
  const same = await c.call('/api/listings', { method: 'POST', json: lamp, headers: { Origin: base } });
  assert.equal(same.status, 201);
});

test('rate-limits posting and sign-in attempts per IP', opts, async () => {
  const c = await signup('jo');
  const s = createApp(db, { postsPerHour: 2, authPerWindow: 3 }).listen(0);
  const b = `http://localhost:${s.address().port}`;
  const send = (p, body) => fetch(b + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: c.cookie }, body: JSON.stringify(body) });
  try {
    const posts = [];
    for (let i = 0; i < 3; i++) posts.push((await send('/api/listings', lamp)).status);
    assert.deepEqual(posts, [201, 201, 429]);
    const logins = [];
    for (let i = 0; i < 4; i++) logins.push((await send('/api/auth/login', { email: 'jo@test.edu', password: 'nope nope' })).status);
    assert.deepEqual(logins, [401, 401, 401, 429]);
  } finally { s.close(); }
});

test('serves app pages, health check and security headers', opts, async () => {
  for (const p of ['/', '/listing/1', '/search?category=Cars', '/post']) {
    const r = await fetch(base + p);
    assert.equal(r.status, 200, p);
    assert.match(await r.text(), /<title>lilyqoo/);
  }
  const home = await fetch(base + '/');
  assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal((await fetch(base + '/style.css')).headers.get('content-type').split(';')[0], 'text/css');
  assert.deepEqual(await (await fetch(base + '/healthz')).json(), { ok: true });
  assert.equal((await fetch(base + '/api/nope')).status, 404);
  assert.equal((await fetch(base + '/images/abc/full')).status, 404);
});

test('redirects other hosts to the canonical one; cookies are secure there', opts, async () => {
  const s = createApp(db, { canonicalHost: 'www.lilyqoo.com', secureCookies: true }).listen(0);
  try {
    const r = await fetch(`http://localhost:${s.address().port}/?x=1`, { redirect: 'manual' });
    assert.equal(r.status, 301);
    assert.equal(r.headers.get('location'), 'https://www.lilyqoo.com/?x=1');
    assert.equal((await fetch(`http://localhost:${s.address().port}/healthz`)).status, 200);
  } finally { s.close(); }
  const s2 = createApp(db, { secureCookies: true }).listen(0);
  try {
    const r = await fetch(`http://localhost:${s2.address().port}/api/auth/signup`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sec@test.edu', name: 'sec', password: 'correct horse' })
    });
    const cookie = r.headers.getSetCookie()[0];
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /SameSite=Lax/);
  } finally { s2.close(); }
});
