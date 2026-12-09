// Linux on the phone (the Android app): a Linux system's files (Alpine's minirootfs, about 4 MB)
// downloaded when asked for, checked against its pinned SHA-256, unpacked into the app's own
// folder, and run through PRoot (termux/proot, built for Android by scripts/android-linux.mjs and
// carried as libproot.so + libproot-loader.so among the app's native libraries, the only place
// Android 10+ lets an app run programs from). PRoot runs the system's programs as if it were the
// root of the file system, a fake root user, with apk to install more (python3, git, node…).
// Nothing here needs root, and nothing outside the app's folder is changed, but the folders bound
// in (the phone's storage).
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// What can be installed. Each file pinned by its SHA-256 (Alpine's own latest-releases.yaml).
const DISTROS = {
  alpine: {
    id: 'alpine',
    label: 'Alpine Linux',
    version: '3.25.0',
    // A Linux system of its own with apk: small, musl's C library (pip has wheels for most packages).
    files: {
      arm64: { url: 'https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/aarch64/alpine-minirootfs-3.25.0-aarch64.tar.gz', size: 4043683, sha256: 'd5b86450b26f7c28fd3a9384615e5b7054d1fb16addcabd8444478598dfb7672' },
      x64: { url: 'https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/x86_64/alpine-minirootfs-3.25.0-x86_64.tar.gz', size: 3715252, sha256: '2ca566adec81d9e0002c2a50366c3a139236bfc9b5763165fd02809613bab568' },
    },
    shell: '/bin/sh',
  },
};
const MARK = '.tinta-linux.json';
const MAX_DOWNLOAD = 512 * 1024 * 1024;
const MAX_ENTRIES = 500000;
const MAX_HOPS = 40;

class LinuxError extends Error {
  constructor(message, code = 'failed') {
    super(message);
    this.code = code;
  }
}

// ---- Downloading ----

/**
 * Downloads `url` (https only, up to 5 redirects to https) into `dest`, checking size and SHA-256.
 * `get` is node:https's get (tests stand in a server). onProgress(done, total).
 */
function download(url, dest, { sha256, size = 0, get = require('node:https').get, onProgress = () => {}, signal } = {}) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    let out = null;
    let done = 0;
    let finished = false;
    const fail = (err) => {
      if (finished) return;
      finished = true;
      if (out) out.destroy();
      fs.rm(dest, { force: true }, () => reject(err));
    };
    const fetchOne = (address, hops) => {
      if (!/^https:\/\//.test(address)) return fail(new LinuxError('Only https downloads are allowed.'));
      const req = get(address, { signal, headers: { 'User-Agent': 'Tinta' } }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 5) {
          res.resume();
          return fetchOne(new URL(res.headers.location, address).href, hops + 1);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return fail(new LinuxError(`The download failed (${res.statusCode}).`, 'network'));
        }
        const total = Number(res.headers['content-length']) || size;
        out = fs.createWriteStream(dest, { mode: 0o600 });
        res.on('data', (chunk) => {
          done += chunk.length;
          if (done > MAX_DOWNLOAD) {
            res.destroy();
            return fail(new LinuxError('The download is larger than expected.'));
          }
          hash.update(chunk);
          onProgress(done, total);
        });
        res.on('error', (err) => fail(new LinuxError(`The download stopped: ${err.message}`, 'network')));
        res.pipe(out);
        out.on('error', (err) => fail(err));
        out.on('finish', () => {
          if (finished) return;
          if (size && done !== size) return fail(new LinuxError(`The download is ${done} bytes, not ${size}.`));
          const got = hash.digest('hex');
          if (sha256 && got !== sha256) return fail(new LinuxError('The download is not the file expected (its SHA-256 differs), so it was not used.'));
          finished = true;
          resolve({ size: done, sha256: got });
        });
      });
      req.on('error', (err) => fail(signal?.aborted ? new LinuxError('Stopped.', 'stopped') : new LinuxError(`The download failed: ${err.message}`, 'network')));
    };
    fetchOne(url, 0);
  });
}

