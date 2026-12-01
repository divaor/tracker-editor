'use strict';
// tinta-edit, Tinta's editor for the terminal (Go, in tinta-edit/): the systems it is built for,
// where a build of it is, and which one a server needs. scripts/tinta-edit.mjs builds them into
// out/tinta-edit/<os>-<arch>/ (the installers carry that folder as resources/tinta-edit); the
// release has each as a portable download, tinta-edit-<version>-<os>-<arch>[.exe].

const fs = require('node:fs');
const path = require('node:path');

const NAME = 'tinta-edit';

// Go's names: os, arch (GOARM 6 for 32-bit ARM: every Raspberry Pi runs it).
const TARGETS = [
  { os: 'linux', arch: 'amd64' },
  { os: 'linux', arch: 'arm64' },
  { os: 'linux', arch: 'arm', goarm: '6' },
  { os: 'darwin', arch: 'arm64' },
  { os: 'darwin', arch: 'amd64' },
  { os: 'windows', arch: 'amd64' },
  { os: 'windows', arch: 'arm64' },
  { os: 'freebsd', arch: 'amd64' },
];

const binaryName = (os) => (os === 'windows' ? `${NAME}.exe` : NAME);
const targetKey = (t) => `${t.os}-${t.arch}`;

/** Node's platform and arch → Go's target (null where there is no build). */
function targetOf(platform, arch) {
  const os = { win32: 'windows', darwin: 'darwin', linux: 'linux', freebsd: 'freebsd' }[platform];
  const a = { x64: 'amd64', arm64: 'arm64', arm: 'arm' }[arch];
  return TARGETS.find((t) => t.os === os && t.arch === a) ?? null;
}

/** A server's `uname -s` and `uname -m` (or Windows' PROCESSOR_ARCHITECTURE) → its target. */
function targetOfUname(system, machine) {
  const s = String(system ?? '').trim().toLowerCase();
  const m = String(machine ?? '').trim().toLowerCase();
  const os = s.startsWith('linux') ? 'linux' : s === 'darwin' ? 'darwin' : s === 'freebsd' ? 'freebsd' : s === 'windows' || s.startsWith('mingw') || s.startsWith('msys') || s.startsWith('cygwin') ? 'windows' : '';
  let arch = '';
  if (['x86_64', 'amd64', 'x64'].includes(m)) arch = 'amd64';
  else if (['aarch64', 'arm64', 'armv8l', 'armv8b'].includes(m) || m.startsWith('armv8')) arch = 'arm64';
  else if (/^armv[67]/.test(m) || m === 'armhf' || m === 'arm') arch = 'arm';
  return TARGETS.find((t) => t.os === os && t.arch === arch) ?? null;
}

/** The build for a target under root (out/tinta-edit, or resources/tinta-edit): its path, or null. */
function binaryFor(root, target) {
  if (!root || !target) return null;
  const file = path.join(root, targetKey(target), binaryName(target.os));
  try {
    return fs.statSync(file).size > 0 ? file : null;
  } catch {
    return null;
  }
}

/** Where the builds are: the installed app's resources, else the checkout's out/tinta-edit. */
function buildsRoot({ packaged = false, resourcesPath = '', appDir = path.join(__dirname, '..') } = {}) {
  return packaged && resourcesPath ? path.join(resourcesPath, NAME) : path.join(appDir, 'out', NAME);
}

/** The version the builds under root were made as (their version.json), '' when unknown. */
function buildVersion(root) {
  try {
    return String(JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8')).version ?? '');
  } catch {
    return '';
  }
}

/** The portable download's name for a target. */
const assetName = (version, t) => `${NAME}-${version}-${targetKey(t)}${t.os === 'windows' ? '.exe' : ''}`;

/** `tinta-edit 0.58.0` → '0.58.0' ('' when it is not that). */
function versionFromOutput(text) {
  return /^tinta-edit (\S+)/m.exec(String(text ?? ''))?.[1] ?? '';
}

module.exports = { NAME, TARGETS, binaryName, targetKey, targetOf, targetOfUname, binaryFor, buildsRoot, buildVersion, assetName, versionFromOutput };
