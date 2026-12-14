// Comments on files (0.65; pure, test/comments.test.js). A comment is a thread on a piece of a
// file's text, by the person or the model:
//   { id, from, to, quote, before, after, line, resolved, created, updated, notes, deleted? }
//   notes: [{ id, by: 'me' | 'model' | 'claude', who, at, edited?, text, deleted? }]
// `from`/`to` are where it was in the text last seen, `quote` the text there and `before`/`after`
// a little around it, so it is found again after the text changed where the editor did not see it
// (another device, a reload, another program): placeComments. Synced notes keep theirs in their
// record and two devices' comments join (mergeComments: comment by comment, note by note); files
// on disk and tracker documents keep theirs on this device (commentStore.js). Exported in the text
// as the language's own comments, or listed at the end (withComments), for sharing and for a model.
import { codeFences, parseJsonLoose } from './fences.js';

export const MAX_COMMENTS = 300;
export const MAX_NOTES = 50;
export const MAX_NOTE = 4000;
export const MAX_QUOTE = 400;
export const CONTEXT = 32;
export const DELETED_DAYS = 180;
const AUTHORS = ['me', 'model', 'claude'];

const iso = (v, fallback) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : fallback);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const int = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
export const commentId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** A note as kept: its author one of AUTHORS, its text bounded; null when it is not one. */
export function cleanNote(n) {
  if (!n || typeof n !== 'object' || typeof n.id !== 'string' || !n.id) return null;
  const at = iso(n.at, null);
  if (!at) return null;
  if (n.deleted) return { id: n.id.slice(0, 40), at, deleted: true, edited: iso(n.edited, at) };
  const text = str(n.text, MAX_NOTE).trim();
  if (!text) return null;
  const note = { id: n.id.slice(0, 40), by: AUTHORS.includes(n.by) ? n.by : 'me', who: str(n.who, 80), at, text };
  const edited = iso(n.edited, null);
  if (edited && edited > at) note.edited = edited;
  return note;
}

/** A comment as kept (a tombstone stays one); null when it is not one. */
export function cleanComment(c) {
  if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !c.id) return null;
  const updated = iso(c.updated, null);
  if (!updated) return null;
  if (c.deleted) return { id: c.id.slice(0, 40), updated, deleted: true };
  const from = int(c.from);
  const comment = {
    id: c.id.slice(0, 40),
    from,
    to: Math.max(from, int(c.to)),
    quote: str(c.quote, MAX_QUOTE),
    before: str(c.before, CONTEXT),
    after: str(c.after, CONTEXT),
    line: Math.max(1, int(c.line) || 1),
    resolved: Boolean(c.resolved),
    created: iso(c.created, updated),
    updated,
    notes: (Array.isArray(c.notes) ? c.notes : []).map(cleanNote).filter(Boolean).slice(-MAX_NOTES),
  };
  return comment;
}

export const cleanComments = (list) => (Array.isArray(list) ? list.map(cleanComment).filter(Boolean).slice(-MAX_COMMENTS * 2) : []);
/** The comments that are there (not deleted), in the order of the text. */
export const liveComments = (list) => (list ?? []).filter((c) => c && !c.deleted && (c.notes ?? []).some((n) => !n.deleted)).sort((a, b) => a.from - b.from || a.created.localeCompare(b.created));
export const liveNotes = (c) => (c?.notes ?? []).filter((n) => !n.deleted);
export const openComments = (list) => liveComments(list).filter((c) => !c.resolved);

export function lineOf(text, pos) {
  let line = 1;
  const end = Math.min(pos, text.length);
  for (let i = text.indexOf('\n'); i !== -1 && i < end; i = text.indexOf('\n', i + 1)) line++;
  return line;
}

/** A comment's place recorded from `from`/`to` in `text`: its quote, a little around it, its line. */
export function anchorAt(text, from, to) {
  const src = String(text ?? '');
  const a = Math.max(0, Math.min(from, src.length));
  const b = Math.max(a, Math.min(to, src.length, a + MAX_QUOTE));
  return { from: a, to: b, quote: src.slice(a, b), before: src.slice(Math.max(0, a - CONTEXT), a), after: src.slice(b, b + CONTEXT), line: lineOf(src, a) };
}

