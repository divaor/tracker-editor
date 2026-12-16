// Copies and moves into a folder that has some of the names already (electron/placeExisting.cjs):
// keep, skip, replace and merge (0.66.1), on real folders with folders.cjs's copy and move.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createPlacer, fileWayOf } = require('../electron/placeExisting.cjs');
const folders = require('../electron/folders.cjs');

const trashed = [];
const place = createPlacer({
  async takenNames(dir) {
    return { has: (n) => fs.existsSync(path.join(dir, n)), isDir: (n) => fs.statSync(path.join(dir, n)).isDirectory() };
  },
  inFolder: (p, dir) => path.resolve(path.dirname(p)) === path.resolve(dir),
  relation(source, target) {
    const [a, b] = [fs.realpathSync(source), fs.realpathSync(target)];
    if (a === b) return 'same';
    return a.startsWith(`${b}${path.sep}`) ? 'inside' : null; // the source inside the target
  },
  async entryAt(p) {
    try {
      return { dir: fs.statSync(p).isDirectory() };
    } catch {
      return null;
    }
  },
  childrenOf: async (dir) => fs.readdirSync(dir).map((n) => path.join(dir, n)),
  childOf: (dir, name) => path.join(dir, name),
  nameOf: (p) => path.basename(p),
  isRemote: () => false,
  async replaceWith(_dir, target, made) {
    trashed.push(target);
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(made, target);
    return target;
  },
});
const copy = (sources, into) => folders.copyInto(sources, into);
const move = (sources, into) => folders.moveInto(sources, into);
const emptied = async (p) => {
  if (!fs.readdirSync(p).length) fs.rmdirSync(p);
};

function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'place-existing-'));
  for (const [rel, text] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    if (text !== null) fs.writeFileSync(p, text);
    else fs.mkdirSync(p, { recursive: true });
  }
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const listAll = (root) => {
  const out = [];
  const walk = (d, pre) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = pre ? `${pre}/${e.name}` : e.name;
      if (e.isDirectory()) {
        out.push(`${rel}/`);
        walk(path.join(d, e.name), rel);
      } else out.push(rel);
    }
  };
  walk(root, '');
  return out;
};

// The case that came up: a release folder with one new file copied over the folder on the server.
function release() {
  return tree({
    'new/app/Dev_Files/index.php': 'new index',
    'new/app/Dev_Files/a.txt': 'a, changed',
    'new/app/Dev_Files/sub/d.txt': 'd',
    'new/app/top.txt': 'top, new',
    'there/Dev_Files/a.txt': 'a, old',
    'there/Dev_Files/b.txt': 'b',
    'there/Dev_Files/sub/c.txt': 'c',
    'there/top.txt': 'top, old',
  });
}

test('merge: a folder there takes what the one coming in holds, at every level', async () => {
  const root = release();
  const from = path.join(root, 'new/app/Dev_Files');
  const there = path.join(root, 'there');
  const done = await place([from], there, 'merge', copy, fileWayOf({ files: 'replace' }));
  assert.deepEqual(listAll(path.join(there, 'Dev_Files')), ['a.txt', 'b.txt', 'index.php', 'sub/', 'sub/c.txt', 'sub/d.txt']);
  assert.equal(read(there, 'Dev_Files/a.txt'), 'a, changed');
  assert.equal(read(there, 'Dev_Files/b.txt'), 'b');
  assert.equal(read(there, 'Dev_Files/sub/c.txt'), 'c');
  assert.ok(done.length >= 3 && done.every((r) => r.merged));
  assert.ok(done.some((r) => r.to === path.join(there, 'Dev_Files', 'index.php')));
  // The copy left the source as it was.
  assert.deepEqual(listAll(from), ['a.txt', 'index.php', 'sub/', 'sub/d.txt']);
});

