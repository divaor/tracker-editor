// tinta-edit, the editor for the terminal (tinta-edit/, Go; electron/tintaEdit.cjs): which build fits
// which system, where the builds are, and the tinta command on this computer putting it beside its
// scripts (copied, linked like tinta, left alone when another tinta-edit is there). The editor's own
// tests are Go's (cd tinta-edit && go test ./...: CI's tinta-edit job).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const te = require('../electron/tintaEdit.cjs');
const cli = require('../electron/cliCommand.cjs');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));

test('targets: this computer and servers by uname, each with a name and a download name', () => {
  assert.deepEqual(te.targetOf('win32', 'x64'), { os: 'windows', arch: 'amd64' });
  assert.deepEqual(te.targetOf('darwin', 'arm64'), { os: 'darwin', arch: 'arm64' });
  assert.equal(te.targetOf('linux', 'ia32'), null);
  const u = (s, m) => te.targetKey(te.targetOfUname(s, m) ?? { os: '-', arch: '-' });
  assert.equal(u('Linux', 'x86_64'), 'linux-amd64');
  assert.equal(u('Linux\n', 'aarch64\n'), 'linux-arm64');
  assert.equal(u('Linux', 'armv7l'), 'linux-arm');
  assert.equal(u('Linux', 'armv6l'), 'linux-arm');
  assert.equal(u('Darwin', 'arm64'), 'darwin-arm64');
  assert.equal(u('FreeBSD', 'amd64'), 'freebsd-amd64');
  assert.equal(u('windows', 'AMD64'), 'windows-amd64');
  assert.equal(u('windows', 'ARM64'), 'windows-arm64');
  assert.equal(u('Linux', 'i686'), '---', 'no 32-bit x86 build');
  assert.equal(u('SunOS', 'x86_64'), '---');
  assert.equal(te.assetName('0.58.0', { os: 'windows', arch: 'amd64' }), 'tinta-edit-0.58.0-windows-amd64.exe');
  assert.equal(te.assetName('0.58.0', { os: 'linux', arch: 'arm64' }), 'tinta-edit-0.58.0-linux-arm64');
  assert.equal(te.versionFromOutput('tinta-edit 0.58.0\n'), '0.58.0');
  assert.equal(te.versionFromOutput('sh: tinta-edit: not found'), '');
  // Every system a server may be has a build; every target is built by the script.
  for (const key of ['linux-amd64', 'linux-arm64', 'linux-arm', 'darwin-arm64', 'darwin-amd64', 'windows-amd64', 'windows-arm64', 'freebsd-amd64']) {
    assert.ok(te.TARGETS.some((t) => te.targetKey(t) === key), key);
  }
});

test('builds: found under resources or out/, with their version', () => {
  const dir = tmp('te-builds-');
  assert.equal(te.binaryFor(dir, { os: 'linux', arch: 'amd64' }), null);
  fs.mkdirSync(path.join(dir, 'linux-amd64'));
  fs.writeFileSync(path.join(dir, 'linux-amd64', 'tinta-edit'), 'x');
  fs.mkdirSync(path.join(dir, 'windows-amd64'));
  fs.writeFileSync(path.join(dir, 'windows-amd64', 'tinta-edit.exe'), '');
  assert.equal(te.binaryFor(dir, { os: 'linux', arch: 'amd64' }), path.join(dir, 'linux-amd64', 'tinta-edit'));
  assert.equal(te.binaryFor(dir, { os: 'windows', arch: 'amd64' }), null, 'an empty file is no build');
  fs.writeFileSync(path.join(dir, 'version.json'), '{"version":"1.2.3"}');
  assert.equal(te.buildVersion(dir), '1.2.3');
  assert.equal(te.buildVersion(path.join(dir, 'nope')), '');
  assert.equal(te.buildsRoot({ packaged: true, resourcesPath: '/r' }), path.join('/r', 'tinta-edit'));
  assert.equal(te.buildsRoot({ packaged: false, appDir: '/src' }), path.join('/src', 'out', 'tinta-edit'));
});

