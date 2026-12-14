import { html, useEffect, useLayoutEffect, useReducer, useRef, useState } from '../../vendor/preact-htm.js';
import { getSettings, saveSettings } from '../settings.js';
import { server, servers } from '../servers.js';
import { loginLabel, serverDraftOf } from '../sshCommand.js';
import { dropIndex, rightClickDoes, rightClickPastes, tabName } from '../terminalTabs.js';
import {
  activeTerminal,
  attach,
  joinTerminal,
  otherTerminals,
  clearTerminal,
  closeTerminal,
  copyFromTerminal,
  copyOrPaste,
  fitSoon,
  fitTerminalAgain,
  focusTerminal,
  keepTerminalSize,
  localShells,
  moveTerminal,
  moveTerminalTo,
  onTerminals,
  PANEL,
  pasteIntoTerminal,
  renameTerminal,
  setActiveTerminal,
  setTerminalOffer,
  setTerminalSshHint,
  showTerminalOn,
  splitTerminals,
  terminalFolder,
  terminalHasSelection,
  terminalTakesMouse,
  terminals,
  terminalShown,
  unsplitTerminals,
} from '../terminals.js';
import { connDetail, connIcon, connLabel, hasShell, KINDS } from '../where.js';
import { Icon } from './icons.js';
import { Menu, MenuButton } from './menu.js';
import { Splitter } from './splitter.js';

const baseName = (p) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
// What a terminal tab's drag carries: its key, and whether it came from the tab strip or a
// side's head (kept here too, since a drag's data cannot be read before the drop). Strips of other
// hosts take it too (the panel's onto a Terminals tab's, and back).
const TERMINAL_DRAG = 'text/x-terminal';
let dragging = null; // { key, from: 'tab' | 'half', host }
// Touch screens do not drag tabs (a press scrolls the strip); phones have no room for two.
const touchScreen = () => matchMedia('(pointer: coarse)').matches;
const roomForTwo = () => !matchMedia('(max-width: 640px)').matches;

/** Saved sessions as menu items (each opens a Terminals tab with its terminals). */
export function savedSessionItems(actions, { heading = true } = {}) {
  const saved = actions.savedTerminalSessions?.() ?? [];
  if (!saved.length) return [];
  return [
    ...(heading ? [{ heading: true, key: 'h-saved', label: 'Saved sessions' }] : []),
    ...saved.slice(0, 10).map((s) => ({ key: `saved-${s.id}`, label: s.name, icon: 'terminal', hint: actions.terminalSessionText(s), run: () => actions.openSavedTerminalSession(s.id) })),
    ...(saved.length > 10 ? [{ key: 'saved-all', label: 'All saved sessions…', icon: 'list', run: () => actions.showSavedTerminalSessions() }] : []),
  ];
}

/** The menu's last section: the last session's terminals and the recent ones, to open again. */
function againItems(actions) {
  const { last, lastText, recent, label } = actions.terminalChoices();
  if (!last.length && !recent.length) return [];
  return [
    { separator: true },
    ...(last.length ? [{ key: 'again-last', label: 'Reopen the last session', icon: 'history', hint: lastText, run: () => actions.reopenTerminals(last) }] : []),
    ...(recent.length ? [{ heading: true, key: 'h-recent', label: 'Recent' }] : []),
    ...recent.map((e, i) => {
      const { label: name, where, detail } = label(e);
      return { key: `recent-${i}`, label: `${name} · ${where}`, icon: e.connId === 'local' ? 'disk' : 'server', hint: detail, run: () => actions.reopenTerminals([e]) };
    }),
  ];
}

/**
 * Terminals to bring back (no file open, an empty panel): the ones running while the panel is
 * hidden, the last session (the terminals open when the app last went away, or before they were
 * all closed), the recent ones and the sessions saved by name; nothing when there is none of them.
 */
