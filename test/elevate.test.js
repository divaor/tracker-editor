// Saving as administrator (electron/elevate.cjs): what each system is asked to run, with the
// system's question stood in for (the scripts run here as this user where they are POSIX sh).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const elevate = require('../electron/elevate.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'elevate-test-'));
const runSync = (program, args, input) => spawnSync(program, args, { input });

test('a refusal for permissions is one to ask about; others are not', () => {
  assert.equal(elevate.isDenied({ code: 'EACCES' }), true);
  assert.equal(elevate.isDenied({ code: 'EPERM' }), true);
  assert.equal(elevate.isDenied({ code: 'ENOENT' }), false);
  assert.equal(elevate.isDenied({ code: 'EROFS' }), false);
  assert.equal(elevate.isDenied(null), false);
});

test('how each system asks', () => {
  const none = () => null;
  assert.equal(elevate.elevationOf({ platform: 'win32', findProgram: none }), 'uac');
  assert.equal(elevate.elevationOf({ platform: 'darwin', findProgram: none }), 'password');
  assert.equal(elevate.elevationOf({ platform: 'linux', findProgram: none }), null);
  assert.equal(elevate.elevationOf({ platform: 'linux', findProgram: () => '/usr/bin/pkexec' }), 'polkit');
  assert.equal(elevate.elevationOf({ platform: 'android', findProgram: () => '/usr/bin/pkexec' }), null);
  assert.match(elevate.elevationWords('uac'), /Windows will ask/);
  assert.equal(elevate.elevationWords(null), '');
});

test('Linux: pkexec runs a fixed sh script; the file is written in place from stdin', { skip: process.platform === 'win32' && 'sh and these names are not Windows’' }, async () => {
  const dir = tmp();
  const file = path.join(dir, "it's a \"file\" $(touch nope)");
  fs.writeFileSync(file, 'old text that is longer');
  fs.chmodSync(file, 0o640);
  const link = path.join(dir, 'hard');
  fs.linkSync(file, link);
  const before = fs.statSync(file);
  const calls = [];
  // pkexec stood in for: the program it names runs as this user.
  const run = async (program, args, { input }) => {
    calls.push([program, args]);
    const r = runSync(args[0], args.slice(1), input);
    return { code: r.status, stderr: String(r.stderr) };
  };
  const done = await elevate.writeElevated({ platform: 'linux', file, bytes: Buffer.from('new'), run, fs, tmpdir: dir, findProgram: () => '/usr/bin/pkexec' });
  assert.deepEqual(done, { ok: true });
  assert.equal(calls[0][0], '/usr/bin/pkexec');
  assert.deepEqual(calls[0][1], ['/bin/sh', '-c', 'cat > "$1"', 'sh', file]);
  assert.equal(fs.readFileSync(file, 'utf8'), 'new');
  assert.equal(fs.readFileSync(link, 'utf8'), 'new', 'the same file (hard links see it)');
  const after = fs.statSync(file);
  assert.equal(after.ino, before.ino);
  assert.equal(after.mode & 0o777, 0o640);
  assert.equal(fs.existsSync(path.join(dir, 'nope')), false, 'nothing in the name ran');
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('tinta-admin-')), [], 'no temporary folder on Linux');
});

test('Linux: the dialog dismissed, a wrong password, no pkexec', async () => {
  const file = path.join(tmp(), 'f');
  const base = { platform: 'linux', file, bytes: Buffer.from('x'), fs, tmpdir: os.tmpdir(), findProgram: () => '/usr/bin/pkexec' };
  assert.deepEqual(await elevate.writeElevated({ ...base, run: async () => ({ code: 126, stderr: '' }) }), { cancelled: true });
  assert.match((await elevate.writeElevated({ ...base, run: async () => ({ code: 127, stderr: '' }) })).error, /password was not accepted/);
  assert.match((await elevate.writeElevated({ ...base, run: async () => ({ code: 1, stderr: 'sh: 1: cannot create /x: Read-only file system\n' }) })).error, /Read-only file system/);
  assert.match((await elevate.writeElevated({ ...base, findProgram: () => null, run: async () => assert.fail('nothing runs') })).error, /pkexec/);
});

test('macOS: osascript gets the paths and the prompt as arguments, the bytes from a private file', { skip: process.platform === 'win32' && 'a name with quotes is not Windows’' }, async () => {
  const dir = tmp();
  const file = path.join(dir, 'hosts " & do shell script "touch nope');
  fs.writeFileSync(file, 'old');
  let seen;
  const run = async (program, args) => {
    seen = { program, args };
    // Stands in for osascript: argv are what follows the -e lines.
    const argv = args.slice(elevate.MAC_SCRIPT.length * 2);
    assert.equal(fs.statSync(argv[0]).mode & 0o777, 0o600);
    fs.writeFileSync(argv[1], fs.readFileSync(argv[0]));
    return { code: 0, stderr: '' };
  };
  const done = await elevate.writeElevated({ platform: 'darwin', file, bytes: Buffer.from('new'), run, fs, tmpdir: dir, findProgram: () => null, name: 'hosts' });
  assert.deepEqual(done, { ok: true });
  assert.equal(seen.program, '/usr/bin/osascript');
  const script = seen.args.filter((_, i) => i % 2 === 1).slice(0, elevate.MAC_SCRIPT.length);
  assert.deepEqual(script, elevate.MAC_SCRIPT);
  assert.ok(!seen.args.slice(0, elevate.MAC_SCRIPT.length * 2).some((a) => a.includes(dir)), 'no path in the script');
  assert.equal(seen.args.at(-2), file);
  assert.match(seen.args.at(-1), /Tinta wants to save “hosts” as administrator/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'new');
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('tinta-admin-')), [], 'the temporary folder is gone');
  const cancelled = await elevate.writeElevated({ platform: 'darwin', file, bytes: Buffer.from('x'), run: async () => ({ code: 1, stderr: '0:180: execution error: User canceled. (-128)\n' }), fs, tmpdir: dir, findProgram: () => null });
  assert.deepEqual(cancelled, { cancelled: true });
  const failed = await elevate.writeElevated({ platform: 'darwin', file, bytes: Buffer.from('x'), run: async () => ({ code: 1, stderr: '0:180: execution error: /bin/sh: x: Operation not permitted (1)\n' }), fs, tmpdir: dir, findProgram: () => null });
  assert.equal(failed.error, '/bin/sh: x: Operation not permitted');
});

