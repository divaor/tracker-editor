import { html, useEffect, useMemo, useRef, useState } from '../../vendor/preact-htm.js';
import { renderMarkdown } from '../markdown.js';
import { jsonProblem, parseDelimited } from '../previews.js';
import { getReaderState, startReading, stopReading, toggleReading } from '../reader.js';
import { toggleChecklistItem } from '../tracker-model.js';
import { toast } from './components.js';
import { useFullScreen } from './fullScreen.js';
import { pageSource, readAlong } from './readAlong.js';
import { ReadAloudBar, useReader } from './readAloud.js';
import { Icon } from './icons.js';
import { Zoomable, showPicture } from './zoomable.js';
import { svgSize } from '../zoomView.js';

const MAX_CHILDREN = 200; // children shown at first in a tree node; "Show more" adds more
const MAX_ROWS = 2000;

// The text a moment after typing stops, so previews don't re-render on every key.
function useSettled(text) {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    const t = setTimeout(() => setShown(text), 250);
    return () => clearTimeout(t);
  }, [text]);
  return [shown, setShown];
}

function Problem({ message, line, column, onGoTo }) {
  return html`<div class="notice error preview-problem">
    <${Icon} name="alert" size=${16} /><span>${message}${line ? ` (line ${line}, column ${column})` : ''}</span>
    ${line && onGoTo && html`<button type="button" class="btn sm" onClick=${() => onGoTo(line, column)}>Show in the text</button>`}
  </div>`;
}

/** Rendered Markdown. Ticking a box edits the text; a picture (not a link's) shows large, zooming. */
function MarkdownPreview({ text, onToggle }) {
  const [shown, setShown] = useSettled(text);
  const onClick = (e) => {
    const pic = e.target.closest?.('img');
    if (pic && !pic.closest('a') && pic.naturalWidth > 0) {
      e.preventDefault();
      showPicture({ src: pic.currentSrc || pic.src, alt: pic.alt });
      return;
    }
    const box = e.target.closest?.('input.md-check');
    if (!box) return;
    e.preventDefault();
    // Read-only (a file in the folders view): the box stays as it is.
    if (!onToggle) return;
    const index = [...e.currentTarget.querySelectorAll('input.md-check')].indexOf(box);
    const next = toggleChecklistItem(text, index);
    setShown(next);
    onToggle(next);
  };
  return html`<div class="markdown preview-body" onClick=${onClick} dangerouslySetInnerHTML=${{ __html: renderMarkdown(shown) }} />`;
}

/** The page as a browser shows it, in a sandbox: its scripts, forms and links stay off (unless `run` turns its scripts on). */
function HtmlPreview({ text, name, run, onBrowser }) {
  const [shown] = useSettled(text);
  if (run?.on && run.serve) return html`<${ServedPage} text=${text} name=${name} serve=${run.serve} onBrowser=${onBrowser} />`;
  return html`<div class="preview-frame-wrap">
    <p class="preview-note muted small"><${Icon} name="eye" size=${14} />Scripts and links are off in the preview.</p>
    <iframe class="preview-frame" sandbox="" srcdoc=${shown} title=${name} referrerpolicy="no-referrer" />
  </div>`;
}

// What a page shown with its scripts may do in its frame. Never allow-top-navigation: it cannot
// take the app's window elsewhere. allow-same-origin is its own origin (http://127.0.0.1:<port>,
// the preview server), not the app's, so its modules, fetch() and storage work and the app stays
// out of its reach. Popups and links elsewhere open in the browser (main.cjs).
const SCRIPTS_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads';

/**
 * Run scripts: the page served by the desktop app on 127.0.0.1 (electron/previewServer.cjs), as a
 * web server would. A file here (`serve.path`) comes from its site's folder, with what is typed
 * in place of the saved text; anything else (`serve.key`: a note, a tracker document, a file on a
 * server) as one page. The frame loads again as the text settles and when another file of the
 * site changes; browser pages reload themselves.
 */
