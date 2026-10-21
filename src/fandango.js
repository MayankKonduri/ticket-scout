const { languageOf, formatFamily, zoneForState, zonedToUtc, localDate } = require('./util');

function variantOf(filmFormatHeader, amenityNames) {
  const lang = languageOf(amenityNames);
  const fmt = formatFamily(filmFormatHeader);
  return { lang, format: fmt, key: `${lang}|${fmt}` };
}

function posterOf(movie) {
  const sizes = (movie.poster && movie.poster.size) || {};
  const url = sizes['400'] || sizes['300'] || sizes['500'] || sizes.full || '';
  // Fandango poster links name a stand-in image first and the real poster after it,
  // under /MasterRepository/. A link without that part shows only the stand-in.
  return /masterrepository/i.test(url) ? url : '';
}

// Movies playing near a zip code, built from Fandango's theater listings for the
// next few days. Each movie lists its language and format options, the way
// Fandango splits "Jailer 2" into Telugu and Tamil showtimes.
async function catalog(fandango, zip, dates, onProgress = () => {}) {
  const movies = new Map();
  const theaters = new Map();
  let step = 0;
  const total = dates.length * 2;
  for (const date of dates) {
    for (let page = 1; page <= 2; page++) {
      step++;
      onProgress({ step, total, date });
      const url = `/napi/theaterswithshowtimes?zipCode=${encodeURIComponent(zip)}&city=&state=&date=${date}`
        + `&page=${page}&favTheaterOnly=false&limit=10&isdesktop=true&filter=open-theaters&filterEnabled=true`;
      let data;
      try {
        data = await fandango.json(url);
      } catch {
        continue;
      }
      for (const th of data.theaters || []) {
        theaters.set(th.id, { id: th.id, name: th.name, chain: th.chainCode || '', distance: th.distance });
        for (const m of th.movies || []) {
          let mv = movies.get(m.id);
          if (!mv) {
            mv = {
              id: String(m.id),
              slug: String(m.mopURI || '').split('/').filter(Boolean)[0] || '',
              title: m.title,
              poster: posterOf(m),
              rating: m.rating || '',
              runtime: m.runtime || 0,
              releaseDate: m.releaseDate || '',
              genres: (m.genres || []).map(g => (typeof g === 'string' ? g : g.name)).filter(Boolean),
              theaters: new Set(),
              variants: new Map(),
              showCount: 0,
              nearest: Infinity,
            };
            movies.set(m.id, mv);
          }
          if (!mv.poster) mv.poster = posterOf(m);
          mv.theaters.add(th.id);
          mv.nearest = Math.min(mv.nearest, th.distance ?? Infinity);
          for (const v of m.variants || []) {
            for (const g of v.amenityGroups || []) {
              const names = (g.amenities || []).map(a => a.name);
              const vt = variantOf(v.filmFormatHeader, names);
              const shows = (g.showtimes || []).filter(s => !s.expired).length;
              if (!shows) continue;
              let entry = mv.variants.get(vt.key);
              if (!entry) {
                entry = { ...vt, theaters: new Set(), shows: 0 };
                mv.variants.set(vt.key, entry);
              }
              entry.theaters.add(th.id);
              entry.shows += shows;
              mv.showCount += shows;
            }
          }
        }
      }
      const pages = data.pagination && data.pagination.totalPages;
      if (pages && page >= pages) break;
    }
  }
  return [...movies.values()]
    .filter(m => m.variants.size)
    .map(m => ({
      ...m,
      theaters: m.theaters.size,
      nearest: Number.isFinite(m.nearest) ? m.nearest : null,
      variants: [...m.variants.values()]
        .map(v => ({ lang: v.lang, format: v.format, key: v.key, theaters: v.theaters.size, shows: v.shows }))
        .sort((a, b) => b.theaters - a.theaters || b.shows - a.shows),
    }))
    .sort((a, b) => b.theaters - a.theaters || b.showCount - a.showCount);
}

