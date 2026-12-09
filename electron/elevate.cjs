// Saving a file the person may not write (C:\Windows\System32\drivers\etc\hosts, /etc/…) as
// administrator, through the system's own question: UAC on Windows, the password dialog on macOS,
// polkit's on Linux. The bytes go into a private temporary folder first; the elevated program copies
// them into the file in place (truncated and written, so its owner, mode, ACL and hard links stay).
// Every script is fixed text: a path reaches it as an argument (macOS, Linux) or as a base64 literal
// (Windows, whose elevated process gets no arguments or environment of ours), never as script text.
'use strict';

const nodePath = require('node:path');

/** A write refused for permissions (not a missing folder, a full disk, a read-only file system). */
const isDenied = (err) => err?.code === 'EACCES' || err?.code === 'EPERM';

// Linux: pkexec runs sh as root after polkit's question; the bytes come on stdin.
const LINUX_SCRIPT = 'cat > "$1"';
const linuxArgs = (pkexec, file) => [pkexec, ['/bin/sh', '-c', LINUX_SCRIPT, 'sh', file]];

// macOS: osascript's own password dialog (with our words), the bytes from the temporary file.
const MAC_SCRIPT = [
  'on run argv',
  'do shell script "/bin/cat " & quoted form of (item 1 of argv) & " > " & quoted form of (item 2 of argv) with prompt (item 3 of argv) with administrator privileges',
  'end run',
];
const macArgs = (source, file, prompt) => ['/usr/bin/osascript', [...MAC_SCRIPT.flatMap((line) => ['-e', line]), source, file, prompt]];

const b64 = (text) => Buffer.from(String(text), 'utf8').toString('base64');
/** PowerShell's -EncodedCommand: the script as UTF-16LE in base64. */
const encodedCommand = (script) => Buffer.from(script, 'utf16le').toString('base64');

// Windows, the elevated half: copies the temporary file into the file, writes "ok" or the error to `out`.
function windowsElevatedScript(source, file, out) {
  for (const v of [source, file, out]) if (/[\0\r\n]/.test(v)) throw new Error('That path cannot be used.');
  return [
    "$ErrorActionPreference = 'Stop'",
    'function V($b) { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b)) }',
    `$src = V '${b64(source)}'`,
    `$dst = V '${b64(file)}'`,
    `$out = V '${b64(out)}'`,
    'try {',
    '  $bytes = [IO.File]::ReadAllBytes($src)',
    '  $f = [IO.File]::Open($dst, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::Write, [IO.FileShare]::Read)',
    '  try { $f.SetLength(0); $f.Write($bytes, 0, $bytes.Length) } finally { $f.Close() }',
    "  [IO.File]::WriteAllText($out, 'ok')",
    '} catch {',
    "  [IO.File]::WriteAllText($out, 'error' + [char]10 + $_.Exception.Message)",
    '  exit 1',
    '}',
  ].join('\n');
}

// Windows, the half that asks: Start-Process -Verb RunAs (UAC), the elevated script from the
// environment (ours: this process is our child), its exit code back; 1223 when the person said no.
const WINDOWS_LAUNCHER = [
  "$ErrorActionPreference = 'Stop'",
  "$ps = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'",
  'try {',
  "  $p = Start-Process -FilePath $ps -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $env:TINTA_ELEVATED)",
  '  exit $p.ExitCode',
  '} catch {',
  '  $e = $_.Exception',
  '  while ($e) { if ($e.NativeErrorCode -eq 1223) { exit 1223 }; $e = $e.InnerException }',
  "  if ($_.Exception.Message -match 'cancel') { exit 1223 }",
  '  [Console]::Error.WriteLine($_.Exception.Message)',
  '  exit 2',
  '}',
].join('\n');

const windowsArgs = (systemRoot) => [
  nodePath.win32.join(systemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedCommand(WINDOWS_LAUNCHER)],
];

/** How this computer asks: 'uac', 'password' (macOS), 'polkit' (pkexec found), or null. */
function elevationOf({ platform, findProgram }) {
  if (platform === 'win32') return 'uac';
  if (platform === 'darwin') return 'password';
  if (platform === 'linux' && findProgram('pkexec')) return 'polkit';
  return null;
}

