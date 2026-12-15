import { api, store } from '../api.js';
import { $, $$, html, money, timeAgo, longDate, toast, icon } from '../util.js';
import { navigate, requireLogin } from '../main.js';

const FLAG_REASONS = { spam: 'spam / overpost', prohibited: 'prohibited item', scam: 'looks like a scam', miscategorized: 'wrong category', other: 'something else' };

export async function renderListing(view, ctx) {
  const id = ctx.match[1];
  let listing;
  try {
    ({ listing } = await api(`/listings/${id}`));
  } catch (err) {
    if (err.status !== 404) throw err;
    if (!ctx.isCurrent()) return;
    view.innerHTML = html`<section class="page narrow"><h1>This posting is gone</h1><p>${err.message}</p><p><a href="/search" data-link>Browse other listings</a></p></section>`;
    return;
  }
  if (!ctx.isCurrent()) return;
  ctx.setTitle(`${listing.title} - ${money(listing.price)} (${listing.college})`);
  const imgs = listing.images;
  const q = (k, v) => `/search?${new URLSearchParams({ [k]: v })}`;

  view.innerHTML = html`
  <nav class="crumbs" aria-label="Breadcrumb">
    <a href="/" data-link>lilyqoo</a> ›
    <a href="${q('state', listing.state)}" data-link>${listing.state}</a> ›
    <a href="${q('college', listing.college)}" data-link>${listing.college}</a> ›
    <a href="${q('category', listing.category)}" data-link>${listing.category.toLowerCase()}</a>
  </nav>

  <article class="posting">
    <div class="posting-bar">
      ${listing.mine ? html`
        <a class="btn" href="/edit/${listing.id}" data-link>edit posting</a>
        <button class="btn btn-ghost" type="button" id="delete-btn">delete</button>
        <span class="mine-note">this is your posting</span>`
      : html`<button class="btn" type="button" id="reply-btn" aria-expanded="false">reply</button>`}
      <span class="posting-bar-spacer"></span>
      ${listing.mine ? '' : html`<button class="linkish flag-toggle" type="button" id="flag-btn" aria-expanded="false">⚑ flag</button>`}
    </div>

    <div class="reply-panel" id="reply-panel" hidden></div>
    <form class="flag-panel" id="flag-panel" hidden>
      <p>Why should this be removed? Postings flagged by several people are hidden automatically.</p>
      ${Object.entries(FLAG_REASONS).map(([v, label], i) => html`<label class="check"><input type="radio" name="reason" value="${v}" ${i === 0 ? 'checked' : ''}> ${label}</label>`)}
      <div><button class="btn btn-ghost" type="submit">send flag</button></div>
    </form>

    <h1 class="posting-title">
      <span>${listing.title}</span>
      <span class="posting-price">${money(listing.price)}</span>
      <span class="posting-where">(${listing.college})</span>
    </h1>

    <div class="posting-body">
      <div class="gallery-viewer">
        ${imgs.length ? html`
          <div class="stage">
            <img id="stage-img" src="/images/${imgs[0].id}/full" alt="Photo 1 of ${imgs.length}: ${listing.title}" width="${imgs[0].width}" height="${imgs[0].height}">
            ${imgs.length > 1 ? html`
              <button class="stage-nav prev" type="button" aria-label="Previous photo">‹</button>
              <button class="stage-nav next" type="button" aria-label="Next photo">›</button>
              <span class="stage-count" id="stage-count">1 / ${imgs.length}</span>` : ''}
          </div>
          ${imgs.length > 1 ? html`
            <div class="thumbs">
              ${imgs.map((im, i) => html`<button type="button" class="thumb-btn" data-i="${i}" aria-label="Show photo ${i + 1}" aria-current="${i === 0}">
                <img src="/images/${im.id}/thumb" alt="" loading="lazy" width="400" height="300"></button>`)}
            </div>` : ''}`
        : html`<div class="no-photo-big">${icon(listing.category, 56)}<span>no photos</span></div>`}
      </div>

      <aside class="posting-side">
        <dl class="attrs">
          <dt>price</dt><dd>${money(listing.price)}</dd>
          <dt>category</dt><dd><a href="${q('category', listing.category)}" data-link>${listing.category.toLowerCase()}</a></dd>
          <dt>campus</dt><dd><a href="${q('college', listing.college)}" data-link>${listing.college}</a>, ${listing.state}</dd>
          <dt>seller</dt><dd>${listing.sellerName ?? 'anonymous'}</dd>
        </dl>
        <div class="note small">Meet on campus in a public place. Don’t send money before you’ve seen the item. <a href="/safety" data-link>Safety tips</a></div>
      </aside>
    </div>

    <section class="posting-text">${listing.description}</section>

    <footer class="posting-meta">
      <span>post id: ${listing.id}</span>
      <span>posted: <time datetime="${listing.createdAt}" title="${longDate(listing.createdAt)}">${timeAgo(listing.createdAt)}</time></span>
      ${new Date(listing.updatedAt) - new Date(listing.createdAt) > 60000
        ? html`<span>updated: <time datetime="${listing.updatedAt}" title="${longDate(listing.updatedAt)}">${timeAgo(listing.updatedAt)}</time></span>` : ''}
    </footer>
  </article>`;

  // ---- photo viewer ----
  if (imgs.length > 1) {
    let cur = 0;
    const show = (i) => {
      cur = (i + imgs.length) % imgs.length;
      const img = $('#stage-img');
      img.src = `/images/${imgs[cur].id}/full`;
      img.width = imgs[cur].width;
      img.height = imgs[cur].height;
      img.alt = `Photo ${cur + 1} of ${imgs.length}: ${listing.title}`;
      $('#stage-count').textContent = `${cur + 1} / ${imgs.length}`;
      $$('.thumb-btn').forEach((b, j) => b.setAttribute('aria-current', String(j === cur)));
    };
    $('.stage-nav.prev').addEventListener('click', () => show(cur - 1));
    $('.stage-nav.next').addEventListener('click', () => show(cur + 1));
    $$('.thumb-btn').forEach((b) => b.addEventListener('click', () => show(Number(b.dataset.i))));
    const onKey = (e) => {
      if (!document.contains($('#stage-img'))) return document.removeEventListener('keydown', onKey);
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'ArrowLeft') show(cur - 1);
      if (e.key === 'ArrowRight') show(cur + 1);
    };
    document.addEventListener('keydown', onKey);
    let x0 = null; // swipe on touch screens
    const stage = $('.stage');
    stage.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 40) show(cur + (dx < 0 ? 1 : -1));
      x0 = null;
    });
  }

  // ---- reply ----
  $('#reply-btn')?.addEventListener('click', async () => {
    if (!requireLogin('Sign in to see the seller’s contact info.')) return;
    const panel = $('#reply-panel');
    const btn = $('#reply-btn');
    if (!panel.hidden) { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); return; }
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    panel.innerHTML = '<p>Loading…</p>';
    try {
      const { email, name } = await api(`/listings/${listing.id}/contact`);
      const subject = `${listing.title} - ${money(listing.price)} (lilyqoo)`;
      const body = `Hi ${name},\n\nI saw your “${listing.title}” posting on lilyqoo and I’m interested. Is it still available?\n\n${location.href}\n\nThanks,\n${store.user.name}`;
      const mailto = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      panel.innerHTML = html`
        <p><strong>Contact ${name}</strong></p>
        <p class="reply-email"><a href="${mailto}">${email}</a> <button type="button" class="linkish" id="copy-email">copy</button></p>
        <p><a class="btn" href="${mailto}">open in my email app</a></p>
        <p class="small muted">Mention which posting you mean. Never share passwords, codes or bank details.</p>`;
      $('#copy-email').addEventListener('click', () => navigator.clipboard.writeText(email).then(() => toast('Email copied.')));
    } catch (err) {
      panel.innerHTML = html`<p class="error">${err.message}</p>`;
    }
  });

  // ---- flag ----
  $('#flag-btn')?.addEventListener('click', () => {
    if (!requireLogin('Sign in to flag a posting.')) return;
    const panel = $('#flag-panel');
    panel.hidden = !panel.hidden;
    $('#flag-btn').setAttribute('aria-expanded', String(!panel.hidden));
  });
  $('#flag-panel').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/listings/${listing.id}/flag`, { method: 'POST', json: { reason: new FormData(e.target).get('reason') } });
      e.target.hidden = true;
      $('#flag-btn').textContent = '⚑ flagged';
      $('#flag-btn').disabled = true;
      toast('Thanks — your flag was recorded.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // ---- owner ----
  $('#delete-btn')?.addEventListener('click', async () => {
    if (!confirm(`Delete “${listing.title}”? This can’t be undone.`)) return;
    try {
      await api(`/listings/${listing.id}`, { method: 'DELETE' });
      toast('Posting deleted.');
      navigate('/account', { replace: true });
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
