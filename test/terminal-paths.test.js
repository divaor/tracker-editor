// Paths in a terminal's lines (terminalPaths.js): found as links, where each one goes, and the server
// an ssh login reaches. The variables a shell says (terminalTabs.js terminalVariable, withVariable).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionForLogin, cleanVars, findTerminalPaths, joinPath, linkTarget, posixNormal } from '../app/js/terminalPaths.js';
import { isPathValue, MAX_TERMINAL_VARS, terminalVariable, withVariable } from '../app/js/terminalTabs.js';
import { loginCommand, loginWithin } from '../app/js/sshCommand.js';

// The paths of a line as [text, form] (text: what the link covers).
const paths = (line, opts) => findTerminalPaths(line, opts).map((p) => [line.slice(p.from, p.to), p.form]);
const one = (line, opts) => findTerminalPaths(line, opts)[0];

test('absolute paths: Windows, UNC, POSIX, ~, with a line and column after them', () => {
  assert.deepEqual(paths('Saved to D:\\work\\reports\\2026-11\\out.txt'), [['D:\\work\\reports\\2026-11\\out.txt', 'windows']]);
  assert.deepEqual(paths('copy C:/tmp/a.txt \\\\nas\\share\\backup\\'), [['C:/tmp/a.txt', 'windows'], ['\\\\nas\\share\\backup\\', 'unc']]);
  assert.deepEqual(paths('wrote /var/log/app/run.log and ~/notes/today.md'), [['/var/log/app/run.log', 'posix'], ['~/notes/today.md', 'home']]);
  assert.deepEqual(one('Error in /srv/site/app.js:12:5 here'), { from: 9, to: 30, path: '/srv/site/app.js', form: 'posix', line: 12, column: 5 });
  assert.deepEqual(one('at D:\\src\\x.ts:40'), { from: 3, to: 17, path: 'D:\\src\\x.ts', form: 'windows', line: 40 });
  // Punctuation after it is the sentence's; brackets and = end it.
  assert.deepEqual(paths('See /tmp/out.txt. Then (in /etc/hosts), --out=/tmp/x, [/a/b]'), [['/tmp/out.txt', 'posix'], ['/etc/hosts', 'posix'], ['/tmp/x', 'posix'], ['/a/b', 'posix']]);
  assert.deepEqual(paths('PATH=/usr/bin:/bin'), [['/usr/bin', 'posix'], ['/bin', 'posix']]);
  // A prompt's folder.
  assert.deepEqual(paths('PS D:\\work\\reports> echo hi'), [['D:\\work\\reports', 'windows']]);
  assert.deepEqual(paths('ana@web-1:/var/www$ ls'), [['/var/www', 'posix']], 'a prompt’s folder, without its $');
  assert.deepEqual(paths('file:///tmp/x.log and file:///C:/a/b.txt'), [['/tmp/x.log', 'posix'], ['C:/a/b.txt', 'windows']]);
});

test('not paths: web addresses, numbers, a lone /, words', () => {
  assert.deepEqual(paths('see https://example.com/a/b.html or http://10.0.0.1:8080/x'), []);
  assert.deepEqual(paths('done 5/5 in 1/2 s on 2026/11/29, HTTP/1.1 200'), []);
  assert.deepEqual(paths('a / b // c'), []);
  assert.deepEqual(paths('console.log Object.keys e.g. v1.2.3 node.version'), []);
  assert.deepEqual(paths(''), []);
  assert.deepEqual(paths("it's done, that's all"), []);
});

test('relative paths that look like files, and names with a known extension', () => {
  assert.deepEqual(paths('modified: src/app.js and ./build.sh, ../docs/x'), [['src/app.js', 'relative'], ['./build.sh', 'relative'], ['../docs/x', 'relative']]);
  assert.deepEqual(paths('wrote out.txt and 183-out.txt, read README.md'), [['out.txt', 'relative'], ['183-out.txt', 'relative'], ['README.md', 'relative']]);
  assert.deepEqual(paths('.\\script.ps1 reports\\2026-11-29'), [['.\\script.ps1', 'relative'], ['reports\\2026-11-29', 'relative']]);
  assert.deepEqual(one('src/x.ts:7'), { from: 0, to: 10, path: 'src/x.ts', form: 'relative', line: 7 });
});

