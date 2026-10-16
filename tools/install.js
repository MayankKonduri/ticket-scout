// Copies the built app to %LOCALAPPDATA%\Programs\Ticket Scout and points the
// Desktop and Start menu shortcuts at it, with the app icon and the app's Windows
// ID, so the taskbar, Start search and notifications show "Ticket Scout".
// Run with: npm run install-app   (Ticket Scout must be closed)
const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const APP_ID = 'com.ticketscout.app';

app.whenReady().then(() => {
  try {
    const src = path.join(__dirname, '..', 'dist', 'Ticket Scout-win32-x64');
    const dest = path.join(process.env.LOCALAPPDATA, 'Programs', 'Ticket Scout');
    if (!fs.existsSync(path.join(src, 'Ticket Scout.exe'))) throw new Error('Build the app first: npm run pack');
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    fs.cpSync(src, dest, { recursive: true });
    const exe = path.join(dest, 'Ticket Scout.exe');
    const icon = path.join(dest, 'Ticket Scout.ico');
    fs.copyFileSync(path.join(__dirname, '..', 'build', 'icon.ico'), icon);

    const link = {
      target: exe,
      cwd: dest,
      description: 'Find the cheapest movie tickets near you',
      icon,
      iconIndex: 0,
      appUserModelId: APP_ID,
    };
    const places = [
      path.join(app.getPath('desktop'), 'Ticket Scout.lnk'),
      path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Ticket Scout.lnk'),
    ];
    for (const p of places) {
      const ok = shell.writeShortcutLink(p, 'create', link);
      console.log(`${ok ? 'wrote' : 'FAILED'} ${p}`);
    }
    console.log(`installed ${exe}`);
    // Ask Windows to redraw its cached icons so the new icon shows everywhere.
    execFile('ie4uinit.exe', ['-show'], () => app.quit());
  } catch (err) {
    console.error(`install failed: ${err.message}`);
    app.exit(1);
  }
});
