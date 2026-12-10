// The cursor's place in the pane typed in last ({ key, line, column, selected, lines, cursors,
// scope, indent, conflicts }, or null), kept apart from the app's own state: it changes on every
// key and click, and only small parts show it (the status bar, the outline, the model panel's
// scope). Until 0.63.1 it was App state, so each key and each cursor move drew the whole window
// again, with every row of the file list.
import { useEffect, useState } from '../vendor/preact-htm.js';

let current = null;
const listeners = new Set();

/** The cursor as last reported. */
export const cursorNow = () => current;

/** A new report (or a function of the last one, as a state setter takes). */
export function setCursor(next) {
  const value = typeof next === 'function' ? next(current) : next;
  if (value === current) return;
  current = value;
  for (const fn of [...listeners]) fn(current);
}

/** Called with each new report; returns the way to stop. */
export function onCursor(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const whole = (c) => c;

/**
 * The cursor, or `pick(cursor)`: the component draws again only when that changes (pick a
 * number, a string or a boolean, so equal values are equal).
 */
export function useCursor(pick = whole) {
  const [value, setValue] = useState(() => pick(current));
  useEffect(() => {
    setValue(pick(current));
    return onCursor((c) => setValue(pick(c)));
  }, []);
  return value;
}
