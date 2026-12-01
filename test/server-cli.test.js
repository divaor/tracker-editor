// The tinta command on servers (0.57; electron/serverCli.cjs): the request format and how a name
// typed on the server becomes a path there; the server's sh script run here under each shell this
// machine has, answered by a stand-in for Tinta; setting it up and taking it off with bash, zsh,
// fish and sh as the login shell; and the whole way over SSH (test/helpers/ssh-server.cjs):
// `tinta notes.txt:3` typed on the server reaches onRequest, and `tinta -w` waits for done().
// Windows' scripts are checked as texts (no PowerShell here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const cli = require('../electron/serverCli.cjs');
const { createRemote } = require('../electron/remote.cjs');
const { startSshServer } = require('./helpers/ssh-server.cjs');

const posixHost = process.platform !== 'win32';
const have = (cmd) => posixHost && spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8' }).status === 0;
const tmp = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('requests: the lines the command writes, read back; anything odd is a problem', () => {
  assert.deepEqual(cli.parseRequest('tinta 1\ncwd /srv/app\narg notes.txt\narg a b.txt\nwait\n'), { cwd: '/srv/app', args: ['notes.txt', 'a b.txt'], wait: true });
  assert.deepEqual(cli.parseRequest('tinta 1\r\ncwd C:\\Users\\me\r\narg x.txt\r\n'), { cwd: 'C:\\Users\\me', args: ['x.txt'], wait: false });
  assert.deepEqual(cli.parseRequest('tinta 2\ncwd /a\nlater thing\narg x\n'), { cwd: '/a', args: ['x'], wait: false }, 'a newer command’s keys are left out');
  assert.ok(cli.parseRequest('hello').problem);
  assert.ok(cli.parseRequest('tinta 1\narg x\n').problem, 'no folder');
  assert.ok(cli.parseRequest('tinta 1\ncwd /a\n').problem, 'nothing named');
  assert.ok(cli.parseRequest(`tinta 1\ncwd /a\n${'arg x\n'.repeat(40)}`).problem, 'too many');
  assert.ok(cli.parseRequest('tinta 1\ncwd /a\narg x\u0000y\n').problem);
});

test('paths: made whole by the server’s rules; Windows ones as its SFTP names them; shares refused', () => {
  assert.deepEqual(cli.serverPath('notes.txt', '/srv/app'), { native: '/srv/app/notes.txt', sftp: '/srv/app/notes.txt' });
  assert.deepEqual(cli.serverPath('../x/../y.txt', '/srv/app'), { native: '/srv/y.txt', sftp: '/srv/y.txt' });
  assert.deepEqual(cli.serverPath('/etc/hosts', '/srv/app'), { native: '/etc/hosts', sftp: '/etc/hosts' });
  assert.deepEqual(cli.serverPath('web.config', 'C:\\inetpub\\wwwroot', { windows: true }), { native: 'C:\\inetpub\\wwwroot\\web.config', sftp: '/C:/inetpub/wwwroot/web.config' });
  assert.deepEqual(cli.serverPath('D:\\logs\\a.log', 'C:\\Users\\me', { windows: true }), { native: 'D:\\logs\\a.log', sftp: '/D:/logs/a.log' });
  assert.deepEqual(cli.serverPath('..\\..', 'C:\\Users\\me', { windows: true }), { native: 'C:\\', sftp: '/C:' });
  assert.ok(cli.serverPath('x.txt', '\\\\files\\share\\dir', { windows: true }).problem, 'a network share');
  assert.ok(cli.serverPath('\\\\files\\share\\x.txt', 'C:\\', { windows: true }).problem);
  assert.ok(cli.serverPath('x', 'relative/dir').problem);
});