/** The words for the person: what will ask them. */
function elevationWords(how) {
  if (how === 'uac') return 'Windows will ask for permission (Windows PowerShell saves it).';
  if (how === 'password') return 'macOS will ask for an administrator’s password.';
  if (how === 'polkit') return 'The system will ask for an administrator’s password.';
  return '';
}

/**
 * Writes `bytes` into `file` as administrator. `run(program, args, { input, env })` → { code, stderr };
 * `fs`, `tmpdir` for the temporary folder. Returns { ok } | { cancelled } | { error }.
 */
async function writeElevated({ platform, file, bytes, run, fs, tmpdir, findProgram, systemRoot, name }) {
  const how = elevationOf({ platform, findProgram });
  if (!how) return { error: 'Saving as administrator needs pkexec (polkit), which is not installed here.' };
  if (how === 'polkit') {
    const [program, args] = linuxArgs(findProgram('pkexec'), file);
    const { code, stderr } = await run(program, args, { input: bytes });
    if (code === 0) return { ok: true };
    if (code === 126) return { cancelled: true };
    return { error: plainError(stderr) || (code === 127 ? 'The password was not accepted.' : `It could not be saved (${code}).`) };
  }
  const dir = fs.mkdtempSync(nodePath.join(tmpdir, 'tinta-admin-'));
  try {
    const source = nodePath.join(dir, 'text');
    fs.writeFileSync(source, bytes, { mode: 0o600 });
    if (how === 'password') {
      const [program, args] = macArgs(source, file, `Tinta wants to save “${name || nodePath.basename(file)}” as administrator.`);
      const { code, stderr } = await run(program, args, {});
      if (code === 0) return { ok: true };
      if (/-128\b|User cancel/i.test(stderr ?? '')) return { cancelled: true };
      return { error: plainError(stderr) || `It could not be saved (${code}).` };
    }
    const out = nodePath.join(dir, 'result.txt');
    const [program, args] = windowsArgs(systemRoot);
    const { code, stderr } = await run(program, args, { env: { TINTA_ELEVATED: encodedCommand(windowsElevatedScript(source, file, out)) } });
    if (code === 1223) return { cancelled: true };
    let result = '';
    try {
      result = fs.readFileSync(out, 'utf8');
    } catch {
      // none written: the elevated half never ran
    }
    if (code === 0 && result.startsWith('ok')) return { ok: true };
    if (result.startsWith('error')) return { error: result.slice(6).trim() || 'It could not be saved.' };
    return { error: plainError(stderr) || `It could not be saved (${code}).` };
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // the system clears its temporary folder
    }
  }
}

// ---- Terminals as administrator ----
// Windows' own sudo (Windows 11 24H2 and later; Settings → System → For developers) by its
// registry value: 0 off, 1 in a new window, 2 with input closed, 3 inline. Only inline runs in Tinta's terminal.
const SUDO_INLINE = 3;
function sudoModeOf(regOutput) {
  const m = /\bEnabled\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(String(regOutput ?? ''));
  return m ? parseInt(m[1], 16) : 0;
}

/**
 * How a terminal becomes an administrator's here: { how, line?, shell? }.
 *   'sudo-windows' / 'gsudo': typed into a new PowerShell or cmd terminal (`line`), elevated in it;
 *   'window': Windows with neither: an elevated PowerShell window of its own (UAC);
 *   'sudo' / 'doas': macOS and Linux, typed into a new terminal (the password asked there);
 *   null: none here.
 * `shell` (Windows): the shell id to open, of `shells` (listShells' ids): the one asked for when it
 * is PowerShell or cmd, else pwsh, else Windows PowerShell.
 */
