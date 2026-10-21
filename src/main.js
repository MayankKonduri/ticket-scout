const { app, BrowserWindow, ipcMain, shell, nativeTheme, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { SiteWorker } = require('./worker');
const fandango = require('./fandango');
const { search, discover } = require('./search');
const { recheck } = require('./saved');
const { nextDates, slugify } = require('./util');

app.setName('Ticket Scout');
app.setAppUserModelId('com.ticketscout.app');

const args = Object.fromEntries(process.argv.slice(1)
  .filter(a => a.startsWith('--'))
  .map(a => {
    const [k, ...v] = a.slice(2).split('=');
    return [k, v.length ? v.join('=') : true];
  }));

// A test picture must show the page as it is, even when other windows cover the
// test window and Windows would stop painting it.
if (args.shot) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const CATALOG_TTL = 3 * 60 * 60 * 1000;
const testRun = !!(args.selftest || args.shot || args.hidden);
let mainWin = null;
let workers = null;
const searches = new Map();

function storePath() {
  return path.join(app.getPath('userData'), 'ticket-scout.json');
}

function readStore() {
  try {
    return JSON.parse(fs.readFileSync(storePath(), 'utf8'));
  } catch {
    return { settings: {}, catalogs: {} };
  }
}

function writeStore(s) {
  try {
    fs.mkdirSync(path.dirname(storePath()), { recursive: true });
    fs.writeFileSync(storePath(), JSON.stringify(s));
  } catch {
    // The cache only saves time; the app works without it.
  }
}

function send(channel, payload) {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(channel, payload);
}

function makeWorkers() {
  const log = text => {
    send('app:log', { text });
    if (args.selftest) console.log('[log]', text);
  };
  const needsHuman = name => send('app:needs-human', { site: name });
  const mk = (name, startUrl, minInterval) => new SiteWorker({ name, startUrl, minInterval, onLog: log, onNeedsHuman: needsHuman });
  return {
    fandango: mk('Fandango', 'https://www.fandango.com/', 250),
    tickets: mk('Fandango tickets', 'https://tickets.fandango.com/mobileexpress/seatselection', 900),
    // Cinemark answers "too many requests" above roughly 20 pages a minute, and
    // refuses this browser for a while after heavy use.
    cinemark: mk('Cinemark', 'https://www.cinemark.com/', 4500),
    amc: mk('AMC', 'https://www.amctheatres.com/', 900),
    regal: mk('Regal', 'https://www.regmovies.com/theatres/regal-gateway-0949', 500),
  };
}

async function getCatalog(zip, force) {
  const store = readStore();
  const hit = store.catalogs && store.catalogs[zip];
  if (!force && hit && Date.now() - hit.fetchedAt < CATALOG_TTL) return { ...hit, cached: true };
  const dates = nextDates(3);
  const movies = await fandango.catalog(workers.fandango, zip, dates, p => send('catalog:progress', p));
  const entry = { zip, fetchedAt: Date.now(), movies };
  store.catalogs = { [zip]: entry, ...Object.fromEntries(Object.entries(store.catalogs || {}).filter(([z]) => z !== zip).slice(0, 4)) };
  writeStore(store);
  return { ...entry, cached: false };
}

// Movies with tickets on sale for later dates near the zip code. Kept for 3 hours
// like the movie list, because the check asks Fandango about every upcoming movie.
async function getUpcoming(zip, force) {
  const store = readStore();
  const hit = store.upcoming && store.upcoming[zip];
  if (!force && hit && Date.now() - hit.fetchedAt < CATALOG_TTL) return { ...hit, cached: true };
  const cat = await getCatalog(zip, false);
  const skip = new Set(cat.movies.map(m => String(m.id)));
  const movies = await fandango.upcoming(workers.fandango, zip, skip, p => send('upcoming:progress', p));
  const entry = { zip, fetchedAt: Date.now(), movies };
  const fresh = readStore();
  fresh.upcoming = { [zip]: entry, ...Object.fromEntries(Object.entries(fresh.upcoming || {}).filter(([z]) => z !== zip).slice(0, 4)) };
  writeStore(fresh);
  return { ...entry, cached: false };
}

function createWindow() {
  nativeTheme.themeSource = 'light';
  mainWin = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#ffffff',
    title: 'Ticket Scout',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#ffffff', symbolColor: '#111111', height: 44 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: !args.shot,
    },
  });
  mainWin.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWin.once('ready-to-show', () => {
    if (!args.hidden) mainWin.show();
  });
  mainWin.on('focus', () => mainWin.flashFrame(false));
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
  // The hidden site tabs are windows too, so closing the main window must end the app.
  mainWin.on('closed', () => {
    mainWin = null;
    app.quit();
  });
}

