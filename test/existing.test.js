// The Already there dialog (0.59): app/js/existing.js (its words and the unified diff of two
// texts), electron/folderCompare.cjs existingRows on real files, and ui/menu.js's submenu helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { childIn, existingSummary, existingWords, existsOptions, MERGE_FILE_WAYS, offersMerge, showsLines, unifiedRows } from '../app/js/existing.js';
import { flatItems, submenu, tidyItems } from '../app/js/ui/menu.js';

const require = createRequire(import.meta.url);
const folderCompare = require('../electron/folderCompare.cjs');

test('paths inside a folder: here, Windows and on servers', () => {
  assert.equal(childIn('/srv/app', 'a.txt'), '/srv/app/a.txt');
  assert.equal(childIn('/', 'a.txt'), '/a.txt');
  assert.equal(childIn('C:\\Users\\me', 'a.txt'), 'C:\\Users\\me\\a.txt');
  assert.equal(childIn('remote://abc/home/me', 'a.txt'), 'remote://abc/home/me/a.txt');
});

test('words: same, different by size or by bytes, folders, not compared; together', () => {
  assert.equal(existingWords({ kind: 'same' }).tone, 'ok');
  assert.match(existingWords({ kind: 'differs', sizes: [4200, 3900] }).detail, /4\.1 KB there, 3\.8 KB coming in/);
  assert.equal(existingWords({ kind: 'differs', sizes: [10, 10] }).detail, 'The same size, other bytes');
  assert.equal(existingWords({ kind: 'folder' }).text, 'Folder');
  assert.equal(existingWords({ kind: 'unknown' }).text, 'Not compared');
  assert.deepEqual(existingSummary([{ kind: 'same' }]), { allSame: true, text: 'It holds the same as the one coming in: Skip changes nothing.' });
  assert.equal(existingSummary([{ kind: 'same' }, { kind: 'same' }]).allSame, true);
  assert.deepEqual(existingSummary([{ kind: 'same' }, { kind: 'differs' }, { kind: 'unknown' }]), { allSame: false, text: '1 the same, 1 different, 1 not compared.' });
  assert.deepEqual(existingSummary([{ kind: 'checking' }]), { allSame: false, text: '' }, 'nothing said while comparing');
  assert.equal(existingSummary([{ kind: 'same' }], 3).allSame, false, 'only some of the names compared');
  const isText = (n) => n.endsWith('.js');
  assert.equal(showsLines({ kind: 'differs', name: 'a.js', sizes: [10, 20] }, { isText }), true);
  assert.equal(showsLines({ kind: 'differs', name: 'a.png', sizes: [10, 20] }, { isText }), false);
  assert.equal(showsLines({ kind: 'same', name: 'a.js', sizes: [10, 10] }, { isText }), false);
  assert.equal(showsLines({ kind: 'differs', name: 'a.js', sizes: [10, 5e6] }, { isText }), false, 'too large');
});

test('the lines that differ: context around each change, gaps, numbers on both sides', () => {
  const there = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].join('\n');
  const coming = ['one', 'two', 'THREE', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'].join('\n');
  const { rows, changes, endsOnly } = unifiedRows(there, coming);
  assert.equal(endsOnly, false);
  assert.equal(changes, 3);
  const kinds = rows.map((r) => r.kind).join(' ');
  assert.equal(kinds, 'ctx ctx del add ctx ctx gap ctx ctx add');
  assert.deepEqual(rows[2], { kind: 'del', text: 'three', a: 3 });
  assert.deepEqual(rows[3], { kind: 'add', text: 'THREE', b: 3 });
  assert.deepEqual(rows[6], { kind: 'gap', skipped: 3 });
  assert.deepEqual(rows[7], { kind: 'ctx', text: 'nine', a: 9, b: 9 });
  assert.deepEqual(rows.at(-1), { kind: 'add', text: 'eleven', b: 11 });
  // Lines moved by an insertion keep both numbers right.
  const r2 = unifiedRows('a\nb\nc', 'x\na\nb\nc').rows;
  assert.deepEqual(r2, [{ kind: 'add', text: 'x', b: 1 }, { kind: 'ctx', text: 'a', a: 1, b: 2 }, { kind: 'ctx', text: 'b', a: 2, b: 3 }, { kind: 'gap', skipped: 1 }]);
  // Only the line endings differ.
  assert.equal(unifiedRows('a\r\nb\r\n', 'a\nb\n').endsOnly, true);
  // Long ones are cut, the rest counted.
  const many = unifiedRows(Array.from({ length: 500 }, (_, i) => `a${i}`).join('\n'), Array.from({ length: 500 }, (_, i) => `b${i}`).join('\n'), { max: 50 });
  assert.equal(many.rows.length, 50);
  assert.ok(many.more > 900);
});

