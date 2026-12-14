// Terminals (desktop): each one a shell over a server's SSH connection, or ('local') the
// person's own shell on this computer (main.cjs term:*), shown with xterm.js, which is
// loaded the first time one opens. The sessions live here, outside the panel, so hiding
// the panel keeps them; the panel attaches their screens (attach) and fits them to its size.
// "file:line" in the output is a link (fileRefs.js) that the app opens (setRefHandler), from
// the folder the shell says it is in (OSC 7 / 9;9 / 633, oscCwd: shells on this computer are
// started so they say it), else the one it was opened in.
// The tabs' order, the one in use and the panel split in two follow terminalTabs.js.
// Paths in the output are links too (terminalPaths.js, setPathHandler): C:\…, /…, ~/…, "…" with
// spaces, $n\x with a variable the shell said (terminalVariable: `s.vars`, which Ctrl+P uses too:
// terminalVariables), relative ones from the shell's folder. What an ssh login run in a terminal
// prints is marked as that login's (`s.logins`: buffer markers from its line to the next prompt),
// so its POSIX paths open on that server.
// Each terminal has a host: the panel (PANEL), or a Terminals tab (its id: terminalsTabs.js),
// each with its own tabs' state; a terminal moves between them keeping its shell (moveTerminalTo).
import { isKeyFor } from './keys.js';
import { outputTail } from './errorHelp.js';
import { findFileRefs } from './fileRefs.js';
import { cleanVars, findTerminalPaths, formOf } from './terminalPaths.js';
import { keepsFirstSize, loginWithin, looksLaidOutElsewhere, missingSsh, NO_SSH } from './sshCommand.js';
import { getSettings, resolvedTheme, saveSettings } from './settings.js';
import { clampTerminalFont, flingStep, flingVelocity, keySequence, pinchTerminalFont, selectionBetween, stepTerminalFont, takeLines, wordRange, withModifiers } from './terminalInput.js';
import { addTab, closeTab, commandEnded, commandLine, commandStarted, EMPTY_TABS, endMark, fromWsl, moveTab, oscCwd, shown, splitTab, terminalVariable, unsplit, useTab, withVariable } from './terminalTabs.js';

let lib = null; // { Terminal, FitAddon, SerializeAddon }
// { key, host, id, connId, cwd, cwdNow, label, name, title, term, fit, el, exited, code, starting, shell (its kind), shellId, profile, profileLabel, distro, runner, task,
//   nonce, running ({ command, at }: what its shell said it runs, until the command ends), offer (a login it ran before it came back: sshCommand.js), writes (output counter),
//   vars ({ name: { name, value, at, remembered? } }: the path variables its shell said; remembered: kept from before it came back),
//   logins ([{ start, end (xterm markers), login }]: the output of ssh logins run in it) }
const sessions = [];
const listeners = new Set();
/** The panel's host; a Terminals tab's is its id. */
export const PANEL = 'panel';
const hostTabs = new Map([[PANEL, EMPTY_TABS]]);
let wired = false;
let lastSize = { cols: 100, rows: 24 };
let onToggle = () => {};
let onKey = () => false;
let onRef = null;
let onPath = null;
let lastFocused = null;

