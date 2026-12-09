#!/usr/bin/env node
// PRoot for the Android app's Linux (electron/phoneLinux.cjs): termux/proot at a pinned tag and
// commit, with talloc (samba.org, pinned SHA-256) linked in statically, built with the Android
// NDK for arm64 into android/app/linux/bin/arm64-v8a/ as libproot.so and libproot-loader.so: the
// app's native libraries are the one place Android 10+ lets an app run programs from, so PRoot's
// loader is a file of its own there (PROOT_LOADER) rather than written out at run time.
//
//   node scripts/android-linux.mjs                 the NDK from ANDROID_NDK_LATEST_HOME, ANDROID_NDK_HOME,
//                                                 ANDROID_NDK_ROOT or $ANDROID_HOME/ndk/<newest>
//   node scripts/android-linux.mjs --host --out D  this computer's compiler (CI's Linux check)
//
// Sources and builds are kept in .cache/proot/ (git-ignored). Needs make, python3 (talloc's waf),
// readelf and git.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');

export const TALLOC = { version: '2.5.0', url: 'https://www.samba.org/ftp/talloc/talloc-2.5.0.tar.gz', sha256: '912afa237510ae542a7733998eb18a12bcda35ab6729c8e2ddb43e8d0ebab007' };
export const PROOT = { repo: 'https://github.com/termux/proot', tag: 'v5.1.107.104', commit: 'c0b2d098469a64a88c0a7e240b1a1dc252988cdb', version: '5.1.107.104' };
const API = 24; // the app's minSdkVersion
// Headers PRoot's sources use without including (Bionic's do not bring them along).
const PATCHES = [['extension/ashmem_memfd/ashmem_memfd.c', 'string.h']];

// Termux's answers to talloc's configure checks for Android (packages/libtalloc/build.sh).
const CROSS_ANSWERS = `Checking uname sysname type: "Linux"
Checking uname machine type: "dontcare"
Checking uname release type: "dontcare"
Checking uname version type: "dontcare"
Checking simple C program: OK
building library support: OK
Checking for large file support: OK
Checking for -D_FILE_OFFSET_BITS=64: OK
Checking for WORDS_BIGENDIAN: OK
Checking for C99 vsnprintf: OK
Checking for HAVE_SECURE_MKSTEMP: OK
rpath library support: OK
-Wl,--version-script support: FAIL
Checking correct behavior of strtoll: OK
Checking correct behavior of strptime: OK
Checking for HAVE_IFACE_GETIFADDRS: OK
Checking for HAVE_IFACE_IFCONF: OK
Checking for HAVE_IFACE_IFREQ: OK
Checking getconf LFS_CFLAGS: OK
Checking for large file support without additional flags: OK
Checking for working strptime: OK
Checking for HAVE_SHARED_MMAP: OK
Checking for HAVE_MREMAP: OK
Checking for HAVE_INCOHERENT_MMAP: OK
Checking getconf large file support flags work: OK
`;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const host = flag('--host');
const out = path.resolve(value('--out') ?? path.join(repo, 'android', 'app', 'linux', 'bin', 'arm64-v8a'));
const cache = path.join(repo, '.cache', 'proot');

const run = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { stdio: ['ignore', 'inherit', 'inherit'], ...opts });

function findNdk() {
  const env = process.env;
  for (const d of [env.ANDROID_NDK_LATEST_HOME, env.ANDROID_NDK_HOME, env.ANDROID_NDK_ROOT]) if (d && fs.existsSync(d)) return d;
  const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
  const dir = sdk && path.join(sdk, 'ndk');
  if (dir && fs.existsSync(dir)) {
    const newest = fs.readdirSync(dir).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
    if (newest) return path.join(dir, newest);
  }
  throw new Error('No Android NDK: set ANDROID_NDK_HOME (or run with --host for this computer).');
}

function toolchain() {
  if (host) return { cc: process.env.CC || 'cc', ar: process.env.AR || 'ar', strip: 'strip', objcopy: 'objcopy', objdump: 'objdump', name: `host-${process.platform}-${process.arch}` };
  const ndk = findNdk();
  const bin = path.join(ndk, 'toolchains', 'llvm', 'prebuilt', `${os.platform() === 'darwin' ? 'darwin' : 'linux'}-x86_64`, 'bin');
  const tool = (n) => path.join(bin, n);
  return { cc: tool(`aarch64-linux-android${API}-clang`), ar: tool('llvm-ar'), strip: tool('llvm-strip'), objcopy: tool('llvm-objcopy'), objdump: tool('llvm-objdump'), name: `android-arm64-${API}` };
}

