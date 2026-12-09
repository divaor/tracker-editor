// Linux on the phone (electron/phoneLinux.cjs): the download checked, the archive unpacked
// without ever writing outside its folder, the system made ready, PRoot's command line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const linux = require('../electron/phoneLinux.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'phone-linux-'));
// The Android app's (a Linux): Unix modes and links, which Windows has otherwise.
const unix = { skip: process.platform === 'win32' && 'Linux on the phone runs on Android' };

// A tar archive written here: entries { name, type ('0' file, '5' folder, '2' link, '1' hard link,
// 'x' pax, 'L' GNU long name, '3' device), body, link, mode }.
function header({ name, type = '0', size = 0, link = '', mode = 0o644, ustar = true }) {
  const h = Buffer.alloc(512);
  h.write(name.slice(0, 100), 0, 'utf8');
  h.write(mode.toString(8).padStart(7, '0'), 100);
  h.write('0000000', 108);
  h.write('0000000', 116);
  h.write(size.toString(8).padStart(11, '0'), 124);
  h.write('00000000000', 136);
  h.write('        ', 148);
  h.write(type, 156);
  h.write(link, 157);
  if (ustar) h.write('ustar\u000000', 257, 'latin1');
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
  return h;
}
function tar(entries, { end = true } = {}) {
  const parts = [];
  for (const e of entries) {
    const body = Buffer.from(e.body ?? '');
    parts.push(header({ ...e, size: body.length }), body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  if (end) parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}
const pax = (records) => Object.entries(records).map(([k, v]) => {
  const line = ` ${k}=${v}\n`;
  let len = line.length + 1;
  while (`${len}${line}`.length !== len) len = `${len}${line}`.length;
  return `${len}${line}`;
}).join('');
const gz = (dir, buf, name = 'a.tar.gz') => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, zlib.gzipSync(buf));
  return f;
};

test('files, folders, links, hard links (copied), modes, long names', unix, async () => {
  const dir = tmp();
  const long = `usr/share/${'x'.repeat(120)}/file.txt`;
  const f = gz(dir, tar([
    { name: 'bin/', type: '5', mode: 0o755 },
    { name: 'bin/busybox', body: '#!busybox', mode: 0o755 },
    { name: 'bin/sh', type: '2', link: '/bin/busybox' },
    { name: 'bin/ash', type: '1', link: 'bin/busybox' },
    { name: './etc/os-release', body: 'ID=alpine\n' },
    { name: 'PaxHeaders/x', type: 'x', body: pax({ path: long }) },
    { name: 'ignored-name', body: 'long one' },
    { name: '././@LongLink', type: 'L', body: `${'y'.repeat(150)}.txt\0` },
    { name: 'short', body: 'gnu long' },
    { name: 'dev/null', type: '3' },
    { name: 'readonly/', type: '5', mode: 0o555 },
    { name: 'readonly/inside', body: 'ok', mode: 0o444 },
  ]));
  const root = path.join(dir, 'root');
  const stats = await linux.extractTarGz(f, root);
  assert.equal(fs.readFileSync(path.join(root, 'bin/busybox'), 'utf8'), '#!busybox');
  assert.equal(fs.statSync(path.join(root, 'bin/busybox')).mode & 0o777, 0o755);
  assert.equal(fs.readlinkSync(path.join(root, 'bin/sh')), '/bin/busybox', 'a link kept as it is');
  assert.equal(fs.lstatSync(path.join(root, 'bin/ash')).isFile(), true, 'a hard link is a copy');
  assert.equal(fs.readFileSync(path.join(root, 'bin/ash'), 'utf8'), '#!busybox');
  assert.equal(fs.readFileSync(path.join(root, 'etc/os-release'), 'utf8'), 'ID=alpine\n');
  assert.equal(fs.readFileSync(path.join(root, long), 'utf8'), 'long one', 'pax path');
  assert.equal(fs.readFileSync(path.join(root, `${'y'.repeat(150)}.txt`), 'utf8'), 'gnu long', 'GNU long name');
  assert.equal(fs.existsSync(path.join(root, 'dev/null')), false, 'no device files');
  assert.equal(fs.statSync(path.join(root, 'readonly')).mode & 0o700, 0o700, 'folders stay writable for apk');
  assert.equal(fs.statSync(path.join(root, 'readonly/inside')).mode & 0o600, 0o600);
  assert.ok(stats.files >= 5 && stats.links === 1 && stats.skipped === 1, JSON.stringify(stats));
});

