// The tinta command (electron/cliCommand.cjs) and what `tinta …` hands the app (launchedPaths with
// --tinta-cli). Windows and macOS are simulated here: their scripts as text (and the sh ones run
// with stand-ins for cygpath, wslpath and open), the registry and osascript through stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const cli = require('../electron/cliCommand.cjs');
const { launchedPaths, lineSuffix } = require('../electron/shellIntegration.cjs');
const { CLI_FLAG, MARK } = cli;

const tmp = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `tinta-cli-${name}-`)));
// The sh scripts and the Linux/macOS installs are checked on a POSIX system: on Windows, Git's sh
// sees /c/… paths and the POSIX path rules meet Windows' own (the release tests on all three).
const posixHost = process.platform !== 'win32';
const hasSh = posixHost && spawnSync('sh', ['-c', 'true']).status === 0;
const canLink = posixHost && (() => {
  const dir = tmp('link');
  try {
    fs.symlinkSync(path.join(dir, 'a'), path.join(dir, 'b'));
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForFile(file, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('END')) return fs.readFileSync(file, 'utf8');
  throw new Error(`${file} did not come`);
}
// A stand-in program: writes where it ran and its arguments, one a line.
const recorder = (dir, name = 'fake-tinta') => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `#!/bin/sh\n{ echo "PWD=$PWD"; for a do echo "ARG=$a"; done; echo END; } > ${JSON.stringify(path.join(dir, 'out.txt'))}\n`, { mode: 0o755 });
  return file;
};

const WIN_EXE = 'C:\\Users\\Ana\\AppData\\Local\\Programs\\tracker-editor\\Tinta.exe';
const WIN_ENV = { USERPROFILE: 'C:\\Users\\Ana', LOCALAPPDATA: 'C:\\Users\\Ana\\AppData\\Local', APPDATA: 'C:\\Users\\Ana\\AppData\\Roaming', ProgramFiles: 'C:\\Program Files' };

test('what the scripts start: the portable exe, the AppImage, development with its switches', () => {
  assert.deepEqual(cli.launchOf({ platform: 'win32', execPath: 'C:\\Temp\\unpacked\\Tinta.exe', env: { PORTABLE_EXECUTABLE_FILE: 'D:\\Apps\\Tinta-portable.exe' } }), { exe: 'D:\\Apps\\Tinta-portable.exe', args: [CLI_FLAG] });
  assert.deepEqual(cli.launchOf({ platform: 'linux', execPath: '/tmp/.mount_TintaX/tinta', env: { APPIMAGE: '/home/ana/Apps/Tinta.AppImage' }, noSandbox: true }), { exe: '/home/ana/Apps/Tinta.AppImage', args: ['--no-sandbox', CLI_FLAG] });
  assert.deepEqual(cli.launchOf({ platform: 'darwin', execPath: '/x/Electron.app/Contents/MacOS/Electron', env: { APPIMAGE: '/nope' }, defaultApp: true, appPath: '/src/tinta' }), { exe: '/x/Electron.app/Contents/MacOS/Electron', args: ['/src/tinta', CLI_FLAG] });
});