/** A new comment on `from`..`to` of `text` (nothing selected: the line), its first note `note`. */
export function newComment(text, from, to, note, { by = 'me', who = '', now = new Date().toISOString(), id = commentId() } = {}) {
  const src = String(text ?? '');
  let a = from;
  let b = to;
  if (a === b) {
    // The line it is on (its words, not the spaces before them).
    a = src.lastIndexOf('\n', a - 1) + 1;
    const nl = src.indexOf('\n', a);
    b = nl === -1 ? src.length : nl;
    while (a < b && /\s/.test(src[a])) a++;
  }
  return cleanComment({ id, ...anchorAt(src, a, b), resolved: false, created: now, updated: now, notes: [{ id: `${id}n1`, by, who, at: now, text: note }] });
}

// Each change is later than the one before, even within a millisecond (mergeComments goes by it).
const touched = (c, now) => {
  const t = new Date(now).toISOString();
  return { ...c, updated: t > c.updated ? t : new Date(Date.parse(c.updated) + 1).toISOString() };
};

export function addNote(c, text, { by = 'me', who = '', now = new Date().toISOString() } = {}) {
  const note = cleanNote({ id: `${c.id}n${(c.notes?.length ?? 0) + 1}${Math.random().toString(36).slice(2, 5)}`, by, who, at: now, text });
  if (!note) return c;
  return touched({ ...c, notes: [...(c.notes ?? []), note].slice(-MAX_NOTES) }, now);
}
export function editNote(c, noteId, text, { now = new Date().toISOString() } = {}) {
  const words = str(text, MAX_NOTE).trim();
  if (!words) return removeNote(c, noteId, { now });
  return touched({ ...c, notes: c.notes.map((n) => (n.id === noteId && !n.deleted ? { ...n, text: words, edited: now } : n)) }, now);
}
/** A note taken out; the last one going takes the comment with it. */
export function removeNote(c, noteId, { now = new Date().toISOString() } = {}) {
  const notes = c.notes.map((n) => (n.id === noteId ? { id: n.id, at: n.at, deleted: true, edited: now } : n));
  if (!notes.some((n) => !n.deleted)) return deleteComment(c, { now });
  return touched({ ...c, notes }, now);
}
export const setResolved = (c, on, { now = new Date().toISOString() } = {}) => touched({ ...c, resolved: Boolean(on) }, now);
export const deleteComment = (c, { now = new Date().toISOString() } = {}) => ({ id: c.id, deleted: true, updated: touched(c, now).updated });
/** Its place again (the editor moved it, or placeComments found it): quote and context from `text`. */
export const moveComment = (c, text, from, to) => ({ ...c, ...anchorAt(text, from, to) });

/** Replaces or adds `c` in `list` (by id). */
export const withComment = (list, c) => {
  const rest = (list ?? []).filter((x) => x.id !== c.id);
  return [...rest, c];
};

function mergeNotes(a = [], b = []) {
  const byId = new Map();
  for (const n of [...a, ...b]) {
    const have = byId.get(n.id);
    const stamp = (x) => x.edited ?? x.at;
    if (!have || stamp(n) > stamp(have) || (stamp(n) === stamp(have) && n.deleted && !have.deleted)) byId.set(n.id, n);
  }
  return [...byId.values()].sort((x, y) => x.at.localeCompare(y.at) || x.id.localeCompare(y.id));
}

/**
 * Two copies' comments joined: each comment's own fields (place, resolved, deleted) from the copy
 * that changed it last, its notes from both (a reply written on each device keeps both). Tombstones
 * older than DELETED_DAYS go.
 */
export function mergeComments(a, b, now = new Date().toISOString()) {
  const byId = new Map();
  for (const c of [...cleanComments(a), ...cleanComments(b)]) {
    const have = byId.get(c.id);
    if (!have) {
      byId.set(c.id, c);
      continue;
    }
    const newer = c.updated > have.updated || (c.updated === have.updated && c.deleted && !have.deleted) ? c : have;
    const older = newer === c ? have : c;
    byId.set(c.id, newer.deleted ? newer : { ...newer, notes: older.deleted ? newer.notes : mergeNotes(newer.notes, older.notes) });
  }
  const cutoff = new Date(Date.parse(now) - DELETED_DAYS * 86400000).toISOString();
  return [...byId.values()].filter((c) => !c.deleted || c.updated >= cutoff);
}

/** Whether two lists say the same (to write only what changed). */
export const sameComments = (a, b) => JSON.stringify(cleanComments(a)) === JSON.stringify(cleanComments(b));

