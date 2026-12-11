// Touch screens (0.60): the keys row a terminal gets in the status bar's place, as mobile terminal
// apps have (Termux's extra keys): Esc, Tab, Ctrl and Alt (for the next key, here or typed on the
// keyboard), the arrows (held: again and again), Home, End, PgUp, PgDn, ^C; the symbols a shell
// wants; F1–F12; and tools (paste, copy, select all, saved commands, clear, the text size, the
// keyboard, a server). With text selected it offers Copy first. Its buttons never take the focus,
// so the keyboard stays up. Saved commands: TerminalCommandsDialog (setting terminalCommands).
import { html, useEffect, useReducer, useState } from '../../vendor/preact-htm.js';
import { getSettings, saveSettings } from '../settings.js';
import { cleanCommands, commandLabel, TERMINAL_SYMBOLS } from '../terminalInput.js';
import { activeTerminal, armTerminal, clearTerminal, copyFromTerminal, onTerminals, pasteIntoTerminal, sendTerminalKey, terminalFontSize, terminalHasSelection, terminalOfElement, terminalTextSize, typeTerminalText } from '../terminals.js';
import { Modal } from './components.js';
import { Key } from './editBar.js';
import { Icon } from './icons.js';
import { Menu } from './menu.js';

// The row last shown (keys, symbols or F keys), for the next time the row comes up.
let lastRow = 'keys';
const NO_MODS = { ctrl: false, alt: false };
const savedCommands = () => cleanCommands(getSettings().terminalCommands);

const ARROWS = [
  ['ArrowLeft', 'arrowLeft', 'Left'],
  ['ArrowUp', 'arrowUp', 'Up'],
  ['ArrowDown', 'arrowDown', 'Down'],
  ['ArrowRight', 'arrowRight', 'Right'],
];
const MOVES = [
  ['Home', 'Home'],
  ['End', 'End'],
  ['PageUp', 'PgUp'],
  ['PageDown', 'PgDn'],
];
const F_KEYS = Array.from({ length: 12 }, (_, i) => `F${i + 1}`);