function ServedPage({ text, name, serve, onBrowser }) {
  const bridge = window.desktop.preview;
  const [shown] = useSettled(text);
  const [page, setPage] = useState(null); // { url, site }
  const [error, setError] = useState('');
  const frame = useRef(null);
  const now = useRef({ page: null });
  now.current.page = page;
  const reload = () => {
    if (frame.current && now.current.page) frame.current.src = now.current.page.url;
  };
  useEffect(() => {
    let live = true;
    (serve.path ? bridge.text(serve.path, shown).then(() => now.current.page ?? bridge.url(serve.path)) : bridge.note(serve.key, name, shown)).then(
      (next) => {
        if (!live) return;
        setError('');
        if (now.current.page?.url === next.url) reload();
        else setPage(next);
      },
      (err) => live && setError(String(err?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')),
    );
    return () => (live = false);
  }, [shown]);
  // Leaving: the file is served as saved again; a note's page goes.
  useEffect(() => () => (serve.path ? bridge.text(serve.path, null) : bridge.note(serve.key, name, null)).catch(() => {}), []);
  // Another file of its site changed (saved here or elsewhere), or a link out of it opened in the
  // browser (`back`: the frame was refused the other site): the page again.
  useEffect(() => bridge.onChanged?.(({ site, files, back }) => now.current.page?.site === site && (back || files.some((f) => f !== serve.path)) && reload()), []);
  return html`<div class="preview-frame-wrap served">
    <p class="preview-note muted small">
      <${Icon} name="play" size=${14} /><span>Scripts run, served from this computer.</span>
      <button type="button" class="btn ghost sm" title="Load the page again" onClick=${reload} disabled=${!page}><${Icon} name="rotate" size=${14} /><span class="label">Reload</span></button>
      ${onBrowser && html`<button type="button" class="btn ghost sm" title="Open it in your browser (Run): it reloads there as you save" onClick=${onBrowser}><${Icon} name="external" size=${14} /><span class="label">In the browser</span></button>`}
    </p>
    ${error
      ? html`<div class="notice error preview-problem"><${Icon} name="alert" size=${16} /><span>${error}</span></div>`
      : page && html`<iframe class="preview-frame" ref=${frame} src=${page.url} sandbox=${SCRIPTS_SANDBOX} title=${name} referrerpolicy="no-referrer" />`}
  </div>`;
}

/**
 * The SVG as a picture that zooms (ui/zoomable.js): its size from its text (one with only a
 * viewBox has none an <img> knows), drawn sharp at every zoom; zoom and place stay as it is typed.
 */
function SvgPreview({ text, name, compact, autoFocus }) {
  const [shown] = useSettled(text);
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(shown)}`, [shown]);
  const size = useMemo(() => svgSize(shown), [shown]);
  return html`<div class="preview-image"><${Zoomable} src=${src} alt=${name} size=${size} kind="vector" compact=${compact} autoFocus=${autoFocus} /></div>`;
}

// ---- Trees (JSON, XML) ---------------------------------------------------------------

function MoreButton({ shown, total, onMore }) {
  return shown < total && html`<button type="button" class="btn link tree-more" onClick=${onMore}>Show ${Math.min(MAX_CHILDREN, total - shown)} more of ${total - shown}</button>`;
}

/** A collapsible branch whose children are only built while it is open. */
function Branch({ label, summary, depth, openDepth, children }) {
  const [open, setOpen] = useState(depth < openDepth);
  return html`<div class="tree-branch">
    <button type="button" class="tree-toggle" aria-expanded=${open} onClick=${() => setOpen(!open)}>
      <${Icon} name="chevronDown" size=${13} class=${open ? '' : 'collapsed'} />${label}<span class="tree-summary">${summary}</span>
    </button>
    ${open && html`<div class="tree-children">${children()}</div>`}
  </div>`;
}

function JsonValue({ value }) {
  if (value === null) return html`<span class="j-null">null</span>`;
  if (typeof value === 'string') return html`<span class="j-string">"${value}"</span>`;
  return html`<span class=${`j-${typeof value}`}>${String(value)}</span>`;
}

function JsonNode({ name, value, depth, openDepth }) {
  const [limit, setLimit] = useState(MAX_CHILDREN);
  const key = name !== undefined && html`<span class="j-key">${name}</span><span class="j-colon">: </span>`;
  if (value === null || typeof value !== 'object') return html`<div class="tree-leaf">${key}<${JsonValue} value=${value} /></div>`;
  const entries = Array.isArray(value) ? value.map((v, i) => [i, v]) : Object.entries(value);
  const summary = Array.isArray(value) ? `[ ${entries.length} item${entries.length === 1 ? '' : 's'} ]` : `{ ${entries.length} key${entries.length === 1 ? '' : 's'} }`;
  return html`<${Branch} label=${key} summary=${summary} depth=${depth} openDepth=${openDepth}>${() => html`
    ${entries.slice(0, limit).map(([k, v]) => html`<${JsonNode} key=${k} name=${k} value=${v} depth=${depth + 1} openDepth=${openDepth} />`)}
    <${MoreButton} shown=${Math.min(limit, entries.length)} total=${entries.length} onMore=${() => setLimit(limit + MAX_CHILDREN)} />
  `}<//>`;
}

function TreeToolbar({ onDepth }) {
  return html`<div class="tree-toolbar">
    <button type="button" class="btn ghost sm" onClick=${() => onDepth(Infinity)}>Expand all</button>
    <button type="button" class="btn ghost sm" onClick=${() => onDepth(1)}>Collapse all</button>
  </div>`;
}

function JsonPreview({ text, onGoTo }) {
  const [shown] = useSettled(text);
  const [openDepth, setOpenDepth] = useState(2);
  const [version, setVersion] = useState(0);
  const parsed = useMemo(() => {
    try {
      return { value: JSON.parse(shown) };
    } catch (error) {
      return { error: jsonProblem(shown) ?? { message: error.message } };
    }
  }, [shown]);
  if (parsed.error) return html`<div class="preview-body"><${Problem} message=${`Not valid JSON: ${parsed.error.message}`} line=${parsed.error.line} column=${parsed.error.column} onGoTo=${onGoTo} /></div>`;
  const setDepth = (d) => {
    setOpenDepth(d);
    setVersion(version + 1);
  };
  return html`<div class="preview-body tree">
    <${TreeToolbar} onDepth=${setDepth} />
    <${JsonNode} key=${version} value=${parsed.value} depth=${0} openDepth=${openDepth} />
  </div>`;
}

function XmlNode({ node, depth, openDepth }) {
  const [limit, setLimit] = useState(MAX_CHILDREN);
  if (node.nodeType === 3 || node.nodeType === 4) return html`<div class="tree-leaf x-text">${node.nodeValue.trim()}</div>`;
  if (node.nodeType === 8) return html`<div class="tree-leaf x-comment">${`<!-- ${node.nodeValue.trim()} -->`}</div>`;
  if (node.nodeType === 7) return html`<div class="tree-leaf x-comment">${`<?${node.nodeName} ${node.nodeValue}?>`}</div>`;
  const attrs = [...node.attributes].map((a) => html` <span class="x-attr">${a.name}</span>=<span class="x-value">"${a.value}"</span>`);
  const kids = [...node.childNodes].filter((c) => (c.nodeType === 3 || c.nodeType === 4 ? c.nodeValue.trim() : [1, 7, 8].includes(c.nodeType)));
  const open = html`<span class="x-tag">${'<'}${node.nodeName}</span>${attrs}<span class="x-tag">${kids.length ? '>' : ' />'}</span>`;
  if (!kids.length) return html`<div class="tree-leaf">${open}</div>`;
  // A single bit of text stays on the same line: <name>text</name>.
  if (kids.length === 1 && kids[0].nodeType !== 1 && kids[0].nodeValue.length < 120) {
    return html`<div class="tree-leaf">${open}<span class="x-text">${kids[0].nodeValue.trim()}</span><span class="x-tag">${`</${node.nodeName}>`}</span></div>`;
  }
  const elements = kids.filter((c) => c.nodeType === 1).length;
  return html`<${Branch} label=${open} summary=${`${elements || kids.length} ${elements ? 'element' : 'item'}${(elements || kids.length) === 1 ? '' : 's'}`} depth=${depth} openDepth=${openDepth}>${() => html`
    ${kids.slice(0, limit).map((c, i) => html`<${XmlNode} key=${i} node=${c} depth=${depth + 1} openDepth=${openDepth} />`)}
    <${MoreButton} shown=${Math.min(limit, kids.length)} total=${kids.length} onMore=${() => setLimit(limit + MAX_CHILDREN)} />
  `}<//>`;
}

function XmlPreview({ text }) {
  const [shown] = useSettled(text);
  const [openDepth, setOpenDepth] = useState(3);
  const [version, setVersion] = useState(0);
  const doc = useMemo(() => new DOMParser().parseFromString(shown, 'application/xml'), [shown]);
  const error = doc.querySelector('parsererror');
  if (error) return html`<div class="preview-body"><${Problem} message=${`Not valid XML: ${error.textContent.split('\n').filter(Boolean).slice(0, 2).join(' ')}`} /></div>`;
  const setDepth = (d) => {
    setOpenDepth(d);
    setVersion(version + 1);
  };
  return html`<div class="preview-body tree">
    <${TreeToolbar} onDepth=${setDepth} />
    <${XmlNode} key=${version} node=${doc.documentElement} depth=${0} openDepth=${openDepth} />
  </div>`;
}

function TablePreview({ text, delimiter }) {
  const [shown] = useSettled(text);
  const rows = useMemo(() => parseDelimited(shown, delimiter).filter((r) => r.length > 1 || r[0] !== ''), [shown, delimiter]);
  if (!rows.length) return html`<div class="preview-body muted">No rows yet.</div>`;
  const [head, ...body] = rows;
  return html`<div class="preview-table-wrap">
    <table class="preview-table">
      <thead><tr><th class="row-no">#</th>${head.map((c, i) => html`<th key=${i}>${c}</th>`)}</tr></thead>
      <tbody>${body.slice(0, MAX_ROWS).map((r, i) => html`<tr key=${i}><td class="row-no">${i + 1}</td>${r.map((c, j) => html`<td key=${j}>${c}</td>`)}</tr>`)}</tbody>
    </table>
    ${body.length > MAX_ROWS && html`<p class="muted small preview-note">Showing the first ${MAX_ROWS} of ${body.length} rows.</p>`}
  </div>`;
}

/**
 * The reading view of a file, without the pane around it (the folders view shows it too, read-only).
 * kind comes from previewKind(); onToggle(text) edits the text (Markdown checklists);
 * onGoTo(line, column) shows a place in the text. An SVG zooms: `compact` for a small pane
 * (Folders' preview), `autoFocus` so its keys work at once (the Space viewer).
 */
export function PreviewBody({ kind, text = '', name, onToggle, onGoTo, run, onBrowser, compact = false, autoFocus = false }) {
  if (kind === 'markdown') return html`<${MarkdownPreview} text=${text} onToggle=${onToggle} />`;
  if (kind === 'html') return html`<${HtmlPreview} text=${text} name=${name} run=${run} onBrowser=${onBrowser} />`;
  if (kind === 'svg') return html`<${SvgPreview} text=${text} name=${name} compact=${compact} autoFocus=${autoFocus} />`;
  if (kind === 'json') return html`<${JsonPreview} text=${text} onGoTo=${onGoTo} />`;
  if (kind === 'xml') return html`<${XmlPreview} text=${text} />`;
  if (kind === 'csv' || kind === 'tsv') return html`<${TablePreview} text=${text} delimiter=${kind === 'tsv' ? '\t' : ','} />`;
  return null;
}

/**
 * The preview next to (on phones, instead of) the text. `full` fills the editor's place (`onFull`
 * switches); Full screen shows only the preview; `onClose` hides it. Markdown is read aloud as
 * `readKey` from the top of the preview or its selection, followed as it goes (ui/readAlong.js);
 * `onReader({ listen, hidesText })` lets Alt+R start it while the text is hidden (`textHidden`).
 * HTML: `run` ({ on, serve, why, toggle }, app.js `previewRun`) is Run scripts (ServedPage);
 * `onBrowser` opens the page in the browser.
 */
export function Preview({ kind, text = '', name, onToggle, onGoTo, full = false, onFull, onClose, readKey, onReader, textHidden = false, run = null, onBrowser }) {
  const pane = useRef(null);
  const scroll = useRef(null);
  const [screen, setScreen] = useFullScreen(pane);
  const reader = useReader();
  const readable = kind === 'markdown' && Boolean(readKey);
  const mine = readable && reader.status !== 'idle' && reader.key === readKey;
  const listen = () => {
    const now = getReaderState();
    if (now.status !== 'idle' && now.key === readKey) return toggleReading();
    const source = pageSource(scroll.current?.querySelector('.markdown'), scroll.current, { skip: 'pre' });
    try {
      if (!source) throw new Error('There is nothing to read here.');
      startReading({ key: readKey, name, ...readAlong(source) });
    } catch (err) {
      toast(err.message, { kind: 'error' });
    }
  };
  const latest = useRef(null);
  latest.current = { listen, hides: textHidden || screen };
  useEffect(() => {
    if (!readable) return undefined;
    onReader?.({ listen: () => latest.current.listen(), hidesText: () => latest.current.hides });
    return () => onReader?.(null);
  }, [readable]);
  // Reading the preview stops with it (what it marks is gone).
  useEffect(() => () => readKey && getReaderState().key === readKey && stopReading(), [readKey]);
  const body = html`<${PreviewBody} kind=${kind} text=${text} name=${name} onToggle=${onToggle} onGoTo=${onGoTo} run=${run} onBrowser=${onBrowser} />`;
  // Run scripts (HTML): off at first, remembered per file; where the page cannot be served (the
  // web app, an encrypted note) the button says why instead.
  const scripts =
    kind === 'html' &&
    run &&
    html`<button type="button" class="btn ghost sm preview-scripts ${run.on ? 'on' : ''}" aria-pressed=${Boolean(run.on)} aria-disabled=${run.serve ? undefined : 'true'}
      title=${!run.serve ? run.why : run.on ? 'Scripts run: the page is served from this computer and loads as in a browser. Click to turn them off.' : 'Run the page’s scripts: served from this computer, it loads as in a browser (its styles, scripts, modules and the files next to it)'}
      onClick=${() => (run.serve ? run.toggle() : toast(run.why))}><${Icon} name="play" size=${14} /><span class="label">Run scripts</span></button>`;
  return html`<div class="preview-pane preview-${kind} ${full ? 'full' : ''} ${screen ? 'fills-screen' : ''}" ref=${pane}>
    <div class="preview-head">
      <${Icon} name="eye" size=${14} /><span class="preview-title">Preview</span><span class="spacer" />
      ${scripts}
      ${readable &&
      html`<button type="button" class="btn ghost sm preview-listen" aria-pressed=${mine && reader.status === 'playing'}
        title=${mine ? (reader.status === 'playing' ? 'Pause reading (Alt+R)' : 'Go on reading (Alt+R)') : 'Read aloud from the top of the preview, or the selection, following along'}
        onClick=${listen}><${Icon} name=${mine && reader.status === 'playing' ? 'pause' : 'volume'} size=${15} /><span class="label">${mine ? (reader.status === 'playing' ? 'Pause' : 'Resume') : 'Listen'}</span></button>`}
      ${onFull && !screen && html`<button type="button" class="icon-btn sm preview-full-btn" aria-pressed=${full} aria-label=${full ? 'Back to the text and preview' : 'Full view'}
        title=${full ? 'Back to the text and preview' : 'Full view: the preview in the editor’s place'} onClick=${onFull}><${Icon} name=${full ? 'narrow' : 'widen'} size=${15} /></button>`}
      <button type="button" class="icon-btn sm preview-screen-btn" aria-pressed=${screen} aria-label=${screen ? 'Leave full screen' : 'Full screen'} title=${screen ? 'Leave full screen (Esc)' : 'Full screen (Esc to leave)'}
        onClick=${() => setScreen(!screen)}><${Icon} name=${screen ? 'fullscreenExit' : 'fullscreen'} size=${15} /></button>
      ${onClose && !screen && html`<button type="button" class="icon-btn sm" aria-label="Close the preview" title="Close the preview" onClick=${onClose}><${Icon} name="x" size=${15} /></button>`}
    </div>
    <div class="preview-scroll" ref=${scroll}>${body}</div>
    ${screen && html`<${ReadAloudBar} />`}
  </div>`;
}