function adminTerminalOf({ platform, sudoMode = 0, hasSudo = false, gsudo = false, posixSudo = null, wanted = '', shells = [] }) {
  if (platform === 'win32') {
    const ids = shells.map((s) => (typeof s === 'string' ? s : s.id));
    const shell = ['pwsh', 'powershell', 'cmd'].includes(wanted) && ids.includes(wanted) ? wanted : ids.includes('pwsh') ? 'pwsh' : 'powershell';
    const program = shell === 'cmd' ? 'cmd' : shell === 'pwsh' ? 'pwsh -NoLogo' : 'powershell -NoLogo';
    if (hasSudo && sudoMode === SUDO_INLINE) return { how: 'sudo-windows', shell, line: `sudo ${program}` };
    if (gsudo) return { how: 'gsudo', shell, line: 'gsudo' };
    return { how: 'window', shell };
  }
  if (platform === 'darwin' || platform === 'linux') {
    if (posixSudo === 'sudo') return { how: 'sudo', line: 'sudo -s' };
    if (posixSudo === 'doas') return { how: 'doas', line: 'doas -s' };
  }
  return { how: null };
}

/** What a command is prefixed with to run as administrator (Run as administrator), or null. */
const adminPrefix = (info) => ({ 'sudo-windows': 'sudo', gsudo: 'gsudo', sudo: 'sudo', doas: 'doas' })[info?.how] ?? null;

// Windows without an inline sudo: an elevated PowerShell window in the folder. The folder comes from
// the environment (this launcher is our child) and reaches the elevated one as a base64 literal.
const ADMIN_WINDOW_LAUNCHER = [
  "$ErrorActionPreference = 'Stop'",
  '$b = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($env:TINTA_DIR))',
  "$go = \"Set-Location -LiteralPath ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('$b')))\"",
  '$cmd = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($go))',
  "$exe = if ($env:TINTA_SHELL) { $env:TINTA_SHELL } else { Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe' }",
  'try {',
  "  Start-Process -FilePath $exe -Verb RunAs -ArgumentList @('-NoExit', '-EncodedCommand', $cmd)",
  '  exit 0',
  '} catch {',
  '  $e = $_.Exception',
  '  while ($e) { if ($e.NativeErrorCode -eq 1223) { exit 1223 }; $e = $e.InnerException }',
  "  if ($_.Exception.Message -match 'cancel') { exit 1223 }",
  '  [Console]::Error.WriteLine($_.Exception.Message)',
  '  exit 2',
  '}',
].join('\n');

/** Opens the elevated window: { ok } | { cancelled } | { error }. `shellFile`: pwsh's path, else Windows PowerShell. */
async function openAdminWindow({ dir, run, systemRoot, shellFile = '' }) {
  if (/[\0\r\n]/.test(dir)) return { error: 'That folder cannot be used.' };
  const [program] = windowsArgs(systemRoot);
  const { code, stderr } = await run(program, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedCommand(ADMIN_WINDOW_LAUNCHER)], {
    env: { TINTA_DIR: dir, TINTA_SHELL: shellFile },
  });
  if (code === 0) return { ok: true };
  if (code === 1223) return { cancelled: true };
  return { error: plainError(stderr) || `It could not be opened (${code}).` };
}

/** Runs a program for writeElevated: its exit code and stderr; the person has 10 minutes to answer. */
function spawnRun(program, args, { input, env } = {}) {
  return new Promise((resolve) => {
    let stderr = '';
    let child;
    try {
      child = require('node:child_process').spawn(program, args, { env: { ...process.env, ...env }, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    } catch (err) {
      resolve({ code: -1, stderr: err.message });
      return;
    }
    const timer = setTimeout(() => child.kill(), 10 * 60 * 1000);
    child.stderr.on('data', (d) => {
      stderr = (stderr + d).slice(-4000);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stderr: err.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stderr });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? undefined);
  });
}

// The last line a program said, without osascript's "execution error:" and its number.
function plainError(stderr) {
  const line = String(stderr ?? '').trim().split(/\r?\n/).filter(Boolean).pop() ?? '';
  return line.replace(/^\d+:\d+: execution error: /, '').replace(/\s*\(-?\d+\)\s*$/, '').trim();
}

module.exports = {
  adminPrefix, adminTerminalOf, openAdminWindow, sudoModeOf, ADMIN_WINDOW_LAUNCHER, SUDO_INLINE,
  elevationOf, elevationWords, encodedCommand, isDenied, linuxArgs, macArgs, plainError, spawnRun, windowsArgs,
  windowsElevatedScript, writeElevated, LINUX_SCRIPT, MAC_SCRIPT, WINDOWS_LAUNCHER,
};
