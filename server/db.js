import pg from 'pg';
import crypto from 'node:crypto';

// Each entry runs once, in order; pending entries are applied together in one transaction. Never edit a shipped entry: add a new one.
const MIGRATIONS = [
  // 1: the original anonymous listings table (kept so old databases upgrade cleanly)
  `CREATE TABLE IF NOT EXISTS listings (
     id          BIGSERIAL PRIMARY KEY,
     title       TEXT        NOT NULL,
     price       INTEGER     NOT NULL CHECK (price >= 0),
     category    TEXT        NOT NULL,
     college     TEXT        NOT NULL,
     state       TEXT        NOT NULL,
     description TEXT        NOT NULL,
     contact     TEXT        NOT NULL,
     token_hash  TEXT        NOT NULL,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at  TIMESTAMPTZ NOT NULL DEFAULT now() + interval '60 days',
     removed_at  TIMESTAMPTZ
   );`,

  // 2: accounts, sessions, photos, flags; listings belong to users
  `CREATE TABLE users (
     id            BIGSERIAL PRIMARY KEY,
     email         TEXT        NOT NULL,
     password_hash TEXT        NOT NULL,
     name          TEXT        NOT NULL,
     college       TEXT,
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE UNIQUE INDEX users_email_idx ON users (lower(email));

   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at TIMESTAMPTZ NOT NULL
   );
   CREATE INDEX sessions_user_idx ON sessions (user_id);

   -- Anonymous listings from the old version have no owner; they expire on their own.
   ALTER TABLE listings
     ADD COLUMN user_id    BIGINT REFERENCES users(id) ON DELETE CASCADE,
     ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     ADD COLUMN hidden_at  TIMESTAMPTZ,
     ALTER COLUMN contact    DROP NOT NULL,
     ALTER COLUMN token_hash DROP NOT NULL;
   DROP INDEX IF EXISTS listings_live_idx;
   CREATE INDEX listings_live_idx ON listings (created_at DESC) WHERE removed_at IS NULL AND hidden_at IS NULL;
   CREATE INDEX listings_user_idx ON listings (user_id);

   CREATE TABLE images (
     id         BIGSERIAL PRIMARY KEY,
     listing_id BIGINT      NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
     position   INTEGER     NOT NULL DEFAULT 0,
     width      INTEGER     NOT NULL,
     height     INTEGER     NOT NULL,
     full_data  BYTEA       NOT NULL,
     thumb_data BYTEA       NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX images_listing_idx ON images (listing_id, position, id);

   CREATE TABLE flags (
     listing_id BIGINT      NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
     user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     reason     TEXT        NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (listing_id, user_id)
   );`,

  // 3: email verification and password reset
  `ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMPTZ;
   CREATE TABLE email_tokens (
     token_hash TEXT PRIMARY KEY,
     user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     purpose    TEXT        NOT NULL CHECK (purpose IN ('verify', 'reset')),
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at TIMESTAMPTZ NOT NULL,
     used_at    TIMESTAMPTZ
   );
   CREATE INDEX email_tokens_user_idx ON email_tokens (user_id, purpose, created_at DESC);`
];

export const MAX_IMAGES = 8;
const USER_COLS = 'id::text AS id, email, name, college, (email_verified_at IS NOT NULL) AS "emailVerified"';
const U_USER_COLS = 'u.id::text AS id, u.email, u.name, u.college, (u.email_verified_at IS NOT NULL) AS "emailVerified"';
const TOKEN_TTL = { verify: '48 hours', reset: '1 hour' };
export const FLAGS_TO_HIDE = 3;
const SESSION_DAYS = 30;

const LIVE = 'l.removed_at IS NULL AND l.hidden_at IS NULL AND l.expires_at > now()';
// What anyone may see about a listing. Seller emails never appear here.
const PUBLIC_COLS = `
  l.id::text AS id, l.title, l.price, l.category, l.college, l.state, l.description,
  l.created_at AS "createdAt", l.updated_at AS "updatedAt", l.user_id::text AS "userId",
  (SELECT i.id::text FROM images i WHERE i.listing_id = l.id ORDER BY i.position, i.id LIMIT 1) AS "coverId",
  (SELECT count(*)::int FROM images i WHERE i.listing_id = l.id) AS "imageCount"`;

export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const escapeLike = (s) => s.replace(/[\\%_]/g, '\\$&');

