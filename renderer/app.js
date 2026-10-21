/* global scout */
'use strict';

const $app = document.getElementById('app');
const $zipText = document.getElementById('zipText');
const $toast = document.getElementById('toast');

const state = {
  settings: { zip: '' },
  catalog: null,
  catalogError: null,
  catalogLoading: false,
  catalogStep: null,
  upcoming: null,
  upcomingLoading: false,
  upcomingStep: null,
  upcomingLive: [],
  query: '',
  lang: 'All',
  sort: 'theaters',
  view: 'home',
  run: null,
  saved: [],
  savedChecking: new Set(),
  savedCheckedAt: null,
};

/* ---------- small helpers ---------- */

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const ICON = {
  search: '<svg viewBox="0 0 24 24"><path d="M10.5 3a7.5 7.5 0 0 1 5.96 12.06l4.24 4.24-1.4 1.4-4.24-4.24A7.5 7.5 0 1 1 10.5 3zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M12 4a8 8 0 0 1 7.75 6h-2.1A6 6 0 1 0 18 14h2.05A8 8 0 1 1 12 4zm8-1v6h-6l2.3-2.3A6.5 6.5 0 0 0 12 5V3a8.5 8.5 0 0 1 6.3 2.8z"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6.4 5l5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M9.5 16.2 4.8 11.5l-1.4 1.4 6.1 6.1L20.6 7.9l-1.4-1.4z"/></svg>',
  arrow: '<svg viewBox="0 0 24 24"><path d="M13 5l7 7-7 7-1.4-1.4 4.6-4.6H4v-2h12.2l-4.6-4.6z"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M11 5 4 12l7 7 1.4-1.4L7.8 13H20v-2H7.8l4.6-4.6z"/></svg>',
  external: '<svg viewBox="0 0 24 24"><path d="M14 3h7v7h-2V6.4l-8.3 8.3-1.4-1.4L17.6 5H14zM5 5h6v2H7v10h10v-4h2v6H5z"/></svg>',
  film: '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4zm2 2v2h2V6zm10 0v2h2V6zM6 10v4h2v-4zm10 0v4h2v-4zM6 16v2h2v-2zm10 0v2h2v-2zM10 6v12h4V6z"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><path d="M8 3h11v13h-2V5H8zM5 7h10v14H5zm2 2v10h6V9z"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1zm1 2v12.6l5-2.9 5 2.9V5z"/></svg>',
  bookmarked: '<svg viewBox="0 0 24 24"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7zm4 2v8h2v-8zm4 0v8h2v-8z"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm1 3v5.4l3.6 2.1-1 1.7L11 13.6V7z"/></svg>',
};
const icon = (name, cls) => h('span', { class: cls || 'ic', html: ICON[name], style: 'display:inline-flex' });

// Flat, bright colors that carry white text. Red stays for the app's own accents.
const LANG_COLORS = {
  Telugu: '#ff6b00', Tamil: '#d6006f', Hindi: '#6a2cff', Malayalam: '#00a651', Kannada: '#c79100',
  Punjabi: '#ff3d00', Marathi: '#ad1457', Bengali: '#00897b', English: '#0057ff', Spanish: '#00a3a3',
  Korean: '#3949ab', Japanese: '#8e24aa', Mandarin: '#ef6c00', Cantonese: '#6d4c41', Arabic: '#2e7d32',
};
function langColor(lang) {
  if (LANG_COLORS[lang]) return LANG_COLORS[lang];
  let x = 0;
  for (const c of lang) x = (x * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${x} 80% 40%)`;
}

const CHAIN_STYLE = {
  'Cinemark.com': { bg: '#e21836', text: 'CINEMARK' },
  'AMCTheatres.com': { bg: '#111111', text: 'AMC' },
  'RegMovies.com': { bg: '#b8860b', text: 'REGAL' },
  Fandango: { bg: '#ff6a13', text: 'FANDANGO' },
};
function chainTag(site) {
  const s = CHAIN_STYLE[site] || CHAIN_STYLE.Fandango;
  return h('span', { class: 'chain-tag', style: `background:${s.bg}` }, s.text);
}
// Where a price came from. Fallback prices are labeled "Fandango (incl. tax) · …".
function siteName(source) {
  if (/^fandango/i.test(source || '')) return 'Fandango';
  if (/cinemark/i.test(source)) return 'Cinemark.com';
  if (/amc/i.test(source)) return 'AMCTheatres.com';
  if (/regmovies/i.test(source)) return 'RegMovies.com';
  return 'Fandango';
}

// Where the "Open" button goes.
function siteOfUrl(url) {
  const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
  if (/cinemark/.test(host)) return 'Cinemark.com';
  if (/amctheatres/.test(host)) return 'AMCTheatres.com';
  if (/regmovies/.test(host)) return 'RegMovies.com';
  return 'Fandango';
}

const cleanTitle = t => String(t || '').replace(/\s*\((?:19|20)\d\d\)\s*$/, '');
const money = n => (n == null ? '—' : `$${Number(n).toFixed(2)}`);
const sortPrice = r => (r.beforeTax ?? r.withTax ?? Infinity);
const isEvening = r => Number(r.local.slice(11, 13)) >= 17;

function dayLabel(local, long) {
  const d = new Date(`${local.slice(0, 10)}T12:00:00`);
  const today = new Date();
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - t0) / 86400000);
  const base = d.toLocaleDateString('en-US', { weekday: long ? 'long' : 'short', month: 'short', day: 'numeric' });
  if (diff === 0) return `Today · ${base}`;
  if (diff === 1) return `Tomorrow · ${base}`;
  return base;
}
function isoDate(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}
const fmtDate = (iso, o) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', o);

// "Fri, Oct 16 – Sun, Oct 18" for a run of days, "Oct 16, 18, 20 · Nov 2" otherwise.
function datesSummary(list) {
  const ds = [...list].sort();
  if (!ds.length) return '';
  const long = { weekday: 'short', month: 'short', day: 'numeric' };
  if (ds.length === 1) return fmtDate(ds[0], long);
  if (ds.every((d, i) => i === 0 || addDays(ds[i - 1], 1) === d)) return `${fmtDate(ds[0], long)} – ${fmtDate(ds[ds.length - 1], long)}`;
  if (ds.length > 8) return `${ds.length} dates, ${fmtDate(ds[0], { month: 'short', day: 'numeric' })} – ${fmtDate(ds[ds.length - 1], { month: 'short', day: 'numeric' })}`;
  const byMonth = new Map();
  for (const d of ds) {
    const m = fmtDate(d, { month: 'short' });
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m).push(Number(d.slice(8)));
  }
  return [...byMonth].map(([m, days]) => `${m} ${days.join(', ')}`).join(' · ');
}

function timeLabel(local) {
  const [hh, mm] = local.slice(11, 16).split(':').map(Number);
  const ap = hh >= 12 ? 'PM' : 'AM';
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${ap}`;
}
function runtime(min) {
  if (!min) return '';
  return `${Math.floor(min / 60)}h ${min % 60}m`;
}
function isDeal(label) {
  return /discount|matinee|early|value|bargain|twilight/i.test(label || '');
}

let toastTimer = null;
function toast(msg, ms = 4500) {
  $toast.textContent = msg;
  $toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $toast.hidden = true; }, ms);
}

