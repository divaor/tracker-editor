// All files with their texts, this device's open tabs, files opened from the
// tracker, and pending changes to tracker.json — kept in memory and saved to
// IndexedDB as you type. Sync (syncManager.js) takes changes to GitHub.
import { isSealed } from './crypto.js';
import { cleanComments, mergeComments, sameComments } from './comments.js';
import { isLockedText } from './locked.js';
import { kvDelete, kvGet, kvSet } from './kv.js';
import { getSettings } from './settings.js';
import { documentKind } from './docTypes.js';
import { afterDiskEdit, applyFilePatch, createFile, isMarked, nowIso, textMark, tombstone, trackerDocs, untitledName } from './model.js';
import { endingsChanged, eolFields, savedEolFields } from './lineEndings.js';
import { CP1252_HIGH } from './textBytes.js';
import { isTextAttachment, newId } from './tracker-model.js';
import { closePane, migratePanes, moveTab, placeTab, tidyPanes } from './paneLayout.js';

const META_FIELDS = ['name', 'project', 'tags', 'language', 'deleted', 'encrypted', 'snippet', 'updatedAt', 'updatedBy'];

/**
 * A saved tab of a tracker attachment as this version shows it. Versions before 0.34 opened
 * any attachment as text: a PDF or other document becomes a document tab again (its text,
 * edits too, let go: it is never written back), and a picture or other file that is not text
 * is no tab at all.
 */
function settleRepoTab(tab) {
  const name = tab.name || tab.path.split('/').pop();
  const doc = documentKind(name);
  if (doc) return tab.doc === doc && !tab.text && !tab.dirty ? tab : { path: tab.path, name, text: '', baseSha: '', dirty: false, doc };
  return isTextAttachment({ path: tab.path }) ? tab : null;
}

let files = new Map(); // id → record (+ baseSha, dirty)
let texts = new Map(); // id → text
let sealed = new Map(); // id → ciphertext of an encrypted file this device cannot read (locked)
let projects = []; // project records from tracker.json (last sync)
let trackerItems = []; // tracker items (last sync), to show which items link a file
let trackerOps = []; // pending changes to tracker.json: { id, op: 'project' | 'item', ... }
let repoTabs = new Map(); // path → { path, name, text, baseSha, dirty }
// Files on disk edited in place (desktop), never synced: path → { path, name, text,
// eol, bom, encoding, mtimeMs, size, truncated, dirty, follow, conflict, missing,
// stale (text not read yet after a restart), saved (while dirty: textMark of the text the
// file holds, so edits undone back to it leave the tab saved again), and its line endings (lineEndings.js:
// fileEol, breaks, mixed, eols, eolBase, eolChoice, eolChosen, ecEol) }.
let diskTabs = new Map();
/**
 * A tab kept unsaved by a version before 0.53, which read files that are not UTF-8 as Latin-1:
 * their bytes 0x80–0x9F are Windows-1252's characters now (€ “ ” …), the same bytes when saved.
 * Tabs from 0.53 on have `fileEol`.
 */
export function fromLatin1(tab) {
  if (tab?.encoding !== 'latin1' || tab.fileEol || !tab.dirty || typeof tab.text !== 'string') return tab;
  return { ...tab, text: tab.text.replace(/[\x80-\x9f]/g, (c) => String.fromCharCode(CP1252_HIGH[c.charCodeAt(0) - 0x80])) };
}
// The line endings a file with no line break gets (its place's and kind's: set by the app).
let eolFallback = () => 'lf';
export const setEolFallback = (fn) => {
  eolFallback = fn;
};
let docTexts = new Map(); // blob sha → text of a tracker document (for search and offline reading)
// Comparisons in tabs of their own (c:<id>): id → { id, mode: 'files' | 'folders', left, right,
// savedId?, show? }. A side of folders is { path }; of files { key } (a tab key: f:, r:, d:) or
// { text, label, detail } (the clipboard, a file picked from this device). Kept while their
// tab is open or among the recently closed ones (Ctrl+Shift+T).
let compares = new Map();
let docs = { items: null, list: [] }; // trackerDocs(trackerItems), computed once per sync
// Tab keys are "f:<id>" | "r:<path>" | "d:<path>" | "c:<compare id>". Pinned tabs come first in `open`; `panes`
// are the tabs of the panes beside the main one, in order (never the active one, three at most:
// paneLayout.js); `collapsed` lists project keys whose tab group is folded.
// view: the tab groups the bar shows (null: all); viewActive: each view's last tab; assigned: tabs
// moved to a group by hand; groupFolders: folders that stay tab groups while their tabs are open.
const EMPTY_SESSION = () => ({ open: [], active: null, closed: [], pinned: [], panes: [], collapsed: [], view: null, viewActive: {}, assigned: {}, groupFolders: [], found: null });
let session = EMPTY_SESSION();
let meta = { lastSyncAt: null };
let trashed = new Set(); // deleted files whose text this device kept (kv "trash:<id>")
let changeCounter = 0;
const listeners = new Set();
const author = () => getSettings().device || '';

