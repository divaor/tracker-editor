import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addNote, anchorAt, cleanComments, commentsList, commentsWithin, deleteComment, editNote, liveComments, liveNotes, mergeComments, moveComment, newComment,
  openComments, parseReview, placeComment, removeNote, replyMessages, reviewMessages, setResolved, withComments,
} from '../app/js/comments.js';

const T0 = '2026-12-14T10:00:00.000Z';
const T1 = '2026-12-14T10:05:00.000Z';
const T2 = '2026-12-14T10:10:00.000Z';
const text = 'const a = 1;\nfunction save(file) {\n  write(file);\n}\n';

test('a new comment holds its quote, the text around it and its line', () => {
  const at = text.indexOf('write(file)');
  const c = newComment(text, at, at + 11, 'What if it fails?', { now: T0, id: 'c1' });
  assert.equal(c.quote, 'write(file)');
  assert.equal(c.line, 3);
  assert.equal(c.before, text.slice(at - 32 < 0 ? 0 : at - 32, at));
  assert.equal(liveNotes(c)[0].text, 'What if it fails?');
  assert.equal(liveNotes(c)[0].by, 'me');
  // Nothing selected: the words of the line.
  const line = newComment(text, text.indexOf('  write') + 1, text.indexOf('  write') + 1, 'x', { now: T0 });
  assert.equal(line.quote, 'write(file);');
  assert.equal(newComment('', 0, 0, 'x', { now: T0 }).quote, '');
  assert.equal(newComment(text, 0, 0, 'top', { now: T0 }).quote, 'const a = 1;');
});

test('notes: replies, edits, removal; the last one takes the comment', () => {
  let c = newComment(text, 0, 5, 'first', { now: T0, id: 'c1' });
  c = addNote(c, 'Because it can.', { by: 'model', who: 'Claude', now: T1 });
  assert.deepEqual(liveNotes(c).map((n) => n.by), ['me', 'model']);
  assert.ok(c.updated > T0);
  c = editNote(c, liveNotes(c)[0].id, 'first, edited', { now: T2 });
  assert.equal(liveNotes(c)[0].text, 'first, edited');
  assert.equal(liveNotes(c)[0].edited, T2);
  c = setResolved(c, true, { now: T2 });
  assert.equal(c.resolved, true);
  assert.equal(openComments([c]).length, 0);
  const one = removeNote(c, liveNotes(c)[1].id, { now: T2 });
  assert.equal(liveNotes(one).length, 1);
  const gone = removeNote(one, liveNotes(one)[0].id, { now: T2 });
  assert.equal(gone.deleted, true);
  assert.equal(liveComments([gone]).length, 0);
  // Changes within one millisecond still go forward.
  assert.ok(setResolved(c, false, { now: c.updated }).updated > c.updated);
});

test('two devices: comments and replies from both are kept; the later change of a comment wins', () => {
  const base = newComment(text, 0, 5, 'first', { now: T0, id: 'c1' });
  const here = addNote(base, 'reply here', { now: T1 });
  const there = setResolved(addNote(base, 'reply there', { now: T1 }), true, { now: T2 });
  const other = newComment(text, 13, 21, 'another', { now: T1, id: 'c2' });
  const merged = mergeComments([here], [there, other], T2);
  const c1 = merged.find((c) => c.id === 'c1');
  assert.equal(c1.resolved, true);
  assert.deepEqual(liveNotes(c1).map((n) => n.text).sort(), ['first', 'reply here', 'reply there']);
  assert.ok(merged.some((c) => c.id === 'c2'));
  // A deletion wins over an older edit, and old tombstones go.
  const del = deleteComment(here, { now: T2 });
  assert.equal(mergeComments([here], [del], T2).find((c) => c.id === 'c1').deleted, true);
  const later = '2027-08-01T00:00:00.000Z';
  assert.equal(mergeComments([del], [], later).length, 0);
  // Junk is dropped.
  assert.deepEqual(cleanComments([null, { id: 'x' }, { id: 'y', updated: 'no' }, 'z']), []);
});

