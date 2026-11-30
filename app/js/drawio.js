// draw.io diagrams (.drawio files) shown as diagrams: pure helpers for ui/diagramView.js and app.js.
//
// The editor itself is draw.io's (app/vendor/drawio/, fetched by scripts/drawio.mjs; not in every
// build). It runs in a frame sandboxed without allow-same-origin (an opaque origin: nothing in a
// diagram reaches the app's storage, settings or window.desktop) and talks to the app through
// draw.io's embed protocol: JSON strings posted both ways. Everything that comes from the frame is
// checked here (fromFrame) and treated as text: the diagram's XML, an export's data URI.

/** Names of diagram files: name.drawio, name.dio, name.drawio.xml (not .drawio.svg/.png: those are pictures). */
export const DIAGRAM_EXTS = ['.drawio', '.dio', '.drawio.xml'];

const baseOf = (name) => String(name ?? '').split(/[\\/]/).pop();

export const isDiagramName = (name) => {
  const base = baseOf(name).toLowerCase();
  return DIAGRAM_EXTS.some((ext) => base.length > ext.length && base.endsWith(ext));
};

/** A name typed for a new diagram, with .drawio added unless it is a diagram's name already. */
export function diagramFileName(name) {
  const clean = String(name ?? '').trim();
  if (!clean) return 'Diagram.drawio';
  return isDiagramName(clean) ? clean : `${clean.replace(/\.+$/, '')}.drawio`;
}

/** The name without its diagram extension ("network.drawio" → "network"). */
export function diagramStem(name) {
  const base = baseOf(name);
  const ext = DIAGRAM_EXTS.slice()
    .sort((a, b) => b.length - a.length)
    .find((e) => base.toLowerCase().endsWith(e));
  return ext ? base.slice(0, base.length - ext.length) : base.replace(/\.[^.]*$/, '');
}

// The text's first element after an XML declaration, comments and a doctype.
const LEAD = /^﻿?\s*(?:<\?xml[^>]*\?>\s*)?(?:(?:<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)\s*)*<([A-Za-z_][\w.-]*)[\s/>]/;

/** Whether a text is a draw.io diagram: its root element is mxfile (a file) or mxGraphModel (one page). */
export function isDiagramText(text) {
  const m = LEAD.exec(String(text ?? ''));
  return Boolean(m && (m[1] === 'mxfile' || m[1] === 'mxGraphModel'));
}

/** A random id for a page, as draw.io makes them (20 characters). */
export function pageId(random = Math.random) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let id = '';
  for (let i = 0; i < 20; i++) id += chars[Math.floor(random() * chars.length) % chars.length];
  return id;
}

/** An empty diagram: one page, nothing on it. Line feeds, a final one, plain XML (draw.io keeps it so). */
export function blankDiagram({ id = pageId(), page = 'Page-1' } = {}) {
  const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return [
    '<mxfile host="Tinta">',
    `  <diagram id="${attr(id)}" name="${attr(page)}">`,
    '    <mxGraphModel grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" shadow="0">',
    '      <root>',
    '        <mxCell id="0" />',
    '        <mxCell id="1" parent="0" />',
    '      </root>',
    '    </mxGraphModel>',
    '  </diagram>',
    '</mxfile>',
    '',
  ].join('\n');
}

const lineAt = (text, index) => {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
};

/**
 * Whether a text is well-formed XML as far as its tags go: { line, message } for the first problem
 * (a tag left open, one closed that was not open, an unfinished comment or tag), else null.
 * Attributes and entities are not checked: draw.io says what it cannot read itself.
 */
