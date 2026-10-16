// Loads a site in a hidden window and tries one same-origin fetch, with and
// without blocking other companies' scripts. Used to debug HTTP 403 answers.
// Run with: npx electron tools/probe.js --start=<url> --path=<path> [--block]
// (Electron stops when a bare web address is passed, so they go in options.)
const { app, BrowserWindow, session } = require('electron');

const opt = Object.fromEntries(process.argv.filter(a => a.startsWith('--')).map(a => {
  const [k, ...v] = a.slice(2).split('=');
  return [k, v.length ? v.join('=') : true];
}));
const startUrl = opt.start;
const fetchPath = opt.path;
const block = opt.block ? 'block' : '';

app.whenReady().then(async () => {
  // --app uses the app's own saved session instead of a clean one.
  const ses = session.fromPartition(opt.app ? 'persist:ticket-scout-sites' : `probe-${Date.now()}`);
  ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|ticket-scout|Ticket ?Scout)\/\S+/gi, ''));
  const seen = new Set();
  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (d, cb) => {
    const host = new URL(d.url).hostname;
    seen.add(host);
    const media = ['image', 'media', 'font'].includes(d.resourceType);
    cb({ cancel: (block === 'block' && !/amctheatres\.com|cloudflare\.com/.test(host)) || (opt.media && media) });
  });
  const win = new BrowserWindow({ show: false, webPreferences: { session: ses } });
  try { await win.loadURL(startUrl); } catch (e) { console.log('load error', e.message); }
  await new Promise(r => setTimeout(r, 6000));
  if (opt.nav) {
    try { await win.loadURL(new URL(fetchPath, startUrl).href); } catch (e) { console.log('nav error', e.message); }
    await new Promise(r => setTimeout(r, 4000));
    const info = await win.webContents.executeJavaScript(`location.href + ' | prices:' + document.documentElement.outerHTML.includes('prices') + ' | len ' + document.documentElement.outerHTML.length`);
    console.log('nav:', info);
  }
  const title = await win.webContents.executeJavaScript('document.title');
  const res = await win.webContents.executeJavaScript(`fetch(${JSON.stringify(fetchPath)}).then(async r => r.status + ' ' + (await r.text()).length).catch(e => 'ERR ' + e)`);
  console.log('UA:', ses.getUserAgent());
  console.log('title:', title, '| fetch:', res);
  console.log('hosts:', [...seen].join(', '));
  app.quit();
});
