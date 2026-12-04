// Windows, in Electron (Release's Windows build runs it: npx electron scripts/windows-shortcuts-check.cjs):
// electron/shortcutRepair.cjs with Electron's own shortcut calls. A pin made for Tracker Editor.exe,
// a file that is gone, is pointed at Tinta.exe in place, keeping its words and our id; a working
// shortcut and another program's are left alone. Exits 1 when something is not as it should be.
const { app, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repairShortcuts } = require('../electron/shortcutRepair.cjs');
const { FORMER_EXES } = require('../electron/shellIntegration.cjs');

const APP_ID = 'com.divaor.tracker-editor';

function check() {
  if (process.platform !== 'win32') throw new Error('Windows only');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tinta-shortcuts-'));
  const oldDir = path.join(root, 'Programs', 'Tracker Editor');
  const newDir = path.join(root, 'Programs', 'Tinta');
  const pins = path.join(root, 'User Pinned', 'TaskBar');
  for (const d of [oldDir, newDir, pins]) fs.mkdirSync(d, { recursive: true });
  // The program now: a copy of Electron's own (it has an icon).
  const exe = path.join(newDir, 'Tinta.exe');
  fs.copyFileSync(process.execPath, exe);
  const oldExe = path.join(oldDir, 'Tracker Editor.exe');
  fs.copyFileSync(process.execPath, oldExe);
  const write = (name, options) => {
    const file = path.join(pins, name);
    if (!shell.writeShortcutLink(file, 'create', options)) throw new Error(`could not make ${name}`);
    return file;
  };
  const pin = write('Tracker Editor.lnk', { target: oldExe, cwd: oldDir, args: '--from-pin', description: 'Tracker Editor', icon: oldExe, iconIndex: 0, appUserModelId: APP_ID });
  const fine = write('Tinta.lnk', { target: exe, appUserModelId: APP_ID });
  const other = write('Other.lnk', { target: path.join(root, 'Other', 'Other.exe') });
  // The update removed the old program.
  fs.rmSync(oldDir, { recursive: true, force: true });

  const before = shell.readShortcutLink(pin);
  const repaired = repairShortcuts({ shell, fs, exe, appId: APP_ID, formerExes: FORMER_EXES, folders: [pins] });
  const after = shell.readShortcutLink(pin);
  // Windows gives one folder as a short name (RUNNER~1) or a long one: compared as real paths.
  const real = (p) => {
    try {
      return fs.realpathSync.native(p).toLowerCase();
    } catch {
      return path.resolve(p).toLowerCase();
    }
  };
  const same = (a, b) => real(a) === real(b);
  const problems = [];
  if (repaired.length !== 1 || !same(repaired[0], pin)) problems.push(`repaired ${JSON.stringify(repaired)}`);
  if (!same(after.target, exe)) problems.push(`target ${after.target}`);
  if (!same(after.icon, exe)) problems.push(`icon ${after.icon}`);
  if (after.appUserModelId !== APP_ID) problems.push(`appUserModelId ${after.appUserModelId}`);
  if (after.args !== '--from-pin') problems.push(`args ${JSON.stringify(after.args)}`);
  if (after.description !== 'Tracker Editor') problems.push(`description ${JSON.stringify(after.description)}`);
  if (!same(after.cwd, newDir)) problems.push(`cwd ${after.cwd} (its old folder is gone)`);
  if (!same(shell.readShortcutLink(fine).target, exe)) problems.push('the working shortcut changed');
  if (!shell.readShortcutLink(other).target.toLowerCase().endsWith('other.exe')) problems.push('another program’s shortcut changed');
  console.log(JSON.stringify({ before, after, repaired }, null, 2));
  fs.rmSync(root, { recursive: true, force: true });
  if (problems.length) throw new Error(problems.join('; '));
}

app.whenReady().then(() => {
  try {
    check();
    console.log('Shortcuts: OK');
    app.exit(0);
  } catch (err) {
    console.error(`::error::Shortcut repair: ${err.message}`);
    app.exit(1);
  }
});
