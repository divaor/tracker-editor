// Where a file's comments are kept (0.65; comments.js): a synced note's in its record (store.js
// setComments: they sync with it, joined comment by comment with other devices'); a file on disk, on
// a server or a tracker document's on this device only (kv 'comments:<tab key>', never synced).
// Never for a file locked with a password or encrypted (app.js: their comments would sit readable
// beside their text).
import { kvDelete, kvGet, kvSet } from './kv.js';
import { parseKey, store } from './store.js';
import { cleanComments, deleteComment, mergeComments, sameComments } from './comments.js';

const local = new Map(); // tab key → comments (disk files, tracker documents)
const loading = new Map(); // tab key → Promise
const listeners = new Set();
const KV = (key) => `comments:${key}`;

/** Calls `fn(key)` when a file's comments change (here, from kv, or a note's from a sync). */
export function onComments(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const tell = (key) => listeners.forEach((fn) => fn(key));

/** Whether tab `key` can have comments at all (a file of some kind; not a comparison or terminals). */
export const keepsComments = (key) => ['file', 'disk', 'repo'].includes(parseKey(key)?.kind);

/** The comments of tab `key` known now (a disk file's are read from kv the first time: `tell` after). */
export function commentsOf(key) {
  const k = parseKey(key);
  if (k?.kind === 'file') return store.get(k.id)?.comments ?? [];
  if (!keepsComments(key)) return [];
  if (!local.has(key) && !loading.has(key)) loadComments(key);
  return local.get(key) ?? [];
}

/** Reads tab `key`'s comments (from kv the first time). */
export function loadComments(key) {
  const k = parseKey(key);
  if (k?.kind === 'file') return Promise.resolve(store.get(k.id)?.comments ?? []);
  if (local.has(key)) return Promise.resolve(local.get(key));
  if (!loading.has(key)) {
    loading.set(
      key,
      kvGet(KV(key))
        .then((saved) => {
          const list = cleanComments(saved);
          if (!local.has(key)) local.set(key, list);
          loading.delete(key);
          if (list.length) tell(key);
          return local.get(key);
        })
        .catch(() => (loading.delete(key), local.set(key, []), [])),
    );
  }
  return loading.get(key);
}

/** Tab `key`'s comments replaced (deleted ones kept as tombstones a while: mergeComments prunes). */
export function saveComments(key, list) {
  const k = parseKey(key);
  if (k?.kind === 'file') {
    store.setComments(k.id, mergeComments(list, []));
    return;
  }
  if (!keepsComments(key)) return;
  const clean = mergeComments(list, []);
  if (local.has(key) && sameComments(clean, local.get(key))) return;
  local.set(key, clean);
  (clean.some((c) => !c.deleted) ? kvSet(KV(key), clean) : kvDelete(KV(key))).catch(() => {});
  tell(key);
}

/** A disk file renamed or moved (followDiskMoves): its comments go with it. */
export async function moveComments(fromKey, toKey) {
  if (fromKey === toKey || parseKey(fromKey)?.kind === 'file') return;
  const list = await loadComments(fromKey);
  if (!list.length) return;
  saveComments(toKey, [...(await loadComments(toKey)), ...list]);
  local.set(fromKey, []);
  await kvDelete(KV(fromKey)).catch(() => {});
}

/** Every comment of tab `key` taken off for good (the file locked or encrypted). */
export function dropComments(key) {
  const k = parseKey(key);
  // A note's are deleted (tombstones), or another device's copy would bring them back.
  if (k?.kind === 'file') return store.setComments(k.id, (store.get(k.id)?.comments ?? []).map((c) => (c.deleted ? c : deleteComment(c))));
  local.set(key, []);
  kvDelete(KV(key)).catch(() => {});
  tell(key);
}
