import { api, store } from '../api.js';
import { html, money, timeAgo, thumb, icon, slug } from '../util.js';

export const listingUrl = (l) => `/listing/${l.id}/${slug(l.title)}`;

// One result card, used on the home page and in gallery view.
export const galleryCard = (l) => html`
  <li class="gcard">
    <a href="${listingUrl(l)}" data-link>
      ${thumb(l)}
      <span class="gcard-body">
        <span class="gcard-price">${money(l.price)}</span>
        <span class="gcard-title">${l.title}</span>
        <span class="gcard-meta">${l.college} · ${timeAgo(l.createdAt)}</span>
      </span>
    </a>
  </li>`;

export async function renderHome(view, ctx) {
  const [catalog, newest] = await Promise.all([store.loadCatalog(true), api('/listings?page=1')]);
  if (!ctx.isCurrent()) return;
  const counts = catalog.counts;

  view.innerHTML = html`
  <div class="home">
    <aside class="home-left">
      <a class="btn btn-block" href="/post" data-link>create a posting</a>
      <ul class="plain-list">
        <li><a href="${store.user ? '/account' : '/login'}" data-link>my account</a></li>
        <li><a href="/search" data-link>all listings (${counts.listings})</a></li>
        <li><a href="/search?photo=1" data-link>with photos</a></li>
        <li><a href="/search?max=0" data-link>free stuff</a></li>
      </ul>
      <h4>browse by state</h4>
      <ul class="plain-list">
        ${catalog.states.map((s) => html`<li><a href="/search?state=${encodeURIComponent(s)}" data-link>${s}</a></li>`)}
      </ul>
      <div class="note">
        <strong>Stay safe:</strong> meet in a public spot on campus, inspect before you pay, and never wire money.
        <a href="/safety" data-link>More tips</a>
      </div>
    </aside>

    <section class="home-main">
      <div class="home-intro">
        <h1>Buy and sell, without leaving campus.</h1>
        <p>${counts.listings} listings live across ${counts.campuses} campuses in Virginia, DC &amp; Maryland.</p>
      </div>

      <div class="box">
        <h2 class="box-head"><a href="/search" data-link>for sale</a></h2>
        <ul class="cat-cols">
          ${catalog.categories.map((c) => html`
            <li><a href="/search?category=${encodeURIComponent(c.name)}" data-link>
              ${icon(c.name, 18)}<span class="cat-name">${c.name.toLowerCase()}</span>
              <span class="count">${counts.byCategory[c.name] ?? 0}</span>
            </a></li>`)}
        </ul>
      </div>

      <div class="box">
        <h2 class="box-head"><a href="/search" data-link>newest postings</a></h2>
        ${newest.listings.length
          ? html`<ul class="gallery">${newest.listings.slice(0, 12).map(galleryCard)}</ul>
                 <p class="more"><a href="/search" data-link>see all ${newest.total} listings →</a></p>`
          : html`<p class="empty">Nothing posted yet. <a href="/post" data-link>Be the first</a> — it takes a minute.</p>`}
      </div>
    </section>

    <aside class="home-right">
      <h4>campuses</h4>
      ${catalog.states.map((s) => html`
        <h5><a href="/search?state=${encodeURIComponent(s)}" data-link>${s}</a></h5>
        <ul class="plain-list">
          ${catalog.colleges.filter((c) => c.state === s).map((c) => html`<li><a href="/search?college=${encodeURIComponent(c.name)}" data-link>${c.name}</a></li>`)}
        </ul>`)}
    </aside>
  </div>`;
}
