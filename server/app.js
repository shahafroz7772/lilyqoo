import express from 'express';
import rateLimit from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, COLLEGES, STATES, collegeState } from './catalog.js';
import { validateListing, validateSignup, passwordProblem, MAX_PRICE } from './validate.js';
import { createMailer, verifyEmail, resetEmail, passwordChangedEmail } from './mailer.js';
import { hashPassword, verifyPassword, burnTime } from './auth.js';
import { processImage, MAX_UPLOAD_BYTES, ACCEPTED_TYPES } from './images.js';
import { MAX_IMAGES } from './db.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const INDEX = path.join(PUBLIC_DIR, 'index.html');
const COOKIE = 'lq_session';
const FLAG_REASONS = ['spam', 'prohibited', 'scam', 'miscategorized', 'other'];

const text = (v, max = 100) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const int = (v) => (typeof v === 'string' && /^\d{1,7}$/.test(v) ? Number(v) : undefined);
const isId = (v) => /^\d{1,18}$/.test(v);
const fail = (res, status, error, fields) => res.status(status).json(fields ? { error, fields } : { error });

// Express 5 forwards rejected promises to the error handler; this just keeps handlers short.
const limiter = (windowMin, limit, error) => rateLimit({
  windowMs: windowMin * 60 * 1000, limit, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error }
});