function sharedEnd(x, y) {
  let n = 0;
  while (n < x.length && n < y.length && x[x.length - 1 - n] === y[y.length - 1 - n]) n++;
  return n;
}
function sharedStart(x, y) {
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n;
}

/**
 * Where comment `c` is in `text` now: where it was when its quote is still there; else the place
 * of its quote that its context matches best (then the nearest one); else, the quote gone, where it
 * was (kept within the text) with `orphan: true`. Returns the comment with from/to/line (and the
 * quote's context again when it moved).
 */
export function placeComment(text, c) {
  if (!c || c.deleted) return c;
  const src = String(text ?? '');
  const { quote } = c;
  if (src.slice(c.from, c.to) === quote && (quote || src.slice(Math.max(0, c.from - c.before.length), c.from) === c.before)) {
    const { orphan, ...rest } = c;
    return { ...rest, line: lineOf(src, c.from) };
  }
  if (quote) {
    let best = null;
    let found = 0;
    for (let at = src.indexOf(quote); at !== -1 && found < 500; at = src.indexOf(quote, at + 1)) {
      found++;
      const score = sharedEnd(src.slice(Math.max(0, at - CONTEXT), at), c.before) + sharedStart(src.slice(at + quote.length, at + quote.length + CONTEXT), c.after);
      const distance = Math.abs(at - c.from);
      if (!best || score > best.score || (score === best.score && distance < best.distance)) best = { at, score, distance };
    }
    if (best) {
      const { orphan, ...rest } = c;
      return { ...rest, ...anchorAt(src, best.at, best.at + quote.length) };
    }
  }
  const from = Math.min(c.from, src.length);
  return { ...c, from, to: from, line: lineOf(src, from), orphan: true };
}

export const placeComments = (text, list) => (list ?? []).map((c) => placeComment(text, c));

// ---- Export: with the comments, for sharing and for a model -------------------------------------