// ---- Unpacking a .tar.gz safely ----

/** An archive's name as parts inside the root: no '', '.', or '..' (null for one that climbs out). */
function entryParts(name) {
  const parts = String(name).split('/').filter((p) => p && p !== '.');
  if (parts.some((p) => p === '..' || p.includes('\0'))) return null;
  return parts;
}

/**
 * Where `parts` is inside `root`, following the links already there as the Linux system would
 * (an absolute link starts again at `root`, '..' never above it): the host path, or null.
 * `followLast`: the last part too (a hard link's target), else only the folders on the way.
 */
function resolveInside(root, parts, { followLast = false, lstat = fs.lstatSync, readlink = fs.readlinkSync } = {}) {
  const done = [];
  const todo = [...parts];
  let hops = 0;
  while (todo.length) {
    const part = todo.shift();
    if (part === '..') {
      done.pop();
      continue;
    }
    if (!part || part === '.') continue;
    const here = path.join(root, ...done, part);
    const last = todo.length === 0;
    let st = null;
    try {
      st = lstat(here);
    } catch {
      // not there (yet): made as a folder
    }
    if (st?.isSymbolicLink() && (!last || followLast)) {
      if (++hops > MAX_HOPS) return null;
      const target = readlink(here);
      const next = target.split('/').filter(Boolean);
      if (target.startsWith('/')) done.length = 0;
      todo.unshift(...next);
      continue;
    }
    done.push(part);
  }
  return path.join(root, ...done);
}

const octal = (buf, from, len) => {
  const field = buf.subarray(from, from + len);
  // GNU's base-256 for large sizes: the top bit set.
  if (field[0] & 0x80) {
    let n = 0;
    for (let i = 1; i < field.length; i++) n = n * 256 + field[i];
    return n;
  }
  const text = field.toString('latin1').replace(/\0.*$/s, '').trim();
  return text ? parseInt(text, 8) : 0;
};
const cstr = (buf, from, len) => buf.subarray(from, from + len).toString('utf8').replace(/\0.*$/s, '');

function headerOf(block) {
  if (block.every((b) => b === 0)) return null;
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : block[i];
  if (sum !== octal(block, 148, 8)) throw new LinuxError('The archive is damaged (a header checksum is wrong).');
  const prefix = block.subarray(257, 262).toString('latin1') === 'ustar' ? cstr(block, 345, 155) : '';
  const name = cstr(block, 0, 100);
  return {
    name: prefix ? `${prefix}/${name}` : name,
    mode: octal(block, 100, 8),
    size: octal(block, 124, 12),
    type: String.fromCharCode(block[156] || 48),
    link: cstr(block, 157, 100),
  };
}

/** A pax extended header's records ("len key=value\n"). */
function paxRecords(buf) {
  const out = {};
  let at = 0;
  while (at < buf.length) {
    const space = buf.indexOf(0x20, at);
    if (space < 0) break;
    const len = parseInt(buf.subarray(at, space).toString('latin1'), 10);
    if (!len || len < 0) break;
    const record = buf.subarray(space + 1, at + len - 1).toString('utf8');
    const eq = record.indexOf('=');
    if (eq > 0) out[record.slice(0, eq)] = record.slice(eq + 1);
    at += len;
  }
  return out;
}

/**
 * Unpacks a .tar.gz into `dest` (made if missing). Files, folders, symbolic links (kept as they
 * are: absolute ones point inside the system once PRoot runs it), hard links (copied: Android's
 * app folders refuse them); device files and fifos left out. A name that climbs out ('..') is
 * left out, and nothing is ever written through a link that leads out of `dest`. Owners are the
 * app's; folders keep u+rwx and files u+rw, so apk can change them later. onProgress(read, total).
 * Returns { files, links, skipped }.
 */