export function createApp(db, {
  canonicalHost, secureCookies = false, postsPerHour = 10, authPerWindow = 10, emailsPerHour = 5,
  mailer = createMailer(), appUrl = 'http://localhost:3000', requireVerified = mailer.configured
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render terminates TLS in front of us

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
        "img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
    });
    if (secureCookies) res.set('Strict-Transport-Security', 'max-age=31536000');
    // Send lilyqoo.com and the onrender.com URL to the one canonical host.
    if (canonicalHost && req.hostname !== canonicalHost && req.path !== '/healthz') {
      return res.redirect(301, `https://${canonicalHost}${req.originalUrl}`);
    }
    next();
  });

  app.get('/healthz', async (req, res) => {
    try {
      await db.pool.query('SELECT 1');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  // ---------- photos ----------
  app.get('/images/:id/:size', async (req, res) => {
    const { id, size } = req.params;
    if (!isId(id) || !['full', 'thumb'].includes(size)) return res.status(404).end();
    const row = await db.imageData(id, size);
    if (!row) return res.status(404).end();
    // An image id never changes content, so browsers may keep it.
    res.set({ 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=86400' });
    res.send(row.data);
  });

  // ---------- API ----------
  const api = express.Router();
  api.use(cookieParser());
  api.use(express.json({ limit: '16kb' }));

  // Who is signed in, if anyone.
  api.use(async (req, res, next) => {
    const token = req.cookies[COOKIE];
    req.user = token ? await db.userBySession(token) : null;
    req.sessionToken = token;
    next();
  });

  // Cross-site request forgery guard: a browser always sends Origin on cross-site writes.
  api.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('Origin');
    if (origin) {
      let host;
      try { host = new URL(origin).host; } catch { host = null; }
      if (host !== req.get('Host')) return fail(res, 403, 'Cross-site request blocked.');
    }
    next();
  });

  const requireUser = (req, res, next) => (req.user ? next() : fail(res, 401, 'Sign in to do that.'));
  const requireVerifiedUser = (req, res, next) => {
    if (!req.user) return fail(res, 401, 'Sign in to do that.');
    if (requireVerified && !req.user.emailVerified) {
      return res.status(403).json({ error: 'Confirm your email first — check your inbox for the link we sent.', code: 'unverified' });
    }
    next();
  };

  // Email links always point at APP_URL, never at the request's Host header, so a forged Host can't redirect them.
  async function sendLink(user, purpose) {
    const token = await db.createEmailToken(user.id, purpose);
    const url = `${appUrl}/${purpose === 'verify' ? 'verify' : 'reset'}?token=${token}`;
    const msg = purpose === 'verify' ? verifyEmail(user.name, url) : resetEmail(user.name, url);
    await mailer.send({ to: user.email, ...msg });
  }
  const sendQuietly = (promise, what) => promise.catch((err) => console.error(`Couldn't send ${what} email:`, err.message));

  const setSession = async (res, userId) => {
    const { token, maxAge } = await db.createSession(userId);
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge, path: '/' });
  };

  // ---------- auth ----------
  const authLimiter = limiter(15, authPerWindow, 'Too many attempts. Wait a few minutes and try again.');

  api.post('/auth/signup', authLimiter, async (req, res) => {
    const { value, errors } = validateSignup(req.body);
    if (errors) return fail(res, 422, 'Please fix the highlighted fields.', errors);
    const user = await db.createUser({ ...value, passwordHash: await hashPassword(value.password) });
    if (!user) return fail(res, 409, 'An account with that email already exists.', { email: 'Already registered — sign in instead.' });
    await setSession(res, user.id);
    let verificationSent = true;
    await sendLink(user, 'verify').catch((err) => { verificationSent = false; console.error("Couldn't send verify email:", err.message); });
    res.status(201).json({ user, verificationSent });
  });

  api.post('/auth/login', authLimiter, async (req, res) => {
    const email = text(req.body?.email, 120) ?? '';
    const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : '';
    const found = email && await db.userByEmail(email);
    const ok = found ? await verifyPassword(password, found.passwordHash) : (await burnTime(password), false);
    if (!ok) return fail(res, 401, 'Email or password is incorrect.');
    await setSession(res, found.id);
    const { passwordHash, ...user } = found; // eslint-disable-line no-unused-vars
    res.json({ user });
  });

  api.post('/auth/logout', async (req, res) => {
    if (req.sessionToken) await db.deleteSession(req.sessionToken);
    res.clearCookie(COOKIE, { path: '/' });
    res.status(204).end();
  });

  api.get('/auth/me', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ user: req.user, verificationRequired: requireVerified });
  });

  // ---------- email verification & password reset ----------
  const emailLimiter = limiter(60, emailsPerHour, 'Too many emails requested. Try again in an hour.');

  api.post('/auth/verify', authLimiter, async (req, res) => {
    const user = await db.consumeEmailToken(req.body?.token, 'verify');
    if (!user) return fail(res, 400, 'This confirmation link is invalid, already used, or expired. Sign in and send a new one.');
    await db.markVerified(user.id);
    res.json({ user: { ...user, emailVerified: true } });
  });

  api.post('/auth/resend-verification', requireUser, emailLimiter, async (req, res) => {
    if (req.user.emailVerified) return res.status(204).end();
    const age = await db.lastEmailTokenAge(req.user.id, 'verify');
    if (age != null && age < 60) return fail(res, 429, 'We just sent one — give it a minute, and check your spam folder.');
    await sendLink(req.user, 'verify');
    res.status(204).end();
  });

  // Same answer whether or not the email has an account, and the email goes out in the background,
  // so neither the response nor its timing reveals who is registered.
  api.post('/auth/forgot', emailLimiter, async (req, res) => {
    const email = text(req.body?.email, 120);
    const user = email && await db.userByEmail(email);
    if (user) {
      const age = await db.lastEmailTokenAge(user.id, 'reset');
      if (age == null || age >= 60) sendQuietly(sendLink(user, 'reset'), 'reset');
    }
    res.status(204).end();
  });

  api.post('/auth/reset', authLimiter, async (req, res) => {
    const problem = passwordProblem(req.body?.password);
    if (problem) return fail(res, 422, problem, { password: problem });
    const user = await db.consumeEmailToken(req.body?.token, 'reset');
    if (!user) return fail(res, 400, 'This reset link is invalid, already used, or expired. Ask for a new one.');
    await db.setPassword(user.id, await hashPassword(req.body.password));
    await db.markVerified(user.id); // they just proved they read this inbox
    await db.deleteOtherSessions(user.id, null);
    await setSession(res, user.id);
    sendQuietly(mailer.send({ to: user.email, ...passwordChangedEmail(user.name) }), 'password-changed');
    res.json({ user: { ...user, emailVerified: true } });
  });

  api.post('/auth/password', requireUser, authLimiter, async (req, res) => {
    const current = typeof req.body?.current === 'string' ? req.body.current : '';
    if (!(await verifyPassword(current, await db.passwordHashOf(req.user.id)))) {
      return fail(res, 401, 'Your current password is incorrect.', { current: 'Incorrect password.' });
    }
    const problem = passwordProblem(req.body?.password);
    if (problem) return fail(res, 422, problem, { password: problem });
    await db.setPassword(req.user.id, await hashPassword(req.body.password));
    await db.deleteOtherSessions(req.user.id, req.sessionToken);
    sendQuietly(mailer.send({ to: req.user.email, ...passwordChangedEmail(req.user.name) }), 'password-changed');
    res.status(204).end();
  });

  // ---------- catalog & search ----------
  api.get('/catalog', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ categories: CATEGORIES, colleges: COLLEGES, states: STATES, maxImages: MAX_IMAGES, maxPrice: MAX_PRICE, counts: await db.counts() });
  });

  api.get('/listings', async (req, res) => {
    const page = Math.min(int(req.query.page) || 1, 500);
    const result = await db.search({
      q: text(req.query.q),
      category: text(req.query.category),
      college: text(req.query.college),
      state: text(req.query.state),
      minPrice: int(req.query.min),
      maxPrice: int(req.query.max),
      hasPhoto: req.query.photo === '1',
      sort: text(req.query.sort),
      page
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  });

  api.get('/listings/:id', async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'Listing not found.');
    const listing = await db.get(req.params.id);
    if (!listing) return fail(res, 404, 'This listing has been removed or has expired.');
    res.set('Cache-Control', 'no-store');
    res.json({ listing: { ...listing, mine: Boolean(req.user && req.user.id === listing.userId) } });
  });

  const contactLimiter = limiter(15, 40, 'Too many requests. Try again in a few minutes.');
  api.get('/listings/:id/contact', requireVerifiedUser, contactLimiter, async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'Listing not found.');
    const row = await db.sellerContact(req.params.id);
    if (!row) return fail(res, 404, 'This listing has been removed or has expired.');
    res.set('Cache-Control', 'no-store');
    res.json({ email: row.email, name: row.name });
  });

  // ---------- your listings ----------
  api.get('/me/listings', requireUser, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ listings: await db.byUser(req.user.id) });
  });

  const postLimiter = limiter(60, postsPerHour, 'You have posted a lot in the last hour. Try again later.');
  api.post('/listings', requireVerifiedUser, postLimiter, async (req, res) => {
    if (req.body?.website) return res.status(201).json({ listing: null }); // honeypot for bots
    const { value, errors } = validateListing(req.body);
    if (errors) return fail(res, 422, 'Please fix the highlighted fields.', errors);
    const listing = await db.create(req.user.id, value, collegeState(value.college));
    res.status(201).json({ listing });
  });

  const ownListing = async (req, res, next) => {
    if (!isId(req.params.id) || !(await db.owns(req.params.id, req.user.id))) return fail(res, 404, 'Listing not found.');
    next();
  };

  api.put('/listings/:id', requireUser, ownListing, async (req, res) => {
    const { value, errors } = validateListing(req.body);
    if (errors) return fail(res, 422, 'Please fix the highlighted fields.', errors);
    res.json({ listing: await db.update(req.params.id, req.user.id, value, collegeState(value.college)) });
  });

  api.delete('/listings/:id', requireUser, ownListing, async (req, res) => {
    await db.remove(req.params.id, req.user.id);
    res.status(204).end();
  });

  api.post('/listings/:id/renew', requireUser, ownListing, async (req, res) => {
    await db.renew(req.params.id, req.user.id);
    res.status(204).end();
  });

  // ---------- photo uploads ----------
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_IMAGES, fields: 5 },
    fileFilter: (req, file, cb) => cb(null, ACCEPTED_TYPES.includes(file.mimetype))
  });
  const uploadLimiter = limiter(60, 120, 'Too many photo uploads. Try again later.');

  api.post('/listings/:id/images', requireUser, uploadLimiter, ownListing, upload.array('photos', MAX_IMAGES), async (req, res) => {
    const files = req.files ?? [];
    if (!files.length) return fail(res, 422, 'Choose JPEG, PNG, WebP, GIF or AVIF photos.');
    const room = MAX_IMAGES - (await db.imageCount(req.params.id));
    if (files.length > room) return fail(res, 422, `A listing can have up to ${MAX_IMAGES} photos.`);
    const processed = [];
    for (const f of files) {
      try {
        processed.push(await processImage(f.buffer));
      } catch {
        return fail(res, 422, `“${f.originalname}” couldn’t be read as a photo.`);
      }
    }
    const images = [];
    for (const img of processed) images.push(await db.addImage(req.params.id, img));
    res.status(201).json({ images });
  });

  api.delete('/listings/:id/images/:imageId', requireUser, ownListing, async (req, res) => {
    if (!isId(req.params.imageId) || !(await db.deleteImage(req.params.id, req.params.imageId))) return fail(res, 404, 'Photo not found.');
    res.status(204).end();
  });

  api.post('/listings/:id/images/:imageId/cover', requireUser, ownListing, async (req, res) => {
    if (!isId(req.params.imageId) || !(await db.setCover(req.params.id, req.params.imageId))) return fail(res, 404, 'Photo not found.');
    res.status(204).end();
  });

  // ---------- flagging ----------
  api.post('/listings/:id/flag', requireVerifiedUser, limiter(60, 30, 'Too many reports.'), async (req, res) => {
    if (!isId(req.params.id)) return fail(res, 404, 'Listing not found.');
    const reason = FLAG_REASONS.includes(req.body?.reason) ? req.body.reason : 'other';
    await db.flag(req.params.id, req.user.id, reason);
    res.status(204).end(); // same answer whether or not it was new, so flags can't be probed
  });

  api.use((req, res) => fail(res, 404, 'Not found.'));
  app.use('/api', api);

  // ---------- the site ----------
  // Revalidate on every load (cheap 304s via ETag) so a deploy never mixes old and new scripts.
  app.use(express.static(PUBLIC_DIR, { index: false, setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));
  // Every other path is a page of the single-page app.
  app.get(/^\/(?!api\/|images\/).*/, (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(INDEX);
  });
  app.use((req, res) => res.status(404).end());

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return fail(res, 400, 'Invalid request body.');
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Each photo must be 10 MB or smaller.'
        : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? `Upload up to ${MAX_IMAGES} photos at a time.`
        : 'That upload could not be read.';
      return fail(res, 422, msg);
    }
    console.error(err);
    fail(res, 500, 'Something went wrong. Please try again.');
  });

  return app;
}