const SAFE_HOSTS = /(^|\.)(fandango\.com|cinemark\.com|amctheatres\.com|regmovies\.com|google\.com)$/i;

function openExternal(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && SAFE_HOSTS.test(u.hostname)) shell.openExternal(u.href);
  } catch {
    // Ignore anything that is not a valid web address.
  }
}

/* ---------- saved showtimes ---------- */

// Removes saved showtimes whose start time has passed. Returns what was removed.
function pruneSaved() {
  const s = readStore();
  const now = Date.now();
  const all = s.saved || [];
  const keep = all.filter(x => new Date(x.utc).getTime() > now);
  const removed = all.filter(x => !keep.includes(x));
  if (removed.length) {
    s.saved = keep;
    writeStore(s);
  }
  return { items: keep, removed };
}

function updateSaved(id, patch) {
  const s = readStore();
  const item = (s.saved || []).find(x => x.id === id);
  if (!item) return null;
  Object.assign(item, patch);
  writeStore(s);
  return item;
}

let checking = null;

// Checks every saved showtime again, one chain site at a time per chain, and
// sends each answer to the window as it arrives.
async function checkSaved(ids) {
  if (checking) return checking;
  checking = (async () => {
    const { items } = pruneSaved();
    const todo = items.filter(x => !ids || ids.includes(x.id));
    send('saved:checking', { ids: todo.map(x => x.id) });
    const byChain = new Map();
    for (const it of todo) {
      const k = (it.ref && it.ref.chain) || 'fandango';
      if (!byChain.has(k)) byChain.set(k, []);
      byChain.get(k).push(it);
    }
    await Promise.all([...byChain.values()].map(async list => {
      for (const it of list) {
        // Saved showtimes are always checked against the live sites, not the cache.
        const ws = Object.values(workers);
        ws.forEach(w => { w.fresh++; });
        let check;
        try {
          check = await recheck(workers, it);
        } finally {
          ws.forEach(w => { w.fresh--; });
        }
        // Compare like with like: a before-tax price only with a before-tax price.
        const both = (a, b) => a != null && b != null;
        check.priceChanged = both(check.beforeTax, it.beforeTax)
          ? Math.abs(check.beforeTax - it.beforeTax) > 0.004
          : both(check.withTax, it.withTax) && Math.abs(check.withTax - it.withTax) > 0.009;
        const updated = updateSaved(it.id, { check });
        if (updated) send('saved:update', { id: it.id, check });
      }
    }));
    send('saved:checked', { at: Date.now() });
  })().finally(() => { checking = null; });
  return checking;
}

ipcMain.handle('saved:list', () => pruneSaved());
ipcMain.handle('movie:dates', (_e, { movie, zip }) =>
  fandango.movieDates(workers.fandango, movie.slug || `${slugify(movie.title)}-${movie.id}`, zip));
ipcMain.handle('saved:add', (_e, item) => {
  const s = readStore();
  s.saved = (s.saved || []).filter(x => x.id !== item.id);
  s.saved.push({ ...item, savedAt: Date.now() });
  s.saved.sort((a, b) => String(a.utc).localeCompare(String(b.utc)));
  writeStore(s);
  return s.saved;
});
ipcMain.handle('saved:remove', (_e, id) => {
  const s = readStore();
  s.saved = (s.saved || []).filter(x => x.id !== id);
  writeStore(s);
  return s.saved;
});
ipcMain.handle('saved:check', (_e, ids) => checkSaved(ids));

ipcMain.handle('settings:get', () => readStore().settings || {});
ipcMain.handle('settings:set', (_e, patch) => {
  const s = readStore();
  s.settings = { ...(s.settings || {}), ...patch };
  writeStore(s);
  return s.settings;
});
ipcMain.handle('catalog:get', (_e, { zip, force }) => getCatalog(zip, force));
ipcMain.handle('catalog:upcoming', (_e, { zip, force }) => getUpcoming(zip, force));
ipcMain.handle('open:external', (_e, url) => openExternal(url));
ipcMain.handle('search:cancel', (_e, id) => {
  const s = searches.get(id);
  if (s) s.cancelled = true;
});
// Theater lists found for the theater picker, kept so the search that follows
// reuses Fandango's showtimes instead of asking again.
const discoveries = new Map();