function posterEl(movie, cls = 'poster') {
  const wrap = h('div', { class: cls });
  const fallback = () => {
    wrap.innerHTML = '';
    let hue = 0;
    for (const c of movie.title) hue = (hue * 17 + c.charCodeAt(0)) % 360;
    wrap.append(h('div', {
      class: 'fallback-poster',
      style: `background:hsl(${hue} 70% 36%)`,
    }, cleanTitle(movie.title)));
  };
  if (movie.poster) {
    const img = h('img', { src: movie.poster, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', fallback, { once: true });
    wrap.append(img);
  } else {
    fallback();
  }
  return wrap;
}

/* ---------- zip ---------- */

function updateZipPill() {
  $zipText.textContent = state.settings.zip ? `Near ${state.settings.zip}` : 'Set zip';
}

function openZipPopover() {
  const old = document.querySelector('.zip-pop');
  if (old) { old.remove(); return; }
  const input = h('input', { value: state.settings.zip || '', maxlength: 5, inputmode: 'numeric', placeholder: 'Zip code' });
  const save = async () => {
    const z = input.value.trim();
    if (!/^\d{5}$/.test(z)) { input.focus(); input.style.borderColor = 'var(--red)'; return; }
    pop.remove();
    await setZip(z);
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') pop.remove(); });
  const pop = h('div', { class: 'zip-pop' },
    h('div', { class: 'label', style: 'margin:0 0 8px' }, 'Your zip code'),
    input,
    h('div', { class: 'r' },
      h('button', { class: 'btn small ghost', onclick: () => pop.remove() }, 'Cancel'),
      h('button', { class: 'btn small primary', onclick: save }, 'Save')));
  document.body.append(pop);
  input.focus();
  input.select();
}

async function setZip(zip) {
  state.settings.zip = zip;
  state.settings = await scout.setSettings({ zip });
  updateZipPill();
  state.view = 'home';
  loadCatalog(false);
}

/* ---------- catalog ---------- */

function catalogLine(step) {
  if (!step) return `Finding what's playing near ${state.settings.zip}…`;
  return `Finding what's playing near ${state.settings.zip} · ${Math.round((100 * step.step) / step.total)}%`;
}

async function loadCatalog(force) {
  if (!state.settings.zip) { render(); return; }
  state.catalogLoading = true;
  state.catalogError = null;
  state.catalogStep = null;
  render();
  try {
    state.catalog = await scout.getCatalog(state.settings.zip, force);
  } catch (err) {
    state.catalogError = err.message || String(err);
  }
  state.catalogLoading = false;
  render();
  if (state.catalog) loadUpcoming(force);
}

// Movies that open later but already sell tickets nearby. The check asks Fandango
// about every upcoming movie, so it runs after the main list is on screen and
// shows each movie as soon as it is found.
async function loadUpcoming(force) {
  const zip = state.settings.zip;
  state.upcoming = null;
  state.upcomingLoading = true;
  state.upcomingStep = null;
  state.upcomingLive = [];
  renderUpcomingOnly();
  let res = null;
  try {
    res = await scout.getUpcoming(zip, force);
  } catch {
    res = null;
  }
  if (zip !== state.settings.zip) return;
  state.upcoming = res;
  state.upcomingLoading = false;
  if (state.view === 'home') render();
}

function upcomingLine() {
  const p = state.upcomingStep;
  const pct = p ? ` · ${Math.round((100 * p.step) / p.total)}%` : '';
  return `Checking which upcoming movies already sell tickets near ${state.settings.zip}${pct}`;
}

function upcomingMovies() {
  return (state.upcoming && state.upcoming.movies) || state.upcomingLive || [];
}

function filteredMovies(list = (state.catalog && state.catalog.movies) || []) {
  const q = state.query.trim().toLowerCase();
  let out = list.filter(m => !q || m.title.toLowerCase().includes(q));
  if (state.lang !== 'All') out = out.filter(m => m.variants.some(v => v.lang === state.lang));
  if (state.sort === 'az') out = [...out].sort((a, b) => cleanTitle(a.title).localeCompare(cleanTitle(b.title)));
  if (state.sort === 'new') out = [...out].sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate)));
  return out;
}

