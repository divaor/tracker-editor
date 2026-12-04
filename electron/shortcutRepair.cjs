// Shortcuts left naming the program's old file (0.60.2; test/shortcut-repair.test.js).
//
// The program's file was Tracker Editor.exe until 0.53, Tinta.exe since. An update deletes the old
// Start menu and desktop shortcuts and makes new ones, but it cannot unpin (Windows took that away
// from installers): a taskbar pin kept naming Tracker Editor.exe, which the update removed, so
// Windows drew a blank icon for it, and for Tinta's own window too, which it groups under that pin
// (they share the AppUserModelID). At start the installed app points such shortcuts at itself, in
// place: the pin stays where it is, with the program's icon.
//
// Only a shortcut whose target is gone, named like this program or a former one, and that was ours
// (our AppUserModelID, this program's folder, or a folder named after the app) is touched.
const path = require('node:path').win32;

/** Folder names the installer used for the app (per user: %LOCALAPPDATA%\Programs\<name>). */
const PRODUCT_FOLDERS = ['tracker editor', 'tinta'];

/**
 * Where shortcuts to the app live: the taskbar's pins (and older Windows' Start pins and Quick
 * Launch), the Start menu's Programs folder and the desktop. `env` is process.env.
 */
function shortcutFolders(env = {}, { desktop = '' } = {}) {
  const roaming = env.APPDATA ?? '';
  const quick = roaming ? path.join(roaming, 'Microsoft', 'Internet Explorer', 'Quick Launch') : '';
  return [
    quick && path.join(quick, 'User Pinned', 'TaskBar'),
    quick && path.join(quick, 'User Pinned', 'StartMenu'),
    quick,
    roaming && path.join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    desktop,
  ].filter(Boolean);
}

/**
 * Whether a shortcut (as `shell.readShortcutLink` reads it) should point at `exe` now: its target is
 * gone, has this program's or a former one's name, and was ours.
 */
function needsRepair(link, { exe, appId, formerExes = [], exists }) {
  const target = String(link?.target ?? '');
  if (!target || !exe || exists(target)) return false;
  const names = [path.basename(exe), ...formerExes].map((n) => n.toLowerCase());
  if (!names.includes(path.basename(target).toLowerCase())) return false;
  const folder = path.dirname(target).toLowerCase();
  return (Boolean(appId) && link.appUserModelId === appId) || folder === path.dirname(exe).toLowerCase() || PRODUCT_FOLDERS.includes(path.basename(folder));
}

/**
 * Points the app's broken shortcuts at `exe`, keeping their names, places, arguments and
 * descriptions. `shell` is Electron's (readShortcutLink, writeShortcutLink: Windows only), `fs` has
 * readdirSync and existsSync. Returns the shortcuts it changed.
 */
function repairShortcuts({ shell, fs, exe, appId, formerExes = [], folders = [] }) {
  const repaired = [];
  const exists = (p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return true; // cannot tell: left alone
    }
  };
  for (const folder of folders) {
    let names;
    try {
      names = fs.readdirSync(folder);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!/\.lnk$/i.test(name)) continue;
      const file = path.join(folder, name);
      let link;
      try {
        link = shell.readShortcutLink(file);
      } catch {
        continue;
      }
      if (!needsRepair(link, { exe, appId, formerExes, exists })) continue;
      const cwd = link.cwd && !exists(link.cwd) ? path.dirname(exe) : link.cwd;
      try {
        const ok = shell.writeShortcutLink(file, 'update', {
          target: exe,
          ...(cwd !== undefined ? { cwd } : {}),
          icon: exe,
          iconIndex: 0,
          ...(appId ? { appUserModelId: appId } : {}),
        });
        if (ok) repaired.push(file);
      } catch {
        // A shortcut that cannot be written (read-only, in use) stays as it is.
      }
    }
  }
  return repaired;
}

module.exports = { shortcutFolders, needsRepair, repairShortcuts, PRODUCT_FOLDERS };
