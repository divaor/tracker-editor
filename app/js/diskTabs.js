// Files on disk edited in place (desktop app): opening them, saving them back
// (refusing when they changed on disk meanwhile), reloading, and following
// them as they grow (tail -f). The main process does the reading and writing
// (electron/diskFiles.cjs) for the files picked in its open dialog.
import { diskKey, store } from './store.js';
import { isRemotePath, remoteParts } from './where.js';
import { saveEndings, eolUndecided } from './lineEndings.js';
import { cannotHold } from './textBytes.js';

const bridge = () => globalThis.window?.desktop?.disk;
export const diskAvailable = () => Boolean(bridge());
/** A tab that cannot be edited: followed, the end of a large file, a document (PDF, e-book…), or one its app (Android) lets us only read. */
export const diskReadOnly = (tab) => Boolean(tab && (tab.follow || tab.truncated || tab.readOnly || tab.doc));

/** Picks files and opens them as disk tabs. Returns the problems to show ([] when all opened). */
export async function openDiskFiles() {
  const problems = [];
  for (const info of await bridge().open()) {
    if (info.error) {
      problems.push(`${info.name}: ${info.error}`);
      continue;
    }
    store.openDiskFile(info);
    await bridge().watch(info.path);
  }
  return problems;
}

// A file on a server that could not be reached (rather than one that is not there).
const unreachable = (path, err) => isRemotePath(path) && !/Not found/i.test(err?.message ?? '');

/**
 * What must be asked before a tab is saved, or null: { mixed } (a file with mixed line endings
 * nobody decided on: each line's own, or all one kind), { unencodable: [characters] } (a
 * Windows-1252 file given characters it cannot hold: as UTF-8 instead, or not saved).
 */
export function saveQuestions(tab) {
  const unencodable = cannotHold(tab.text, tab.encoding ?? 'utf-8');
  const mixed = eolUndecided(tab);
  return mixed || unencodable.length ? { mixed, unencodable } : null;
}
// The app asks them (dialogs): (path, questions) → true to go on (having set the tab's choices), false not to save.
let ask = null;
export const setSaveQuestions = (fn) => {
  ask = fn;
};

/**
 * Writes the tab's text: 'saved', or 'conflict' when the file changed on disk or on the server
 * (unless `force`), 'cancelled' when a question before it was answered so, 'undecided' when one is
 * needed and `quiet` (saving by itself) says not to ask, 'denied' when this user may not write it
 * (the tab's `denied`: { elevate, words, readOnly }). With `elevated`, the system asks for an
 * administrator first (desktop: UAC, macOS's password, polkit): 'saved', 'conflict', 'declined'
 * (the person said no) or an error thrown.
 */
export async function saveDiskTab(path, { force = false, quiet = false, elevated = false } = {}) {
  let tab = store.diskTab(path);
  if (!tab) return 'missing';
  const questions = saveQuestions(tab);
  if (questions) {
    if (quiet || !ask) return 'undecided';
    if (!(await ask(path, questions))) return 'cancelled';
    tab = store.diskTab(path);
    if (!tab) return 'missing';
    if (saveQuestions(tab)) return 'cancelled';
  }
  const text = tab.text;
  const ends = saveEndings(tab) ?? { eol: tab.eol };
  store.diskPatch(path, { saving: true });
  let result;
  try {
    // The size too: some FTP servers give no exact time.
    const opts = { eol: ends.eol, eols: ends.eols, bom: tab.bom, encoding: tab.encoding, expectedMtime: tab.mtimeMs, expectedSize: tab.size, force };
    result = await (elevated ? bridge().writeElevated(path, text, opts) : bridge().write(path, text, opts));
  } catch (err) {
    store.diskPatch(path, { saving: false, ...(unreachable(path, err) ? { offline: true } : {}) });
    throw err;
  }
  if (result.denied) {
    store.diskPatch(path, { saving: false, denied: { elevate: result.elevate ?? null, words: result.words ?? '', readOnly: Boolean(result.readOnly) } });
    return 'denied';
  }
  if (result.cancelled) {
    store.diskPatch(path, { saving: false });
    return 'declined';
  }
  if (result.error) {
    store.diskPatch(path, { saving: false });
    throw new Error(result.error);
  }
  if (result.conflict) {
    store.diskPatch(path, { conflict: true, saving: false, offline: false });
    return 'conflict';
  }
  store.diskSaved(path, { text, mtimeMs: result.mtimeMs, size: result.size, ends });
  // Saved as administrator: the next save goes straight to the system's question.
  store.diskPatch(path, { saving: false, offline: false, denied: null, ...(elevated ? { asAdmin: true } : {}) });
  return 'saved';
}

/** The file as it is on disk now; returns its text (a document's: what its view read, until it changes). */
export async function reloadDiskTab(path) {
  const info = await bridge().read(path);
  store.diskReloaded(path, info);
  return store.diskTab(path)?.text ?? info.text;
}

/**
 * Watches the open disk tabs: a file changed elsewhere is reloaded when it has
 * no unsaved edits here (`onReplace(key, text)`), flagged as a conflict when it
 * has, and a followed one gets its new lines (`onAppend(key, text)`).
 */
let recheck = () => {};
/** Looks again at the tabs of a server that just connected (changes made there meanwhile). */
export const recheckServerTabs = (id) => recheck((tab) => isRemotePath(tab.path) && remoteParts(tab.path).id === id);

export function watchDiskTabs({ onReplace, onAppend }) {
  if (!diskAvailable()) return () => {};
  const handle = async ({ path, mtimeMs, size, exists }) => {
    const tab = store.diskTab(path);
    if (!tab) return;
    if (tab.offline) store.diskPatch(path, { offline: false });
    if (!exists) return store.diskPatch(path, { missing: true });
    if (tab.stale) return onReplace(diskKey(path), await reloadDiskTab(path).catch(() => (store.diskPatch(path, { missing: true }), '')));
    // Unchanged (our own save, or back after being missing).
    if (Math.abs(mtimeMs - tab.mtimeMs) <= 1 && size === tab.size) return tab.missing && store.diskPatch(path, { missing: false });
    try {
      if (tab.follow && !tab.dirty) {
        const added = await bridge().readAppended(path, tab.size, { encoding: tab.encoding });
        if (added.reset || added.skipped > 0) return onReplace(diskKey(path), await reloadDiskTab(path));
        store.diskAppended(path, added.text, added);
        return onAppend(diskKey(path), added.text);
      }
      if (!tab.dirty) return onReplace(diskKey(path), await reloadDiskTab(path));
      store.diskPatch(path, { conflict: true, missing: false });
    } catch (err) {
      store.diskPatch(path, unreachable(path, err) ? { offline: true } : { missing: true });
    }
  };
  const off = bridge().onChanged(handle);
  // After a restart (and when a server connects again): watch, and catch up with changes made meanwhile.
  recheck = (which = () => true) => {
    for (const tab of store.diskTabs().filter(which)) {
      bridge()
        .watch(tab.path)
        .then(() => bridge().stat(tab.path))
        .then((stat) => (stat ? handle({ path: tab.path, ...stat, exists: true }) : store.diskPatch(tab.path, { missing: true, offline: false })))
        .catch((err) => store.diskPatch(tab.path, unreachable(tab.path, err) ? { offline: true } : { missing: true }));
    }
  };
  recheck();
  return off;
}

/** Stops watching a file whose tab closed. */
export const unwatchDisk = (path) => bridge()?.watch(path, false).catch(() => {});