test('everyday output: listings, Git, npm, Node, Python, compilers, progress bars', () => {
  const texts = (line) => paths(line).map(([t]) => t);
  const cases = [
    ['drwxr-xr-x  2 ana ana 4096 Nov 29 10:00 reports', []],
    ['-rw-r--r--  1 ana ana  120 Nov 29 10:00 build.sh', ['build.sh']],
    ['        modified:   app/js/terminals.js', ['app/js/terminals.js']],
    ["npm ERR! enoent ENOENT: no such file or directory, open '/home/ana/site/package.json'", ['/home/ana/site/package.json']],
    ['    at Object.<anonymous> (/home/ana/site/index.js:3:9)', ['/home/ana/site/index.js:3:9']],
    ['    at Module._compile (node:internal/modules/cjs/loader:1781:14)', []],
    ['  File "/srv/app/main.py", line 12, in <module>', ['/srv/app/main.py']],
    ['warning: LF will be replaced by CRLF in docs/guide.md.', ['docs/guide.md']],
    ['Downloading https://registry.npmjs.org/react/-/react-18.3.1.tgz (85 kB)', []],
    ['Successfully installed requests-2.32.3 urllib3-2.2.3', []],
    ['100%|██████████| 5/5 [00:01<00:00,  4.20it/s]', []],
    ['rsync -av ./dist/ ana@web-1:/var/www/site/', ['./dist/', '/var/www/site/']],
    [' Directory of D:\\work\\reports\\2026-11', ['D:\\work\\reports\\2026-11']],
    ["Get-ChildItem : Cannot find path 'D:\\work\\nope' because it does not exist.", ['D:\\work\\nope']],
    ["cp: cannot stat '/tmp/a dir/x.txt': No such file or directory", ['/tmp/a dir/x.txt']],
    ['    --> src/main.rs:4:5', ['src/main.rs:4:5']],
    ['TCP/IP and/or I/O and w/o', []],
    ['Python 3.12.1 (main, Dec 2026) [GCC 13.2.0] on linux', []],
    ["make[1]: Entering directory '/home/ana/proj/build'", ['/home/ana/proj/build']],
  ];
  for (const [line, want] of cases) assert.deepEqual(texts(line), want, line);
});

test('in quotes: spaces belong to the path; a sentence in quotes is read word by word', () => {
  assert.deepEqual(paths(`Tee-Object "D:\\my work\\out file.txt"`), [['D:\\my work\\out file.txt', 'windows']]);
  assert.deepEqual(paths(`cat '/tmp/a dir/x.log'`), [['/tmp/a dir/x.log', 'posix']]);
  assert.deepEqual(paths(`echo "see /tmp/x.log now"`), [['/tmp/x.log', 'posix']]);
  assert.deepEqual(paths(`tr -d '\\r'`), []);
  assert.deepEqual(paths(`"my docs/file.txt"`), [['my docs/file.txt', 'relative']]);
});