const bridge = () => window.desktop?.terminal;
const changed = () => listeners.forEach((l) => l());
const byId = (id) => sessions.find((s) => s.id === id);
const byKey = (key) => sessions.find((s) => s.key === key) ?? null;
const tabsOf = (host) => hostTabs.get(host) ?? EMPTY_TABS;
// A host's tabs as they are now: its terminals in their order, the one in use, its split.
function setTabs(host, next) {
  hostTabs.set(host, next);
  changed();
}
// Output and ends that come before their session knows its id: in the Android app the answer
// to open and the shell's first output (its prompt) travel separately, and either may come
// first. Kept a while for start() to take; others are dropped (a session closed meanwhile).
const early = new Map(); // id → { data, ended, code, timer }
function keepEarly(id) {
  let e = early.get(id);
  if (!e) {
    e = { data: '', ended: false, code: null, timer: setTimeout(() => early.delete(id), 30_000) };
    early.set(id, e);
  }
  return e;
}
function takeEarly(id) {
  const e = early.get(id);
  if (e) {
    clearTimeout(e.timer);
    early.delete(id);
  }
  return e;
}
const message = (err) => String(err?.message ?? err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

export const terminalsAvailable = () => Boolean(bridge());
/** A host's terminals (the panel's unless named), in their tabs' order. */
export const terminals = (host = PANEL) => tabsOf(host).order.map(byKey).filter(Boolean);
/** Every terminal open, in the panel and in Terminals tabs. */
export const allTerminals = () => [...sessions];
/** A host's terminal in use (the panel's unless named). */
export const activeTerminal = (host = PANEL) => byKey(tabsOf(host).active);
/** The two terminals side by side ({ left, right }) while a host is split, else null. */
export const splitTerminals = (host = PANEL) => {
  const { split } = tabsOf(host);
  return split ? { left: byKey(split.left), right: byKey(split.right) } : null;
};
/** A host's tabs' state (terminalTabs.js: { order, active, split }). */
export const terminalLayout = (host = PANEL) => tabsOf(host);
/** Whether a terminal's screen shows in its host (the one in use, or one of the two side by side). */
export const terminalShown = (s) => Boolean(s) && shown(tabsOf(s.host), s.key);
/** The terminal typed in last (still open), else the panel's in use. */
export const focusedTerminal = () => (lastFocused && sessions.includes(lastFocused) ? lastFocused : activeTerminal());
/** The folder a terminal is in now: the one its shell last said, else the one it was opened in. */
export const terminalFolder = (s) => s?.cwdNow || s?.cwd || '';
/** The ssh login running in a terminal now (sshCommand.js loginCommand's), or null. */
export const runningLogin = (s) => {
  const last = s?.logins?.at(-1);
  return last && !last.end && !s.exited ? last.login : null;
};
/** The shells on this computer ({ id, label, kind }), the default first; [] when they cannot be listed. */
export const localShells = () => bridge()?.shells?.().catch(() => []) ?? Promise.resolve([]);
export function onTerminals(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}
/** What Ctrl+` does from inside a terminal (the app shows or hides the panel). */
export function setToggleHandler(fn) {
  onToggle = fn;
}
/**
 * The app's keys that pass the shell by: `fn(event, session)` runs the command and says true
 * (switching tabs, the Terminals tab's own key…); the rest are the shell's.
 */
export function setKeyHandler(fn) {
  onKey = fn;
}
/** What a click on "file:line" in a terminal does: `fn(ref, session)` (ref from findFileRefs). */
export function setRefHandler(fn) {
  onRef = fn;
}
/**
 * What a click on a path in a terminal does (paths and "file:line" both, when set): `fn(found,
 * session, { login })`, found from findTerminalPaths ({ path, form, name?, line?, column? });
 * `login`: the ssh login (sshCommand.js) whose output it is, or null.
 */
export function setPathHandler(fn) {
  onPath = fn;
}

/** A terminal's name for a line ("PowerShell · reports"): its own, else its shell (or place) and folder. */
export function terminalLabel(s) {
  if (!s) return '';
  if (s.name) return s.name;
  const folder = terminalFolder(s).replace(/[\\/]+$/, '').split(/[\\/]/).pop();
  return [s.connId === 'local' ? s.profileLabel || 'This computer' : s.label || 'Terminal', folder].filter(Boolean).join(' · ');
}

/**
 * The path variables Tinta's terminals on this computer said (`$n` after `$n = 'D:\work'`), for
 * Ctrl+P and links: { vars: { name: value }, from: { name: { label, remembered, key } } }. The
 * terminal `prefer` (by default the one typed in last) first, then the others by how recently one
 * of theirs was set; a name once (the first wins).
 */
export function terminalVariables({ prefer = focusedTerminal() } = {}) {
  const latest = (s) => Math.max(0, ...Object.values(s.vars ?? {}).map((v) => v.at || 0));
  const others = sessions.filter((s) => s !== prefer).sort((a, b) => latest(b) - latest(a));
  const vars = {};
  const from = {};
  for (const s of [prefer, ...others]) {
    if (!s || s.connId !== 'local') continue;
    for (const v of Object.values(s.vars ?? {}).sort((a, b) => (b.at || 0) - (a.at || 0))) {
      if (Object.hasOwn(vars, v.name)) continue;
      vars[v.name] = v.value;
      from[v.name] = { label: terminalLabel(s), remembered: Boolean(v.remembered), key: s.key };
    }
  }
  return { vars, from };
}

// The ssh login whose output buffer row `row` is (its line said by the shell, to the next prompt).
function loginAt(s, row) {
  const last = s.logins.at(-1);
  if (s.term.buffer.active.type === 'alternate') return last && !last.end ? last.login : null;
  for (let i = s.logins.length - 1; i >= 0; i--) {
    const l = s.logins[i];
    if (l.start.isDisposed) continue;
    const end = l.end && !l.end.isDisposed ? l.end.line : Infinity;
    if (row >= l.start.line && row < end) return l.login;
  }
  return null;
}

// A line as the screen wraps it: the rows of the logical line holding row `y` (0-based), each
// { y, text, at } (`at`: where its text starts in the whole), and the whole text.
function logicalRows(buffer, y) {
  let start = y;
  while (start > 0 && buffer.getLine(start)?.isWrapped && y - start < 20) start--;
  let end = y;
  while (end + 1 < buffer.length && buffer.getLine(end + 1)?.isWrapped && end - start < 40) end++;
  const rows = [];
  let at = 0;
  for (let r = start; r <= end; r++) {
    const line = buffer.getLine(r);
    const text = line ? line.translateToString(r === end) : '';
    rows.push({ y: r, text, at });
    at += text.length;
  }
  return { rows, text: rows.map((r) => r.text).join('') };
}
// A place in the whole text as a cell on the screen (1-based, as xterm's links take it).
const cellOf = (rows, i) => {
  const row = rows.findLast((r) => r.at <= i) ?? rows[0];
  return { x: i - row.at + 1, y: row.y + 1 };
};

// Light: xterm's own colors are made for a dark screen (bright green and yellow nearly vanish on
// white, and prompts are bold, which draws them bright), so each has a darker shade here, all at
// least 4.5:1 on white; `minimumContrastRatio` does the same for 256 colors and true color.
const THEMES = {
  light: {
    background: '#ffffff', foreground: '#1d1c19', cursor: '#4f46e5', cursorAccent: '#ffffff', selectionBackground: '#c7c4f7',
    black: '#1d1c19', red: '#c4231c', green: '#1a7f37', yellow: '#8f6200', blue: '#0b5cbd', magenta: '#9a2b9e', cyan: '#0b7285', white: '#6b6860',
    brightBlack: '#5c5a55', brightRed: '#d1242f', brightGreen: '#1f883d', brightYellow: '#9a6700', brightBlue: '#1f6feb', brightMagenta: '#a23aa6', brightCyan: '#0d7d91', brightWhite: '#8a8780',
  },
  // Dark: ANSI black is the screen's own background (as Windows Terminal's schemes have it), so a
  // server that paints the console's default background explicitly (Windows before ConPTY: every
  // row in white on black, 37;40) shows on the terminal's background, not in grey blocks.
  dark: { background: '#1b1a18', foreground: '#ece9e2', cursor: '#8b85f5', cursorAccent: '#1b1a18', selectionBackground: '#4a4680', black: '#1b1a18' },
};
const darkNow = () => resolvedTheme(getSettings().theme) === 'dark';
const themeNow = () => THEMES[darkNow() ? 'dark' : 'light'];
const contrastNow = () => (darkNow() ? 1 : 4.5);

async function load() {
  if (lib) return lib;
  if (!document.querySelector('link[data-xterm]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'vendor/xterm/xterm.css';
    link.dataset.xterm = '1';
    document.head.append(link);
  }
  lib = await import('../vendor/xterm/xterm.js');
  return lib;
}

/**
 * A terminal's output to keep (a Terminals tab's, for when it opens again): the last `lines` past
 * the screen, with their colors (xterm's serialize add-on; modes and a full-screen program's
 * screen left out), else as plain text; at most `chars`. { text, color, cols, rows } or null.
 */
export function terminalOutput(s, { lines = 1000, chars = 400_000 } = {}) {
  if (!s?.term) return null;
  const size = { cols: s.term.cols, rows: s.term.rows };
  for (let n = lines; n >= 50; n = Math.floor(n / 2)) {
    try {
      if (s.serialize) {
        const text = s.serialize.serialize({ scrollback: n, excludeModes: true, excludeAltBuffer: true });
        if (text.length <= chars) return text.trim() ? { text, color: true, ...size } : null;
        continue;
      }
    } catch {
      // the plain text instead
    }
    const buffer = s.term.buffer.normal;
    const out = [];
    for (let i = Math.max(0, buffer.length - n - s.term.rows); i < buffer.length; i++) {
      const line = buffer.getLine(i);
      if (!line) continue;
      const text = line.translateToString(true);
      if (line.isWrapped && out.length) out[out.length - 1] += text;
      else out.push(text);
    }
    while (out.length && !out.at(-1).trim()) out.pop();
    const text = out.join('\r\n');
    if (text.length <= chars) return text.trim() ? { text, color: false, ...size } : null;
  }
  return null;
}

function ended(s, code) {
  s.exited = true;
  s.code = code;
  dropSizeCheck(s);
  if (s.fixed) fitTerminalAgain(s);
  // A run waiting for its command to end: the shell ended first.
  for (const w of s.waiters.splice(0)) w(null);
  // Kept on its server (tmux): only the connection went; what ran there goes on.
  if (s.tmux) s.term.write(`\r\n\x1b[2m[Disconnected. It keeps running on the server (tmux): press Enter to take it up again.]\x1b[0m\r\n`);
  else s.term.write(`\r\n\x1b[2m[The session ended${code ? ` (exit code ${code})` : ''}. Press Enter to start a new one.]\x1b[0m\r\n`);
  changed();
}

function wire() {
  if (wired) return;
  wired = true;
  bridge().onData(({ id, data }) => {
    const s = byId(id);
    // No ssh here (the phone's shell never has one): once written, its terminal offers Tinta's own SSH (sshHint).
    if (s && s.connId === 'local' && NO_SSH.test(data)) s.term.write(data, () => noteMissingSsh(s));
    else if (s) s.term.write(data);
    else {
      const e = keepEarly(id);
      if (e.data.length < 262144) e.data += data;
    }
  });
  bridge().onExit(({ id, code }) => {
    const s = byId(id);
    if (s) return ended(s, code);
    Object.assign(keepEarly(id), { ended: true, code });
  });
}

async function start(s) {
  s.starting = true;
  changed();
  // A shell that takes a moment (connecting to a server, the phone starting its file access)
  // says so; the line goes once it answers.
  let waiting = false;
  const slow = setTimeout(() => {
    if (s.closed) return;
    waiting = true;
    s.term.write(`\x1b[2m${s.connId === 'local' ? 'Starting the shell…' : 'Connecting…'}\x1b[0m`);
  }, 700);
  try {
    const cols = s.term.cols || lastSize.cols;
    const rows = s.term.rows || lastSize.rows;
    const joining = s.attachTo;
    const opened = joining ? await bridge().attach(joining) : await bridge().open(s.connId, { cols, rows, cwd: s.cwd, ...(s.shellId ? { shell: s.shellId } : {}), ...(s.keep ? { keep: s.keep } : {}) });
    const { id, shell, profile, label, distro, integrated, nonce } = opened;
    s.attachTo = null;
    s.attached = Boolean(joining);
    clearTimeout(slow);
    const before = takeEarly(id);
    // Closed while it was starting: the shell ends right away.
    if (s.closed) {
      bridge().close(id);
      return false;
    }
    if (waiting) s.term.write('\r\x1b[2K');
    s.id = id;
    s.shell = shell ?? 'posix';
    s.profile = profile ?? '';
    s.profileLabel = label ?? '';
    s.distro = distro ?? '';
    s.integrated = Boolean(integrated);
    s.nonce = typeof nonce === 'string' ? nonce : '';
    s.running = null;
    s.prompted = false;
    s.exited = false;
    s.code = null;
    s.fixed = null;
    // A server's shell: the size it was given now is the one an old Windows server keeps.
    dropSizeCheck(s);
    s.sizeCheck = s.connId !== 'local' && !joining ? sizeCheckFrom(markHere(s.term), { cols, rows }) : null;
    // Joined: what it showed before, then its size from here (it follows whoever types).
    if (joining && opened.history) s.term.write(opened.history);
    if (joining) bridge().resize(id, s.term.cols, s.term.rows);
    if (before?.data) s.term.write(before.data);
    if (before?.ended) {
      ended(s, before.code);
      return false;
    }
    // Fitted meanwhile, and typed meanwhile: both go to the shell now.
    if (s.term.cols !== cols || s.term.rows !== rows) bridge().resize(id, s.term.cols, s.term.rows);
    if (s.typed) bridge().input(id, s.typed);
    s.typed = '';
    return true;
  } catch (err) {
    clearTimeout(slow);
    s.exited = true;
    s.term.write(`\r\n\x1b[31m${message(err)}\x1b[0m\r\n\x1b[2m[Press Enter to try again.]\x1b[0m\r\n`);
    return false;
  } finally {
    s.starting = false;
    changed();
  }
}

const copySelection = (term) => {
  const text = term.getSelection();
  if (text) navigator.clipboard.writeText(text).catch(() => {});
  return Boolean(text);
};
const pasteInto = (term) => navigator.clipboard.readText().then((text) => text && term.paste(text), () => {});

/**
 * Opens a terminal on a server (an SFTP connection's id) or on this computer ('local'),
 * in `cwd` when given. Resolves with the session once its shell runs (or shows why it did not).
 */
const coarse = () => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;
const MOD_CLICK = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '') ? 'Cmd+click' : 'Ctrl+click';
// A path link opens with Ctrl (Cmd) held, or a tap where there is no Ctrl.
const opensPath = (e) => Boolean(e?.ctrlKey || e?.metaKey) || coarse() || window.desktop?.platform === 'android';

// A marker on the row the cursor is on now (xterm keeps it on its row as the output scrolls), or null.
function markHere(term) {
  try {
    return term.registerMarker(0) ?? null;
  } catch {
    return null;
  }
}

// Windows servers before ConPTY (Server 2016, 2012 R2) keep the size a session began with and lay
// every row out for it (a window change does nothing), so a terminal that fits its place again
// runs their rows together, prints a line again at each key and breaks progress bars. A server
// terminal, and an ssh login in a terminal here, is looked at for it from its start (`sizeCheck`):
// - its first output for their banner (sshCommand.js keepsFirstSize), up to BANNER_ENTERS lines
//   typed (a password, a first command: `powershell` from cmd) and BANNER_ROWS rows, however long
//   signing in takes (until 0.59 it looked for 30 s, and a password typed slowly missed it);
// - for as long as it runs, while the terminal is not at the size it began with, the rows since
//   the line typed now began for what such a server does to them (looksLaidOutElsewhere: the
//   prompt again at each key, rows run together at its width): PowerShell 7 and a banner left
//   out (-NoLogo) say nothing first.
// Found, the terminal keeps that size until it (or its login) ends, or Fit anyway.
const BANNER_ENTERS = 4;
const BANNER_ROWS = 160;
const LINE_ROWS = 200;
const CHECK_EVERY_MS = 150;

const sizeCheckFrom = (from, size, login = false) => ({ from, size, login, looked: 0, enters: 0, line: null, far: false, timer: null });

const rowsBetween = (buffer, from, to) => {
  const rows = [];
  for (let y = from; y <= to; y++) rows.push(buffer.getLine(y)?.translateToString(true) ?? '');
  return rows;
};

// The size check let go of (the session or login ended, or the size is kept now).
function dropSizeCheck(s) {
  const check = s.sizeCheck;
  if (!check) return;
  clearTimeout(check.timer);
  check.line?.dispose?.();
  // A login's start is its entry in s.logins too; a server terminal's is the check's own.
  if (!check.login) check.from?.dispose?.();
  s.sizeCheck = null;
}

// A line typed ends (Enter, Ctrl+C): what comes next is looked at from the row it was typed on.
function lineTyped(s, data) {
  const check = s.sizeCheck;
  if (!check) return;
  const ends = (data.match(/[\r\x03]/g) ?? []).length;
  if (!ends) return;
  check.enters += ends;
  check.line?.dispose?.();
  check.line = markHere(s.term);
  check.far = false;
}

// Looked at a moment after output comes (at most every CHECK_EVERY_MS).
function checkSoon(s) {
  const check = s.sizeCheck;
  if (!check || check.timer || s.fixed) return;
  check.timer = setTimeout(() => {
    check.timer = null;
    if (s.sizeCheck === check) checkOldServer(s);
  }, CHECK_EVERY_MS);
}

function checkOldServer(s) {
  const check = s.sizeCheck;
  if (!check || s.fixed) return;
  const buffer = s.term.buffer.normal;
  const to = buffer.baseY + buffer.cursorY;
  // The banner: the rows written since the last look (and the two before, which a write may have
  // left half done), while signing in and the first lines typed.
  if (check.from?.isDisposed) check.from = null;
  if (check.from && check.enters <= BANNER_ENTERS && to - check.from.line <= BANNER_ROWS) {
    const start = Math.max(check.from.line, check.from.line + check.looked - 2);
    check.looked = Math.max(check.looked, to - check.from.line);
    const said = to >= start && keepsFirstSize(rowsBetween(buffer, start, to).join('\n'));
    if (said) return keepFirstSize(s, said.why);
  }
  // What such a server does to the rows, once the terminal is not at the size it began with.
  if (s.term.cols === check.size.cols && s.term.rows === check.size.rows) return;
  const line = check.line && !check.line.isDisposed ? check.line.line : check.from?.line;
  if (line == null || check.far) return;
  if (to - line > LINE_ROWS) {
    check.far = true;
    return;
  }
  if (looksLaidOutElsewhere(rowsBetween(buffer, line, to), { cols: check.size.cols })) keepFirstSize(s, '');
}

function keepFirstSize(s, why) {
  const { size, login } = s.sizeCheck;
  dropSizeCheck(s);
  keepTerminalSize(s, { ...size, why, login });
}

/**
 * Keeps a terminal at a size (`size`: the one its server began with, else the one it has now): it
 * stops fitting its place until it ends, its login ends, or fitTerminalAgain.
 */
export function keepTerminalSize(s, size = null) {
  if (!s) return;
  const at = size ?? { cols: s.term.cols, rows: s.term.rows, why: '', login: Boolean(s.logins.at(-1) && !s.logins.at(-1).end) };
  s.fixed = { cols: at.cols, rows: at.rows, why: at.why ?? '', login: Boolean(at.login) };
  if (s.term.cols !== at.cols || s.term.rows !== at.rows) s.term.resize(at.cols, at.rows);
  changed();
}

/** A terminal kept at its size fits its place again. */
export function fitTerminalAgain(s) {
  if (!s?.fixed) return;
  s.fixed = null;
  // Fitted again by hand (or its login ended): not looked at again.
  dropSizeCheck(s);
  if (s.el && !s.el.hidden) fitSoon(s);
  changed();
}

/** A name for a terminal kept on a server (its tmux session there). */
export const keptName = () => `te-${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 8)}`;

export async function openTerminal(connId, { cwd = '', label = 'Terminal', runner = false, shell = null, task = '', keep = '', host = PANEL, key = '', name = '', restore = null, offer = null, vars = null, attach = null } = {}) {
  if (!bridge()) throw new Error('Terminals work in the desktop app.');
  const { Terminal, FitAddon, SerializeAddon } = await load();
  wire();
  // Brought back (a Terminals tab): the size its output was kept at, so it lays out as it was.
  const at = restore?.text ? { cols: restore.cols || lastSize.cols, rows: restore.rows || lastSize.rows } : lastSize;
  const term = new Terminal({
    fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--mono').trim() || 'monospace',
    fontSize: terminalFontSize(),
    lineHeight: 1.15,
    cursorBlink: true,
    scrollback: 10000,
    macOptionIsMeta: true,
    theme: themeNow(),
    minimumContrastRatio: contrastNow(),
    cols: at.cols,
    rows: at.rows,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const serialize = SerializeAddon ? new SerializeAddon() : null;
  if (serialize) term.loadAddon(serialize);
  // This computer's: the shell asked for, else the one chosen in Settings (else the default).
  const shellId = connId === 'local' ? (shell ?? getSettings().terminalShell ?? '') : '';
  // On a server, a terminal of your own is kept there (tmux, when the server has it: setting
  // terminalTmux): a reconnect or a reopen attaches to it again. Run and task terminals are not.
  const kept = connId !== 'local' && !runner && !task && getSettings().terminalTmux !== false ? keep || keptName() : '';
  if (!hostTabs.has(host)) hostTabs.set(host, EMPTY_TABS);
  const s = {
    key: /^t[a-z0-9]{1,32}$/.test(key) && !byKey(key) ? key : `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    host, id: null, connId, cwd, cwdNow: '', label, name: String(name ?? '').trim().slice(0, 60), title: '', term, fit, serialize, el: null, exited: false, code: null, starting: false, typed: '', runner, task, shellId, integrated: false, waiters: [], keep: kept, tmux: false,
    nonce: '', running: null, offer: offer ?? null, writes: 0,
    // Joining a terminal already running on the computer (another page's, a phone's): its id.
    attachTo: typeof attach === 'string' ? attach : null, attached: false,
    // `fixed`: the size kept for a server that keeps the size it began with ({ cols, rows, why,
    // login }); `sizeCheck`: the first output of a session or login still being looked at for it.
    fixed: null, sizeCheck: null,
    // A Terminals tab's terminal brought back knows the variables its shell said before (its new shell does not have them).
    vars: Object.fromEntries(cleanVars(vars).map((v) => [v.name, { ...v, remembered: true }])),
    logins: [],
  };
  // Its output from before, then a line saying where the new shell starts.
  if (restore?.text) term.write(`${restore.text}\x1b[0m\r\n\x1b[2m${restore.note || '— Restored —'}\x1b[0m\r\n`);
  // The folder the shell says it is in after each command (OSC 7, 9;9, 633): links start there.
  const windows = connId === 'local' && window.desktop?.platform === 'win32';
  const onCwd = (ident) => (data) => {
    let p = oscCwd(ident, data, { windows: windows && s.shell !== 'wsl' });
    if (p && s.shell === 'wsl' && p.startsWith('/')) p = fromWsl(p, s.distro);
    if (p && p !== s.cwdNow) {
      s.cwdNow = p;
      describe(s);
      changed();
    }
    return Boolean(p);
  };
  for (const ident of [7, 9]) term.parser.registerOscHandler(ident, onCwd(ident));
  // The server started it in tmux (remote.cjs prints OSC 7350 first): it is kept there.
  term.parser.registerOscHandler(7350, (data) => {
    if (data === 'tmux' && !s.tmux) {
      s.tmux = true;
      changed();
    }
    return true;
  });
  // 633: the folder (P;Cwd=), a command ended (D;code: what waits for it hears it), or the line
  // about to run (E;line;nonce, believed with its shell's nonce) and that it runs (C): what a
  // Terminals tab keeps, to offer a login again when it comes back.
  term.parser.registerOscHandler(633, (data) => {
    const end = commandEnded(data);
    if (end) {
      s.prompted = true;
      // A login's output ends at the prompt after it.
      const open = s.logins.at(-1);
      if (open && !open.end) open.end = markHere(term) ?? { line: term.buffer.normal.baseY + term.buffer.normal.cursorY, isDisposed: false };
      // The login ended: the terminal fits its place again.
      if (s.sizeCheck?.login) dropSizeCheck(s);
      if (s.fixed?.login) fitTerminalAgain(s);
      if (s.running) (s.running = null), changed();
      for (const w of s.waiters.splice(0)) w(end);
      return true;
    }
    // A variable the line set that holds a path (with its shell's nonce).
    const said = terminalVariable(data, s.nonce);
    if (said) {
      s.vars = withVariable(s.vars, said, { nocase: s.shell === 'powershell' });
      changed();
      return true;
    }
    const line = commandLine(data, s.nonce);
    if (line !== null || commandStarted(data)) {
      if (line !== null) {
        s.running = { command: line, at: Date.now() };
        // An ssh login (also inside a pipeline): what it prints, to the next prompt, is that server's.
        const login = loginWithin(line, { kind: s.shell === 'powershell' || s.shell === 'cmd' ? s.shell : 'posix' });
        const start = login && markHere(term);
        if (start) {
          // The size the server is told as it connects: an old Windows server keeps it.
          dropSizeCheck(s);
          s.sizeCheck = sizeCheckFrom(start, { cols: term.cols, rows: term.rows }, true);
          s.logins.push({ start, end: null, login });
          for (const old of s.logins.splice(0, Math.max(0, s.logins.length - 20))) (old.start.dispose?.(), old.end?.dispose?.());
        }
      }
      else s.running ??= { command: '', at: Date.now() };
      // Something runs now: the line it ran before it came back is not offered any more.
      s.offer = null;
      changed();
      return true;
    }
    return onCwd(633)(data);
  });
  term.onData((data) => {
    // Ctrl or Alt tapped in the keys row: the next character typed comes with it.
    if (s.armed && [...data].length === 1 && data >= ' ') {
      const { ctrl, alt, done } = s.armed;
      s.armed = null;
      data = withModifiers(data, { ctrl, alt });
      done?.();
    }
    if (s.sizeCheck) lineTyped(s, data);
    if (s.exited) {
      if (data === '\r' && !s.starting) {
        term.write('\r\n');
        start(s);
      }
      return;
    }
    if (s.id && !s.starting) bridge().input(s.id, data);
    else s.typed += data;
  });
  term.onResize(({ cols, rows }) => {
    lastSize = { cols, rows };
    if (s.id && !s.exited) bridge().resize(s.id, cols, rows);
  });
  term.onTitleChange((title) => {
    s.title = title;
    changed();
  });
  // "file:line" (compilers, stack traces) opens the file there: a click (as always). A path opens the
  // file or folder with Ctrl+click (Cmd on a Mac; a tap on a touch screen): prompts show the folder,
  // and a click into the terminal to type there must not open it. A line the screen wraps is read whole.
  term.registerLinkProvider({
    provideLinks(y, callback) {
      if (!onRef && !onPath) return callback(undefined);
      const { rows, text } = logicalRows(term.buffer.active, y - 1);
      const refs = findFileRefs(text);
      const paths = onPath ? findTerminalPaths(text, { vars: s.vars, nocase: s.shell === 'powershell' }).filter((p) => !refs.some((r) => p.from < r.to && p.to > r.from)) : [];
      const login = () => loginAt(s, rows[0].y);
      const links = [
        ...refs.map((ref) => ({ from: ref.from, to: ref.to, activate: () => (onPath ? onPath({ path: ref.path, form: formOf(ref.path), line: ref.line, column: ref.column }, s, { login: login() }) : onRef?.(ref, s)) })),
        ...paths.map((p) => ({ from: p.from, to: p.to, path: true, activate: (e) => (opensPath(e) ? onPath?.(p, s, { login: login() }) : undefined) })),
      ]
        .map((l) => ({ ...l, start: cellOf(rows, l.from), end: cellOf(rows, l.to - 1) }))
        // The links on this row (a long one goes over several).
        .filter((l) => l.start.y <= y && l.end.y >= y);
      callback(
        links.length
          ? links.map((l) => ({
              range: { start: l.start, end: l.end },
              text: text.slice(l.from, l.to),
              decorations: { underline: true, pointerCursor: true },
              activate: l.activate,
              // What opens it, said where the pointer is.
              ...(l.path && !coarse() ? { hover: () => s.el && (s.el.title = `${MOD_CLICK} to open`), leave: () => s.el && (s.el.title = '') } : {}),
            }))
          : undefined,
      );
    },
  });
  // Copy and paste as in terminals: Ctrl+Shift+C / V; Ctrl+C copies when text is
  // selected (else it interrupts), Ctrl+V pastes. Ctrl+` (or the terminal's key now) hides the panel.
  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown') return true;
    const key = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (isKeyFor(e, 'terminal')) {
      e.preventDefault();
      onToggle();
      return false;
    }
    if (onKey(e, s)) {
      e.preventDefault();
      return false;
    }
    if (mod && e.shiftKey && key === 'c') return copySelection(term), false;
    if (mod && e.shiftKey && key === 'v') return e.preventDefault(), pasteInto(term), false;
    if (mod && !e.shiftKey && !e.altKey && key === 'c' && term.hasSelection()) {
      copySelection(term);
      term.clearSelection();
      return false;
    }
    if (mod && !e.shiftKey && !e.altKey && key === 'v') return e.preventDefault(), pasteInto(term), false;
    return true;
  });
  // Text selected or let go: the keys row (touch screens) offers Copy while there is some.
  let hadSelection = false;
  term.onSelectionChange(() => {
    if (term.hasSelection() !== hadSelection) {
      hadSelection = term.hasSelection();
      changed();
    }
  });
  // Output written: what a Terminals tab keeps is saved again only after some.
  term.onWriteParsed(() => {
    s.writes += 1;
    if (s.sizeCheck) checkSoon(s);
  });
  sessions.push(s);
  setTabs(s.host, addTab(tabsOf(s.host), s.key));
  await start(s);
  return s;
}

/** Puts a session's screen in its host's container (`shown`: else hidden there), opened the first time it shows, and fits it. */
export function attach(s, container, { shown = true } = {}) {
  if (!s.el) {
    s.el = document.createElement('div');
    s.el.className = 'terminal-screen';
    s.el.dataset.key = s.key;
    // While a terminal has the focus, the window's menu shortcuts go to the shell.
    s.el.addEventListener('focusin', () => {
      bridge()?.ownKeys(true);
      lastFocused = s;
      // Clicked into one of the two side by side: that one is in use.
      if (activeTerminal(s.host) !== s && sessions.includes(s)) setTabs(s.host, useTab(tabsOf(s.host), s.key));
    });
    s.el.addEventListener('focusout', () => bridge()?.ownKeys(false));
    // Keys typed here are the shell's: the app's shortcuts (Ctrl+P, Escape…) do not see them.
    for (const type of ['keydown', 'keypress', 'keyup']) s.el.addEventListener(type, (e) => e.stopPropagation());
    wireTouch(s);
  }
  if (s.el.parentNode !== container) container.append(s.el);
  s.el.hidden = !shown;
  // Opened once it shows: xterm measures its characters then (a terminal opened hidden, as a
  // Terminals tab's coming back are, kept a width of nothing and spaced its letters out).
  if (shown && !s.opened) {
    s.opened = true;
    s.term.open(s.el);
  }
  if (shown) fitSoon(s);
}

/** Fits a session to its screen (after the layout settles). */
export function fitSoon(s) {
  requestAnimationFrame(() => {
    if (!s.el?.isConnected || !s.el.offsetWidth) return;
    try {
      // A server that keeps the size it began with: the terminal stays at it.
      if (!s.fixed) s.fit.fit();
      // Its rows drawn again: rows drawn while it was being hidden (several terminals coming back
      // at once) measured their letters as nothing and spaced them out.
      s.term.refresh(0, s.term.rows - 1);
    } catch {
      // not measurable yet
    }
  });
}

export function focusTerminal(s = activeTerminal()) {
  s?.term.focus();
}

// ---- Touch screens (0.60): a finger scrolls (and flings), two fingers pinch the text size, a
// long press selects the word under it (then the finger, still down, makes the selection longer).
// xterm's own touch handling only moved its scrollbar a little and could not select. ----
const MOVE_SLOP = 10;
const LONG_PRESS_MS = 450;

/** The screen's rectangle and one cell's size, or null while it is not laid out. */
function cellBox(s) {
  const screen = s.el?.querySelector('.xterm-screen');
  if (!screen || !s.term.cols || !s.term.rows) return null;
  const rect = screen.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return { rect, w: rect.width / s.term.cols, h: rect.height / s.term.rows };
}
/** The buffer cell under a point ({ col, row }: row counted from the buffer's top), or null. */
function cellAt(s, x, y) {
  const box = cellBox(s);
  if (!box) return null;
  const col = Math.max(0, Math.min(s.term.cols - 1, Math.floor((x - box.rect.left) / box.w)));
  const row = Math.max(0, Math.min(s.term.rows - 1, Math.floor((y - box.rect.top) / box.h)));
  return { col, row: row + s.term.buffer.active.viewportY };
}

/**
 * `lines` (+ toward the end) as a finger asks: the scrollback, or for a program on the whole
 * screen what it takes: wheel turns where the finger is when it takes the mouse (tmux, htop),
 * else the arrows (less, man, vim), as Termux does.
 */
function scrollTerminal(s, lines, at) {
  if (!lines) return;
  const term = s.term;
  if (terminalTakesMouse(s)) {
    const box = cellBox(s);
    const target = (at && document.elementFromPoint(at.x, at.y)) || s.el.querySelector('.xterm-screen');
    const h = box?.h ?? 16;
    for (let i = 0; i < Math.abs(lines); i++) {
      target?.dispatchEvent(new WheelEvent('wheel', { deltaY: Math.sign(lines) * h, deltaMode: 0, clientX: at?.x ?? 0, clientY: at?.y ?? 0, bubbles: true, cancelable: true }));
    }
  } else if (term.buffer.active.type === 'alternate') {
    if (s.id && !s.exited) term.input(keySequence(lines > 0 ? 'ArrowDown' : 'ArrowUp', { appCursor: term.modes.applicationCursorKeysMode }).repeat(Math.abs(lines)), true);
  } else term.scrollLines(lines);
}
// At the top or the end of the scrollback: a fling stops there.
const atEdge = (s, dir) => {
  const b = s.term.buffer.active;
  return b.type === 'normal' && (dir < 0 ? b.viewportY <= 0 : b.viewportY >= b.baseY);
};

/** Selects the word under a point (a long press); returns the anchor a finger then extends from. */
export function selectWordAt(s, x, y) {
  const cell = s && cellAt(s, x, y);
  if (!cell) return null;
  const text = s.term.buffer.active.getLine(cell.row)?.translateToString(false) ?? '';
  const { start, end } = wordRange(text, cell.col);
  const anchor = end > start ? { col: start, row: cell.row, len: end - start } : { col: cell.col, row: cell.row, len: 1 };
  s.term.select(anchor.col, anchor.row, anchor.len);
  return anchor;
}

function wireTouch(s) {
  const el = s.el;
  let t = null;
  let fling = 0;
  const stopFling = () => {
    cancelAnimationFrame(fling);
    fling = 0;
  };
  const spread = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  const stop = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  // Pixels the content moves (+ toward the end), as lines.
  const move = (px, at) => {
    const { lines, acc } = takeLines(t?.acc ?? 0, px, cellBox(s)?.h);
    if (t) t.acc = acc;
    scrollTerminal(s, lines, at);
    return lines;
  };
  el.addEventListener(
    'touchstart',
    (e) => {
      stopFling();
      clearTimeout(t?.timer);
      if (e.touches.length === 2) {
        t = { pinch: { spread: spread(e), from: s.term.options.fontSize, size: null } };
        return;
      }
      if (e.touches.length !== 1) return void (t = null);
      const p = e.touches[0];
      t = { x0: p.clientX, y0: p.clientY, y: p.clientY, acc: 0, scrolling: false, sideways: false, select: null, samples: [{ y: p.clientY, at: e.timeStamp }] };
      const here = t;
      here.timer = setTimeout(() => {
        if (t !== here || here.scrolling || here.sideways) return;
        here.select = selectWordAt(s, here.x0, here.y0);
        if (here.select) navigator.vibrate?.(12);
      }, LONG_PRESS_MS);
    },
    { passive: true, capture: true },
  );
  el.addEventListener(
    'touchmove',
    (e) => {
      if (!t) return;
      if (t.pinch) {
        if (e.touches.length !== 2) return;
        stop(e);
        const size = pinchTerminalFont(t.pinch.from, spread(e) / (t.pinch.spread || 1));
        if (size !== s.term.options.fontSize) {
          s.term.options.fontSize = size;
          t.pinch.size = size;
          fitSoon(s);
        }
        return;
      }
      if (e.touches.length !== 1 || t.sideways) return;
      const p = e.touches[0];
      if (t.select) {
        stop(e);
        const cell = cellAt(s, p.clientX, p.clientY);
        if (cell) {
          const r = selectionBetween(t.select, cell, s.term.cols);
          s.term.select(r.col, r.row, r.length);
        }
        return;
      }
      if (!t.scrolling) {
        const dx = p.clientX - t.x0;
        const dy = p.clientY - t.y0;
        if (Math.abs(dx) < MOVE_SLOP && Math.abs(dy) < MOVE_SLOP) return;
        clearTimeout(t.timer);
        // Sideways: not a scroll (the page's own, or nothing).
        if (Math.abs(dx) > Math.abs(dy)) return void (t.sideways = true);
        t.scrolling = true;
      }
      stop(e);
      const dy = p.clientY - t.y;
      t.y = p.clientY;
      t.samples.push({ y: p.clientY, at: e.timeStamp });
      if (t.samples.length > 12) t.samples.shift();
      move(-dy, { x: p.clientX, y: p.clientY });
    },
    { passive: false, capture: true },
  );
  const end = (e) => {
    if (!t) return;
    clearTimeout(t.timer);
    const was = t;
    if (was.pinch) {
      if (e.touches.length > 0) return;
      t = null;
      if (was.pinch.size) setTerminalFontSize(was.pinch.size);
      return;
    }
    t = null;
    if (was.select) {
      // The selection stays; the tap that would follow must not clear it.
      if (e.cancelable) e.preventDefault();
      return;
    }
    if (!was.scrolling) return;
    stop(e);
    // A fling: the scrollback goes on a while, slowing (not for programs on the whole screen).
    let v = -flingVelocity(was.samples);
    if (s.term.buffer.active.type !== 'normal' || terminalTakesMouse(s) || !v) return;
    let last = performance.now();
    let acc = was.acc;
    const frame = (now) => {
      const dt = Math.min(48, now - last);
      last = now;
      v = flingStep(v, dt);
      if (!v || atEdge(s, Math.sign(v))) return void (fling = 0);
      const r = takeLines(acc, v * dt, cellBox(s)?.h);
      acc = r.acc;
      scrollTerminal(s, r.lines);
      fling = requestAnimationFrame(frame);
    };
    fling = requestAnimationFrame(frame);
  };
  el.addEventListener('touchend', end, { passive: false, capture: true });
  el.addEventListener('touchcancel', () => {
    clearTimeout(t?.timer);
    if (t?.pinch?.size) setTerminalFontSize(t.pinch.size);
    t = null;
  }, { capture: true });
}

// ---- Text size (0.60): its own (setting terminalFontSize), for every terminal ----
/** The terminals' text size now. */
export const terminalFontSize = () => clampTerminalFont(getSettings().terminalFontSize ?? undefined);
/** Every terminal at the size Settings says (after a change elsewhere: Settings, another window). */
export function applyTerminalFont() {
  const size = terminalFontSize();
  for (const s of sessions) {
    if (s.term.options.fontSize === size) continue;
    s.term.options.fontSize = size;
    if (s.el && !s.el.hidden) fitSoon(s);
  }
}
/** Sets the terminals' text size (kept), fitting each again. */
export function setTerminalFontSize(size) {
  const next = clampTerminalFont(size);
  if (getSettings().terminalFontSize !== next) saveSettings({ terminalFontSize: next });
  applyTerminalFont();
  changed();
  return next;
}
/** One step larger (1) or smaller (-1), or the usual size (0); returns the size. */
export const terminalTextSize = (step) => setTerminalFontSize(stepTerminalFont(terminalFontSize(), step));

// ---- The keys row (0.60, ui/terminalKeys.js): keys a phone's keyboard lacks ----
/** The terminal a page element is in (its screen), or null. */
export function terminalOfElement(el) {
  const key = el?.closest?.('.terminal-screen')?.dataset.key;
  return key ? byKey(key) : null;
}
/** Sends a key ('ArrowUp', 'Escape', 'PageDown', a character…) with modifiers, as the keyboard would. */
export function sendTerminalKey(s, key, mods = {}) {
  if (!s || s.exited) return;
  const seq = keySequence(key, { ...mods, appCursor: s.term.modes.applicationCursorKeysMode });
  if (seq) s.term.input(seq, true);
}
/** Ctrl and/or Alt for the next character typed on the keyboard (`done` when it was used); null lets go. */
export function armTerminal(s, mods, done = null) {
  if (!s) return;
  s.armed = mods && (mods.ctrl || mods.alt) ? { ctrl: Boolean(mods.ctrl), alt: Boolean(mods.alt), done } : null;
}
/** Types a text as a paste would (several lines too), then Enter when asked. */
export function typeTerminalText(s, text, { enter = false } = {}) {
  if (!s || s.exited) return;
  if (text) s.term.paste(text);
  if (enter) s.term.input('\r', true);
}

/** A terminal in use (shown; while split, in place of the one in use before when it was not showing). */
export function setActiveTerminal(s) {
  if (s) setTabs(s.host, useTab(tabsOf(s.host), s.key));
}

/** A terminal shown on one side of its host ('left', 'right'), split in two. */
export function showTerminalOn(s, side) {
  if (s) setTabs(s.host, splitTab(tabsOf(s.host), s.key, side));
}

/** One terminal in a host again: `keep` (by default the panel's in use), or `host`'s in use. */
export function unsplitTerminals(keep = null, host = keep?.host ?? PANEL) {
  const k = keep ?? activeTerminal(host);
  setTabs(host, unsplit(tabsOf(host), k?.key));
}

/** A terminal's tab moved to `index` among the others. */
export function moveTerminal(s, index) {
  if (s) setTabs(s.host, moveTab(tabsOf(s.host), s.key, index));
}

/** A host's tabs set as a whole (a Terminals tab brought back: its order, the one in use, its split). */
export function setTerminalLayout(host, layout) {
  const keys = terminals(host).map((s) => s.key);
  const listed = (layout?.order ?? []).filter((k) => keys.includes(k));
  const order = [...listed, ...keys.filter((k) => !listed.includes(k))];
  const active = keys.includes(layout?.active) ? layout.active : (order[0] ?? null);
  const split = layout?.split && keys.includes(layout.split.left) && keys.includes(layout.split.right) && layout.split.left !== layout.split.right ? { left: layout.split.left, right: layout.split.right } : null;
  setTabs(host, { order, active, split });
}

/**
 * A terminal moved to another host (the panel, a Terminals tab), its shell still running; at
 * `index` there (else at the end), in use. A terminal kept for running files or tasks becomes one
 * of your own (runs open their own again).
 */
export function moveTerminalTo(s, host, index = null) {
  if (!s || !sessions.includes(s) || s.host === host) return;
  setTabs(s.host, closeTab(tabsOf(s.host), s.key));
  s.host = host;
  s.runner = false;
  s.task = '';
  if (s.el) s.el.hidden = true; // its new host shows it
  let next = addTab(tabsOf(host), s.key);
  if (index !== null) next = moveTab(next, s.key, index);
  setTabs(host, next);
}

/** The login a terminal brought back offers to run again, or none (dismissed, run). */
/** What the phone's shell said when ssh was typed (missingSsh: { line, login }), for the bar that offers Tinta's SSH. */
function noteMissingSsh(s) {
  const b = s.term.buffer.active;
  const end = b.baseY + b.cursorY;
  // Lines as typed and printed: rows the screen wrapped joined (a phone's narrow terminal wraps both).
  const rows = [];
  for (let y = Math.max(0, end - 16); y <= end; y++) {
    const line = b.getLine(y);
    if (!line) continue;
    const text = line.translateToString(!b.getLine(y + 1)?.isWrapped);
    if (line.isWrapped && rows.length) rows[rows.length - 1] += text;
    else rows.push(text);
  }
  const said = missingSsh(rows);
  if (said) setTerminalSshHint(s, said);
}
/** The bar that offers Tinta's own SSH for an ssh the shell does not have (null: gone). */
export function setTerminalSshHint(s, hint) {
  if (!s) return;
  s.sshHint = hint ?? null;
  changed();
}

export function setTerminalOffer(s, offer) {
  if (!s) return;
  s.offer = offer ?? null;
  changed();
}

/** Types `text` into a terminal's shell (as typed keys: queued while it starts). */
export function typeInTerminal(s, text) {
  if (!s || s.closed || !text) return;
  if (s.id && !s.starting && !s.exited) bridge().input(s.id, text);
  else s.typed += text;
}

/** Ends every terminal of a host (a Terminals tab closed) and forgets the host. */
export function closeHost(host) {
  if (host === PANEL) return;
  for (const s of terminals(host)) closeTerminal(s);
  hostTabs.delete(host);
  changed();
}

/** A terminal's tab named (an empty name: what it is and where, again). */
export function renameTerminal(s, name) {
  if (!s) return;
  s.name = String(name ?? '').trim().slice(0, 60);
  describe(s);
  changed();
}

/** What a terminal is called and where its shell is, for the other pages' lists (a phone using this computer). */
function describe(s) {
  if (s.id && !s.exited) bridge()?.describe?.(s.id, { name: s.name, cwd: s.cwdNow || s.cwd }).catch(() => {});
}

/** The terminals running on this computer that this page does not show (another window's, a phone's), to join. */
export async function otherTerminals() {
  if (!bridge()?.list) return [];
  try {
    const shown = new Set(sessions.map((x) => x.id).filter(Boolean));
    return (await bridge().list()).filter((t) => !t.here && !shown.has(t.id));
  } catch {
    return [];
  }
}

/** Joins a terminal running on this computer (from otherTerminals): its output and its keys here too. */
export function joinTerminal(t, { host = PANEL } = {}) {
  return openTerminal(t.connId || 'local', { attach: t.id, label: t.label || 'Terminal', name: t.name, cwd: t.cwd, host });
}

/** Ends a session's shell and removes it. */
export function closeTerminal(s) {
  const at = sessions.indexOf(s);
  if (at === -1) return;
  s.closed = true;
  for (const w of s.waiters.splice(0)) w(null);
  // One joined from elsewhere keeps running for the page it came from: this page only leaves it.
  if (s.id && !s.exited) (s.attached && bridge().detach ? bridge().detach(s.id) : bridge().close(s.id));
  // Closed for good: a terminal kept on its server (tmux) ends there too.
  if (s.keep) bridge()?.endKept?.(s.connId, s.keep).catch(() => {});
  s.term.dispose();
  s.el?.remove();
  sessions.splice(at, 1);
  if (lastFocused === s) lastFocused = null;
  bridge()?.ownKeys(false);
  setTabs(s.host, closeTab(tabsOf(s.host), s.key));
}

/**
 * Types `line` and Enter into the terminal kept for running files on `connId` (one per
 * place; `task`: one per task), opened in `cwd` the first time. `line` may be a function of
 * the shell's kind ('powershell', 'cmd', 'posix', 'wsl'), known once the shell runs, for the
 * quoting. Resolves with the session.
 */
export async function runInTerminal(connId, { cwd = '', line, label = 'Run', enter = true, task = '' }) {
  let s = sessions.find((x) => x.host === PANEL && x.runner && x.connId === connId && (x.task ?? '') === task && !x.exited && !x.closed);
  if (!s) {
    s = await openTerminal(connId, { cwd, label, runner: true, task });
    if (s.exited) return s; // it said why in its screen
  }
  setActiveTerminal(s);
  const text = typeof line === 'function' ? line(s.shell ?? 'posix') : line;
  // Without `enter`, the line is typed for the person to run (Set up… for a language server).
  const typed = enter ? `${text}\r` : text;
  if (s.id && !s.starting) bridge().input(s.id, typed);
  else s.typed += typed;
  return s;
}

/** The next end of a command in `s` ({ code }), or null (the shell ended, or `ms` passed): a new shell's first prompt too. */
export function nextEnd(s, ms = 0) {
  return new Promise((resolve) => {
    let timer = null;
    const w = (end) => {
      clearTimeout(timer);
      resolve(end);
    };
    s.waiters.push(w);
    if (ms)
      timer = setTimeout(() => {
        s.waiters.splice(s.waiters.indexOf(w), 1);
        resolve(null);
      }, ms);
  });
}

/** The text of `s`'s screen from buffer line `from` on (wrapped lines joined). */
function textFrom(s, from) {
  const buffer = s.term.buffer.normal;
  const lines = [];
  for (let i = Math.max(0, from); i < buffer.length; i++) {
    const line = buffer.getLine(i);
    if (!line) continue;
    const text = line.translateToString(true);
    if (line.isWrapped && lines.length) lines[lines.length - 1] += text;
    else lines.push(text);
  }
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  return lines.join('\n');
}

/**
 * Like runInTerminal, then waits for the command to end: { session, done }, `done` resolving to
 * { code, output } (what it printed from its line on) or null (the shell ended, or it was
 * stopped). Shells with our integration say when a command ended at each prompt; the others
 * get the line's own mark (endMark). A shell just started is waited for until its first prompt.
 */
export async function runAndWait(connId, { cwd = '', line, label = 'Run', task = '' }) {
  let s = sessions.find((x) => x.host === PANEL && x.runner && x.connId === connId && (x.task ?? '') === task && !x.exited && !x.closed);
  if (!s) {
    s = await openTerminal(connId, { cwd, label, runner: true, task });
    if (s.exited) return { session: s, done: Promise.resolve(null) };
    if (s.integrated) await nextEnd(s, 8000);
  }
  setActiveTerminal(s);
  const kind = s.shell ?? 'posix';
  const text = `${typeof line === 'function' ? line(kind) : line}${s.integrated ? '' : endMark(kind)}`;
  const buffer = s.term.buffer.normal;
  const from = buffer.baseY + buffer.cursorY;
  const done = nextEnd(s).then((end) => end && { code: end.code, output: textFrom(s, from) });
  if (s.id && !s.starting) bridge().input(s.id, `${text}\r`);
  else s.typed += `${text}\r`;
  return { session: s, done };
}

/** What to ask the model about in a terminal: its selection, else the last output (wrapped lines joined). */
export function terminalText(s = focusedTerminal(), max = 80) {
  if (!s) return '';
  if (s.term.hasSelection()) return s.term.getSelection().trim();
  const buffer = s.term.buffer.active;
  const lines = [];
  for (let i = Math.max(0, buffer.length - 600); i < buffer.length; i++) {
    const line = buffer.getLine(i);
    if (!line) continue;
    const text = line.translateToString(true);
    if (line.isWrapped && lines.length) lines[lines.length - 1] += text;
    else lines.push(text);
  }
  return outputTail(lines, max);
}

export const clearTerminal = (s = activeTerminal()) => s?.term.clear();
export const copyFromTerminal = (s = activeTerminal()) => s && copySelection(s.term);
export const pasteIntoTerminal = (s = activeTerminal()) => s && pasteInto(s.term);
export const terminalHasSelection = (s = activeTerminal()) => Boolean(s?.term.hasSelection());
/** Whether a program in the terminal takes the mouse itself (vim, htop; tmux). */
export const terminalTakesMouse = (s) => (s?.term.modes?.mouseTrackingMode ?? 'none') !== 'none';

/** A right-click's copy (the selection is let go then, as in Windows Terminal) or paste, the terminal focused. */
export function copyOrPaste(s, what) {
  if (!s) return;
  if (what === 'copy') {
    copySelection(s.term);
    s.term.clearSelection();
  } else pasteInto(s.term);
  setActiveTerminal(s);
  s.term.focus();
}

/** The colors follow the app's theme. */
export function retheme() {
  for (const s of sessions) {
    s.term.options.theme = themeNow();
    s.term.options.minimumContrastRatio = contrastNow();
  }
}
