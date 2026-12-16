'use strict';
// Copies and moves into a folder that has some of the names already (main.cjs's folder:copy,
// folder:move and folder:copy-in, here, on servers and between them). The page asks first
// ('folder:existing', the Already there dialog); `onExists` says what happens to those names:
//   'keep'    both kept: the new one gets " (2)" (the copy or move functions do that);
//   'skip'    left out;
//   'replace' the new one goes in under a free name first, and only then does the old one go
//             (`replaceWith`: to the Recycle Bin here, deleted on a server) and the new one take
//             its name. A folder on a server is never replaced (what only it holds would be lost
//             for good): both are kept;
//   'merge'   (0.66.1) a folder going where a folder of that name is already puts what it holds
//             into that one, at every level, as Windows Explorer's Merge: what only the new one
//             has is added and the rest stays; a file whose name is there already goes as `files`
//             says ('replace', 'keep' both, 'skip'); a file and a folder of one name are both kept.
// Nothing is replaced by itself or by something inside it.

const FILE_WAYS = ['replace', 'keep', 'skip'];

/**
 * `io`: { takenNames(dir) → { has(name), isDir(name) }, inFolder(p, dir), relation(source, target)
 * → 'same' | 'inside' | null, entryAt(p) → { dir } | null, childrenOf(dir) → paths, childOf(dir,
 * name), nameOf(p), isRemote(p), replaceWith(dir, old, made, name) → the path it now has }.
 * Returns `place(paths, dir, onExists, run, { files, emptied })`: `run(sources, into)` copies or
 * moves into a folder and returns [{ from, to }]; what a merge put inside a folder there is marked
 * `merged`; `emptied(folder)` is called with a move's source folder once its contents have gone.
 */
function createPlacer(io) {
  async function place(paths, dir, onExists, run, { files = 'replace', emptied = null } = {}) {
    const merging = onExists === 'merge';
    const way = merging ? (FILE_WAYS.includes(files) ? files : 'replace') : onExists;
    const taken = merging || way === 'skip' || way === 'replace' ? await io.takenNames(dir) : null;
    const sources = [];
    const replacing = new Set();
    const merges = [];
    for (const p of paths) {
      const name = io.nameOf(p);
      if (!taken || io.inFolder(p, dir) || !taken.has(name)) {
        sources.push(p);
        continue;
      }
      const how = io.relation(p, io.childOf(dir, name));
      if (how === 'same') continue;
      if (how === 'inside') throw new Error(`${name} cannot replace the folder it is in.`);
      const thereIsDir = taken.isDir(name);
      if (merging) {
        const comingIsDir = Boolean((await io.entryAt(p))?.dir);
        if (thereIsDir && comingIsDir) {
          merges.push(p);
          continue;
        }
        // A file and a folder of one name: both kept (the new one gets a number).
        if (thereIsDir !== comingIsDir) {
          sources.push(p);
          continue;
        }
      }
      if (way === 'skip') continue;
      sources.push(p);
      if (way === 'replace' && !(io.isRemote(dir) && thereIsDir)) replacing.add(p);
    }
    const results = sources.length ? await run(sources, dir) : [];
    for (const r of results) {
      if (!replacing.has(r.from)) continue;
      const name = io.nameOf(r.from);
      const target = io.childOf(dir, name);
      if (r.to === target) continue;
      try {
        r.to = await io.replaceWith(dir, target, r.to, name);
      } catch (err) {
        r.kept = err.message;
      }
    }
    for (const p of merges) {
      const inner = await place(await io.childrenOf(p), io.childOf(dir, io.nameOf(p)), 'merge', run, { files: way, emptied });
      for (const r of inner) results.push({ ...r, merged: true });
      if (emptied) await Promise.resolve(emptied(p)).catch(() => {});
    }
    return results;
  }
  return place;
}

/** The options a copy or move takes from the page: `files` for a merge. */
const fileWayOf = (opts) => ({ files: FILE_WAYS.includes(opts?.files) ? opts.files : 'replace' });

module.exports = { createPlacer, fileWayOf, FILE_WAYS };
