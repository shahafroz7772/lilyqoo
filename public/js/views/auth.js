import { api, store } from '../api.js';
import { $, $$, html, toast } from '../util.js';
import { navigate, renderNav } from '../main.js';

// Only follow "next" back to a page on this site.
const safeNext = (v) => (v && v.startsWith('/') && !v.startsWith('//') ? v : '/');

export async function renderAuth(view, ctx) {
  const mode = ctx.match[1]; // 'login' | 'signup'
  const next = safeNext(ctx.params.get('next'));
  if (store.user) { navigate(next, { replace: true }); return; }
  ctx.setTitle(mode === 'login' ? 'sign in' : 'create account');
  const other = mode === 'login' ? 'signup' : 'login';
  const nextQs = next !== '/' ? `?next=${encodeURIComponent(next)}` : '';

  view.innerHTML = html`
  <section class="page auth-page">
    <div class="auth-tabs" role="tablist">
      <a href="/login${nextQs}" data-link role="tab" aria-selected="${mode === 'login'}">sign in</a>
      <a href="/signup${nextQs}" data-link role="tab" aria-selected="${mode === 'signup'}">create account</a>
    </div>
    <form id="auth-form" class="stack" novalidate>
      ${mode === 'signup' ? html`
        <div class="field">
          <label for="a-name">name buyers will see</label>
          <input id="a-name" name="name" maxlength="40" required autocomplete="nickname" placeholder="e.g. Sam">
          <div class="field-error" data-for="name"></div>
        </div>` : ''}
      <div class="field">
        <label for="a-email">email</label>
        <input id="a-email" name="email" type="email" required autocomplete="email" placeholder="you@college.edu">
        <div class="field-error" data-for="email"></div>
      </div>
      <div class="field">
        <label for="a-password">password</label>
        <input id="a-password" name="password" type="password" required minlength="${mode === 'signup' ? 8 : 1}"
          autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}">
        ${mode === 'signup' ? html`<div class="field-hint">at least 8 characters</div>` : ''}
        <div class="field-error" data-for="password"></div>
      </div>
      ${mode === 'signup' ? html`
        <div class="field">
          <label for="a-college">your campus <span class="muted">(optional — pre-fills your postings)</span></label>
          <select id="a-college" name="college">
            <option value="">—</option>
            ${store.catalog.states.map((s) => html`<optgroup label="${s}">${store.catalog.colleges.filter((c) => c.state === s).map((c) => html`<option>${c.name}</option>`)}</optgroup>`)}
          </select>
          <div class="field-error" data-for="college"></div>
        </div>
        <p class="small muted">By creating an account you agree to the <a href="/terms" data-link>terms</a>. Your email is only shared with signed-in buyers who reply to your postings.</p>` : ''}
      ${mode === 'login' ? html`<p class="small forgot-link"><a href="/forgot" data-link id="forgot-link">forgot password?</a></p>` : ''}
      <p class="form-error error" id="form-error" role="alert" hidden></p>
      <button class="btn btn-primary btn-block" type="submit" id="auth-submit">${mode === 'login' ? 'sign in' : 'create account'}</button>
      <p class="small center">${mode === 'login' ? 'New here?' : 'Already have an account?'} <a href="/${other}${nextQs}" data-link>${mode === 'login' ? 'Create an account' : 'Sign in'}</a></p>
    </form>
  </section>`;

  const form = $('#auth-form');
  form.querySelector('input').focus();
  // Carry the typed email to the reset form without putting it in the URL (history, server logs).
  $('#forgot-link')?.addEventListener('click', () => {
    try { sessionStorage.setItem('lilyqoo.forgotEmail', form.email.value.trim()); } catch { /* storage off */ }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    $$('.field-error', form).forEach((el) => { el.textContent = ''; });
    $('#form-error').hidden = true;
    const btn = $('#auth-submit');
    btn.disabled = true;
    try {
      const { user, verificationSent } = await api(`/auth/${mode}`, { method: 'POST', json: Object.fromEntries(new FormData(form)) });
      await store.loadUser();
      renderNav();
      if (mode === 'login') toast(`Welcome back, ${user.name}.`);
      else if (store.needsVerification) {
        toast(verificationSent === false
          ? 'Account created, but we couldn’t send the confirmation email. Use “resend link” at the top.'
          : `Welcome, ${user.name}! Check ${user.email} for a link to confirm your email.`, verificationSent === false ? 'error' : '');
      } else toast(`Welcome to lilyqoo, ${user.name}!`);
      navigate(next, { replace: true });
    } catch (err) {
      btn.disabled = false;
      if (err.fields) for (const [k, msg] of Object.entries(err.fields)) { const el = form.querySelector(`[data-for=${k}]`); if (el) el.textContent = msg; }
      else { $('#form-error').textContent = err.message; $('#form-error').hidden = false; }
    }
  });
}