test('targets: a file, a folder, name:line, a new file in a folder that is there, or missing', async () => {
  const files = { '/srv/app': { dir: true }, '/srv/app/notes.txt': { dir: false }, '/srv/app/a:b.txt': { dir: false }, '/srv': { dir: true } };
  const stat = async (p) => files[p] ?? null;
  const at = (arg) => cli.targetFor(arg, '/srv/app', { stat });
  assert.deepEqual(await at('notes.txt'), { native: '/srv/app/notes.txt', sftp: '/srv/app/notes.txt', dir: false });
  assert.deepEqual(await at('.'), { native: '/srv/app', sftp: '/srv/app', dir: true });
  assert.deepEqual(await at('notes.txt:12:3'), { native: '/srv/app/notes.txt', sftp: '/srv/app/notes.txt', dir: false, line: 12, column: 3 });
  assert.deepEqual(await at('a:b.txt'), { native: '/srv/app/a:b.txt', sftp: '/srv/app/a:b.txt', dir: false }, 'a colon in a name that is there');
  assert.deepEqual(await at('new.md'), { native: '/srv/app/new.md', sftp: '/srv/app/new.md', dir: false, create: true });
  assert.deepEqual(await at('new.md:5'), { native: '/srv/app/new.md', sftp: '/srv/app/new.md', dir: false, create: true }, 'a new file named with a line: the name without it');
  assert.equal((await at('nowhere/x.txt')).missing, true);
  assert.equal((await at('gone/')).missing, true, 'a folder that is not there is not made');
  const win = { '/C:/Users/me': { dir: true }, '/C:/Users/me/a.txt': { dir: false } };
  const w = (arg) => cli.targetFor(arg, 'C:\\Users\\me', { windows: true, stat: async (p) => win[p] ?? null });
  assert.deepEqual(await w('a.txt:4'), { native: 'C:\\Users\\me\\a.txt', sftp: '/C:/Users/me/a.txt', dir: false, line: 4 });
  assert.deepEqual(await w('b.txt'), { native: 'C:\\Users\\me\\b.txt', sftp: '/C:/Users/me/b.txt', dir: false, create: true });
});

test('answers, the scripts’ key=value lines and PowerShell’s base64', () => {
  assert.equal(cli.replyText(true), 'ok\n');
  assert.equal(cli.replyText(false, ['Not found: /x\u001b[31m', '', 'two\nlines']), 'error\nNot found: /x [31m\ntwo lines\n');
  assert.deepEqual(cli.parseKv('shell=bash\nrc=/h/.bashrc\nrc=/h/.profile\nhow=rc\nnoise\n'), { shell: 'bash', rc: ['/h/.bashrc', '/h/.profile'], removed: [], how: 'rc' });
  const b64 = Buffer.from('ps=5.1.14393.0\nos=10.0.14393.0\nfound=C:\\Users\\me\\.tinta\\bin\\tinta.cmd').toString('base64');
  assert.deepEqual(cli.psAnswer(`#< CLIXML\r\n<Objs/>${b64}`), { ps: '5.1.14393.0', os: '10.0.14393.0', found: 'C:\\Users\\me\\.tinta\\bin\\tinta.cmd', rc: [], removed: [] });
  assert.deepEqual(cli.psAnswer('path=added'), { path: 'added' });
  assert.equal(cli.versionOf(cli.POSIX_SCRIPT), cli.VERSION);
  assert.equal(cli.versionOf(cli.WIN_PS1), cli.VERSION);
  assert.deepEqual(cli.nowLine({ windows: false, shell: 'bash', how: 'rc' }), { posix: '. ~/.tinta/env' });
  assert.equal(cli.nowLine({ windows: false, shell: 'bash', how: 'link' }), null, 'a folder on PATH already: it works at once');
  assert.ok(cli.nowLine({ windows: true }).powershell.includes('.tinta\\bin'));
});

