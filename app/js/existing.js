// The Already there dialog (0.59, ui/folders.js ExistsDialog): for each name already in the
// folder something is copied, moved or dropped into, whether it holds the same as the one coming in,
// and the lines that differ as a short unified diff. Pure: test/existing.test.js.

import { diffLineArrays } from './lineDiff.js';
import { formatBytes } from './format.js';

/** A file's or folder's path inside `dir` (here, Windows, or remote://). */
export function childIn(dir, name) {
  const d = String(dir ?? '');
  const sep = /^remote:\/\//.test(d) || !d.includes('\\') ? '/' : '\\';
  return d.endsWith(sep) ? `${d}${name}` : `${d}${sep}${name}`;
}

/**
 * A row's words: { tone ('ok' | 'warn' | ''), text, detail } for kind 'same' | 'differs' | 'folder' |
 * 'kind' | 'unknown' | 'checking', its `sizes` [there, coming in].
 */
export function existingWords(row) {
  const [there, coming] = row?.sizes ?? [];
  switch (row?.kind) {
    case 'same':
      return { tone: 'ok', text: 'Same content', detail: 'Byte for byte the one coming in' };
    case 'differs':
      return {
        tone: 'warn',
        text: 'Different',
        detail: there != null && coming != null && there !== coming ? `${formatBytes(there)} there, ${formatBytes(coming)} coming in` : 'The same size, other bytes',
      };
    case 'folder':
      return { tone: '', text: 'Folder', detail: 'A folder of that name is there' };
    case 'kind':
      return { tone: 'warn', text: 'A file and a folder', detail: 'One is a file, the other a folder' };
    case 'checking':
      return { tone: '', text: 'Comparing…', detail: '' };
    default:
      return { tone: '', text: 'Not compared', detail: 'Too large or unreadable to compare here' };
  }
}

/** What the rows say together: { allSame, text } (text '' when there is nothing to say). */
export function existingSummary(rows, total = rows.length) {
  const known = rows.filter((r) => r.kind !== 'checking');
  if (!known.length) return { allSame: false, text: '' };
  const same = known.filter((r) => r.kind === 'same').length;
  const differs = known.filter((r) => r.kind === 'differs').length;
  if (same === total) return { allSame: true, text: total === 1 ? 'It holds the same as the one coming in: Skip changes nothing.' : `All ${total} hold the same as the ones coming in: Skip changes nothing.` };
  if (total === 1) return { allSame: false, text: '' };
  const parts = [];
  if (same) parts.push(`${same} the same`);
  if (differs) parts.push(`${differs} different`);
  const rest = total - same - differs;
  if (rest > 0 && parts.length) parts.push(`${rest} not compared`);
  return { allSame: false, text: parts.length ? `${parts.join(', ')}.` : '' };
}

/** Ways a file whose name is there already can go when folders are merged (0.66.1). */
export const MERGE_FILE_WAYS = [
  { id: 'replace', label: 'Replace them' },
  { id: 'skip', label: 'Keep the ones there' },
  { id: 'keep', label: 'Keep both (a number on the new ones)' },
];
/** Whether the dialog offers Merge: some name is a folder on both sides. */
export const offersMerge = (rows) => rows.some((r) => r.kind === 'folder');
/**
 * The dialog's answer as a copy's or move's options: 'replace' | 'keep' | 'skip' → { onExists },
 * 'merge' or 'merge:<files>' → { onExists: 'merge', files }.
 */
export function existsOptions(how) {
  const [way, files] = String(how ?? 'keep').split(':');
  if (way === 'merge') return { onExists: 'merge', files: MERGE_FILE_WAYS.some((w) => w.id === files) ? files : 'replace' };
  return { onExists: ['replace', 'keep', 'skip'].includes(way) ? way : 'keep' };
}

/** Whether the dialog can show a row's lines: two text files, each at most `max` bytes. */
export const showsLines = (row, { isText, max = 2 * 1024 * 1024 } = {}) =>
  row?.kind === 'differs' && Boolean(isText?.(row.name)) && (row.sizes ?? []).every((n) => n != null && n <= max);

/**
 * The lines that differ between `there` (the file in the folder) and `coming` (the one coming in), as
 * rows of a unified diff: { kind: 'ctx' | 'del' | 'add' | 'gap', text, a?, b? (1-based line numbers),
 * skipped? (a gap's lines) }, with `context` lines around each change; at most `max` rows (`more`: the
 * changed lines left out). `endsOnly`: the texts are the same and only their line endings or encoding
 * differ.
 */
export function unifiedRows(there, coming, { context = 2, max = 300 } = {}) {
  const a = String(there ?? '').replace(/\r\n?/g, '\n').split('\n');
  const b = String(coming ?? '').replace(/\r\n?/g, '\n').split('\n');
  const chunks = diffLineArrays(a, b, { highlight: 'lines' });
  if (!chunks.length) return { rows: [], more: 0, endsOnly: true, changes: 0 };
  const rows = [];
  let more = 0;
  let shownTo = 0; // lines of `a` shown (or skipped) so far
  const push = (row) => (rows.length < max ? rows.push(row) : (more += row.kind === 'del' || row.kind === 'add' ? 1 : 0));
  chunks.forEach((c, i) => {
    const delta = c.b0 - c.a0;
    const from = Math.max(shownTo, c.a0 - context);
    if (from > shownTo) push({ kind: 'gap', skipped: from - shownTo });
    for (let k = from; k < c.a0; k++) push({ kind: 'ctx', text: a[k], a: k + 1, b: k + delta + 1 });
    for (let k = c.a0; k < c.a1; k++) push({ kind: 'del', text: a[k], a: k + 1 });
    for (let k = c.b0; k < c.b1; k++) push({ kind: 'add', text: b[k], b: k + 1 });
    const next = chunks[i + 1];
    const after = Math.min(c.a1 + context, next ? next.a0 : a.length);
    const d2 = c.b1 - c.a1;
    for (let k = c.a1; k < after; k++) push({ kind: 'ctx', text: a[k], a: k + 1, b: k + d2 + 1 });
    shownTo = after;
  });
  if (shownTo < a.length) push({ kind: 'gap', skipped: a.length - shownTo });
  const changes = chunks.reduce((n, c) => n + (c.a1 - c.a0) + (c.b1 - c.b0), 0);
  return { rows, more, endsOnly: false, changes };
}