export function TerminalAgain({ actions, showRunning = false, title = '' }) {
  const { running, last, lastText, recent, label } = actions.terminalChoices();
  const saved = actions.savedTerminalSessions?.() ?? [];
  if (!(showRunning && running) && !last.length && !recent.length && !saved.length) return null;
  return html`<div class="terminal-again">
    ${title && html`<h2>${title}</h2>`}
    <div class="terminal-again-actions">
      ${showRunning && running > 0 && html`<button type="button" class="btn primary sm" title="Ctrl+\`" onClick=${actions.showTerminals}><${Icon} name="terminal" size=${15} />Show the terminal (${running} running)</button>`}
      ${last.length > 0 && html`<button type="button" class="btn sm" title=${last.map((e) => `${label(e).label} · ${label(e).where} · ${label(e).detail}`).join('\n')} onClick=${() => actions.reopenTerminals(last)}><${Icon} name="history" size=${15} />Reopen the last session</button>
        <span class="muted small terminal-again-summary">${lastText}</span>`}
    </div>
    ${saved.length > 0 &&
    html`<div class="terminal-again-recent" role="group" aria-label="Saved terminal sessions">
      <span class="muted small">Saved sessions</span>
      ${saved.slice(0, 6).map(
        (s) => html`<button type="button" key=${s.id} class="btn sm terminal-again-one" title=${`Opens a Terminals tab: ${actions.terminalSessionText(s)}`} onClick=${() => actions.openSavedTerminalSession(s.id)}>
          <${Icon} name="terminal" size=${14} /><span class="terminal-again-name">${s.name}</span><span class="muted">${s.terminals.length}</span>
        </button>`,
      )}
      ${saved.length > 6 && html`<button type="button" class="btn ghost sm" onClick=${() => actions.showSavedTerminalSessions()}>All ${saved.length}…</button>`}
    </div>`}
    ${recent.length > 0 &&
    html`<div class="terminal-again-recent" role="group" aria-label="Recent terminals">
      <span class="muted small">Recent</span>
      ${recent.map((e, i) => {
        const { label: name, where, detail } = label(e);
        return html`<button type="button" key=${i} class="btn sm terminal-again-one" title=${`${where} · ${detail}`} onClick=${() => actions.reopenTerminals([e])}>
          <${Icon} name=${e.connId === 'local' ? 'disk' : 'server'} size=${14} /><span class="terminal-again-name">${name}</span><span class="muted">${where}</span>
        </button>`;
      })}
    </div>`}
  </div>`;
}

/** The name being typed for a tab: Enter (or leaving it) keeps it, Escape goes back. */
export function TabNameField({ initial, onDone, onCancel, label = 'The terminal’s name', className = 'terminal-tab-input' }) {
  const input = useRef(null);
  const settled = useRef(false);
  useLayoutEffect(() => {
    input.current.focus();
    input.current.select();
  }, []);
  const finish = (keep) => {
    if (settled.current) return;
    settled.current = true;
    keep ? onDone(input.current.value) : onCancel();
  };
  return html`<input ref=${input} class=${className} defaultValue=${initial} aria-label=${label} spellcheck=${false} maxLength="60"
    onKeyDown=${(e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    }}
    onBlur=${() => finish(true)} />`;
}

/**
 * A terminal brought back that was running a login (ssh typed into a shell here): it says so and
 * offers to run it again, or to keep that server as one of the app's connections (its terminal is
 * then kept in tmux there); × forgets it.
 */
function OfferBar({ s, actions }) {
  const offer = s.offer;
  const draft = serverDraftOf(offer);
  return html`<div class="terminal-offer" role="status">
    <${Icon} name="history" size=${14} />
    <span class="terminal-offer-text">Was running <code title=${offer.line}>${offer.line}</code></span>
    <span class="terminal-offer-actions">
      <button type="button" class="btn sm primary" title=${`Types it into this terminal: ${offer.line}`} onClick=${() => actions.runTerminalOffer(s)}><${Icon} name="play" size=${13} />Run it again</button>
      ${draft && html`<button type="button" class="btn sm ghost" title=${`A connection to ${loginLabel(offer)}: its files in Folders, its terminals kept in tmux there`} onClick=${() => actions.saveLoginAsServer(s, offer)}><${Icon} name="server" size=${13} />Save as a server connection…</button>`}
      <button type="button" class="icon-btn xs" aria-label="Dismiss" title="Dismiss" onClick=${() => (setTerminalOffer(s, null), focusTerminal(s))}><${Icon} name="x" size=${13} /></button>
    </span>
  </div>`;
}

// No ssh command here (the phone's shell never has one; terminals.js sshHint): Tinta's own SSH connects instead, the
// server it named saved as a connection (its files in Folders too) and a terminal opened on it.
function SshHint({ s, actions }) {
  const { login } = s.sshHint;
  const gone = () => (setTerminalSshHint(s, null), focusTerminal(s));
  const connect = () => (setTerminalSshHint(s, null), actions.connectTerminalServer(s, login));
  return html`<div class="terminal-offer terminal-ssh-hint" role="status">
    <${Icon} name="server" size=${14} />
    <span class="terminal-offer-text">${window.desktop?.platform === 'android' ? 'This phone has' : 'There is'} no <code>ssh</code> command${window.desktop?.platform === 'android' ? '' : ' here'}, but Tinta connects over SSH itself${login ? html`: <strong>${loginLabel(login)}</strong>` : ''}. Its terminal opens here, and its files show in Folders.</span>
    <span class="terminal-offer-actions">
      <button type="button" class="btn sm primary" onClick=${connect}><${Icon} name="server" size=${13} />${login ? 'Connect' : 'Connect to a server…'}</button>
      <button type="button" class="icon-btn xs" aria-label="Dismiss" title="Dismiss" onClick=${gone}><${Icon} name="x" size=${13} /></button>
    </span>
  </div>`;
}

