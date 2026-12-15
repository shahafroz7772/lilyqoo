import { html } from '../util.js';

const PAGES = {
  safety: {
    title: 'safety tips',
    body: html`
      <h1>Buying and selling safely</h1>
      <ul class="bullets">
        <li><strong>Meet on campus, in public.</strong> A student center, library lobby or a campus police “safe exchange” spot works well. Bring a friend for big items.</li>
        <li><strong>See it before you pay.</strong> Check that electronics turn on, bikes ride and furniture is in the shape described.</li>
        <li><strong>Pay in person.</strong> Cash or an instant app payment once you have the item. Never pay a deposit to hold something.</li>
        <li><strong>Never wire money, buy gift cards, or send a verification code.</strong> Anyone asking for these is running a scam.</li>
        <li><strong>Be wary of “I’m away, I’ll ship it.”</strong> lilyqoo is for local, face-to-face deals.</li>
        <li><strong>Flag suspicious postings.</strong> Use the ⚑ flag link — postings flagged by several people are hidden automatically.</li>
      </ul>`
  },
  terms: {
    title: 'terms',
    body: html`
      <h1>Terms of use</h1>
      <p>lilyqoo is a free classifieds board for students. By using it you agree to:</p>
      <ul class="bullets">
        <li>Post only items you own and are allowed to sell, with honest descriptions and photos.</li>
        <li>Not post weapons, drugs, alcohol, counterfeit goods, academic work for hire, or anything illegal.</li>
        <li>Not spam, harass other users, or use contact details for anything other than the posting.</li>
      </ul>
      <p>Deals happen between buyers and sellers; lilyqoo doesn’t handle payments or guarantee items. Postings expire after 60 days and may be removed if they break these rules.</p>
      <p>We store your account email, display name, and your postings and photos. Photo location data is stripped on upload. Your email is shown only to signed-in users who reply to your posting.</p>`
  }
};

export async function renderPage(view, ctx) {
  const page = PAGES[ctx.match[1]];
  ctx.setTitle(page.title);
  view.innerHTML = html`<nav class="crumbs"><a href="/" data-link>lilyqoo</a> › <span>${page.title}</span></nav><section class="page narrow prose">${page.body}</section>`;
}