function languageCounts() {
  const counts = new Map();
  for (const m of [...((state.catalog && state.catalog.movies) || []), ...upcomingMovies()]) {
    for (const l of new Set(m.variants.map(v => v.lang))) counts.set(l, (counts.get(l) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => (a[0] === 'English' ? -1 : b[0] === 'English' ? 1 : b[1] - a[1]));
}

function renderHome() {
  const wrap = h('div', { class: 'wrap' });
  if (!state.settings.zip) {
    const input = h('input', { maxlength: 5, inputmode: 'numeric', placeholder: 'e.g. 90045' });
    const go = () => { if (/^\d{5}$/.test(input.value.trim())) setZip(input.value.trim()); };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    wrap.append(h('div', { class: 'state' },
      h('div', { class: 'big-icon', html: ICON.pin }),
      h('h2', {}, 'Where are you watching?'),
      h('p', {}, 'Enter your zip code to see every movie playing nearby.'),
      h('div', { class: 'search', style: 'width:280px;margin-top:16px' }, input,
        h('button', { class: 'btn small primary', onclick: go }, 'Go'))));
    setTimeout(() => input.focus(), 50);
    return wrap;
  }

  const fetched = state.catalog && state.catalog.zip === state.settings.zip
    ? new Date(state.catalog.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null;
  wrap.append(h('div', { class: 'hero' },
    h('div', {},
      h('h1', {}, 'What are we ', h('em', {}, 'watching'), '?'),
      h('p', {}, `Movies playing near ${state.settings.zip}`, fetched ? ` · listings from Fandango at ${fetched}` : '')),
    h('button', { class: 'btn', onclick: () => loadCatalog(true), disabled: state.catalogLoading }, icon('refresh'), 'Refresh')));
  wrap.append(h('div', { id: 'stripHost' }, savedStrip()));

  const search = h('input', { placeholder: 'Search movies…', value: state.query });
  search.addEventListener('input', () => { state.query = search.value; renderGridOnly(); });
  const sort = h('select', { class: 'btn' },
    h('option', { value: 'theaters' }, 'Most theaters'),
    h('option', { value: 'new' }, 'Newest'),
    h('option', { value: 'az' }, 'A – Z'));
  sort.value = state.sort;
  sort.addEventListener('change', () => { state.sort = sort.value; renderGridOnly(); });
  wrap.append(h('div', { class: 'toolbar' }, h('label', { class: 'search' }, icon('search', ''), search), sort));

  if (state.catalogLoading) {
    const step = state.catalogStep;
    wrap.append(h('div', { class: 'loading-line' }, h('div', { class: 'spinner' }),
      catalogLine(step)));
    const grid = h('div', { class: 'grid' });
    for (let i = 0; i < 14; i++) {
      grid.append(h('div', {}, h('div', { class: 'poster skeleton' }), h('div', { class: 'sk-line skeleton', style: 'width:80%' }), h('div', { class: 'sk-line skeleton', style: 'width:45%' })));
    }
    wrap.append(grid);
    return wrap;
  }
  if (state.catalogError) {
    wrap.append(h('div', { class: 'state' },
      h('div', { class: 'big-icon', html: ICON.film }),
      h('h2', {}, 'Could not load the listings'),
      h('p', {}, state.catalogError),
      h('button', { class: 'btn primary', style: 'margin-top:12px', onclick: () => loadCatalog(true) }, 'Try again')));
    return wrap;
  }

  const chips = h('div', { class: 'chips' });
  const total = ((state.catalog && state.catalog.movies) || []).length + upcomingMovies().length;
  chips.append(h('button', { class: `chip ${state.lang === 'All' ? 'on' : ''}`, onclick: () => { state.lang = 'All'; render(); } },
    'All', h('span', { class: 'n' }, total)));
  for (const [lang, n] of languageCounts()) {
    chips.append(h('button', { class: `chip ${state.lang === lang ? 'on' : ''}`, onclick: () => { state.lang = lang; render(); } },
      h('span', { class: 'dot', style: `background:${langColor(lang)}` }), lang, h('span', { class: 'n' }, n)));
  }
  wrap.append(chips);
  wrap.append(h('div', { id: 'grid' }));
  setTimeout(renderGridOnly, 0);
  return wrap;
}

function renderGridOnly() {
  const host = document.getElementById('grid');
  if (!host) return;
  host.innerHTML = '';
  const movies = filteredMovies();
  if (movies.length) {
    host.append(h('div', { class: 'section-head' }, h('div', { class: 'label' }, `Now playing · ${movies.length}`),
      upcomingMovies().length || state.upcomingLoading
        ? h('button', { class: 'link', onclick: () => document.getElementById('upHost')?.scrollIntoView({ behavior: 'smooth' }) }, 'Early tickets ↓')
        : null));
    const grid = h('div', { class: 'grid' });
    for (const m of movies) grid.append(movieCard(m));
    host.append(grid);
  } else if (!filteredMovies(upcomingMovies()).length && !state.upcomingLoading) {
    host.append(h('div', { class: 'state' }, h('div', { class: 'big-icon', html: ICON.search }),
      h('h2', {}, 'Nothing matches'), h('p', {}, 'Try another search or language.')));
  }
  host.append(h('div', { id: 'upHost', class: movies.length ? 'after' : '' }));
  renderUpcomingOnly();
}

function renderUpcomingOnly() {
  const host = document.getElementById('upHost');
  if (!host) return;
  host.innerHTML = '';
  let list = filteredMovies(upcomingMovies());
  if (state.sort !== 'az') list = [...list].sort((a, b) => a.firstDate.localeCompare(b.firstDate) || b.theaters - a.theaters);
  if (!list.length && !state.upcomingLoading) return;
  host.append(h('div', { class: 'section-head' },
    h('div', { class: 'label' }, `Tickets on sale early${list.length ? ` · ${list.length}` : ''}`),
    state.upcomingLoading ? h('span', { class: 'up-progress' }, h('span', { class: 'spinner sm' }), upcomingLine()) : null));
  if (list.length) {
    const grid = h('div', { class: 'grid' });
    for (const m of list) grid.append(movieCard(m));
    host.append(grid);
  }
}

function movieCard(m) {
    const langs = [...new Set(m.variants.map(v => v.lang))];
    const shown = state.lang !== 'All' ? [state.lang, ...langs.filter(l => l !== state.lang)] : langs;
    const card = h('div', { class: 'card', tabindex: 0, onclick: () => openSheet(m), onkeydown: e => { if (e.key === 'Enter') openSheet(m); } },
      (() => {
        const p = posterEl(m);
        p.append(h('span', { class: 'count' }, `${m.theaters} ${m.theaters === 1 ? 'theater' : 'theaters'}`));
        if (m.upcoming) p.append(h('span', { class: 'opens' }, `From ${fmtDate(m.firstDate, { month: 'short', day: 'numeric' })}`));
        p.append(h('div', { class: 'badges' }, shown.slice(0, 3).map(l =>
          h('span', { class: 'lang-badge', style: `background:${langColor(l)}` }, l)),
        shown.length > 3 ? h('span', { class: 'lang-badge', style: 'background:#111' }, `+${shown.length - 3}`) : null));
        return p;
      })(),
      h('h3', { title: cleanTitle(m.title) }, cleanTitle(m.title)),
      h('div', { class: 'meta' }, m.upcoming
        ? `Tickets on sale · ${m.daysOnSale} day${m.daysOnSale === 1 ? '' : 's'} near you`
        : ([m.rating, runtime(m.runtime)].filter(Boolean).join(' · ') || ' ')));
    return card;
}

/* ---------- movie sheet ---------- */

function openSheet(movie) {
  const variants = [...movie.variants].sort((a, b) =>
    (state.lang !== 'All' ? (b.lang === state.lang) - (a.lang === state.lang) : 0) || b.theaters - a.theaters);
  let pick = variants[0];
  let dates = new Set();
  let avail = null;
  let availFor = null;
  let availError = null;
  let drawCal = () => {};
  let calOffset = 0;
  let zip = state.settings.zip;
  let step = 'version';
  let found = null;
  let loading = null;
  let picked = new Set();
  let token = 0;

  const close = () => {
    stopProgress();
    scrim.remove();
    document.removeEventListener('keydown', esc);
  };
  const esc = e => { if (e.key === 'Escape') close(); };
  const scrim = h('div', { class: 'scrim', onclick: e => { if (e.target === scrim) close(); } });
  const body = h('div', { class: 'body' });
  const stopProgress = scout.onTheatersProgress(ev => {
    if (step !== 'theaters' || !loading) return;
    loading = ev;
    drawTheaters();
  });

  const facts = [movie.rating, runtime(movie.runtime), (movie.genres || []).slice(0, 2).join(', '),
    movie.releaseDate ? `${String(movie.releaseDate).slice(0, 10) > isoDate(new Date()) ? 'Opens' : 'Released'} ${new Date(`${String(movie.releaseDate).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : '']
    .filter(Boolean);
  const head = () => [
    h('div', { class: 'label', style: 'margin-top:4px' }, `${movie.theaters} theaters near ${state.settings.zip}`),
    h('h2', {}, cleanTitle(movie.title)),
    h('div', { class: 'facts' }, facts.map(f => h('span', {}, f))),
  ];

  function drawVersion() {
    step = 'version';
    body.innerHTML = '';
    const variantBox = h('div', { class: 'variants' });
    const drawVariants = () => {
      variantBox.innerHTML = '';
      for (const v of variants) {
        variantBox.append(h('button', { class: `variant ${v === pick ? 'on' : ''}`, onclick: () => { pick = v; drawVariants(); } },
          h('span', { class: 'tick', html: ICON.check }),
          h('div', { class: 'v-lang' }, h('i', { style: `background:${langColor(v.lang)}` }), v.lang),
          h('span', { class: 'v-fmt' }, v.format),
          h('div', { class: 'v-sub' }, `${v.theaters} ${v.theaters === 1 ? 'theater' : 'theaters'} nearby · ${v.shows} showtimes`)));
      }
    };
    drawVariants();
    const zipInput = h('input', { value: zip, maxlength: 5, inputmode: 'numeric' });
    zipInput.addEventListener('input', () => {
      zip = zipInput.value.trim();
      if (/^\d{5}$/.test(zip) && zip !== availFor) loadDates();
    });
    zipInput.addEventListener('keydown', e => { if (e.key === 'Enter') findTheaters(zipInput); });
    const calHost = h('div', {});
    const goBtn = h('button', { class: 'btn primary go', onclick: () => findTheaters(zipInput) }, 'Find theaters', icon('arrow'));
    drawCal = () => {
      calHost.replaceChildren(calendar());
      goBtn.disabled = dates.size === 0;
    };
    body.append(...head(),
      h('div', { class: 'label' }, 'Choose a version'),
      variantBox,
      h('div', { class: 'where-when' },
        h('div', {}, h('div', { class: 'label' }, 'Where'), h('label', { class: 'field' }, h('small', {}, 'Zip code'), zipInput)),
        h('div', {}, h('div', { class: 'label' }, 'When'), calHost)),
      h('div', { class: 'go-row' },
        h('p', {}, 'Next, pick from the 10 closest theaters that show this version. Ticket Scout then checks each one\'s own website (Cinemark, AMC, Regal).'),
        goBtn));
    drawCal();
    if (zip !== availFor) loadDates();
  }

  // Four weeks at a time, starting from this week's Sunday; the arrows move by four
  // weeks. Days that have passed, and days with no showtimes of this movie near
  // the zip code, are grayed out.
  function thisSunday() {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - d.getDay());
    return isoDate(d);
  }

  function firstOpenDate() {
    const today = isoDate(new Date());
    return avail ? [...avail].filter(d => d >= today).sort()[0] : today;
  }

  function calendar() {
    const today = isoDate(new Date());
    const first = addDays(thisSunday(), 28 * calOffset);
    const cells = Array.from({ length: 28 }, (_, i) => addDays(first, i));
    const last = cells[cells.length - 1];
    const known = !!avail;
    const pickable = cells.filter(d => d >= today && (known ? avail.has(d) : !!availError));
    const open = firstOpenDate();
    const firstWeek = known && open ? [...avail].filter(d => d >= open && d <= addDays(open, 6)) : [];
    const later = known ? [...avail].filter(d => d > last).length : 0;
    const lastBlock = known && avail.size ? Math.min(12, Math.floor((new Date(`${[...avail].sort().pop()}T12:00:00`) - new Date(`${thisSunday()}T12:00:00`)) / (28 * 86400000))) : 0;
    const grid = h('div', { class: 'cal-grid' }, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(w => h('div', { class: 'cal-dow' }, w)));
    for (const d of cells) {
      const past = d < today;
      const waiting = !past && !known && !availError;
      const off = !past && known && !avail.has(d);
      const on = dates.has(d);
      const n = Number(d.slice(8));
      grid.append(h('button', {
        class: ['cal-day', past && 'past', off && 'off', waiting && 'waiting', on && 'on', d === today && 'today'].filter(Boolean).join(' '),
        disabled: past || off || waiting,
        title: past ? 'Already passed' : off ? `No showtimes near ${zip}` : fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' }),
        onclick: () => {
          if (dates.has(d)) dates.delete(d); else dates.add(d);
          drawCal();
        },
      }, h('small', {}, n === 1 || d === first ? fmtDate(d, { month: 'short' }) : (d === today ? 'Today' : '')), h('span', {}, n)));
    }
    let note = 'Loading the dates with showtimes…';
    if (availError) note = 'Could not load the dates, so none are grayed out';
    else if (known) note = `${pickable.length} day${pickable.length === 1 ? '' : 's'} here with showtimes near ${zip}${later ? ` · ${later} more later` : ''}`;
    const outside = [...dates].filter(d => d < first || d > last).length;
    return h('div', { class: 'cal' },
      h('div', { class: 'cal-head' },
        h('button', { class: 'cal-nav', title: 'Previous four weeks', disabled: calOffset === 0, onclick: () => { calOffset -= 1; drawCal(); }, html: ICON.back }),
        h('b', {}, `${fmtDate(first, { month: 'short', day: 'numeric' })} – ${fmtDate(last, { month: 'short', day: 'numeric', year: 'numeric' })}`),
        h('button', { class: 'cal-nav', title: 'Next four weeks', disabled: calOffset >= Math.max(lastBlock, 0) && !(availError && calOffset < 12), onclick: () => { calOffset += 1; drawCal(); }, html: ICON.arrow }),
        h('span', {}, note)),
      grid,
      h('div', { class: 'cal-tools' },
        h('span', {}, dates.size
          ? `${dates.size} date${dates.size > 1 ? 's' : ''} picked: ${datesSummary(dates)}${outside ? ` (${outside} outside these weeks)` : ''}`
          : 'Pick one or more dates'),
        h('span', { class: 'grow' }),
        h('button', { class: 'link', disabled: !firstWeek.length, onclick: () => { dates = new Set(firstWeek); drawCal(); } }, 'First 7 days'),
        h('button', { class: 'link', disabled: !pickable.length, onclick: () => { dates = new Set([...dates, ...pickable]); drawCal(); } }, 'All shown'),
        h('button', { class: 'link', onclick: () => { dates = new Set(); drawCal(); } }, 'Clear')));
  }

  // Asks Fandango which dates have showtimes near the zip code. The first time, the
  // first 7 days with showtimes are picked, and the calendar opens on the weeks
  // that hold them (a movie that opens in December opens on December).
  async function loadDates() {
    const z = zip;
    availFor = z;
    avail = null;
    availError = null;
    drawCal();
    try {
      const list = await scout.movieDates({ id: movie.id, title: movie.title, slug: movie.slug }, z);
      if (availFor !== z) return;
      avail = new Set(list);
    } catch (err) {
      if (availFor !== z) return;
      availError = err.message || 'error';
    }
    const today = isoDate(new Date());
    if (avail) dates = new Set([...dates].filter(d => avail.has(d)));
    if (!dates.size) {
      const open = firstOpenDate() || today;
      const week = Array.from({ length: 7 }, (_, i) => addDays(open, i));
      dates = new Set(avail ? week.filter(d => avail.has(d)) : week);
    }
    const target = [...dates].sort()[0];
    if (target) {
      calOffset = Math.max(0, Math.floor((new Date(`${target}T12:00:00`) - new Date(`${thisSunday()}T12:00:00`)) / (28 * 86400000)));
    }
    drawCal();
  }

  async function findTheaters(zipInput) {
    if (!/^\d{5}$/.test(zip)) {
      zipInput.focus();
      zipInput.parentElement.style.borderColor = 'var(--red)';
      return;
    }
    if (!dates.size) return;
    step = 'theaters';
    found = null;
    loading = { stage: 'near', index: 0, count: dates.size, found: 0 };
    drawTheaters();
    const mine = ++token;
    let res;
    try {
      res = await scout.findTheaters({
        movie: { id: movie.id, title: movie.title }, variant: { lang: pick.lang, format: pick.format, key: pick.key }, zip, dates: [...dates].sort(),
      });
    } catch (err) {
      res = { id: null, theaters: [], error: err.message };
    }
    if (mine !== token || !scrim.isConnected) return;
    found = res;
    const remembered = ((state.settings.pickedTheaters || {})[zip]) || [];
    picked = new Set(res.theaters.filter(t => remembered.includes(t.fid)).map(t => t.fid));
    loading = null;
    drawTheaters();
  }

  function drawTheaters() {
    body.innerHTML = '';
    const title = `${cleanTitle(movie.title)} · ${pick.lang}${pick.format !== 'Standard' ? ` · ${pick.format}` : ''}`;
    body.append(
      h('div', { class: 'label', style: 'margin-top:4px' }, 'Choose theaters'),
      h('h2', {}, cleanTitle(movie.title)),
      h('div', { class: 'facts' },
        h('span', { class: 'pill' }, h('i', { style: `background:${langColor(pick.lang)}` }), pick.lang),
        h('span', {}, pick.format), h('span', {}, `near ${zip}`), h('span', {}, datesSummary(dates))));

    if (loading) {
      const near = loading.stage !== 'far';
      const pct = near ? 45 * (loading.index / Math.max(1, loading.count)) : 45 + 55 * (loading.index / Math.max(1, loading.count));
      body.append(h('div', { class: 'pick-loading' },
        h('div', { class: 'pl-line' }, h('span', { class: 'spinner' }),
          h('b', {}, near ? `Finding theaters near ${zip} that show ${title}` : 'Looking farther out for more theaters')),
        h('div', { class: 'bar busy' }, h('span', { style: `width:${pct.toFixed(1)}%` })),
        h('div', { class: 'pl-sub' }, loading.date
          ? `${near ? 'Checking' : 'Looking farther out on'} ${fmtDate(loading.date, { weekday: 'long', month: 'short', day: 'numeric' })} · date ${loading.index} of ${loading.count} · ${loading.found || 0} theater${loading.found === 1 ? '' : 's'} found so far`
          : 'Opening Fandango…')));
      const sk = h('div', { class: 'pick-list' });
      for (let i = 0; i < 5; i++) sk.append(h('div', { class: 'pick-row skeleton', style: 'height:62px;border-color:transparent' }));
      body.append(sk);
      return;
    }

    if (!found.theaters.length) {
      body.append(h('div', { class: 'state', style: 'padding:40px 10px' },
        h('div', { class: 'big-icon', html: ICON.film }),
        h('h2', {}, 'No theaters found'),
        h('p', {}, found.error ? `Fandango did not answer: ${found.error}` : `No theater within about 50 miles of ${zip} shows ${title} on ${datesSummary(dates)}.`),
        h('button', { class: 'btn', style: 'margin-top:12px', onclick: drawVersion }, icon('back'), 'Change version or zip')));
      return;
    }

    const n = picked.size;
    const list = h('div', { class: 'pick-list' });
    for (const t of found.theaters) {
      const on = picked.has(t.fid);
      list.append(h('button', {
        class: `pick-row ${on ? 'on' : ''}`,
        onclick: () => { if (on) picked.delete(t.fid); else picked.add(t.fid); drawTheaters(); },
      },
      h('span', { class: 'check', html: ICON.check }),
      chainTag(t.site),
      h('div', { class: 'pr-main' },
        h('b', {}, t.name),
        h('span', {}, `${Number(t.distance).toFixed(1)} mi · ${t.address || ''}`)),
      h('div', { class: 'pr-side' },
        h('b', {}, `${t.showCount} showtime${t.showCount === 1 ? '' : 's'}`),
        h('span', {}, t.site === 'Fandango' ? 'Fandango price (incl. tax)' : `Priced on ${t.site}`))));
    }
    body.append(
      h('div', { class: 'pick-tools' },
        h('span', {}, `${found.theaters.length} closest theater${found.theaters.length === 1 ? '' : 's'} showing it${found.theaters.length < 10 ? ' within about 50 miles' : ''}`),
        h('span', { class: 'grow' }),
        h('button', { class: 'link', onclick: () => { picked = new Set(found.theaters.map(t => t.fid)); drawTheaters(); } }, 'Select all'),
        h('button', { class: 'link', onclick: () => { picked = new Set(); drawTheaters(); } }, 'Clear')),
      list,
      h('div', { class: 'go-row' },
        h('button', { class: 'btn ghost', onclick: drawVersion }, icon('back'), 'Back'),
        h('button', {
          class: 'btn primary go', disabled: n === 0,
          onclick: async () => {
            const all = { ...(state.settings.pickedTheaters || {}), [zip]: [...picked] };
            state.settings = await scout.setSettings({ pickedTheaters: all });
            close();
            startSearch(movie, pick, zip, [...dates].sort(), found.id, [...picked]);
          },
        }, n ? `Find cheapest tickets at ${n} theater${n === 1 ? '' : 's'}` : 'Pick at least one theater', icon('arrow'))));
  }

  const sheet = h('div', { class: 'sheet' },
    h('div', { class: 'backdrop' }, movie.poster ? h('img', { src: movie.poster, alt: '' }) : null),
    h('button', { class: 'close', onclick: close, html: ICON.close, title: 'Close' }),
    h('div', { class: 'side' }, posterEl(movie)),
    body);
  drawVersion();
  scrim.append(sheet);
  document.body.append(scrim);
  document.addEventListener('keydown', esc);
}

/* ---------- search ---------- */

async function startSearch(movie, variant, zip, dates, discoveryId, theaterIds) {
  if (state.run && !state.run.finished) scout.cancelSearch(state.run.id);
  state.run = {
    id: null, movie, variant, zip, dates, discoveryId, theaterIds,
    theaters: new Map(), order: [], rows: [], phase: 'price',
    discover: { index: dates.length, count: dates.length }, done: 0, total: 0, started: Date.now(), finished: false,
    activity: 'Opening the theaters\' websites…', message: '', warnings: [],
    view: 'price', filterTheater: 'all', filterTime: 'all',
  };
  state.view = 'search';
  render();
  state.run.id = await scout.startSearch({ movie, variant, zip, dates, discoveryId, theaterIds });
}

let renderQueued = false;
function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; if (state.view === 'search') renderSearchParts(); });
}

