# lilyqoo

A campus classifieds marketplace for students in Virginia, DC, and Maryland — buy and sell textbooks, furniture, bikes, and more without leaving campus.

## Structure

```
lilyqoo/
├── index.html   # page markup
├── style.css    # all styling
├── app.js       # listings data, search/filter, post-a-listing form
└── README.md
```

No build step, no server, no dependencies. The only external resource is a Google Fonts import (Fraunces + IBM Plex Sans) inside `style.css`.

## What it does

- **Browse by category** — click a category card to filter listings to it.
- **Search** — the hero search bar filters listings by title as you type.
- **Filter by college / state** — chips under "Colleges" narrow listings to a state or a specific school; picking a college auto-highlights its state.
- **Post a listing** — the "Post a listing" button opens a form (title, price, category, college, description, contact email). Submitted listings are saved in the visitor's browser via `localStorage`, so they persist across reloads on that device.
- **Contact a seller** — each listing has a "Contact seller" link that opens the visitor's email client addressed to the seller, with the listing pre-filled in the subject line.

### What it's not

There's no shared server or database, so a listing posted by one visitor is only stored in *their* browser — it won't show up for anyone else. That's the right fit for a demo, a portfolio piece, or a single-person "my own listings" tool. If the client needs listings that every visitor can see and post to, that requires a real backend (a small API + database) and is a separate, larger job than this static site.

## Run it locally

Just open `index.html` in a browser, or serve it so relative paths behave exactly like production:

```bash
npx serve .
```

## Deploy

### GitHub Pages (free)

1. Push this folder to a GitHub repo.
2. Go to **Settings → Pages**.
3. Under "Source," pick your main branch and `/ (root)`.
4. Your site will be live at `https://<username>.github.io/<repo-name>/`.

### Netlify (free, drag-and-drop)

1. Go to [app.netlify.com/drop](https://app.netlify.com/drop).
2. Drag this folder onto the page.
3. Netlify gives you a live URL immediately (e.g. `random-name.netlify.app`); you can rename it or attach a custom domain from the site settings.

Either option is a static host — this project needs nothing more, since there's no server-side code.