test('the scripts are fixed ASCII texts; Windows’ have CRLF and fit cmd’s line', () => {
  for (const [name, text] of Object.entries({ POSIX_SCRIPT: cli.POSIX_SCRIPT, INSTALL_SH: cli.INSTALL_SH, STATUS_SH: cli.STATUS_SH, REMOVE_SH: cli.REMOVE_SH, WIN_CMD: cli.WIN_CMD, WIN_PS1: cli.WIN_PS1 })) {
    assert.ok(!/[^\x09\x0a\x0d\x20-\x7e]/.test(text), `${name} is ASCII`);
    assert.ok(text.includes(cli.MARK) || name === 'STATUS_SH', `${name} carries the mark`);
  }
  assert.ok(!/[^\r]\n/.test(cli.WIN_CMD) && !/[^\r]\n/.test(cli.WIN_PS1), 'CRLF on Windows');
  for (const ps of [cli.WIN_STATUS_PS, cli.WIN_PATH_ADD_PS, cli.WIN_PATH_REMOVE_PS]) assert.ok(cli.psCommand(ps).length < 8000, 'cmd takes at most 8,191 characters');
  assert.ok(cli.WIN_CMD.includes('-File "%~dp0..\\tinta.ps1" %*'), 'tinta.cmd runs the script above its folder');
  assert.ok(cli.WIN_PATH_ADD_PS.includes("DoNotExpandEnvironmentNames"), 'the Path read raw');
});

// ---- The server's script, here, answered by a stand-in for Tinta ----

const shells = [['sh', 'sh'], ['bash', 'bash'], ['dash', 'dash'], ['busybox', 'busybox sh']].filter(([cmd]) => have(cmd));

/** Runs the command in `cwd` with HOME=`home`: { code, out, err } when it ends. */
function runTinta(shell, home, cwd, args, env = {}) {
  const file = path.join(home, 'tinta-under-test');
  fs.writeFileSync(file, cli.POSIX_SCRIPT, { mode: 0o755 });
  const [cmd, ...pre] = shell.split(' ');
  const child = spawn(cmd, [...pre, file, ...args], { cwd, env: { PATH: process.env.PATH, HOME: home, TINTA_ANSWER_SECONDS: '2', ...env } });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  const done = new Promise((resolve) => child.on('close', (code) => resolve({ code, out, err })));
  return { child, done };
}

/** Answers requests in home/.tinta/requests as Tinta does: claims, reads, replies; `requests` keeps what came. */
function standIn(home, { reply = () => 'ok\n', done = false } = {}) {
  const dir = path.join(home, '.tinta', 'requests');
  const requests = [];
  let stop = false;
  (async () => {
    while (!stop) {
      for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
        if (!name.endsWith('.open')) continue;
        const id = name.slice(0, -5);
        try {
          fs.renameSync(path.join(dir, name), path.join(dir, `.${id}.taken`));
        } catch {
          continue;
        }
        const text = fs.readFileSync(path.join(dir, `.${id}.taken`), 'utf8');
        fs.rmSync(path.join(dir, `.${id}.taken`));
        requests.push({ id, text, req: cli.parseRequest(text) });
        fs.writeFileSync(path.join(dir, `.${id}.rtmp`), reply(cli.parseRequest(text)));
        fs.renameSync(path.join(dir, `.${id}.rtmp`), path.join(dir, `${id}.reply`));
        if (done) setTimeout(() => fs.writeFileSync(path.join(dir, `${id}.done`), ''), 300);
      }
      await sleep(50);
    }
  })();
  return { requests, stop: () => (stop = true), dir };
}