export function xmlProblem(text) {
  const s = String(text ?? '');
  const open = [];
  let i = 0;
  let root = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) break;
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      if (end < 0) return { line: lineAt(s, lt), message: 'A comment is not finished.' };
      i = end + 3;
      continue;
    }
    if (s.startsWith('<![CDATA[', lt)) {
      const end = s.indexOf(']]>', lt + 9);
      if (end < 0) return { line: lineAt(s, lt), message: 'A CDATA section is not finished.' };
      i = end + 3;
      continue;
    }
    if (s.startsWith('<?', lt) || s.startsWith('<!', lt)) {
      const end = s.indexOf('>', lt + 2);
      if (end < 0) return { line: lineAt(s, lt), message: 'A declaration is not finished.' };
      i = end + 1;
      continue;
    }
    if (!/^\/?[A-Za-z_]/.test(s.slice(lt + 1, lt + 3))) return { line: lineAt(s, lt), message: 'A “<” that starts no tag (write &lt; in text).' };
    // The tag's end: the first > outside quotes.
    let j = lt + 1;
    let quote = '';
    for (; j < s.length; j++) {
      const c = s[j];
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      else if (c === '<') return { line: lineAt(s, lt), message: 'A tag is not finished.' };
    }
    if (j >= s.length) return { line: lineAt(s, lt), message: 'A tag is not finished.' };
    const tag = s.slice(lt + 1, j);
    const name = /^\/?\s*([A-Za-z_][\w.:-]*)/.exec(tag)?.[1];
    if (!name) return { line: lineAt(s, lt), message: 'A “<” that starts no tag (write &lt; in text).' };
    if (tag.startsWith('/')) {
      const top = open.pop();
      if (!top) return { line: lineAt(s, lt), message: `</${name}> closes a tag that is not open.` };
      if (top.name !== name) return { line: lineAt(s, lt), message: `</${name}> where <${top.name}> (line ${top.line}) should be closed first.` };
    } else if (!tag.endsWith('/')) {
      if (!open.length && root++) return { line: lineAt(s, lt), message: 'More than one root element.' };
      open.push({ name, line: lineAt(s, lt) });
    } else if (!open.length && root++) return { line: lineAt(s, lt), message: 'More than one root element.' };
    i = j + 1;
  }
  if (open.length) {
    const top = open[open.length - 1];
    return { line: top.line, message: `<${top.name}> (line ${top.line}) is never closed.` };
  }
  return null;
}

/**
 * What a tab's text is for the diagram view: 'blank' (empty: an empty diagram is shown, written to
 * the file with its first change), 'diagram', 'other' (not a draw.io diagram) or 'broken' (its XML
 * cannot be read: `problem` says where).
 */
export function diagramState(text) {
  const s = String(text ?? '');
  if (!s.trim()) return { kind: 'blank' };
  if (!isDiagramText(s)) return { kind: 'other' };
  const problem = xmlProblem(s);
  return problem ? { kind: 'broken', problem } : { kind: 'diagram' };
}

/** draw.io's language for the app: the setting ('en', 'es', 'pt'), else the system's when it is one of them. */
export function diagramLang(setting, system = '') {
  const pick = (lang) => {
    const l = String(lang ?? '').toLowerCase();
    if (l === 'pt-br' || l.startsWith('pt-br')) return 'pt-br';
    if (l.startsWith('pt')) return 'pt';
    if (l.startsWith('es')) return 'es';
    if (l.startsWith('en')) return 'en';
    return '';
  };
  return pick(setting) || pick(system) || 'en';
}

/** Where the editor's page is, from the app's page. */
export const EDITOR_PAGE = 'vendor/drawio/tinta.html';

/**
 * The frame's address: draw.io in embed mode with the JSON protocol, the simple UI, the app's theme
 * and language; `readOnly` shows the diagram without editing (draw.io's lightbox). The page's own
 * PreConfig.js forces the rest (no network, no plugins…) whatever the address says.
 */
