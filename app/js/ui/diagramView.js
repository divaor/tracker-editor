// A draw.io diagram shown as a diagram: in its tab, in the editor's place (app.js's diagramShown;
// the text editor is hidden meanwhile, as for documents), and read-only in the folders view's
// preview. The editor is draw.io's own (app/vendor/drawio/, scripts/drawio.mjs) in a frame
// sandboxed without allow-same-origin: an opaque origin, so a diagram's content (labels may be
// HTML) can never reach the app's storage, settings or window.desktop, and its page's CSP keeps it
// offline. The two talk through draw.io's embed protocol (drawio.js: toFrame / fromFrame): the tab's
// text goes in with `load`; each change comes back with `autosave` and becomes the tab's text
// (`onText`, as typing does: the tab is unsaved until Ctrl+S); draw.io passes Ctrl+S and Ctrl+P on
// (`onCommand`). Its undo and redo are its own.
import { html, useEffect, useRef, useState } from '../../vendor/preact-htm.js';
import { decodeExport, diagramLang, diagramState, editorUrl, EXPORTS, exportKind, FRAME_ALLOW, FRAME_COMMANDS, FRAME_SANDBOX, fromFrame, loadMessage, toFrame } from '../drawio.js';
import { isAndroidApp } from '../platform.js';
import { getSettings, resolvedTheme } from '../settings.js';
import { Icon } from './icons.js';

let available = null;
/**
 * Whether this build has the diagram editor (app/vendor/drawio/, fetched by scripts/drawio.mjs at
 * build time): its version.json ({ tag, commit, files, bytes }), else null.
 */