test('tinta.cmd: start so the shell does not wait, paths under a variable, % doubled, UTF-8 only when needed', () => {
  const text = cli.cmdScript({ exe: WIN_EXE, args: [CLI_FLAG] }, { env: WIN_ENV });
  assert.ok(text.startsWith('@echo off\r\n'), 'no BOM, first line');
  assert.ok(text.endsWith('\r\n') && !/[^\r]\n/.test(text), 'CRLF lines');
  assert.ok(text.includes(MARK));
  assert.ok(text.includes('\r\nstart "" "%LOCALAPPDATA%\\Programs\\tracker-editor\\Tinta.exe" --tinta-cli %*\r\n'), text);
  assert.ok(!/chcp/.test(text) && !/[^\x00-\x7f]/.test(text), 'ASCII, no code page change');
  // A user name with an accent stays inside the variable; the longest variable wins.
  assert.equal(cli.cmdPath('C:\\Users\\José\\AppData\\Local\\Programs\\Tinta.exe', { USERPROFILE: 'C:\\Users\\José', localappdata: 'C:\\Users\\José\\AppData\\Local\\' }), '%LOCALAPPDATA%\\Programs\\Tinta.exe');
  assert.equal(cli.cmdPath('c:\\program files\\Tinta\\Tinta.exe', WIN_ENV), '%ProgramFiles%\\Tinta\\Tinta.exe');
  assert.equal(cli.cmdPath('C:\\Users\\Anabel\\x.exe', WIN_ENV), 'C:\\Users\\Anabel\\x.exe', 'not a prefix of another name');
  // Elsewhere: % doubled, and what is not ASCII read as UTF-8 for that line, the code page put back.
  const portable = cli.cmdScript({ exe: 'D:\\Programas\\Tinta Portátil 100%\\Tinta.exe', args: ['C:\\src\\tinta', '--no-sandbox', CLI_FLAG] }, { env: WIN_ENV });
  const lines = portable.split('\r\n');
  const start = lines.indexOf('start "" "D:\\Programas\\Tinta Portátil 100%%\\Tinta.exe" "C:\\src\\tinta" --no-sandbox --tinta-cli %*');
  assert.ok(start > 0, portable);
  assert.equal(lines[start - 1], 'chcp 65001 >nul');
  assert.match(lines[start - 2], /^for \/f "tokens=2 delims=:\." %%c in \('chcp'\) do set "tinta_cp=%%c"$/);
  assert.equal(lines[start + 1], 'chcp %tinta_cp% >nul');
  assert.equal(portable.match(/%\*/g).length, 1);
});

test('the sh scripts: quoted program, setsid on Linux, open -n on macOS, cygpath and wslpath on Windows', () => {
  const linux = cli.linuxScript({ exe: "/home/ana/My Apps/Tin'ta.AppImage", args: ['--no-sandbox', CLI_FLAG] });
  assert.ok(linux.startsWith('#!/bin/sh\n') && linux.includes(MARK));
  assert.ok(linux.includes("exe='/home/ana/My Apps/Tin'\\''ta.AppImage'\n"));
  assert.ok(linux.includes(`  setsid "$exe" '--no-sandbox' '--tinta-cli' "$@" </dev/null >/dev/null 2>&1 &\n`));
  assert.ok(linux.includes('  nohup "$exe"'), 'nohup where setsid is missing');
  const mac = cli.macScript({ exe: '/Applications/Tinta.app/Contents/MacOS/Tinta', args: [CLI_FLAG] });
  assert.equal(cli.bundleOf('/Applications/Tinta.app/Contents/MacOS/Tinta'), '/Applications/Tinta.app');
  assert.ok(mac.includes("app='/Applications/Tinta.app'\n") && mac.includes(`exec open -n -a "$app" --args '--tinta-cli' "$@"\n`), mac);
  assert.ok(cli.macScript({ exe: '/opt/tinta/tinta', args: [CLI_FLAG] }).includes(`nohup "$exe" '--tinta-cli' "$@"`), 'no bundle: the program itself');
  const bash = cli.bashScriptForWindows({ exe: WIN_EXE, args: [CLI_FLAG] });
  assert.ok(bash.includes(`win='${WIN_EXE}'\n`) && bash.includes('exe=$(cygpath -u "$win")') && bash.includes('exe=$(wslpath -u "$win")') && bash.includes('a=$(wslpath -w "$a")'));
  assert.ok(!bash.includes('\r'), 'LF: sh reads it');
  // What Windows' folder holds: the uninstaller's script is ASCII (Windows PowerShell reads it as ANSI).
  assert.deepEqual(cli.scriptFiles('win32', { exe: WIN_EXE, args: [CLI_FLAG] }, { env: WIN_ENV }).map((f) => f.name), ['tinta.cmd', 'tinta', 'remove-from-path.ps1']);
  assert.ok(!/[^\x00-\x7f]/.test(cli.REMOVE_PS));
  assert.match(cli.REMOVE_PS, /\$PSScriptRoot/);
  assert.match(cli.REMOVE_PS, /DoNotExpandEnvironmentNames/);
  assert.match(cli.REMOVE_PS, /GetValueKind\('Path'\)/);
  assert.deepEqual(cli.scriptFiles('linux', { exe: '/x', args: [CLI_FLAG] }).map((f) => [f.name, f.mode]), [['tinta', 0o755]]);
});