export function editorUrl({ dark = false, lang = 'en', readOnly = false, base = EDITOR_PAGE } = {}) {
  const params = [
    ['embed', '1'],
    ['proto', 'json'],
    ['ui', 'simple'],
    ['dark', dark ? '1' : '0'],
    ['lang', diagramLang(lang)],
    ['spin', '1'],
  ];
  if (readOnly) params.push(['lightbox', '1']);
  return `${base}?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

/**
 * The frame's sandbox: scripts (draw.io is a script), downloads (its own File → Export), popups for
 * links in diagrams and its help (opened outside the sandbox, never as the app). Never
 * allow-same-origin (it would share the app's origin: its storage, settings and bridge) and never
 * allow-top-navigation.
 */
export const FRAME_SANDBOX = 'allow-scripts allow-downloads allow-popups allow-popups-to-escape-sandbox';
/**
 * What the frame may use: writing the clipboard (draw.io's Copy). Not clipboard-read: with it a
 * diagram's script could read the clipboard whenever it has the focus; Ctrl+V pastes without it
 * (the paste event carries what was copied, here or in another app).
 */
export const FRAME_ALLOW = 'clipboard-write';

/** The largest diagram taken from the frame (its XML), and the largest export (a data: URI). */
export const MAX_DIAGRAM_CHARS = 32 * 1024 * 1024;
export const MAX_EXPORT_CHARS = 96 * 1024 * 1024;

/** Commands the frame may ask the app for (draw.io passes these keys on): its name → the app's command. */
export const FRAME_COMMANDS = { save: 'sync', 'quick-open': 'quick-open' };
export const EXPORT_FORMATS = ['xmlsvg', 'svg', 'xmlpng', 'png'];

const EVENTS = new Set(['init', 'load', 'autosave', 'save', 'export', 'shortcut', 'exit', 'configure']);

/**
 * A message from the frame, checked: { event, xml?, data?, format?, command?, error? } or null. Only
 * the protocol's JSON (a string, or an object of plain data) and the events used here; the XML is a
 * string under MAX_DIAGRAM_CHARS (line breaks as \n), an export a data: URI of a picture under
 * MAX_EXPORT_CHARS, a command one of FRAME_COMMANDS. Nothing else is read.
 */
export function fromFrame(data) {
  let msg = data;
  if (typeof msg === 'string') {
    if (msg.length > MAX_DIAGRAM_CHARS + MAX_EXPORT_CHARS) return null;
    try {
      msg = JSON.parse(msg);
    } catch {
      return null;
    }
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return null;
  const event = msg.event;
  if (typeof event !== 'string' || !EVENTS.has(event)) return null;
  const out = { event };
  if (msg.xml != null) {
    if (typeof msg.xml !== 'string' || msg.xml.length > MAX_DIAGRAM_CHARS) return null;
    out.xml = msg.xml.replace(/\r\n?/g, '\n');
  }
  if (event === 'autosave' && out.xml === undefined) return null;
  if (event === 'export') {
    const uri = msg.data;
    const format = msg.format;
    if (typeof uri !== 'string' || uri.length > MAX_EXPORT_CHARS || !/^data:image\/(svg\+xml|png);base64,[A-Za-z0-9+/=]*$/.test(uri)) return null;
    if (typeof format !== 'string' || !EXPORT_FORMATS.includes(format)) return null;
    out.data = uri;
    out.format = format;
  }
  if (event === 'shortcut') {
    if (typeof msg.command !== 'string' || !Object.hasOwn(FRAME_COMMANDS, msg.command)) return null;
    out.command = msg.command;
  }
  if (typeof msg.error === 'string') out.error = msg.error.slice(0, 500);
  if (event === 'exit' && typeof msg.modified === 'boolean') out.modified = msg.modified;
  return out;
}

const ACTIONS = {
  load: ['xml', 'autosave', 'title', 'noSaveBtn', 'noExitBtn', 'saveAndExit'],
  export: ['format', 'spinKey', 'border', 'scale', 'background', 'embedImages', 'shadow', 'theme'],
  status: ['message', 'modified'],
  spinner: ['show', 'messageKey', 'message'],
};

/** A message to the frame: the action and only its known fields, as the JSON string draw.io reads. */
export function toFrame(action, fields = {}) {
  const allowed = ACTIONS[action];
  if (!allowed) throw new Error(`Unknown draw.io action: ${action}`);
  const msg = { action };
  for (const key of allowed) if (fields[key] !== undefined) msg[key] = fields[key];
  return JSON.stringify(msg);
}

/** The load message for a tab's text: an empty text is an empty diagram (not written until changed). */
export function loadMessage(text, { title = '', readOnly = false } = {}) {
  const xml = String(text ?? '').trim() ? String(text) : blankDiagram();
  return toFrame('load', { xml, autosave: readOnly ? 0 : 1, title, noSaveBtn: 1, noExitBtn: 1, saveAndExit: 0 });
}

/** Exports: SVG and PNG with the diagram inside (draw.io opens them again), named like the file. */
export const EXPORTS = {
  svg: { format: 'xmlsvg', theme: 'light', ext: '.svg', label: 'SVG' },
  png: { format: 'xmlpng', theme: 'light', ext: '.png', label: 'PNG' },
};

/** Which export an answer is: draw.io answers 'svg' for both SVG formats, and the PNG format asked for. */
export const exportKind = (format) => (format === 'svg' || format === 'xmlsvg' ? 'svg' : format === 'png' || format === 'xmlpng' ? 'png' : null);

/** The name of an export next to the diagram: "network.drawio" → "network.svg". */
export const exportName = (name, kind) => `${diagramStem(name) || 'diagram'}${EXPORTS[kind].ext}`;

/** An export's data URI read: { text } for SVG, { bytes } (Uint8Array) for PNG; null when it is not one. */
export function decodeExport(uri) {
  const m = /^data:image\/(svg\+xml|png);base64,([A-Za-z0-9+/=]*)$/.exec(String(uri ?? ''));
  if (!m) return null;
  let binary;
  try {
    binary = atob(m[2]);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (m[1] === 'png') return { bytes };
  return { text: new TextDecoder('utf-8').decode(bytes) };
}