test('nothing is written outside: .., absolute names, links that lead out', unix, async () => {
  const dir = tmp();
  const outside = path.join(dir, 'outside');
  fs.mkdirSync(outside);
  const f = gz(dir, tar([
    { name: '../escaped', body: 'no' },
    { name: 'a/../../escaped2', body: 'no' },
    { name: '/etc/abs', body: 'inside' },
    // Were a link followed out of the folder, these would land in this test's own folder.
    { name: 'up', type: '2', link: '..' },
    { name: 'up/climbed', body: 'inside' },
    { name: 'deep/', type: '5' },
    { name: 'deep/upper', type: '2', link: '../..' },
    { name: 'deep/upper/climbed2', body: 'inside' },
    { name: 'out', type: '2', link: outside },
    { name: 'out/written', body: 'inside as well' },
    { name: 'over', type: '2', link: path.join(outside, 'target') },
    { name: 'over', body: 'replaces the link' },
    { name: 'hard', type: '1', link: '../../etc/passwd' },
  ]));
  const root = path.join(dir, 'root');
  await linux.extractTarGz(f, root);
  assert.equal(fs.existsSync(path.join(dir, 'escaped')), false);
  assert.equal(fs.existsSync(path.join(dir, 'escaped2')), false);
  assert.equal(fs.readFileSync(path.join(root, 'etc/abs'), 'utf8'), 'inside');
  assert.equal(fs.readFileSync(path.join(root, 'climbed'), 'utf8'), 'inside', '.. never above the root');
  assert.equal(fs.readFileSync(path.join(root, 'climbed2'), 'utf8'), 'inside');
  assert.equal(fs.existsSync(path.join(dir, 'climbed')) || fs.existsSync(path.join(dir, 'climbed2')), false);
  assert.deepEqual(fs.readdirSync(outside), [], 'nothing through a link to a folder outside');
  assert.equal(fs.readFileSync(path.join(root, outside.slice(1), 'written'), 'utf8'), 'inside as well', 'an absolute link is read inside');
  assert.equal(fs.lstatSync(path.join(root, 'over')).isFile(), true, 'a file replaces a link, never writes through it');
  assert.equal(fs.existsSync(path.join(root, 'hard')), false, 'a hard link to something not there is left out');
});

test('a damaged or cut archive is refused', unix, async () => {
  const dir = tmp();
  const good = tar([{ name: 'a', body: 'x'.repeat(2000) }]);
  const bad = Buffer.from(good);
  bad[10] ^= 1;
  await assert.rejects(linux.extractTarGz(gz(dir, bad, 'bad.tar.gz'), path.join(dir, 'r1')), /checksum/);
  await assert.rejects(linux.extractTarGz(gz(dir, good.subarray(0, 900), 'cut.tar.gz'), path.join(dir, 'r2')), /ends too early/);
  fs.writeFileSync(path.join(dir, 'notgz'), 'plain');
  await assert.rejects(linux.extractTarGz(path.join(dir, 'notgz'), path.join(dir, 'r3')), /could not be unpacked/);
});

// A system as small as can be: what install checks for.
function fakeSystem(dir) {
  const body = tar([
    { name: 'bin/', type: '5', mode: 0o755 },
    { name: 'bin/busybox', body: 'bb', mode: 0o755 },
    { name: 'bin/sh', type: '2', link: '/bin/busybox' },
    { name: 'etc/', type: '5', mode: 0o755 },
    { name: 'etc/resolv.conf', type: '2', link: '../run/resolv.conf' },
    { name: 'etc/apk/repositories', body: 'https://dl-cdn.alpinelinux.org/alpine/v3.25/main\n' },
  ]);
  const file = gz(dir, body, 'system.tar.gz');
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  return { file, catalog: { alpine: { ...linux.DISTROS.alpine, files: { arm64: { url: 'https://example.invalid/x.tar.gz', size: fs.statSync(file).size, sha256 } } } } };
}