test('the Linux script runs Tinta on its own, from the folder it was typed in, with the arguments as given', { skip: !hasSh }, async () => {
  const dir = tmp('run-linux');
  const work = path.join(dir, 'work dir');
  fs.mkdirSync(work);
  const script = path.join(dir, 'tinta');
  fs.writeFileSync(script, cli.linuxScript({ exe: recorder(dir), args: ['--no-sandbox', CLI_FLAG] }));
  assert.equal(spawnSync('sh', [script, 'my file.txt', 'x.js:3', "it's"], { cwd: work }).status, 0);
  assert.equal(await waitForFile(path.join(dir, 'out.txt')), `PWD=${work}\nARG=--no-sandbox\nARG=--tinta-cli\nARG=my file.txt\nARG=x.js:3\nARG=it's\nEND\n`);
});

test('the macOS script gives open whole paths (the app starts at /)', { skip: !hasSh }, () => {
  const dir = tmp('run-mac');
  const work = path.join(dir, 'work');
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(work);
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'open'), `#!/bin/sh\nprintf '%s\\n' "$@" > ${JSON.stringify(path.join(dir, 'open.txt'))}\n`, { mode: 0o755 });
  const script = path.join(dir, 'tinta');
  fs.writeFileSync(script, cli.macScript({ exe: '/Applications/Tinta.app/Contents/MacOS/Tinta', args: [CLI_FLAG] }));
  const r = spawnSync('sh', [script, 'rel/f.txt', '/abs/g.txt', '-x', '.', 'new name.md:4'], { cwd: work, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(r.status, 0, String(r.stderr));
  assert.deepEqual(fs.readFileSync(path.join(dir, 'open.txt'), 'utf8').trim().split('\n'), ['-n', '-a', '/Applications/Tinta.app', '--args', CLI_FLAG, `${work}/rel/f.txt`, '/abs/g.txt', '-x', `${work}/.`, `${work}/new name.md:4`]);
});

test("Windows' sh script: Git Bash's cygpath, and WSL's paths made Windows' ones", { skip: !hasSh }, async () => {
  const dir = tmp('run-gitbash');
  const work = path.join(dir, 'work');
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(work);
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(work, 'here.txt'), 'x');
  const exe = recorder(dir);
  const script = path.join(dir, 'tinta');
  fs.writeFileSync(script, cli.bashScriptForWindows({ exe: WIN_EXE, args: [CLI_FLAG] }));
  const plain = `/usr/bin:/bin`;
  // Git Bash: cygpath -u names the program; the arguments go as typed (MSYS converts them).
  fs.writeFileSync(path.join(bin, 'cygpath'), `#!/bin/sh\n[ "$1" = -u ] && [ "$2" = ${JSON.stringify(WIN_EXE)} ] && echo ${JSON.stringify(exe)}\n`, { mode: 0o755 });
  assert.equal(spawnSync('sh', [script, 'here.txt'], { cwd: work, env: { ...process.env, PATH: `${bin}:${plain}` } }).status, 0);
  assert.equal(await waitForFile(path.join(dir, 'out.txt')), `PWD=${work}\nARG=--tinta-cli\nARG=here.txt\nEND\n`);
  // WSL: wslpath; a path that is there becomes \\wsl.localhost\…, a name that is not stays.
  fs.rmSync(path.join(bin, 'cygpath'));
  fs.rmSync(path.join(dir, 'out.txt'));
  fs.writeFileSync(path.join(bin, 'wslpath'), `#!/bin/sh\nif [ "$1" = -u ]; then echo ${JSON.stringify(exe)}; else echo "WIN:$2"; fi\n`, { mode: 0o755 });
  assert.equal(spawnSync('sh', [script, 'here.txt', 'new.txt:3'], { cwd: work, env: { ...process.env, PATH: `${bin}:${plain}` } }).status, 0);
  assert.equal(await waitForFile(path.join(dir, 'out.txt')), `PWD=${work}\nARG=--tinta-cli\nARG=WIN:here.txt\nARG=new.txt:3\nEND\n`);
});