test('merge: files there kept (skip) or both kept, as asked', async () => {
  let root = release();
  await place([path.join(root, 'new/app/Dev_Files')], path.join(root, 'there'), 'merge', copy, fileWayOf({ files: 'skip' }));
  assert.equal(read(root, 'there/Dev_Files/a.txt'), 'a, old');
  assert.equal(read(root, 'there/Dev_Files/index.php'), 'new index');
  root = release();
  await place([path.join(root, 'new/app/Dev_Files')], path.join(root, 'there'), 'merge', copy, fileWayOf({ files: 'keep' }));
  assert.equal(read(root, 'there/Dev_Files/a.txt'), 'a, old');
  assert.equal(read(root, 'there/Dev_Files/a (2).txt'), 'a, changed');
});

test('merge: files among what is coming follow the same choice; a file and a folder of one name are both kept', async () => {
  const root = release();
  fs.writeFileSync(path.join(root, 'new/app/b.txt'), 'b as a file');
  fs.mkdirSync(path.join(root, 'there/b.txt-dir'));
  fs.mkdirSync(path.join(root, 'new/app/folder-or-file'));
  fs.writeFileSync(path.join(root, 'there/folder-or-file'), 'a file');
  const names = ['Dev_Files', 'top.txt', 'folder-or-file'].map((n) => path.join(root, 'new/app', n));
  await place(names, path.join(root, 'there'), 'merge', copy, fileWayOf({ files: 'replace' }));
  assert.equal(read(root, 'there/top.txt'), 'top, new');
  assert.equal(read(root, 'there/folder-or-file'), 'a file');
  assert.ok(fs.statSync(path.join(root, 'there/folder-or-file (2)')).isDirectory());
});

test('merge on a move: what went is gone from where it was; folders left empty go too, skipped files stay', async () => {
  let root = release();
  await place([path.join(root, 'new/app/Dev_Files')], path.join(root, 'there'), 'merge', move, { ...fileWayOf({ files: 'replace' }), emptied });
  assert.equal(fs.existsSync(path.join(root, 'new/app/Dev_Files')), false);
  assert.deepEqual(listAll(path.join(root, 'there/Dev_Files')), ['a.txt', 'b.txt', 'index.php', 'sub/', 'sub/c.txt', 'sub/d.txt']);
  root = release();
  await place([path.join(root, 'new/app/Dev_Files')], path.join(root, 'there'), 'merge', move, { ...fileWayOf({ files: 'skip' }), emptied });
  assert.deepEqual(listAll(path.join(root, 'new/app/Dev_Files')), ['a.txt']);
  assert.equal(read(root, 'there/Dev_Files/a.txt'), 'a, old');
  assert.equal(read(root, 'there/Dev_Files/sub/d.txt'), 'd');
});

test('replace and keep stay as they were: the folder there is replaced whole, or both kept', async () => {
  let root = release();
  trashed.length = 0;
  await place([path.join(root, 'new/app/Dev_Files')], path.join(root, 'there'), 'replace', copy);
  assert.deepEqual(listAll(path.join(root, 'there/Dev_Files')), ['a.txt', 'index.php', 'sub/', 'sub/d.txt']);
  assert.deepEqual(trashed, [path.join(root, 'there/Dev_Files')]);
  root = release();
  await place([path.join(root, 'new/app/Dev_Files')], path.join(root, 'there'), 'keep', copy);
  assert.ok(fs.existsSync(path.join(root, 'there/Dev_Files (2)/index.php')));
  assert.equal(read(root, 'there/Dev_Files/a.txt'), 'a, old');
});

test('merge: a folder onto the folder holding it is refused; into its own folder it is a copy beside it', async () => {
  const root = release();
  const done = await place([path.join(root, 'there/Dev_Files')], path.join(root, 'there'), 'merge', copy);
  assert.deepEqual(done.map((r) => path.basename(r.to)), ['Dev_Files - Copy']);
  fs.mkdirSync(path.join(root, 'there/Dev_Files/Dev_Files'));
  await assert.rejects(place([path.join(root, 'there/Dev_Files/Dev_Files')], path.join(root, 'there'), 'merge', copy), /cannot replace the folder it is in/);
});

test('fileWayOf: only the known ways', () => {
  assert.deepEqual(fileWayOf({ files: 'skip' }), { files: 'skip' });
  assert.deepEqual(fileWayOf({ files: 'rm -rf' }), { files: 'replace' });
  assert.deepEqual(fileWayOf(undefined), { files: 'replace' });
});