export const fileKey = (id) => `f:${id}`;
export const repoKey = (path) => `r:${path}`;
export const diskKey = (path) => `d:${path}`;
export const compareKey = (id) => `c:${id}`;
export const parseKey = (key) =>
  key?.startsWith('r:') ? { kind: 'repo', path: key.slice(2) }
  : key?.startsWith('f:') ? { kind: 'file', id: key.slice(2) }
  : key?.startsWith('d:') ? { kind: 'disk', path: key.slice(2) }
  : key?.startsWith('c:') ? { kind: 'compare', id: key.slice(2) }
  : null;

// ---- Persistence (debounced) -------------------------------------------------

const timers = new Map();
let closed = false;
// Saves after `ms` without further changes; 0 saves now (pasted text, new files).
function later(key, fn, ms = 250) {
  if (closed) return;
  clearTimeout(timers.get(key));
  if (ms === 0) {
    timers.delete(key);
    fn();
    return;
  }
  timers.set(key, setTimeout(() => {
    timers.delete(key);
    fn();
  }, ms));
}
// A disk tab's text is kept only while it has unsaved edits; otherwise it is read from disk again.
// `saving`, `offline` and `denied` are for now only (a server that was not reached may be reachable after a restart); `asAdmin` too (asked again after a restart).
const savedDiskTabs = () => [...diskTabs.values()].map(({ saving, offline, denied, asAdmin, ...t }) => (t.dirty ? t : { ...t, text: '', eolBase: undefined, stale: true }));

const persist = {
  files: (ms) => later('files', () => kvSet('files', [...files.values()]), ms),
  text: (id, ms) => later(`text:${id}`, () => (texts.has(id) ? kvSet(`text:${id}`, texts.get(id)) : sealed.has(id) ? kvSet(`text:${id}`, sealed.get(id)) : kvDelete(`text:${id}`)), ms),
  session: (ms) => later('session', () => kvSet('session', session), ms),
  repo: (ms) => later('repoTabs', () => kvSet('repoTabs', [...repoTabs.values()]), ms),
  disk: (ms) => later('diskTabs', () => kvSet('diskTabs', savedDiskTabs()), ms),
  compares: (ms) => later('compares', () => kvSet('compares', [...compares.values()]), ms),
  // The tracker's projects and items (megabytes) apart from the small ones, so a sync round that
  // changed nothing there does not write them again (0.63.1: every round did, once a minute).
  tracker: () => later('tracker', () => Promise.all([kvSet('projects', projects), kvSet('trackerItems', trackerItems)])),
  rest: () => later('rest', () => Promise.all([kvSet('trackerOps', trackerOps), kvSet('meta', meta)])),
  docs: () => later('docTexts', () => kvSet('docTexts', [...docTexts])),
};

// A file's text from elsewhere (sync, the trash): ciphertext this device cannot
// read stays sealed, apart from the texts the app shows and searches.
function putText(id, text, encrypted = files.get(id)?.encrypted) {
  if (isSealed(text) && encrypted) {
    sealed.set(id, text);
    texts.delete(id);
  } else {
    texts.set(id, text);
    sealed.delete(id);
  }
}

// The text of a deleted file stays on this device until its tombstone is pruned,
// so the trash can bring it back offline.
function keepInTrash(id, text) {
  if (!text) return;
  trashed.add(id);
  kvSet(`trash:${id}`, text);
  kvSet('trashIds', [...trashed]);
}
function forgetTrash(ids) {
  let any = false;
  for (const id of ids) {
    if (!trashed.delete(id)) continue;
    kvDelete(`trash:${id}`);
    any = true;
  }
  if (any) kvSet('trashIds', [...trashed]);
}

// The panes as paneLayout.js says they become ({ active, panes }; null: it cannot be, nothing changes).
function setPanes(next) {
  if (!next) return false;
  session.active = next.active;
  session.panes = next.panes;
  tidySession();
  persist.session();
  emit('session');
  return true;
}

// Keeps the session's rules: pinned tabs are open and first; the panes' tabs are open, each in
// one pane, never the active one (tidyPanes); with no active tab, the first pane's takes its place.
function tidySession() {
  session.pinned = session.pinned.filter((k) => session.open.includes(k));
  session.open = [...session.pinned, ...session.open.filter((k) => !session.pinned.includes(k))];
  session.panes = tidyPanes(session.panes, { open: session.open, active: session.active });
  if (!session.active && session.panes.length) {
    session.active = session.panes[0];
    session.panes = session.panes.slice(1);
  }
  const open = new Set(session.open);
  session.assigned = Object.fromEntries(Object.entries(session.assigned ?? {}).filter(([k]) => open.has(k)));
  session.viewActive = Object.fromEntries(Object.entries(session.viewActive ?? {}).filter(([, k]) => open.has(k)));
  // The tabs found by asking: those still open; none left, the view goes too.
  if (session.found) {
    const keys = (session.found.keys ?? []).filter((k) => open.has(k));
    session.found = keys.length ? { label: String(session.found.label ?? ''), keys } : null;
  }
  if (!session.found && session.view?.includes('found')) {
    const view = session.view.filter((v) => v !== 'found');
    session.view = view.length ? view : null;
  }
}

