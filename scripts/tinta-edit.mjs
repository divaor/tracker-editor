#!/usr/bin/env node
// Builds tinta-edit (tinta-edit/, Go) for every system it ships for, into out/tinta-edit/<os>-<arch>/
// (git-ignored; the installers carry it as resources/tinta-edit), stamped with package.json's version.
//
//   node scripts/tinta-edit.mjs                 every target
//   node scripts/tinta-edit.mjs --here          only this computer's (for npm start)
//   node scripts/tinta-edit.mjs --assets DIR    also the release's portable downloads and SHA256SUMS
//
// Needs Go (go.dev/dl, the version tinta-edit/go.mod names or newer); nothing else, no cgo.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const te = require('../electron/tintaEdit.cjs');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'tinta-edit');
const out = path.join(root, 'out', te.NAME);
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const args = process.argv.slice(2);
const here = args.includes('--here');
const assetsAt = args.indexOf('--assets');
const assets = assetsAt >= 0 ? path.resolve(args[assetsAt + 1] ?? '') : null;
if (assetsAt >= 0 && !args[assetsAt + 1]) {
  console.error('--assets needs a folder');
  process.exit(2);
}

function findGo() {
  const names = process.platform === 'win32' ? ['go.exe'] : ['go'];
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter), process.env.GOROOT && path.join(process.env.GOROOT, 'bin'), '/usr/local/go/bin', '/opt/homebrew/bin', 'C:\\Program Files\\Go\\bin'].filter(Boolean);
  for (const d of dirs) for (const n of names) if (fs.existsSync(path.join(d, n))) return path.join(d, n);
  return null;
}

const go = findGo();
if (!go) {
  console.error('tinta-edit needs Go to build (https://go.dev/dl). Tinta works without it: the tinta-edit command is left out.');
  process.exit(1);
}

let targets = te.TARGETS;
if (here) {
  const t = te.targetOf(process.platform, process.arch);
  if (!t) {
    console.error(`No tinta-edit build for ${process.platform}/${process.arch}.`);
    process.exit(1);
  }
  targets = [t];
}

fs.mkdirSync(out, { recursive: true });
const ldflags = `-s -w -X main.version=${version}`;
const sums = [];
for (const t of targets) {
  const dir = path.join(out, te.targetKey(t));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, te.binaryName(t.os));
  const started = Date.now();
  execFileSync(go, ['build', '-trimpath', '-buildvcs=false', '-ldflags', ldflags, '-o', file, '.'], {
    cwd: src,
    stdio: 'inherit',
    env: { ...process.env, CGO_ENABLED: '0', GOOS: t.os, GOARCH: t.arch, ...(t.goarm ? { GOARM: t.goarm } : {}), GOFLAGS: '-mod=readonly' },
  });
  fs.chmodSync(file, 0o755);
  const size = fs.statSync(file).size;
  console.log(`${te.targetKey(t).padEnd(14)} ${(size / 1048576).toFixed(1)} MB  ${((Date.now() - started) / 1000).toFixed(1)} s`);
  if (assets) {
    fs.mkdirSync(assets, { recursive: true });
    const name = te.assetName(version, t);
    const bytes = fs.readFileSync(file);
    fs.writeFileSync(path.join(assets, name), bytes, { mode: 0o755 });
    sums.push(`${createHash('sha256').update(bytes).digest('hex')}  ${name}`);
  }
}
fs.writeFileSync(path.join(out, 'version.json'), `${JSON.stringify({ version, targets: targets.map(te.targetKey) }, null, 2)}\n`);
if (assets) {
  fs.writeFileSync(path.join(assets, `${te.NAME}-${version}-SHA256SUMS.txt`), `${sums.join('\n')}\n`);
  console.log(`Portable downloads in ${path.relative(root, assets) || assets}`);
}