async function extractTarGz(file, dest, { onProgress = () => {}, signal } = {}) {
  fs.mkdirSync(dest, { recursive: true });
  const total = fs.statSync(file).size;
  let read = 0;
  const input = fs.createReadStream(file);
  input.on('data', (c) => {
    read += c.length;
    onProgress(read, total);
  });
  const gunzip = input.pipe(zlib.createGunzip());
  const stats = { files: 0, links: 0, skipped: 0 };
  const dirModes = [];
  let pending = Buffer.alloc(0);
  let entry = null; // { header, left, fd, padding, collect }
  let pax = {};
  let longName = null;
  let longLink = null;
  let count = 0;
  let ended = false;

  const place = (name) => {
    const parts = entryParts(name);
    if (!parts?.length) return null;
    // Every folder on the way followed (links included), as the system will see them.
    const parent = resolveInside(dest, parts.slice(0, -1), { followLast: true });
    if (!parent || !isWithin(dest, parent)) return null;
    fs.mkdirSync(parent, { recursive: true });
    return path.join(parent, parts.at(-1));
  };
  const clear = (target) => {
    try {
      const st = fs.lstatSync(target);
      if (st.isDirectory()) return st;
      fs.rmSync(target, { force: true });
    } catch {
      // nothing there
    }
    return null;
  };
  const begin = (h) => {
    if (++count > MAX_ENTRIES) throw new LinuxError('The archive has too many entries.');
    const name = pax.path ?? longName ?? h.name;
    const link = pax.linkpath ?? longLink ?? h.link;
    const size = pax.size !== undefined ? Number(pax.size) : h.size;
    pax = {};
    longName = longLink = null;
    const padding = (512 - (size % 512)) % 512;
    if (h.type === 'x' || h.type === 'g' || h.type === 'L' || h.type === 'K') {
      return { kind: h.type, left: size, padding, collect: [] };
    }
    const target = place(name);
    if (!target) {
      stats.skipped++;
      return { kind: 'skip', left: size, padding };
    }
    if (h.type === '5') {
      if (!clear(target)) fs.mkdirSync(target, { recursive: true });
      dirModes.push([target, (h.mode & 0o7777) | 0o700]);
      return { kind: 'skip', left: size, padding };
    }
    if (h.type === '2') {
      clear(target);
      fs.symlinkSync(link, target);
      stats.links++;
      return { kind: 'skip', left: size, padding };
    }
    if (h.type === '1') {
      const parts = entryParts(link);
      const from = parts?.length ? resolveInside(dest, parts, { followLast: true }) : null;
      if (from && isWithin(dest, from) && fs.existsSync(from) && fs.statSync(from).isFile()) {
        clear(target);
        fs.copyFileSync(from, target);
        fs.chmodSync(target, fs.statSync(from).mode & 0o7777);
        stats.files++;
      } else stats.skipped++;
      return { kind: 'skip', left: size, padding };
    }
    if (h.type === '0' || h.type === '7') {
      clear(target);
      const fd = fs.openSync(target, 'w', (h.mode & 0o777) | 0o600);
      stats.files++;
      return { kind: 'file', left: size, padding, fd, target, mode: (h.mode & 0o7777) | 0o600 };
    }
    // Character and block devices, fifos: not on a phone's storage.
    stats.skipped++;
    return { kind: 'skip', left: size, padding };
  };
  const finishEntry = (e) => {
    if (e.kind === 'file') {
      fs.closeSync(e.fd);
      fs.chmodSync(e.target, e.mode);
    } else if (e.kind === 'x') pax = paxRecords(Buffer.concat(e.collect));
    else if (e.kind === 'L') longName = Buffer.concat(e.collect).toString('utf8').replace(/\0.*$/s, '');
    else if (e.kind === 'K') longLink = Buffer.concat(e.collect).toString('utf8').replace(/\0.*$/s, '');
  };
  const feed = (chunk) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    let at = 0;
    while (!ended) {
      if (entry) {
        if (entry.left > 0) {
          const n = Math.min(entry.left, pending.length - at);
          if (n <= 0) break;
          const part = pending.subarray(at, at + n);
          if (entry.kind === 'file') fs.writeSync(entry.fd, part);
          else if (entry.collect) entry.collect.push(Buffer.from(part));
          entry.left -= n;
          at += n;
          if (entry.left > 0) break;
        }
        const pad = Math.min(entry.padding, pending.length - at);
        entry.padding -= pad;
        at += pad;
        if (entry.padding > 0) break;
        finishEntry(entry);
        entry = null;
        continue;
      }
      if (pending.length - at < 512) break;
      const h = headerOf(pending.subarray(at, at + 512));
      at += 512;
      if (!h) {
        ended = true;
        break;
      }
      entry = begin(h);
    }
    pending = pending.subarray(at);
  };
  try {
    for await (const chunk of gunzip) {
      if (signal?.aborted) throw new LinuxError('Stopped.', 'stopped');
      feed(chunk);
    }
  } catch (err) {
    if (entry?.kind === 'file') fs.closeSync(entry.fd);
    input.destroy();
    if (err instanceof LinuxError) throw err;
    throw new LinuxError(`The archive could not be unpacked: ${err.message}`);
  }
  if (entry) {
    if (entry.kind === 'file') fs.closeSync(entry.fd);
    throw new LinuxError('The archive ends too early.');
  }
  // Folders' own modes last (writing into them first).
  for (const [dir, mode] of dirModes.reverse()) fs.chmodSync(dir, mode);
  return stats;
}