for (const [cmd, shell] of shells) {
  test(`the command under ${cmd}: a request with the folder and the names as typed; Tinta’s notes printed`, async () => {
    const home = tmp('tinta-home-');
    const work = path.join(home, 'my work');
    fs.mkdirSync(work);
    const t = standIn(home, { reply: () => 'ok\nNot found: /nope (nor its folder)\n' });
    try {
      const r = await runTinta(shell, home, work, ['notes.txt:3', 'with space.md', "it's \"quoted\" $HOME", '--', '-dash.txt']).done;
      assert.equal(r.code, 0, r.err);
      assert.equal(r.out, 'Not found: /nope (nor its folder)\n');
      assert.equal(t.requests.length, 1);
      assert.deepEqual(t.requests[0].req, { cwd: work, args: ['notes.txt:3', 'with space.md', "it's \"quoted\" $HOME", '-dash.txt'], wait: false });
      assert.deepEqual(fs.readdirSync(t.dir), [], 'nothing left behind');
    } finally {
      t.stop();
    }
  });

  test(`the command under ${cmd}: an error answer, -w waiting for done, and Tinta not answering`, async () => {
    const home = tmp('tinta-home-');
    let t = standIn(home, { reply: () => 'error\nThat server is not set up here any more.\n' });
    let r = await runTinta(shell, home, home, ['a.txt']).done;
    t.stop();
    assert.equal(r.code, 1);
    assert.match(r.err, /tinta: That server is not set up here any more\./);

    t = standIn(home, { done: true });
    const started = Date.now();
    r = await runTinta(shell, home, home, ['-w', 'COMMIT_EDITMSG']).done;
    t.stop();
    assert.equal(r.code, 0, r.err);
    assert.equal(t.requests[0].req.wait, true);
    assert.match(r.err, /Waiting until you close it in Tinta/);
    assert.ok(Date.now() - started >= 300, 'it waited for done');
    assert.deepEqual(fs.readdirSync(t.dir), []);

    // Nobody takes it: after the time it withdraws its request and says why.
    r = await runTinta(shell, home, home, ['b.txt']).done;
    assert.equal(r.code, 1);
    assert.match(r.err, /Tinta did not answer/);
    assert.deepEqual(fs.readdirSync(path.join(home, '.tinta', 'requests')), [], 'the request withdrawn');

    r = await runTinta(shell, home, home, []).done;
    assert.equal(r.code, 2);
    assert.match(r.err, /Usage: tinta/);
    r = await runTinta(shell, home, home, ['--nope']).done;
    assert.equal(r.code, 2);
    assert.match(r.err, /unknown option: --nope/);
    r = await runTinta(shell, home, home, ['--help']).done;
    assert.equal(r.code, 0);
    assert.match(r.out, /-w, --wait/);
  });
}

/** A stand-in tinta-edit in ~/.tinta/bin: it writes the arguments it got, one per line. */
function fakeEditor(home) {
  const bin = path.join(home, '.tinta', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const got = path.join(home, 'editor-got');
  fs.writeFileSync(path.join(bin, 'tinta-edit'), `#!/bin/sh\nfor a do printf '%s\\n' "$a"; done > '${got}'\necho edited-here\n`, { mode: 0o755 });
  return () => (fs.existsSync(got) ? fs.readFileSync(got, 'utf8').split('\n').filter(Boolean) : null);
}

for (const [cmd, shell] of shells) {
  test(`the command under ${cmd} with tinta-edit there: -t edits here; Tinta not watching: edits here at once; watching but silent: after a while`, async () => {
    const home = tmp('tinta-home-');
    const got = fakeEditor(home);
    let r = await runTinta(shell, home, home, ['-t', 'a.txt:3', '--', '-odd.txt']).done;
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'edited-here\n');
    assert.deepEqual(got(), ['--', 'a.txt:3', '-odd.txt'], 'the names as typed, after --');

    // No .watching: Tinta is not there, so no request is made.
    let started = Date.now();
    r = await runTinta(shell, home, home, ['b.txt']).done;
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(got(), ['--', 'b.txt']);
    assert.ok(Date.now() - started < 1500, 'at once');
    assert.ok(!fs.existsSync(path.join(home, '.tinta', 'requests')) || fs.readdirSync(path.join(home, '.tinta', 'requests')).length === 0, 'no request made');

    // Tinta was watching (a fresh .watching) and answers: Tinta opens it, not the editor.
    const dir = path.join(home, '.tinta', 'requests');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.watching'), '');
    const t = standIn(home);
    r = await runTinta(shell, home, home, ['c.txt']).done;
    t.stop();
    assert.equal(r.code, 0, r.err);
    assert.equal(t.requests[0].req.args[0], 'c.txt');
    assert.deepEqual(got(), ['--', 'b.txt'], 'the editor not run');

    // Watching, but nobody takes it: withdrawn, then edited here.
    started = Date.now();
    r = await runTinta(shell, home, home, ['d.txt']).done;
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /Tinta did not answer, so tinta-edit edits it here/);
    assert.deepEqual(got(), ['--', 'd.txt']);
    assert.ok(Date.now() - started >= 900, 'it waited first (whole seconds: date +%s)');
    assert.deepEqual(fs.readdirSync(dir), ['.watching'], 'the request withdrawn');

    // An old .watching (Tinta gone for minutes): edits here at once.
    const old = new Date(Date.now() - 10 * 60 * 1000);
    fs.utimesSync(path.join(dir, '.watching'), old, old);
    started = Date.now();
    r = await runTinta(shell, home, home, ['e.txt']).done;
    assert.deepEqual(got(), ['--', 'e.txt']);
    assert.ok(Date.now() - started < 1500);
  });
}