function onSearchEvent(ev) {
  const run = state.run;
  if (!run || (run.id && ev.id !== run.id)) return;
  if (!run.id) run.id = ev.id;
  switch (ev.type) {
    case 'phase': run.phase = ev.phase; run.activity = ev.text; break;
    case 'discover':
      run.discover = { index: ev.index + 1, count: ev.count };
      run.activity = `Checking Fandango for ${dayLabel(`${ev.date}T12:00`)}`;
      break;
    case 'theaters':
      for (const t of ev.theaters) {
        run.theaters.set(t.key, { ...t, status: 'queued', note: 'Waiting…' });
        run.order.push(t.key);
      }
      break;
    case 'theater': {
      const t = run.theaters.get(ev.key);
      if (t) { t.status = ev.status; t.note = ev.note || t.note; run.activity = `${t.name}: ${t.note}`; }
      break;
    }
    case 'progress': run.done = ev.done; run.total = ev.total; break;
    case 'result': run.rows.push(ev.row); break;
    case 'log': run.warnings.push(ev.text); run.activity = ev.text; break;
    case 'done': run.finished = true; run.phase = 'done'; run.message = ev.message; run.activity = ev.message; break;
    case 'error': run.finished = true; run.phase = 'done'; run.message = `Search stopped: ${ev.text}`; run.activity = run.message; break;
    default: break;
  }
  queueRender();
}

