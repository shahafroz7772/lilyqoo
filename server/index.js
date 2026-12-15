import { createDb } from './db.js';
import { createApp } from './app.js';
import { seedIfEmpty } from './seed.js';
import { createMailer } from './mailer.js';

const { DATABASE_URL, PORT = 3000, SEED_DEMO, CANONICAL_HOST, POSTS_PER_HOUR, RESEND_API_KEY, EMAIL_FROM, APP_URL, REQUIRE_VERIFIED_EMAIL } = process.env;
if (!DATABASE_URL) {
  console.error('DATABASE_URL is not set. Point it at a Postgres database (see README).');
  process.exit(1);
}

const db = createDb(DATABASE_URL);
await db.migrate();
if (SEED_DEMO === 'true') {
  const n = await seedIfEmpty(db);
  if (n) console.log(`Seeded ${n} demo listings`);
}

const mailer = createMailer({ apiKey: RESEND_API_KEY, from: EMAIL_FROM || undefined });
const appUrl = (APP_URL || (CANONICAL_HOST ? `https://${CANONICAL_HOST}` : `http://localhost:${PORT}`)).replace(/\/+$/, '');
if (!mailer.configured) console.log('RESEND_API_KEY is not set: account emails are printed here instead of sent.');

const app = createApp(db, {
  mailer,
  appUrl,
  // Verification is enforced once emails can actually be delivered (or when forced for local testing).
  requireVerified: mailer.configured || REQUIRE_VERIFIED_EMAIL === 'true',
  secureCookies: process.env.NODE_ENV === 'production',
  canonicalHost: CANONICAL_HOST || undefined,
  postsPerHour: Number(POSTS_PER_HOUR) || 10
});
const server = app.listen(PORT, () => console.log(`lilyqoo listening on :${PORT}`));

const shutdown = () => server.close(() => db.close().then(() => process.exit(0)));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
