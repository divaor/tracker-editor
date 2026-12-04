// Shortcuts left naming the program's old file (electron/shortcutRepair.cjs): a taskbar pin to
// Tracker Editor.exe, gone since 0.53 made it Tinta.exe, showed a blank icon (and Tinta's window
// under it). Electron's shortcut calls and the file system are stood in for here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { shortcutFolders, needsRepair, repairShortcuts } = require('../electron/shortcutRepair.cjs');
const { FORMER_EXES } = require('../electron/shellIntegration.cjs');

const APP_ID = 'com.divaor.tracker-editor';
const ROAMING = 'C:\\Users\\ana\\AppData\\Roaming';
const PROGRAMS = 'C:\\Users\\ana\\AppData\\Local\\Programs';
const PINS = `${ROAMING}\\Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar`;
const START = `${ROAMING}\\Microsoft\\Windows\\Start Menu\\Programs`;
const DESKTOP = 'C:\\Users\\ana\\Desktop';

/** A Windows of shortcuts and files: `links` by path (what readShortcutLink gives), `files` that exist. */
function windows(links, files) {
  const store = new Map(Object.entries(links).map(([p, l]) => [p.toLowerCase(), { ...l }]));
  const there = new Set(files.map((f) => f.toLowerCase()));
  const writes = [];
  const folderOf = (p) => p.slice(0, p.lastIndexOf('\\')).toLowerCase();
  return {
    writes,
    store,
    shell: {
      readShortcutLink(p) {
        if (/broken/i.test(p)) throw new Error('Failed to read shortcut link');
        const l = store.get(p.toLowerCase());
        if (!l) throw new Error('Failed to read shortcut link');
        return { ...l };
      },
      writeShortcutLink(p, operation, options) {
        writes.push({ p, operation, options });
        if (/locked/i.test(p)) throw new Error('Access is denied');
        store.set(p.toLowerCase(), operation === 'update' ? { ...store.get(p.toLowerCase()), ...options } : { ...options });
        return true;
      },
    },
    fs: {
      readdirSync(dir) {
        const key = dir.toLowerCase();
        const names = [...Object.keys(links), ...files].filter((p) => folderOf(p) === key).map((p) => p.slice(p.lastIndexOf('\\') + 1));
        if (!names.length && !there.has(key)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        return names;
      },
      existsSync: (p) => there.has(p.toLowerCase()),
    },
  };
}

test('the folders looked in: the taskbar’s pins, Start, the desktop', () => {
  const list = shortcutFolders({ APPDATA: ROAMING }, { desktop: DESKTOP });
  assert.equal(list[0], PINS);
  assert.ok(list.includes(START));
  assert.ok(list.includes(DESKTOP));
  assert.deepEqual(shortcutFolders({}, { desktop: DESKTOP }), [DESKTOP], 'no APPDATA: the desktop alone');
});

test('a pin to Tracker Editor.exe, gone since 0.53: pointed at Tinta.exe in place, its name and words kept', () => {
  for (const installed of [`${PROGRAMS}\\Tracker Editor`, `${PROGRAMS}\\Tinta`]) {
    const exe = `${installed}\\Tinta.exe`;
    const pin = `${PINS}\\Tracker Editor.lnk`;
    const w = windows(
      {
        [pin]: { target: `${installed}\\Tracker Editor.exe`, cwd: installed, args: '', description: 'A Notepad++-style editor', icon: `${installed}\\Tracker Editor.exe`, iconIndex: 0, appUserModelId: APP_ID },
      },
      [exe, installed, PINS],
    );
    const done = repairShortcuts({ shell: w.shell, fs: w.fs, exe, appId: APP_ID, formerExes: FORMER_EXES, folders: shortcutFolders({ APPDATA: ROAMING }, { desktop: DESKTOP }) });
    assert.deepEqual(done, [pin], installed);
    assert.equal(w.writes[0].operation, 'update', 'updated in place: the pin stays');
    const now = w.store.get(pin.toLowerCase());
    assert.equal(now.target, exe);
    assert.equal(now.icon, exe);
    assert.equal(now.iconIndex, 0);
    assert.equal(now.appUserModelId, APP_ID);
    assert.equal(now.description, 'A Notepad++-style editor', 'what it said stays');
    assert.equal(now.cwd, installed, 'its folder is still there: kept');
  }
});

test('a pin made without our id, in a folder named after the app: repaired, and it gets the id (so the window shows under it)', () => {
  const exe = `${PROGRAMS}\\Tinta\\Tinta.exe`;
  const pin = `${PINS}\\Tracker Editor (2).lnk`;
  const w = windows({ [pin]: { target: `${PROGRAMS}\\tracker editor\\Tracker Editor.exe`, cwd: `${PROGRAMS}\\tracker editor` } }, [exe, PINS]);
  const done = repairShortcuts({ shell: w.shell, fs: w.fs, exe, appId: APP_ID, formerExes: FORMER_EXES, folders: [PINS] });
  assert.deepEqual(done, [pin]);
  const now = w.store.get(pin.toLowerCase());
  assert.equal(now.appUserModelId, APP_ID);
  assert.equal(now.cwd, `${PROGRAMS}\\Tinta`, 'its old folder is gone: the program’s');
});

test('left alone: working shortcuts, other programs’, a Tracker Editor.exe elsewhere, unreadable ones', () => {
  const exe = `${PROGRAMS}\\Tinta\\Tinta.exe`;
  const links = {
    [`${PINS}\\Tinta.lnk`]: { target: exe, appUserModelId: APP_ID },
    [`${PINS}\\Notepad++.lnk`]: { target: 'C:\\Program Files\\Notepad++\\notepad++.exe' },
    [`${PINS}\\Old copy.lnk`]: { target: 'D:\\Portable\\Tracker Editor.exe' },
    [`${PINS}\\Still there.lnk`]: { target: `${PROGRAMS}\\Tracker Editor\\Tracker Editor.exe`, appUserModelId: APP_ID },
    [`${PINS}\\broken.lnk`]: { target: `${PROGRAMS}\\Tracker Editor\\Tracker Editor.exe` },
    [`${DESKTOP}\\Other app.lnk`]: { target: `${PROGRAMS}\\Other\\Other.exe`, appUserModelId: 'com.example.other' },
  };
  const w = windows(links, [exe, `${PROGRAMS}\\Tracker Editor\\Tracker Editor.exe`, `${PINS}\\desktop.ini`]);
  const done = repairShortcuts({ shell: w.shell, fs: w.fs, exe, appId: APP_ID, formerExes: FORMER_EXES, folders: [PINS, DESKTOP, 'C:\\Nowhere'] });
  assert.deepEqual(done, []);
  assert.equal(w.writes.length, 0, 'nothing written');
});

test('a shortcut that cannot be written stays as it was, and the others are still repaired', () => {
  const exe = `${PROGRAMS}\\Tinta\\Tinta.exe`;
  const old = { target: `${PROGRAMS}\\Tinta\\Tracker Editor.exe`, appUserModelId: APP_ID };
  const w = windows({ [`${PINS}\\locked.lnk`]: old, [`${START}\\Tracker Editor.lnk`]: old }, [exe]);
  const done = repairShortcuts({ shell: w.shell, fs: w.fs, exe, appId: APP_ID, formerExes: FORMER_EXES, folders: [PINS, START] });
  assert.deepEqual(done, [`${START}\\Tracker Editor.lnk`]);
});

test('needsRepair: a target that is gone, named like the program or a former one, and ours', () => {
  const exe = `${PROGRAMS}\\Tinta\\Tinta.exe`;
  const gone = () => false;
  const ask = (link) => needsRepair(link, { exe, appId: APP_ID, formerExes: FORMER_EXES, exists: gone });
  assert.equal(ask({ target: `${PROGRAMS}\\Tinta\\TINTA.EXE` }), true, 'this program’s own name, its folder (any case)');
  assert.equal(ask({ target: 'E:\\Apps\\Tinta.exe', appUserModelId: APP_ID }), true, 'our id');
  assert.equal(ask({ target: 'E:\\Apps\\Tinta.exe' }), false, 'not ours');
  assert.equal(ask({ target: `${PROGRAMS}\\Tinta\\Rumbo.exe` }), false, 'another name');
  assert.equal(ask({ target: '' }), false);
  assert.equal(ask(null), false);
  assert.equal(needsRepair({ target: `${PROGRAMS}\\Tinta\\Tracker Editor.exe` }, { exe, appId: APP_ID, formerExes: FORMER_EXES, exists: () => true }), false, 'there: fine');
});