test('the source: a Go module stamped with the version, built by scripts/tinta-edit.mjs into out/ (ignored)', () => {
  assert.match(fs.readFileSync(path.join(root, 'tinta-edit', 'go.mod'), 'utf8'), /^module tinta-edit\r?$/m);
  assert.match(fs.readFileSync(path.join(root, 'tinta-edit', 'main.go'), 'utf8'), /var version = "dev"/);
  const script = fs.readFileSync(path.join(root, 'scripts', 'tinta-edit.mjs'), 'utf8');
  assert.match(script, /-X main\.version=\$\{version\}/);
  assert.match(script, /CGO_ENABLED: '0'/);
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^out\/\r?$/m);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.build.extraResources.find((r) => r.to === 'tinta-edit')?.from, 'out/tinta-edit');
  assert.ok(!pkg.build.files.some((f) => f.startsWith('tinta-edit')), 'the Go source stays out of the app');
});

test('the tinta command here: tinta-edit copied beside the scripts and linked like tinta; another one left alone', { skip: process.platform === 'win32' && 'links' }, async () => {
  const home = tmp('te-home-');
  const binDir = path.join(home, 'userData', 'bin');
  const src = path.join(home, 'build', 'tinta-edit');
  fs.mkdirSync(path.dirname(src), { recursive: true });
  fs.writeFileSync(src, '#!/bin/sh\necho "tinta-edit 1.0.0"\n');
  const make = (editor = src) => cli.createCliCommand({ platform: 'linux', binDir, home, env: { PATH: '/usr/bin' }, launch: { exe: '/opt/Tinta.AppImage', args: [cli.CLI_FLAG] }, loginPath: async () => `/usr/bin:${home}/.local/bin`, editor });
  let tool = make();
  await tool.install();
  const copy = path.join(binDir, 'tinta-edit');
  const link = path.join(home, '.local', 'bin', 'tinta-edit');
  assert.equal(fs.readFileSync(copy, 'utf8'), fs.readFileSync(src, 'utf8'));
  assert.equal(fs.statSync(copy).mode & 0o777, 0o755);
  assert.equal(fs.readlinkSync(link), copy);
  assert.equal(tool.scriptsCurrent(), true);
  let s = await tool.status();
  assert.equal(s.state, 'on');
  assert.deepEqual(s.editor, { tone: 'ok', text: 'tinta-edit file edits it right in the terminal.' });

  // Tinta updated: a new build makes the copy stale; writing the scripts again (at start) updates it.
  fs.writeFileSync(src, '#!/bin/sh\necho "tinta-edit 1.1.0"\n');
  assert.equal(tool.scriptsCurrent(), false);
  s = await tool.status();
  assert.equal(s.editor.tone, 'warn');
  await tool.install({ scriptOnly: true });
  assert.match(fs.readFileSync(copy, 'utf8'), /1\.1\.0/);

  // After an update from 0.57 (tinta linked, tinta-edit not): linked at start, without a question.
  fs.rmSync(link);
  await tool.install({ scriptOnly: true });
  assert.equal(fs.readlinkSync(link), copy);

  // Another tinta-edit on the PATH is left alone, and said.
  fs.rmSync(link);
  fs.writeFileSync(link, 'someone else’s');
  await tool.install();
  assert.equal(fs.readFileSync(link, 'utf8'), 'someone else’s');
  s = await tool.status();
  assert.match(s.editor.text, /another tinta-edit at ~\/\.local\/bin\/tinta-edit/);

  // Removing takes ours away, never theirs.
  fs.rmSync(link);
  await tool.install();
  await tool.remove();
  assert.ok(!fs.existsSync(link) && !fs.existsSync(copy) && !fs.existsSync(binDir));

  // A build of Tinta without tinta-edit: the command alone, said so.
  tool = make(null);
  await tool.install();
  assert.ok(!fs.existsSync(copy));
  s = await tool.status();
  assert.match(s.editor.text, /not in this build/);
});