test('install: checked, unpacked beside, moved into place, prepared; remove takes it all', unix, async () => {
  const dir = tmp();
  const base = path.join(dir, 'linux');
  const { file, catalog } = fakeSystem(dir);
  const phases = new Set();
  const info = await linux.install(base, { arch: 'arm64', file, catalog, onProgress: (p) => phases.add(p.phase) });
  assert.equal(info.id, 'alpine');
  assert.deepEqual([...phases], ['unpack', 'prepare']);
  assert.deepEqual(linux.installed(base), info);
  const root = path.join(base, 'alpine');
  assert.equal(fs.readFileSync(path.join(root, 'etc/resolv.conf'), 'utf8'), 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n', 'DNS: the link replaced by a file');
  assert.equal(fs.lstatSync(path.join(root, 'etc/resolv.conf')).isFile(), true);
  assert.match(fs.readFileSync(path.join(root, 'etc/hosts'), 'utf8'), /127\.0\.0\.1 localhost/);
  assert.equal(fs.statSync(path.join(root, 'tmp')).mode & 0o1777, 0o1777);
  assert.equal(fs.readFileSync(path.join(root, 'proc/.loadavg'), 'utf8'), linux.PROC_STAND_INS.loadavg);
  assert.match(fs.readFileSync(path.join(root, 'etc/profile.d/tinta.sh'), 'utf8'), /apk add python3/);
  assert.deepEqual(fs.readdirSync(base), ['alpine'], 'no .part- folder left');
  // Read-only folders apk may leave: removed all the same.
  fs.chmodSync(path.join(root, 'bin'), 0o555);
  assert.equal(await linux.remove(base), true);
  assert.equal(fs.existsSync(root), false);
  assert.equal(linux.installed(base), null);
  assert.equal(await linux.remove(base), false);
});

test('install refuses a file that is not the one pinned, a processor not offered, an archive that is no system', unix, async () => {
  const dir = tmp();
  const base = path.join(dir, 'linux');
  const { file, catalog } = fakeSystem(dir);
  const wrong = { alpine: { ...catalog.alpine, files: { arm64: { ...catalog.alpine.files.arm64, sha256: '0'.repeat(64) } } } };
  await assert.rejects(linux.install(base, { arch: 'arm64', file, catalog: wrong }), /SHA-256 differs/);
  await assert.rejects(linux.install(base, { arch: 'riscv', file, catalog }), /not offered for this phone/);
  const plain = gz(dir, tar([{ name: 'readme', body: 'hi' }]), 'plain.tar.gz');
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(plain)).digest('hex');
  await assert.rejects(linux.install(base, { arch: 'arm64', file: plain, catalog: { alpine: { ...catalog.alpine, files: { arm64: { ...catalog.alpine.files.arm64, sha256 } } } } }), /not a Linux system/);
  assert.equal(linux.installed(base), null);
  assert.deepEqual(fs.readdirSync(base), [], 'nothing left behind');
});

// node:https's get stood in for: answers from a table of addresses.
function fakeGet(table) {
  return (url, _opts, onResponse) => {
    const req = new EventEmitter();
    setImmediate(() => {
      const r = table[url];
      if (!r) return req.emit('error', new Error('ENOTFOUND'));
      const res = new PassThrough();
      res.statusCode = r.status ?? 200;
      res.headers = r.headers ?? { 'content-length': String(r.body?.length ?? 0) };
      onResponse(res);
      res.end(r.body ?? Buffer.alloc(0));
    });
    return req;
  };
}

