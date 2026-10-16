const LANGUAGES = [
  'Telugu', 'Tamil', 'Hindi', 'Malayalam', 'Kannada', 'Punjabi', 'Marathi', 'Bengali',
  'Gujarati', 'Urdu', 'Nepali', 'Sinhala', 'Odia', 'Spanish', 'French', 'German', 'Italian',
  'Portuguese', 'Japanese', 'Korean', 'Mandarin', 'Cantonese', 'Chinese', 'Tagalog', 'Filipino',
  'Vietnamese', 'Thai', 'Arabic', 'Persian', 'Farsi', 'Russian', 'Turkish', 'Polish',
  'Ukrainian', 'Hebrew', 'Indonesian', 'Armenian', 'Greek',
];
const LANG_RE = new RegExp(`\\b(${LANGUAGES.join('|')})\\b`, 'i');

// Fandango, Cinemark, AMC and Regal all name the spoken language somewhere in a
// title or attribute ("Telugu Language", "(Telugu)", "Telugu Spoken with English
// Subtitles"). No language word means the film plays in English.
function languageOf(...texts) {
  for (const t of texts.flat()) {
    if (!t) continue;
    // "Tamil Spoken with English Subtitles" names the subtitle language too, and
    // "Spanish Subtitles" on an English film names only that one. Drop it.
    const spoken = String(t).replace(/\b(?:with\s+)?[A-Za-z]+\s+sub-?titles?\b/gi, ' ');
    const m = spoken.match(LANG_RE);
    if (m) return m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  }
  return 'English';
}

const FORMAT_FAMILIES = [
  ['IMAX', /\bimax\b/i],
  ['Dolby Cinema', /dolby\s*cinema/i],
  ['4DX', /\b4dx\b/i],
  ['ScreenX', /screen\s*x/i],
  ['RPX', /\brpx\b/i],
  ['XD', /(\bxd\b|cinemark xd)/i],
  ['3D', /\b3d\b|reald|real d 3d/i],
];

// Each chain names formats its own way. A family name lets a Fandango "IMAX"
// option match AMC's "IMAX at AMC" and Regal's "IMAX" attribute. Seat types such
// as D-BOX or recliners do not make a separate version of the film, so they count
// as Standard.
function formatFamily(...texts) {
  const joined = texts.flat().filter(Boolean).join(' ');
  for (const [name, re] of FORMAT_FAMILIES) if (re.test(joined)) return name;
  return 'Standard';
}

function baseTitle(title) {
  return String(title || '')
    .replace(/\((?:19|20)\d\d\)/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(telugu|tamil|hindi|malayalam|kannada)\b.*$/i, ' ')
    .replace(/&/g, ' and ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function titlesMatch(a, b) {
  const x = baseTitle(a);
  const y = baseTitle(b);
  if (!x || !y) return false;
  return x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ');
}

function slugify(s) {
  return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function nameTokens(s) {
  const stop = new Set(['amc', 'cinemark', 'regal', 'and', 'the', 'theatre', 'theater', 'theatres',
    'cinema', 'cinemas', 'dine', 'in', 'loews', 'imax', 'xd', 'rpx', 'screenx', '4dx', 'edwards',
    'stadium', 'luxury', 'with', 'at']);
  return slugify(s).split('-').filter(t => t && !stop.has(t));
}

// Share of tokens in common. Numbers in theater names ("20", "24") carry extra weight
// because they tell apart theaters in the same mall.
function nameScore(a, b) {
  const ta = nameTokens(a);
  const tb = new Set(nameTokens(b));
  if (!ta.length || !tb.size) return 0;
  let hit = 0;
  let total = 0;
  for (const t of ta) {
    const w = /^\d+$/.test(t) ? 2 : 1;
    total += w;
    if (tb.has(t)) hit += w;
  }
  return hit / total;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function localDate(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function nextDates(days, from = new Date()) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    out.push(localDate(d));
  }
  return out;
}

// "2026-10-17" -> "10-17-2026", the date form Regal uses.
function mdy(iso) {
  const [y, m, d] = iso.split('-');
  return `${m}-${d}-${y}`;
}

// Wall-clock time in an IANA zone, as "YYYY-MM-DDTHH:MM:SS".
function wallClock(utc, timeZone) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(new Date(utc)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

// "YYYY-MM-DDTHH:MM" wall-clock time in an IANA zone -> ISO time in UTC.
function zonedToUtc(local, timeZone) {
  const [d, t] = local.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [hh, mm] = t.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, da, hh, mm);
  const offsetAt = ms => {
    const w = wallClock(new Date(ms).toISOString(), timeZone);
    const [wd, wt] = w.split('T');
    const [wy, wmo, wda] = wd.split('-').map(Number);
    const [wh, wm] = wt.split(':').map(Number);
    return Date.UTC(wy, wmo - 1, wda, wh, wm) - ms;
  };
  let utc = guess - offsetAt(guess);
  utc = guess - offsetAt(utc);
  return new Date(utc).toISOString();
}

const STATE_ZONES = {
  AZ: 'America/Phoenix', HI: 'Pacific/Honolulu', AK: 'America/Anchorage',
  CA: 'America/Los_Angeles', WA: 'America/Los_Angeles', OR: 'America/Los_Angeles', NV: 'America/Los_Angeles',
  CO: 'America/Denver', UT: 'America/Denver', NM: 'America/Denver', MT: 'America/Denver',
  WY: 'America/Denver', ID: 'America/Boise',
  TX: 'America/Chicago', OK: 'America/Chicago', KS: 'America/Chicago', NE: 'America/Chicago',
  SD: 'America/Chicago', ND: 'America/Chicago', MN: 'America/Chicago', IA: 'America/Chicago',
  MO: 'America/Chicago', AR: 'America/Chicago', LA: 'America/Chicago', MS: 'America/Chicago',
  AL: 'America/Chicago', TN: 'America/Chicago', WI: 'America/Chicago', IL: 'America/Chicago',
};

function zoneForState(state) {
  return STATE_ZONES[String(state || '').toUpperCase()] || 'America/New_York';
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

module.exports = {
  languageOf, formatFamily, baseTitle, titlesMatch, slugify, nameScore, sleep,
  localDate, nextDates, mdy, wallClock, zonedToUtc, zoneForState, round2,
};