// A terminal kept at the size its server began with (an old Windows server: terminals.js).
function SizeNote({ s }) {
  const f = s.fixed;
  return html`<div class="terminal-offer terminal-size-note" role="status">
    <${Icon} name="info" size=${14} />
    <span class="terminal-offer-text">${f.why ? `${f.why} keeps` : 'The server keeps'} the size it began with, so this terminal stays at <strong>${f.cols} × ${f.rows}</strong>${f.login ? ' until you sign out' : ''}. To use the whole width, sign in again with the terminal as wide as you want it.</span>
    <span class="terminal-offer-actions">
      <button type="button" class="btn sm ghost" title="Fit the terminal to its place again (the server may not follow)" onClick=${() => (fitTerminalAgain(s), focusTerminal(s))}><${Icon} name="fullscreen" size=${13} />Fit anyway</button>
    </span>
  </div>`;
}

// The size items of a terminal's menus: kept by hand (a server Tinta does not recognize) or fitted again.
const sizeItems = (s) =>
  s.fixed
    ? [{ label: 'Fit the terminal again', icon: 'fullscreen', hint: `Kept at ${s.fixed.cols} × ${s.fixed.rows} for its server`, run: () => fitTerminalAgain(s) }]
    : s.connId !== 'local' || (s.logins?.at(-1) && !s.logins.at(-1).end)
      ? [{ label: 'Keep this size (old Windows servers)', icon: 'lock', hint: 'For a server that keeps the size it began with: rows run together after the terminal changes size', run: () => keepTerminalSize(s) }]
      : [];

/**
 * Terminals with a strip of tabs over their screens, in a host (terminals.js): the panel's, or a
 * Terminals tab's (ui/terminalsTab.js). Tabs can be renamed (double-click), dragged along the
 * strip (or onto another host's strip), and dragged onto the left or right half of the screens to
 * show two side by side; a side's head dragged back onto the tabs (or Unsplit) shows one again.
 * `lead`: what goes before the strip; `tools`: the buttons after it; `empty`: what shows with no
 * terminal (`busy`: a line instead, while its terminals open). Renders the head and the screens
 * with no wrapper (the panel's and the tab's layouts).
 */