test('paths that start with a variable: one the terminal knows, an environment one, %NAME%', () => {
  const vars = { n: 'D:\\work\\reports\\2026-11' };
  // The lines of the person's example, with made-up names.
  assert.deepEqual(paths(`PS> $n = 'D:\\work\\reports\\2026-11'`, { vars }), [['$n', 'var'], ['D:\\work\\reports\\2026-11', 'windows']]);
  assert.deepEqual(paths('PS> $b = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$n\\build.sh"))', { vars }), [['$n\\build.sh', 'var']]);
  assert.deepEqual(paths(`PS> ssh -t web-1 "echo $b | base64 -d | tr -d '\\r' | sudo bash" 2>&1 | Tee-Object "$n\\web-1-out.txt"`, { vars }), [['$n\\web-1-out.txt', 'var']]);
  assert.deepEqual(one('$n\\out.txt', { vars }), { from: 0, to: 10, path: '$n\\out.txt', form: 'var', name: 'n' });
  assert.deepEqual(paths('${n}/x.log $Dir/x', { vars: { ...vars, dir: '/srv' } }), [['${n}/x.log', 'var']], 'with case unless the shell has none');
  assert.deepEqual(paths('$Dir/x', { vars: { dir: '/srv' }, nocase: true }), [['$Dir/x', 'var']], 'PowerShell: without case');
  assert.deepEqual(paths('$N/x'), [['$N/x', 'var']], 'a name in capitals: an environment variable, maybe');
  assert.deepEqual(paths('$unknown/x $HOME/src $env:APPDATA\\Code %USERPROFILE%\\.tinta'), [['$HOME/src', 'var'], ['$env:APPDATA\\Code', 'env'], ['%USERPROFILE%\\.tinta', 'env']]);
  assert.deepEqual(paths('$nope'), [], 'a lower-case name not known');
  assert.deepEqual(paths('$nx', { vars }), [], 'another name');
  assert.deepEqual(paths('$n-copy', { vars }), [], 'something right after the name');
});

test('where a link goes: the terminal’s server, a login’s, this computer', () => {
  const server = { connId: 'web-1', cwd: '/var/www/site' };
  assert.deepEqual(linkTarget(one('/etc/nginx/nginx.conf'), server), { remote: 'web-1', path: '/etc/nginx/nginx.conf' });
  assert.deepEqual(linkTarget(one('logs/app.log'), server), { remote: 'web-1', path: '/var/www/site/logs/app.log' });
  assert.deepEqual(linkTarget(one('../x.txt'), server), { remote: 'web-1', path: '/var/www/x.txt' });
  assert.deepEqual(linkTarget(one('~/notes.md'), server), { remote: 'web-1', typed: '~/notes.md' });
  assert.deepEqual(linkTarget(one('$HOME/notes.md'), server), { remote: 'web-1', typed: '$HOME/notes.md' });
  assert.equal(linkTarget(one('D:\\x.txt'), server), null);
  // A local terminal running ssh: POSIX paths are on that server; Windows ones stay here.
  const login = { connId: 'local', cwd: 'D:\\work', windows: true, kind: 'powershell', login: true };
  assert.deepEqual(linkTarget(one('/var/log/syslog'), login), { login: true, path: '/var/log/syslog' });
  assert.deepEqual(linkTarget(one('~/x.sh'), login), { login: true, typed: '~/x.sh' });
  assert.deepEqual(linkTarget(one('D:\\work\\out.txt'), login), { local: 'D:\\work\\out.txt' });
  assert.equal(linkTarget(one('src/x.js'), login), null, 'relative to a folder on the server not known');
  // This computer.
  const linux = { connId: 'local', cwd: '/home/ana/site', kind: 'posix' };
  assert.deepEqual(linkTarget(one('/tmp/../tmp/x.log'), linux), { local: '/tmp/x.log' });
  assert.deepEqual(linkTarget(one('src/app.js'), linux), { local: '/home/ana/site/src/app.js' });
  assert.deepEqual(linkTarget(one('~/x.md'), linux), { local: true, typed: '~/x.md' });
  assert.deepEqual(linkTarget(one('$n/x.md', { vars: { n: '/srv' } }), linux), { local: true, typed: '$n/x.md' });
  const win = { connId: 'local', cwd: 'D:\\work\\reports', kind: 'powershell', windows: true };
  assert.deepEqual(linkTarget(one('..\\build.sh'), win), { local: 'D:\\work\\build.sh' });
  assert.deepEqual(linkTarget(one('sub/out.txt'), win), { local: 'D:\\work\\reports\\sub\\out.txt' });
  assert.deepEqual(linkTarget(one('C:/tmp/a.txt'), win), { local: 'C:\\tmp\\a.txt' });
  assert.deepEqual(linkTarget(one('%TEMP%\\x.log'), win), { local: true, typed: '%TEMP%\\x.log' });
  assert.equal(linkTarget(one('/etc/hosts'), win), null, 'a POSIX path on Windows is nowhere');
  assert.deepEqual(linkTarget(one('/c/Users/ana/x.txt'), { ...win, kind: 'posix' }), { local: 'C:\\Users\\ana\\x.txt' }, 'Git Bash');
  assert.deepEqual(linkTarget(one('/home/ana/x.txt'), { ...win, kind: 'wsl', distro: 'Ubuntu' }), { local: '\\\\wsl.localhost\\Ubuntu\\home\\ana\\x.txt' });
  assert.deepEqual(linkTarget(one('/mnt/d/work/x.txt'), { ...win, kind: 'wsl', distro: 'Ubuntu' }), { local: 'D:\\work\\x.txt' });
  assert.equal(linkTarget(one('x.txt'), { connId: 'local', cwd: '' }), null, 'no folder to start from');
});

