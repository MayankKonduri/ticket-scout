const { titlesMatch, languageOf, formatFamily, nameScore, wallClock, round2 } = require('../util');

const theaterCache = new Map();

async function nearbyTheaters(w, zip) {
  if (theaterCache.has(zip)) return theaterCache.get(zip);
  const data = await w.json(`/papi/theaters?pageSize=60&radius=60&zipcode=${encodeURIComponent(zip)}`);
  const list = Array.isArray(data) ? data : (data.data || data.theaters || Object.values(data).find(Array.isArray) || []);
  const out = list.map(t => ({
    id: t.theaterId,
    name: t.theaterName || t.title,
    zip: t.zipcode,
    timeZone: t.timeZone || 'America/Chicago',
    closed: /now closed/i.test(t.theaterName || t.title || ''),
  })).filter(t => t.id && !t.closed);
  theaterCache.set(zip, out);
  return out;
}

async function resolve(w, fTheater, zip) {
  const list = await nearbyTheaters(w, zip);
  let best = null;
  let bestScore = 0;
  for (const t of list) {
    let s = nameScore(fTheater.name, t.name);
    if (t.zip && fTheater.zip && String(t.zip).slice(0, 5) === String(fTheater.zip).slice(0, 5)) s += 0.5;
    if (s > bestScore) { best = t; bestScore = s; }
  }
  return bestScore >= 0.6 ? best : null;
}

// All showtimes of the movie at one Cinemark theater on the given dates, read
// from Cinemark's own schedule. Cinemark lists each language as its own movie,
// for example "Jailer 2 (Telugu with English Subtitles)".
async function showtimes(w, theater, title, dates) {
  const tz = encodeURIComponent(theater.timeZone);
  let movieIds = null;
  const out = [];
  for (const date of dates) {
    let movies;
    if (!movieIds) {
      movies = await w.json(`/papi/theaters/${theater.id}/showtimes?date=${date}&timeZone=${tz}`);
      const hits = movies.filter(m => titlesMatch(m.movieTitle, title));
      if (!hits.length) continue;
      movieIds = hits.map(m => m.cinemarkMovieId);
      movies = hits;
    } else {
      movies = await w.json(`/papi/theaters/${theater.id}/showtimes?date=${date}&timeZone=${tz}&movieIds=${movieIds.join(',')}`);
    }
    for (const m of movies) {
      if (!titlesMatch(m.movieTitle, title)) continue;
      const lang = languageOf(m.movieTitle, m.movieLanguage);
      for (const pt of m.showtimesByPrintType || []) {
        const print = (pt.auditoriumAttributes || []).filter(a => a.attributeRelationship === 'Print').map(a => a.displayName);
        for (const s of pt.showtimes || []) {
          out.push({
            site: 'cinemark',
            id: s.id,
            movieId: m.cinemarkMovieId,
            linkedId: s.linkedShowtimeId || 0,
            siteTitle: m.movieTitle,
            lang,
            format: formatFamily(print),
            formatLabel: print.join(' / ') || 'Standard',
            utc: s.startTime,
            local: wallClock(s.startTime, theater.timeZone),
            seatsLeft: s.seatsAvailable,
            seatsTotal: s.totalSeats,
          });
        }
      }
    }
  }
  return out;
}

function seatMapUrl(theater, st) {
  return `/TicketSeatMap/?cinemarkMovieId=${st.movieId}&linkedShowtimeId=${st.linkedId}`
    + `&showtime=${encodeURIComponent(st.local)}&showtimeId=${st.id}&theaterId=${theater.id}`;
}

// The seat-map page carries the ticket list that the page shows after a seat is
// picked: names like "Adult: Special Event", "Matinee" or "Discount Day", the
// price before tax, and the tax rate.
async function price(w, theater, st) {
  const path = seatMapUrl(theater, st);
  const html = await w.text(path, { retries: 3, retry404: true });
  let products = [];
  const raw = html.match(/rawExpressCheckoutBoxProducts\s*=\s*'([^']*)'/);
  if (raw) {
    try {
      products = JSON.parse(Buffer.from(raw[1], 'base64').toString('utf8'));
    } catch {
      products = [];
    }
  }
  const types = products.map(p => ({
    name: p.ticketTypeName || p.variantName || p.name,
    price: Number(p.listPrice ?? p.basePrice),
    taxRate: Number(p.taxRate || 0),
  })).filter(t => Number.isFinite(t.price));
  // A D-BOX or XD show "linked" to a plain one sells both kinds of seat in the
  // same room, so the cheapest adult ticket is the regular seat.
  let adult = types
    .filter(t => !/child|senior|military|student|member|rewards|club|loyalty/i.test(t.name))
    .sort((a, b) => a.price - b.price)[0];
  if (!adult) {
    const header = html.match(/Tickets \$([\d.]+)<\/h3>/);
    if (!header) return null;
    adult = { name: 'Adult', price: Number(header[1]), taxRate: 0 };
  }
  const seats = html.match(/var seatsAvailable\s*=\s*(\d+)/);
  return {
    beforeTax: adult.price,
    withTax: adult.taxRate ? round2(adult.price * (1 + adult.taxRate / 100)) : null,
    taxRate: adult.taxRate || null,
    label: adult.name.replace(/^Adult:\s*/i, ''),
    types,
    seatsLeft: seats ? Number(seats[1]) : null,
    buyUrl: `https://www.cinemark.com${path}`,
  };
}

// Looks one showtime up again in Cinemark's schedule, for a saved showtime.
// Shows after midnight can sit under the previous day, so both days are read.
async function findShowtime(w, ref) {
  const tz = encodeURIComponent(ref.timeZone);
  const day = ref.local.slice(0, 10);
  const prev = new Date(`${day}T12:00:00Z`);
  prev.setUTCDate(prev.getUTCDate() - 1);
  for (const date of [day, prev.toISOString().slice(0, 10)]) {
    const movies = await w.json(`/papi/theaters/${ref.theaterId}/showtimes?date=${date}&timeZone=${tz}&movieIds=${ref.movieId}`);
    for (const m of movies) {
      for (const pt of m.showtimesByPrintType || []) {
        const s = (pt.showtimes || []).find(x => String(x.id) === String(ref.showtimeId));
        if (s) return { seatsLeft: s.seatsAvailable, seatsTotal: s.totalSeats, status: s.status };
      }
    }
  }
  return null;
}

function buyUrl(theater, st) {
  return `https://www.cinemark.com${seatMapUrl(theater, st)}`;
}

module.exports = { resolve, showtimes, price, findShowtime, buyUrl, startUrl: 'https://www.cinemark.com/' };