export function diagramEditor() {
  available ??= fetch('vendor/drawio/version.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => (v && typeof v.tag === 'string' ? v : null))
    .catch(() => null);
  return available;
}

const EXPORT_WAIT = 60000;

/**
 * `text`: the tab's text (an empty one shows an empty diagram). `readOnly`: shown, not edited
 * (draw.io's lightbox). `onText(xml)`: a change made in the diagram. `onCommand(id)`: an app
 * command asked for from inside the frame (sync, quick-open). `onAsText()`: show the text instead.
 * `onReady(api | null)`: { export(kind) → { text } | { bytes } } while the diagram is loaded.
 * `compact`: the folders view's preview.
 */
export function DiagramView({ name, text, readOnly = false, dark = false, lang = 'en', compact = false, onText, onCommand, onAsText, onReady }) {
  const frame = useRef(null);
  // What the frame shows now: the text loaded, or the last change it sent.
  const shown = useRef(null);
  const latest = useRef(text);
  latest.current = text;
  const pending = useRef(new Map());
  // opening (draw.io loads) | waiting (it is up, nothing shown: the text is no diagram) | ready
  const [status, setStatus] = useState('opening');
  const [problem, setProblem] = useState(() => diagramState(text));
  const src = editorUrl({ dark, lang, readOnly });
  const callbacks = useRef({});
  callbacks.current = { onText, onCommand, onReady };

  const post = (message) => frame.current?.contentWindow?.postMessage(message, '*');
  const load = (value) => {
    shown.current = value;
    post(loadMessage(value, { title: name, readOnly }));
  };

  useEffect(() => {
    // The diagram takes the keys when it first shows (not when a change elsewhere loads it again).
    let focused = false;
    const onMessage = (e) => {
      // Only this frame's messages, and only the protocol's (drawio.js checks each one).
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const msg = fromFrame(e.data);
      if (!msg) return;
      if (msg.event === 'init') {
        const state = diagramState(latest.current);
        setProblem(state);
        setStatus('waiting');
        if (state.kind === 'diagram' || state.kind === 'blank') load(latest.current);
        return;
      }
      if (msg.event === 'load') {
        setStatus('ready');
        callbacks.current.onReady?.(api);
        if (!focused && !compact && !readOnly) frame.current?.focus();
        focused = true;
        return;
      }
      if ((msg.event === 'autosave' || msg.event === 'save') && !readOnly && msg.xml !== undefined) {
        if (msg.xml !== shown.current) {
          shown.current = msg.xml;
          callbacks.current.onText?.(msg.xml);
        }
        if (msg.event === 'save') callbacks.current.onCommand?.('sync');
        return;
      }
      if (msg.event === 'shortcut') return callbacks.current.onCommand?.(FRAME_COMMANDS[msg.command]);
      if (msg.event === 'export') {
        const kind = exportKind(msg.format);
        const wait = pending.current.get(kind);
        if (!wait) return;
        pending.current.delete(kind);
        clearTimeout(wait.timer);
        const out = decodeExport(msg.data);
        out ? wait.resolve(out) : wait.reject(new Error('draw.io gave no picture.'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      for (const wait of pending.current.values()) {
        clearTimeout(wait.timer);
        wait.reject(new Error('The diagram was closed.'));
      }
      pending.current.clear();
      callbacks.current.onReady?.(null);
    };
  }, [src]);

  // A new frame (the theme or the language changed): it loads again.
  useEffect(() => setStatus('opening'), [src]);

  // The text changed elsewhere (reloaded from disk, edited as text, synced): the diagram shows it.
  useEffect(() => {
    if (status === 'opening' || text === shown.current) return;
    const state = diagramState(text);
    setProblem(state);
    if (state.kind === 'diagram' || state.kind === 'blank') load(text);
  }, [text, status]);

  const api = {
    /** An export of the diagram as draw.io makes it: 'svg' → { text }, 'png' → { bytes }. */
    export(kind) {
      const { format, theme } = EXPORTS[kind];
      return new Promise((resolve, reject) => {
        if (pending.current.has(kind)) return reject(new Error('An export is being made already.'));
        const timer = setTimeout(() => {
          pending.current.delete(kind);
          reject(new Error('draw.io did not answer.'));
        }, EXPORT_WAIT);
        pending.current.set(kind, { resolve, reject, timer });
        // Light, whatever the app's theme: the picture goes into documents and pages.
        post(toFrame('export', { format, theme, spinKey: 'export' }));
      });
    },
  };

  const notice = problem.kind === 'other' || problem.kind === 'broken';
  return html`<div class="diagram-view ${compact ? 'compact' : ''}">
    <iframe ref=${frame} key=${src} class="diagram-frame" src=${src} title=${`${name}: draw.io diagram`} sandbox=${FRAME_SANDBOX} allow=${FRAME_ALLOW}
      referrerpolicy="no-referrer" hidden=${notice} />
    ${status !== 'ready' && !notice && html`<div class="diagram-message waiting"><p class="muted">Opening ${name}…</p></div>`}
    ${notice &&
    html`<div class="diagram-message">
      <${Icon} name="alert" size=${compact ? 24 : 32} />
      <p>${problem.kind === 'other' ? `${name} is not a draw.io diagram: it has no <mxfile> or <mxGraphModel>.` : `${name} cannot be read as a diagram: line ${problem.problem.line}: ${problem.problem.message}`}</p>
      ${onAsText && html`<button type="button" class="btn sm" onClick=${() => onAsText(problem.problem?.line)}><${Icon} name="file" size=${15} />Show it as text</button>`}
    </div>`}
  </div>`;
}

/**
 * The folders view's preview of a diagram: shown read-only, or `fallback` (its text) where this
 * build has no diagram editor and in the Android app.
 */
export function DiagramPeek({ name, text, fallback }) {
  const [here, setHere] = useState(() => (isAndroidApp() ? false : null));
  useEffect(() => {
    if (here === null) diagramEditor().then((v) => setHere(Boolean(v)));
  }, []);
  if (here === false) return fallback;
  if (here === null) return html`<div class="diagram-message"><p class="muted">Opening ${name}…</p></div>`;
  const s = getSettings();
  return html`<${DiagramView} name=${name} text=${text} readOnly compact dark=${resolvedTheme(s.theme) === 'dark'} lang=${diagramLang(s.diagramLanguage, navigator.language)} />`;
}