test('joining and tidying paths', () => {
  assert.equal(posixNormal('/a/./b/../c/'), '/a/c');
  assert.equal(posixNormal('/..'), '/');
  assert.equal(joinPath('D:\\work', '..\\..\\x'), 'D:\\x');
  assert.equal(joinPath('D:\\', 'a/b'), 'D:\\a\\b');
  assert.equal(joinPath('\\\\nas\\share\\a', '..\\..\\x'), '\\\\nas\\share\\x');
  assert.equal(joinPath('/srv', './x/../y'), '/srv/y');
});

test('the server an ssh login reaches: by the config’s alias, its host, user and port', () => {
  const connections = [
    { id: 'a', protocol: 'sftp', name: 'web-1', host: '192.0.2.10', port: 22, user: 'ana' },
    { id: 'b', protocol: 'sftp', name: 'web-1 deploy', host: '192.0.2.10', port: 22, user: 'deploy' },
    { id: 'c', protocol: 'sftp', name: 'db', host: 'db.example.net', port: 2222, user: 'ana' },
    { id: 'd', protocol: 'ftp', name: 'old', host: 'files.example.net', port: 21, user: 'ana' },
    { id: 'e', protocol: 'sftp', name: 'lab', host: '198.51.100.7', port: 22, user: '' },
  ];
  const sshHosts = [{ alias: 'w1', host: '192.0.2.10', user: 'deploy', port: 22 }, { alias: 'lab', host: '198.51.100.7', user: '', port: 22 }];
  const at = (line, opts = {}) => connectionForLogin(loginCommand(line), { connections, sshHosts, ...opts })?.id ?? null;
  assert.equal(at('ssh w1'), 'b', 'the alias: its HostName and User');
  assert.equal(at('ssh ana@w1'), 'a', 'a user on the line over the config’s');
  assert.equal(at('ssh ana@192.0.2.10'), 'a');
  assert.equal(at('ssh -p 2222 ana@db.example.net'), 'c');
  assert.equal(at('ssh ana@db.example.net'), null, 'another port');
  assert.equal(at('ssh root@192.0.2.10'), null, 'a user none of them has');
  assert.equal(at('ssh 192.0.2.10', { localUser: 'deploy' }), 'b', 'no user said: the one ssh uses');
  assert.equal(at('ssh lab'), 'e');
  assert.equal(at('ssh web-1'), 'a', 'a host named like a connection');
  assert.equal(at('ssh files.example.net'), null, 'FTP is not reached by ssh');
  assert.equal(at('telnet 192.0.2.10'), null);
  assert.equal(connectionForLogin(null, { connections }), null);
  assert.equal(at('mosh ana@192.0.2.10'), 'a');
});