ipcMain.handle('theaters:find', async (_e, opts) => {
  const id = `d${Date.now()}`;
  const theaters = await discover(opts, workers, ev => send('theaters:progress', { id, ...ev }));
  discoveries.set(id, theaters);
  for (const k of [...discoveries.keys()].slice(0, -5)) discoveries.delete(k);
  return {
    id,
    theaters: theaters.map(t => ({
      fid: t.fid, name: t.name, distance: t.distance, address: t.address, site: t.site,
      showCount: t.showCount, dayCount: t.dayCount,
    })),
  };
});

ipcMain.handle('search:start', (_e, opts) => {
  const id = `s${Date.now()}`;
  const signal = { cancelled: false };
  searches.set(id, signal);
  const picked = new Set(opts.theaterIds || []);
  opts = { ...opts, theaters: (discoveries.get(opts.discoveryId) || []).filter(t => picked.has(t.fid)) };
  let best = null;
  search({ ...opts, signal }, workers, ev => {
    if (ev.type === 'result') {
      const p = ev.row.beforeTax ?? ev.row.withTax;
      if (!ev.row.soldOut && (!best || p < best.p)) best = { p, row: ev.row };
    }
    // A search takes minutes, so one notification says when it has finished if the
    // window is not in front. Test runs (hidden windows) never notify.
    if (ev.type === 'done' && !testRun && mainWin && !mainWin.isFocused()) {
      mainWin.flashFrame(true);
      if (Notification.isSupported()) {
        new Notification({
          title: `Ticket Scout · ${opts.movie.title.replace(/\s*\(\d{4}\)$/, '')}`,
          body: best ? `Cheapest: $${best.p.toFixed(2)} at ${best.row.theater}` : ev.message,
          icon: path.join(__dirname, '..', 'build', 'icon.png'),
        }).show();
      }
    }
    send('search:event', { id, ...ev });
  })
    .catch(err => send('search:event', { id, type: 'error', text: err.message }))
    .finally(() => searches.delete(id));
  return id;
});