/** The keys row for the terminal with the keys, else `host`'s in use (the panel's or a Terminals tab's). */
export function TerminalKeys({ host, actions }) {
  const [, rerender] = useReducer((x) => x + 1, 0);
  useEffect(() => onTerminals(rerender), []);
  const s = terminalOfElement(document.activeElement) ?? activeTerminal(host);
  const [row, setRow] = useState(lastRow);
  const [mods, setMods] = useState(NO_MODS);
  const [menu, setMenu] = useState(null); // { at, items, label }
  useEffect(() => {
    if (row !== 'tools') lastRow = row;
  }, [row]);
  // Ctrl or Alt held for the next character typed on the keyboard too: armed at once (a letter
  // typed right after the tap must find it), let go when the row goes or another terminal has the keys.
  const setArmed = (next) => {
    setMods(next);
    armTerminal(s, next, () => setMods(NO_MODS));
  };
  useEffect(() => {
    armTerminal(s, mods, () => setMods(NO_MODS));
    return () => armTerminal(s, null);
  }, [s]);

  const used = () => (mods.ctrl || mods.alt) && setArmed(NO_MODS);
  const send = (key, extra = {}) => () => {
    sendTerminalKey(s, key, { ...mods, ...extra });
    used();
  };
  const toggle = (name) => () => setArmed({ ...mods, [name]: !mods[name] });
  const selected = terminalHasSelection(s);
  const size = terminalFontSize();
  const above = (e) => {
    const r = e?.currentTarget?.getBoundingClientRect?.();
    return r ? { x: r.right, y: r.top - 4, right: true, above: true } : { x: innerWidth - 8, y: innerHeight - 60, right: true, above: true };
  };
  const commandItems = () => {
    const list = savedCommands();
    return [
      ...list.map((c) => ({ key: c.id, label: commandLabel(c), icon: c.enter ? 'play' : 'terminal', hint: c.enter ? 'Typed, then Enter' : 'Typed: press Enter to run it', run: () => typeTerminalText(s, c.text, { enter: c.enter }) })),
      list.length > 0 && { separator: true },
      { label: selected ? 'Save the selection as a command…' : 'Save a command…', icon: 'plus', run: () => actions.terminalCommands({ text: selected ? s?.term.getSelection().trim() : '' }) },
      list.length > 0 && { label: 'Saved commands…', icon: 'list', run: () => actions.terminalCommands() },
    ];
  };

  const other = row === 'keys' ? 'symbols' : 'keys';
  const switcher = html`<${Key} cls="edit-switch" title=${other === 'symbols' ? 'Symbols' : 'Arrows and keys'} icon=${other === 'keys' ? 'keyboard' : null} label=${other === 'symbols' ? '|~/' : null}
    onPress=${() => setRow(row === 'tools' ? lastRow : other)} />`;
  const moreKey = html`<${Key} cls="edit-switch" title=${row === 'tools' ? 'Back to the keys' : 'More: paste, copy, saved commands, text size, keyboard…'} icon="more" on=${row === 'tools'}
    onPress=${() => setRow(row === 'tools' ? lastRow : 'tools')} />`;

  const tools = [
    { label: 'Paste', icon: 'clipboard', run: () => pasteIntoTerminal(s) },
    { label: 'Copy', icon: 'copy', disabled: !selected, run: () => (copyFromTerminal(s), s?.term.clearSelection(), actions.toast('Copied.')) },
    { label: 'Select all', run: () => s?.term.selectAll() },
    { label: 'Commands', icon: 'list', run: (e) => setMenu({ at: above(e), items: commandItems(), label: 'Saved commands' }) },
    { label: 'Clear', icon: 'eraser', run: () => clearTerminal(s) },
    { label: 'F1–F12', run: () => setRow('fkeys') },
    { label: `A− ${size}`, title: 'Smaller text (or pinch the terminal)', run: () => terminalTextSize(-1) },
    { label: 'A+', title: 'Larger text (or spread two fingers on the terminal)', run: () => terminalTextSize(1) },
    { label: 'Keyboard', icon: 'keyboard', title: 'Show or hide the keyboard', run: () => actions.terminalKeyboard(s) },
    { label: 'Server…', icon: 'server', title: 'Connect to a server over SSH: a terminal there, its files in Folders', run: () => actions.connectTerminalServer(s) },
  ];

  return html`<div class="edit-bar terminal-keys" role="toolbar" aria-label="Terminal keys" data-row=${selected ? 'selection' : row}>
    ${switcher}
    <div class="edit-row" key=${selected ? 'selection' : row} onPointerDown=${(e) => e.target === e.currentTarget && e.preventDefault()}>
      ${selected &&
      html`<${Key} cls="edit-tool tk-primary" icon="copy" label="Copy" onPress=${() => (copyFromTerminal(s), s?.term.clearSelection(), actions.toast('Copied.'))} />
        <${Key} cls="edit-tool" icon="clipboard" label="Paste" onPress=${() => (s?.term.clearSelection(), pasteIntoTerminal(s))} />
        <${Key} cls="edit-tool" label="Select all" onPress=${() => s?.term.selectAll()} />
        <${Key} cls="edit-tool" icon="list" label="Save as a command" onPress=${() => actions.terminalCommands({ text: s?.term.getSelection().trim() })} />
        <${Key} cls="edit-tool" icon="x" label="Done" onPress=${() => s?.term.clearSelection()} />`}
      ${!selected &&
      row === 'keys' &&
      html`<${Key} label="Esc" title="Escape" onPress=${send('Escape')} />
        <${Key} label="Tab" title="Tab (completes names in a shell)" onPress=${send('Tab')} />
        <${Key} label="Ctrl" title="Ctrl: the next key or letter comes with it (Ctrl, then c: stop the program)" on=${mods.ctrl} onPress=${toggle('ctrl')} />
        <${Key} label="Alt" title="Alt: the next key or letter comes with it" on=${mods.alt} onPress=${toggle('alt')} />
        ${ARROWS.map(([key, icon, title]) => html`<${Key} key=${key} icon=${icon} title=${title} repeat onPress=${send(key)} />`)}
        <${Key} label="^C" title="Ctrl+C: stop the program running" onPress=${() => (sendTerminalKey(s, 'c', { ctrl: true }), setArmed(NO_MODS))} />
        ${MOVES.map(([key, label]) => html`<${Key} key=${key} label=${label} title=${label} repeat=${key.startsWith('Page')} onPress=${send(key)} />`)}
        <${Key} label="^D" title="Ctrl+D: end the input (logs out of a shell)" onPress=${() => (sendTerminalKey(s, 'd', { ctrl: true }), setArmed(NO_MODS))} />
        <${Key} label="^Z" title="Ctrl+Z: suspend the program" onPress=${() => (sendTerminalKey(s, 'z', { ctrl: true }), setArmed(NO_MODS))} />`}
      ${!selected && row === 'symbols' && TERMINAL_SYMBOLS.map((ch) => html`<${Key} key=${ch} cls="edit-symbol" label=${ch} title=${`Type ${ch}`} onPress=${send(ch)} />`)}
      ${!selected && row === 'fkeys' && F_KEYS.map((k) => html`<${Key} key=${k} label=${k} title=${k} onPress=${send(k)} />`)}
      ${!selected && row === 'tools' && tools.map((t) => html`<${Key} key=${t.label} cls="edit-tool" icon=${t.icon} label=${t.label} title=${t.title} disabled=${t.disabled} onPress=${t.run} />`)}
    </div>
    ${moreKey}
    ${menu && html`<${Menu} items=${menu.items} at=${menu.at} label=${menu.label} onClose=${() => setMenu(null)} />`}
  </div>`;
}

