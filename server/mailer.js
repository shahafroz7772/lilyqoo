// Sends lilyqoo's account emails. With RESEND_API_KEY set it uses Resend's HTTP API;
// otherwise it prints each email to the server log (handy locally) and keeps it in `outbox` (used by tests).
export function createMailer({ apiKey, from = 'lilyqoo <no-reply@lilyqoo.com>', log = console.log } = {}) {
  if (!apiKey) {
    const outbox = [];
    return {
      configured: false,
      outbox,
      async send(msg) {
        outbox.push(msg);
        log(`\n--- email (not sent: RESEND_API_KEY unset) ---\nTo: ${msg.to}\nSubject: ${msg.subject}\n\n${msg.text}\n---\n`);
      }
    };
  }
  return {
    configured: true,
    async send({ to, subject, text, html }) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) throw new Error(`Resend responded ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
  };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function layout({ heading, intro, button, url, outro }) {
  const text = `${heading}\n\n${intro}\n\n${button}: ${url}\n\n${outro}\n\n— lilyqoo, campus classifieds for VA, DC & MD`;
  const html = `<!doctype html><html><body style="margin:0;background:#FAF7EF;font-family:Arial,Helvetica,sans-serif;color:#1D2721">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border:1px solid #E2DCCB;border-radius:8px">
      <tr><td style="background:#24402F;color:#F4EFE1;padding:14px 24px;font:700 22px Georgia,serif;border-radius:8px 8px 0 0">lilyqoo</td></tr>
      <tr><td style="padding:24px">
        <h1 style="font-size:20px;margin:0 0 12px">${esc(heading)}</h1>
        <p style="font-size:15px;line-height:1.5;margin:0 0 20px">${esc(intro)}</p>
        <p style="margin:0 0 20px"><a href="${esc(url)}" style="display:inline-block;background:#24402F;color:#fff;text-decoration:none;font-weight:bold;padding:11px 20px;border-radius:6px">${esc(button)}</a></p>
        <p style="font-size:13px;color:#646A62;line-height:1.5;margin:0 0 8px">Or paste this link into your browser:<br><a href="${esc(url)}" style="color:#1E5A3A;word-break:break-all">${esc(url)}</a></p>
        <p style="font-size:13px;color:#646A62;line-height:1.5;margin:16px 0 0">${esc(outro)}</p>
      </td></tr>
    </table>
    <p style="font-size:12px;color:#646A62">lilyqoo · campus classifieds for VA, DC &amp; MD</p>
  </td></tr></table></body></html>`;
  return { text, html };
}

export const verifyEmail = (name, url) => ({
  subject: 'Confirm your email for lilyqoo',
  ...layout({
    heading: `Welcome, ${name}!`,
    intro: 'Confirm this is your email address so you can post listings and reply to sellers on lilyqoo.',
    button: 'Confirm my email',
    url,
    outro: 'This link works for 48 hours. If you didn’t create a lilyqoo account, you can ignore this email.'
  })
});

export const resetEmail = (name, url) => ({
  subject: 'Reset your lilyqoo password',
  ...layout({
    heading: `Reset your password, ${name}`,
    intro: 'Someone (hopefully you) asked to reset the password for your lilyqoo account.',
    button: 'Choose a new password',
    url,
    outro: 'This link works for 1 hour and only once. If you didn’t ask for this, ignore this email — your password stays the same.'
  })
});

export const passwordChangedEmail = (name) => {
  const text = `Hi ${name},\n\nThe password for your lilyqoo account was just changed, and every other device was signed out.\n\nIf this wasn’t you, reset your password right away from the sign-in page.\n\n— lilyqoo`;
  return { subject: 'Your lilyqoo password was changed', text, html: `<p>${esc(text).replace(/\n/g, '<br>')}</p>` };
};
