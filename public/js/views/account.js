import { api, store } from '../api.js';
import { $, $$, html, money, shortDate, thumb, toast } from '../util.js';
import { requireLogin } from '../main.js';
import { listingUrl } from './home.js';

const daysLeft = (iso) => Math.max(0, Math.ceil((new Date(iso) - Date.now()) / 86400000));

function status(l) {
  if (l.hidden) return html`<span class="status bad" title="Several people flagged this posting">hidden — flagged</span>`;
  const d = daysLeft(l.expiresAt);
  if (d === 0) return html`<span class="status bad">expired</span>`;
  return html`<span class="status ${d <= 7 ? 'warn' : 'ok'}">active · ${d} day${d === 1 ? '' : 's'} left</span>`;
}

export async function renderAccount(view, ctx) {
  if (!requireLogin()) return;
  const { listings } = await api('/me/listings');
  if (!ctx.isCurrent()) return;
  ctx.setTitle('my account');
  const u = store.user;

  view.innerHTML = html`
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/" data-link>lilyqoo</a> › <span>my account</span></nav>
  <section class="page">
    <div class="account-head">
      <div>
        <h1>${u.name}</h1>
        <p class="muted">${u.email}${u.college ? html` · ${u.college}` : ''}
          · ${u.emailVerified ? html`<span class="status ok">email confirmed</span>` : html`<span class="status warn">email not confirmed</span>`}</p>
      </div>
      <a class="btn btn-primary" href="/post" data-link>+ new posting</a>
    </div>

    <h2 class="box-head">your postings (${listings.length})</h2>
    ${listings.length ? html`
      <table class="my-table">
        <thead><tr><th></th><th>posting</th><th>price</th><th>posted</th><th>status</th><th><span class="sr">actions</span></th></tr></thead>
        <tbody>
          ${listings.map((l) => html`
            <tr data-id="${l.id}">
              <td>${thumb(l, 'thumb xs')}</td>
              <td>${l.hidden || daysLeft(l.expiresAt) === 0 ? html`<span>${l.title}</span>` : html`<a href="${listingUrl(l)}" data-link>${l.title}</a>`}
                <div class="muted small">${l.category.toLowerCase()} · ${l.college} · ${l.imageCount} photo${l.imageCount === 1 ? '' : 's'}</div></td>
              <td>${money(l.price)}</td>
              <td>${shortDate(l.createdAt)}</td>
              <td>${status(l)}</td>
              <td class="row-actions">
                <a href="/edit/${l.id}" data-link>edit</a>
                ${!l.hidden && daysLeft(l.expiresAt) <= 14 ? html`<button type="button" class="linkish" data-act="renew">renew</button>` : ''}
                <button type="button" class="linkish danger" data-act="delete">delete</button>
              </td>
            </tr>`)}
        </tbody>
      </table>`
    : html`<p class="empty">You haven’t posted anything yet. <a href="/post" data-link>Create your first posting</a>.</p>`}
    <p class="small muted">Postings stay up for 60 days. Renew one in its last two weeks to keep it up.</p>

    <details class="settings" id="pw-details">
      <summary>change password</summary>
      <form id="pw-form" class="stack narrow-form" novalidate>
        <div class="field">
          <label for="pw-current">current password</label>
          <input id="pw-current" name="current" type="password" required autocomplete="current-password">
          <div class="field-error" data-for="current"></div>
        </div>
        <div class="field">
          <label for="pw-new">new password</label>
          <input id="pw-new" name="password" type="password" required minlength="8" autocomplete="new-password">
          <div class="field-hint">at least 8 characters · other devices will be signed out</div>
          <div class="field-error" data-for="password"></div>
        </div>
        <div><button class="btn btn-primary" type="submit">update password</button>
          <a class="small" href="/forgot" data-link id="forgot-current">forgot it?</a></div>
      </form>
    </details>
  </section>`;

  $('#forgot-current').addEventListener('click', () => {
    try { sessionStorage.setItem('lilyqoo.forgotEmail', u.email); } catch { /* storage off */ }
  });
  $('#pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    $$('.field-error', form).forEach((el) => { el.textContent = ''; });
    if (form.password.value.length < 8) { form.querySelector('[data-for=password]').textContent = 'Use at least 8 characters.'; return; }
    form.querySelector('button').disabled = true;
    try {
      await api('/auth/password', { method: 'POST', json: { current: form.current.value, password: form.password.value } });
      form.reset();
      $('#pw-details').open = false;
      toast('Password updated. Other devices were signed out.');
    } catch (err) {
      if (err.fields) for (const [k, m] of Object.entries(err.fields)) { const el = form.querySelector(`[data-for=${k}]`); if (el) el.textContent = m; }
      else toast(err.message, 'error');
    } finally {
      form.querySelector('button').disabled = false;
    }
  });

  $('.my-table')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const id = btn.closest('tr').dataset.id;
    const l = listings.find((x) => x.id === id);
    if (btn.dataset.act === 'delete' && !confirm(`Delete “${l.title}”? This can’t be undone.`)) return;
    btn.disabled = true;
    try {
      if (btn.dataset.act === 'delete') await api(`/listings/${id}`, { method: 'DELETE' });
      else await api(`/listings/${id}/renew`, { method: 'POST' });
      toast(btn.dataset.act === 'delete' ? 'Posting deleted.' : 'Renewed for 60 days.');
      renderAccount(view, ctx);
    } catch (err) {
      btn.disabled = false;
      toast(err.message, 'error');
    }
  });
}
