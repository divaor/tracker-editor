// Terminals on touch screens (0.60; terminals.js, ui/terminalKeys.js): what the keys row sends
// (the keys a phone's keyboard lacks, as xterm sends them), the arithmetic of a finger scrolling,
// flinging and pinching, the word a long press selects, and saved commands. Pure:
// test/terminal-input.test.js.

/** The usual terminal text size (CSS px), and the sizes a pinch or Aa can reach. */
export const TERMINAL_FONT = 13;
export const MIN_TERMINAL_FONT = 8;
export const MAX_TERMINAL_FONT = 32;
export const clampTerminalFont = (n) => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) && v > 0 ? Math.min(MAX_TERMINAL_FONT, Math.max(MIN_TERMINAL_FONT, v)) : TERMINAL_FONT;
};
/** One step larger (1) or smaller (-1) from `now`, or the usual size (0). */
export const stepTerminalFont = (now, step) => (step === 0 ? TERMINAL_FONT : clampTerminalFont(clampTerminalFont(now) + Math.sign(step)));
/** The size two fingers make of `start` when their distance is `scale` times what it was. */
export const pinchTerminalFont = (start, scale) => clampTerminalFont(clampTerminalFont(start) * (Number.isFinite(scale) && scale > 0 ? scale : 1));

// xterm's sequences: the modifier parameter is 1 + Shift + 2·Alt + 4·Ctrl.
const modifier = ({ shift, alt, ctrl }) => 1 + (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0);
const CURSOR = { ArrowUp: 'A', ArrowDown: 'B', ArrowRight: 'C', ArrowLeft: 'D', Home: 'H', End: 'F' };
const TILDE = { Insert: 2, Delete: 3, PageUp: 5, PageDown: 6, F5: 15, F6: 17, F7: 18, F8: 19, F9: 20, F10: 21, F11: 23, F12: 24 };
const SS3 = { F1: 'P', F2: 'Q', F3: 'R', F4: 'S' };

/** The control character Ctrl makes of `ch` (Ctrl+C: \x03), or null when it makes none. */
export function ctrlChar(ch) {
  const c = String(ch ?? '');
  if (c.length !== 1) return null;
  if (/[a-z]/i.test(c)) return String.fromCharCode(c.toUpperCase().charCodeAt(0) - 64);
  const codes = { '@': 0, ' ': 0, 2: 0, '[': 27, 3: 27, '\\': 28, 4: 28, ']': 29, 5: 29, '^': 30, 6: 30, _: 31, '-': 31, 7: 31, '/': 31, '?': 127, 8: 127 };
  return c in codes ? String.fromCharCode(codes[c]) : null;
}

/** Text typed with Ctrl and/or Alt held: one character becomes its control character, Alt puts ESC before it. */
export function withModifiers(text, { ctrl = false, alt = false } = {}) {
  let t = String(text ?? '');
  if (ctrl && [...t].length === 1) t = ctrlChar(t) ?? t;
  return alt && t ? `\x1b${t}` : t;
}

/**
 * What a terminal is sent for a key (a KeyboardEvent's `key`: 'ArrowUp', 'Home', 'PageDown',
 * 'Escape', 'Tab', 'F5', or a character) with modifiers; `appCursor`: the program asked for the
 * application cursor keys (vim, less: ESC O A rather than ESC [ A).
 */
export function keySequence(key, { ctrl = false, alt = false, shift = false, appCursor = false } = {}) {
  const m = modifier({ shift, alt, ctrl });
  if (CURSOR[key]) return m > 1 ? `\x1b[1;${m}${CURSOR[key]}` : `${appCursor ? '\x1bO' : '\x1b['}${CURSOR[key]}`;
  if (TILDE[key]) return m > 1 ? `\x1b[${TILDE[key]};${m}~` : `\x1b[${TILDE[key]}~`;
  if (SS3[key]) return m > 1 ? `\x1b[1;${m}${SS3[key]}` : `\x1bO${SS3[key]}`;
  const plain = { Escape: '\x1b', Tab: shift ? '\x1b[Z' : '\t', Enter: '\r', Backspace: ctrl ? '\x08' : '\x7f' }[key];
  if (plain !== undefined) return alt && key !== 'Escape' ? `\x1b${plain}` : plain;
  return [...String(key ?? '')].length === 1 ? withModifiers(key, { ctrl, alt }) : '';
}