export function TerminalDeck({ host = PANEL, settings, actions, lead = null, tools = null, empty = null, busy = '' }) {
  const [, rerender] = useReducer((x) => x + 1, 0);
  useEffect(() => onTerminals(rerender), []);
  const screens = useRef(null);
  const halves = { left: useRef(null), right: useRef(null) };
  const strip = useRef(null);
  const [menu, setMenu] = useState(null); // { at, items, label }
  const [renaming, setRenaming] = useState(null); // key
  const [dropAt, setDropAt] = useState(null); // index in the strip
  const [zone, setZone] = useState(null); // 'left' | 'right' while a tab is held over the screens
  const [ratio, setRatio] = useState(() => getSettings().terminalSplit || 0.5);
  const [shells, setShells] = useState([]); // this computer's ({ id, label, kind }), for New terminal
  // The Android app's Linux (installed: one of the shells; not yet: offered to install).
  const [linux, setLinux] = useState(null);
  useEffect(() => {
    const look = () => {
      localShells().then(setShells);
      window.desktop?.linux?.status().then(setLinux, () => {});
    };
    look();
    window.addEventListener('linux:changed', look);
    return () => window.removeEventListener('linux:changed', look);
  }, []);
  // Terminals running on this computer that this page does not show (this window's from a phone,
  // a phone's from here): New terminal offers to join them.
  const [others, setOthers] = useState([]);
  useEffect(() => {
    if (!window.desktop?.terminal?.list) return undefined;
    let soon = null;
    const look = () => otherTerminals().then(setOthers);
    look();
    const timer = setInterval(look, 8000);
    const off = onTerminals(() => {
      clearTimeout(soon);
      soon = setTimeout(look, 400);
    });
    return () => (clearInterval(timer), clearTimeout(soon), off());
  }, []);
  const list = terminals(host);
  const current = activeTerminal(host);
  // A phone shows one terminal at a time, whatever the split.
  const split = roomForTwo() ? splitTerminals(host) : null;
  const sideOf = (s) => (split ? (split.left === s ? 'left' : split.right === s ? 'right' : null) : null);
  const byKey = (key) => list.find((s) => s.key === key) ?? null;
  const touch = touchScreen();
  const two = list.length > 1 && roomForTwo();

  // Each session's screen lives in a side's container; the ones not shown are hidden.
  useLayoutEffect(() => {
    for (const s of list) {
      const side = split ? sideOf(s) : s === current ? 'left' : null;
      attach(s, halves[side === 'right' ? 'right' : 'left'].current, { shown: Boolean(side) });
    }
    if (current) focusTerminal(current);
  }, [current?.key, list.length, split?.left?.key, split?.right?.key]);
  useEffect(() => {
    const observer = new ResizeObserver(() => terminals(host).forEach((s) => terminalShown(s) && fitSoon(s)));
    observer.observe(halves.left.current);
    observer.observe(halves.right.current);
    return () => {
      observer.disconnect();
      // Hidden while a terminal had the keys: the menu's shortcuts are the window's again.
      window.desktop?.terminal?.ownKeys(false);
    };
  }, []);
  // Rename from the command palette: the tab in use of the host named (the panel's unless said).
  useEffect(() => {
    const start = (e) => (e.detail?.host ?? PANEL) === host && activeTerminal(host) && setRenaming(activeTerminal(host).key);
    window.addEventListener('terminal:rename', start);
    return () => window.removeEventListener('terminal:rename', start);
  }, []);
  useEffect(() => {
    const end = () => ((dragging = null), setDropAt(null), setZone(null));
    window.addEventListener('dragend', end);
    return () => window.removeEventListener('dragend', end);
  }, []);

  // Connections with a shell: SSH servers, Docker containers, WSL distributions.
  const sftp = servers().filter(hasShell);
  const open = (connId, cwd = '', opts = {}) => actions.openTerminal(connId, cwd, { ...opts, host });
  const here = () => open('local', actions.localTerminalDir());
  // This computer's shells (the one chosen in Settings first), then the servers'.
  const chosen = shells.find((sh) => sh.id === settings.terminalShell) ?? shells[0];
  const newItems = () => [
    ...(shells.length > 1
      ? [
          { heading: true, label: `${KINDS.disk.label} · ${actions.localTerminalDir() || 'your home folder'}`, key: 'h-here' },
          ...[chosen, ...shells.filter((sh) => sh !== chosen)].map((sh) => ({ key: `sh-${sh.id}`, label: sh.label, icon: 'disk', hint: sh === chosen ? 'The usual one (Settings)' : undefined, run: () => open('local', actions.localTerminalDir(), { shell: sh.id }) })),
        ]
      : [{ label: KINDS.disk.label, icon: 'disk', hint: actions.localTerminalDir() || 'Your home folder', run: here }]),
    linux?.available && !linux.installed && {
      key: 'linux',
      label: 'Linux (Alpine)…',
      icon: 'terminal',
      hint: 'A Linux system in the app: about 4 MB to download, then apk add python3 py3-pip git…',
      run: () => actions.installLinux(),
    },
    window.desktop?.terminal?.admin && {
      key: 'admin',
      label: 'As administrator',
      icon: 'shield',
      hint: window.desktop.platform === 'win32' ? 'Windows’ own sudo or gsudo here, else an elevated window (UAC)' : 'sudo -s: it asks for your password here',
      run: () => actions.adminTerminal(actions.localTerminalDir(), { host }),
    },
    { separator: true },
    ...sftp.map((c) => ({ label: connLabel(c), hint: connDetail(c), icon: connIcon(c), run: () => open(c.id) })),
    { label: sftp.length ? 'Connect to a new server…' : 'Connect to a server…', icon: 'plus', hint: 'SSH: a terminal there, its files in Folders', run: () => actions.connectTerminalServer(current, null, { host }) },
    ...(host === PANEL ? [{ separator: true }, { key: 'tabs-new', label: 'Open a Terminals tab', icon: 'terminal', hint: 'Full size, several terminals; it comes back as it was (Ctrl+Shift+`)', run: () => actions.openTerminalsTab() }] : []),
    ...(others.length
      ? [
          { separator: true },
          { heading: true, label: 'Running here: join it', key: 'h-others' },
          ...others.map((t) => ({
            key: `join-${t.id}`,
            label: t.name || t.label || 'Terminal',
            icon: 'terminal',
            hint: [t.cwd, t.by === 'this computer' ? 'Opened on this computer' : `Opened from ${t.by}`, t.watchers ? `${t.watchers} showing it` : 'Nobody is showing it'].filter(Boolean).join(' · '),
            run: () => joinTerminal(t, { host }),
          })),
        ]
      : []),
    ...(savedSessionItems(actions).length ? [{ separator: true }, ...savedSessionItems(actions)] : []),
    ...(host === PANEL ? againItems(actions) : []),
  ];
  // This computer's terminals by their shell when there is a choice of them; servers' by name.
  const place = (s) => (s.connId === 'local' ? (shells.length > 1 && s.profileLabel ? s.profileLabel : KINDS.disk.label) : connLabel(server(s.connId)));
  // The folder it is in now (what the shell said after its last command).
  const folderOf = (s) => (terminalFolder(s) ? baseName(terminalFolder(s)) : '');
  const nameOf = (s) => (s.task && !s.name ? `${s.label} · ${folderOf(s)}` : tabName({ name: s.name, runner: s.runner, place: place(s), folder: folderOf(s) }));
  const titleOf = (s) =>
    [
      s.name ? `${nameOf(s)}: ${tabName({ runner: s.runner, place: place(s), folder: folderOf(s) })}` : nameOf(s),
      terminalFolder(s),
      s.profileLabel && s.connId === 'local' ? s.profileLabel : '',
      s.tmux ? 'Kept on the server (tmux): a reconnect or Reopen takes it up again; × ends it there' : '',
      s.running?.command ? `Running: ${s.running.command}` : '',
      s.title,
    ]
      .filter(Boolean)
      .join('\n');
  const rename = (s) => setRenaming(s.key);

  // ---- Dragging tabs: along the strip (their order; from another host too), onto a half of the screens (split) ----
  const startDrag = (e, s, from) => {
    dragging = { key: s.key, from, host };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(TERMINAL_DRAG, s.key);
  };
  const overStrip = (e) => {
    if (!dragging) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const tabs = [...strip.current.querySelectorAll('.terminal-tab')];
    const middles = tabs.map((t) => {
      const r = t.getBoundingClientRect();
      return r.left + r.width / 2;
    });
    const at = dropIndex(middles, e.clientX, dragging.host === host ? list.findIndex((s) => s.key === dragging.key) : -1);
    if (at !== dropAt) setDropAt(at);
  };
  const dropOnStrip = (e) => {
    e.preventDefault();
    const d = dragging;
    const at = dropAt;
    dragging = null;
    setDropAt(null);
    if (!d) return;
    // From another host's strip: it comes here, its shell still running.
    if (d.host !== host) {
      const s = terminals(d.host).find((x) => x.key === d.key);
      if (s) moveTerminalTo(s, host, at ?? list.length);
      return;
    }
    const s = byKey(d.key);
    if (!s) return;
    moveTerminal(s, at ?? list.length);
    // A side's head brought back to the tabs: one terminal again, that one.
    if (d.from === 'half') unsplitTerminals(s);
  };
  const overScreens = (e) => {
    if (!dragging || dragging.host !== host || !two) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const r = screens.current.getBoundingClientRect();
    const side = e.clientX < r.left + r.width / 2 ? 'left' : 'right';
    if (side !== zone) setZone(side);
  };
  const dropOnScreens = (e) => {
    e.preventDefault();
    const d = dragging;
    const side = zone;
    dragging = null;
    setZone(null);
    const s = d && byKey(d.key);
    if (s && side) showTerminalOn(s, side);
  };

  const tabMenu = (s) => {
    const side = sideOf(s);
    return [
      { label: 'Rename…', icon: 'edit', hint: 'Or double-click the tab', run: () => rename(s) },
      two && side !== 'left' && { label: 'Show on the left', icon: 'panes', run: () => showTerminalOn(s, 'left') },
      two && side !== 'right' && { label: 'Show on the right', icon: 'panes', run: () => showTerminalOn(s, 'right') },
      split && { label: 'One terminal again (this one)', icon: 'terminal', run: () => unsplitTerminals(s) },
      { separator: true },
      list.indexOf(s) > 0 && { label: 'Move left', icon: 'arrowLeft', run: () => moveTerminal(s, list.indexOf(s) - 1) },
      list.indexOf(s) < list.length - 1 && { label: 'Move right', icon: 'arrowRight', run: () => moveTerminal(s, list.indexOf(s) + 1) },
      // To a Terminals tab (a new one, or one open), or back to the panel: its shell keeps running.
      ...(actions.terminalMoveItems?.(s) ?? []),
      ...sizeItems(s),
      ...(actions.serverTintaItems?.(s) ?? []),
      { separator: true },
      { label: 'Close (ends the shell)', icon: 'x', danger: true, run: () => closeTerminal(s) },
      list.length > 1 && { label: 'Close the others', icon: 'x', run: () => list.filter((x) => x !== s).forEach(closeTerminal) },
    ];
  };
  // A right-click on a terminal's screen copies the selection or pastes (setting terminalRightClick;
  // by default on Windows, as its console and Windows Terminal do), else shows its menu: the
  // capture handlers keep the click from xterm (no word selected on a Mac) and from a program that
  // takes the mouse only when it is the tmux the terminal is kept in.
  const screenOf = (e) => (e.target.closest?.('.terminal-offer') ? null : byKey(e.target.closest?.('.terminal-screen')?.dataset.key));
  const rightClick = (e) => {
    const s = screenOf(e);
    if (!s || s.exited) return 'menu';
    return rightClickDoes({
      pastes: rightClickPastes(settings.terminalRightClick, window.desktop?.platform),
      shift: e.shiftKey,
      touch: touch || e.sourceCapabilities?.firesTouchEvents === true,
      selected: terminalHasSelection(s),
      appMouse: terminalTakesMouse(s),
      tmux: s.tmux,
    });
  };
  const screenMenu = (s) => [
    { label: 'Copy (Ctrl+Shift+C)', icon: 'copy', disabled: !terminalHasSelection(s), run: () => copyFromTerminal(s) },
    { label: 'Paste (Ctrl+Shift+V)', icon: 'clipboard', run: () => pasteIntoTerminal(s) },
    { label: 'Ask the model about the error', icon: 'sparkle', run: () => (setActiveTerminal(s), actions.explainTerminalError(s)) },
    { label: 'Clear', icon: 'eraser', run: () => clearTerminal(s) },
    ...sizeItems(s),
    ...(actions.serverTintaItems?.(s) ?? []),
    { separator: true },
    { label: 'Rename…', icon: 'edit', run: () => rename(s) },
    split && { label: 'One terminal again (this one)', icon: 'terminal', run: () => unsplitTerminals(s) },
    ...(actions.terminalMoveItems?.(s) ?? []),
    { separator: true },
    { label: 'Close this terminal', icon: 'x', danger: true, run: () => closeTerminal(s) },
  ];

  const tab = (s, i) => {
    const side = sideOf(s);
    return html`${dropAt === i && html`<span class="terminal-tab-drop" key=${`drop${i}`} aria-hidden="true" />`}
      <div key=${s.key} data-key=${s.key} role="tab" aria-selected=${s === current} draggable=${!touch && renaming !== s.key}
        class="terminal-tab ${s.connId === 'local' ? 'kind-disk' : 'kind-remote'} ${s === current ? 'active' : ''} ${side ? `on-${side}` : ''} ${s.exited ? 'exited' : ''} ${dragging?.key === s.key ? 'dragging' : ''}"
        title=${titleOf(s)}
        onDragStart=${(e) => startDrag(e, s, 'tab')}
        onContextMenu=${(e) => (e.preventDefault(), setMenu({ at: { x: e.clientX, y: e.clientY }, items: tabMenu(s), label: nameOf(s) }))}>
        ${renaming === s.key
          ? html`<span class="terminal-tab-name editing"><span class="conn-dot ${s.exited ? 'state-disconnected' : 'state-connected'}" />
              <${TabNameField} initial=${s.name || nameOf(s)} onDone=${(name) => (renameTerminal(s, name === nameOf(s) && !s.name ? '' : name), setRenaming(null), focusTerminal(s))} onCancel=${() => (setRenaming(null), focusTerminal(s))} /></span>`
          : html`<button type="button" class="terminal-tab-name" onClick=${() => setActiveTerminal(s)} onDblClick=${() => rename(s)}>
              <span class="conn-dot ${s.exited ? 'state-disconnected' : 'state-connected'}" />${side && html`<span class="terminal-side" title=${`Shown on the ${side}`}>${side === 'left' ? '◧' : '◨'}</span>`}<span class="terminal-tab-text">${nameOf(s)}</span>
              ${s.offer && html`<span class="terminal-tab-offer" title=${`Was running: ${s.offer.line}`}><${Icon} name="history" size=${11} /></span>`}
            </button>`}
        ${touch && s === current && html`<button type="button" class="icon-btn xs" aria-label=${`More for ${nameOf(s)}`} title="More" onClick=${(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ at: { x: r.left, y: r.bottom + 4 }, items: tabMenu(s), label: nameOf(s) });
        }}><${Icon} name="more" size=${13} /></button>`}
        <button type="button" class="icon-btn xs" aria-label=${`Close ${nameOf(s)}`} title="Close (ends the shell)" onClick=${() => closeTerminal(s)}><${Icon} name="x" size=${13} /></button>
      </div>`;
  };
  // While split: each side's head (its name, dragged back onto the tabs to show it alone).
  const halfHead = (side) => {
    const s = split?.[side];
    if (!s) return null;
    return html`<div class="terminal-half-head ${s === current ? 'active' : ''} ${s.connId === 'local' ? 'kind-disk' : 'kind-remote'}" draggable=${!touch}
      title="Drag onto the tabs to show it alone, or onto the other side to swap" onDragStart=${(e) => startDrag(e, s, 'half')}>
      <${Icon} name="grip" size=${12} class="grip" />
      <button type="button" class="terminal-half-name" onClick=${() => (setActiveTerminal(s), focusTerminal(s))}>${nameOf(s)}</button>
      <span class="spacer" />
      <button type="button" class="icon-btn xs" aria-label=${`Show only ${nameOf(s)}`} title="Show only this one" onClick=${() => unsplitTerminals(s)}><${Icon} name="fullscreen" size=${12} /></button>
    </div>`;
  };
  // The login a side's terminal brought back offers to run again.
  const offerOn = (side) => {
    const s = split ? split[side] : side === 'left' ? current : null;
    if (!s) return null;
    return html`${s.fixed && html`<${SizeNote} key=${`size-${s.key}`} s=${s} />`}${s.sshHint && html`<${SshHint} key=${`ssh-${s.key}`} s=${s} actions=${actions} />`}${s.offer && html`<${OfferBar} key=${s.key} s=${s} actions=${actions} />`}`;
  };
  const startRatio = useRef(ratio);
  const ratioNow = useRef(ratio);
  ratioNow.current = ratio;

  return html`<div class="terminal-head">
      ${lead}
      <div class="terminal-tabs ${dropAt !== null ? 'dropping' : ''}" role="tablist" aria-label="Terminals" ref=${strip}
        onDragOver=${overStrip} onDragLeave=${(e) => !strip.current.contains(e.relatedTarget) && setDropAt(null)} onDrop=${dropOnStrip}>
        ${list.map(tab)}
        ${dropAt === list.length && html`<span class="terminal-tab-drop" aria-hidden="true" />`}
      </div>
      <${MenuButton} label="New terminal" icon="plus" items=${newItems} />
      <span class="spacer" />
      ${split
        ? html`<button type="button" class="icon-btn sm" aria-label="One terminal again" title="One terminal again (the one in use)" onClick=${() => unsplitTerminals(null, host)}><${Icon} name="terminal" size=${15} /></button>`
        : two && html`<button type="button" class="icon-btn sm" aria-label="Two side by side" title="Two side by side: this one and the next (or drag a tab onto a side)" onClick=${() => showTerminalOn(current, 'left')}><${Icon} name="panes" size=${15} /></button>`}
      <button type="button" class="icon-btn sm" aria-label="Ask about the error" title="Ask the model about the error: the selection, or the last output (with the code it points to)" disabled=${!current} onClick=${() => actions.explainTerminalError(current)}><${Icon} name="sparkle" size=${15} /></button>
      <button type="button" class="icon-btn sm" aria-label="Clear" title="Clear the screen" disabled=${!current} onClick=${() => (clearTerminal(current), focusTerminal(current))}><${Icon} name="eraser" size=${15} /></button>
      ${tools}
    </div>
    <div class="terminal-screens ${split ? 'split' : ''}" ref=${screens} style=${{ '--terminal-split': `${(ratio * 100).toFixed(1)}%` }}
      onDragOver=${overScreens} onDragLeave=${(e) => !screens.current.contains(e.relatedTarget) && setZone(null)} onDrop=${dropOnScreens}
      onMouseDownCapture=${(e) => e.button === 2 && rightClick(e) !== 'menu' && e.stopPropagation()}
      onMouseUpCapture=${(e) => e.button === 2 && rightClick(e) !== 'menu' && e.stopPropagation()}
      onContextMenuCapture=${(e) => {
        const what = rightClick(e);
        if (what === 'menu') return;
        e.preventDefault();
        e.stopPropagation();
        copyOrPaste(screenOf(e), what);
      }}
      onContextMenu=${(e) => {
        const s = byKey(e.target.closest?.('.terminal-screen')?.dataset.key) ?? current;
        if (!s || e.target.closest?.('.terminal-offer')) return;
        e.preventDefault();
        setMenu({ at: { x: e.clientX, y: e.clientY }, items: screenMenu(s), label: nameOf(s) });
      }}>
      <div class="terminal-half left ${split && split.left === current ? 'active' : ''}">
        ${halfHead('left')}
        ${offerOn('left')}
        <div class="terminal-half-body" ref=${halves.left} />
      </div>
      ${split &&
      html`<${Splitter} orientation="vertical" label="Resize the two terminals" className="terminal-split"
        onStart=${() => (startRatio.current = ratio)}
        onMove=${(d) => setRatio(Math.min(0.85, Math.max(0.15, startRatio.current + d / Math.max(1, screens.current.clientWidth))))}
        onEnd=${() => saveSettings({ terminalSplit: Number(ratioNow.current.toFixed(3)) })}
        onReset=${() => (setRatio(0.5), saveSettings({ terminalSplit: 0 }))} />`}
      <div class="terminal-half right ${split && split.right === current ? 'active' : ''}" hidden=${!split}>
        ${halfHead('right')}
        ${offerOn('right')}
        <div class="terminal-half-body" ref=${halves.right} />
      </div>
      ${zone &&
      html`<div class="terminal-drop-zones" aria-hidden="true">
        <div class="terminal-drop-zone ${zone === 'left' ? 'on' : ''}"><span>On the left</span></div>
        <div class="terminal-drop-zone ${zone === 'right' ? 'on' : ''}"><span>On the right</span></div>
      </div>`}
      ${!list.length && busy && html`<div class="terminal-empty"><p class="muted">${busy}</p></div>`}
      ${!list.length &&
      !busy &&
      html`<div class="terminal-empty">
        ${empty}
        <p>A terminal on ${KINDS.disk.label.toLowerCase()}, on a server (signed in like its files), or in a Docker container or a WSL distribution.</p>
        <div class="terminal-empty-servers">
          <button type="button" class="btn sm" onClick=${here}><${Icon} name="disk" size=${15} />${KINDS.disk.label}</button>
          ${sftp.map((c) => html`<button type="button" key=${c.id} class="btn sm" title=${connDetail(c)} onClick=${() => open(c.id)}><${Icon} name=${connIcon(c)} size=${15} />${connLabel(c)}</button>`)}
          ${!sftp.length && html`<button type="button" class="btn sm" onClick=${() => actions.editServer()}><${Icon} name="server" size=${15} />Connect to a server…</button>`}
        </div>
        <p class="muted small">SFTP (SSH) servers, Docker containers and WSL distributions have terminals (FTP servers do not). “Open a terminal here” in Folders opens one in that folder; F5 runs the open file in one.</p>
      </div>`}
    </div>
    ${menu && html`<${Menu} at=${menu.at} label=${menu.label} items=${menu.items} onClose=${() => (setMenu(null), focusTerminal(current))} />`}`;
}