/** Writes everything still waiting for its debounce (before closing the app). */
export async function flush() {
  if (closed) return;
  const pending = [...timers.entries()];
  for (const [key, timer] of pending) clearTimeout(timer);
  timers.clear();
  await Promise.all([
    kvSet('files', [...files.values()]),
    kvSet('session', session),
    kvSet('repoTabs', [...repoTabs.values()]),
    kvSet('diskTabs', savedDiskTabs()),
    // Comparisons (and Terminals tabs' records): their timer was cleared above (until 0.54 a
    // change waiting for it as the app went away was lost).
    kvSet('compares', [...compares.values()]),
    kvSet('projects', projects),
    kvSet('trackerItems', trackerItems),
    kvSet('trackerOps', trackerOps),
    kvSet('meta', meta),
    kvSet('docTexts', [...docTexts]),
    ...pending.filter(([k]) => k.startsWith('text:')).map(([k]) => {
      const id = k.slice(5);
      return texts.has(id) ? kvSet(k, texts.get(id)) : kvDelete(k);
    }),
  ]);
}

/**
 * Stops writing to this device's storage (another tab took over). With
 * save: false, changes still waiting for their debounce are dropped.
 */
export async function closeStore({ save = true } = {}) {
  if (save) await flush();
  closed = true;
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

function emit(reason, detail) {
  for (const fn of listeners) fn(reason, detail);
}

function changed(reason = 'local', detail) {
  changeCounter++;
  emit(reason, detail);
}

// ---- Store ---------------------------------------------------------------------

export const store = {
  async load() {
    const saved = (await kvGet('files')) ?? [];
    files = new Map(saved.map((f) => [f.id, f]));
    const loaded = await Promise.all([...files.values()].filter((f) => !f.deleted).map(async (f) => [f.id, (await kvGet(`text:${f.id}`)) ?? '']));
    texts = new Map(loaded.filter(([id, t]) => !(files.get(id).encrypted && isSealed(t))));
    sealed = new Map(loaded.filter(([id, t]) => files.get(id).encrypted && isSealed(t)));
    const savedSession = (await kvGet('session')) ?? {};
    session = { ...EMPTY_SESSION(), ...savedSession };
    // Before 0.43 one side pane (`side`): now the first of the panes.
    session.panes = migratePanes(savedSession);
    delete session.side;
    const savedRepo = (await kvGet('repoTabs')) ?? [];
    repoTabs = new Map(savedRepo.map(settleRepoTab).filter(Boolean).map((t) => [t.path, t]));
    if (savedRepo.some((t) => repoTabs.get(t.path) !== t)) persist.repo(0);
    diskTabs = new Map(((await kvGet('diskTabs')) ?? []).map((t) => [t.path, fromLatin1(t)]));
    // Edits in a comparison are not kept across a restart: nothing is unsaved there now.
    compares = new Map(((await kvGet('compares')) ?? []).map((c) => [c.id, { ...c, dirty: false }]));
    projects = (await kvGet('projects')) ?? [];
    trackerItems = (await kvGet('trackerItems')) ?? [];
    trackerOps = (await kvGet('trackerOps')) ?? [];
    docTexts = new Map((await kvGet('docTexts')) ?? []);
    meta = { ...meta, ...((await kvGet('meta')) ?? {}) };
    trashed = new Set(((await kvGet('trashIds')) ?? []).filter((id) => files.get(id)?.deleted));
    // Drop tabs whose file is gone.
    session.open = session.open.filter((k) =>
      k.startsWith('r:') ? repoTabs.has(k.slice(2)) : k.startsWith('d:') ? diskTabs.has(k.slice(2)) : k.startsWith('c:') ? compares.has(k.slice(2)) : files.get(k.slice(2)) && !files.get(k.slice(2)).deleted,
    );
    // Comparisons neither open nor recently closed are let go.
    for (const id of compares.keys()) if (!session.open.includes(`c:${id}`) && !session.closed.includes(`c:${id}`)) compares.delete(id);
    if (!session.open.includes(session.active)) session.active = session.open[0] ?? null;
    tidySession();
    emit('load');
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  get changeCounter() {
    return changeCounter;
  },
  get meta() {
    return meta;
  },
  get session() {
    return session;
  },

  all: () => [...files.values()],
  live: () => [...files.values()].filter((f) => !f.deleted),
  get: (id) => {
    const f = files.get(id);
    return f && !f.deleted ? f : undefined;
  },
  // A file locked with its own password (locked.js) holds only its locked text here: '' for what
  // reads texts (search, the model, the outline…); `lockedText` gives it to what opens it.
  text: (id) => {
    const t = texts.get(id) ?? '';
    return isLockedText(t) ? '' : t;
  },
  texts: () => texts,
  projects: () => projects,
  trackerItems: () => trackerItems,
  trackerOps: () => trackerOps,
  repoTab: (path) => repoTabs.get(path),
  repoTabs: () => [...repoTabs.values()],

  // ---- The tracker's documents (attached files), from the last sync ----

  docs() {
    if (docs.items !== trackerItems) docs = { items: trackerItems, list: trackerDocs(trackerItems) };
    return docs.list;
  },
  doc: (path) => store.docs().find((d) => d.path === path),
  /** A document's text: the open tab's (it may have edits), else the cached copy; null if not downloaded yet. */
  docText(path) {
    const tab = repoTabs.get(path);
    if (tab) return tab.text;
    const sha = store.doc(path)?.sha;
    return sha && docTexts.has(sha) ? docTexts.get(sha) : null;
  },
  hasDocText: (sha) => docTexts.has(sha),
  cachedDocText: (sha) => docTexts.get(sha) ?? null,
  /** Keeps downloaded document texts ([sha, text] pairs), dropping versions no document uses any more. */
  cacheDocTexts(entries) {
    let changedAny = false;
    for (const [sha, text] of entries) if (docTexts.get(sha) !== text) (docTexts.set(sha, text), (changedAny = true));
    const used = new Set(store.docs().map((d) => d.sha));
    for (const sha of [...docTexts.keys()]) if (!used.has(sha)) (docTexts.delete(sha), (changedAny = true));
    // Open, unedited tabs of documents that changed elsewhere show the new version.
    const refreshed = [];
    for (const doc of store.docs()) {
      const tab = repoTabs.get(doc.path);
      if (!tab || tab.dirty || tab.baseSha === doc.sha || !docTexts.has(doc.sha)) continue;
      repoTabs.set(doc.path, { ...tab, text: docTexts.get(doc.sha), baseSha: doc.sha });
      refreshed.push({ path: doc.path, text: docTexts.get(doc.sha) });
    }
    if (refreshed.length) persist.repo();
    // Nothing new, dropped or refreshed: nothing to write or show (each sync round calls this).
    if (!changedAny && !refreshed.length) return;
    if (changedAny) persist.docs();
    emit('docs', { refreshed });
  },
  // Unsynced: edited text (dirty), changed name/project/tags or deleted (pending).
  pendingCount: () => [...files.values()].filter((f) => f.dirty || f.pending).length + [...repoTabs.values()].filter((t) => t.dirty).length + trackerOps.length,

  // ---- Files ----

  create({ name, text = '', project = '', tags = [], language = '', encrypted = false, snippet = false, open = true } = {}) {
    const fileName = name || untitledName(store.live().map((f) => f.name));
    const now = nowIso();
    const file = { ...createFile({ name: fileName, project, tags, language, encrypted, snippet, updatedBy: author(), modifiedBy: author() }, now), baseSha: '', dirty: true };
    files.set(file.id, file);
    texts.set(file.id, text);
    if (open) store.open(fileKey(file.id), { silent: true });
    // A new tab is saved at once, so it is there after a crash.
    persist.files(0);
    persist.text(file.id, 0);
    persist.session(0);
    changed('local', { created: file.id });
    return file.id;
  },

  /** New text for a file; `urgent` (pasted text) saves it at once instead of after a moment. */
  setText(id, text, { urgent = false } = {}) {
    const file = files.get(id);
    if (!file || file.deleted || sealed.has(id) || texts.get(id) === text) return;
    texts.set(id, text);
    files.set(id, { ...file, dirty: true, modifiedAt: nowIso(), modifiedBy: author() });
    persist.text(id, urgent ? 0 : undefined);
    persist.files(urgent ? 0 : undefined);
    changed('text', { id, urgent });
  },

  patch(id, patch) {
    const file = files.get(id);
    if (!file || file.deleted) return;
    files.set(id, { ...applyFilePatch(file, { ...patch, updatedBy: author() }), baseSha: file.baseSha, dirty: file.dirty, pending: true, modifiedAt: file.modifiedAt, modifiedBy: file.modifiedBy, sha: file.sha, size: file.size });
    persist.files();
    changed('local', { id });
  },

  /**
   * A synced file's comments (comments.js) replaced: they go with its record (synced), without
   * making its name or project newer (two devices' comments are joined, not decided).
   */
  setComments(id, comments) {
    const file = files.get(id);
    if (!file || file.deleted) return;
    const list = cleanComments(comments);
    if (sameComments(list, file.comments ?? [])) return;
    const { comments: _, ...rest } = file;
    files.set(id, { ...rest, ...(list.length ? { comments: list } : {}), pending: true });
    persist.files();
    changed('local', { id, comments: true });
  },

  remove(id) {
    const file = files.get(id);
    if (!file || file.deleted) return null;
    const previous = { file, text: texts.get(id) ?? sealed.get(id) ?? '' };
    files.set(id, { ...tombstone(file, nowIso(), author()), baseSha: file.baseSha, dirty: false, pending: true });
    keepInTrash(id, previous.text);
    texts.delete(id);
    sealed.delete(id);
    persist.files();
    persist.text(id);
    store.close(fileKey(id), { silent: true });
    changed('local', { removed: id });
    return previous;
  },

  /** Undo for remove(), and the trash: brings the file back with its text. */
  restore({ file, text }) {
    files.set(file.id, { ...applyFilePatch(file, { deleted: false, updatedBy: author() }), baseSha: file.baseSha, dirty: !isSealed(text), sha: file.sha, size: file.size });
    putText(file.id, text);
    forgetTrash([file.id]);
    persist.files();
    persist.text(file.id);
    store.open(fileKey(file.id), { silent: true });
    changed('local', { id: file.id });
  },

  // ---- Trash ----

  /** Deleted files that can come back: synced ones (text on GitHub) and ones whose text is kept here. Newest first. */
  trash: () =>
    [...files.values()].filter((f) => f.deleted && (f.sha || trashed.has(f.id))).sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1)),
  /** The text this device kept for a deleted file, or null. */
  trashText: async (id) => (trashed.has(id) ? ((await kvGet(`trash:${id}`)) ?? null) : null),

  // ---- Files locked with a password (locked.js) ----

  /** True when the file's text is locked with a password of its own. */
  isLocked: (id) => isLockedText(texts.get(id)),
  /** A locked file's text (the ciphertext, as stored and synced), or null when it is not locked. */
  lockedText: (id) => (isLockedText(texts.get(id)) ? texts.get(id) : null),

  // ---- Encrypted files ----

  /** True when the file is encrypted and this device has only its ciphertext (locked). */
  isSealed: (id) => sealed.has(id),
  sealedIds: () => [...sealed.keys()],
  sealedText: (id) => sealed.get(id),
  /** Keeps only the ciphertext of a file here (locking this device). */
  seal(id, cipher) {
    if (!texts.has(id)) return;
    putText(id, cipher);
    persist.text(id, 0);
    changed('local', { id });
  },
  /** The decrypted text of a sealed file (after unlocking). */
  unseal(id, text) {
    if (!sealed.has(id)) return;
    sealed.delete(id);
    texts.set(id, text);
    persist.text(id, 0);
    changed('local', { id });
  },
  /** Uploads the file's text again at the next sync (after turning encryption on or off). */
  markDirty(id) {
    const file = files.get(id);
    if (!file || file.deleted || sealed.has(id)) return;
    files.set(id, { ...file, dirty: true });
    persist.files();
    changed('local', { id });
  },

  // ---- Comparisons (tabs of their own) ----

  compare(id) {
    return compares.get(id) ?? null;
  },
  /** Opens a comparison in a tab of its own (next to the open one) and returns its key. */
  openCompare(record) {
    const id = record.id ?? newId();
    // The tab it was opened from comes back when it closes.
    compares.set(id, { from: session.active, ...record, id });
    persist.compares(0);
    store.open(compareKey(id));
    return compareKey(id);
  },
  /** Changes a comparison (its sides, what it shows, whether it is saved); `silent` does not re-render. */
  updateCompare(id, patch, { silent = false } = {}) {
    const c = compares.get(id);
    if (!c) return;
    compares.set(id, { ...c, ...patch });
    persist.compares();
    if (!silent) emit('session');
  },

  // ---- Tabs ----

  open(key, { silent = false } = {}) {
    if (!session.open.includes(key)) {
      // Next to the active tab, after the pinned ones.
      const at = Math.max(session.open.indexOf(session.active), session.pinned.length - 1);
      session.open = at === -1 ? [...session.open, key] : [...session.open.slice(0, at + 1), key, ...session.open.slice(at + 1)];
    }
    // A pane's tab opened in the main one: the main one's goes to that pane (they swap).
    if (session.panes.includes(key)) Object.assign(session, placeTab(session, key, 0));
    session.active = key;
    tidySession();
    persist.session();
    if (!silent) emit('session');
  },

  close(key, { silent = false } = {}) {
    const at = session.open.indexOf(key);
    if (at === -1) return;
    session.open = session.open.filter((k) => k !== key);
    session.pinned = session.pinned.filter((k) => k !== key);
    session.closed = [key, ...session.closed.filter((k) => k !== key)].slice(0, 20);
    if (session.active === key) {
      const rest = session.open.filter((k) => !session.panes.includes(k));
      const from = key.startsWith('c:') && compares.get(key.slice(2))?.from;
      session.active = (from && rest.includes(from) ? from : rest[Math.min(at, rest.length - 1)]) ?? null;
    }
    tidySession();
    if (key.startsWith('r:') && !repoTabs.get(key.slice(2))?.dirty) {
      repoTabs.delete(key.slice(2));
      persist.repo();
    }
    if (key.startsWith('d:')) {
      diskTabs.delete(key.slice(2));
      persist.disk(0);
    }
    if (key.startsWith('c:')) {
      // Kept for Ctrl+Shift+T while it is among the recently closed tabs.
      for (const id of compares.keys()) if (!session.open.includes(`c:${id}`) && !session.closed.includes(`c:${id}`)) compares.delete(id);
      persist.compares();
    }
    persist.session();
    if (!silent) emit('session');
  },

  reopenClosed() {
    const key = session.closed.find((k) => (k.startsWith('f:') ? store.get(k.slice(2)) : k.startsWith('c:') ? compares.has(k.slice(2)) : repoTabs.has(k.slice(2))));
    if (key) {
      session.closed = session.closed.filter((k) => k !== key);
      store.open(key);
    }
    return key;
  },

  /** Moves a tab to `toIndex` in the tab bar, staying among the pinned tabs or the others. */
  move(key, toIndex) {
    const list = session.open.filter((k) => k !== key);
    const pinned = session.pinned.includes(key);
    const n = session.pinned.filter((k) => k !== key).length;
    list.splice(pinned ? Math.max(0, Math.min(toIndex, n)) : Math.max(n, Math.min(toIndex, list.length)), 0, key);
    session.open = list;
    persist.session();
    emit('session');
  },

  /** Pins a tab (first in the bar, kept by "Close others") or unpins it. */
  pin(key, on = true) {
    if (!session.open.includes(key) || session.pinned.includes(key) === on) return;
    session.pinned = on ? [...session.pinned, key] : session.pinned.filter((k) => k !== key);
    tidySession();
    persist.session();
    emit('session');
  },

  // ---- Panes side by side (paneLayout.js) ----

  /**
   * Shows a tab in pane `target`: 0 the main one, 1–3 one beside it, 'new' one more at the end
   * (four panes at most). A tab shown in another pane swaps places with the target's; the main
   * pane's tab moving into a new pane leaves its neighbor there. False when it cannot be.
   */
  placeInPane(key, target) {
    return setPanes(placeTab(session, key, target));
  },

  /** The tab of pane `from` (0: the main one) moved `step` panes along, swapping; from the main pane with none beside it, a pane opens. */
  moveInPanes(from, step) {
    return setPanes(moveTab(session, from, step));
  },

  /** Closes pane `index` (1–3) beside the main one, or all of them (0); their tabs stay open. */
  closePane(index = 0) {
    if (!session.panes.length) return false;
    return setPanes({ active: session.active, panes: index ? closePane(session.panes, index) : [] });
  },

  /**
   * Shows other tab groups in the bar (`view`: their ids, null for all), remembering the
   * open tab of the view left; `active` becomes the open tab (null: none).
   */
  setTabView(view, active, viewKey) {
    if (session.active) session.viewActive = { ...session.viewActive, [viewKey(session.view)]: session.active };
    session.view = view?.length ? view : null;
    if (active !== undefined && (active === null || session.open.includes(active))) session.active = active;
    tidySession();
    persist.session();
    emit('session');
  },

  /** The tabs found by asking ({ label, keys }: open ones), for the bar's Found view; null forgets them. */
  setFound(found) {
    session.found = found?.keys?.length ? { label: String(found.label ?? ''), keys: [...new Set(found.keys)] } : null;
    tidySession();
    persist.session();
    emit('session');
  },

  /** Puts a tab in a group by hand (null: back to its own). */
  assignGroup(key, group) {
    const { [key]: _, ...rest } = session.assigned;
    session.assigned = group ? { ...rest, [key]: group } : rest;
    persist.session();
    emit('session');
  },

  /** The folders that are tab groups: those shown now, and earlier ones while `keep` says so. */
  rememberFolders(shown, keep) {
    const next = [...new Set([...shown, ...session.groupFolders.filter((f) => shown.includes(f) || keep(f))])];
    if (next.join('\n') === session.groupFolders.join('\n')) return;
    session.groupFolders = next;
    persist.session();
    emit('session');
  },

  /** Folds or unfolds a project's tab group. */
  toggleGroup(group) {
    session.collapsed = session.collapsed.includes(group) ? session.collapsed.filter((g) => g !== group) : [...session.collapsed, group];
    persist.session();
    emit('session');
  },

  // ---- Files elsewhere in the repo (tracker attachments) ----

  /** A tracker attachment in a tab: text to edit, or `doc` (a document's kind: shown as it looks, never written). */
  openRepoFile({ path, text, sha, doc = '' }) {
    const existing = repoTabs.get(path);
    // A document always replaces what is there (a text tab of it from an older version is not its text).
    if (doc || !existing || !existing.dirty) repoTabs.set(path, { path, name: path.split('/').pop(), text, baseSha: sha, dirty: false, ...(doc ? { doc } : {}) });
    persist.repo();
    store.open(repoKey(path));
  },

  setRepoText(path, text, { urgent = false } = {}) {
    const tab = repoTabs.get(path);
    if (tab?.doc) return;
    if (!tab || tab.text === text) return;
    repoTabs.set(path, { ...tab, text, dirty: true });
    persist.repo(urgent ? 0 : undefined);
    changed('text', { path, urgent });
  },

  // ---- Files on disk (desktop), edited in place ----

  diskTab: (path) => diskTabs.get(path),
  diskTabs: () => [...diskTabs.values()],

  /** A file read from disk (diskFiles.cjs readTextFile) as a tab; one with unsaved edits keeps them. */
  openDiskFile(info) {
    const existing = diskTabs.get(info.path);
    if (!existing?.dirty) {
      const { path, name, text, bom, encoding, mtimeMs, size, truncated } = info;
      // `readOnly`: the app that gave the file (Android) does not let it be saved. `doc`: a
      // document shown as it looks (docTypes.js), its text read by the page (`asText` shows that).
      diskTabs.set(path, { path, name, text, ...eolFields(info, eolFallback(path, text)), bom, encoding, mtimeMs, size, truncated, readOnly: Boolean(info.readOnly), doc: info.doc ?? null, asText: existing?.asText ?? false, dirty: false, follow: existing?.follow ?? false, conflict: false, missing: false });
    }
    persist.disk(0);
    store.open(diskKey(info.path));
  },

  setDiskText(path, text, { urgent = false } = {}) {
    const tab = diskTabs.get(path);
    if (!tab || tab.text === text) return;
    // Unsaved, unless the edits came back to what the file holds (undone).
    diskTabs.set(path, { ...tab, ...afterDiskEdit(tab, text) });
    persist.disk(urgent ? 0 : undefined);
    emit('disk', { path, text: true });
  },

  /** Saved to disk: `text` is what was written, with `ends` (lineEndings.js saveEndings'). Edits made since stay unsaved. */
  diskSaved(path, { text, mtimeMs, size, ends = null }) {
    const tab = diskTabs.get(path);
    if (!tab) return;
    const dirty = tab.text !== text;
    diskTabs.set(path, { ...tab, ...(ends ? savedEolFields(text, ends) : {}), mtimeMs, size, dirty, saved: dirty ? textMark(text) : undefined, conflict: false, missing: false });
    persist.disk(0);
    emit('disk', { path });
  },

  /**
   * A disk tab's line endings changed here (converted, or a mixed file's kept): `patch` of
   * lineEndings.js's fields. Converted ones keep it unsaved until saved; back to the file's, saved
   * again when the text is too.
   */
  setDiskEol(path, patch) {
    const tab = diskTabs.get(path);
    if (!tab) return;
    const next = { ...tab, ...patch };
    const saved = tab.dirty ? tab.saved : textMark(tab.text);
    const dirty = !isMarked(saved, next.text) || endingsChanged(next);
    diskTabs.set(path, { ...next, dirty, saved: dirty ? saved : undefined });
    persist.disk(0);
    emit('disk', { path });
  },

  /** The file as it is on disk now, replacing the tab's text. */
  diskReloaded(path, info) {
    const tab = diskTabs.get(path);
    if (!tab) return;
    const { text, bom, encoding, mtimeMs, size, truncated } = info;
    // A document keeps the text its view read until it reads the file again.
    const keep = info.doc && tab.doc && Math.abs(mtimeMs - tab.mtimeMs) <= 1 ? tab.text : text;
    diskTabs.set(path, { ...tab, text: keep, ...eolFields(info, eolFallback(path, text)), bom, encoding, mtimeMs, size, truncated, readOnly: Boolean(info.readOnly), doc: info.doc ?? null, dirty: false, saved: undefined, conflict: false, missing: false, stale: false });
    persist.disk();
    emit('disk', { path });
  },

  /** Lines added at the end of a followed file. */
  diskAppended(path, text, { mtimeMs, size }) {
    const tab = diskTabs.get(path);
    if (!tab) return;
    diskTabs.set(path, { ...tab, text: tab.text + text, mtimeMs, size });
    persist.disk();
    emit('disk', { path });
  },

  /** A file on disk renamed or moved: its tab (and its place in the tab bar) follows. False when there is no tab or the new path has one. */
  renameDiskTab(from, to) {
    const tab = diskTabs.get(from);
    if (!tab || diskTabs.has(to)) return false;
    diskTabs.delete(from);
    diskTabs.set(to, { ...tab, path: to, name: to.split(/[\\/]/).pop(), missing: false });
    const swap = (k) => (k === diskKey(from) ? diskKey(to) : k);
    session.open = session.open.map(swap);
    session.pinned = session.pinned.map(swap);
    session.closed = session.closed.map(swap);
    session.active = session.active && swap(session.active);
    session.panes = session.panes.map(swap);
    session.assigned = Object.fromEntries(Object.entries(session.assigned).map(([k, g]) => [swap(k), g]));
    session.viewActive = Object.fromEntries(Object.entries(session.viewActive).map(([v, k]) => [v, swap(k)]));
    persist.disk(0);
    persist.session();
    emit('session');
    emit('disk', { path: to });
    return true;
  },

  /** Flags of a disk tab: follow, conflict (changed on disk while edited here), missing. */
  diskPatch(path, patch) {
    const tab = diskTabs.get(path);
    if (!tab) return;
    diskTabs.set(path, { ...tab, ...patch });
    persist.disk();
    emit('disk', { path });
  },

  // ---- tracker.json ----

  addTrackerOp(op) {
    trackerOps = [...trackerOps, { id: newId(), ...op }];
    persist.rest();
    changed('local');
  },

  // ---- Sync results ----

  /** Snapshot of what a sync round will send. */
  snapshot() {
    return {
      counter: changeCounter,
      texts: new Map([...files.values()].filter((f) => f.dirty && !f.deleted).map((f) => [f.id, texts.get(f.id) ?? sealed.get(f.id) ?? ''])),
      repo: [...repoTabs.values()].filter((t) => t.dirty).map((t) => ({ path: t.path, text: t.text, baseSha: t.baseSha })),
      ops: trackerOps.map((o) => o.id),
      ids: new Set(files.keys()),
    };
  },

  /**
   * Applies a sync result; edits made while it ran stay unsynced (and win). `files`, `projects` and
   * `trackerItems` null: nothing new there, ours stay (sync.js `known`, kept by syncManager.js). Only what changed is saved,
   * and a round that changed nothing is not announced (0.63.1: each round saved the tracker's
   * megabytes and drew the whole window again, once a minute).
   */
  applySynced(result, snap) {
    const remoteTexts = [];
    let closed = false;
    if (result.files) {
      const next = new Map();
      for (const r of result.files) {
        const local = files.get(r.id);
        let rec = r;
        // Metadata edited here while the sync ran is newer: keep it.
        if (local && local.updatedAt > r.updatedAt) rec = { ...r, ...Object.fromEntries(META_FIELDS.map((k) => [k, local[k]])), pending: true };
        // Comments written here while it ran are kept, joined with what came (sent next round).
        if (local?.comments?.length) {
          const joined = mergeComments(r.comments ?? [], local.comments);
          if (!sameComments(joined, r.comments ?? [])) rec = { ...rec, comments: joined, pending: true };
        }
        const current = texts.get(r.id) ?? sealed.get(r.id);
        if (snap.texts.has(r.id)) {
          // Uploaded; typed more since? Then it is still unsynced.
          if (current !== snap.texts.get(r.id)) rec = { ...rec, dirty: true, modifiedAt: local.modifiedAt, modifiedBy: local.modifiedBy };
        } else if (result.texts.has(r.id)) {
          if (local?.dirty) {
            // Edited here during the sync: keep ours; the next round keeps both.
            rec = { ...rec, dirty: true, baseSha: local.baseSha };
          } else {
            putText(r.id, result.texts.get(r.id), rec.encrypted);
            persist.text(r.id);
            remoteTexts.push(r.id);
          }
        } else if (local?.dirty) {
          rec = { ...rec, dirty: true };
        }
        if (rec.deleted) {
          if (texts.has(r.id) || sealed.has(r.id)) {
            keepInTrash(r.id, texts.get(r.id) ?? sealed.get(r.id));
            texts.delete(r.id);
            sealed.delete(r.id);
            persist.text(r.id);
          }
          if (session.open.includes(fileKey(r.id))) {
            store.close(fileKey(r.id), { silent: true });
            closed = true;
          }
        }
        next.set(r.id, rec);
      }
      // Files created here while the sync ran (the others missing were pruned).
      for (const [id, f] of files) if (!next.has(id) && !snap.ids?.has(id)) next.set(id, f);
      forgetTrash([...trashed].filter((id) => !next.get(id)?.deleted));
      files = next;
    }

    for (const res of result.repoResults ?? []) {
      const tab = repoTabs.get(res.path);
      if (!tab) continue;
      const sent = snap.repo.find((e) => e.path === res.path)?.text;
      if (res.conflict) repoTabs.set(res.path, { ...tab, text: res.text, baseSha: res.sha, dirty: false });
      else repoTabs.set(res.path, { ...tab, baseSha: res.sha, dirty: tab.text !== sent });
    }
    const trackerChanged = Boolean((result.projects && result.projects !== projects) || (result.trackerItems && result.trackerItems !== trackerItems));
    projects = result.projects ?? projects;
    trackerItems = result.trackerItems ?? trackerItems;
    const opsBefore = trackerOps.length;
    trackerOps = trackerOps.filter((o) => !snap.ops.includes(o.id));
    meta = { ...meta, lastSyncAt: nowIso() };
    if (result.files) persist.files();
    if (result.repoResults?.length) persist.repo();
    if (closed) persist.session();
    if (trackerChanged) persist.tracker();
    persist.rest();
    const news = result.files || trackerChanged || remoteTexts.length || result.repoResults?.length || result.conflicts?.length || trackerOps.length !== opsBefore;
    if (news) emit('remote', { texts: remoteTexts, conflicts: result.conflicts ?? [], repo: result.repoResults ?? [] });
  },

  clear() {
    for (const id of [...texts.keys(), ...sealed.keys()]) kvDelete(`text:${id}`);
    sealed = new Map();
    forgetTrash([...trashed]);
    files = new Map();
    texts = new Map();
    repoTabs = new Map();
    diskTabs = new Map();
    persist.disk(0);
    projects = [];
    trackerItems = [];
    trackerOps = [];
    docTexts = new Map();
    persist.docs();
    session = EMPTY_SESSION();
    meta = { lastSyncAt: null };
    persist.files();
    persist.repo();
    persist.session();
    persist.tracker();
    persist.rest();
    changed('reset');
  },
};