test('-t without tinta-edit says how to get it', { skip: !have('sh') && 'needs sh' }, async () => {
  const home = tmp('tinta-home-');
  const r = await runTinta('sh', home, home, ['-t', 'x.txt']).done;
  assert.equal(r.code, 1);
  assert.match(r.err, /tinta-edit is not on this server/);
});

// ---- Setting it up and taking it off, with each login shell ----

const loginShells = [['bash', '/bin/bash'], ['zsh', '/usr/bin/zsh'], ['fish', '/usr/bin/fish'], ['sh', '/bin/sh']].filter(([cmd, file]) => have(cmd) && fs.existsSync(file));
const runScript = (script, home, shell, env = {}) => {
  const r = spawnSync('sh', ['-c', script], { cwd: home, env: { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: home, SHELL: shell, ...env }, encoding: 'utf8' });
  return { ...r, kv: cli.parseKv(r.stdout) };
};

for (const [name, shell] of loginShells) {
  test(`set up with ${name} as the login shell: a start file reads ~/.tinta/env, a new login shell finds tinta; taking it off restores it`, () => {
    const home = tmp('tinta-setup-');
    fs.writeFileSync(path.join(home, '.bashrc'), '# mine\nalias ll="ls -l"\n');
    fs.writeFileSync(path.join(home, '.profile'), '# my profile\n');
    const before = { bashrc: fs.readFileSync(path.join(home, '.bashrc'), 'utf8'), profile: fs.readFileSync(path.join(home, '.profile'), 'utf8') };
    const r = runScript(cli.INSTALL_SH, home, shell);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.kv.how, 'rc');
    assert.ok(r.kv.rc.length >= 1, r.stdout);
    assert.equal(fs.statSync(path.join(home, '.tinta', 'bin', 'tinta')).mode & 0o777, 0o755);
    assert.equal(fs.statSync(path.join(home, '.tinta', 'requests')).mode & 0o777, 0o700);
    assert.equal(fs.readFileSync(path.join(home, '.tinta', 'bin', 'tinta'), 'utf8'), cli.POSIX_SCRIPT, 'the script as written here');
    const status = runScript(cli.STATUS_SH, home, shell);
    assert.equal(status.kv.version, String(cli.VERSION));
    assert.equal(status.kv.found, path.join(home, '.tinta', 'bin', 'tinta'), `a new ${name} login shell finds it`);
    // Again (an update): no second line.
    runScript(cli.INSTALL_SH, home, shell);
    for (const f of r.kv.rc) assert.equal(fs.readFileSync(f, 'utf8').split('Tinta command (server)').length - 1, 1, `${f}: one line`);
    const off = runScript(cli.REMOVE_SH, home, shell);
    assert.equal(off.status, 0, off.stderr);
    assert.ok(!fs.existsSync(path.join(home, '.tinta')));
    assert.equal(fs.readFileSync(path.join(home, '.bashrc'), 'utf8').trim(), before.bashrc.trim());
    assert.equal(fs.readFileSync(path.join(home, '.profile'), 'utf8').trim(), before.profile.trim());
    assert.equal(runScript(cli.STATUS_SH, home, shell).kv.found, '');
  });
}

