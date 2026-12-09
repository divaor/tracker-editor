#!/usr/bin/env node
// Linux on the phone, the whole way, on a Linux machine (CI's phone-linux job): PRoot built from
// the app's pins for this machine (scripts/android-linux.mjs --host), Alpine for this processor
// installed by electron/phoneLinux.cjs as the Android app does it, a shell started from its
// command line in a pseudo-terminal (node-pty, as electron/localShell.cjs), then what the guide
// promises: apk adding Python and pip, a venv with huggingface_hub, a file from Hugging Face, git.
//   node scripts/phone-linux-check.mjs <folder with libproot.so and libproot-loader.so>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const linux = require('../electron/phoneLinux.cjs');
const localShell = require('../electron/localShell.cjs');

const bin = path.resolve(process.argv[2] ?? 'out/proot-host');
const proot = path.join(bin, 'libproot.so');
const loader = path.join(bin, 'libproot-loader.so');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-linux-check-'));
const failed = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failed.push(name);
};

const arch = linux.archOf();
const phases = new Set();
const info = await linux.install(base, { arch, onProgress: (p) => phases.add(p.phase) });
check('installed: downloaded, checked, unpacked, prepared', info.version === linux.DISTROS.alpine.version && ['download', 'unpack', 'prepare'].every((p) => phases.has(p)), `${info.label} ${info.version} ${arch}, ${info.files} files`);

// A folder standing in for the phone's storage, bound at the same path inside.
const storage = path.join(base, 'storage');
fs.mkdirSync(storage);
fs.writeFileSync(path.join(storage, 'from-the-phone.txt'), 'hello from outside\n');
const cmd = linux.shellCommand(base, { proot, loader, tmp: path.join(base, '.proot-tmp'), cwd: storage, binds: [storage], hostEnv: localShell.shellEnv() });
const proc = localShell.spawnPty(cmd.file, cmd.args, { name: 'xterm-256color', cols: 160, rows: 40, cwd: cmd.cwd, env: cmd.env });
let output = '';
let exited = null;
proc.onData((d) => {
  output += d;
  process.stdout.write(d.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''));
});
proc.onExit((e) => (exited = e));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
/** Types `line` and waits for it to end: { code, text } (what it printed). The mark is split in the line typed, so its echo never matches. */
async function run(line, timeout = 120000) {
  const id = ++n;
  const from = output.length;
  proc.write(`${line}; echo "__TIN""TA_${id}__ $?"\r`);
  const mark = new RegExp(`__TINTA_${id}__ (\\d+)`);
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const m = mark.exec(output.slice(from));
    if (m) return { code: Number(m[1]), text: output.slice(from, from + m.index) };
    if (exited) return { code: -1, text: `the shell ended (${JSON.stringify(exited)})` };
    await wait(200);
  }
  return { code: -2, text: `no answer in ${timeout / 1000} s` };
}

await wait(1500);
check('the shell says how to add programs (once)', /apk add python3/.test(output), output.slice(-300));
let r = await run('cat /etc/alpine-release; id -u; pwd');
check('Alpine, as root, in the phone folder it was opened in', r.code === 0 && r.text.includes(linux.DISTROS.alpine.version) && /\n0\r?\n/.test(r.text) && r.text.includes(storage), r.text.slice(-200));
r = await run(`cat ${path.join(storage, 'from-the-phone.txt')} && echo made-inside > ${path.join(storage, 'from-linux.txt')}`);
check("the phone's files, read and written", r.code === 0 && r.text.includes('hello from outside') && fs.readFileSync(path.join(storage, 'from-linux.txt'), 'utf8') === 'made-inside\n', r.text.slice(-200));
r = await run('apk add --no-progress python3 py3-pip git', 600000);
check('apk add python3 py3-pip git', r.code === 0, r.text.slice(-400));
r = await run(`python3 -c 'import sys; print(6*7, sys.version.split()[0])'`);
check('Python runs', r.code === 0 && /\b42\b/.test(r.text), r.text.slice(-200));
r = await run('python3 -m venv /root/hf && /root/hf/bin/pip install --quiet --disable-pip-version-check huggingface_hub', 900000);
check('pip installs huggingface_hub in a venv', r.code === 0, r.text.slice(-600));
r = await run(`/root/hf/bin/python -c "from huggingface_hub import hf_hub_download as d; print(open(d('hf-internal-testing/tiny-random-bert', 'config.json', local_dir='/root/model')).read()[:400])"`, 300000);
check('a file downloaded from Hugging Face', r.code === 0 && /"model_type": "bert"/.test(r.text), r.text.slice(-400));
r = await run('git --version && git init -q /root/repo && echo ok');
check('git works', r.code === 0 && /git version/.test(r.text), r.text.slice(-200));
r = await run('ln /root/model/config.json /root/hardlink && cat /root/hardlink | head -c 20 && echo');
check('hard links (PRoot turns them into links)', r.code === 0, r.text.slice(-200));

proc.write('exit\r');
const end = Date.now() + 10000;
while (!exited && Date.now() < end) await wait(100);
check('exit ends it', Boolean(exited), JSON.stringify(exited));
const size = linux.treeSize(path.join(base, 'alpine'));
console.log(`Size with Python, pip, git and huggingface_hub: ${Math.round(size / 1048576)} MB`);
await linux.remove(base);
check('removed', !fs.existsSync(path.join(base, 'alpine')));
console.log(failed.length ? `\n${failed.length} failed: ${failed.join('; ')}` : '\nAll passed');
process.exit(failed.length ? 1 : 0);