// Theaters near the zip code that show the chosen version of the movie on one date,
// with Fandango's showtimes for that version.
async function theatersFor(fandango, movieId, date, zip, variantKey) {
  const url = `/napi/theaterShowtimeGroupings/${movieId}/${date}?isdesktop=true`
    + `&postalCode=${encodeURIComponent(zip)}&zip=${encodeURIComponent(zip)}&isDesktopMOP=true`;
  const data = await fandango.json(url);
  const out = [];
  for (const th of (data.theaterShowtimes && data.theaterShowtimes.theaters) || []) {
    const shows = [];
    for (const v of th.variants || []) {
      for (const g of v.amenityGroups || []) {
        const vt = variantOf(v.filmFormatHeader, (g.amenities || []).map(a => a.name));
        if (vt.key !== variantKey) continue;
        for (const s of g.showtimes || []) {
          if (s.expired) continue;
          shows.push({ utc: s.dateUtc, local: s.dateLocal, jumpUrl: s.ticketingJumpPageURL, soldOut: !!s.isSoldOut });
        }
      }
    }
    out.push({
      fid: String(th.id).toLowerCase(),
      name: th.name,
      chain: th.chainCode || '',
      distance: th.distance,
      address: [th.address1, th.city, th.state, th.zip].filter(Boolean).join(', '),
      city: th.city,
      state: th.state,
      zip: th.zip,
      shows,
    });
  }
  return out;
}

// Dates on which the movie has showtimes near the zip code, as Fandango's own
// date picker shows them. Used to gray out the other days in the calendar.
async function movieDates(fandango, slug, zip) {
  const data = await fandango.json(`/napi/movieCalendar/${slug}?postalCode=${encodeURIComponent(zip)}&zip=${encodeURIComponent(zip)}`);
  return (data.movieCalendar && data.movieCalendar.showtimeDates) || [];
}

// Title, poster, genre, rating and release date from the schema.org record on a
// movie's Fandango page.
function movieInfo(html) {
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    let j;
    try {
      j = JSON.parse(m[1]);
    } catch {
      continue;
    }
    if (j['@type'] !== 'Movie') continue;
    const dur = /PT(?:(\d+)H)?(?:(\d+)M)?/.exec(j.duration || '');
    return {
      title: j.name,
      poster: /masterrepository/i.test(j.image || '') ? String(j.image).replace('/ImageRenderer/0/0/', '/ImageRenderer/400/0/') : '',
      genres: [].concat(j.genre || []),
      rating: j.contentRating || '',
      runtime: dur ? Number(dur[1] || 0) * 60 + Number(dur[2] || 0) : 0,
      releaseDate: j.datePublished || '',
    };
  }
  return {};
}

// Movies from Fandango's "coming soon" page that already sell tickets at a theater
// near the zip code. Fandango's date list for a movie near a zip code holds only
// days with showtimes there; a movie counts when its first day on sale has a
// showtime that can be booked online.
async function upcoming(fandango, zip, skipIds, onProgress = () => {}) {
  const html = await fandango.text('/movies-coming-soon');
  const slugs = [...new Set([...html.matchAll(/\/([a-z0-9-]+-\d+)\/movie-overview/g)].map(m => m[1]))];
  const today = localDate();
  const out = [];
  for (let i = 0; i < slugs.length; i++) {
    onProgress({ step: i + 1, total: slugs.length, found: out.length });
    const slug = slugs[i];
    const id = slug.match(/-(\d+)$/)[1];
    if (skipIds.has(id)) continue;
    let dates;
    try {
      dates = (await movieDates(fandango, slug, zip)).filter(d => d >= today);
    } catch {
      continue;
    }
    if (!dates.length) continue;
    const variants = new Map();
    const theaters = new Set();
    let shows = 0;
    for (const d of dates.slice(0, 1)) {
      let g;
      try {
        g = await fandango.json(`/napi/theaterShowtimeGroupings/${id}/${d}?isdesktop=true`
          + `&postalCode=${encodeURIComponent(zip)}&zip=${encodeURIComponent(zip)}&isDesktopMOP=true`);
      } catch {
        continue;
      }
      for (const th of (g.theaterShowtimes && g.theaterShowtimes.theaters) || []) {
        if (th.isTicketing === false) continue;
        for (const v of th.variants || []) {
          for (const grp of v.amenityGroups || []) {
            const bookable = (grp.showtimes || []).filter(s => !s.expired && s.ticketingJumpPageURL && (!s.type || s.type === 'available'));
            if (!bookable.length) continue;
            const vt = variantOf(v.filmFormatHeader, (grp.amenities || []).map(a => a.name));
            const e = variants.get(vt.key) || { ...vt, theaters: new Set(), shows: 0 };
            e.theaters.add(th.id);
            e.shows += bookable.length;
            variants.set(vt.key, e);
            theaters.add(th.id);
            shows += bookable.length;
          }
        }
      }
    }
    if (!variants.size) continue;
    let info = {};
    try {
      info = movieInfo(await fandango.text(`/${slug}/movie-overview`));
    } catch {
      // The movie still shows, with its slug as a title.
    }
    const movie = {
      id,
      slug,
      title: info.title || slug.replace(/-\d+$/, '').replace(/-/g, ' '),
      poster: info.poster || '',
      rating: info.rating || '',
      runtime: info.runtime || 0,
      releaseDate: info.releaseDate || dates[0],
      genres: info.genres || [],
      theaters: theaters.size,
      showCount: shows,
      nearest: null,
      upcoming: true,
      firstDate: dates[0],
      daysOnSale: dates.length,
      variants: [...variants.values()]
        .map(v => ({ lang: v.lang, format: v.format, key: v.key, theaters: v.theaters.size, shows: v.shows }))
        .sort((a, b) => b.theaters - a.theaters || b.shows - a.shows),
    };
    out.push(movie);
    onProgress({ step: i + 1, total: slugs.length, found: out.length, movie });
  }
  onProgress({ step: slugs.length, total: slugs.length, found: out.length });
  return out.sort((a, b) => a.firstDate.localeCompare(b.firstDate) || b.theaters - a.theaters);
}

