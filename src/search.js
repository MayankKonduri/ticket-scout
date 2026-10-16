const fandango = require('./fandango');
const cinemark = require('./chains/cinemark');
const amc = require('./chains/amc');
const regal = require('./chains/regal');
const { nextDates, round2 } = require('./util');

const CHAINS = {
  cinemark: { mod: cinemark, site: 'Cinemark.com', worker: 'cinemark' },
  amc: { mod: amc, site: 'AMCTheatres.com', worker: 'amc' },
  regal: { mod: regal, site: 'RegMovies.com', worker: 'regal' },
};

function chainOf(t) {
  const code = String(t.chain || '').toUpperCase();
  const name = String(t.name || '');
  if (code === 'AMC' || /^amc\b/i.test(name)) return 'amc';
  if (code === 'CNMK' || /^(cinemark|tinseltown|cin[eé]arts|century)\b/i.test(name)) return 'cinemark';
  if (code === 'REGL' || code === 'RGL' || /^(regal|edwards|ua)\b/i.test(name)) return 'regal';
  return null;
}

// What a saved showtime needs to be looked up again on the chain's site later.
function refFor(chainKey, th, st) {
  if (chainKey === 'cinemark') {
    return { chain: 'cinemark', theaterId: th.id, timeZone: th.timeZone, movieId: st.movieId, showtimeId: st.id, linkedId: st.linkedId, local: st.local };
  }
  if (chainKey === 'amc') {
    return { chain: 'amc', market: th.market, slug: th.slug, timeZone: th.timeZone, showtimeId: st.id, siteTitle: st.siteTitle, local: st.local };
  }
  if (chainKey === 'regal') {
    return { chain: 'regal', code: th.code, timeZone: th.timeZone, showtimeId: st.id, hoCode: st.hoCode, siteTitle: st.siteTitle, date: st.date, local: st.local };
  }
  return { chain: 'fandango', local: st.local };
}

// The same showtime on Fandango, matched by start time. Fandango's seat page is
// where AMC and Regal seat counts can be read.
function fandangoUrlFor(t, utc) {
  const at = new Date(utc).getTime();
  const hit = t.shows.find(s => Math.abs(new Date(s.utc).getTime() - at) < 90000);
  return hit ? hit.jumpUrl : null;
}

function wantedShow(st, variant) {
  if (st.lang && st.lang !== variant.lang) return false;
  if (st.format && variant.format !== st.format) return false;
  return true;
}

const NEAREST = 10;

// The 10 theaters nearest the zip code that show the chosen version of the movie
// in the next `days` days, with Fandango's showtimes for each. Fandango's
// per-movie list is quick but stops near 15 miles in busy cities; when it gives
// fewer than 10, Fandango's full listing (about 50 miles) is read as well.
async function discover(opts, workers, emit) {
  const { movie, variant, zip, days = 7 } = opts;
  const dates = opts.dates && opts.dates.length ? [...opts.dates].sort() : nextDates(days);
  const now = Date.now();
  const found = new Map();
  const add = t => {
    const cur = found.get(t.fid) || { ...t, shows: [] };
    const seen = new Set(cur.shows.map(s => s.utc));
    for (const s of t.shows) {
      const utc = new Date(s.utc).toISOString();
      if (new Date(utc).getTime() <= now || seen.has(utc)) continue;
      seen.add(utc);
      cur.shows.push({ ...s, utc });
    }
    found.set(t.fid, cur);
  };
  const count = () => [...found.values()].filter(t => t.shows.length).length;

  for (let i = 0; i < dates.length; i++) {
    emit({ type: 'progress', stage: 'near', index: i + 1, count: dates.length, date: dates[i], found: count() });
    try {
      (await fandango.theatersFor(workers.fandango, movie.id, dates[i], zip, variant.key)).forEach(add);
    } catch {
      // One day missing from Fandango's answer only shortens the list.
    }
  }
  if (count() < NEAREST) {
    for (let i = 0; i < dates.length; i++) {
      emit({ type: 'progress', stage: 'far', index: i + 1, count: dates.length, date: dates[i], found: count() });
      let pages = 1;
      for (let page = 1; page <= Math.min(pages, 5); page++) {
        try {
          const r = await fandango.listingPage(workers.fandango, zip, dates[i], page, movie.id, variant.key);
          pages = r.totalPages;
          r.theaters.filter(t => t.shows.length).forEach(add);
        } catch {
          break;
        }
      }
    }
  }
  return [...found.values()]
    .filter(t => t.shows.length)
    .sort((a, b) => (a.distance ?? 99) - (b.distance ?? 99))
    .slice(0, NEAREST)
    .map(t => {
      const chainKey = chainOf(t);
      return {
        ...t,
        site: chainKey ? CHAINS[chainKey].site : 'Fandango',
        showCount: t.shows.length,
        dayCount: new Set(t.shows.map(s => s.local.slice(0, 10))).size,
      };
    });
}