function renderSearch() {
  const run = state.run;
  const wrap = h('div', { class: 'wrap' });
  wrap.append(h('div', { class: 'sr-head' },
    h('button', { class: 'btn ghost small', onclick: () => { state.view = 'home'; render(); } }, icon('back'), 'Movies'),
    h('div', { class: 'thumb' }, run.movie.poster ? h('img', { src: run.movie.poster, alt: '' }) : null),
    h('div', {},
      h('h1', {}, cleanTitle(run.movie.title)),
      h('div', { class: 'sub' },
        h('span', { class: 'pill' }, h('i', { style: `background:${langColor(run.variant.lang)}` }), run.variant.lang),
        h('span', { class: 'pill' }, run.variant.format),
        h('span', { class: 'sub-text' }, `${run.theaterIds.length} theater${run.theaterIds.length === 1 ? '' : 's'} near ${run.zip}`),
        h('span', { class: 'sub-text' }, datesSummary(run.dates)))),
    h('div', { class: 'spacer' }),
    h('div', { id: 'srActions' })));
  wrap.append(h('div', { id: 'progressHost' }));
  wrap.append(h('div', { id: 'resultsHost' }));
  return wrap;
}

// The search screen changes in place. The progress panel is built once and only
// its numbers and status lines are updated; result rows are kept per showtime
// and reused, so rows already on screen are not torn down and drawn again.
function renderSearchParts() {
  const run = state.run;
  if (!run) return;
  updateActions(run);
  updateProgress(run);
  updateResults(run);
}

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function updateActions(run) {
  const host = document.getElementById('srActions');
  if (!host || host.dataset.finished === String(run.finished)) return;
  host.dataset.finished = String(run.finished);
  host.replaceChildren(run.finished
    ? h('button', { class: 'btn', onclick: () => startSearch(run.movie, run.variant, run.zip, run.dates, run.discoveryId, run.theaterIds) }, icon('refresh'), 'Search again')
    : h('button', { class: 'btn', onclick: () => { scout.cancelSearch(run.id); run.finished = true; run.phase = 'done'; run.message = 'Search stopped.'; queueRender(); } }, 'Stop'));
}

function updateProgress(run) {
  const host = document.getElementById('progressHost');
  if (!host) return;
  let ui = host._ui;
  if (!ui) {
    ui = { rows: new Map(), at: null };
    ui.steps = h('div', { class: 'steps' });
    ui.fill = h('span');
    ui.bar = h('div', { class: 'bar' }, ui.fill);
    ui.spin = h('span', { class: 'spinner sm' });
    ui.activity = h('span', {});
    ui.count = h('span', { class: 'count' });
    ui.list = h('div', { class: 'theaters' });
    host.replaceChildren(h('div', { class: 'panel progress-panel' },
      ui.steps, ui.bar,
      h('div', { class: 'prog-meta' }, h('span', { class: 'activity' }, ui.spin, ui.activity), ui.count),
      ui.list));
    host._ui = ui;
  }
  const at = run.finished ? 3 : ['discover', 'price', 'done'].indexOf(run.phase);
  if (ui.at !== at) {
    ui.at = at;
    const stepEl = (i, label) => h('div', { class: `step ${i === at ? 'active' : i < at ? 'done' : ''}` },
      h('span', { class: 'ix', html: i < at ? ICON.check : String(i + 1) }), label);
    ui.steps.replaceChildren(stepEl(0, 'Pick theaters'), h('span', { class: 'step-sep' }),
      stepEl(1, 'Check each theater\'s website'), h('span', { class: 'step-sep' }), stepEl(2, 'Done'));
  }
  let pct = 100;
  if (!run.finished && run.phase === 'price') pct = run.total ? 8 + 92 * (run.done / run.total) : 8;
  ui.fill.style.width = `${pct.toFixed(1)}%`;
  ui.bar.classList.toggle('busy', !run.finished);
  ui.spin.style.display = run.finished ? 'none' : '';
  if (run.finished && !run.endedAt) run.endedAt = Date.now();
  const secs = Math.round(((run.endedAt || Date.now()) - run.started) / 1000);
  let count = `${run.rows.length} prices found`;
  if (!run.finished && run.phase === 'price') count = run.total ? `${run.done} of ${run.total} showtimes priced` : 'Reading schedules';
  setText(ui.activity, run.activity || '');
  setText(ui.count, `${count} · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`);

  for (const key of run.order) {
    const t = run.theaters.get(key);
    let r = ui.rows.get(key);
    if (!r) {
      r = { dot: h('span', { class: 'status-dot' }), note: h('div', { class: 'th-note' }) };
      r.el = h('div', { class: 'th-row' }, r.dot, chainTag(t.chain),
        h('div', { class: 'th-main' }, h('div', { class: 'th-name', title: t.address || '' }, t.name), r.note));
      ui.rows.set(key, r);
      ui.list.append(r.el);
    }
    const cls = t.status === 'done' ? 'done' : t.status === 'failed' ? 'failed' : t.status === 'queued' ? '' : 'busy';
    if (r.dot.className !== `status-dot ${cls}`) r.dot.className = `status-dot ${cls}`;
    setText(r.note, `${t.distance != null ? `${Number(t.distance).toFixed(1)} mi · ` : ''}${t.note || ''}`);
  }
}

function filteredRows(run) {
  return run.rows.filter(r =>
    (run.filterTheater === 'all' || r.theaterKey === run.filterTheater)
    && (run.filterTime === 'all' || (run.filterTime === 'evening' ? isEvening(r) : !isEvening(r))));
}

function copyRow(r) {
  const text = `${cleanTitle(state.run.movie.title)} (${r.lang}, ${r.formatLabel || r.format}) — ${dayLabel(r.local, true)} at ${timeLabel(r.local)} — ${r.theater} — ${money(r.beforeTax ?? r.withTax)} ${r.beforeTax != null ? 'before tax' : 'incl. tax'} (${r.label}) — ${r.buyUrl}`;
  navigator.clipboard.writeText(text).then(() => toast('Copied the showtime details.'), () => toast('Could not copy.'));
}

