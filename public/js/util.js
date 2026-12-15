// Small helpers shared by every view.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Escape for HTML text and attribute values. Every value that came from a user goes through this.
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Tagged template that escapes every interpolation, except values that are already SafeHtml
// (nested html`` results, or markup wrapped with raw()). Arrays are joined.
class SafeHtml {
  constructor(value) { this.value = value; }
  toString() { return this.value; }
}
export const raw = (markup) => new SafeHtml(String(markup));
const part = (v) => (v instanceof SafeHtml ? v.value : Array.isArray(v) ? v.map(part).join('') : esc(v));
export function html(strings, ...values) {
  return new SafeHtml(strings.reduce((out, s, i) => out + s + (i < values.length ? part(values[i]) : ''), ''));
}

export const money = (n) => (Number(n) === 0 ? 'free' : `$${Number(n).toLocaleString('en-US')}`);

export function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} days ago`.replace(/^1 days/, '1 day');
  return shortDate(iso);
}

export const shortDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const longDate = (iso) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function toast(message, kind = '') {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast show ${kind}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.className = 'toast'; }, 3600);
}

export const ICONS = {
  Classes: '<path d="M4 19.5V6a2 2 0 0 1 2-2h11.5v15H6a2 2 0 0 0 0 4h13.5"/>',
  Cars: '<circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M5 17H3v-4l2-5h9l4 5h1a2 2 0 0 1 2 2v2h-2M9 17h6M5 8h5v4H3"/>',
  Electronics: '<rect x="4" y="3" width="16" height="12" rx="1"/><path d="M2 19h20M9 19v-4M15 19v-4"/>',
  Furniture: '<path d="M4 10V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4M2 12h20v6H2zM2 18v2M22 18v2M4 12V9M20 12V9"/>',
  'Sporting Goods': '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/>',
  Clothes: '<path d="M9 4 6 6l-3 3 3 3 1.5-1.5V20h9V10.5L18 12l3-3-3-3-3-2-2 2h-2z"/>',
  Household: '<path d="M3 11 12 3l9 8M5 10v10h14V10"/>',
  Bicycles: '<circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6h3l-3 6H9l3-6h-4"/><path d="M9 12 6 17.5"/>',
  Other: '<circle cx="12" cy="12" r="1.4"/><circle cx="5" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>'
};
const iconSvg = (category, size) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[category] || ICONS.Other}</svg>`;
export const icon = (category, size = 24) => raw(iconSvg(category, size));

// A listing's cover photo, or its category icon when it has none.
export function thumb(listing, cls = 'thumb') {
  return raw(listing.coverId
    ? `<span class="${cls}"><img src="/images/${esc(listing.coverId)}/thumb" alt="" loading="lazy" width="400" height="300"></span>`
    : `<span class="${cls} no-photo">${iconSvg(listing.category, 28)}</span>`);
}