const whoOf = (n) => (n.by === 'model' ? n.who || 'the model' : n.by === 'claude' ? 'Claude' : 'you');
const short = (s, max = 80) => {
  const one = String(s ?? '').replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

/**
 * The comments as a list: "1. Line 12, on “quote”: text — you" and their replies under them.
 * `markdown`: as a Markdown list. Resolved ones only with `resolved`.
 */
export function commentsList(list, { markdown = false, resolved = false } = {}) {
  const shown = liveComments(list).filter((c) => resolved || !c.resolved);
  return shown
    .map((c, i) => {
      const [first, ...replies] = liveNotes(c);
      const on = c.quote ? `, on “${short(c.quote)}”` : '';
      const head = `${i + 1}. Line ${c.line}${on}${c.resolved ? ' (resolved)' : ''}: ${first.text.replace(/\n+/g, ' ')} — ${whoOf(first)}`;
      const rest = replies.map((n) => `${markdown ? '   - ' : '   ↳ '}${n.text.replace(/\n+/g, ' ')} — ${whoOf(n)}`);
      return [head, ...rest].join('\n');
    })
    .join('\n');
}

/**
 * `text` with its comments: `mode` 'end' lists them after the text (with their lines and quotes);
 * 'inline' puts each before its line as the language's comment (`tokens`: CodeMirror's
 * commentTokens, { line } or { block: { open, close } }; none: "[Comment: …]"). `name` heads the list.
 */
export function withComments(text, list, { mode = 'end', tokens = null, markdown = false, resolved = false, name = '' } = {}) {
  const src = String(text ?? '');
  const shown = liveComments(list).filter((c) => resolved || !c.resolved);
  if (!shown.length) return src;
  if (mode === 'inline') {
    const byLine = new Map();
    for (const c of shown) byLine.set(c.line, [...(byLine.get(c.line) ?? []), c]);
    const lines = src.split('\n');
    const out = [];
    lines.forEach((line, i) => {
      for (const c of byLine.get(i + 1) ?? []) {
        const indent = line.match(/^[ \t]*/)[0];
        const notes = liveNotes(c);
        const partial = c.quote && c.quote.trim() !== line.trim() ? ` on “${short(c.quote, 60)}”` : '';
        const words = notes.map((n, k) => `${k === 0 ? `Comment${partial}` : 'Reply'} (${whoOf(n)}): ${n.text.replace(/\s*\n\s*/g, ' ')}`);
        if (tokens?.line) for (const w of words) out.push(`${indent}${tokens.line} ${w}`);
        else if (tokens?.block) out.push(`${indent}${tokens.block.open} ${words.join(' · ').replaceAll(tokens.block.close, '')} ${tokens.block.close}`);
        else for (const w of words) out.push(`${indent}[${w}]`);
      }
      out.push(line);
    });
    return out.join('\n');
  }
  const head = `Comments${name ? ` on ${name}` : ''} (${shown.length})`;
  const listText = commentsList(shown, { markdown, resolved });
  return `${src.replace(/\s+$/, '')}\n\n${markdown ? `---\n\n**${head}**\n\n` : `--- ${head} ---\n`}${listText}\n`;
}

/** The comments on `from`..`to` (a selection copied with its comments). */
export const commentsWithin = (list, from, to) => liveComments(list).filter((c) => (c.from < to && c.to > from) || (c.from === c.to && c.from >= from && c.from <= to));

// ---- The model: comments it adds, replies it writes ----------------------------------------------

export const MAX_MODEL_COMMENTS = 10;

/** Asks the model to review `text` (a file named `name`) as comments on exact pieces of it. */
export function reviewMessages({ name, text, focus = '', existing = [] }) {
  const had = commentsList(existing);
  return [
    {
      role: 'system',
      content:
        'You review a file the way a careful colleague leaves comments in a document. Answer only with JSON: ' +
        `{"comments":[{"quote":"…","comment":"…"}]} with at most ${MAX_MODEL_COMMENTS} comments. Each quote is copied exactly from the file ` +
        '(a few words to one line, at most 120 characters, unique enough to find), and each comment is one or two short sentences: ' +
        'a problem, a question, a better way, something missing. Leave out praise and what is fine. No comments: {"comments":[]}.',
    },
    {
      role: 'user',
      content: `${focus ? `What to look at: ${focus}\n\n` : ''}${had ? `Comments already there (do not repeat them):\n${had}\n\n` : ''}File ${name}:\n\`\`\`\n${text}\n\`\`\``,
    },
  ];
}

/** The comments in the model's reply, placed in `text` (a quote not found is left out): [{ from, to, text }]. */
export function parseReview(reply, text) {
  const src = String(text ?? '');
  const fenced = codeFences(String(reply ?? '')).find((b) => /^\s*[{[]/.test(b.body));
  let data = null;
  try {
    data = parseJsonLoose(fenced ? fenced.body : String(reply ?? ''));
  } catch {
    return [];
  }
  const items = Array.isArray(data) ? data : Array.isArray(data?.comments) ? data.comments : [];
  const out = [];
  for (const item of items.slice(0, MAX_MODEL_COMMENTS)) {
    const quote = typeof item?.quote === 'string' ? item.quote.replace(/\r\n?/g, '\n') : '';
    const words = typeof item?.comment === 'string' ? item.comment.trim() : '';
    if (!quote.trim() || !words) continue;
    let at = src.indexOf(quote);
    let length = quote.length;
    if (at === -1) {
      // Spaces as the model wrote them may differ.
      const loose = quote.trim();
      at = src.indexOf(loose);
      length = loose.length;
    }
    if (at === -1 || out.some((o) => o.from === at)) continue;
    out.push({ from: at, to: at + length, text: words.slice(0, MAX_NOTE) });
  }
  return out;
}

/** Asks the model for its reply in comment `c`'s thread, with the lines around it in `text`. */
export function replyMessages({ name, text, comment }) {
  const src = String(text ?? '');
  const lines = src.split('\n');
  const first = Math.max(0, comment.line - 16);
  const around = lines.slice(first, comment.line + 15).map((l, i) => `${first + i + 1}: ${l}`).join('\n');
  const thread = liveNotes(comment).map((n) => `${n.by === 'model' ? 'Model' : n.by === 'claude' ? 'Claude' : 'Person'}: ${n.text}`).join('\n');
  return [
    {
      role: 'system',
      content: 'You answer in a comment thread on a file, as a helpful colleague: short and to the point (a few sentences; code only when it helps). Plain text, no headings.',
    },
    { role: 'user', content: `File ${name}, lines around the comment (it is on line ${comment.line}, on the text “${comment.quote}”):\n\`\`\`\n${around}\n\`\`\`\n\nThe thread:\n${thread}\n\nYour reply:` },
  ];
}

export const cleanReply = (reply) => String(reply ?? '').trim().replace(/^(model|reply|answer):\s*/i, '').slice(0, MAX_NOTE);
