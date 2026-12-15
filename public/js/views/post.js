import { api, store } from '../api.js';
import { $, $$, html, toast } from '../util.js';
import { navigate, requireLogin } from '../main.js';
import { listingUrl } from './home.js';
import { resendVerification } from './email.js';

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_EDGE = 2000;

// Shrink big photos in the browser before upload, so phone pictures send fast on campus Wi-Fi.
// The server re-encodes everything anyway; this only saves bandwidth.
async function shrink(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 2 * 1024 * 1024) { bmp.close(); return file; }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

export async function renderPost(view, ctx) {
  const editId = ctx.match[1] && /^\d+$/.test(ctx.match[1]) ? ctx.match[1] : null;
  if (!requireLogin(editId ? 'Sign in to edit your posting.' : 'Sign in or create an account to post.')) return;
  const catalog = store.catalog;

  let listing = null;
  if (editId) {
    try {
      ({ listing } = await api(`/listings/${editId}`));
    } catch (err) {
      if (err.status !== 404) throw err;
    }
    // Hidden or expired postings aren't public, so fall back to the owner's own list.
    if (!listing) listing = (await api('/me/listings')).listings.find((l) => l.id === editId) ?? null;
    if (listing && !listing.images) listing.images = [];
    if (!ctx.isCurrent()) return;
    if (!listing || (listing.mine === false)) {
      view.innerHTML = html`<section class="page narrow"><h1>Can’t edit that posting</h1><p>It doesn’t exist or isn’t yours. <a href="/account" data-link>Your postings</a></p></section>`;
      return;
    }
  }
  ctx.setTitle(editId ? 'edit posting' : 'create a posting');
  if (!editId && store.needsVerification) {
    view.innerHTML = html`
      <section class="page narrow center-page">
        <h1>Confirm your email first</h1>
        <p>To keep spam off lilyqoo, new accounts confirm their email before posting. We sent a link to <strong>${store.user.email}</strong>.</p>
        <p><button class="btn btn-primary" type="button" id="resend-post">send it again</button></p>
        <p class="small muted">Already clicked it? <a href="/post" data-link>Reload this page</a>.</p>
      </section>`;
    $('#resend-post').addEventListener('click', resendVerification);
    await store.loadUser(); // they may have confirmed in another tab
    if (ctx.isCurrent() && !store.needsVerification) { renderNav(); renderPost(view, ctx); }
    return;
  }

  const existing = listing ? [...listing.images] : [];
  const queued = []; // { file, url }
  const defaults = listing ?? { college: store.user.college ?? '' };

  view.innerHTML = html`
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/" data-link>lilyqoo</a> › <span>${editId ? 'edit posting' : 'create posting'}</span></nav>
  <section class="page form-page">
    <h1>${editId ? 'Edit your posting' : 'Create a posting'}</h1>
    <p class="muted">Posting as <strong>${store.user.name}</strong>. Buyers reach you at ${store.user.email} after signing in; your email is never shown publicly.</p>

    <form id="post-form" class="stack" novalidate>
      <div class="grid-2">
        <div class="field">
          <label for="f-category">category</label>
          <select id="f-category" name="category" required>
            <option value="" disabled ${defaults.category ? '' : 'selected'}>choose…</option>
            ${catalog.categories.map((c) => html`<option value="${c.name}" ${c.name === defaults.category ? 'selected' : ''}>${c.name.toLowerCase()} — ${c.desc.toLowerCase()}</option>`)}
          </select>
          <div class="field-error" data-for="category"></div>
        </div>
        <div class="field">
          <label for="f-college">campus</label>
          <select id="f-college" name="college" required>
            <option value="" disabled ${defaults.college ? '' : 'selected'}>choose…</option>
            ${catalog.states.map((s) => html`<optgroup label="${s}">${catalog.colleges.filter((c) => c.state === s).map((c) => html`<option value="${c.name}" ${c.name === defaults.college ? 'selected' : ''}>${c.name}</option>`)}</optgroup>`)}
          </select>
          <div class="field-error" data-for="college"></div>
        </div>
      </div>

      <div class="grid-title">
        <div class="field">
          <label for="f-title">posting title</label>
          <input id="f-title" name="title" maxlength="70" required value="${defaults.title ?? ''}" placeholder="e.g. IKEA desk + chair" autocomplete="off">
          <div class="field-error" data-for="title"></div>
        </div>
        <div class="field">
          <label for="f-price">price ($)</label>
          <input id="f-price" name="price" type="number" min="0" max="${catalog.maxPrice}" step="1" inputmode="numeric" required value="${defaults.price ?? ''}" placeholder="0 = free">
          <div class="field-error" data-for="price"></div>
        </div>
      </div>

      <div class="field">
        <label for="f-description">description</label>
        <textarea id="f-description" name="description" rows="8" maxlength="2000" required placeholder="Condition, size or model, why you’re selling, where to pick it up…">${defaults.description ?? ''}</textarea>
        <div class="field-hint"><span id="desc-count">0</span> / 2000</div>
        <div class="field-error" data-for="description"></div>
      </div>

      <fieldset class="field photos-field">
        <legend>photos <span class="muted">(up to ${catalog.maxImages} · the first is the cover)</span></legend>
        <div class="photo-grid" id="photo-grid"></div>
        <label class="dropzone" id="dropzone">
          <input type="file" id="f-photos" accept="${ACCEPT.join(',')}" multiple>
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="12" cy="12.5" r="3.5"/><path d="M8 5l1.5-2h5L16 5"/></svg>
          <span><strong>add photos</strong> — click or drag them here</span>
          <span class="muted small">JPEG, PNG, WebP, GIF or AVIF, up to 10 MB each. Location data is removed.</span>
        </label>
      </fieldset>

      <div class="hp" aria-hidden="true"><label for="f-website">Website</label><input id="f-website" name="website" tabindex="-1" autocomplete="off"></div>

      <div class="form-actions">
        <a href="${listing ? listingUrl(listing) : '/'}" data-link class="btn btn-ghost">cancel</a>
        <button type="submit" class="btn btn-primary" id="submit">${editId ? 'save changes' : 'publish'}</button>
      </div>
    </form>
  </section>`;

  const form = $('#post-form');
  const grid = $('#photo-grid');
  const fileInput = $('#f-photos');
  const total = () => existing.length + queued.length;

  const desc = $('#f-description');
  const updateCount = () => { $('#desc-count').textContent = desc.value.length; };
  desc.addEventListener('input', updateCount);
  updateCount();

  function drawPhotos() {
    const items = [
      ...existing.map((im, i) => html`
        <figure class="photo-item" data-kind="existing" data-i="${i}">
          <img src="/images/${im.id}/thumb" alt="Photo ${i + 1}">
          ${i === 0 ? html`<span class="cover-tag">cover</span>` : html`<button type="button" class="photo-act" data-act="cover" title="Make this the cover">★ cover</button>`}
          <button type="button" class="photo-del" data-act="delete" aria-label="Remove photo ${i + 1}">×</button>
        </figure>`),
      ...queued.map((q, i) => html`
        <figure class="photo-item pending" data-kind="queued" data-i="${i}">
          <img src="${q.url}" alt="New photo ${i + 1}">
          ${existing.length === 0 && i === 0 ? html`<span class="cover-tag">cover</span>` : ''}
          <span class="pending-tag">new</span>
          <button type="button" class="photo-del" data-act="delete" aria-label="Remove new photo ${i + 1}">×</button>
        </figure>`)
    ];
    grid.innerHTML = html`${items}`;
    grid.hidden = items.length === 0;
    $('#dropzone').hidden = total() >= catalog.maxImages;
  }

  function addFiles(files) {
    const room = catalog.maxImages - total();
    const list = [...files];
    const rejected = list.filter((f) => !ACCEPT.includes(f.type) || f.size > MAX_BYTES);
    const ok = list.filter((f) => !rejected.includes(f)).slice(0, Math.max(0, room));
    for (const file of ok) queued.push({ file, url: URL.createObjectURL(file) });
    if (rejected.length) toast(`${rejected.length} file(s) skipped — photos must be JPEG, PNG, WebP, GIF or AVIF under 10 MB.`, 'error');
    else if (list.length > ok.length) toast(`Only ${catalog.maxImages} photos per posting.`, 'error');
    drawPhotos();
  }

  fileInput.addEventListener('change', () => { addFiles(fileInput.files); fileInput.value = ''; });
  const dz = $('#dropzone');
  ['dragenter', 'dragover'].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => dz.addEventListener(t, () => dz.classList.remove('over')));
  dz.addEventListener('drop', (e) => { e.preventDefault(); addFiles(e.dataTransfer.files); });

  grid.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const item = btn.closest('.photo-item');
    const i = Number(item.dataset.i);
    if (item.dataset.kind === 'queued') {
      URL.revokeObjectURL(queued[i].url);
      queued.splice(i, 1);
      return drawPhotos();
    }
    // Changes to saved photos apply right away.
    const im = existing[i];
    btn.disabled = true;
    try {
      if (btn.dataset.act === 'delete') {
        if (!confirm('Remove this photo from the posting?')) { btn.disabled = false; return; }
        await api(`/listings/${listing.id}/images/${im.id}`, { method: 'DELETE' });
        existing.splice(i, 1);
      } else {
        await api(`/listings/${listing.id}/images/${im.id}/cover`, { method: 'POST' });
        existing.splice(i, 1);
        existing.unshift(im);
      }
      drawPhotos();
    } catch (err) {
      btn.disabled = false;
      toast(err.message, 'error');
    }
  });
  drawPhotos();

  const setErrors = (fields = {}) => {
    $$('.field-error', form).forEach((el) => { el.textContent = fields[el.dataset.for] || ''; });
    const firstBad = Object.keys(fields)[0];
    if (firstBad) form.querySelector(`[name=${firstBad}]`)?.focus();
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    delete data.photos;
    const local = {};
    if (!data.category) local.category = 'Pick a category.';
    if (!data.college) local.college = 'Pick a campus.';
    if (!String(data.title).trim()) local.title = 'Give it a title.';
    if (data.price === '') local.price = 'Enter a price (0 for free).';
    if (!String(data.description).trim()) local.description = 'Describe the item.';
    setErrors(local);
    if (Object.keys(local).length) return;

    const submit = $('#submit');
    submit.disabled = true;
    submit.textContent = 'saving…';
    let id = listing?.id;
    try {
      if (id) await api(`/listings/${id}`, { method: 'PUT', json: data });
      else id = (await api('/listings', { method: 'POST', json: data })).listing?.id;
    } catch (err) {
      setErrors(err.fields);
      toast(err.message, 'error');
      submit.disabled = false;
      submit.textContent = editId ? 'save changes' : 'publish';
      return;
    }
    if (!id) { navigate('/'); return; } // honeypot tripped

    if (queued.length) {
      submit.textContent = `uploading ${queued.length} photo${queued.length > 1 ? 's' : ''}…`;
      try {
        const body = new FormData();
        for (const q of queued) body.append('photos', await shrink(q.file));
        await api(`/listings/${id}/images`, { method: 'POST', form: body });
        queued.forEach((q) => URL.revokeObjectURL(q.url));
      } catch (err) {
        toast(`Posting saved, but the photos didn’t upload: ${err.message}`, 'error');
        navigate(`/edit/${id}`, { replace: true });
        return;
      }
    }
    toast(editId ? 'Changes saved.' : 'Your posting is live!');
    navigate(`/listing/${id}`, { replace: true });
  });
}
