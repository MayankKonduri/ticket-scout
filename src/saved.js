const cinemark = require('./chains/cinemark');
const amc = require('./chains/amc');
const regal = require('./chains/regal');
const fandango = require('./fandango');

// Fandango's seat page writes "There are 42 out of 45 seats available" once its
// own scripts have run.
const SEAT_PROBE = `(() => {
  const t = document.body ? document.body.innerText : '';
  const m = t.match(/There (?:are|is) (\\d+) out of (\\d+) seats? available/i);
  if (m) return { left: Number(m[1]), total: Number(m[2]) };
  if (/showtime (?:is )?sold out|this showtime is sold out/i.test(t)) return { left: 0, total: null };
  if (/showtime (?:is )?(?:no longer|not) available|showtime has (?:passed|expired)/i.test(t)) return { gone: true };
  return null;
})()`;

async function fandangoSeats(workers, url) {
  if (!url) return null;
  workers.tickets.startAt(url);
  return workers.tickets.render(url, SEAT_PROBE, { timeout: 15000 });
}

function statusOf(c) {
  if (c.status) return c.status;
  if (c.seatsLeft === 0) return 'soldout';
  if (c.seatsLeft != null) {
    const few = Math.max(5, Math.ceil((c.seatsTotal || 0) * 0.1));
    return c.seatsLeft <= few ? 'few' : 'available';
  }
  return c.beforeTax != null || c.withTax != null ? 'listed' : 'unknown';
}

// Checks one saved showtime again on the theater's own site: is it still on the
// schedule, how many seats are left, and what does an adult ticket cost now.
async function recheck(workers, item) {
  const ref = item.ref || { chain: 'fandango', local: item.local };
  const c = {
    checkedAt: Date.now(), status: null, seatsLeft: null, seatsTotal: null, seatsFrom: null,
    beforeTax: null, withTax: null, label: null, note: '',
  };
  const usePrice = p => {
    if (!p) return;
    c.beforeTax = p.beforeTax ?? null;
    c.withTax = p.withTax ?? null;
    c.label = p.label || null;
  };
  const useFandangoSeats = async () => {
    const s = await fandangoSeats(workers, item.fandangoUrl).catch(() => null);
    if (!s) return;
    if (s.gone) {
      c.status = 'gone';
      c.note = 'Fandango says this showtime is no longer available';
      return;
    }
    c.seatsLeft = s.left;
    c.seatsTotal = s.total ?? c.seatsTotal;
    c.seatsFrom = 'Fandango';
  };

  try {
    if (ref.chain === 'cinemark') {
      const w = workers.cinemark;
      const found = await cinemark.findShowtime(w, ref);
      if (!found) return { ...c, status: 'gone', note: 'No longer on Cinemark\'s schedule' };
      c.seatsLeft = found.seatsLeft ?? null;
      c.seatsTotal = found.seatsTotal ?? null;
      c.seatsFrom = 'Cinemark.com';
      const p = await cinemark.price(w, { id: ref.theaterId },
        { id: ref.showtimeId, movieId: ref.movieId, linkedId: ref.linkedId || 0, local: ref.local }).catch(() => null);
      if (p) {
        usePrice(p);
        if (p.seatsLeft != null) c.seatsLeft = p.seatsLeft;
      } else if (item.fandangoUrl) {
        // Cinemark's seat page is refusing for now; its schedule still gave the seat count.
        workers.tickets.startAt(item.fandangoUrl);
        usePrice(await fandango.fandangoPrice(workers.tickets, item.fandangoUrl).catch(() => null));
        c.note = 'Price from Fandango (includes tax) because Cinemark was busy';
      }
    } else if (ref.chain === 'amc') {
      const w = workers.amc;
      const found = await amc.findShowtime(w, ref);
      if (!found) return { ...c, status: 'gone', note: 'No longer on AMC\'s schedule' };
      usePrice(await amc.price(w, {}, { id: ref.showtimeId, siteTitle: ref.siteTitle }));
      if (found.soldOut) {
        c.seatsLeft = 0;
        c.seatsFrom = 'AMCTheatres.com';
      } else {
        await useFandangoSeats();
      }
    } else if (ref.chain === 'regal') {
      const w = workers.regal;
      const found = await regal.findShowtime(w, ref);
      if (!found) return { ...c, status: 'gone', note: 'No longer on Regal\'s schedule' };
      if (found.stopSales) return { ...c, status: 'closed', note: 'Regal has stopped selling tickets for this showtime' };
      usePrice(await regal.price(w, { code: ref.code },
        { id: ref.showtimeId, siteTitle: ref.siteTitle, hoCode: ref.hoCode, date: ref.date }));
      await useFandangoSeats();
    } else {
      await useFandangoSeats();
      if (c.status !== 'gone' && item.fandangoUrl) usePrice(await fandango.fandangoPrice(workers.tickets, item.fandangoUrl));
    }
  } catch (err) {
    c.note = `Could not check: ${err.message}`;
    c.status = c.seatsLeft != null ? null : 'unknown';
  }
  c.status = statusOf(c);
  return c;
}

module.exports = { recheck };