function bestCard(run, best, sameCount, bestEvening) {
  return h('div', { class: 'best' },
    h('div', { class: 'best-price' },
      h('div', { class: 'tag' }, run.finished ? 'Cheapest ticket' : 'Cheapest so far'),
      h('div', { class: 'price' }, h('small', {}, '$'), Number(sortPrice(best)).toFixed(2)),
      h('div', { class: 'withtax' }, best.beforeTax != null ? `before tax · ${best.withTax != null ? `${money(best.withTax)} with tax` : 'plus tax'}` : 'includes tax (Fandango price)')),
    h('div', { class: 'best-info' },
      h('div', { class: 'what' }, `${dayLabel(best.local, true)} · ${timeLabel(best.local)}`),
      h('div', { class: 'where' }, `${best.theater}${best.distance != null ? ` · ${Number(best.distance).toFixed(1)} mi` : ''}`),
      h('div', { class: 'kind' },
        h('span', { class: `ticket-type ${isDeal(best.label) ? 'deal' : ''}` }, best.label),
        h('span', { class: 'fmt-tag' }, `${best.lang} · ${best.formatLabel || best.format}`),
        h('span', { class: 'fmt-tag' }, `Price from ${siteName(best.source)}`)),
      h('div', { class: 'also' },
        sameCount > 0 ? `${sameCount} more showtime${sameCount > 1 ? 's' : ''} at this price. ` : '',
        bestEvening && bestEvening !== best && !isEvening(best) ? `Cheapest at 5 PM or later: ${money(sortPrice(bestEvening))} on ${dayLabel(bestEvening.local)} ${timeLabel(bestEvening.local)} at ${bestEvening.theater}.` : '')),
    h('div', { class: 'best-actions' },
      h('button', { class: 'btn primary', onclick: () => scout.open(best.buyUrl) }, `Open on ${siteOfUrl(best.buyUrl)}`, icon('external')),
      h('div', { style: 'display:flex;gap:8px' },
        saveButton(best, true),
        h('button', { class: 'btn', style: 'flex:1', onclick: () => copyRow(best) }, icon('copy'), 'Copy'))));
}

function toolsBar(run) {
  const theaterSel = h('select', { class: 'btn small' }, h('option', { value: 'all' }, 'All theaters'),
    run.order.map(k => h('option', { value: k }, run.theaters.get(k).name)));
  theaterSel.value = run.filterTheater;
  theaterSel.addEventListener('change', () => { run.filterTheater = theaterSel.value; queueRender(); });
  const tabs = (items, cur, set) => h('div', { class: 'tabs' },
    items.map(([k, l]) => h('button', { class: cur === k ? 'on' : '', onclick: () => { set(k); queueRender(); } }, l)));
  return h('div', { class: 'res-tools' },
    tabs([['price', 'By price'], ['day', 'By day']], run.view, k => { run.view = k; }),
    tabs([['all', 'Any time'], ['matinee', 'Before 5 PM'], ['evening', '5 PM & later']], run.filterTime, k => { run.filterTime = k; }),
    h('span', { class: 'grow' }), theaterSel);
}

function resultRow(r, cheapest) {
  return h('div', { class: `row ${r.soldOut ? 'sold' : ''}` },
    h('div', { class: `p ${cheapest ? 'cheapest' : ''}` }, money(sortPrice(r)),
      h('small', {}, r.beforeTax != null ? (r.withTax != null ? `${money(r.withTax)} w/ tax` : 'before tax') : 'incl. tax')),
    h('div', { class: 'when' }, h('b', {}, dayLabel(r.local)), h('span', {}, timeLabel(r.local))),
    h('div', { class: 'where' }, h('b', { title: r.address || '' }, r.theater),
      h('span', {}, `${r.distance != null ? `${Number(r.distance).toFixed(1)} mi · ` : ''}price from ${siteName(r.source)}${r.seatsLeft != null ? ` · ${r.seatsLeft} seats left` : ''}${r.soldOut ? ' · sold out' : ''}`)),
    h('div', { class: 'kind' },
      h('span', { class: `ticket-type ${isDeal(r.label) ? 'deal' : ''}` }, r.label),
      h('span', { class: 'fmt-tag' }, r.formatLabel || r.format)),
    h('div', { class: 'row-actions' },
      saveButton(r),
      h('button', { class: 'btn small square', title: 'Copy details', onclick: () => copyRow(r), html: ICON.copy }),
      h('button', { class: 'btn small open-btn', onclick: () => scout.open(r.buyUrl) }, 'Open', icon('external'))));
}

function daysView(rows) {
  const byDay = new Map();
  for (const r of rows) {
    const d = r.local.slice(0, 10);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(r);
  }
  const days = h('div', { class: 'days' });
  for (const d of [...byDay.keys()].sort()) {
    const list = byDay.get(d).sort((a, b) => a.utc.localeCompare(b.utc));
    const dayMin = Math.min(...list.map(sortPrice));
    days.append(h('div', { class: 'day' },
      h('h4', {}, dayLabel(`${d}T12:00`, true)),
      h('div', { class: 'dsub' }, `From ${money(dayMin)} · ${list.length} showtime${list.length > 1 ? 's' : ''}`),
      list.map(r => h('div', { class: `slot ${sortPrice(r) === dayMin ? 'min' : ''}`, title: `${r.label} · open on ${siteOfUrl(r.buyUrl)}`, onclick: () => scout.open(r.buyUrl) },
        h('span', { class: 't' }, timeLabel(r.local),
          h('button', {
            class: `slot-save ${isSaved(r.id) ? 'on' : ''}`, title: isSaved(r.id) ? 'Remove from Saved' : 'Save this showtime',
            html: isSaved(r.id) ? ICON.bookmarked : ICON.bookmark, onclick: e => { e.stopPropagation(); toggleSave(r); },
          })),
        h('span', { class: 'sp' }, money(sortPrice(r))),
        h('span', { class: 'w' }, `${r.theater.replace(/\s+and XD$/i, '')} · ${r.label}`)))));
  }
  return days;
}

function footnote(run) {
  const usesFandango = run.rows.some(r => siteName(r.source) === 'Fandango');
  const usesRegal = run.rows.some(r => siteName(r.source) === 'RegMovies.com');
  return h('div', { class: 'footnote' },
    h('div', {}, 'Prices are the adult ticket price each theater\'s own website gives for that showtime, before sales tax and online fees, with no membership or rewards discounts. "Open" goes straight to that showtime on the theater\'s site.'),
    usesRegal ? h('div', {}, 'Regal reports its prices with tax included; the price shown here subtracts the tax Regal reports.') : null,
    usesFandango ? h('div', { class: 'warn-line' }, 'Prices marked "from Fandango" include sales tax. They are used when a theater is not Cinemark, AMC or Regal, or when the theater\'s site was too busy to answer. "Open" still goes to the theater\'s own site where it can.') : null,
    run.warnings.length ? h('div', { class: 'warn-line' }, `${run.warnings.length} step${run.warnings.length > 1 ? 's' : ''} had trouble: ${run.warnings.slice(-3).join(' · ')}`) : null);
}

// Replaces one part of the results only when what it shows has changed.
function swapPart(ui, name, sig, build) {
  if (ui.sigs[name] === sig) return;
  ui.sigs[name] = sig;
  const el = build();
  ui[name].replaceWith(el);
  ui[name] = el;
}

