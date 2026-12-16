// Folder comparisons (the page's folder comparison tab): both folders listed as mirrors list
// them ({ rel: { dir, size, mtimeMs } }: this computer through fs, servers through
// remote.cjs), files compared byte for byte, and paths made from a folder and a relative
// path (plain names only). main.cjs checks the folders and does the copies. Tested.
const fs = require('node:fs');
const nodePath = require('node:path');
const { walkLocal } = require('./mirror.cjs');
const { SKIP_DIRS } = require('./findInFolder.cjs');

const MAX_ENTRIES = 50000;
const SAME_MAX = 20 * 1024 * 1024;

/** What a listing leaves out: `.git`, `node_modules`… unless `all`; dot names unless `hidden`; partial transfers. */
function skipper({ all = false, hidden = true } = {}) {
  return (rel) => {
    const name = rel.slice(rel.lastIndexOf('/') + 1);
    if (/\.part-[0-9a-f]{6}$/.test(name)) return true;
    if (!all && SKIP_DIRS.has(name)) return true;
    return !hidden && name.startsWith('.');
  };
}

/** A relative path made of plain names: never .., never empty parts, no backslashes. */
const safeRel = (rel) => typeof rel === 'string' && rel.length > 0 && rel.length < 4096 && rel.split('/').every((p) => p && p !== '.' && p !== '..' && !/[\\\0]/.test(p));

/** `rel` inside `root`: a server's path (remote://…) or one here. */
function joinRel(root, rel, isRemote) {
  if (!safeRel(rel)) throw new Error('That is not a path inside the folder.');
  return isRemote(root) ? `${root.replace(/\/+$/, '')}/${rel}` : nodePath.join(root, ...rel.split('/'));
}

/** Everything under a folder, here or on a server, without what `skip` leaves out. */
async function listSide(root, { remote, isRemote, skip, max = MAX_ENTRIES }) {
  try {
    return isRemote(root) ? await remote.listTree(root, skip, max) : walkLocal(root, skip, max);
  } catch (err) {
    if (/^Too many files/.test(err.message)) throw new Error(`More than ${max.toLocaleString()} files and folders: compare a folder further down.`);
    throw err;
  }
}

async function readSide(file, { remote, isRemote, max }) {
  if (isRemote(file)) return remote.readBytes(file, max);
  if (fs.statSync(file).size > max) throw new Error('too large');
  return fs.readFileSync(file);
}

/** Whether two files hold the same bytes; null when one could not be read (or is larger than `max`). */
async function sameFiles(a, b, { remote, isRemote, max = SAME_MAX }) {
  try {
    const [x, y] = await Promise.all([readSide(a, { remote, isRemote, max }), readSide(b, { remote, isRemote, max })]);
    return Buffer.from(x).equals(Buffer.from(y));
  } catch {
    return null;
  }
}

/**
 * The names `paths` would take in `dir` that are there already (0.59, the Already there dialog):
 * { name, source, target, sizes: [there, coming], kind: 'same' | 'differs' | 'folder' | 'kind' |
 * 'unknown' }. Sizes first; files of the same size compared by `same` (bytes) while `budget` lasts
 * and each is at most SAME_MAX. `entryAt(p)` → { dir, size } | null.
 */
async function existingRows(paths, dir, { entryAt, same, childOf, nameOf, budget = 64 * 1024 * 1024 }) {
  const out = [];
  for (const p of paths) {
    if (typeof p !== 'string' || !p) continue;
    const target = childOf(dir, nameOf(p));
    if (target === p) continue;
    const [a, b] = await Promise.all([entryAt(p), entryAt(target)]);
    if (!a || !b) continue;
    const row = { name: nameOf(p), source: p, target, sizes: [b.dir ? null : b.size, a.dir ? null : a.size] };
    if (a.dir || b.dir) row.kind = a.dir && b.dir ? 'folder' : 'kind';
    else if (a.size !== b.size) row.kind = 'differs';
    else if (a.size > SAME_MAX || a.size * 2 > budget) row.kind = 'unknown';
    else {
      budget -= a.size * 2;
      const got = await same(p, target);
      row.kind = got === null ? 'unknown' : got ? 'same' : 'differs';
    }
    out.push(row);
  }
  return out;
}

/** Relative paths grouped by the folder they go into (its relative path; '' = the top). */
function byParent(rels) {
  const groups = new Map();
  for (const rel of rels) {
    const parent = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push(rel);
  }
  return groups;
}

/**
 * Only some places under a folder listed again (0.66.1: after a copy into the comparison, the side it
 * went to, not both whole trees: on FTP every file of a full listing costs a command). `rels` are
 * places whose folder is there; each is listed as listSide lists (a folder with everything under it).
 * Returns { entries: { rel: { dir, size, mtimeMs } }, gone: [rels not there] }. One listing per
 * folder holding them; a server's file whose listing gives its time only to the minute is asked for
 * its exact one, as listSide does.
 */
async function listParts(root, rels, { remote, isRemote, skip, max = MAX_ENTRIES }) {
  const entries = {};
  const gone = [];
  let count = 0;
  const add = (rel, e) => {
    entries[rel] = e;
    if (++count > max) throw new Error(`More than ${max.toLocaleString()} files and folders: compare a folder further down.`);
  };
  for (const [parent, list] of byParent(rels)) {
    const dir = parent ? joinRel(root, parent, isRemote) : root;
    const names = new Map(list.map((rel) => [rel.slice(rel.lastIndexOf('/') + 1), rel]));
    const found = new Map();
    if (isRemote(root)) {
      for (const e of (await remote.list(dir)).entries) if (names.has(e.name) && !e.link) found.set(e.name, e);
    } else {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!names.has(e.name) || e.isSymbolicLink() || !(e.isFile() || e.isDirectory())) continue;
        const st = fs.statSync(nodePath.join(dir, e.name));
        found.set(e.name, { dir: e.isDirectory(), size: e.isFile() ? st.size : 0, mtimeMs: Math.round(st.mtimeMs) });
      }
    }
    for (const [name, rel] of names) {
      const e = found.get(name);
      if (!e || skip(rel)) {
        gone.push(rel);
        continue;
      }
      const full = joinRel(root, rel, isRemote);
      let mtimeMs = e.mtimeMs ?? 0;
      if (!e.dir && e.approxTime) mtimeMs = (await remote.entry(full).catch(() => null))?.mtimeMs ?? 0;
      add(rel, { dir: Boolean(e.dir), size: e.dir ? 0 : (e.size ?? 0), mtimeMs });
      if (!e.dir) continue;
      const inner = await listSide(full, { remote, isRemote, skip: (r) => skip(`${rel}/${r}`), max: max - count }).catch((err) => {
        throw /^More than/.test(err.message) ? new Error(`More than ${max.toLocaleString()} files and folders: compare a folder further down.`) : err;
      });
      for (const [r, x] of Object.entries(inner)) add(`${rel}/${r}`, x);
    }
  }
  return { entries, gone };
}

module.exports = { skipper, safeRel, joinRel, listSide, listParts, sameFiles, existingRows, byParent, MAX_ENTRIES, SAME_MAX };