/** The keys row's symbols: what a shell wants that a phone's keyboard hides. */
export const TERMINAL_SYMBOLS = ['|', '/', '\\', '-', '_', '~', '`', '$', '&', '*', '>', '<', ';', ':', '"', "'", '=', '+', '#', '%', '@', '!', '?', '^', '.', '{', '}', '[', ']', '(', ')'];

/**
 * Pixels a finger moved, as whole lines: `acc` (what was left over) plus `px`, in rows of
 * `rowHeight` → { lines (+ toward the end), acc (the rest, kept for the next move) }.
 */
export function takeLines(acc, px, rowHeight) {
  const total = (Number(acc) || 0) + (Number(px) || 0);
  const h = rowHeight > 0 ? rowHeight : 16;
  const lines = Math.trunc(total / h);
  return { lines, acc: total - lines * h };
}

/** A finger's speed (px per ms, + downward) from its last moves ({ y, at }), the last `span` ms. */
export function flingVelocity(samples, { span = 100 } = {}) {
  const list = (samples ?? []).filter(Boolean);
  if (list.length < 2) return 0;
  const last = list.at(-1);
  const first = list.find((p) => last.at - p.at <= span) ?? list.at(-2);
  const dt = last.at - first.at;
  return dt > 0 ? (last.y - first.y) / dt : 0;
}

/** How fast a fling goes after `dt` ms (it slows by `friction` every 16 ms); 0 once it is too slow to see. */
export const FLING_STOP = 0.03;
export function flingStep(v, dt, { friction = 0.95 } = {}) {
  const next = v * friction ** (Math.max(0, dt) / 16);
  return Math.abs(next) < FLING_STOP ? 0 : next;
}

// What ends a word a long press selects (paths, addresses and options stay whole).
const SEPARATOR = /[\s()[\]{}'"`,;|<>]/;
/** The word around column `col` of a row's `text` → { start, end } (end exclusive); empty on a separator. */
export function wordRange(text, col) {
  const t = String(text ?? '');
  const c = Math.max(0, Math.min(Number(col) || 0, t.length));
  if (c >= t.length || SEPARATOR.test(t[c])) return { start: c, end: c };
  let start = c;
  let end = c + 1;
  while (start > 0 && !SEPARATOR.test(t[start - 1])) start--;
  while (end < t.length && !SEPARATOR.test(t[end])) end++;
  return { start, end };
}

/**
 * A selection from an anchor ({ col, row, len }) to a cell ({ col, row }) in a buffer `cols` wide,
 * as xterm's select() takes it: { col, row, length } (whatever the direction the finger went).
 */
export function selectionBetween(anchor, cell, cols) {
  const w = Math.max(1, cols | 0);
  const a = anchor.row * w + anchor.col;
  const aEnd = a + Math.max(1, anchor.len | 0) - 1;
  const b = cell.row * w + cell.col;
  const from = Math.min(a, b);
  const to = Math.max(aEnd, b);
  return { col: from % w, row: Math.floor(from / w), length: to - from + 1 };
}

// ---- Saved commands (setting terminalCommands): typed into a terminal from the keys row ----
export const MAX_COMMANDS = 60;
export const MAX_COMMAND_CHARS = 4000;
/** The saved commands as they may be kept: { id, name, text, enter }, text without control characters but line breaks. */
export function cleanCommands(list) {
  const out = [];
  const seen = new Set();
  for (const c of Array.isArray(list) ? list : []) {
    const text = String(c?.text ?? '').replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').slice(0, MAX_COMMAND_CHARS);
    if (!text.trim()) continue;
    const id = /^[a-z0-9]{4,24}$/.test(c?.id ?? '') && !seen.has(c.id) ? c.id : `c${Math.abs(hash(text + out.length)).toString(36)}`;
    seen.add(id);
    out.push({ id, name: String(c?.name ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 60), text, enter: Boolean(c?.enter) });
    if (out.length >= MAX_COMMANDS) break;
  }
  return out;
}
function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}
/** A saved command's label: its name, else its first line (shortened). */
export const commandLabel = (c) => c.name || (c.text.split('\n')[0].length > 48 ? `${c.text.split('\n')[0].slice(0, 47)}…` : c.text.split('\n')[0]);