function updateResults(run) {
  const host = document.getElementById('resultsHost');
  if (!host) return;
  const savedKey = state.saved.map(x => x.id).join('|');
  const sig = [run.rows.length, run.view, run.filterTime, run.filterTheater, run.finished, run.order.length, run.warnings.length, savedKey].join('§');
  if (host._sig === sig) return;
  host._sig = sig;

  if (!run.rows.length) {
    host._ui = null;
    host.replaceChildren(...(run.finished ? [h('div', { class: 'state' }, h('div', { class: 'big-icon', html: ICON.film }),
      h('h2', {}, 'No prices found'), h('p', {}, run.message || 'Try a different version, zip code or theaters.'))] : []));
    return;
  }
  let ui = host._ui;
  if (!ui) {
    ui = { best: h('div'), tools: h('div'), body: h('div'), foot: h('div'), rowEls: new Map(), sigs: {}, list: null };
    host.replaceChildren(ui.best, ui.tools, ui.body, ui.foot);
    host._ui = ui;
  }

  const open = run.rows.filter(r => !r.soldOut);
  const sorted = [...(open.length ? open : run.rows)].sort((a, b) => sortPrice(a) - sortPrice(b) || a.utc.localeCompare(b.utc));
  const best = sorted[0];
  const sameCount = sorted.filter(r => sortPrice(r) === sortPrice(best)).length - 1;
  const bestEvening = sorted.find(isEvening);
  swapPart(ui, 'best', [best.id, sortPrice(best), isSaved(best.id), run.finished, sameCount, bestEvening && bestEvening.id].join('§'),
    () => bestCard(run, best, sameCount, bestEvening));
  swapPart(ui, 'tools', [run.view, run.filterTime, run.filterTheater, run.order.join(',')].join('§'), () => toolsBar(run));

  const rows = filteredRows(run);
  const minPrice = Math.min(...rows.map(sortPrice));
  if (run.view === 'price') {
    if (!ui.list) {
      ui.list = h('div', { class: 'list' });
      ui.body.replaceChildren(ui.list);
    }
    rows.sort((a, b) => sortPrice(a) - sortPrice(b) || a.utc.localeCompare(b.utc));
    const nodes = rows.slice(0, 200).map(r => {
      const rsig = `${isSaved(r.id)}§${sortPrice(r) === minPrice}`;
      let c = ui.rowEls.get(r.id);
      if (!c || c.sig !== rsig) {
        const el = resultRow(r, sortPrice(r) === minPrice);
        if (!c) {
          el.classList.add('fresh');
          el.addEventListener('animationend', () => el.classList.remove('fresh'), { once: true });
        }
        c = { el, sig: rsig };
        ui.rowEls.set(r.id, c);
      }
      return c.el;
    });
    const cur = ui.list.children;
    if (cur.length !== nodes.length || nodes.some((n, i) => cur[i] !== n)) ui.list.replaceChildren(...nodes);
  } else {
    ui.list = null;
    ui.body.replaceChildren(daysView(rows));
  }
  swapPart(ui, 'foot', [run.rows.some(r => siteName(r.source) === 'Fandango'), run.rows.some(r => siteName(r.source) === 'RegMovies.com'), run.warnings.length].join('§'),
    () => footnote(run));
}

/* ---------- saved showtimes ---------- */

const isSaved = id => state.saved.some(x => x.id === id);

function seatStatus(left, total) {
  if (left === 0) return 'soldout';
  if (left == null) return 'listed';
  return left <= Math.max(5, Math.ceil((total || 0) * 0.1)) ? 'few' : 'available';
}

function updateSavedPill() {
  document.getElementById('savedCount').textContent = state.saved.length;
  document.getElementById('savedPill').classList.toggle('has', state.saved.length > 0);
  const bad = state.saved.some(x => x.check && ['soldout', 'gone', 'closed'].includes(x.check.status));
  document.getElementById('savedPill').classList.toggle('alert', bad);
}

async function toggleSave(row) {
  if (isSaved(row.id)) {
    state.saved = await scout.removeSaved(row.id);
    toast('Removed from Saved.');
  } else {
    const run = state.run;
    const item = {
      ...row,
      movie: { id: run.movie.id, title: run.movie.title, poster: run.movie.poster, rating: run.movie.rating, runtime: run.movie.runtime },
      variant: { lang: run.variant.lang, format: run.variant.format },
      zip: run.zip,
      check: {
        checkedAt: Date.now(),
        status: row.soldOut ? 'soldout' : seatStatus(row.seatsLeft, row.seatsTotal),
        seatsLeft: row.seatsLeft,
        seatsTotal: row.seatsTotal,
        seatsFrom: row.seatsLeft != null ? siteName(row.source) : null,
        beforeTax: row.beforeTax,
        withTax: row.withTax,
        label: row.label,
        note: '',
      },
    };
    state.saved = await scout.addSaved(item);
    toast('Saved. Ticket Scout checks it again each time you open the app.');
  }
  updateSavedPill();
  queueRender();
}

function saveButton(row, big) {
  const on = isSaved(row.id);
  return h('button', {
    class: `btn ${big ? '' : 'small square'} save-btn ${on ? 'on' : ''}`,
    title: on ? 'Remove from Saved' : 'Save this showtime',
    onclick: e => { e.stopPropagation(); toggleSave(row); },
  }, icon(on ? 'bookmarked' : 'bookmark'), big ? (on ? 'Saved' : 'Save') : null);
}

function countdown(utc) {
  const mins = Math.round((new Date(utc).getTime() - Date.now()) / 60000);
  if (mins <= 0) return 'starting now';
  if (mins < 60) return `starts in ${mins} min`;
  if (mins < 24 * 60) return `starts in ${Math.floor(mins / 60)} h ${mins % 60} min`;
  const days = Math.round(mins / 1440);
  return `in ${days} day${days > 1 ? 's' : ''}`;
}

