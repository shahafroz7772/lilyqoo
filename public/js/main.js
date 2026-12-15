import { store, api } from './api.js';
import { $, html, toast } from './util.js';
import { renderHome } from './views/home.js';
import { renderSearch } from './views/search.js';
import { renderListing } from './views/listing.js';
import { renderPost } from './views/post.js';
import { renderAuth } from './views/auth.js';
import { renderAccount } from './views/account.js';
import { renderPage } from './views/pages.js';
import { renderVerify, renderForgot, renderReset, resendVerification } from './views/email.js';

const routes = [
  [/^\/$/, renderHome],
  [/^\/search$/, renderSearch],
  [/^\/listing\/(\d+)(?:\/[\w-]*)?$/, renderListing],
  [/^\/post$/, renderPost],
  [/^\/edit\/(\d+)$/, renderPost],
  [/^\/(login|signup)$/, renderAuth],
  [/^\/account$/, renderAccount],
  [/^\/(safety|terms)$/, renderPage],
  [/^\/verify$/, renderVerify],
  [/^\/forgot$/, renderForgot],
  [/^\/reset$/, renderReset]
];

const view = $('#view');
let renderSeq = 0;

export function navigate(url, { replace = false } = {}) {
  const target = new URL(url, location.origin);
  if (target.origin !== location.origin) { location.href = url; return; }
  history[replace ? 'replaceState' : 'pushState']({}, '', target.pathname + target.search + target.hash);
  render();
}

// Views call this to require sign-in; it sends people back where they were afterwards.
export function requireLogin(message = 'Sign in to continue.') {
  if (store.user) return true;
  toast(message);
  navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
  return false;
}

export function renderNav() {
  const u = store.user;
  $('#top-nav').innerHTML = u
    ? html`<a href="/account" data-link class="nav-user" title="${u.email}">${u.name}</a><button type="button" class="linkish" id="logout">sign out</button>`
    : html`<a href="/login" data-link>sign in</a><a href="/signup" data-link>create account</a>`;
  const banner = $('#verify-banner');
  banner.hidden = !store.needsVerification;
  if (store.needsVerification) {
    banner.innerHTML = html`<div class="verify-banner-row">
      <span>📬 Confirm your email to post and reply — we sent a link to <strong>${u.email}</strong>.</span>
      <button type="button" class="linkish" id="resend-banner">resend link</button></div>`;
    $('#resend-banner').addEventListener('click', resendVerification);
  }
  $('#logout')?.addEventListener('click', async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    store.user = null;
    renderNav();
    toast('Signed out.');
    navigate('/');
  });
}

async function render() {
  const seq = ++renderSeq;
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(location.search);
  $('#top-q').value = path === '/search' ? params.get('q') ?? '' : '';
  const match = routes.find(([re]) => re.test(path));
  const ctx = {
    params,
    match: match ? path.match(match[0]) : null,
    isCurrent: () => seq === renderSeq, // async views bail out if the user already moved on
    setTitle: (t) => { document.title = t ? `${t} — lilyqoo` : 'lilyqoo — campus classifieds for VA, DC & MD'; }
  };
  ctx.setTitle('');
  try {
    if (!match) {
      view.innerHTML = html`<section class="page narrow"><h1>Page not found</h1><p>That page doesn’t exist. <a href="/" data-link>Back to lilyqoo</a>.</p></section>`;
    } else {
      await match[1](view, ctx);
    }
  } catch (err) {
    if (!ctx.isCurrent()) return;
    console.error(err);
    view.innerHTML = html`<section class="page narrow"><h1>Something went wrong</h1><p>${err.message}</p><p><a href="${location.pathname + location.search}" data-link>Try again</a></p></section>`;
  }
  if (ctx.isCurrent() && !location.hash) window.scrollTo(0, 0);
}

// Same-origin links marked data-link (and any inside the view) are handled without a page load.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (a.target === '_blank' || a.hasAttribute('download') || !a.hasAttribute('data-link')) return;
  e.preventDefault();
  navigate(a.getAttribute('href'));
});
window.addEventListener('popstate', render);

$('#top-search').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#top-q').value.trim();
  const params = new URLSearchParams(location.pathname === '/search' ? location.search : '');
  params.delete('page');
  q ? params.set('q', q) : params.delete('q');
  navigate(`/search?${params}`);
});

$('#year').textContent = new Date().getFullYear();

(async () => {
  try {
    await Promise.all([store.loadUser(), store.loadCatalog()]);
  } catch (err) {
    view.innerHTML = html`<section class="page narrow"><h1>lilyqoo is unreachable</h1><p>${err.message}</p></section>`;
    return;
  }
  renderNav();
  render();
})();