// One page (10 theaters, nearest first) of Fandango's full listing for a zip code
// and date, kept to the chosen version of one movie. This listing reaches about
// 50 miles; the per-movie list above stops near 15 miles in busy cities.
async function listingPage(fandango, zip, date, page, movieId, variantKey) {
  const url = `/napi/theaterswithshowtimes?zipCode=${encodeURIComponent(zip)}&city=&state=&date=${date}`
    + `&page=${page}&favTheaterOnly=false&limit=10&isdesktop=true&filter=open-theaters&filterEnabled=true`;
  const data = await fandango.json(url);
  const theaters = [];
  for (const th of data.theaters || []) {
    const m = (th.movies || []).find(x => String(x.id) === String(movieId));
    const timeZone = zoneForState(th.state);
    const shows = [];
    for (const v of (m && m.variants) || []) {
      for (const g of v.amenityGroups || []) {
        if (variantOf(v.filmFormatHeader, (g.amenities || []).map(a => a.name)).key !== variantKey) continue;
        for (const s of g.showtimes || []) {
          if (s.expired || !s.ticketingDate) continue;
          const local = s.ticketingDate.replace('+', 'T');
          shows.push({ utc: zonedToUtc(local, timeZone), local: `${local}:00`, jumpUrl: s.ticketingJumpPageURL, soldOut: !!s.isSoldOut });
        }
      }
    }
    theaters.push({
      fid: String(th.id).toLowerCase(),
      name: th.name,
      chain: th.chainCode || '',
      distance: th.distance,
      address: [th.address1, th.city, th.state, th.zip].filter(Boolean).join(', '),
      city: th.city,
      state: th.state,
      zip: th.zip,
      shows,
    });
  }
  return { theaters, totalPages: (data.pagination && data.pagination.totalPages) || 1 };
}

// Fallback for chains whose own site the app cannot read: the price on Fandango's
// seat page. Fandango's price already includes sales tax.
async function fandangoPrice(ticketsWorker, jumpUrl) {
  const html = await ticketsWorker.text(jumpUrl, { retries: 2 });
  const m = html.match(/"ticketTypes":(\[[^\]]*\])/);
  if (!m) return null;
  const types = JSON.parse(m[1]);
  const adult = types.find(t => !/child|senior|military|student/i.test(t.description) && !t.isExhibitorLoyaltyRequired)
    || types[0];
  if (!adult) return null;
  return {
    beforeTax: null,
    withTax: adult.price,
    fee: adult.serviceFee,
    label: adult.description,
    types: types.map(t => ({ name: t.description, price: t.price, membersOnly: !!t.isExhibitorLoyaltyRequired })),
  };
}

module.exports = { catalog, upcoming, theatersFor, listingPage, movieDates, fandangoPrice, variantOf };
