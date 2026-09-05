(() => {
  'use strict';

  const STORAGE_KEY = 'lilyqoo.listings.v1';

  const CATEGORIES = [
    { name: 'Classes', desc: 'Textbooks & notes', icon: '<path d="M4 19.5V6a2 2 0 0 1 2-2h11.5v15H6a2 2 0 0 0 0 4h13.5"/>' },
    { name: 'Cars', desc: 'Sales & rides', icon: '<circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M5 17H3v-4l2-5h9l4 5h1a2 2 0 0 1 2 2v2h-2M9 17h6M5 8h5v4H3"/>' },
    { name: 'Electronics', desc: 'Laptops, monitors, more', icon: '<rect x="4" y="3" width="16" height="12" rx="1"/><path d="M2 19h20M9 19v-4M15 19v-4"/>' },
    { name: 'Furniture', desc: 'Desks, chairs, futons', icon: '<path d="M4 10V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4M2 12h20v6H2zM2 18v2M22 18v2M4 12V9M20 12V9"/>' },
    { name: 'Sporting Goods', desc: 'Gear & equipment', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/>' },
    { name: 'Clothes', desc: 'Closet clear-outs', icon: '<path d="M9 4 6 6l-3 3 3 3 1.5-1.5V20h9V10.5L18 12l3-3-3-3-3-2-2 2h-2z"/>' },
    { name: 'Household', desc: 'Kitchen, decor, dorm', icon: '<path d="M3 11 12 3l9 8M5 10v10h14V10"/>' },
    { name: 'Bicycles', desc: 'City & mountain', icon: '<circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6h3l-3 6H9l3-6h-4"/><path d="M9 12 6 17.5"/>' },
    { name: 'Other', desc: 'Everything else', icon: '<circle cx="12" cy="12" r="1.4"/><circle cx="5" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>' }
  ];

  const COLLEGES = [
    { name: 'UVA', state: 'Virginia' },
    { name: 'Virginia Tech', state: 'Virginia' },
    { name: 'JMU', state: 'Virginia' },
    { name: 'GMU', state: 'Virginia' },
    { name: 'Mary Washington', state: 'Virginia' },
    { name: 'Georgetown', state: 'DC' },
    { name: 'American University', state: 'DC' },
    { name: 'University of Maryland', state: 'Maryland' },
    { name: 'Towson', state: 'Maryland' }
  ];

  const STATES = ['Virginia', 'DC', 'Maryland'];

  const THUMB_CLASSES = ['t1', 't2', 't3', 't4'];

  const SEED_LISTINGS = [
    { id: 's1', title: 'IKEA desk + chair', price: 60, category: 'Furniture', college: 'UVA', description: 'Micke desk and a matching chair, light scuffs but sturdy. Pickup only, near the corner.', contact: 'demo.seller1@lilyqoo.example' },
    { id: 's2', title: 'Orgo textbook, 8th ed', price: 35, category: 'Classes', college: 'JMU', description: 'Used one semester, some highlighting in the first few chapters. Includes access code (unused).', contact: 'demo.seller2@lilyqoo.example' },
    { id: 's3', title: '27" monitor, barely used', price: 90, category: 'Electronics', college: 'GMU', description: 'Dell 1080p monitor, HDMI cable included. Selling because I upgraded to a dual-monitor setup.', contact: 'demo.seller3@lilyqoo.example' },
    { id: 's4', title: 'Trek mountain bike', price: 180, category: 'Bicycles', college: 'Virginia Tech', description: 'Trek Marlin 5, medium frame, new tires this spring. Great for the trails near campus.', contact: 'demo.seller4@lilyqoo.example' },
    { id: 's5', title: 'Mini fridge', price: 40, category: 'Household', college: 'University of Maryland', description: '3.2 cu ft mini fridge, works perfectly, cleaned out and ready to go. Moving out this week.', contact: 'demo.seller5@lilyqoo.example' }
  ];

  const filters = { search: '', category: null, college: null, state: null };

  const $ = (sel) => document.querySelector(sel);

  function loadListings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return SEED_LISTINGS.slice();
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length === 0) return SEED_LISTINGS.slice();
      return parsed;
    } catch {
      return SEED_LISTINGS.slice();
    }
  }

  function saveListings(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      /* storage unavailable (private mode, quota) — listing still renders for this session */
    }
  }

  let listings = loadListings();

  function collegeState(collegeName) {
    const match = COLLEGES.find((c) => c.name === collegeName);
    return match ? match.state : null;
  }

  function renderCategories() {
    const grid = $('#category-grid');
    grid.innerHTML = CATEGORIES.map((cat) => `
      <a class="cat-card" href="#listings" data-category="${cat.name}" role="button" aria-pressed="false">
        <svg viewBox="0 0 24 24" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${cat.icon}</svg>
        <div><div class="name">${cat.name}</div><div class="count">${cat.desc}</div></div>
      </a>
    `).join('');
    grid.querySelectorAll('.cat-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        e.preventDefault();
        const name = card.dataset.category;
        filters.category = filters.category === name ? null : name;
        render();
        $('#listings').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  function buildChipRow(container, options, activeValue, onSelect) {
    const chips = ['All', ...options];
    container.innerHTML = chips.map((label) => `
      <a class="chip${(activeValue === label || (activeValue === null && label === 'All')) ? ' active' : ''}" href="#filters" data-value="${label}">${label}</a>
    `).join('');
    container.querySelectorAll('.chip').forEach((chip) => {
      chip.addEventListener('click', (e) => {
        e.preventDefault();
        const value = chip.dataset.value;
        onSelect(value === 'All' ? null : value);
        render();
      });
    });
  }

  function renderChips() {
    buildChipRow($('#state-chips'), STATES, filters.state, (value) => {
      filters.state = value;
      filters.college = null;
    });
    buildChipRow($('#college-chips'), COLLEGES.map((c) => c.name), filters.college, (value) => {
      filters.college = value;
      filters.state = value ? collegeState(value) : filters.state;
    });
  }

  function matchesFilters(listing) {
    const q = filters.search.trim().toLowerCase();
    if (q && !listing.title.toLowerCase().includes(q)) return false;
    if (filters.category && listing.category !== filters.category) return false;
    if (filters.college && listing.college !== filters.college) return false;
    if (filters.state && collegeState(listing.college) !== filters.state) return false;
    return true;
  }

  function categoryIcon(name) {
    const cat = CATEGORIES.find((c) => c.name === name);
    return cat ? cat.icon : CATEGORIES[CATEGORIES.length - 1].icon;
  }

  function renderListings() {
    const row = $('#listing-row');
    const empty = $('#empty-state');
    const visible = listings.filter(matchesFilters);

    if (visible.length === 0) {
      row.innerHTML = '';
      empty.hidden = false;
    } else {
      empty.hidden = true;
      row.innerHTML = visible.map((l, i) => {
        const mailSubject = encodeURIComponent(`Re: ${l.title} on lilyqoo`);
        const mailBody = encodeURIComponent(`Hi, I saw your "${l.title}" listing on lilyqoo and I'm interested.`);
        return `
        <div class="listing">
          <div class="thumb ${THUMB_CLASSES[i % THUMB_CLASSES.length]}">
            <svg viewBox="0 0 24 24" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${categoryIcon(l.category)}</svg>
          </div>
          <div class="body">
            <div class="title">${escapeHtml(l.title)}</div>
            <div class="meta"><span class="price">$${Number(l.price).toLocaleString()}</span><span>${escapeHtml(l.college)}</span></div>
            <p class="desc">${escapeHtml(l.description)}</p>
            <a class="contact-link" href="mailto:${encodeURIComponent(l.contact)}?subject=${mailSubject}&body=${mailBody}">Contact seller</a>
          </div>
        </div>`;
      }).join('');
    }

    $('#listing-count').textContent = listings.length;
    $('#campus-count').textContent = new Set(listings.map((l) => l.college)).size;

    const hasFilters = filters.search || filters.category || filters.college || filters.state;
    $('#clear-filters').hidden = !hasFilters;
    $('#listings-meta').textContent = hasFilters
      ? `Showing ${visible.length} of ${listings.length}`
      : 'Updated hourly';
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function render() {
    renderChips();
    renderListings();
    document.querySelectorAll('.cat-card').forEach((card) => {
      const active = filters.category === card.dataset.category;
      card.setAttribute('aria-pressed', String(active));
      card.classList.toggle('is-active', active);
    });
  }

  function populateSelect(select, values) {
    select.innerHTML = '<option value="" disabled selected>Choose one…</option>' +
      values.map((v) => `<option value="${v}">${v}</option>`).join('');
  }

  function showToast(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.remove('show'), 3200);
  }

  function initPostForm() {
    const dialog = $('#post-dialog');
    const form = $('#post-form');
    populateSelect($('#f-category'), CATEGORIES.map((c) => c.name));
    populateSelect($('#f-college'), COLLEGES.map((c) => c.name));

    const open = () => {
      form.reset();
      dialog.showModal();
      $('#f-title').focus();
    };
    $('#open-post').addEventListener('click', open);
    $('#empty-post-link').addEventListener('click', (e) => { e.preventDefault(); open(); });

    $('#cancel-post').addEventListener('click', () => dialog.close());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;

      const newListing = {
        id: `u${Date.now()}`,
        title: $('#f-title').value.trim(),
        price: Number($('#f-price').value),
        category: $('#f-category').value,
        college: $('#f-college').value,
        description: $('#f-description').value.trim(),
        contact: $('#f-contact').value.trim()
      };

      listings = [newListing, ...listings];
      saveListings(listings);
      dialog.close();
      showToast('Listing posted — it now appears in Recently posted.');
      filters.search = '';
      filters.category = null;
      filters.college = null;
      filters.state = null;
      $('#search-input').value = '';
      render();
      $('#listings').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function initSearch() {
    const input = $('#search-input');
    $('#search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      filters.search = input.value;
      render();
      $('#listings').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    input.addEventListener('input', () => {
      filters.search = input.value;
      render();
    });
  }

  function initClearFilters() {
    $('#clear-filters').addEventListener('click', () => {
      filters.search = '';
      filters.category = null;
      filters.college = null;
      filters.state = null;
      $('#search-input').value = '';
      render();
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('#year').textContent = new Date().getFullYear();
    renderCategories();
    initPostForm();
    initSearch();
    initClearFilters();
    render();
  });
})();