test('placeComment finds a comment again after the text changed elsewhere', () => {
  const at = text.indexOf('write(file)');
  const c = newComment(text, at, at + 11, 'note', { now: T0 });
  // Unchanged.
  assert.equal(placeComment(text, c).from, at);
  // Lines added above: found by its quote.
  const moved = `// header\n// more\n${text}`;
  const p = placeComment(moved, c);
  assert.equal(moved.slice(p.from, p.to), 'write(file)');
  assert.equal(p.line, 5);
  assert.ok(!p.orphan);
  // The same words twice: the one whose context matches.
  const twice = `function load(file) {\n  write(file);\n}\n${text}`;
  const q = placeComment(twice, c);
  assert.equal(q.line, 6);
  // Its words gone: kept where it was, marked.
  const gone = placeComment('const a = 1;\n', c);
  assert.equal(gone.orphan, true);
  assert.ok(gone.from <= 'const a = 1;\n'.length);
  // Moved by the editor: the quote follows.
  const m = moveComment(c, moved, p.from, p.to);
  assert.equal(m.quote, 'write(file)');
  assert.deepEqual(anchorAt('abc', 1, 99), { from: 1, to: 3, quote: 'bc', before: 'a', after: '', line: 1 });
});

test('export: listed at the end, or in the text as the language’s comments', () => {
  const at = text.indexOf('write(file)');
  let c = newComment(text, at, at + 11, 'What if it fails?', { now: T0, id: 'c1' });
  c = addNote(c, 'Wrap it in try/catch.', { by: 'model', who: 'Claude', now: T1 });
  const r = setResolved(newComment(text, 0, 5, 'done', { now: T0, id: 'c2' }), true, { now: T1 });
  const end = withComments(text, [c, r], { name: 'save.js' });
  assert.match(end, /--- Comments on save\.js \(1\) ---\n1\. Line 3, on “write\(file\)”: What if it fails\? — you\n   ↳ Wrap it in try\/catch\. — Claude/);
  assert.doesNotMatch(end, /done/);
  assert.match(withComments(text, [c, r], { resolved: true }), /\(resolved\)/);
  const md = withComments('# T\n', [newComment('# T\n', 0, 3, 'Title?', { now: T0 })], { markdown: true });
  assert.match(md, /---\n\n\*\*Comments \(1\)\*\*\n\n1\. Line 1/);
  const inline = withComments(text, [c], { mode: 'inline', tokens: { line: '//' } });
  assert.equal(inline.split('\n')[2], '  // Comment on “write(file)” (you): What if it fails?');
  assert.equal(inline.split('\n')[3], '  // Reply (Claude): Wrap it in try/catch.');
  assert.equal(inline.split('\n')[4], '  write(file);');
  const html = withComments('<p>Hi</p>', [newComment('<p>Hi</p>', 3, 5, 'Hello?', { now: T0 })], { mode: 'inline', tokens: { block: { open: '<!--', close: '-->' } } });
  assert.equal(html.split('\n')[0], '<!-- Comment on “Hi” (you): Hello? -->');
  assert.equal(withComments('plain', [newComment('plain', 0, 5, 'x', { now: T0 })], { mode: 'inline' }).split('\n')[0], '[Comment (you): x]');
  assert.equal(withComments(text, []), text);
  assert.equal(commentsWithin([c], 0, at).length, 0);
  assert.equal(commentsWithin([c], at + 2, at + 3).length, 1);
  assert.match(commentsList([c], { markdown: true }), /\n   - Wrap it/);
});

test('the model: comments from its review placed by their quotes, replies in a thread', () => {
  const messages = reviewMessages({ name: 'save.js', text, focus: 'errors' });
  assert.match(messages[0].content, /"quote"/);
  assert.match(messages[1].content, /What to look at: errors/);
  const reply = 'Here:\n```json\n{"comments":[{"quote":"write(file)","comment":"No error handling."},{"quote":"not in the file","comment":"x"},{"quote":"  const a = 1;","comment":"Unused?"},{"quote":"write(file)","comment":"twice"}]}\n```';
  const got = parseReview(reply, text);
  assert.deepEqual(got.map((g) => [text.slice(g.from, g.to), g.text]), [['write(file)', 'No error handling.'], ['const a = 1;', 'Unused?']]);
  assert.deepEqual(parseReview('nonsense', text), []);
  const c = newComment(text, text.indexOf('write'), text.indexOf('write') + 5, 'Why?', { now: T0 });
  const thread = replyMessages({ name: 'save.js', text, comment: c });
  assert.match(thread[1].content, /3:   write\(file\);/);
  assert.match(thread[1].content, /Person: Why\?/);
});
