// Dragging a tab out of the window (desktop app). The main process starts a
// real file drag ('drag:start' in electron/main.cjs): a file on disk goes as
// itself, other tabs as a copy in a temporary folder, so the desktop, a folder,
// a terminal or the Claude app each take it their own way. A drag that comes
// back into this window is recognized here: on the tab bar it still moves the
// tab, anywhere else it is ignored (not imported, not inserted into the text).
import { isDragCopy } from './folders.js';

const desktop = () => globalThis.window?.desktop;
export const canDragOut = () => Boolean(desktop()?.drag);

let current = null; // { key, paths }
let listening = false;
const ended = new Set();

function finish() {
  if (!current) return;
  current = null;
  for (const callback of ended) callback();
}

function listen() {
  if (listening) return;
  listening = true;
  // Windows and Linux answer when the drop is done (macOS at once, so it waits for the pointer).
  // The short delay lets the drop reach this page first; it ends only that drag, not a next one.
  desktop().drag.onEnd((info) => {
    const drag = current;
    if (drag && (info.error || desktop().platform !== 'darwin')) setTimeout(() => current === drag && finish(), 300);
  });
  // The page gets no pointer events during a drag: the first one means it is over.
  const pointer = (e) => (e.type === 'pointerdown' || e.buttons === 0) && finish();
  window.addEventListener('pointermove', pointer, true);
  window.addEventListener('pointerdown', pointer, true);
}

/**
 * Starts dragging tab `key` out (null for files from the folders view): `item` is
 * { path } or { paths } on disk, or { name, text } for a copy.
 */
export function startDragOut(key, item) {
  listen();
  current = { key, paths: item.paths ?? (item.path ? [item.path] : []) };
  desktop().drag.start(item);
}

/** The tab being dragged out (null for files dragged from the folders view), and the paths on disk ([] for a copy). */
export const draggedTab = () => current?.key ?? null;
export const draggedPaths = () => current?.paths ?? [];

/**
 * The drop effect to ask for over a target: `want` ('move' or 'copy') when the drag allows it, else
 * one it does. A drop whose effect the drag does not allow never comes, and this app's own file drag
 * (`webContents.startDrag`) allows only copy and link on Windows and Linux: until 0.66.1 a file or
 * folder dragged onto a folder in Folders asked for move, and nothing happened. The drop handlers
 * decide what to do by the keys, not by this.
 */
export function dropEffectFor(dataTransfer, want) {
  const allowed = String(dataTransfer?.effectAllowed ?? 'all').toLowerCase();
  const allows = (effect) => allowed === 'all' || allowed === 'uninitialized' || allowed.includes(effect);
  return [want, 'copy', 'move', 'link'].find(allows) ?? want;
}

/** Called when the drag that was started here ends; returns the unsubscribe function. */
export function onDragOutEnd(callback) {
  ended.add(callback);
  return () => ended.delete(callback);
}

/** Whether a drop on the page is a tab of this window coming back (or a tab from the web app's own drag). */
export function isOwnDrop(dataTransfer) {
  if (dataTransfer?.types?.includes('text/x-tab')) return true;
  const files = [...(dataTransfer?.files ?? [])];
  const pathOf = desktop()?.disk?.pathOf;
  if (!files.length || !pathOf) return false;
  return files.every((f) => {
    const p = pathOf(f);
    return isDragCopy(p) || Boolean(current && p && current.paths.includes(p));
  });
}

/** Done with a drop that was the tab coming back. */
export const dropped = finish;
