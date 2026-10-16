// Draws the app icon from SVG and saves build/icon.png and build/icon.ico.
// Run with: npx electron tools/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffc35a"/><stop offset=".55" stop-color="#ff7a59"/><stop offset="1" stop-color="#ff4f6a"/>
    </linearGradient>
    <linearGradient id="tk" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1b1e29"/><stop offset="1" stop-color="#0c0d13"/>
    </linearGradient>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="8" stdDeviation="9" flood-color="#5a1418" flood-opacity=".45"/>
    </filter>
  </defs>
  <rect x="8" y="8" width="240" height="240" rx="58" fill="url(#bg)"/>
  <rect x="8" y="8" width="240" height="120" rx="58" fill="#fff" opacity=".10"/>
  <g transform="rotate(-14 128 128)" filter="url(#sh)">
    <path fill="url(#tk)" d="M52 82a14 14 0 0 1 14-14h124a14 14 0 0 1 14 14v22a24 24 0 0 0 0 48v22a14 14 0 0 1-14 14H66a14 14 0 0 1-14-14v-22a24 24 0 0 0 0-48z"/>
    <path stroke="#ffffff" stroke-opacity=".22" stroke-width="4" stroke-dasharray="7 9" d="M164 78v100"/>
    <path fill="url(#bg)" d="M110 96l9.2 18.7 20.6 3-14.9 14.5 3.5 20.5-18.4-9.7-18.4 9.7 3.5-20.5-14.9-14.5 20.6-3z"/>
  </g>
</svg>`;

function ico(pngs, sizes) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach((png, i) => {
    const s = sizes[i];
    const o = i * 16;
    dir.writeUInt8(s >= 256 ? 0 : s, o);
    dir.writeUInt8(s >= 256 ? 0 : s, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(png.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, dir, ...pngs]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 256, height: 256, frame: false, transparent: true,
    webPreferences: { offscreen: true },
  });
  win.webContents.setFrameRate(1);
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden">${SVG}</body></html>`;
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise(r => setTimeout(r, 800));
  const shot = await win.webContents.capturePage();
  const out = path.join(__dirname, '..', 'build');
  fs.mkdirSync(out, { recursive: true });
  const big = shot.resize({ width: 256, height: 256, quality: 'best' });
  fs.writeFileSync(path.join(out, 'icon.png'), big.toPNG());
  fs.writeFileSync(path.join(out, 'icon.svg'), SVG.trim());
  const sizes = [256, 128, 64, 48, 32, 24, 16];
  const pngs = sizes.map(s => shot.resize({ width: s, height: s, quality: 'best' }).toPNG());
  fs.writeFileSync(path.join(out, 'icon.ico'), ico(pngs, sizes));
  console.log('icon written', shot.getSize());
  app.quit();
});
