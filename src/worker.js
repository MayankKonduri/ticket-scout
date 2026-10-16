const { BrowserWindow, session } = require('electron');
const { sleep } = require('./util');

const PARTITION = 'persist:ticket-scout-sites';
const CACHE_MS = 10 * 60 * 1000;
let sessionReady = false;

function workerSession() {
  const ses = session.fromPartition(PARTITION);
  if (!sessionReady) {
    // Electron adds "Electron/x" and the app name to the user agent. Without them
    // the string is the plain Chromium one, which is what this browser is.
    ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|ticket-scout|Ticket ?Scout)\/\S+/gi, ''));
    // Pages load only so that their own scripts and cookies are in place; pictures,
    // video and fonts would only slow the search down. Other companies' scripts
    // must still load: AMC refuses requests (HTTP 403) when they are blocked.
    ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, cb) => {
      cb({ cancel: ['image', 'media', 'font'].includes(details.resourceType) });
    });
    sessionReady = true;
  }
  return ses;
}

class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} for ${url}`);
    this.status = status;
  }
}

// One hidden browser tab per website. Requests run inside that tab with the site's
// own cookies, one after another, with a pause between them so the site is not
// flooded.
class SiteWorker {
  constructor({ name, startUrl, minInterval = 800, onLog = () => {}, onNeedsHuman = () => {} }) {
    this.name = name;
    this.startUrl = startUrl;
    this.origin = new URL(startUrl).origin;
    this.minInterval = minInterval;
    this.onLog = onLog;
    this.onNeedsHuman = onNeedsHuman;
    this.win = null;
    this.ready = null;
    this.chain = Promise.resolve();
    this.last = 0;
    this.cache = new Map();
    // Above zero while saved showtimes are being checked; the cache is skipped then.
    this.fresh = 0;
  }

  ensure() {
    if (!this.ready) this.ready = this._open().catch(err => { this.ready = null; throw err; });
    return this.ready;
  }

  // Sets the first page to load. Fandango's ticket pages need a real showtime link;
  // a bare address sends the tab to another Fandango site, where requests fail.
  startAt(url) {
    if (this.ready) return;
    this.startUrl = url;
    this.origin = new URL(url).origin;
  }

  async _open() {
    this.win = new BrowserWindow({
      show: false,
      width: 1200,
      height: 900,
      title: `Ticket Scout — ${this.name}`,
      autoHideMenuBar: true,
      webPreferences: {
        session: workerSession(),
        backgroundThrottling: false,
        contextIsolation: true,
        sandbox: true,
        images: false,
      },
    });
    this.win.webContents.setAudioMuted(true);
    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.win.on('closed', () => { this.win = null; this.ready = null; });
    await this._load(this.startUrl);
    await this._passChallenge();
  }

  async _load(url) {
    const wc = this.win.webContents;
    await Promise.race([
      wc.loadURL(url).catch(() => {}),
      sleep(30000),
    ]);
  }

  async _title() {
    try {
      return await this.win.webContents.executeJavaScript(
        `document.title + ' ' + (document.body ? document.body.innerText.slice(0, 400) : '')`, true);
    } catch {
      return '';
    }
  }

  // Cloudflare sometimes shows "Just a moment..." while it checks the browser. That
  // check usually clears by itself. If it asks for a click, the window is shown so
  // the person can do it; the app never clicks it.
  async _passChallenge() {
    const isChallenge = t => /just a moment|verify you are human|performing security verification|one more step/i.test(t);
    let t = await this._title();
    if (!isChallenge(t)) return;
    this.onLog(`${this.name}: waiting for the site's security check…`);
    for (let i = 0; i < 15; i++) {
      await sleep(1000);
      t = await this._title();
      if (!isChallenge(t)) return;
    }
    this.onNeedsHuman(this.name);
    this.win.show();
    this.win.focus();
    for (let i = 0; i < 120; i++) {
      await sleep(1000);
      if (!this.win) throw new Error(`${this.name} window was closed`);
      t = await this._title();
      if (!isChallenge(t)) {
        this.win.hide();
        return;
      }
    }
    this.win.hide();
    throw new Error(`${this.name} kept asking for a security check`);
  }

  _schedule(task) {
    const run = this.chain.then(async () => {
      // A little variation in the pause, as a person browsing would have.
      const wait = this.last + this.minInterval * (0.9 + Math.random() * 0.4) - Date.now();
      if (wait > 0) await sleep(wait);
      try {
        return await task();
      } finally {
        this.last = Date.now();
      }
    });
    this.chain = run.catch(() => {});
    return run;
  }

  async _fetchOnce(url) {
    await this.ensure();
    const abs = new URL(url, this.origin).href;
    const code = `(async (u) => {
      try {
        const r = await fetch(u, { credentials: 'include' });
        return { status: r.status, url: r.url, text: await r.text() };
      } catch (e) {
        return { status: 0, url: u, text: '', error: String(e) };
      }
    })(${JSON.stringify(abs)})`;
    return this.win.webContents.executeJavaScript(code, true);
  }

  // Retries rate limits (429), server errors and network failures with growing
  // pauses. Cinemark sometimes answers a rate limit with 404, so retry404 is on
  // for those pages.
  // Clears this site's cookies and opens it again. Cinemark can keep refusing a
  // session it has marked as too busy (HTTP 404 or 429) long after the pace drops,
  // while a clean session works at once.
  async resetSite() {
    const ses = workerSession();
    const base = new URL(this.origin).hostname.split('.').slice(-2).join('.');
    const cookies = await ses.cookies.get({ domain: base });
    await Promise.all(cookies.map(c => ses.cookies.remove(`https://${c.domain.replace(/^\./, '')}${c.path || '/'}`, c.name).catch(() => {})));
    await ses.clearStorageData({ origin: this.origin, storages: ['localstorage', 'cachestorage', 'serviceworkers'] }).catch(() => {});
    if (this.win) {
      await this._load(this.startUrl);
      await this._passChallenge();
    }
  }

  // Answers are kept for 10 minutes, so searching again or checking again soon
  // after does not ask the site a second time.
  async text(url, opts = {}) {
    const key = new URL(url, this.origin).href;
    const hit = this.cache.get(key);
    if (!this.fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.text;
    const text = await this._text(url, opts);
    this.cache.set(key, { at: Date.now(), text });
    if (this.cache.size > 400) this.cache.delete(this.cache.keys().next().value);
    return text;
  }

  async _text(url, { retries = 3, retry404 = false } = {}) {
    // After a site has refused pages of this kind several times in a row, ask it
    // again only after a pause, so the search moves on instead of waiting minutes.
    if (retry404 && Date.now() < (this.cooldownUntil || 0)) throw new HttpError(429, url);
    let lastStatus = 0;
    let reset = false;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const res = await this._schedule(() => this._fetchOnce(url));
      lastStatus = res.status;
      if (res.status >= 200 && res.status < 300 && !/<title>\s*Just a moment/i.test(res.text.slice(0, 2000))) {
        return res.text;
      }
      if (/<title>\s*Just a moment/i.test(res.text.slice(0, 2000)) || res.status === 403) {
        await this._load(this.startUrl);
        await this._passChallenge();
      }
      const retryable = res.status === 0 || res.status === 429 || res.status >= 500 || res.status === 403
        || (retry404 && res.status === 404);
      if (!retryable || attempt === retries) break;
      if (!reset && attempt >= 1 && [403, 404, 429].includes(res.status)) {
        reset = true;
        this.onLog(`${this.name}: still refused, starting a fresh session`);
        await sleep(3000);
        await this.resetSite();
        continue;
      }
      const pause = res.status === 429 || res.status === 404 ? 10000 : 3000 * (attempt + 1);
      this.onLog(`${this.name}: busy (HTTP ${res.status}), waiting ${Math.round(pause / 1000)}s`);
      await sleep(pause);
    }
    if (retry404 && [404, 429].includes(lastStatus)) {
      this.cooldownUntil = Date.now() + 5 * 60 * 1000;
      this.onLog(`${this.name}: keeps refusing; pausing these pages for 5 minutes`);
    }
    throw new HttpError(lastStatus, url);
  }

  async json(url, opts) {
    return JSON.parse(await this.text(url, opts));
  }

  // Opens a page in the hidden tab, as a browser would, and waits until `probe`
  // (a page expression) gives a value. For numbers a page shows only after its
  // own scripts run, such as Fandango's "42 out of 45 seats available".
  async render(url, probe, { timeout = 15000 } = {}) {
    return this._schedule(async () => {
      const abs = new URL(url, this.origin).href;
      const fresh = !this.ready && this.startUrl === abs;
      await this.ensure();
      if (!fresh) await this._load(abs);
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        try {
          const v = await this.win.webContents.executeJavaScript(`(() => { try { return ${probe}; } catch (e) { return null; } })()`, true);
          if (v != null) return v;
        } catch {
          // The page is still loading; try again.
        }
        await sleep(500);
      }
      return null;
    });
  }

  close() {
    if (this.win) this.win.destroy();
    this.win = null;
    this.ready = null;
  }
}

module.exports = { SiteWorker, HttpError };
