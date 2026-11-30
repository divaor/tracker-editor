// Puts the draw.io editor (jgraph/drawio, Apache-2.0) into app/vendor/drawio/ for diagrams
// (.drawio files) shown as diagrams in Tinta. Run with `npm run drawio` (`npm run vendor` runs it
// too); the release, Pages and CI workflows run it before they package the app.
//
// The folder is not committed (git-ignored: about 45 MB): this fetches the pinned tag with git
// (a sparse, blobless clone: only the files kept below are downloaded), checks it is the pinned
// commit, and copies what the editor needs in embed mode. Without the folder the app opens
// diagrams as text and says the diagram editor is not in this build.
//
// What is kept was found by running the editor (embed mode, the shape libraries, More shapes,
// search, export) and listing what it asked for: the bundled scripts, the shape libraries and their
// pictures, the styles, the English, Spanish and Portuguese strings. Left out: source maps, the
// unminified sources (js/diagramly, js/grapheditor, mxgraph/src), templates (New from template),
// math (MathJax), the other 57 languages, cloud storage clients, the viewer and integration
// bundles, the service worker and server parts (WEB-INF).
//
// Then Tinta's own files (vendor-src/drawio/) go over draw.io's: tinta.html (the page the app
// frames, with its CSP), js/PreConfig.js and js/PostConfig.js (embed mode, nothing online).
// files.json lists every file; version.json says which draw.io it is (the app reads it to know the
// editor is there).
//
//   node scripts/drawio.mjs            fetch (or reuse .cache/drawio/<commit>) and copy
//   node scripts/drawio.mjs --from DIR use a checkout of the tag at DIR (its commit is checked)
//   node scripts/drawio.mjs --out DIR  copy into DIR instead of app/vendor/drawio
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

export const DRAWIO = {
  repo: 'https://github.com/jgraph/drawio',
  tag: 'v32.7.10',
  commit: '7afea0175e310a1d0ac2dad8ccc3b4ada0b01b38',
};

// Under src/main/webapp/ (folders end with /).
export const KEEP = [
  'js/bootstrap.js',
  'js/main.js',
  'js/app.min.js',
  'js/extensions.min.js',
  'js/stencils.min.js',
  'js/shapes-14-6-5.min.js',
  'js/orgchart.min.js',
  'js/orgchart/',
  'js/plantuml/',
  'js/gliffy/',
  'styles/',
  'mxgraph/css/',
  'mxgraph/images/',
  'images/',
  'img/',
  'shapes/',
  'stencils/',
  'resources/dia.txt',
  'resources/dia_es.txt',
  'resources/dia_pt.txt',
  'resources/dia_pt-br.txt',
];
// Never copied, inside the folders kept.
export const SKIP = /(\.map|(^|\/)README\.md|(^|\/)CONTRIBUTING\.md)$/;
// Tinta's own files, from vendor-src/drawio/ (published path ← source).
export const OWN = { 'tinta.html': 'tinta.html', 'js/PreConfig.js': 'PreConfig.js', 'js/PostConfig.js': 'PostConfig.js' };
const WEBAPP = 'src/main/webapp';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

/** A checkout of the pinned commit with the kept files: reused from the cache, else fetched. */
function checkout(dir) {
  if (existsSync(path.join(dir, '.git'))) {
    const head = git(['rev-parse', 'HEAD'], dir);
    if (head !== DRAWIO.commit) throw new Error(`${dir} is at ${head}, not draw.io ${DRAWIO.tag} (${DRAWIO.commit})`);
    if (existsSync(path.join(dir, WEBAPP, 'js', 'app.min.js'))) return dir;
  } else {
    console.log(`Fetching draw.io ${DRAWIO.tag} from ${DRAWIO.repo}…`);
    rmSync(dir, { recursive: true, force: true });
    git(['clone', '--quiet', '--depth', '1', '--branch', DRAWIO.tag, '--filter=blob:none', '--no-checkout', DRAWIO.repo, dir]);
    const head = git(['rev-parse', 'HEAD'], dir);
    // A tag can be moved; the commit cannot.
    if (head !== DRAWIO.commit) throw new Error(`draw.io ${DRAWIO.tag} is ${head} now, not the pinned ${DRAWIO.commit}: check the release, then update DRAWIO in scripts/drawio.mjs`);
  }
  // Only what is kept is downloaded (blobless clone + sparse checkout).
  const patterns = ['/LICENSE', ...KEEP.map((p) => `/${WEBAPP}/${p}`), '!*.map'];
  git(['sparse-checkout', 'set', '--no-cone', ...patterns], dir);
  git(['checkout', '--quiet', DRAWIO.commit], dir);
  return dir;
}

async function filesUnder(dir, rel = '') {
  const out = [];
  for (const entry of await readdir(path.join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await filesUnder(dir, p)));
    else if (entry.isFile()) out.push(p);
  }
  return out;
}

export async function copyEditor(source, out) {
  const webapp = path.join(source, WEBAPP);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const files = [];
  for (const kept of KEEP) {
    const from = path.join(webapp, kept);
    if (!existsSync(from)) throw new Error(`draw.io ${DRAWIO.tag} has no ${kept}: update KEEP in scripts/drawio.mjs`);
    const list = kept.endsWith('/') ? (await filesUnder(webapp, kept.slice(0, -1))) : [kept];
    for (const rel of list) {
      if (SKIP.test(rel)) continue;
      await mkdir(path.dirname(path.join(out, rel)), { recursive: true });
      await cp(path.join(webapp, rel), path.join(out, rel));
      files.push(rel);
    }
  }
  await cp(path.join(source, 'LICENSE'), path.join(out, 'LICENSE'));
  files.push('LICENSE');
  for (const [to, from] of Object.entries(OWN)) {
    await cp(path.join(root, 'vendor-src', 'drawio', from), path.join(out, to));
    if (!files.includes(to)) files.push(to);
  }
  files.push('version.json', 'files.json');
  files.sort();
  let bytes = 0;
  for (const f of files) if (f !== 'files.json' && f !== 'version.json') bytes += (await stat(path.join(out, f))).size;
  await writeFile(path.join(out, 'version.json'), `${JSON.stringify({ tag: DRAWIO.tag, commit: DRAWIO.commit, files: files.length, bytes }, null, 2)}\n`);
  await writeFile(path.join(out, 'files.json'), `${JSON.stringify(files, null, 2)}\n`);
  return { files: files.length, bytes };
}

async function main(argv) {
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : null;
  };
  const out = path.resolve(arg('--out') ?? path.join(root, 'app', 'vendor', 'drawio'));
  const from = arg('--from');
  const source = from ? checkout(path.resolve(from)) : checkout(path.join(root, '.cache', 'drawio', DRAWIO.commit));
  const { files, bytes } = await copyEditor(source, out);
  const was = JSON.parse(await readFile(path.join(out, 'version.json'), 'utf8'));
  console.log(`${path.relative(root, out) || out} <- draw.io ${was.tag} (${was.commit.slice(0, 12)}): ${files} files, ${(bytes / 1048576).toFixed(1)} MB`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