test('download: redirects to https followed, size and SHA-256 checked, http refused', async () => {
  const dir = tmp();
  const body = Buffer.from('a system'.repeat(100));
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  const get = fakeGet({
    'https://a.example/x': { status: 302, headers: { location: 'https://b.example/x' } },
    'https://b.example/x': { body },
    'https://a.example/plain': { status: 302, headers: { location: 'http://b.example/x' } },
    'https://a.example/404': { status: 404 },
  });
  const seen = [];
  const got = await linux.download('https://a.example/x', path.join(dir, 'f'), { sha256, size: body.length, get, onProgress: (d) => seen.push(d) });
  assert.equal(got.sha256, sha256);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'f')), body);
  assert.equal(seen.at(-1), body.length);
  await assert.rejects(linux.download('https://b.example/x', path.join(dir, 'g'), { sha256: 'f'.repeat(64), get }), /SHA-256 differs/);
  assert.equal(fs.existsSync(path.join(dir, 'g')), false, 'a wrong file is not kept');
  await assert.rejects(linux.download('https://b.example/x', path.join(dir, 'h'), { size: 3, get }), /not 3/);
  await assert.rejects(linux.download('https://a.example/plain', path.join(dir, 'i'), { get }), /Only https/);
  await assert.rejects(linux.download('https://a.example/404', path.join(dir, 'j'), { get }), /failed \(404\)/);
  await assert.rejects(linux.download('http://a.example/x', path.join(dir, 'k'), { get }), /Only https/);
});

test("PRoot's command: the system as root, the phone's storage bound, a folder there kept, /proc stand-ins where needed", unix, async () => {
  const dir = tmp();
  const base = path.join(dir, 'linux');
  const { file, catalog } = fakeSystem(dir);
  await linux.install(base, { arch: 'arm64', file, catalog });
  const root = path.join(base, 'alpine');
  const exists = (p) => ['/sdcard', '/storage'].includes(p);
  const opts = { proot: '/lib/libproot.so', loader: '/lib/libproot-loader.so', tmp: path.join(dir, 'ptmp'), exists, readable: (p) => p !== '/proc/stat', hostEnv: { LD_PRELOAD: 'x', HOME: '/data/home' } };
  const cmd = linux.shellCommand(base, { ...opts, cwd: '/storage/emulated/0/Download' });
  assert.equal(cmd.file, '/lib/libproot.so');
  assert.deepEqual(cmd.args.slice(0, 7), ['--kill-on-exit', '--link2symlink', '-L', '--sysvipc', '-0', '-r', root]);
  const pairs = (flag) => cmd.args.flatMap((a, i) => (cmd.args[i - 1] === flag ? [a] : []));
  assert.ok(pairs('-b').includes('/sdcard') && pairs('-b').includes('/storage'));
  assert.ok(pairs('-b').includes(`${path.join(root, 'proc', '.stat')}:/proc/stat`), 'a stand-in for /proc/stat');
  assert.ok(!pairs('-b').some((b) => b.endsWith(':/proc/loadavg')), 'the real one where it can be read');
  assert.deepEqual(pairs('-w'), ['/storage/emulated/0/Download']);
  assert.deepEqual(cmd.args.slice(-2), ['/bin/sh', '-l']);
  assert.ok(cmd.args.includes('PATH=' + linux.GUEST_PATH) && cmd.args.includes('HOME=/root'));
  assert.equal(cmd.env.PROOT_LOADER, '/lib/libproot-loader.so');
  assert.equal(cmd.env.PROOT_TMP_DIR, path.join(dir, 'ptmp'));
  assert.equal(cmd.env.LD_PRELOAD, undefined);
  assert.equal(fs.existsSync(path.join(dir, 'ptmp')), true);
  assert.deepEqual(pairs('-w').length, 1);
  assert.deepEqual(linux.shellCommand(base, { ...opts, cwd: '/data/user/0/app/files' }).args[linux.shellCommand(base, { ...opts, cwd: '/data/x' }).args.indexOf('-w') + 1], '/root', 'elsewhere: /root');
  assert.ok(!linux.shellCommand(base, { ...opts, exists: () => false }).args.includes('/sdcard'), 'only what exists is bound');
  assert.throws(() => linux.shellCommand(path.join(dir, 'none'), opts), /not installed/);
});

test('the pinned systems: https addresses, a SHA-256 each', () => {
  for (const d of Object.values(linux.DISTROS)) {
    for (const [arch, f] of Object.entries(d.files)) {
      assert.match(f.url, /^https:\/\/dl-cdn\.alpinelinux\.org\//, arch);
      assert.match(f.sha256, /^[0-9a-f]{64}$/);
      assert.ok(f.size > 1e6);
    }
  }
  assert.equal(linux.archOf('arm64'), 'arm64');
  assert.equal(linux.archOf('arm'), null);
});
