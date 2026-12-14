// The floating file (0.65): a file in a small window that stays on top of every other one (a
// terminal, a remote desktop, a browser), to read and copy commands from while typing them
// elsewhere. The desktop app opens a window of its own (main.cjs: by the name 'tinta-float', always
// on top unless unpinned, where it was left); Chrome and Edge a Document Picture-in-Picture window.
// Either way the window is empty and of the app's origin: this module draws into it, with the
// app's styles. Read only (edits are made in Tinta, and it follows them), its lines numbered and
// colored; Ctrl+F finds, Ctrl+C with nothing selected copies the line, and the line under the
// pointer has Copy and Run (sent to Tinta's terminal: actions.sendToTerminal) buttons. One at a
// time: floating another file shows it in the same window. Not in the Android app.
import { createFloatView } from '../editor.js';
import { isAndroidApp } from '../platform.js';
import { sendAt } from '../terminalSend.js';

const NAME = 'tinta-float';
const SIZE = { width: 460, height: 620 };
let shown = null; // { win, key, float, unwatch, ... }

export const floatAvailable = () => !isAndroidApp() && (Boolean(window.desktop?.float) || 'documentPictureInPicture' in window);
/** The tab shown in the floating window, or null. */
export const floatingKey = () => (shown && !shown.win.closed ? shown.key : null);