/**
 * The terminal panel under the editor (desktop, Android): shells on this computer and on servers,
 * one tab each (TerminalDeck). Hiding it keeps them running; closing a tab ends its shell.
 */
export function TerminalPanel({ settings, actions, onHide, side = 'bottom' }) {
  const panel = useRef(null);
  const right = side === 'right';
  // The panel's height under the file (dragged at its top edge), or its width beside it (at its
  // left edge; 0 = 40% of the window), kept in the settings.
  const height = Math.max(120, settings.terminalHeight || 280);
  const width = settings.terminalWidth > 0 ? Math.max(240, settings.terminalWidth) : null;
  const resize = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const start = right ? panel.current.offsetWidth : panel.current.offsetHeight;
    let next = start;
    document.body.classList.add(right ? 'resizing-x' : 'resizing-y');
    const move = (ev) => {
      if (right) {
        next = Math.round(Math.max(240, Math.min(innerWidth * 0.75, start + startX - ev.clientX)));
        panel.current.style.width = `${next}px`;
      } else {
        next = Math.round(Math.max(120, Math.min(innerHeight * 0.75, start + startY - ev.clientY)));
        panel.current.style.height = `${next}px`;
      }
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      document.body.classList.remove('resizing-x', 'resizing-y');
      saveSettings(right ? { terminalWidth: next } : { terminalHeight: next });
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };
  // ⋯: a Terminals tab (this terminal there, or a new one), the saved sessions, the last session.
  const moreItems = () => {
    const s = activeTerminal();
    const { last, lastText } = actions.terminalChoices();
    return [
      right
        ? { label: 'Put it under the file', icon: 'chevronDown', run: () => actions.terminalSide(null) }
        : { label: 'Put it on the right of the file', icon: 'columns', hint: 'The file and the command line side by side', run: () => actions.terminalSide('right') },
      { label: 'Open a Terminals tab', icon: 'terminal', hint: 'Full size, several terminals; it comes back as it was (Ctrl+Shift+`)', run: () => actions.openTerminalsTab() },
      s && { label: 'Move this terminal to a Terminals tab', icon: 'arrowRight', hint: 'Its shell keeps running', run: () => actions.openTerminalsTab({ move: s }) },
      { separator: true },
      ...savedSessionItems(actions),
      { label: 'Saved sessions…', icon: 'list', run: () => actions.showSavedTerminalSessions() },
      last.length > 0 && { label: 'Reopen the last session', icon: 'history', hint: lastText, run: () => actions.reopenTerminals(last) },
    ];
  };
  return html`<section class="terminal-panel ${right ? 'right' : ''}" ref=${panel} style=${right ? (width ? { width: `${width}px` } : undefined) : { height: `${height}px` }} aria-label="Terminal">
    <div class="terminal-resize" role="separator" aria-orientation=${right ? 'vertical' : 'horizontal'} aria-label="Resize the terminal"
      onPointerDown=${resize} onDblClick=${() => saveSettings(right ? { terminalWidth: 0 } : { terminalHeight: 280 })} />
    <${TerminalDeck} host=${PANEL} settings=${settings} actions=${actions}
      lead=${html`<${Icon} name="terminal" size=${15} />`}
      empty=${html`<${TerminalAgain} actions=${actions} />`}
      tools=${html`<button type="button" class="btn ghost sm terminal-tasks" title="Tasks (Ctrl+Shift+B): the project's npm scripts, Makefile targets, pyproject and Composer scripts" onClick=${() => actions.showTasks()}><${Icon} name="play" size=${14} /><span class="hide-narrow">Tasks</span></button>
        <${MenuButton} label="More: Terminals tabs, saved sessions" icon="more" items=${moreItems} />
        <button type="button" class="icon-btn sm" aria-label="Hide the terminal" title="Hide (Ctrl+\`); the shells keep running" onClick=${onHide}><${Icon} name=${right ? 'chevronRight' : 'chevronDown'} size=${16} /></button>`} />
  </section>`;
}