// Runs one catalog load and one search without the window and prints what it
// finds, so a change can be checked from the command line:
//   npx electron . --selftest --zip=90045 --movie="Jailer 2" --lang=Telugu
async function selftest() {
  const zip = String(args.zip || '90045');
  const t0 = Date.now();
  const cat = await getCatalog(zip, true);
  console.log(`[catalog] ${cat.movies.length} movies near ${zip} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  for (const m of cat.movies.slice(0, 12)) {
    console.log(`  ${m.title} | ${m.theaters} theaters | ${m.variants.map(v => `${v.lang}/${v.format}`).join(', ')}`);
  }
  let pool = cat.movies;
  if (args.upcoming) {
    const t2 = Date.now();
    const up = await getUpcoming(zip, true);
    console.log(`[upcoming] ${up.movies.length} movies with early tickets near ${zip} in ${((Date.now() - t2) / 1000).toFixed(1)}s`);
    for (const m of up.movies) {
      const vs = m.variants.map(v => `${v.lang}/${v.format}`).join(', ');
      console.log(`  ${m.title} | from ${m.firstDate} (${m.daysOnSale} days) | ${m.theaters} theaters | ${vs} | poster ${m.poster ? 'yes' : 'no'}`);
    }
    pool = [...up.movies, ...cat.movies];
  }
  const want = String(args.movie || 'Jailer 2').toLowerCase();
  const movie = pool.find(m => m.title.toLowerCase().startsWith(want));
  if (!movie) {
    console.log(`[selftest] movie "${args.movie}" not found`);
    return;
  }
  const lang = String(args.lang || movie.variants[0].lang);
  const variant = movie.variants.find(v => v.lang.toLowerCase() === lang.toLowerCase()) || movie.variants[0];
  console.log(`[search] ${movie.title} / ${variant.lang} / ${variant.format}`);
  const rows = [];
  const t1 = Date.now();
  const days = Number(args.days || 7);
  // A movie that opens later is tested on its own first days on sale.
  const dates = movie.upcoming
    ? (await fandango.movieDates(workers.fandango, movie.slug, zip)).slice(0, days)
    : nextDates(days);
  console.log(`[dates] ${dates.join(', ')}`);
  const near = await discover({ movie, variant, zip, dates }, workers, () => {});
  console.log(`[theaters] ${near.length} nearest showing it in ${((Date.now() - t1) / 1000).toFixed(1)}s`);
  near.forEach(t => console.log(`  ${t.distance.toFixed(1)} mi  ${t.name} | ${t.showCount} shows on ${t.dayCount} days | ${t.site}`));
  if (args.theatersOnly) return;
  await search({
    movie, variant, zip, dates, theaters: near.slice(0, Number(args.theaters || 6)), signal: { cancelled: false },
  }, workers, ev => {
    if (ev.type === 'result') rows.push(ev.row);
    else if (ev.type === 'theaters') ev.theaters.forEach(t => console.log(`  theater: ${t.name} (${t.distance} mi) via ${t.chain}`));
    else if (ev.type === 'theater') console.log(`  [${ev.status}] ${ev.key}: ${ev.note || ''}`);
    else if (ev.type === 'log') console.log(`  [warn] ${ev.text}`);
    else if (ev.type === 'done' || ev.type === 'error') console.log(`[${ev.type}] ${ev.message || ev.text}`);
  });
  rows.sort((a, b) => (a.beforeTax ?? a.withTax) - (b.beforeTax ?? b.withTax));
  console.log(`[search] ${rows.length} rows in ${((Date.now() - t1) / 1000).toFixed(1)}s`);
  for (const r of rows) {
    console.log(`  $${r.beforeTax ?? '-'} (tax incl. $${r.withTax ?? '-'}) ${r.label} | ${r.local.replace('T', ' ').slice(0, 16)} | ${r.theater} | ${r.lang}/${r.format} | ${r.source}`);
  }
  fs.writeFileSync(path.join(process.cwd(), 'selftest-result.json'), JSON.stringify({ movie: movie.title, variant, rows }, null, 2));

  // --recheck: checks the cheapest showtime of each theater again, the way a
  // saved showtime is checked when the app opens.
  if (args.recheck) {
    const seen = new Set();
    const pick = rows.filter(r => !seen.has(r.theater) && seen.add(r.theater));
    for (const r of pick) {
      const c = await recheck(workers, { ...r, movie });
      console.log(`[recheck] ${r.theater} ${r.local.slice(0, 16)} -> ${c.status} | seats ${c.seatsLeft ?? '-'}/${c.seatsTotal ?? '-'} (${c.seatsFrom || 'n/a'}) | $${c.beforeTax ?? '-'} ${c.label || ''} ${c.note}`);
    }
  }
}

// A second click on the desktop icon brings the open window forward instead of
// starting another copy.
const primary = args.selftest || args.shot || app.requestSingleInstanceLock();
if (!primary) app.quit();
app.on('second-instance', () => {
  if (mainWin) {
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.focus();
  }
});

app.whenReady().then(async () => {
  if (!primary) return;
  workers = makeWorkers();
  if (args.selftest) {
    try {
      await selftest();
    } catch (err) {
      console.error('[selftest] failed:', err);
    }
    app.quit();
    return;
  }
  createWindow();
  if (args.shot) {
    // Page messages go to the console, so a scripted check can report back.
    mainWin.webContents.on('console-message', (e, _level, message) => console.log('[page]', message ?? e.message));
    // Saves a picture of the window for a visual check, then quits. --run runs a
    // line of page script first, for example to open a movie.
    const script = args.runFile ? fs.readFileSync(String(args.runFile), 'utf8') : args.run;
    if (script) {
      setTimeout(() => mainWin.webContents.executeJavaScript(String(script)).catch(() => {}), Number(args.runAt || 4000));
    }
    // --wait=6000 takes one picture; --wait=30000,160000 takes one at each time,
    // saved as name-1.png, name-2.png.
    const times = String(args.wait || 15000).split(',').map(Number);
    times.forEach((ms, i) => setTimeout(async () => {
      try {
        const img = await mainWin.webContents.capturePage();
        const file = times.length > 1 ? String(args.shot).replace(/\.png$/i, `-${i + 1}.png`) : String(args.shot);
        fs.writeFileSync(file, img.toPNG());
      } finally {
        if (i === times.length - 1) app.quit();
      }
    }, ms));
  }
});

app.on('before-quit', () => {
  Object.values(workers || {}).forEach(w => w.close());
});

app.on('window-all-closed', () => {
  if (!args.selftest) app.quit();
});