// Stroke icons as the app draws them (ui/icons.js), as markup for a window Preact does not draw.
const ICONS = {
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  play: '<path d="M7 5v14l11-7z"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/>',
  wrap: '<path d="M4 6h16M4 12h13a3 3 0 0 1 0 6h-4"/><path d="m15 16-2 2 2 2"/><path d="M4 18h5"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M14 5h5v5"/><path d="M19 5l-8 8"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

async function openWindow() {
  if (window.desktop?.float) {
    // The main process lets one empty window by that name through just after this.
    await window.desktop.float.allow();
    return window.open('', NAME, `popup,width=${SIZE.width},height=${SIZE.height}`);
  }
  if ('documentPictureInPicture' in window) return documentPictureInPicture.window ?? (await documentPictureInPicture.requestWindow(SIZE));
  return null;
}

/** The app's look in the window: its stylesheets and what the root element says (theme, text size). */
function dress(doc, title) {
  doc.title = title;
  if (!doc.head.querySelector('meta[charset]')) {
    const meta = doc.createElement('meta');
    meta.setAttribute('charset', 'utf-8');
    doc.head.append(meta);
  }
  for (const old of doc.head.querySelectorAll('link[rel="stylesheet"], style[data-app]')) old.remove();
  for (const node of document.querySelectorAll('link[rel="stylesheet"], style')) {
    if (node.tagName === 'LINK') {
      const link = doc.createElement('link');
      link.rel = 'stylesheet';
      link.href = node.href;
      doc.head.append(link);
    } else if (!node.closest('.cm-editor')) {
      const style = doc.createElement('style');
      style.dataset.app = '';
      style.textContent = node.textContent;
      doc.head.append(style);
    }
  }
  lookOf(doc);
}
function lookOf(doc) {
  const root = doc.documentElement;
  for (const a of [...root.attributes]) if (a.name !== 'style') root.removeAttribute(a.name);
  for (const a of document.documentElement.attributes) if (a.name !== 'style') root.setAttribute(a.name, a.value);
  root.style.cssText = document.documentElement.style.cssText;
}

/**
 * Shows the tab `key` in the floating window (opened when there is none: call it from a click or
 * a key, as browsers ask). `watch(fn)` gives the file's text as it changes (fn(null): closed in
 * Tinta) and returns how to stop. `onSend(text)` runs a command in Tinta's terminal (none: no ▶),
 * `onShow()` brings the tab up in Tinta. `options`: { wrap, fontSize } and `onOptions(patch)` keeps
 * them. Returns true when it shows, false when no window could be opened.
 */
export async function floatFile({ key, name, language = '', text = '', markdown = false, dark = false, watch, onSend = null, onShow, options = {}, onOptions = () => {} }) {
  let win = shown && !shown.win.closed ? shown.win : null;
  if (!win) {
    try {
      win = await openWindow();
    } catch {
      win = null;
    }
  }
  if (!win) return false;
  if (shown) stop(shown, { keepWindow: true });
  const doc = win.document;
  dress(doc, `${name} — Tinta`);
  doc.body.className = 'float-body';
  doc.body.replaceChildren();
  const box = doc.createElement('div');
  box.className = 'float-file';
  const pinnable = Boolean(window.desktop?.float);
  box.innerHTML = `<div class="float-head">
      <span class="float-name"></span>
      <button type="button" class="float-btn" data-act="smaller" title="Smaller text" aria-label="Smaller text">${icon('minus')}</button>
      <button type="button" class="float-btn" data-act="larger" title="Larger text" aria-label="Larger text">${icon('plus')}</button>
      <button type="button" class="float-btn" data-act="wrap" title="Wrap long lines" aria-label="Wrap long lines">${icon('wrap')}</button>
      ${pinnable ? `<button type="button" class="float-btn" data-act="pin" title="On top of other windows" aria-label="On top of other windows">${icon('pin')}</button>` : ''}
      <button type="button" class="float-btn" data-act="show" title="Show it in Tinta (to edit it)" aria-label="Show it in Tinta">${icon('back')}</button>
    </div>
    <div class="float-text"></div>
    <div class="float-tools" hidden>
      <button type="button" class="float-btn float-tool" data-act="copy">${icon('copy')}<span>Copy</span></button>
      ${onSend ? `<button type="button" class="float-btn float-tool" data-act="send" title="Run it in Tinta’s terminal">${icon('play')}<span>Run</span></button>` : ''}
    </div>
    <div class="float-note" role="status" aria-live="polite"></div>`;
  doc.body.append(box);
  box.querySelector('.float-name').textContent = name;
  box.querySelector('.float-name').title = `${name}: read only here, edited in Tinta`;
  const textBox = box.querySelector('.float-text');
  const tools = box.querySelector('.float-tools');
  const note = box.querySelector('.float-note');
  let wrap = options.wrap !== false;
  const float = createFloatView(textBox, { text, name, language, dark, wrap });
  const state = { win, key, float, unwatch: null, timer: 0, closed: false, markdown, name, size: Number(options.fontSize) || 0 };
  shown = state;
  const applySize = () => (state.size ? doc.documentElement.style.setProperty('--editor-font-size', `${state.size}px`) : lookOf(doc));
  applySize();

  const pressed = (act, on) => box.querySelector(`[data-act="${act}"]`)?.setAttribute('aria-pressed', String(on));
  pressed('wrap', wrap);
  if (pinnable) window.desktop.float.state().then((s) => pressed('pin', s.onTop), () => {});

  const say = (words) => {
    note.textContent = words;
    note.classList.add('on');
    clearTimeout(state.noteTimer);
    state.noteTimer = setTimeout(() => note.classList.remove('on'), 1400);
  };
  // What the line under the pointer gives: the selection when it is on it; a Markdown block from
  // its fence line; a line's `code`; else the line, without a "$ " prompt.
  let hovered = null;
  const pick = (line) => {
    const { state: st } = float.view;
    const sel = st.selection.ranges.filter((r) => !r.empty && r.from <= line.to && r.to >= line.from);
    if (sel.length) return { text: sel.map((r) => st.sliceDoc(r.from, r.to)).join('\n'), what: 'the selection' };
    const at = sendAt(st.doc.toString(), line.from, { markdown: state.markdown });
    return at.text ? { text: at.text, what: at.block ? 'the block' : 'the line' } : null;
  };
  const place = (e) => {
    const v = float.view;
    const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
    if (pos == null) return;
    const line = v.state.doc.lineAt(pos);
    const got = pick(line);
    if (!got) return void (tools.hidden = true);
    const top = v.coordsAtPos(line.from)?.top;
    if (top == null) return;
    hovered = got;
    tools.hidden = false;
    tools.style.top = `${Math.max(0, top - box.getBoundingClientRect().top - 2)}px`;
    tools.querySelector('[data-act="copy"]').title = `Copy ${got.what}`;
  };
  textBox.addEventListener('mousemove', place);
  textBox.addEventListener('mouseleave', (e) => {
    if (!tools.contains(e.relatedTarget)) tools.hidden = true;
  });
  float.view.scrollDOM.addEventListener('scroll', () => (tools.hidden = true));

  const copy = async (words) => {
    try {
      await win.navigator.clipboard.writeText(words);
    } catch {
      await navigator.clipboard.writeText(words).catch(() => {});
    }
  };
  box.addEventListener('mousedown', (e) => {
    // The buttons leave the text's selection alone.
    if (e.target.closest('button')) e.preventDefault();
  });
  box.addEventListener('click', async (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (!act) return;
    if (act === 'copy' && hovered) {
      await copy(hovered.text);
      say(`Copied ${hovered.what}`);
    } else if (act === 'send' && hovered) {
      onSend?.(hovered.text);
      say('Sent to the terminal');
    } else if (act === 'wrap') {
      wrap = !wrap;
      float.setWrap(wrap);
      pressed('wrap', wrap);
      onOptions({ wrap });
    } else if (act === 'smaller' || act === 'larger') {
      const now = state.size || parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--editor-font-size')) || 14;
      state.size = Math.max(9, Math.min(32, now + (act === 'larger' ? 1 : -1)));
      applySize();
      float.view.requestMeasure();
      onOptions({ fontSize: state.size });
    } else if (act === 'pin') {
      const on = box.querySelector('[data-act="pin"]').getAttribute('aria-pressed') !== 'true';
      pressed('pin', await window.desktop.float.onTop(on));
    } else if (act === 'show') {
      window.desktop?.float?.showMain();
      window.focus();
      onShow?.();
    }
  });

  // The file as it changes in Tinta (a moment after typing stops).
  state.unwatch = watch?.((next) => {
    if (next == null) {
      say('Closed in Tinta: this is its text as it was');
      return;
    }
    clearTimeout(state.timer);
    state.timer = setTimeout(() => !state.closed && float.setText(next), 120);
  });
  win.addEventListener('pagehide', () => stop(state), { once: true });
  float.view.focus();
  return true;
}

function stop(state, { keepWindow = false } = {}) {
  if (state.closed) return;
  state.closed = true;
  clearTimeout(state.timer);
  clearTimeout(state.noteTimer);
  state.unwatch?.();
  try {
    state.float.destroy();
  } catch {
    // its window already went
  }
  if (!keepWindow) {
    if (shown === state) shown = null;
    try {
      if (!state.win.closed) state.win.close();
    } catch {
      // gone
    }
  }
}

/** Closes the floating window (the page going away, the file locked). */
export function closeFloat(key = null) {
  if (shown && (!key || shown.key === key)) stop(shown);
}

/** The app's theme or text size changed: the window follows. */
export function refreshFloat({ dark }) {
  if (!shown || shown.win.closed) return;
  lookOf(shown.win.document);
  if (shown.size) shown.win.document.documentElement.style.setProperty('--editor-font-size', `${shown.size}px`);
  shown.float.setDark(dark);
}
