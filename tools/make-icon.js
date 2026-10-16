// Draws the app icon from SVG and saves build/icon.png and build/icon.ico.
// Run with: npx electron tools/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

// Flat and geometric: a red square, a white ticket with square notches, and a
// red stub line. No gradients or shadows.
const SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <rect x="8" y="8" width="240" height="240" fill="#e21836"/>
  <path fill="#ffffff" d="M44 76h168v36h-14v32h14v36H44v-36h14v-32H44z"/>
  <rect x="156" y="88" width="10" height="16" fill="#e21836"/>
  <rect x="156" y="120" width="10" height="16" fill="#e21836"/>
  <rect x="156" y="152" width="10" height="16" fill="#e21836"/>
  <rect x="80" y="108" width="52" height="40" fill="#111111"/>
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