/**
 * Saved commands (setting terminalCommands): a name, the command (several lines too) and whether
 * Enter goes after it; the keys row's Commands types them. `text`: a command to start the form with.
 */
export function TerminalCommandsDialog({ text = '', actions, onClose }) {
  const [list, setList] = useState(savedCommands);
  const [form, setForm] = useState({ id: '', name: '', text, enter: false });
  const write = (next) => {
    const clean = cleanCommands(next);
    saveSettings({ terminalCommands: clean });
    setList(clean);
  };
  const save = (e) => {
    e.preventDefault();
    if (!form.text.trim()) return actions.toast('Type the command first.');
    const entry = { id: form.id || `c${Date.now().toString(36)}`, name: form.name, text: form.text, enter: form.enter };
    write(form.id ? list.map((c) => (c.id === form.id ? entry : c)) : [...list, entry]);
    setForm({ id: '', name: '', text: '', enter: false });
    actions.toast(form.id ? 'Saved.' : 'Saved: Commands in the terminal keys row (⋯) types it.');
  };
  const field = (name) => (e) => setForm((f) => ({ ...f, [name]: e.currentTarget.type === 'checkbox' ? e.currentTarget.checked : e.currentTarget.value }));
  return html`<${Modal} title="Saved terminal commands" onClose=${onClose}
    footer=${html`<span class="spacer" /><button type="button" class="btn" onClick=${onClose}>Close</button>
      <button type="submit" form="terminal-command" class="btn primary"><${Icon} name=${form.id ? 'save' : 'plus'} size=${15} />${form.id ? 'Save the changes' : 'Save the command'}</button>`}>
    <form id="terminal-command" class="fields" onSubmit=${save}>
      <label class="field"><span class="field-label">Command</span>
        <textarea class="terminal-command-text" rows="3" spellcheck=${false} autocapitalize="off" autocomplete="off" value=${form.text} autofocus
          placeholder="docker compose logs -f --tail 100" onInput=${field('text')} /></label>
      <label class="field"><span class="field-label">Name (optional)</span>
        <input value=${form.name} maxLength="60" spellcheck=${false} placeholder="Follow the logs" onInput=${field('name')} /></label>
      <label class="terminal-session-check"><input type="checkbox" checked=${form.enter} onChange=${field('enter')} /><span>Press Enter after it (runs it at once)</span></label>
    </form>
    ${list.length > 0 &&
    html`<ul class="saved-compares terminal-commands">
      ${list.map(
        (c) => html`<li key=${c.id} class="saved-compare">
          <${Icon} name=${c.enter ? 'play' : 'terminal'} size=${15} />
          <button type="button" class="saved-compare-open" title="Change it" onClick=${() => setForm({ id: c.id, name: c.name, text: c.text, enter: c.enter })}>
            <span class="saved-compare-name">${commandLabel(c)}</span>${c.name && html`<code class="muted small">${c.text.split('\n')[0]}</code>`}
          </button>
          <button type="button" class="icon-btn sm" aria-label=${`Remove ${commandLabel(c)}`} title="Remove it" onClick=${() => write(list.filter((x) => x.id !== c.id))}><${Icon} name="trash" size=${15} /></button>
        </li>`,
      )}
    </ul>`}
    <p class="muted small">Kept on this device. A command with several lines is typed as a paste.</p>
  </${Modal}>`;
}