function ago(ts) {
  if (!ts) return 'not yet';
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} h ago`;
}

function statusChip(item) {
  const c = item.check || {};
  if (state.savedChecking.has(item.id)) {
    return h('span', { class: 'status-chip checking' }, h('span', { class: 'spinner', style: 'width:12px;height:12px' }), 'Checking the theater\'s site…');
  }
  const seats = c.seatsLeft != null
    ? (c.seatsTotal ? `${c.seatsLeft} of ${c.seatsTotal} seats left` : `${c.seatsLeft} seats left`)
    : '';
  const map = {
    available: ['good', `Available${seats ? ` · ${seats}` : ''}`],
    few: ['warn', `Almost full · only ${c.seatsLeft} seat${c.seatsLeft === 1 ? '' : 's'} left`],
    soldout: ['bad', 'Sold out'],
    gone: ['bad', 'No longer listed — the theater may have cancelled or moved it'],
    closed: ['bad', 'No longer on sale'],
    listed: ['muted', 'Still on the schedule · seat count not available'],
    unknown: ['muted', 'Could not check right now'],
  };
  const [cls, text] = map[c.status] || map.unknown;
  return h('span', { class: `status-chip ${cls}`, title: c.note || '' }, h('i', {}), text);
}

// The latest check's price when it has one, else the price from when it was saved.
function savedPrice(item) {
  const c = item.check || {};
  const src = c.beforeTax != null || c.withTax != null ? c : item;
  const before = src.beforeTax != null;
  const now = before ? src.beforeTax : src.withTax;
  const was = before ? item.beforeTax : item.withTax;
  return { now, was, withTax: src.withTax, before, changed: !!c.priceChanged && was != null && now != null };
}

function savedCard(item) {
  const p = savedPrice(item);
  const c = item.check || {};
  const label = c.label || item.label;
  const dead = ['soldout', 'gone', 'closed'].includes(c.status);
  return h('div', { class: `saved-card ${dead ? 'dead' : ''}` },
    h('div', { class: 'sc-poster' }, posterEl(item.movie, 'poster mini')),
    h('div', { class: 'sc-main' },
      h('div', { class: 'sc-title' }, cleanTitle(item.movie.title),
        h('span', { class: 'pill' }, h('i', { style: `background:${langColor(item.lang || item.variant.lang)}` }), item.lang || item.variant.lang),
        h('span', { class: 'fmt-tag' }, item.formatLabel || item.format)),
      h('div', { class: 'sc-when' }, icon('clock', 'ic-sm'), `${dayLabel(item.local, true)} · ${timeLabel(item.local)}`,
        h('span', { class: 'sc-count' }, countdown(item.utc))),
      h('div', { class: 'sc-where' }, h('b', {}, item.theater),
        item.distance != null ? ` · ${Number(item.distance).toFixed(1)} mi` : '', item.zip ? ` from ${item.zip}` : ''),
      item.address ? h('div', { class: 'sc-addr' }, item.address) : null,
      h('div', { class: 'sc-status' }, statusChip(item),
        h('span', { class: 'sc-checked' }, `Checked ${ago(c.checkedAt)}${c.seatsFrom ? ` · seats from ${c.seatsFrom}` : ''}`))),
    h('div', { class: 'sc-price' },
      h('div', { class: 'big' }, money(p.now)),
      h('div', { class: 'small' }, p.before ? (p.withTax != null ? `${money(p.withTax)} with tax` : 'before tax') : 'includes tax'),
      label ? h('span', { class: `ticket-type ${isDeal(label) ? 'deal' : ''}` }, label) : null,
      p.changed ? h('div', { class: 'changed' }, `was ${money(p.was)} when saved`) : null),
    h('div', { class: 'sc-actions' },
      h('button', { class: 'btn small primary', onclick: () => scout.open(item.buyUrl), disabled: c.status === 'gone' }, `Open on ${siteOfUrl(item.buyUrl).replace(/(Theatres)?\.com$/, '').replace('RegMovies', 'Regal')}`, icon('external')),
      h('div', { style: 'display:flex;gap:6px' },
        h('button', { class: 'btn small', title: 'Copy details', onclick: () => copyItem(item), html: ICON.copy, style: 'flex:1;justify-content:center' }),
        h('button', { class: 'btn small danger', title: 'Remove', onclick: async () => { state.saved = await scout.removeSaved(item.id); updateSavedPill(); render(); }, html: ICON.trash, style: 'flex:1;justify-content:center' }))));
}

function copyItem(item) {
  const p = savedPrice(item);
  const text = `${cleanTitle(item.movie.title)} (${item.lang || item.variant.lang}, ${item.formatLabel || item.format}) — ${dayLabel(item.local, true)} at ${timeLabel(item.local)} — ${item.theater}${item.address ? `, ${item.address}` : ''} — ${money(p.now)} ${p.before ? 'before tax' : 'incl. tax'} — ${item.buyUrl}`;
  navigator.clipboard.writeText(text).then(() => toast('Copied the showtime details.'), () => toast('Could not copy.'));
}

function renderSaved() {
  const wrap = h('div', { class: 'wrap' });
  const busy = state.savedChecking.size > 0;
  wrap.append(h('div', { class: 'sr-head' },
    h('button', { class: 'btn ghost small', onclick: () => { state.view = state.run ? 'search' : 'home'; render(); } }, icon('back'), state.run ? 'Results' : 'Movies'),
    h('div', {},
      h('h1', {}, 'Saved showtimes'),
      h('div', { class: 'sub' }, state.saved.length
        ? `Checked ${ago(state.savedCheckedAt)} · checked again each time you open the app and every 30 minutes while it is open · removed once they start`
        : 'Showtimes you save appear here.')),
    h('div', { class: 'spacer' }),
    state.saved.length ? h('button', { class: 'btn', disabled: busy, onclick: () => scout.checkSaved() },
      busy ? h('span', { class: 'spinner' }) : icon('refresh'), busy ? 'Checking…' : 'Check now') : null));

  if (!state.saved.length) {
    wrap.append(h('div', { class: 'state' }, h('div', { class: 'big-icon', html: ICON.bookmark }),
      h('h2', {}, 'Nothing saved yet'),
      h('p', {}, 'Run a search and press the bookmark next to any showtime to keep it here.')));
    return wrap;
  }
  const byDay = new Map();
  for (const it of [...state.saved].sort((a, b) => a.utc.localeCompare(b.utc))) {
    const d = it.local.slice(0, 10);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(it);
  }
  for (const [d, list] of byDay) {
    wrap.append(h('div', { class: 'label' }, dayLabel(`${d}T12:00`, true)));
    wrap.append(h('div', { class: 'saved-list' }, list.map(savedCard)));
  }
  return wrap;
}

function savedStrip() {
  if (!state.saved.length) return null;
  const list = [...state.saved].sort((a, b) => a.utc.localeCompare(b.utc)).slice(0, 4);
  return h('div', { class: 'strip' },
    h('div', { class: 'strip-head' },
      h('div', { class: 'label', style: 'margin:0' }, `Your saved showtimes · ${state.saved.length}`),
      h('button', { class: 'btn small ghost', onclick: () => { state.view = 'saved'; render(); } }, 'See all', icon('arrow'))),
    h('div', { class: 'strip-row' }, list.map(it => {
      const c = it.check || {};
      const p = savedPrice(it);
      return h('button', { class: 'mini-card', onclick: () => { state.view = 'saved'; render(); } },
        posterEl(it.movie, 'poster mini'),
        h('div', { class: 'mc-main' },
          h('b', {}, cleanTitle(it.movie.title)),
          h('span', {}, `${dayLabel(it.local)} · ${timeLabel(it.local)}`),
          h('span', { class: 'mc-th' }, it.theater),
          h('span', { class: `mc-status ${c.status || 'unknown'} ${state.savedChecking.has(it.id) ? 'checking' : ''}` },
            state.savedChecking.has(it.id) ? 'Checking…' : ({ available: 'Available', few: 'Almost full', soldout: 'Sold out', gone: 'Not listed', closed: 'Not on sale', listed: 'Listed' }[c.status] || 'Not checked'))),
        h('div', { class: 'mc-price' }, money(p.now)));
    })));
}

// The Saved screen is redrawn whole; on the home screen only the saved strip is,
// so the movie search box keeps its text and focus.
function redrawSaved() {
  if (state.view === 'saved') render();
  else if (state.view === 'home') {
    const host = document.getElementById('stripHost');
    if (host) {
      host.innerHTML = '';
      const s = savedStrip();
      if (s) host.append(s);
    }
  } else if (state.view === 'search') {
    queueRender();
  }
}

async function refreshSaved(announce) {
  const { items, removed } = await scout.listSaved();
  state.saved = items;
  updateSavedPill();
  if (removed.length && announce !== false) {
    toast(removed.length === 1
      ? `Removed a saved showtime that already started: ${cleanTitle(removed[0].movie.title)} at ${removed[0].theater}.`
      : `Removed ${removed.length} saved showtimes that already started.`, 7000);
  }
  if (removed.length) redrawSaved();
}

let announceCheck = false;
scout.onSavedChecking(({ ids }) => {
  ids.forEach(id => state.savedChecking.add(id));
  redrawSaved();
});
scout.onSavedUpdate(({ id, check }) => {
  const it = state.saved.find(x => x.id === id);
  if (it) it.check = check;
  state.savedChecking.delete(id);
  updateSavedPill();
  redrawSaved();
});
scout.onSavedChecked(({ at }) => {
  state.savedCheckedAt = at;
  state.savedChecking.clear();
  redrawSaved();
  if (announceCheck) {
    announceCheck = false;
    const n = s => state.saved.filter(x => x.check && x.check.status === s).length;
    const parts = [];
    if (n('soldout')) parts.push(`${n('soldout')} sold out`);
    if (n('gone') + n('closed')) parts.push(`${n('gone') + n('closed')} no longer available`);
    if (n('few')) parts.push(`${n('few')} almost full`);
    const changed = state.saved.filter(x => x.check && x.check.priceChanged).length;
    if (changed) parts.push(`${changed} changed price`);
    if (state.saved.length) {
      toast(`Checked ${state.saved.length} saved showtime${state.saved.length > 1 ? 's' : ''}: ${parts.length ? parts.join(', ') : 'all still available'}.`, parts.length ? 9000 : 4500);
    }
  }
});

/* ---------- top-level render ---------- */

function render() {
  $app.innerHTML = '';
  if (state.view === 'search' && state.run) {
    $app.append(renderSearch());
    renderSearchParts();
  } else if (state.view === 'saved') {
    $app.append(renderSaved());
  } else {
    $app.append(renderHome());
  }
}

setInterval(() => {
  if (state.view === 'search' && state.run && !state.run.finished) queueRender();
}, 1000);

document.getElementById('zipPill').addEventListener('click', openZipPopover);
document.getElementById('savedPill').addEventListener('click', () => { state.view = 'saved'; render(); });

// Passed showtimes leave the list within a minute of their start time, and every
// saved showtime is checked again every 30 minutes while the app is open.
setInterval(async () => {
  await refreshSaved();
  if (state.view === 'saved') render();
}, 60 * 1000);
setInterval(() => scout.checkSaved(), 30 * 60 * 1000);
scout.onSearchEvent(onSearchEvent);
scout.onUpcomingProgress(p => {
  state.upcomingStep = p;
  if (p.movie && !state.upcomingLive.some(m => m.id === p.movie.id)) state.upcomingLive.push(p.movie);
  if (state.view === 'home') renderUpcomingOnly();
});
scout.onCatalogProgress(p => {
  state.catalogStep = p;
  if (state.view === 'home' && state.catalogLoading) {
    const line = document.querySelector('.loading-line');
    if (line) line.lastChild.textContent = catalogLine(p);
  }
});
scout.onNeedsHuman(({ site }) => toast(`${site} wants to confirm you are a person. A window opened — finish the check there and the search continues.`, 12000));

(async () => {
  state.settings = { ...state.settings, ...(await scout.getSettings()) };
  updateZipPill();
  await refreshSaved();
  if (state.saved.length) {
    announceCheck = true;
    scout.checkSaved();
  }
  loadCatalog(false);
})();
