# lilyqoo

A campus classifieds marketplace for students in Virginia, DC, and Maryland — buy and sell textbooks, furniture, bikes, and more without leaving campus.

Live at **https://www.lilyqoo.com**.

## Stack

- **Frontend** — plain HTML/CSS/JS modules in `public/` (no build step); a small client-side router gives clean URLs like `/listing/12/oak-desk`.
- **Backend** — Node 22 + Express 5 in `server/`, serving both the API and the site.
- **Database** — PostgreSQL (Neon in production). Migrations run on startup.
- **Photos** — stored in Postgres, re-encoded with [sharp](https://sharp.pixelplumbing.com/) to WebP (1600px + 400×300 thumbnail), which also strips EXIF/GPS data.
- **Hosting** — Render (Docker), with `www.lilyqoo.com` pointed at it.

```
lilyqoo/
├── public/
│   ├── index.html, style.css, favicon.svg
│   └── js/
│       ├── main.js        # router, header, sign-out
│       ├── api.js         # fetch wrapper + cached user/catalog
│       ├── util.js        # escaping html`` templates, formatting, icons
│       └── views/         # home, search, listing, post (create/edit), auth, account, pages
├── server/
│   ├── index.js      # entry point: env, migrate, listen
│   ├── app.js        # routes, auth middleware, rate limits, security headers
│   ├── db.js         # migrations + queries
│   ├── auth.js       # scrypt password hashing
│   ├── images.js     # photo processing
│   ├── mailer.js     # Resend client + email templates
│   ├── catalog.js    # categories, colleges, states (single source of truth)
│   ├── validate.js   # listing + signup validation
│   └── seed.js       # optional demo listings
├── test/api.test.js
├── Dockerfile
└── render.yaml       # Render blueprint
```

## What it does

Laid out like a classic classifieds board: dense category lists with counts, campus lists by state, and plain results you can scan fast.

- **Accounts** — sign up with email + password (scrypt-hashed). New accounts confirm their email through a link before they can post, reply or flag; "forgot password" emails a one-hour, single-use reset link; changing or resetting a password signs out other devices and sends a notice. Sessions are `HttpOnly`, `SameSite=Lax` cookies (`Secure` in production), stored hashed in Postgres for 30 days. Login is rate-limited and doesn't reveal which emails exist.
- **Postings** — signed-in users create, edit, renew and delete their own postings. Postings last 60 days; "my account" shows days left and lets you renew in the last two weeks.
- **Photos** — up to 8 per posting, drag-and-drop or pick; big phone photos are shrunk in the browser before upload. Choose the cover, remove photos, and swipe or arrow-key through them on the posting page.
- **Search** — text (titles and descriptions), category, state or college, price range, "has photos", sort by newest or price, list / thumbnail / gallery views, pagination.
- **Reply** — a seller's email is shown only to signed-in users who press **reply**, with a pre-written email.
- **Flagging** — signed-in users can flag a posting; three flags from different people hide it automatically (the seller sees it marked as hidden).
- **Abuse limits** — per-IP rate limits on sign-up/login, posting, uploads and replies; a honeypot field; a same-origin check on every write.

## API

| Method | Path | Auth | |
|---|---|---|---|
| POST | `/api/auth/signup` · `/api/auth/login` · `/api/auth/logout` | | sets / clears the session cookie |
| POST | `/api/auth/verify` `{ token }` · `/api/auth/resend-verification` | · user | confirm email · send a new link |
| POST | `/api/auth/forgot` `{ email }` · `/api/auth/reset` `{ token, password }` | | always 204 · set password and sign in |
| POST | `/api/auth/password` `{ current, password }` | user | change password |
| GET | `/api/auth/me` | | current user or `null` |
| GET | `/api/catalog` | | categories, colleges, states, counts |
| GET | `/api/listings?q=&category=&college=&state=&min=&max=&photo=1&sort=&page=` | | search |
| GET | `/api/listings/:id` | | one posting with its photos |
| GET | `/api/listings/:id/contact` | user | seller's name and email |
| POST | `/api/listings` | user | create |
| PUT · DELETE | `/api/listings/:id` | owner | edit · delete |
| POST | `/api/listings/:id/renew` | owner | +60 days |
| POST | `/api/listings/:id/images` | owner | multipart field `photos` (≤ 8, ≤ 10 MB each) |
| DELETE | `/api/listings/:id/images/:imageId` | owner | remove a photo |
| POST | `/api/listings/:id/images/:imageId/cover` | owner | make it the cover |
| POST | `/api/listings/:id/flag` | user | `{ reason }` |
| GET | `/api/me/listings` | user | your postings, incl. hidden |
| GET | `/images/:id/full` · `/images/:id/thumb` | | WebP photo |
| GET | `/healthz` | | checks the database |

## Run it locally

Needs Node 22+ and a Postgres database.

```bash
npm install
DATABASE_URL=postgres://user:pass@localhost:5432/lilyqoo SEED_DEMO=true npm run dev
# open http://localhost:3000
```

Tests use a disposable database (they drop and recreate all of lilyqoo's tables):

```bash
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/lilyqoo_test npm test
```

### Environment

| Variable | Default | |
|---|---|---|
| `DATABASE_URL` | — (required) | Postgres connection string |
| `PORT` | `3000` | |
| `CANONICAL_HOST` | unset | e.g. `www.lilyqoo.com`; other hosts 301-redirect to it |
| `SEED_DEMO` | `false` | `true` adds 5 example listings (owned by a locked demo account) to an empty database |
| `APP_URL` | `https://CANONICAL_HOST` or `http://localhost:PORT` | base URL for links in emails (never taken from the request) |
| `RESEND_API_KEY` | unset | sends email through Resend. Unset: emails are printed to the server log and confirmation isn't enforced |
| `EMAIL_FROM` | `lilyqoo <no-reply@lilyqoo.com>` | sender; its domain must be verified in Resend |
| `REQUIRE_VERIFIED_EMAIL` | `false` | `true` enforces email confirmation even without Resend (for local testing; links appear in the log) |
| `NODE_ENV` | — | `production` (set in the Dockerfile) marks session cookies `Secure` |
| `POSTS_PER_HOUR` | `10` | posts allowed per IP per hour |

## Deploy

1. **Database** — create a free project at [neon.tech](https://neon.tech) (region US East / N. Virginia, to match `render.yaml`) and copy its connection string.
2. **App** — on [render.com](https://render.com): **New → Blueprint**, pick this repo, paste the connection string as `DATABASE_URL`.
3. **Domain** — Render adds `www.lilyqoo.com` and `lilyqoo.com` from the blueprint (Settings → Custom Domains). At the domain registrar (GoDaddy), set:
   - `www` — **CNAME** → `<your-service>.onrender.com`
   - `@` — **A** → `216.24.57.1` (Render's apex IP)

   Delete any existing `A` records on `@` and the `www` CNAME to `@`, and turn off GoDaddy domain forwarding/parking. Render issues the HTTPS certificate once DNS resolves.

### Email (Resend)

lilyqoo sends three emails: confirm-your-email, password reset, and password-changed. They go through [Resend](https://resend.com) (free: 3,000 emails/month, 100/day).

1. Create a Resend account and go to **Domains → Add domain**: `lilyqoo.com`, region **us-east-1**.
2. Resend shows DNS records (an MX and a TXT on `send`, and a DKIM TXT on `resend._domainkey`). Add each one at GoDaddy (**DNS → Add record**), copying type, name and value exactly. Optionally add a TXT on `_dmarc` with `v=DMARC1; p=none;`.
3. Click **Verify** in Resend (DNS can take a few minutes to an hour).
4. **API Keys → Create API key** with "Sending access" for `lilyqoo.com`, and paste it into Render as `RESEND_API_KEY`. Render redeploys; from then on new accounts must confirm their email.

To try the flows locally without Resend, run with `REQUIRE_VERIFIED_EMAIL=true` and open the links printed in the server log.