test('what is there next to what comes in, on real files: same, different, folders, not there', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'existing-')));
  const src = path.join(dir, 'src');
  const dst = path.join(dir, 'dst');
  fs.mkdirSync(src);
  fs.mkdirSync(dst);
  const put = (p, t) => fs.writeFileSync(p, t);
  put(path.join(src, 'same.txt'), 'hello\n');
  put(path.join(dst, 'same.txt'), 'hello\n');
  put(path.join(src, 'size.txt'), 'longer text\n');
  put(path.join(dst, 'size.txt'), 'short\n');
  put(path.join(src, 'bytes.txt'), 'abc\n');
  put(path.join(dst, 'bytes.txt'), 'abd\n');
  put(path.join(src, 'new.txt'), 'x');
  fs.mkdirSync(path.join(src, 'dir'));
  fs.mkdirSync(path.join(dst, 'dir'));
  put(path.join(src, 'mixed'), 'a file');
  fs.mkdirSync(path.join(dst, 'mixed'));
  put(path.join(src, 'big.txt'), 'a'.repeat(1000));
  put(path.join(dst, 'big.txt'), 'b'.repeat(1000));
  const entryAt = async (p) => {
    try {
      const st = fs.statSync(p);
      return { dir: st.isDirectory(), size: st.size };
    } catch {
      return null;
    }
  };
  const opts = { entryAt, childOf: (d, n) => path.join(d, n), nameOf: (p) => path.basename(p), same: (a, b) => folderCompare.sameFiles(a, b, { remote: null, isRemote: () => false }) };
  const names = ['same.txt', 'size.txt', 'bytes.txt', 'new.txt', 'dir', 'mixed', 'big.txt'];
  const rows = await folderCompare.existingRows(names.map((n) => path.join(src, n)), dst, opts);
  const kinds = Object.fromEntries(rows.map((r) => [r.name, r.kind]));
  assert.deepEqual(kinds, { 'same.txt': 'same', 'size.txt': 'differs', 'bytes.txt': 'differs', dir: 'folder', mixed: 'kind', 'big.txt': 'differs' });
  assert.deepEqual(rows.find((r) => r.name === 'size.txt').sizes, [6, 12], 'there first, then coming in');
  assert.equal(rows.find((r) => r.name === 'same.txt').target, path.join(dst, 'same.txt'));
  // Past the budget, same-size files are left not compared.
  const tight = await folderCompare.existingRows([path.join(src, 'big.txt')], dst, { ...opts, budget: 100 });
  assert.equal(tight[0].kind, 'unknown');
  // A file into its own folder is not "already there".
  assert.deepEqual(await folderCompare.existingRows([path.join(dst, 'same.txt')], dst, opts), []);
});

test('submenus: one item is that item; none is nothing; the filter looks inside', () => {
  const a = { label: 'A', run() {} };
  const b = { label: 'B', run() {} };
  assert.equal(submenu('Group', 'x', [false, null]), null);
  assert.equal(submenu('Group', 'x', [false, a]), a);
  assert.deepEqual(submenu('Group', 'x', [a, { separator: true }, b]).items, [a, { separator: true }, b]);
  assert.equal(submenu('Group', 'x', [a], { keep: true }).items.length, 1);
  assert.deepEqual(tidyItems([{ separator: true }, a, { separator: true }, { separator: true }, b, { separator: true }]), [a, { separator: true }, b]);
  const flat = flatItems([a, submenu('New', 'plus', [b, { label: 'C', run() {} }]), { separator: true }, { heading: true, label: 'H' }]);
  assert.deepEqual(flat.map((i) => `${(i.path ?? []).join('/')}:${i.label}`), [':A', 'New:B', 'New:C']);
});

test('Merge (0.66.1): offered when a folder is there; the answer as a copy\'s options', () => {
  assert.equal(offersMerge([{ kind: 'same' }, { kind: 'differs' }]), false);
  assert.equal(offersMerge([{ kind: 'checking' }, { kind: 'folder' }]), true);
  assert.deepEqual(existsOptions('replace'), { onExists: 'replace' });
  assert.deepEqual(existsOptions('skip'), { onExists: 'skip' });
  assert.deepEqual(existsOptions(undefined), { onExists: 'keep' });
  assert.deepEqual(existsOptions('nonsense'), { onExists: 'keep' });
  assert.deepEqual(existsOptions('merge'), { onExists: 'merge', files: 'replace' });
  assert.deepEqual(existsOptions('merge:skip'), { onExists: 'merge', files: 'skip' });
  assert.deepEqual(existsOptions('merge:keep'), { onExists: 'merge', files: 'keep' });
  assert.deepEqual(existsOptions('merge:rm'), { onExists: 'merge', files: 'replace' });
  assert.deepEqual(MERGE_FILE_WAYS.map((w) => w.id), ['replace', 'skip', 'keep']);
});