test('set up where ~/.local/bin is on the login PATH already: a wrapper there, no start file touched; one not ours is left alone', { skip: !have('bash') && 'needs bash' }, () => {
  const home = tmp('tinta-setup-');
  fs.mkdirSync(path.join(home, '.local', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(home, '.profile'), 'PATH="$HOME/.local/bin:$PATH"\n');
  let r = runScript(cli.INSTALL_SH, home, '/bin/bash');
  assert.equal(r.kv.how, 'link', r.stdout + r.stderr);
  assert.equal(r.kv.link, path.join(home, '.local', 'bin', 'tinta'));
  assert.equal(fs.readFileSync(path.join(home, '.profile'), 'utf8'), 'PATH="$HOME/.local/bin:$PATH"\n');
  assert.equal(runScript(cli.STATUS_SH, home, '/bin/bash').kv.found, path.join(home, '.local', 'bin', 'tinta'));
  const wrapped = spawnSync(path.join(home, '.local', 'bin', 'tinta'), ['--help'], { env: { HOME: home, PATH: '/usr/bin:/bin' }, encoding: 'utf8' });
  assert.match(wrapped.stdout, /Usage: tinta/, 'the wrapper runs the script');
  runScript(cli.REMOVE_SH, home, '/bin/bash');
  assert.ok(!fs.existsSync(path.join(home, '.local', 'bin', 'tinta')));

  // Someone else's tinta there: kept, and the start file used instead.
  fs.writeFileSync(path.join(home, '.local', 'bin', 'tinta'), '#!/bin/sh\necho theirs\n', { mode: 0o755 });
  r = runScript(cli.INSTALL_SH, home, '/bin/bash');
  assert.equal(r.kv.how, 'rc');
  assert.equal(fs.readFileSync(path.join(home, '.local', 'bin', 'tinta'), 'utf8'), '#!/bin/sh\necho theirs\n');
  runScript(cli.REMOVE_SH, home, '/bin/bash');
  assert.equal(fs.readFileSync(path.join(home, '.local', 'bin', 'tinta'), 'utf8'), '#!/bin/sh\necho theirs\n', 'not ours: not removed');
});

// ---- The whole way over SSH ----

const sshSkip = !(posixHost && have('bash') && fs.existsSync('/usr/lib/openssh/sftp-server')) && 'needs bash and OpenSSH’s sftp-server';

async function sshSetup({ editorFor } = {}) {
  const home = tmp('tinta-ssh-home-');
  fs.writeFileSync(path.join(home, '.profile'), '# profile\n');
  const srv = await startSshServer({ shell: '/bin/bash', home, env: { PATH: '/usr/local/bin:/usr/bin:/bin' } });
  let data = {};
  const statuses = [];
  let cliRef = null;
  const remote = createRemote({
    store: { read: () => data, write: (d) => (data = JSON.parse(JSON.stringify(d))) },
    secrets: { get: (_id, kind) => (kind === 'password' ? srv.password : ''), set: () => {} },
    askHostKey: async () => true,
    onStatus: (s) => (statuses.push(s), cliRef?.onStatus(s)),
  });
  const conn = remote.saveConnection({ protocol: 'sftp', name: 'box', host: '127.0.0.1', port: srv.port, user: srv.user, auth: 'password' });
  const asked = [];
  let answerWith = { ok: true, waiting: false };
  let stored = {};
  cliRef = cli.createServerCli({
    remote,
    store: { read: () => stored, write: (d) => (stored = d) },
    onRequest: async (info) => (asked.push(info), answerWith),
    ...(editorFor ? { editorFor } : {}),
  });
  return {
    srv, remote, cli: cliRef, id: conn.id, home, asked, statuses,
    answer: (a) => (answerWith = a),
    stored: () => stored,
    done: async () => (cliRef.stop(), remote.disconnectAll(), await srv.close()),
  };
}

/** Runs a line on the server as a terminal there would (its login shell), in the background: { code, out, err }. */
async function onServer(s, line) {
  const session = await s.remote.sshSession(s.id);
  const r = await session.runCommand(`bash -l -c ${JSON.stringify(line)}`, { timeout: 30000 });
  return { code: r.code, out: r.stdout.toString(), err: r.stderr.toString() };
}

test('over SSH: set up from Tinta, then tinta notes.txt:3 typed there opens it here; tinta -w waits for done()', { skip: sshSkip }, async () => {
  const s = await sshSetup();
  try {
    let st = await s.cli.status(s.id);
    assert.equal(st.installed, false);
    assert.equal(st.windows, false);
    const set = await s.cli.install(s.id);
    assert.equal(set.installed, true);
    assert.equal(set.how, 'rc');
    assert.deepEqual(set.now, { posix: '. ~/.tinta/env' });
    assert.equal(set.onPath, true, 'a new login shell there finds it');
    assert.equal(s.cli.known(s.id), true);
    assert.deepEqual(s.stored().servers, [s.id], 'kept: this server has it');

    fs.writeFileSync(path.join(s.home, 'notes.txt'), 'a\nb\nc\n');
    fs.mkdirSync(path.join(s.home, 'site'));
    s.cli.setEager([s.id]);
    let r = await onServer(s, 'cd ~ && tinta notes.txt:3 site new.md nowhere/x.txt');
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /Not found: .*nowhere\/x\.txt \(nor its folder\)/);
    assert.equal(s.asked.length, 1);
    const q = s.asked[0];
    assert.equal(q.id, s.id);
    assert.equal(q.name, 'box');
    assert.equal(q.wait, false);
    const uri = (p) => `remote://${s.id}${path.join(s.home, p)}`;
    assert.deepEqual(q.items, [
      { path: uri('notes.txt'), dir: false, folder: `remote://${s.id}${s.home}`, line: 3, shown: path.join(s.home, 'notes.txt') },
      { path: uri('site'), dir: true, shown: path.join(s.home, 'site') },
      { path: uri('new.md'), dir: false, folder: `remote://${s.id}${s.home}`, create: true, shown: path.join(s.home, 'new.md') },
    ]);

    // Waiting: the command ends once done() says its tabs closed.
    s.answer({ ok: true, waiting: true });
    let ended = false;
    const waiting = onServer(s, 'cd ~ && tinta -w notes.txt').then((x) => ((ended = true), x));
    for (let i = 0; i < 100 && s.asked.length < 2; i++) await sleep(100);
    assert.equal(s.asked.length, 2);
    assert.equal(s.asked[1].wait, true);
    await sleep(1200);
    assert.equal(ended, false, 'still waiting');
    await s.cli.done(s.id, s.asked[1].reqId);
    r = await waiting;
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /Waiting until you close it/);

    // Tinta says no: the command says why and fails.
    s.answer({ ok: false, message: 'Tinta could not open it.' });
    r = await onServer(s, 'cd ~ && tinta notes.txt');
    assert.equal(r.code, 1);
    assert.match(r.err, /tinta: Tinta could not open it\./);

    // Nothing that is there: answered without asking the page.
    const before = s.asked.length;
    r = await onServer(s, 'cd ~ && tinta nowhere/y.txt');
    assert.equal(r.code, 1);
    assert.match(r.err, /Not found/);
    assert.equal(s.asked.length, before);

    const off = await s.cli.remove(s.id);
    assert.ok(off.removed.length);
    assert.equal(s.cli.known(s.id), false);
    st = await s.cli.status(s.id);
    assert.equal(st.installed, false);
    assert.equal(fs.readFileSync(path.join(s.home, '.profile'), 'utf8').trim(), '# profile');
  } finally {
    await s.done();
  }
});