test('the login in a line run, even inside a pipeline with redirections', () => {
  const line = `ssh -t web-1 "echo $b | base64 -d | tr -d '\\r' | sudo bash" 2>&1 | Tee-Object "$n\\web-1-out.txt"`;
  assert.equal(loginCommand(line, { kind: 'powershell' }), null, 'not one plain command');
  const l = loginWithin(line, { kind: 'powershell' });
  assert.equal(l.host, 'web-1');
  assert.equal(l.login, false, 'it runs a command there');
  assert.equal(loginWithin('ssh -p 2222 ana@192.0.2.10 2>/dev/null', { kind: 'posix' }).port, 2222);
  assert.equal(loginWithin('cd /srv && ssh ana@192.0.2.10', { kind: 'posix' }).user, 'ana');
  assert.equal(loginWithin('ssh ana@192.0.2.10 > log.txt; echo done').host, '192.0.2.10');
  assert.equal(loginWithin('& ssh.exe web-1 *>&1 | Out-File x.txt', { kind: 'powershell' }).host, 'web-1');
  assert.equal(loginWithin('echo "ssh web-1 | x"'), null, 'inside quotes');
  assert.equal(loginWithin('ls -la | grep ssh'), null);
  assert.equal(loginWithin(''), null);
});

test('the variables a shell says: only with its nonce, only paths; kept per terminal', () => {
  const nonce = '0123456789abcdef';
  assert.deepEqual(terminalVariable(`P;TintaVar=n=D:\\x5cwork\\x5creports;${nonce}`, nonce), { name: 'n', value: 'D:\\work\\reports' });
  assert.deepEqual(terminalVariable(`P;TintaVar=n=/tmp/a\\x3bb;${nonce}`, nonce), { name: 'n', value: '/tmp/a;b' }, '; escaped');
  assert.deepEqual(terminalVariable(`P;TintaVar=n=/tmp/a\\\\b;${nonce}`, nonce), { name: 'n', value: '/tmp/a\\b' }, '\\\\ for a backslash');
  assert.deepEqual(terminalVariable(`P;TintaVar=env:BUILD=C:\\x5cb;${nonce}`, nonce), { name: 'env:BUILD', value: 'C:\\b' });
  assert.equal(terminalVariable(`P;TintaVar=n=/tmp/x;ffffffffffffffff`, nonce), null, 'another nonce');
  assert.equal(terminalVariable(`P;TintaVar=n=/tmp/x;`, ''), null, 'no nonce to check');
  assert.equal(terminalVariable(`P;TintaVar=n=ghp_abc;${nonce}`, nonce), null, 'not a path');
  assert.equal(terminalVariable(`P;TintaVar=n=/a\\x0ab;${nonce}`, nonce), null, 'a control character');
  assert.equal(terminalVariable(`P;TintaVar=a b=/x;${nonce}`, nonce), null, 'not a name');
  assert.equal(terminalVariable(`P;Cwd=/tmp`, nonce), null);
  assert.equal(isPathValue('//x'), false);
  assert.equal(isPathValue('\\\\nas\\share'), true);
  assert.equal(isPathValue('~'), true);
  // Kept per terminal: newest last, PowerShell's without case, at most MAX_TERMINAL_VARS.
  let vars = withVariable({}, { name: 'n', value: '/a' }, { at: 1 });
  vars = withVariable(vars, { name: 'N', value: '/b' }, { at: 2 });
  assert.deepEqual(Object.keys(vars), ['n', 'N'], 'POSIX names with case');
  vars = withVariable(vars, { name: 'N', value: '/c' }, { at: 3, nocase: true });
  assert.deepEqual(Object.keys(vars), ['N'], 'without case: N in the place of n');
  assert.equal(vars.N.value, '/c');
  for (let i = 0; i < 60; i++) vars = withVariable(vars, { name: `v${i}`, value: `/v/${i}` }, { at: 10 + i });
  assert.equal(Object.keys(vars).length, MAX_TERMINAL_VARS);
  assert.ok(!vars.N && vars.v59, 'the ones set longest ago go');
  // As a Terminals tab keeps them.
  assert.deepEqual(cleanVars([{ name: 'n', value: 'D:\\x', at: 5, remembered: true }, { name: 'n', value: '/y' }, { name: 'tok', value: 'abc' }, { name: 'bad name', value: '/x' }, null]), [{ name: 'n', value: 'D:\\x', at: 5 }]);
});