// Windows' elevated half as the launcher hands it over: base64 of UTF-16LE.
const decodeCommand = (b64) => Buffer.from(b64, 'base64').toString('utf16le');
const literals = (script) => [...script.matchAll(/V '([A-Za-z0-9+/=]*)'/g)].map((m) => Buffer.from(m[1], 'base64').toString('utf8'));

test('Windows: Start-Process -Verb RunAs, the paths only as base64 literals in a fixed script', async () => {
  const dir = tmp();
  const file = "C:\\Windows\\System32\\drivers\\etc\\hosts'; Remove-Item C:\\ -Recurse; '";
  let seen;
  const run = async (program, args, { env }) => {
    seen = { program, args, env };
    const inner = decodeCommand(env.TINTA_ELEVATED);
    const [source, target, out] = literals(inner);
    assert.equal(target, file);
    assert.equal(fs.readFileSync(source, 'utf8'), 'new');
    fs.writeFileSync(out, 'ok');
    return { code: 0, stderr: '' };
  };
  const done = await elevate.writeElevated({ platform: 'win32', file, bytes: Buffer.from('new'), run, fs, tmpdir: dir, findProgram: () => null, systemRoot: 'C:\\Windows' });
  assert.deepEqual(done, { ok: true });
  assert.equal(seen.program, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.equal(decodeCommand(seen.args.at(-1)), elevate.WINDOWS_LAUNCHER);
  assert.match(elevate.WINDOWS_LAUNCHER, /-Verb RunAs/);
  const inner = decodeCommand(seen.env.TINTA_ELEVATED);
  assert.ok(!inner.includes('Remove-Item'), 'the path is not in the script as text');
  // The script with its literals taken out is the same whatever the paths.
  const shape = (s) => s.replace(/V '[^']*'/g, "V ''");
  assert.equal(shape(inner), shape(elevate.windowsElevatedScript('a', 'b', 'c')));
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('tinta-admin-')), []);
});

test('Windows: UAC declined, the elevated half failing, never run', async () => {
  const dir = tmp();
  const base = { platform: 'win32', file: 'C:\\x', bytes: Buffer.from('x'), fs, tmpdir: dir, findProgram: () => null };
  assert.deepEqual(await elevate.writeElevated({ ...base, run: async () => ({ code: 1223, stderr: '' }) }), { cancelled: true });
  const failing = async (_p, _a, { env }) => {
    const out = literals(decodeCommand(env.TINTA_ELEVATED))[2];
    fs.writeFileSync(out, 'error\nThe process cannot access the file because it is being used by another process.');
    return { code: 1, stderr: '' };
  };
  assert.match((await elevate.writeElevated({ ...base, run: failing })).error, /being used by another process/);
  assert.match((await elevate.writeElevated({ ...base, run: async () => ({ code: 2, stderr: 'Start-Process: something\n' }) })).error, /Start-Process: something/);
  assert.throws(() => elevate.windowsElevatedScript('a', 'b\nc', 'd'), /cannot be used/);
});

test('the elevated PowerShell script runs and writes in place (where PowerShell is installed)', { skip: !spawnSync('pwsh', ['-v']).stdout?.length && 'no PowerShell here' }, () => {
  const dir = tmp();
  const source = path.join(dir, 'source');
  const file = path.join(dir, "it's");
  const out = path.join(dir, 'out');
  fs.writeFileSync(source, 'new');
  fs.writeFileSync(file, 'old text that is longer');
  const r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-EncodedCommand', elevate.encodedCommand(elevate.windowsElevatedScript(source, file, out))]);
  assert.equal(r.status, 0, String(r.stderr));
  assert.equal(fs.readFileSync(out, 'utf8'), 'ok');
  assert.equal(fs.readFileSync(file, 'utf8'), 'new');
});

test("plainError: the last line, without osascript's frame", () => {
  assert.equal(elevate.plainError('a\nb\n'), 'b');
  assert.equal(elevate.plainError('12:34: execution error: Nope (-60005)'), 'Nope');
  assert.equal(elevate.plainError(''), '');
});

test('spawnRun: the real spawner, with /usr/bin/env standing in for pkexec', { skip: !fs.existsSync('/usr/bin/env') && 'no /usr/bin/env' }, async () => {
  const dir = tmp();
  const file = path.join(dir, 'f');
  fs.writeFileSync(file, 'old');
  const done = await elevate.writeElevated({ platform: 'linux', file, bytes: Buffer.from('é new\n'), run: elevate.spawnRun, fs, tmpdir: dir, findProgram: () => '/usr/bin/env' });
  assert.deepEqual(done, { ok: true });
  assert.equal(fs.readFileSync(file, 'utf8'), 'é new\n');
  const missing = await elevate.spawnRun(path.join(dir, 'no-such-program'), []);
  assert.equal(missing.code, -1);
});