function isWithin(root, p) {
  const rel = path.relative(root, p);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// ---- The system made ready for a phone ----

// Android does not let apps read some of /proc (load, CPU times, uptime): stand-ins for those,
// bound over them where the real one cannot be read (as Termux's proot-distro does).
const PROC_STAND_INS = {
  loadavg: '0.12 0.07 0.02 2/165 765\n',
  stat: 'cpu  1957 0 2877 93280 262 342 254 87 0 0\ncpu0 31 0 226 12027 82 10 4 9 0 0\nintr 63361 0 9 0 0\nctxt 38014093\nbtime 1694292441\nprocesses 26442\nprocs_running 1\nprocs_blocked 0\nsoftirq 75663 0 5903 6 25375 10774 0 243 11685 0 21677\n',
  uptime: '284684.56 513853.46\n',
  version: 'Linux version 6.2.1-tinta (proot@localhost) #1 SMP PREEMPT_DYNAMIC\n',
  vmstat: 'nr_free_pages 136029\nnr_zone_inactive_anon 196552\nnr_zone_active_anon 18507\nnr_zone_inactive_file 52317\nnr_zone_active_file 157438\nnr_zone_unevictable 0\nnr_zone_write_pending 0\nnr_mlock 0\nnr_bounce 0\n',
};

const PROFILE = `# Tinta: the terminal's look, and a word on how to add programs (once).
export PS1='\\u@alpine:\\w\\$ '
if [ ! -e "$HOME/.tinta-hello" ]; then
  echo "Alpine Linux in Tinta. Add programs with apk: apk add python3 py3-pip git (apk search <word> finds more)."
  echo "Your phone's files are in /sdcard. This is not a real root user: it cannot change the phone."
  : > "$HOME/.tinta-hello"
fi
`;

/** What a freshly unpacked system needs here: DNS, hosts, /tmp, the stand-ins for /proc, a profile. */
function prepareRootfs(root) {
  const etc = path.join(root, 'etc');
  fs.mkdirSync(etc, { recursive: true });
  // Android has no /etc/resolv.conf: public resolvers.
  const resolv = path.join(etc, 'resolv.conf');
  fs.rmSync(resolv, { force: true });
  fs.writeFileSync(resolv, 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n');
  const hosts = path.join(etc, 'hosts');
  if (!fs.existsSync(hosts)) fs.writeFileSync(hosts, '127.0.0.1 localhost\n::1 localhost ip6-localhost ip6-loopback\n');
  fs.mkdirSync(path.join(root, 'tmp'), { recursive: true });
  fs.chmodSync(path.join(root, 'tmp'), 0o1777);
  fs.mkdirSync(path.join(root, 'root'), { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.join(root, 'sdcard'), { recursive: true });
  fs.mkdirSync(path.join(root, 'storage'), { recursive: true });
  const proc = path.join(root, 'proc');
  fs.mkdirSync(proc, { recursive: true });
  for (const [name, text] of Object.entries(PROC_STAND_INS)) fs.writeFileSync(path.join(proc, `.${name}`), text);
  fs.mkdirSync(path.join(etc, 'profile.d'), { recursive: true });
  fs.writeFileSync(path.join(etc, 'profile.d', 'tinta.sh'), PROFILE);
}

// ---- Installing, looking, removing ----

const distroDir = (base, id) => path.join(base, id);

/** What is installed under `base`: { id, label, version, arch, installedAt } or null. */
function installed(base) {
  for (const id of Object.keys(DISTROS)) {
    try {
      const info = JSON.parse(fs.readFileSync(path.join(distroDir(base, id), MARK), 'utf8'));
      if (info?.id === id) return info;
    } catch {
      // not this one
    }
  }
  return null;
}

/**
 * Installs `id` (DISTROS) for `arch` ('arm64' | 'x64') under `base`: downloaded (or `file`, a
 * copy already here: the tests), checked, unpacked beside the old one and moved into place, then
 * prepared. onProgress({ phase: 'download' | 'unpack' | 'prepare', done, total }).
 */
async function install(base, { id = 'alpine', arch, file = null, onProgress = () => {}, signal, get, catalog = DISTROS } = {}) {
  const distro = catalog[id];
  if (!distro) throw new LinuxError('That Linux system is not offered.');
  const pick = distro.files[arch];
  if (!pick) throw new LinuxError(`${distro.label} is not offered for this phone's processor (${arch}).`);
  fs.mkdirSync(base, { recursive: true });
  for (const old of fs.readdirSync(base)) if (old.startsWith('.part-')) await removeTree(path.join(base, old));
  const work = fs.mkdtempSync(path.join(base, '.part-'));
  try {
    let archive = file;
    if (!archive) {
      archive = path.join(work, 'download.tar.gz');
      await download(pick.url, archive, { sha256: pick.sha256, size: pick.size, get, signal, onProgress: (done, total) => onProgress({ phase: 'download', done, total }) });
    } else {
      const sum = crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
      if (sum !== pick.sha256) throw new LinuxError('The file is not the one expected (its SHA-256 differs).');
    }
    const root = path.join(work, 'root');
    const stats = await extractTarGz(archive, root, { signal, onProgress: (done, total) => onProgress({ phase: 'unpack', done, total }) });
    if (!fs.existsSync(path.join(root, 'bin')) && !fs.existsSync(path.join(root, 'usr', 'bin'))) throw new LinuxError('That archive is not a Linux system.');
    onProgress({ phase: 'prepare', done: 0, total: 1 });
    prepareRootfs(root);
    const info = { id, label: distro.label, version: distro.version, arch, installedAt: new Date().toISOString(), files: stats.files };
    fs.writeFileSync(path.join(root, MARK), JSON.stringify(info));
    const dest = distroDir(base, id);
    if (fs.existsSync(dest)) await removeTree(dest);
    fs.renameSync(root, dest);
    onProgress({ phase: 'prepare', done: 1, total: 1 });
    return info;
  } finally {
    await removeTree(work);
  }
}

/** Removes a tree, making its folders writable first (apk and the archive may leave some read-only). */
async function removeTree(dir) {
  if (!fs.existsSync(dir)) return;
  const open = (p) => {
    let st;
    try {
      st = fs.lstatSync(p);
    } catch {
      return;
    }
    if (!st.isDirectory()) return;
    try {
      fs.chmodSync(p, 0o700);
    } catch {
      // as it is
    }
    for (const name of fs.readdirSync(p)) open(path.join(p, name));
  };
  open(dir);
  await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3 });
}

function remove(base) {
  const info = installed(base);
  if (!info) return Promise.resolve(false);
  return removeTree(distroDir(base, info.id)).then(() => true);
}

/** Size on disk of a tree (links not followed). */
function treeSize(dir) {
  let total = 0;
  const walk = (p) => {
    let st;
    try {
      st = fs.lstatSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) for (const name of fs.readdirSync(p)) walk(path.join(p, name));
    else total += st.size;
  };
  walk(dir);
  return total;
}

// ---- Running it ----

const GUEST_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

/**
 * The PRoot command for a shell in the system installed under `base`: { file, args, env, cwd }.
 * `proot`, `loader`: the programs (the app's native libraries); `cwd`: a folder of the phone's
 * storage starts there (it is bound at the same path), anything else in /root; `binds`: folders
 * of the phone seen inside (those that exist); `readable(p)`: /proc's own files that can be read.
 */
function shellCommand(base, { proot, loader, tmp, cwd = '', binds = ['/sdcard', '/storage'], readable = canRead, exists = fs.existsSync, term = 'xterm-256color', hostEnv = {} } = {}) {
  const info = installed(base);
  if (!info) throw new LinuxError('Linux is not installed.', 'missing');
  const root = distroDir(base, info.id);
  const distro = DISTROS[info.id];
  const bound = binds.filter((b) => exists(b));
  const inBound = cwd && bound.some((b) => cwd === b || cwd.startsWith(`${b}/`));
  const args = ['--kill-on-exit', '--link2symlink', '-L', '--sysvipc', '-0', '-r', root, '-b', '/dev', '-b', '/proc', '-b', '/sys', '-b', '/dev/urandom:/dev/random', '-b', '/proc/self/fd:/dev/fd', '-b', `${path.join(root, 'tmp')}:/dev/shm`];
  for (const name of Object.keys(PROC_STAND_INS)) if (!readable(`/proc/${name}`)) args.push('-b', `${path.join(root, 'proc', `.${name}`)}:/proc/${name}`);
  for (const b of bound) args.push('-b', b);
  args.push('-w', inBound ? cwd : '/root');
  const guest = { HOME: '/root', USER: 'root', LOGNAME: 'root', SHELL: distro.shell, TERM: term, COLORTERM: 'truecolor', LANG: 'C.UTF-8', PATH: GUEST_PATH, TMPDIR: '/tmp', TERM_PROGRAM: 'TrackerEditor' };
  args.push('/usr/bin/env', '-i', ...Object.entries(guest).map(([k, v]) => `${k}=${v}`), distro.shell, '-l');
  fs.mkdirSync(tmp, { recursive: true });
  const env = { ...hostEnv, PROOT_TMP_DIR: tmp, PROOT_LOADER: loader };
  delete env.LD_PRELOAD;
  return { file: proot, args, env, cwd: root, info };
}

function canRead(p) {
  try {
    fs.readFileSync(p, { flag: 'r' }).length;
    return true;
  } catch {
    return false;
  }
}

/** The processor's name as DISTROS has it: 'arm64', 'x64', or null. */
const archOf = (arch = process.arch) => ({ arm64: 'arm64', x64: 'x64' })[arch] ?? null;

module.exports = {
  archOf, download, entryParts, extractTarGz, headerOf, install, installed, paxRecords, prepareRootfs, remove, removeTree, resolveInside, shellCommand, treeSize,
  DISTROS, GUEST_PATH, LinuxError, MARK, PROC_STAND_INS,
};