export function createDb(connectionString) {
  const local = /localhost|127\.0\.0\.1/.test(connectionString);
  const pool = new pg.Pool({ connectionString, ssl: !local, max: 5 });
  const one = async (sql, args) => (await pool.query(sql, args)).rows[0] ?? null;

  return {
    pool,

    async migrate() {
      const client = await pool.connect();
      try {
        // One instance migrates at a time. The lock belongs to the transaction, so it is always released,
        // even through a transaction-mode pooler such as Neon's, where session locks can leak.
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(727274)');
        await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
        const { rows } = await client.query('SELECT coalesce(max(version), 0) AS v FROM schema_migrations');
        for (let v = rows[0].v + 1; v <= MIGRATIONS.length; v++) {
          await client.query(MIGRATIONS[v - 1]);
          await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [v]);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    // ---------- users & sessions ----------
    createUser: ({ email, passwordHash, name, college }) =>
      one(`INSERT INTO users (email, password_hash, name, college) VALUES ($1,$2,$3,$4)
           ON CONFLICT DO NOTHING RETURNING ${USER_COLS}`, [email, passwordHash, name, college]),

    userByEmail: (email) =>
      one(`SELECT ${USER_COLS}, password_hash AS "passwordHash" FROM users WHERE lower(email) = lower($1)`, [email]),

    async createSession(userId) {
      const token = crypto.randomBytes(32).toString('base64url');
      await pool.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days')`,
        [hashToken(token), userId]);
      return { token, maxAge: SESSION_DAYS * 86400 * 1000 };
    },

    userBySession: (token) =>
      one(`SELECT ${U_USER_COLS} FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1 AND s.expires_at > now()`, [hashToken(token)]),

    deleteSession: (token) => pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]),

    // Sign out everywhere except, optionally, the session making the change.
    deleteOtherSessions: (userId, keepToken) =>
      pool.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, keepToken ? hashToken(keepToken) : '']),

    passwordHashOf: async (userId) => (await one('SELECT password_hash AS h FROM users WHERE id = $1', [userId]))?.h,

    setPassword: (userId, passwordHash) => pool.query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, passwordHash]),

    markVerified: (userId) => pool.query('UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1', [userId]),

    // ---------- one-time email links ----------
    async createEmailToken(userId, purpose) {
      const token = crypto.randomBytes(32).toString('base64url');
      // A new link replaces any unused older one for the same purpose.
      await pool.query(`UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`, [userId, purpose]);
      await pool.query(`INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at) VALUES ($1, $2, $3, now() + interval '${TOKEN_TTL[purpose]}')`,
        [hashToken(token), userId, purpose]);
      return token;
    },

    // Seconds since the last link of this kind was sent to this user (null if never).
    lastEmailTokenAge: async (userId, purpose) =>
      (await one(`SELECT extract(epoch FROM now() - max(created_at))::int AS s FROM email_tokens WHERE user_id = $1 AND purpose = $2`, [userId, purpose]))?.s ?? null,

    // Marks the token used and returns its user, or null if it's unknown, used or expired.
    consumeEmailToken: (token, purpose) =>
      one(`UPDATE email_tokens t SET used_at = now() FROM users u
           WHERE t.token_hash = $1 AND t.purpose = $2 AND t.used_at IS NULL AND t.expires_at > now() AND u.id = t.user_id
           RETURNING ${U_USER_COLS}`, [hashToken(String(token ?? '')), purpose]),

    // ---------- listings ----------
    async search({ q, category, college, state, minPrice, maxPrice, hasPhoto, sort = 'newest', page = 1, pageSize = 40 }) {
      const where = [LIVE];
      const args = [];
      const arg = (v) => { args.push(v); return `$${args.length}`; };
      if (q) { const p = arg(`%${escapeLike(q)}%`); where.push(`(l.title ILIKE ${p} OR l.description ILIKE ${p})`); }
      if (category) where.push(`l.category = ${arg(category)}`);
      if (college) where.push(`l.college = ${arg(college)}`);
      if (state) where.push(`l.state = ${arg(state)}`);
      if (minPrice != null) where.push(`l.price >= ${arg(minPrice)}`);
      if (maxPrice != null) where.push(`l.price <= ${arg(maxPrice)}`);
      if (hasPhoto) where.push('EXISTS (SELECT 1 FROM images i WHERE i.listing_id = l.id)');
      const order = { newest: 'l.created_at DESC, l.id DESC', price_asc: 'l.price ASC, l.id DESC', price_desc: 'l.price DESC, l.id DESC' }[sort]
        ?? 'l.created_at DESC, l.id DESC';
      const filter = where.join(' AND ');
      const total = (await one(`SELECT count(*)::int AS n FROM listings l WHERE ${filter}`, args)).n;
      const limit = arg(pageSize);
      const offset = arg((page - 1) * pageSize);
      const { rows } = await pool.query(`SELECT ${PUBLIC_COLS} FROM listings l WHERE ${filter} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, args);
      return { listings: rows, total, page, pageSize };
    },

    async counts() {
      const { rows } = await pool.query(`SELECT l.category, count(*)::int AS n FROM listings l WHERE ${LIVE} GROUP BY l.category`);
      const stats = await one(`SELECT count(*)::int AS listings, count(DISTINCT l.college)::int AS campuses FROM listings l WHERE ${LIVE}`);
      return { byCategory: Object.fromEntries(rows.map((r) => [r.category, r.n])), ...stats };
    },

    async get(id) {
      const listing = await one(
        `SELECT ${PUBLIC_COLS}, u.name AS "sellerName", u.created_at AS "sellerSince"
         FROM listings l LEFT JOIN users u ON u.id = l.user_id WHERE l.id = $1 AND ${LIVE}`, [id]);
      if (!listing) return null;
      const { rows } = await pool.query(
        'SELECT id::text AS id, width, height FROM images WHERE listing_id = $1 ORDER BY position, id', [id]);
      return { ...listing, images: rows };
    },

    byUser: async (userId) => (await pool.query(
      `SELECT ${PUBLIC_COLS}, (l.hidden_at IS NOT NULL) AS hidden, l.expires_at AS "expiresAt"
       FROM listings l WHERE l.user_id = $1 AND l.removed_at IS NULL ORDER BY l.created_at DESC`, [userId])).rows,

    create: (userId, l, state) =>
      one(`INSERT INTO listings (user_id, title, price, category, college, state, description)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id::text AS id`,
        [userId, l.title, l.price, l.category, l.college, state, l.description]),

    // Owner checks live in SQL so a stale or forged id can only touch the caller's own rows.
    update: (id, userId, l, state) =>
      one(`UPDATE listings SET title=$3, price=$4, category=$5, college=$6, state=$7, description=$8, updated_at=now()
           WHERE id=$1 AND user_id=$2 AND removed_at IS NULL RETURNING id::text AS id`,
        [id, userId, l.title, l.price, l.category, l.college, state, l.description]),

    remove: (id, userId) =>
      one('UPDATE listings SET removed_at = now() WHERE id=$1 AND user_id=$2 AND removed_at IS NULL RETURNING id', [id, userId]),

    renew: (id, userId) =>
      one(`UPDATE listings SET expires_at = now() + interval '60 days' WHERE id=$1 AND user_id=$2 AND removed_at IS NULL RETURNING id`, [id, userId]),

    owns: (id, userId) =>
      one('SELECT id FROM listings WHERE id=$1 AND user_id=$2 AND removed_at IS NULL', [id, userId]),

    sellerContact: (id) =>
      one(`SELECT u.email, u.name, l.title FROM listings l JOIN users u ON u.id = l.user_id WHERE l.id = $1 AND ${LIVE}`, [id]),

    // ---------- images ----------
    imageCount: async (listingId) => (await one('SELECT count(*)::int AS n FROM images WHERE listing_id=$1', [listingId])).n,

    addImage: (listingId, img) =>
      one(`INSERT INTO images (listing_id, position, width, height, full_data, thumb_data)
           VALUES ($1, (SELECT coalesce(max(position), -1) + 1 FROM images WHERE listing_id = $1), $2, $3, $4, $5)
           RETURNING id::text AS id, width, height`,
        [listingId, img.width, img.height, img.full, img.thumb]),

    deleteImage: (listingId, imageId) =>
      one('DELETE FROM images WHERE id=$1 AND listing_id=$2 RETURNING id', [imageId, listingId]),

    async setCover(listingId, imageId) {
      const r = await pool.query(
        `UPDATE images SET position = CASE WHEN id = $2 THEN 0 ELSE position + 1 END
         WHERE listing_id = $1 AND EXISTS (SELECT 1 FROM images WHERE id = $2 AND listing_id = $1) RETURNING id`,
        [listingId, imageId]);
      return r.rowCount > 0;
    },

    // Photos of hidden or removed listings stay unreachable.
    imageData: (imageId, size) =>
      one(`SELECT ${size === 'thumb' ? 'i.thumb_data' : 'i.full_data'} AS data FROM images i JOIN listings l ON l.id = i.listing_id
           WHERE i.id = $1 AND ${LIVE}`, [imageId]),

    // ---------- moderation ----------
    async flag(listingId, userId, reason) {
      const r = await pool.query(
        `INSERT INTO flags (listing_id, user_id, reason) SELECT $1, $2, $3
         WHERE EXISTS (SELECT 1 FROM listings l WHERE l.id = $1 AND ${LIVE} AND l.user_id IS DISTINCT FROM $2)
         ON CONFLICT DO NOTHING`, [listingId, userId, reason]);
      await pool.query(
        `UPDATE listings SET hidden_at = now() WHERE id = $1 AND hidden_at IS NULL
         AND (SELECT count(*) FROM flags WHERE listing_id = $1) >= ${FLAGS_TO_HIDE}`, [listingId]);
      return r.rowCount > 0;
    },

    isEmpty: async () => (await one('SELECT NOT EXISTS (SELECT 1 FROM listings) AS empty')).empty,

    close: () => pool.end()
  };
}
