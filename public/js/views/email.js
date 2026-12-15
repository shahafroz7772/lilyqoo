import { api, store } from '../api.js';
import { $, html, toast } from '../util.js';
import { navigate, renderNav } from '../main.js';

// The token arrives in the link's query string; drop it from the address bar right away
// so it doesn't linger in history or get shared by accident.
function takeToken(ctx) {
  const token = ctx.params.get('token') ?? '';
  if (token) history.replaceState({}, '', location.pathname);
  return token;
}

export async function renderVerify(view, ctx) {
  ctx.setTitle('confirm email');
  const token = takeToken(ctx);
  view.innerHTML = html`<section class="page narrow center-page"><h1>Confirming your email…</h1></section>`;
  try {
    if (!token) throw new Error('This link is missing its code. Open the link from your email again.');
    const { user } = await api('/auth/verify', { method: 'POST', json: { token } });
    if (store.user?.id === user.id) { store.user = { ...store.user, emailVerified: true }; renderNav(); }
    if (!ctx.isCurrent()) return;
    view.innerHTML = html`
      <section class="page narrow center-page">
        <h1>Email confirmed ✓</h1>
        <p>${user.email} is confirmed. You can post listings and reply to sellers now.</p>
        <p><a class="btn btn-primary" href="${store.user ? '/post' : '/login'}" data-link>${store.user ? 'create a posting' : 'sign in'}</a>
           <a class="btn" href="/" data-link>browse listings</a></p>
      </section>`;
  } catch (err) {
    if (!ctx.isCurrent()) return;
    view.innerHTML = html`
      <section class="page narrow center-page">
        <h1>That link didn’t work</h1>
        <p>${err.message}</p>
        ${store.user && !store.user.emailVerified
          ? html`<p><button class="btn btn-primary" type="button" id="resend">send a new link</button></p>`
          : html`<p><a class="btn" href="/login" data-link>sign in</a></p>`}
      </section>`;
    $('#resend')?.addEventListener('click', resendVerification);
  }
}

export async function resendVerification(e) {
  const btn = e?.currentTarget;
  if (btn) btn.disabled = true;
  try {
    await api('/auth/resend-verification', { method: 'POST' });
    toast(`Sent — check ${store.user.email} (and your spam folder).`);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (btn) setTimeout(() => { btn.disabled = false; }, 60000);
  }
}

export async function renderForgot(view, ctx) {
  ctx.setTitle('forgot password');
  let prefill = '';
  try { prefill = sessionStorage.getItem('lilyqoo.forgotEmail') ?? ''; sessionStorage.removeItem('lilyqoo.forgotEmail'); } catch { /* storage off */ }
  view.innerHTML = html`
  <section class="page auth-page">
    <h1>Forgot your password?</h1>
    <p class="muted">Enter your account email and we’ll send you a link to choose a new one.</p>
    <form id="forgot-form" class="stack" novalidate>
      <div class="field">
        <label for="fp-email">email</label>
        <input id="fp-email" name="email" type="email" required autocomplete="email" value="${prefill}" placeholder="you@college.edu">
      </div>
      <p class="form-error error" id="form-error" role="alert" hidden></p>
      <button class="btn btn-primary btn-block" type="submit">send reset link</button>
      <p class="small center"><a href="/login" data-link>Back to sign in</a></p>
    </form>
  </section>`;
  const form = $('#forgot-form');
  form.querySelector('input').focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) { $('#form-error').textContent = 'Enter the email you signed up with.'; $('#form-error').hidden = false; return; }
    form.querySelector('button').disabled = true;
    try {
      await api('/auth/forgot', { method: 'POST', json: { email } });
      view.innerHTML = html`
        <section class="page auth-page">
          <h1>Check your email</h1>
          <p>If <strong>${email}</strong> has a lilyqoo account, a reset link is on its way. It works for 1 hour.</p>
          <p class="muted small">Nothing after a few minutes? Check spam, or make sure you used the same email you signed up with.</p>
          <p><a href="/login" data-link>Back to sign in</a></p>
        </section>`;
    } catch (err) {
      form.querySelector('button').disabled = false;
      $('#form-error').textContent = err.message;
      $('#form-error').hidden = false;
    }
  });
}

export async function renderReset(view, ctx) {
  ctx.setTitle('choose a new password');
  const token = takeToken(ctx);
  if (!token) {
    view.innerHTML = html`<section class="page auth-page"><h1>Link incomplete</h1><p>Open the reset link from your email again, or <a href="/forgot" data-link>ask for a new one</a>.</p></section>`;
    return;
  }
  view.innerHTML = html`
  <section class="page auth-page">
    <h1>Choose a new password</h1>
    <form id="reset-form" class="stack" novalidate>
      <div class="field">
        <label for="rp-password">new password</label>
        <input id="rp-password" name="password" type="password" required minlength="8" autocomplete="new-password">
        <div class="field-hint">at least 8 characters</div>
      </div>
      <div class="field">
        <label for="rp-confirm">type it again</label>
        <input id="rp-confirm" name="confirm" type="password" required autocomplete="new-password">
      </div>
      <p class="form-error error" id="form-error" role="alert" hidden></p>
      <button class="btn btn-primary btn-block" type="submit">save password</button>
    </form>
  </section>`;
  const form = $('#reset-form');
  const showError = (msg) => { $('#form-error').innerHTML = msg; $('#form-error').hidden = false; };
  form.password.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (form.password.value.length < 8) return showError('Use at least 8 characters.');
    if (form.password.value !== form.confirm.value) return showError('The two passwords don’t match.');
    form.querySelector('button').disabled = true;
    try {
      const { user } = await api('/auth/reset', { method: 'POST', json: { token, password: form.password.value } });
      store.user = user;
      renderNav();
      toast('Password updated — you’re signed in. Other devices were signed out.');
      navigate('/account', { replace: true });
    } catch (err) {
      form.querySelector('button').disabled = false;
      showError(err.status === 400 ? html`${err.message} <a href="/forgot" data-link>Get a new link</a>.` : html`${err.message}`);
    }
  });
}