test('over SSH: tinta-edit goes up with the command (the build for the server’s system), once per version; .watching says Tinta is there', { skip: sshSkip }, async () => {
  const builds = tmp('tinta-edit-builds-');
  const te = require('../electron/tintaEdit.cjs');
  const here = te.targetOfUname(spawnSync('uname', ['-s'], { encoding: 'utf8' }).stdout, spawnSync('uname', ['-m'], { encoding: 'utf8' }).stdout);
  let version = '9.9.1';
  const write = () => {
    fs.mkdirSync(path.join(builds, te.targetKey(here)), { recursive: true });
    fs.writeFileSync(path.join(builds, te.targetKey(here), 'tinta-edit'), `#!/bin/sh\n[ "$1" = --version ] && echo "tinta-edit ${version}" && exit 0\necho "editing $*"\n`);
  };
  write();
  const asked = [];
  const s = await sshSetup({ editorFor: (t) => (asked.push(te.targetKey(t)), te.targetKey(t) === te.targetKey(here) ? { file: path.join(builds, te.targetKey(t), 'tinta-edit'), version } : null) });
  try {
    let st = await s.cli.status(s.id);
    assert.equal(st.editor.version, '', 'none there yet');
    assert.equal(st.editor.available, true);
    const set = await s.cli.install(s.id);
    assert.equal(set.editor.version, '9.9.1');
    assert.equal(set.editor.current, true);
    assert.equal(set.editor.target, te.targetKey(here));
    const placed = path.join(s.home, '.tinta', 'bin', 'tinta-edit');
    assert.equal(fs.statSync(placed).mode & 0o777, 0o755);
    assert.ok(!fs.existsSync(path.join(s.home, '.tinta', 'bin', '.tinta-edit.new')));
    const r = await onServer(s, 'cd ~ && tinta-edit --version');
    assert.equal(r.out.trim(), 'tinta-edit 9.9.1', 'on the PATH of a new login shell');

    // The same version: not sent again.
    const before = fs.statSync(placed).mtimeMs;
    await sleep(50);
    await s.cli.install(s.id);
    assert.equal(fs.statSync(placed).mtimeMs, before);
    // A newer one: replaced.
    version = '9.9.2';
    write();
    st = await s.cli.install(s.id);
    assert.equal(st.editor.version, '9.9.2');

    // While Tinta looks at the server, .watching stays fresh.
    s.cli.setEager([s.id]);
    const mark = path.join(s.home, '.tinta', 'requests', '.watching');
    for (let i = 0; i < 50 && !fs.existsSync(mark); i++) await sleep(100);
    assert.ok(fs.existsSync(mark), '.watching written');
    assert.ok(Date.now() - fs.statSync(mark).mtimeMs < 10000);

    await s.cli.remove(s.id);
    assert.ok(!fs.existsSync(path.join(s.home, '.tinta')));
  } finally {
    await s.done();
  }
});

test('over SSH: a server known to have it, not connected, is connected quietly when a terminal is on it; nothing is asked', { skip: sshSkip }, async () => {
  const s = await sshSetup();
  try {
    await s.cli.install(s.id);
    s.remote.disconnectAll();
    await sleep(200);
    assert.equal(s.remote.isConnected(s.id), false);
    assert.equal(s.remote.signsInQuietly(s.id), true, 'its host key is known and its password saved');
    s.cli.setEager([s.id]);
    for (let i = 0; i < 50 && !s.remote.isConnected(s.id); i++) await sleep(100);
    assert.equal(s.remote.isConnected(s.id), true, 'connected for the command');
    const r = await onServer(s, 'cd ~ && tinta -- .');
    assert.equal(r.code, 0, r.err);
    assert.equal(s.asked.at(-1).items[0].dir, true);
  } finally {
    await s.done();
  }
});