async function fetchChecked(url, sha256, dest) {
  if (fs.existsSync(dest) && crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex') === sha256) return dest;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const got = crypto.createHash('sha256').update(bytes).digest('hex');
  if (got !== sha256) throw new Error(`${url}: SHA-256 ${got}, not ${sha256}`);
  fs.writeFileSync(dest, bytes);
  return dest;
}

function prootSource() {
  const dir = path.join(cache, `proot-${PROOT.commit}`);
  if (!fs.existsSync(path.join(dir, 'src', 'GNUmakefile'))) {
    fs.rmSync(dir, { recursive: true, force: true });
    run('git', ['clone', '--quiet', '--depth', '1', '--branch', PROOT.tag, PROOT.repo, dir]);
  }
  const commit = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  // A tag moved to another commit is refused (as scripts/drawio.mjs does).
  if (commit !== PROOT.commit) throw new Error(`${PROOT.tag} is ${commit} now, not ${PROOT.commit}`);
  return dir;
}

/** talloc as a static library for the toolchain: { include, lib } (its folder holding libtalloc.a). */
function buildTalloc(tc, tarball) {
  const work = path.join(cache, `talloc-${TALLOC.version}-${tc.name}`);
  const lib = path.join(work, 'lib');
  if (fs.existsSync(path.join(lib, 'libtalloc.a'))) return { include: lib, lib };
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(lib, { recursive: true });
  run('tar', ['xzf', tarball, '-C', work]);
  const src = path.join(work, `talloc-${TALLOC.version}`);
  const env = { ...process.env, CC: tc.cc, AR: tc.ar };
  const configure = ['--disable-rpath', '--disable-python', `--prefix=${path.join(work, 'prefix')}`];
  if (!host) {
    fs.writeFileSync(path.join(src, 'cross-answers.txt'), CROSS_ANSWERS);
    configure.push('--cross-compile', '--cross-answers=cross-answers.txt');
  }
  run('./configure', configure, { cwd: src, env });
  run('make', ['-j4'], { cwd: src, env });
  // talloc and the bit of libreplace it needs, as compiled for our compiler (not a host one).
  const commands = JSON.parse(fs.readFileSync(path.join(src, 'bin', 'default', 'compile_commands.json'), 'utf8'));
  const objectOf = (file) => {
    const hit = commands.find((c) => c.file.endsWith(`/${file}`) && (c.arguments?.[0] ?? '').includes(path.basename(tc.cc)) && c.arguments.some((a) => /\.o$/.test(a)));
    const o = hit?.arguments.find((a, i) => hit.arguments[i - 1] === '-o' || /^-o.+\.o$/.test(a));
    return o ? path.resolve(path.join(src, 'bin', 'default'), o.replace(/^-o/, '')) : null;
  };
  const objects = [objectOf('talloc.c'), objectOf('lib/replace/replace.c')];
  if (objects.some((o) => !o || !fs.existsSync(o))) throw new Error(`talloc's objects not found: ${objects.join(', ')}`);
  run(tc.ar, ['rcs', path.join(lib, 'libtalloc.a'), ...objects]);
  fs.copyFileSync(path.join(src, 'talloc.h'), path.join(lib, 'talloc.h'));
  return { include: lib, lib };
}

function buildProot(tc, talloc, source) {
  const work = path.join(cache, `proot-build-${tc.name}`);
  fs.rmSync(work, { recursive: true, force: true });
  fs.cpSync(source, work, { recursive: true, filter: (p) => !p.includes(`${path.sep}.git`) });
  const src = path.join(work, 'src');
  // Newer NDKs' clang refuses a function used without its header (memset, strcmp here): it is given.
  for (const [file, header] of PATCHES) {
    const p = path.join(src, file);
    const text = fs.readFileSync(p, 'utf8');
    if (!text.includes(`#include <${header}>`)) fs.writeFileSync(p, `#include <${header}>\n${text}`);
  }
  run('make', [
    '-j4',
    `CC=${tc.cc}`,
    `STRIP=${tc.strip}`,
    `OBJCOPY=${tc.objcopy}`,
    `OBJDUMP=${tc.objdump}`,
    // Any other function used without its header: a warning (in the log), not the end of the build.
    `CPPFLAGS=-D_FILE_OFFSET_BITS=64 -D_GNU_SOURCE -I. -I${talloc.include} -DARG_MAX=131072 -DVERSION="${PROOT.version}" -Wno-error=implicit-function-declaration`,
    `LDFLAGS=-L${talloc.lib} -ltalloc -Wl,-z,noexecstack`,
    // The loader stays a file of its own (PROOT_LOADER names it at run time); no 32-bit one.
    'PROOT_UNBUNDLE_LOADER=/proot-loader-is-named-by-PROOT_LOADER',
    'HAS_LOADER_32BIT=',
    'proot',
    'loader/loader',
  ], { cwd: src });
  return { proot: path.join(src, 'proot'), loader: path.join(src, 'loader', 'loader') };
}

async function main() {
  // The app's build (android/app/linux, kept between CI runs): done already when it was built from these pins.
  const stamp = value('--out') || host ? null : path.join(repo, 'android', 'app', 'linux', 'built.json');
  const pins = JSON.stringify({ proot: PROOT, talloc: TALLOC, api: API, patches: PATCHES });
  if (stamp && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === pins && ['libproot.so', 'libproot-loader.so'].every((n) => fs.existsSync(path.join(out, n)))) {
    console.log(`PRoot ${PROOT.version} is built already (${out})`);
    return;
  }
  fs.mkdirSync(cache, { recursive: true });
  const tc = toolchain();
  const tarball = await fetchChecked(TALLOC.url, TALLOC.sha256, path.join(cache, `talloc-${TALLOC.version}.tar.gz`));
  const talloc = buildTalloc(tc, tarball);
  const built = buildProot(tc, talloc, prootSource());
  fs.mkdirSync(out, { recursive: true });
  for (const [from, name] of [[built.proot, 'libproot.so'], [built.loader, 'libproot-loader.so']]) {
    const dest = path.join(out, name);
    fs.copyFileSync(from, dest);
    run(tc.strip, [dest]);
    fs.chmodSync(dest, 0o755);
  }
  fs.writeFileSync(path.join(cache, `built-${tc.name}.json`), `${JSON.stringify({ proot: PROOT, talloc: TALLOC, toolchain: tc.name, out }, null, 2)}\n`);
  if (stamp) fs.writeFileSync(stamp, pins);
  console.log(`PRoot ${PROOT.version} (${tc.name}) → ${out}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
