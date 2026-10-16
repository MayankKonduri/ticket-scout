const { titlesMatch, languageOf, formatFamily, nameScore, wallClock, zoneForState, mdy, slugify } = require('../util');

let theatreList = null;

// Every Regal page embeds the full list of Regal theaters (name, code, address).
async function allTheatres(w) {
  if (theatreList) return theatreList;
  const html = await w.text('/theatres/regal-gateway-0949');
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  const props = m ? JSON.parse(m[1]).props.pageProps : {};
  theatreList = (props.fullTheatreData || []).map(t => ({
    code: t.theatre_code,
    path: t.path_name,
    name: t.name,
    zip: t.postal_code,
    state: t.state,
    timeZone: t.iana_timezone ? t.iana_timezone.replace('US/Eastern', 'America/New_York')
      .replace('US/Central', 'America/Chicago').replace('US/Mountain', 'America/Denver')
      .replace('US/Pacific', 'America/Los_Angeles').replace('US/Arizona', 'America/Phoenix') : null,
  }));
  return theatreList;
}

async function resolve(w, fTheater) {
  const list = await allTheatres(w);
  let best = null;
  let bestScore = 0;
  for (const t of list) {
    let s = nameScore(fTheater.name, t.name);
    if (fTheater.zip && String(t.zip).slice(0, 5) === String(fTheater.zip).slice(0, 5)) s += 0.6;
    if (s > bestScore) { best = t; bestScore = s; }
  }
  if (!best || bestScore < 0.6) return null;
  return { ...best, timeZone: best.timeZone || zoneForState(best.state || fTheater.state) };
}

async function showtimes(w, theatre, title, dates) {
  const out = [];
  for (const date of dates) {
    const data = await w.json(`/api/getShowtimes?theatres=${theatre.code}&date=${mdy(date)}&hoCode=&ignoreCache=false&moviesOnly=false`);
    const days = data.shows || [];
    for (const day of days) {
      for (const film of day.Film || []) {
        if (!titlesMatch(film.Title, title)) continue;
        for (const p of film.Performances || []) {
          if (p.StopSales) continue;
          const attrs = p.PerformanceAttributes || [];
          out.push({
            site: 'regal',
            id: p.PerformanceId,
            hoCode: film.MasterMovieCode,
            siteTitle: film.Title,
            lang: languageOf(film.Title, attrs),
            format: formatFamily(attrs.filter(a => !/laser/i.test(a)), p.PerformanceGroup),
            formatLabel: p.PerformanceGroup || (attrs.find(a => /imax|4dx|rpx|screenx|3d/i.test(a))) || 'Standard',
            utc: p.UtcShowTime,
            local: wallClock(p.UtcShowTime, theatre.timeZone),
            date,
          });
        }
      }
    }
  }
  return out;
}

// Regal's ticket list gives each price with tax included, plus the tax amount.
// Tickets marked members-only (Regal Rewards Value Day) are skipped.
async function price(w, theatre, st) {
  const data = await w.json(`/api/getTicketsForSession?theatreCode=${theatre.code}&vistaSession=${st.id}&cartId=&sessionToken=false`);
  const tickets = (data.Tickets || []).filter(t => !t.IsAvailableForLoyaltyMembersOnly && !t.IsPackageTicket && !t.IsComplimentaryTicket);
  const adult = tickets.find(t => /^adult$/i.test(t.Description))
    || tickets.find(t => !/child|senior|military|student/i.test(t.Description));
  if (!adult) return null;
  const withTax = adult.PriceInCents / 100;
  const tax = (adult.TaxInCents || 0) / 100;
  return {
    beforeTax: Math.round((withTax - tax) * 100) / 100,
    withTax,
    label: adult.Description,
    types: tickets.map(t => ({ name: t.Description, price: Math.round(t.PriceInCents - (t.TaxInCents || 0)) / 100 })),
    buyUrl: buyUrl(theatre, st),
  };
}

function buyUrl(theatre, st) {
  const slug = `${slugify(st.siteTitle)}-${String(st.hoCode).toLowerCase()}`;
  return `https://www.regmovies.com/movies/${slug}?site=${theatre.code}&id=${st.id}&date=${mdy(st.date)}`;
}

// Looks one performance up again in Regal's schedule, for a saved showtime.
// Regal gives no seat count here; "StopSales" means it is no longer on sale.
async function findShowtime(w, ref) {
  // ignoreCache=true makes Regal ignore the date and answer for today, so it stays false.
  const data = await w.json(`/api/getShowtimes?theatres=${ref.code}&date=${mdy(ref.date)}&hoCode=&ignoreCache=false&moviesOnly=false`);
  for (const day of data.shows || []) {
    for (const film of day.Film || []) {
      const p = (film.Performances || []).find(x => String(x.PerformanceId) === String(ref.showtimeId));
      if (p) return { stopSales: !!p.StopSales };
    }
  }
  return null;
}

module.exports = { resolve, showtimes, price, findShowtime, buyUrl, startUrl: 'https://www.regmovies.com/theatres/regal-gateway-0949' };
