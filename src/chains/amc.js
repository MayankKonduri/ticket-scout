const { titlesMatch, languageOf, formatFamily, nameScore, wallClock, zoneForState, slugify } = require('../util');

let theatreList = null;

async function allTheatres(w) {
  if (theatreList) return theatreList;
  const xml = await w.text('/sitemaps/sitemap-theatres.xml');
  theatreList = [...xml.matchAll(/<loc>https:\/\/www\.amctheatres\.com\/movie-theatres\/([^/<]+)\/([^/<]+)<\/loc>/g)]
    .map(m => ({ market: m[1], slug: m[2] }));
  return theatreList;
}

async function resolve(w, fTheater) {
  const list = await allTheatres(w);
  let best = null;
  let bestScore = 0;
  for (const t of list) {
    const s = nameScore(fTheater.name, t.slug.replace(/-/g, ' '));
    if (s > bestScore) { best = t; bestScore = s; }
  }
  if (!best || bestScore < 0.6) return null;
  return { ...best, name: fTheater.name, timeZone: zoneForState(fTheater.state) };
}

// AMC pages are built by Next.js, which sends the page data as a stream of
// "flight" chunks inside <script> tags. Joining them gives one searchable string.
function flight(html) {
  let out = '';
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try {
      out += JSON.parse(`"${m[1]}"`);
    } catch {
      // A chunk that does not parse holds nothing the app needs.
    }
  }
  return out;
}

// Showtimes on one theater page: each one has an ID, a start time in UTC, and the
// movie slug as the first word of its aria-describedby attribute.
function parseTheatrePage(html) {
  const f = flight(html);
  const titles = new Map();
  for (const m of f.matchAll(/"name":"([^"]+)","slug":"([a-z0-9-]+-\d+)"/g)) titles.set(m[2], m[1]);
  const shows = [];
  const re = /"showtimeId":(\d+)[\s\S]{0,300}?"status":"([^"]*)"[\s\S]{0,120}?"showDateTimeUtc":"([^"]+)"[\s\S]{0,700}?"aria-describedby":"([a-z0-9-]+)([^"]*)"/g;
  for (const m of f.matchAll(re)) {
    shows.push({ id: m[1], status: m[2], utc: m[3], movieSlug: m[4], groups: m[5], movieTitle: titles.get(m[4]) || m[4] });
  }
  return shows;
}

const LANG_WORDS = ['telugu', 'tamil', 'hindi', 'malayalam', 'kannada', 'punjabi', 'marathi', 'bengali',
  'gujarati', 'urdu', 'spanish', 'french', 'korean', 'japanese', 'mandarin', 'cantonese', 'tagalog', 'vietnamese'];

// The group names after the movie slug carry attribute codes such as
// "tamilenglishsubtitle". A code with another language rules the showtime out
// before its page is fetched.
function languageHint(groups) {
  const g = groups.toLowerCase();
  return LANG_WORDS.find(l => g.includes(l)) || null;
}

async function showtimes(w, theatre, title, dates) {
  const out = [];
  const seen = new Set();
  const want = slugify(title);
  for (const date of dates) {
    const html = await w.text(`/movie-theatres/${theatre.market}/${theatre.slug}/showtimes?date=${date}`);
    for (const s of parseTheatrePage(html)) {
      if (seen.has(s.id)) continue;
      const slugTitle = s.movieSlug.replace(/-\d+$/, '').replace(/-/g, ' ');
      if (!titlesMatch(s.movieTitle, title) && !titlesMatch(slugTitle, title) && !s.movieSlug.startsWith(want + '-')) continue;
      seen.add(s.id);
      out.push({
        site: 'amc',
        id: s.id,
        siteTitle: s.movieTitle,
        utc: s.utc,
        local: wallClock(s.utc, theatre.timeZone),
        soldOut: /sold/i.test(s.status),
        langHint: languageHint(s.groups),
        lang: null,
        format: null,
      });
    }
  }
  return out;
}

// The showtime page lists every ticket type with its price before tax, AMC's
// online fee, and the tax. It also names the spoken language and the format.
async function price(w, theatre, st) {
  const html = await w.text(`/showtimes/${st.id}`, { retries: 3 });
  const f = flight(html);
  // The showtime's own record: {"showtimeId":…,"format":…,"attributes":…,"when":…,"prices":[…]}.
  // Reading only this record keeps menu links such as "IMAX at AMC" out of the result.
  const start = f.indexOf(`{"showtimeId":${st.id},`);
  const rec = start >= 0 ? f.slice(start, start + 8000) : f;
  const pm = rec.match(/"prices":(\[[^\]]*\])/);
  if (!pm) return null;
  const prices = JSON.parse(pm[1]);
  const adult = prices.find(p => /^adult$/i.test(p.type)) || prices.find(p => !/child|senior|military|student/i.test(p.type));
  if (!adult) return null;
  const head = rec.slice(0, rec.indexOf('"prices":'));
  const attrNames = [...new Set([...head.matchAll(/"name":"([^"]{2,60})"/g)].map(m => m[1]))];
  const fmtPart = head.slice(0, Math.max(0, head.indexOf('"attributes"')));
  const fmtNames = [...fmtPart.matchAll(/"name":"([^"]{2,60})"/g)].map(m => m[1]).filter(n => !/spoken|subtitle|dubbed/i.test(n));
  return {
    beforeTax: adult.price,
    withTax: adult.tax != null ? Math.round((adult.price + adult.tax) * 100) / 100 : null,
    fee: adult.convenienceFee,
    label: adult.type,
    lang: languageOf(st.siteTitle, attrNames.filter(n => /spoken|subtitle|dubbed/i.test(n))),
    format: formatFamily(attrNames.filter(n => !/laser/i.test(n))),
    formatLabel: fmtNames.join(' / ') || 'Standard',
    types: prices.map(p => ({ name: p.type, price: p.price })),
    buyUrl: `https://www.amctheatres.com/showtimes/${st.id}`,
  };
}

// Looks one showtime up again on the theater page, for a saved showtime. AMC
// marks each showtime "Sellable" or sold out but gives no seat count here.
async function findShowtime(w, ref) {
  const day = ref.local.slice(0, 10);
  const prev = new Date(`${day}T12:00:00Z`);
  prev.setUTCDate(prev.getUTCDate() - 1);
  for (const date of [day, prev.toISOString().slice(0, 10)]) {
    const html = await w.text(`/movie-theatres/${ref.market}/${ref.slug}/showtimes?date=${date}`);
    const s = parseTheatrePage(html).find(x => String(x.id) === String(ref.showtimeId));
    if (s) return { status: s.status, soldOut: /sold/i.test(s.status) };
  }
  return null;
}

function buyUrl(_theatre, st) {
  return `https://www.amctheatres.com/showtimes/${st.id}`;
}

module.exports = { resolve, showtimes, price, findShowtime, buyUrl, startUrl: 'https://www.amctheatres.com/' };