// Finds the cheapest adult tickets for one version of a movie at the theaters
// the person picked, over the next `days` days. Showtimes and prices come from
// each theater chain's own website.
async function search(opts, workers, emit) {
  const { movie, variant, zip, days = 7 } = opts;
  const dates = opts.dates && opts.dates.length ? [...opts.dates].sort() : nextDates(days);
  const now = Date.now();
  const cancelled = () => opts.signal && opts.signal.cancelled;
  let done = 0;
  let total = 0;
  const bump = (d = 0, t = 0) => {
    done += d;
    total += t;
    emit({ type: 'progress', done, total });
  };

  const chosen = (opts.theaters || [])
    .map(t => ({ ...t, key: t.fid, chainKey: chainOf(t), shows: t.shows.filter(s => new Date(s.utc).getTime() > now) }))
    .sort((a, b) => (a.distance ?? 99) - (b.distance ?? 99));
  if (!chosen.length) {
    emit({ type: 'done', rows: 0, message: 'No theaters were selected.' });
    return;
  }

  emit({
    type: 'theaters',
    theaters: chosen.map(t => ({
      key: t.key, name: t.name, distance: t.distance, address: t.address,
      chain: t.chainKey ? CHAINS[t.chainKey].site : 'Fandango',
      fandangoShows: t.shows.length,
    })),
  });
  emit({ type: 'phase', phase: 'price', text: 'Reading showtimes and prices on each theater\'s website' });

  // Theaters of the same chain share one browser tab and its pace, so each chain
  // works through its theaters in turn while the chains run side by side.
  const groups = new Map();
  for (const t of chosen) {
    const g = t.chainKey || 'fandango';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(t);
  }

  let rows = 0;
  const pushRow = (t, st, p, source, ref) => {
    rows++;
    emit({
      type: 'result',
      row: {
        id: `${t.key}:${st.id || st.utc}`,
        ref,
        fandangoUrl: st.jumpUrl || fandangoUrlFor(t, st.utc),
        chainSite: t.chainKey ? CHAINS[t.chainKey].site : 'Fandango',
        theater: t.name,
        theaterKey: t.key,
        distance: t.distance,
        address: t.address,
        utc: st.utc,
        local: st.local,
        lang: st.lang || variant.lang,
        format: st.format || variant.format,
        formatLabel: st.formatLabel || p.formatLabel || st.format || variant.format,
        beforeTax: p.beforeTax,
        withTax: p.withTax,
        taxNote: p.beforeTax == null ? 'Includes tax' : null,
        fee: p.fee ?? null,
        label: p.label,
        types: p.types || [],
        buyUrl: p.buyUrl || st.jumpUrl,
        source,
        seatsLeft: p.seatsLeft ?? st.seatsLeft ?? null,
        seatsTotal: st.seatsTotal ?? null,
        soldOut: !!st.soldOut,
      },
    });
  };

  async function viaFandango(t, reason) {
    emit({ type: 'theater', key: t.key, status: 'pricing', note: reason || 'Using Fandango prices' });
    bump(0, t.shows.length);
    if (t.shows[0]) workers.tickets.startAt(t.shows[0].jumpUrl);
    let n = 0;
    for (const s of t.shows) {
      if (cancelled()) return;
      try {
        const p = await fandango.fandangoPrice(workers.tickets, s.jumpUrl);
        if (p) {
          n++;
          const st = { utc: s.utc, local: s.local.slice(0, 19), id: s.utc, jumpUrl: s.jumpUrl, soldOut: s.soldOut };
          pushRow(t, st, { ...p, buyUrl: s.jumpUrl }, 'Fandango (incl. tax)', refFor(null, null, st));
        }
      } catch (err) {
        emit({ type: 'log', level: 'warn', text: `${t.name}: Fandango price failed (${err.message})` });
      }
      bump(1);
    }
    emit({ type: 'theater', key: t.key, status: 'done', note: `${n} showtimes · Fandango prices` });
  }

  async function viaSite(t) {
    const chain = CHAINS[t.chainKey];
    const w = workers[chain.worker];
    emit({ type: 'theater', key: t.key, status: 'matching', note: `Finding it on ${chain.site}` });
    let siteTheater;
    try {
      siteTheater = await chain.mod.resolve(w, t, zip);
    } catch (err) {
      emit({ type: 'log', level: 'warn', text: `${t.name}: ${chain.site} did not answer (${err.message})` });
    }
    if (!siteTheater) return viaFandango(t, `Not found on ${chain.site}, using Fandango`);

    emit({ type: 'theater', key: t.key, status: 'reading', note: `Reading the schedule on ${chain.site}` });
    let shows;
    try {
      shows = await chain.mod.showtimes(w, siteTheater, movie.title, dates);
    } catch (err) {
      emit({ type: 'log', level: 'warn', text: `${t.name}: could not read ${chain.site} (${err.message})` });
      return viaFandango(t, `${chain.site} unavailable, using Fandango`);
    }
    shows = shows
      .filter(s => new Date(s.utc).getTime() > now)
      .filter(s => wantedShow(s, variant))
      .filter(s => !(s.langHint && s.langHint !== variant.lang.toLowerCase()));
    shows.sort((a, b) => a.utc.localeCompare(b.utc));
    if (!shows.length) {
      emit({ type: 'theater', key: t.key, status: 'done', note: `${chain.site} lists no ${variant.lang} showtimes this week` });
      return;
    }
    emit({ type: 'theater', key: t.key, status: 'pricing', note: `Pricing ${shows.length} showtimes on ${chain.site}` });
    bump(0, shows.length);
    let priced = 0;
    let fallbacks = 0;
    for (const st of shows) {
      if (cancelled()) return;
      try {
        const p = await chain.mod.price(w, siteTheater, st);
        if (p) {
          const merged = { ...st, lang: st.lang || p.lang, format: st.format || p.format, formatLabel: st.formatLabel || p.formatLabel };
          if (wantedShow(merged, variant)) {
            priced++;
            pushRow(t, merged, p, chain.site, refFor(t.chainKey, siteTheater, st));
          }
        }
      } catch (err) {
        // The chain's site would not give this price (it may be refusing for a
        // while). Fandango's price for the same showtime, which includes tax, is
        // better than a gap; the row says where it came from. Fandango's list holds
        // only the chosen version, so a match by start time is the right language.
        const furl = fandangoUrlFor(t, st.utc);
        let fp = null;
        if (furl) {
          workers.tickets.startAt(furl);
          fp = await fandango.fandangoPrice(workers.tickets, furl).catch(() => null);
        }
        if (fp) {
          priced++;
          fallbacks++;
          pushRow(t, { ...st, jumpUrl: furl }, { ...fp, buyUrl: chain.mod.buyUrl(siteTheater, st) },
            `Fandango (incl. tax) · ${chain.site} busy`, refFor(t.chainKey, siteTheater, st));
        } else {
          emit({ type: 'log', level: 'warn', text: `${t.name} ${st.local.slice(5, 16).replace('T', ' ')}: price not available (${err.message})` });
        }
      }
      bump(1);
      emit({ type: 'theater', key: t.key, status: 'pricing', note: `Priced ${priced} of ${shows.length} on ${chain.site}` });
    }
    emit({
      type: 'theater', key: t.key, status: 'done',
      note: fallbacks
        ? `${priced - fallbacks} priced on ${chain.site}, ${fallbacks} from Fandango (site busy)`
        : `${priced} showtimes priced on ${chain.site}`,
    });
  }

  await Promise.all([...groups.entries()].map(async ([g, list]) => {
    for (const t of list) {
      if (cancelled()) return;
      try {
        if (g === 'fandango') await viaFandango(t);
        else await viaSite(t);
      } catch (err) {
        emit({ type: 'theater', key: t.key, status: 'failed', note: err.message });
      }
    }
  }));

  emit({ type: 'done', rows, message: rows ? `Priced ${rows} showtimes at ${chosen.length} theaters.` : 'No prices could be read.' });
}

module.exports = { discover, search, chainOf, round2 };
