import { api, store } from '../api.js';
import { $, $$, html, money, shortDate, thumb } from '../util.js';
import { galleryCard, listingUrl } from './home.js';
import { navigate } from '../main.js';

const MODE_KEY = 'lilyqoo.view';
const MODES = ['list', 'thumb', 'gallery'];
const SORTS = { newest: 'newest', price_asc: 'price ↑', price_desc: 'price ↓' };

const row = (l, withThumb) => html`
  <li class="result-row${withThumb ? ' with-thumb' : ''}">
    ${withThumb ? html`<a href="${listingUrl(l)}" data-link tabindex="-1" aria-hidden="true">${thumb(l, 'thumb sm')}</a>` : ''}
    <span class="result-info">
      <time datetime="${l.createdAt}" title="${new Date(l.createdAt).toLocaleString()}">${shortDate(l.createdAt)}</time>
      <a class="result-title" href="${listingUrl(l)}" data-link>${l.title}</a>
      <span class="result-price">${money(l.price)}</span>
      <span class="result-where">(${l.college})</span>
      ${l.imageCount ? html`<span class="pic-tag" title="${l.imageCount} photos">pic</span>` : ''}
    </span>
  </li>`;

export async function renderSearch(view, ctx) {
  const p = ctx.params;
  const catalog = store.catalog;
  const page = Math.max(1, Number(p.get('page')) || 1);
  const query = new URLSearchParams();
  for (const k of ['q', 'category', 'college', 'state', 'min', 'max', 'photo', 'sort']) if (p.get(k)) query.set(k, p.get(k));
  query.set('page', page);

  const data = await api(`/listings?${query}`);
  if (!ctx.isCurrent()) return;

  const mode = MODES.includes(localStorage.getItem(MODE_KEY)) ? localStorage.getItem(MODE_KEY) : 'thumb';
  const category = p.get('category');
  const where = p.get('college') || p.get('state');
  const heading = [category?.toLowerCase() ?? 'for sale', where ? `near ${where}` : 'all campuses'].join(' · ');
  ctx.setTitle(p.get('q') ? `“${p.get('q')}” ${heading}` : heading);
  const location = p.get('college') ? `college:${p.get('college')}` : p.get('state') ? `state:${p.get('state')}` : '';
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const pageLink = (n) => { const q = new URLSearchParams(p); q.set('page', n); return `/search?${q}`; };
  const first = (page - 1) * data.pageSize + 1;

  const results = !data.listings.length
    ? html`<div class="empty">
        <p>No listings match. Try fewer filters, or <a href="/search" data-link>see everything</a>.</p>
        <p><a class="btn" href="/post" data-link>post one yourself</a></p>
      </div>`
    : mode === 'gallery'
      ? html`<ul class="gallery">${data.listings.map(galleryCard)}</ul>`
      : html`<ul class="results">${data.listings.map((l) => row(l, mode === 'thumb'))}</ul>`;

  view.innerHTML = html`
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/" data-link>lilyqoo</a> › <a href="/search" data-link>for sale</a>${category ? html` › <span>${category.toLowerCase()}</span>` : ''}</nav>
  <div class="search-layout">
    <form class="filters" id="filters">
      <label class="filter-label" for="f-q">search titles &amp; descriptions</label>
      <input type="search" id="f-q" name="q" value="${p.get('q') ?? ''}" placeholder="mini fridge, calc book…">

      <label class="filter-label" for="f-cat">category</label>
      <select id="f-cat" name="category">
        <option value="">all for sale</option>
        ${catalog.categories.map((c) => html`<option value="${c.name}" ${c.name === category ? 'selected' : ''}>${c.name.toLowerCase()}</option>`)}
      </select>

      <label class="filter-label" for="f-loc">campus</label>
      <select id="f-loc" name="location">
        <option value="">all campuses</option>
        ${catalog.states.map((s) => html`
          <optgroup label="${s}">
            <option value="state:${s}" ${location === `state:${s}` ? 'selected' : ''}>all of ${s}</option>
            ${catalog.colleges.filter((c) => c.state === s).map((c) => html`<option value="college:${c.name}" ${location === `college:${c.name}` ? 'selected' : ''}>${c.name}</option>`)}
          </optgroup>`)}
      </select>

      <span class="filter-label">price</span>
      <div class="price-range">
        <input type="number" name="min" min="0" inputmode="numeric" placeholder="min" value="${p.get('min') ?? ''}" aria-label="Minimum price">
        <span>–</span>
        <input type="number" name="max" min="0" inputmode="numeric" placeholder="max" value="${p.get('max') ?? ''}" aria-label="Maximum price">
      </div>

      <label class="check"><input type="checkbox" name="photo" value="1" ${p.get('photo') === '1' ? 'checked' : ''}> has photos</label>

      <div class="filter-actions">
        <button class="btn" type="submit">apply</button>
        <a href="/search" data-link class="reset">reset</a>
      </div>
    </form>

    <section class="results-pane">
      <div class="results-bar">
        <h1 class="results-heading">${p.get('q') ? html`“${p.get('q')}” in ` : ''}${heading}</h1>
        <div class="results-tools">
          <label class="sr" for="sort">sort</label>
          <select id="sort" aria-label="Sort">
            ${Object.entries(SORTS).map(([v, label]) => html`<option value="${v}" ${(p.get('sort') || 'newest') === v ? 'selected' : ''}>${label}</option>`)}
          </select>
          <div class="seg" role="group" aria-label="View">
            ${MODES.map((m) => html`<button type="button" data-mode="${m}" aria-pressed="${m === mode}">${m}</button>`)}
          </div>
        </div>
      </div>
      <p class="results-count">${data.total ? `${first}–${first + data.listings.length - 1} of ${data.total}` : '0 results'}</p>
      ${results}
      ${pages > 1 ? html`
        <nav class="pager" aria-label="Pages">
          ${page > 1 ? html`<a href="${pageLink(page - 1)}" data-link>‹ prev</a>` : html`<span></span>`}
          <span>page ${page} of ${pages}</span>
          ${page < pages ? html`<a href="${pageLink(page + 1)}" data-link>next ›</a>` : html`<span></span>`}
        </nav>` : ''}
    </section>
  </div>`;

  const apply = (changes = {}) => {
    const form = new FormData($('#filters'));
    const next = new URLSearchParams();
    for (const k of ['q', 'category', 'min', 'max', 'photo']) { const v = String(form.get(k) ?? '').trim(); if (v) next.set(k, v); }
    const loc = String(form.get('location') ?? '');
    if (loc) next.set(loc.split(':')[0], loc.slice(loc.indexOf(':') + 1));
    const sort = $('#sort').value;
    if (sort !== 'newest') next.set('sort', sort);
    for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k);
    navigate(`/search?${next}`);
  };

  $('#filters').addEventListener('submit', (e) => { e.preventDefault(); apply(); });
  $$('#f-cat, #f-loc, #filters [name=photo]').forEach((el) => el.addEventListener('change', () => apply()));
  $('#sort').addEventListener('change', () => apply());
  $$('.seg button').forEach((b) => b.addEventListener('click', () => {
    localStorage.setItem(MODE_KEY, b.dataset.mode);
    renderSearch(view, ctx);
  }));
}