test("Windows' Path: added once (any spelling), removed with every spelling, the rest kept as written", () => {
  const env = WIN_ENV;
  const dir = 'C:\\Users\\Ana\\AppData\\Roaming\\Tracker Editor\\bin';
  assert.equal(cli.withPathEntry('%USERPROFILE%\\.cargo\\bin;C:\\Tools', dir, env), `%USERPROFILE%\\.cargo\\bin;C:\\Tools;${dir}`);
  assert.equal(cli.withPathEntry('C:\\Tools;;', dir, env), `C:\\Tools;${dir}`);
  assert.equal(cli.withPathEntry('', dir, env), dir);
  for (const spelled of [dir, dir.toUpperCase(), `${dir}\\`, `"${dir}"`, '%APPDATA%\\Tracker Editor\\bin', '%appdata%\\tracker editor\\bin\\', 'C:/Users/Ana/AppData/Roaming/Tracker Editor/bin']) {
    assert.equal(cli.withPathEntry(`C:\\Tools;${spelled}`, dir, env), null, spelled);
    assert.equal(cli.withoutPathEntry(`%USERPROFILE%\\go\\bin;${spelled};C:\\Tools;${dir}`, dir, env), '%USERPROFILE%\\go\\bin;C:\\Tools', spelled);
  }
  assert.equal(cli.withoutPathEntry('C:\\Tools;%UNSET%\\bin', dir, env), null, 'not there: nothing to write');
  assert.equal(cli.withoutPathEntry(dir, dir, env), '');
  assert.ok(cli.pathHas('C:\\Tools;%APPDATA%\\Tracker Editor\\bin', dir, { platform: 'win32', env }));
  assert.ok(!cli.pathHas('C:\\Tools;%NOPE%\\Tracker Editor\\bin', dir, { platform: 'win32', env }));
  // The kind written: REG_EXPAND_SZ when it holds a variable or was one (or there was none).
  assert.equal(cli.regKind('C:\\Tools;C:\\x', 'String'), 'String');
  assert.equal(cli.regKind('%USERPROFILE%\\x', 'String'), 'ExpandString');
  assert.equal(cli.regKind('C:\\x', 'ExpandString'), 'ExpandString');
  assert.equal(cli.regKind('C:\\x', 'None'), 'ExpandString');
  // The PowerShell that reads and writes it: raw, values through the environment, never expanded.
  for (const ps of [cli.READ_PATH_PS, cli.WRITE_PATH_PS]) {
    assert.match(ps, /DoNotExpandEnvironmentNames/);
    assert.doesNotMatch(ps, /\[Environment\]::(Set|Get)EnvironmentVariable/);
  }
  assert.match(cli.WRITE_PATH_PS, /\$now -cne \$old/);
  assert.match(cli.WRITE_PATH_PS, /SendMessageTimeout\(\[IntPtr\]0xffff, 0x1A/);
  assert.deepEqual(cli.parseUserPath(`ExpandString ${Buffer.from('%USERPROFILE%\\bin;C:\\Ünïcode').toString('base64')}\r\n`), { kind: 'ExpandString', value: '%USERPROFILE%\\bin;C:\\Ünïcode' });
  assert.deepEqual(cli.parseUserPath('None '), { kind: 'None', value: '' });
  // PowerShell's errors under -EncodedCommand come as CLIXML: shown as their words.
  const clixml = '#< CLIXML\r\n<Objs Version="1.1.0.1" xmlns="http://schemas.microsoft.com/powershell/2004/04"><S S="Error">Requested registry access is not allowed._x000D__x000A_</S><S S="Error">At line:1 char:5 &amp; more_x000D__x000A_</S></Objs>';
  assert.equal(cli.readableError(clixml), 'Requested registry access is not allowed. At line:1 char:5 & more');
  assert.equal(cli.readableError('  plain words\n'), 'plain words');
});

test("Tinta's own terminals get the folder at the end of their PATH (Path on Windows)", () => {
  const win = cli.withBinOnPath({ Path: 'C:\\Windows;', HOME: 'x' }, 'C:\\Data\\bin', 'win32');
  assert.deepEqual(win, { Path: 'C:\\Windows;C:\\Data\\bin', HOME: 'x' });
  assert.equal(cli.withBinOnPath(win, 'c:\\data\\bin\\', 'win32'), win, 'there already');
  assert.equal(cli.withBinOnPath({ PATH: '/usr/bin' }, '/home/ana/.config/Tracker Editor/bin', 'linux').PATH, '/usr/bin:/home/ana/.config/Tracker Editor/bin');
  assert.equal(cli.withBinOnPath({}, '/b', 'darwin').PATH, '/b');
});

test('the state in words', () => {
  const base = { platform: 'linux', home: '/home/ana', binDir: '/home/ana/.config/Tracker Editor/bin', exe: '/opt/Tinta.AppImage', applied: '', script: 'missing', link: { dir: '/home/ana/.local/bin', file: '/home/ana/.local/bin/tinta', state: 'missing' }, onPath: false };
  let s = cli.cliStatus(base);
  assert.deepEqual([s.state, s.install, s.remove], ['off', 'Install', false]);
  assert.match(s.text, /~\/\.local\/bin/);
  s = cli.cliStatus({ ...base, link: { ...base.link, state: 'taken' } });
  assert.deepEqual([s.state, s.install], ['taken', null]);
  assert.match(s.text, /another tinta at ~\/\.local\/bin\/tinta/);
  s = cli.cliStatus({ ...base, script: 'current', link: { ...base.link, state: 'ours' } });
  assert.deepEqual([s.state, s.tone, s.remove], ['on', 'warn', true]);
  assert.match(s.text, /not on your PATH yet: log out and in again, or add export PATH="\$HOME\/\.local\/bin:\$PATH" to ~\/\.profile/);
  s = cli.cliStatus({ ...base, script: 'current', link: { ...base.link, state: 'ours' }, onPath: true });
  assert.deepEqual([s.state, s.tone, s.text], ['on', 'ok', 'Installed as ~/.local/bin/tinta.']);
  s = cli.cliStatus({ ...base, script: 'other', applied: '/home/ana/Old/Tinta.AppImage', appliedThere: true, link: { ...base.link, state: 'ours' } });
  assert.deepEqual([s.state, s.install], ['other', 'Use this copy']);
  assert.match(s.text, /another copy of Tinta: \/home\/ana\/Old\/Tinta\.AppImage/);
  assert.deepEqual([cli.cliStatus({ ...base, script: 'other', applied: '/gone', appliedThere: false }).install, cli.cliStatus({ ...base, script: 'other', applied: '/gone' }).text], ['Write it again', 'tinta was written for Tinta as it was before (moved, or another version).']);
  assert.equal(cli.cliStatus({ ...base, script: 'current' }).install, 'Install again');
  // macOS: /usr/local/bin with a password.
  s = cli.cliStatus({ ...base, platform: 'darwin', home: '/Users/ana', link: { dir: '/usr/local/bin', file: '/usr/local/bin/tinta', state: 'missing' }, admin: true });
  assert.match(s.text, /It goes in \/usr\/local\/bin: macOS asks for an administrator's password/);
  // Windows.
  const win = { platform: 'win32', binDir: 'C:\\Users\\Ana\\AppData\\Roaming\\Tracker Editor\\bin', exe: WIN_EXE, script: 'current', inUserPath: true, inProcessPath: false };
  s = cli.cliStatus(win);
  assert.deepEqual([s.state, s.tone, s.remove], ['on', 'ok', true]);
  assert.match(s.text, /^Installed: C:\\Users\\Ana\\AppData\\Roaming\\Tracker Editor\\bin is on your Path\. Terminals opened from now on find it/);
  assert.doesNotMatch(cli.cliStatus({ ...win, inProcessPath: true }).text, /opened from now on/);
  assert.deepEqual([cli.cliStatus({ ...win, inUserPath: false }).state, cli.cliStatus({ ...win, inUserPath: false }).install], ['partial', 'Install again']);
  assert.match(cli.cliStatus({ ...win, script: 'missing', inUserPath: false }).text, /^Not installed\. Its folder goes on your Path/);
  assert.match(cli.cliStatus({ ...win, problem: 'the Path could not be read: x' }).text, /\(the Path could not be read: x\)$/);
});

// A stand-in for powershell.exe over a registry value { value, kind }: READ_PATH_PS and WRITE_PATH_PS.
function fakeRegistry(reg, { meddle } = {}) {
  reg.writes = 0;
  return async (file, args, opts = {}) => {
    assert.equal(file, 'powershell.exe');
    const script = Buffer.from(args[args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
    if (script === cli.READ_PATH_PS) return { stdout: `${reg.kind} ${reg.value ? Buffer.from(reg.value, 'utf8').toString('base64') : ''}` };
    assert.equal(script, cli.WRITE_PATH_PS);
    if (meddle && !reg.meddled) {
      reg.meddled = true;
      reg.value += ';C:\\Other';
    }
    const from = (v) => Buffer.from(v ?? '', 'base64').toString('utf8');
    if (from(opts.env.TINTA_PATH_OLD) !== reg.value) return { stdout: 'changed' };
    reg.value = from(opts.env.TINTA_PATH_NEW);
    reg.kind = reg.value ? opts.env.TINTA_PATH_KIND : 'None';
    reg.writes++;
    return { stdout: 'ok' };
  };
}

test('Windows: install writes the scripts and adds the folder to the Path once; remove puts the Path back', async () => {
  const binDir = path.join(tmp('win'), 'bin');
  const original = '%USERPROFILE%\\.cargo\\bin;C:\\Tools';
  const reg = { value: original, kind: 'ExpandString' };
  let applied = '';
  const make = (env = { ...WIN_ENV, Path: 'C:\\Windows' }) => cli.createCliCommand({ platform: 'win32', binDir, env, launch: { exe: WIN_EXE, args: [CLI_FLAG] }, applied: () => applied, run: fakeRegistry(reg) });
  let tool = make();
  assert.equal((await tool.status()).state, 'off');
  await tool.install();
  applied = WIN_EXE;
  assert.deepEqual(fs.readdirSync(binDir).sort(), ['remove-from-path.ps1', 'tinta', 'tinta.cmd']);
  assert.ok(fs.readFileSync(path.join(binDir, 'tinta.cmd'), 'utf8').includes('"%LOCALAPPDATA%\\Programs\\tracker-editor\\Tinta.exe" --tinta-cli %*'));
  assert.deepEqual([reg.value, reg.kind, reg.writes], [`${original};${binDir}`, 'ExpandString', 1]);
  await tool.install();
  assert.equal(reg.writes, 1, 'there already: not written again');
  let s = await tool.status();
  assert.deepEqual([s.state, s.tone], ['on', 'ok']);
  assert.match(s.text, /Terminals opened from now on find it/);
  tool = make({ ...WIN_ENV, Path: `C:\\Windows;${binDir}` });
  assert.doesNotMatch((await tool.status()).text, /opened from now on/);
  // Another copy wrote it (a portable exe that is still there).
  const other = cli.createCliCommand({ platform: 'win32', binDir, env: WIN_ENV, launch: { exe: 'D:\\Tinta-portable.exe', args: [CLI_FLAG] }, applied: () => applied, run: fakeRegistry(reg) });
  assert.equal((await other.status()).state, 'other');
  await tool.remove();
  assert.deepEqual([reg.value, reg.kind], [original, 'ExpandString']);
  assert.ok(!fs.existsSync(binDir));
  assert.equal((await tool.status()).state, 'off');
});

test('Windows: a Path of REG_SZ stays one, none at all is made and removed, a Path changed meanwhile is read again', async () => {
  const binDir = path.join(tmp('win2'), 'bin');
  const launch = { exe: WIN_EXE, args: [CLI_FLAG] };
  let reg = { value: 'C:\\Tools', kind: 'String' };
  await cli.createCliCommand({ platform: 'win32', binDir, env: WIN_ENV, launch, run: fakeRegistry(reg) }).install();
  assert.deepEqual([reg.value, reg.kind], [`C:\\Tools;${binDir}`, 'String']);
  reg = { value: '', kind: 'None' };
  const tool = cli.createCliCommand({ platform: 'win32', binDir, env: WIN_ENV, launch, run: fakeRegistry(reg) });
  await tool.install();
  assert.deepEqual([reg.value, reg.kind], [binDir, 'ExpandString']);
  await tool.remove();
  assert.deepEqual([reg.value, reg.kind], ['', 'None']);
  reg = { value: 'C:\\Tools', kind: 'ExpandString' };
  await cli.createCliCommand({ platform: 'win32', binDir, env: WIN_ENV, launch, run: fakeRegistry(reg, { meddle: true }) }).install();
  assert.equal(reg.value, `C:\\Tools;C:\\Other;${binDir}`, 'the other change is kept');
});

test('Linux: a link in ~/.local/bin to the script; someone else’s tinta is left alone', { skip: !canLink }, async () => {
  const root = tmp('linux');
  const home = path.join(root, 'home');
  const binDir = path.join(root, 'config', 'Tracker Editor', 'bin');
  fs.mkdirSync(home);
  let login = '';
  let applied = '';
  const make = (exe = '/opt/Tinta.AppImage') => cli.createCliCommand({ platform: 'linux', binDir, home, env: { PATH: '/usr/bin' }, launch: { exe, args: [CLI_FLAG] }, applied: () => applied, loginPath: async () => login });
  const tool = make();
  const link = path.join(home, '.local', 'bin', 'tinta');
  assert.equal((await tool.status()).state, 'off');
  await tool.install();
  applied = '/opt/Tinta.AppImage';
  assert.equal(fs.readlinkSync(link), path.join(binDir, 'tinta'));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(binDir, 'tinta')).mode & 0o777, 0o755);
  assert.ok(fs.readFileSync(link, 'utf8').includes("exe='/opt/Tinta.AppImage'"));
  let s = await tool.status();
  assert.deepEqual([s.state, s.tone], ['on', 'warn'], s.text);
  login = `/usr/bin:${home}/.local/bin`;
  s = await tool.status();
  assert.deepEqual([s.state, s.tone, s.text], ['on', 'ok', 'Installed as ~/.local/bin/tinta.']);
  // Written by another copy that is still there: "Use this copy" writes it for this one.
  const old = path.join(root, 'Old.AppImage');
  fs.writeFileSync(old, '');
  assert.ok(tool.scriptsCurrent());
  await make(old).install();
  applied = old;
  assert.ok(!tool.scriptsCurrent(), 'written for the other copy');
  s = await tool.status();
  assert.deepEqual([s.state, s.install], ['other', 'Use this copy']);
  await tool.install();
  applied = '/opt/Tinta.AppImage';
  assert.equal((await tool.status()).state, 'on');
  await tool.remove();
  assert.ok(!fs.existsSync(link) && !fs.existsSync(binDir));
  // A tinta of someone else's.
  fs.writeFileSync(link, '#!/bin/sh\necho mine\n');
  s = await tool.status();
  assert.deepEqual([s.state, s.install], ['taken', null]);
  await assert.rejects(tool.install(), /another tinta at .*tinta, so Tinta leaves it alone/);
  assert.equal(fs.readFileSync(link, 'utf8'), '#!/bin/sh\necho mine\n');
  // A link to nothing (an old place) is replaced.
  fs.rmSync(link);
  fs.symlinkSync(path.join(root, 'gone', 'tinta'), link);
  await tool.install();
  assert.equal(fs.readlinkSync(link), path.join(binDir, 'tinta'));
});

test('macOS: ~/.local/bin when the login PATH has it, else /usr/local/bin with an administrator’s password', { skip: !canLink || !hasSh }, async () => {
  const root = tmp('mac');
  const home = path.join(root, 'Users', 'ana');
  const binDir = path.join(home, 'Library', 'Application Support', 'Tracker Editor', 'bin');
  const systemDir = path.join(root, 'usr', 'local', 'bin');
  fs.mkdirSync(home, { recursive: true });
  const launch = { exe: '/Applications/Tinta.app/Contents/MacOS/Tinta', args: [CLI_FLAG] };
  const scripts = [];
  // osascript: the shell command in `do shell script "…"` run for real (here, as this user).
  const osascript = async (file, args) => {
    assert.equal(file, 'osascript');
    scripts.push(args[1]);
    if (scripts.cancel) throw new Error('execution error: User canceled. (-128)');
    const m = /^do shell script "((?:[^"\\]|\\.)*)" with prompt "(?:[^"\\]|\\.)*" with administrator privileges$/.exec(args[1]);
    assert.ok(m, args[1]);
    const r = spawnSync('sh', ['-c', m[1].replace(/\\(.)/g, '$1')]);
    assert.equal(r.status, 0, String(r.stderr));
    return { stdout: '' };
  };
  let login = `/usr/bin:${home}/.local/bin`;
  const make = () => cli.createCliCommand({ platform: 'darwin', binDir, home, env: { PATH: '/usr/bin:/bin' }, launch, loginPath: async () => login, run: osascript, systemDir });
  let tool = make();
  await tool.install();
  assert.equal(fs.readlinkSync(path.join(home, '.local', 'bin', 'tinta')), path.join(binDir, 'tinta'));
  assert.equal(scripts.length, 0, 'no password');
  assert.ok(fs.readFileSync(path.join(binDir, 'tinta'), 'utf8').includes('exec open -n -a "$app"'));
  await tool.remove();
  // Not on the login PATH: /usr/local/bin, which cannot be written (it is not there): osascript.
  login = `/usr/bin:${systemDir}`;
  tool = make();
  let s = await tool.status();
  assert.deepEqual([s.state, s.install], ['off', 'Install']);
  assert.match(s.text, /administrator's password/);
  scripts.cancel = true;
  await assert.rejects(tool.install(), /No password was given, so nothing changed/);
  scripts.cancel = false;
  await tool.install();
  assert.match(scripts.at(-1), /^do shell script "mkdir -p '.*' && ln -sfn '.*Application Support\/Tracker Editor\/bin\/tinta' '.*\/usr\/local\/bin\/tinta'" with prompt "Tinta wants to add the tinta command to .*\." with administrator privileges$/);
  assert.equal(fs.readlinkSync(path.join(systemDir, 'tinta')), path.join(binDir, 'tinta'));
  s = await tool.status();
  assert.deepEqual([s.state, s.tone, s.text], ['on', 'ok', `Installed as ${systemDir}/tinta.`]);
  await tool.remove();
  assert.ok(!fs.existsSync(path.join(systemDir, 'tinta')));
});

test('tinta …: names that are not there read as a line, a new file or missing; files carry their folder', () => {
  const dir = tmp('launch');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'a\nb\nc\n');
  fs.mkdirSync(path.join(dir, 'sub'));
  const argv = ['/opt/Tinta.AppImage', '--no-sandbox', CLI_FLAG, 'notes.txt', 'notes.txt:2:4', 'notes.txt:3', 'sub', 'sub/', '.', 'new.md', 'sub/new.md:7', 'nofolder/x.txt', 'gone/', 'tracker-editor://file/abc'];
  const notes = path.join(dir, 'notes.txt');
  assert.deepEqual(launchedPaths(argv, { cwd: dir }), [
    { path: notes, dir: false, cli: true, folder: dir },
    { path: notes, dir: false, folder: dir, line: 2, column: 4, cli: true },
    { path: notes, dir: false, folder: dir, line: 3, cli: true },
    { path: path.join(dir, 'sub'), dir: true, cli: true },
    { path: path.join(dir, 'sub'), dir: true, cli: true },
    { path: dir, dir: true, cli: true },
    { path: path.join(dir, 'new.md'), dir: false, folder: dir, create: true, cli: true },
    { path: path.join(dir, 'sub', 'new.md'), dir: false, folder: path.join(dir, 'sub'), create: true, cli: true },
    { path: path.join(dir, 'nofolder', 'x.txt'), dir: false, missing: true, cli: true },
    { path: path.join(dir, 'gone'), dir: false, missing: true, cli: true },
  ]);
  // Without --tinta-cli (Explorer's Open with, a file dropped on the icon): as before.
  assert.deepEqual(launchedPaths(argv.filter((a) => a !== CLI_FLAG), { cwd: dir }), [
    { path: notes, dir: false },
    { path: path.join(dir, 'sub'), dir: true },
    { path: path.join(dir, 'sub'), dir: true },
    { path: dir, dir: true },
  ]);
  // `tinta` alone: nothing to open (the window comes to the front).
  assert.deepEqual(launchedPaths(['/opt/Tinta.AppImage', CLI_FLAG], { cwd: dir }), []);
  // Lines: a Windows drive is not one, line 0 is none, a:1:2 is a at 1:2 or a:1 at line 2.
  assert.deepEqual(lineSuffix('C:\\work\\f.txt:12'), [{ name: 'C:\\work\\f.txt', line: 12, column: undefined }]);
  assert.deepEqual(lineSuffix('f.txt:12:3'), [{ name: 'f.txt', line: 12, column: 3 }, { name: 'f.txt:12', line: 3, column: undefined }]);
  assert.deepEqual(lineSuffix('C:12'), []);
  assert.deepEqual(lineSuffix('f.txt:0'), []);
  assert.deepEqual(lineSuffix('notes'), []);
});

test('the uninstaller takes the folder off the Path with the script Tinta wrote, only when not updating', () => {
  const nsh = fs.readFileSync(new URL('../build/installer.nsh', import.meta.url), 'utf8');
  const guarded = nsh.slice(nsh.indexOf('${ifNot} ${isUpdated}'), nsh.indexOf('${endIf}'));
  assert.ok(guarded.includes(`-ExecutionPolicy Bypass -File "$APPDATA\\Tracker Editor\\bin\\${cli.REMOVE_SCRIPT}"`), nsh);
  assert.ok(guarded.includes('RMDir /r "$APPDATA\\Tracker Editor\\bin"'));
  assert.ok(guarded.includes('DeleteRegKey HKCU "Software\\Classes\\TrackerEditor.File"'));
});
