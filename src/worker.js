const { BrowserWindow, session } = require('electron');
const { sleep } = require('./util');

const PARTITION = 'persist:ticket-scout-sites';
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
      const wait = this.last + this.minInterval - Date.now();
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
  async text(url, { retries = 3, retry404 = false } = {}) {
    let lastStatus = 0;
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
      const pause = res.status === 429 || res.status === 404 ? 12000 * (attempt + 1) : 3000 * (attempt + 1);
      this.onLog(`${this.name}: busy (HTTP ${res.status}), waiting ${Math.round(pause / 1000)}s`);
      await sleep(pause);
    }
    throw new HttpError(lastStatus, url);
  }

  async json(url, opts) {
    return JSON.parse(await this.text(url, opts));
  }

  close() {
    if (this.win) this.win.destroy();
    this.win = null;
    this.ready = null;
  }
}

module.exports = { SiteWorker, HttpError };
