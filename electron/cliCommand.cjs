// The tinta command (0.55), like VS Code's `code`: in any terminal, `tinta notes.txt` opens the file
// in Tinta with its folder shown in Folders, `tinta .` shows the folder you are in, `tinta
// notes.txt:12` opens it at line 12, and `tinta` alone brings Tinta to the front. Each start passes
// --tinta-cli (CLI_FLAG), which launchedPaths (shellIntegration.cjs) reads.
//
// The scripts live in Tinta's own folder, <userData>/bin: it survives updates (and the installer's
// "uninstall the old version first"), is the same for the portable exe, and never moves, so only the
// script's text changes when Tinta moves (it names the program as it is now; main.cjs writes it again).
// - Windows: tinta.cmd (cmd and PowerShell) and tinta (sh: Git Bash, WSL), and the folder on the user's
//   Path (HKCU\Environment, read and written raw, so entries like %USERPROFILE%\bin stay as they are;
//   then WM_SETTINGCHANGE, so terminals opened from then on find it). remove-from-path.ps1 is for the
//   uninstaller (build/installer.nsh).
// - macOS and Linux: one sh script, linked as `tinta` from a folder on the PATH: ~/.local/bin on Linux,
//   and on macOS when the login shell's PATH has it; else /usr/local/bin, through osascript with an
//   administrator's password unless it can be written. A `tinta` there that is not ours is left alone.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const CLI_FLAG = '--tinta-cli';
const NAME = 'tinta';
const EDITOR_NAME = 'tinta-edit'; // the editor for the terminal, copied beside the scripts (tintaEdit.cjs)
// In every script written here: how ours are told from someone else's `tinta`.
const MARK = 'Tinta command';
const REMOVE_SCRIPT = 'remove-from-path.ps1';
const SYSTEM_DIR = '/usr/local/bin';
const PLATFORMS = ['win32', 'darwin', 'linux'];

/** A value for sh: in single quotes. */
const shq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
/** An environment variable by its name in any case (Windows' Path). */
const envKey = (env, name) => Object.keys(env ?? {}).find((k) => k.toUpperCase() === name.toUpperCase());
const envGet = (env, name) => {
  const k = envKey(env, name);
  return k === undefined ? undefined : env[k];
};

/**
 * What a script starts: `exe` (the portable exe's own path, not where it unpacks itself; an
 * AppImage's file, not its mount) and the arguments before the person's: in development the app's
 * folder, and --no-sandbox when this copy was started with it (an AppImage on some systems, root).
 */
function launchOf({ platform = process.platform, execPath = process.execPath, env = process.env, appPath = '', defaultApp = false, noSandbox = false } = {}) {
  const exe = (platform === 'win32' && env.PORTABLE_EXECUTABLE_FILE) || (platform === 'linux' && env.APPIMAGE) || execPath;
  return { exe, args: [...(defaultApp && appPath ? [appPath] : []), ...(noSandbox ? ['--no-sandbox'] : []), CLI_FLAG] };
}

// ---- The scripts ----

// Folders cmd reaches through a variable: a .cmd file is read in the console's code page, so a
// path under C:\Users\José is written %LOCALAPPDATA%\… (the variable holds it whole).
const CMD_VARS = ['LOCALAPPDATA', 'APPDATA', 'USERPROFILE', 'ProgramFiles', 'ProgramFiles(x86)'];
/** A Windows path for a .cmd line: under the longest of CMD_VARS that holds it, % doubled in the rest. */
function cmdPath(p, env = {}) {
  let best = null;
  const low = p.toLowerCase();
  for (const name of CMD_VARS) {
    const value = String(envGet(env, name) ?? '').replace(/[\\/]+$/, '');
    if (!/^([A-Za-z]:|\\\\)/.test(value)) continue;
    const v = value.toLowerCase();
    if ((low === v || low.startsWith(`${v}\\`)) && (!best || value.length > best.value.length)) best = { name, value };
  }
  return (best ? `%${best.name}%` : '') + p.slice(best ? best.value.length : 0).replace(/%/g, '%%');
}

/**
 * tinta.cmd: `start` so the shell never waits for Tinta (a batch file waits for programs with a
 * window), the person's arguments as typed (%*). What is still not ASCII after cmdPath is read as
 * UTF-8 (chcp 65001 for that line, the code page put back after).
 */
function cmdScript({ exe, args }, { env = {} } = {}) {
  const word = (a, i) => (i > 0 && /^[\w.=-]+$/.test(a) ? a : `"${cmdPath(a, env)}"`);
  const line = `start "" ${[exe, ...args].map(word).join(' ')} %*`;
  const unicode = /[^\x00-\x7f]/.test(line);
  return [
    '@echo off',
    `rem ${MARK}: tinta file, tinta folder and tinta file:line open them in Tinta.`,
    'rem Written by Tinta (Settings, Desktop), which writes it again when Tinta moves.',
    'setlocal DisableDelayedExpansion',
    ...(unicode ? ['for /f "tokens=2 delims=:." %%c in (\'chcp\') do set "tinta_cp=%%c"', 'chcp 65001 >nul', line, 'chcp %tinta_cp% >nul'] : [line]),
    '',
  ].join('\r\n');
}

/** The header of the sh scripts. */
const shHeader = (what) => ['#!/bin/sh', `# ${MARK}${what}: tinta file, tinta folder and tinta file:line open them in Tinta.`, '# Written by Tinta (Settings, Desktop), which writes it again when Tinta moves.'];

/**
 * Windows' tinta for Git Bash and WSL (cmd and PowerShell run tinta.cmd beside it): the program's
 * path made theirs (cygpath, wslpath); in WSL the Linux paths given are made Windows' ones.
 */
function bashScriptForWindows({ exe, args }) {
  return [
    ...shHeader(' for Git Bash and WSL (cmd and PowerShell run tinta.cmd beside it)'),
    `win=${shq(exe)}`,
    'if command -v cygpath >/dev/null 2>&1; then',
    '  exe=$(cygpath -u "$win")',
    'elif command -v wslpath >/dev/null 2>&1; then',
    '  exe=$(wslpath -u "$win")',
    '  # Linux paths as Windows reaches them (\\\\wsl.localhost\\...).',
    '  for a do',
    '    shift',
    '    if [ -e "$a" ]; then a=$(wslpath -w "$a"); fi',
    '    set -- "$@" "$a"',
    '  done',
    'else',
    '  exe=$win',
    'fi',
    `"$exe" ${args.map(shq).join(' ')} "$@" </dev/null >/dev/null 2>&1 &`,
    '',
  ].join('\n');
}

/**
 * Linux: the program in a session of its own (setsid), so closing the terminal does not close a
 * Tinta it started (Electron quits on SIGHUP, whatever nohup set); nohup where setsid is missing.
 */
function linuxScript({ exe, args }) {
  const run = `"$exe" ${args.map(shq).join(' ')} "$@" </dev/null >/dev/null 2>&1 &`;
  return [...shHeader(''), `exe=${shq(exe)}`, 'if command -v setsid >/dev/null 2>&1; then', `  setsid ${run}`, 'else', `  nohup ${run}`, 'fi', ''].join('\n');
}

/** The .app bundle a macOS program is in (/Applications/Tinta.app), or null. */
const bundleOf = (exe) => /^(.+\.app)\/Contents\/MacOS\/[^/]+$/.exec(exe)?.[1] ?? null;

/**
 * macOS: `open -n -a` starts the app through the system (on its own, brought to the front; a running
 * Tinta gets the arguments from the new one, which quits), with whole paths, since it starts at /.
 */
function macScript(launch) {
  const app = bundleOf(launch.exe);
  if (!app) return [...shHeader(''), `exe=${shq(launch.exe)}`, `nohup "$exe" ${launch.args.map(shq).join(' ')} "$@" </dev/null >/dev/null 2>&1 &`, ''].join('\n');
  return [
    ...shHeader(''),
    `app=${shq(app)}`,
    '# Whole paths: the app starts where macOS starts it, not in this folder.',
    'for a do',
    '  shift',
    '  case $a in /*|-*) ;; *) a=$PWD/$a ;; esac',
    '  set -- "$@" "$a"',
    'done',
    `exec open -n -a "$app" --args ${launch.args.map(shq).join(' ')} "$@"`,
    '',
  ].join('\n');
}

/**
 * The uninstaller's: the folder this script is in leaves the user's Path, read and written raw
 * (its kind kept), compared as Windows does (variables expanded, quotes and trailing backslashes
 * off, any case). ASCII only: Windows PowerShell reads a script without a BOM as ANSI.
 */
const BROADCAST_PS = [
  "Add-Type -Namespace TintaCli -Name Native -MemberDefinition '[DllImport(\"user32.dll\", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint msg, UIntPtr wParam, string lParam, uint flags, uint timeout, out UIntPtr result);'",
  '$r = [UIntPtr]::Zero',
  "[void][TintaCli.Native]::SendMessageTimeout([IntPtr]0xffff, 0x1A, [UIntPtr]::Zero, 'Environment', 2, 5000, [ref]$r)",
];
const REMOVE_PS = [
  "# Tinta's uninstaller runs this: the folder it is in (the tinta command's) leaves your Path.",
  "$dir = $PSScriptRoot.TrimEnd('\\')",
  "$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)",
  'if (-not $k) { exit 0 }',
  "$v = $k.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
  'if ($null -eq $v) { exit 0 }',
  "$kind = $k.GetValueKind('Path')",
  "$kept = @(([string]$v) -split ';' | Where-Object { [Environment]::ExpandEnvironmentVariables($_.Trim().Trim('\"')).TrimEnd('\\', '/') -ne $dir })",
  "$new = $kept -join ';'",
  'if ($new -ceq $v) { exit 0 }',
  "if ($new) { $k.SetValue('Path', $new, $kind) } else { $k.DeleteValue('Path', $false) }",
  '$k.Close()',
  ...BROADCAST_PS,
  '',
].join('\r\n');

/** The files <userData>/bin holds: [{ name, text, mode }], the one terminals run first. */
function scriptFiles(platform, launch, { env = {} } = {}) {
  if (platform === 'win32') return [{ name: `${NAME}.cmd`, text: cmdScript(launch, { env }) }, { name: NAME, text: bashScriptForWindows(launch) }, { name: REMOVE_SCRIPT, text: REMOVE_PS }];
  return [{ name: NAME, text: platform === 'darwin' ? macScript(launch) : linuxScript(launch), mode: 0o755 }];
}

// ---- The PATH ----

/** A Windows Path entry as Windows compares it: variables expanded, no quotes or trailing slashes, any case. */
function entryKey(entry, env = {}) {
  const expanded = String(entry)
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/%([^%;]+)%/g, (m, name) => envGet(env, name) ?? m);
  return expanded.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}
/** A POSIX PATH entry: ~ expanded, no trailing slash. */
const posixKey = (entry, home = '') => String(entry).replace(/^~(?=\/|$)/, home).replace(/\/+$/, '') || '/';

/** Whether the PATH value holds `dir` (Windows: as Windows compares; elsewhere exactly, ~ expanded). */
function pathHas(value, dir, { platform = process.platform, env = {}, home = '' } = {}) {
  if (platform === 'win32') {
    const want = entryKey(dir, env);
    return String(value ?? '').split(';').some((e) => e.trim() && entryKey(e, env) === want);
  }
  const want = posixKey(dir, home);
  return String(value ?? '').split(':').some((e) => e && posixKey(e, home) === want);
}

/** Windows: the user's Path with `dir` added at its end, or null when it has it (any spelling). */
function withPathEntry(value, dir, env = {}) {
  const now = String(value ?? '');
  if (pathHas(now, dir, { platform: 'win32', env })) return null;
  if (!now.trim()) return dir;
  return `${now.replace(/;+$/, '')};${dir}`;
}

/** Windows: the user's Path without `dir` (every spelling of it; the rest kept as written), or null when it has none. */
function withoutPathEntry(value, dir, env = {}) {
  const now = String(value ?? '');
  const want = entryKey(dir, env);
  const parts = now.split(';');
  const kept = parts.filter((e) => !(e.trim() && entryKey(e, env) === want));
  return kept.length === parts.length ? null : kept.join(';');
}

/** The registry kind to write a Path value as: its own, or REG_EXPAND_SZ when it holds a %VARIABLE% (or was not there). */
const regKind = (value, oldKind) => (oldKind === 'String' && !/%[^%;]+%/.test(value) ? 'String' : 'ExpandString');

/** Tinta's own terminals' environment: `dir` at the end of PATH (Tinta's environment never changes when the system's does). */
function withBinOnPath(env, dir, platform = process.platform) {
  const key = envKey(env, 'PATH') ?? 'PATH';
  const value = String(env?.[key] ?? '');
  if (pathHas(value, dir, { platform, env })) return env;
  const sep = platform === 'win32' ? ';' : ':';
  return { ...env, [key]: value ? `${value.replace(new RegExp(`${sep}+$`), '')}${sep}${dir}` : dir };
}

// PowerShell, reading and writing the user's Path raw. Values go through the environment as base64
// (never into a script's text), and come back as base64 (Windows PowerShell writes the console's code page).
const READ_PATH_PS = [
  "$ErrorActionPreference = 'Stop'",
  "$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment')",
  "$v = $null; $kind = 'None'",
  "if ($k) { $v = $k.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames); if ($null -ne $v) { $kind = $k.GetValueKind('Path').ToString() } }",
  "$b = if ($null -eq $v) { '' } else { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$v)) }",
  '[Console]::Out.Write("$kind $b")',
].join('\n');
// Written only while the value is still what was read (`changed` otherwise: read again).
const WRITE_PATH_PS = [
  "$ErrorActionPreference = 'Stop'",
  "function From64($s) { if ($s) { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s)) } else { '' } }",
  '$old = From64 $env:TINTA_PATH_OLD',
  '$new = From64 $env:TINTA_PATH_NEW',
  "$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')",
  "$now = [string]$k.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
  "if ($now -cne $old) { [Console]::Out.Write('changed'); exit 0 }",
  "if ($new) { $k.SetValue('Path', $new, [Microsoft.Win32.RegistryValueKind]$env:TINTA_PATH_KIND) } else { $k.DeleteValue('Path', $false) }",
  '$k.Close()',
  ...BROADCAST_PS,
  "[Console]::Out.Write('ok')",
].join('\n');
const psArgs = (script) => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
const b64 = (s) => Buffer.from(String(s ?? ''), 'utf8').toString('base64');
/** READ_PATH_PS's answer: { value, kind } (kind 'None' when the user has no Path of their own). */
function parseUserPath(stdout) {
  const [kind = 'None', data = ''] = String(stdout ?? '').trim().split(/\s+/);
  return { kind, value: data ? Buffer.from(data, 'base64').toString('utf8') : '' };
}

// ---- macOS: /usr/local/bin with an administrator's password ----

const appleString = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
/** osascript's script running `command` (sh) as an administrator, with Tinta's reason in the password dialog. */
const adminScript = (command, prompt) => `do shell script ${appleString(command)} with prompt ${appleString(prompt)} with administrator privileges`;

// ---- What is there, in words ----

/**
 * The state of the command from what was found (facts() below): { state ('off' | 'on' | 'other' |
 * 'partial' | 'taken'), tone ('ok' | 'warn' | ''), text, install (the button's words, or null),
 * remove (whether Remove is offered) }.
 */
function cliStatus(f) {
  const win = f.platform === 'win32';
  const home = f.home || '';
  const tilde = (p) => (!win && home && (p === home || p.startsWith(`${home}/`)) ? `~${p.slice(home.length)}` : p);
  const out = (state, tone, text, install, remove) => ({ state, tone, text: f.problem ? `${text} (${f.problem})` : text, install, remove, ...(state === 'on' && f.editor ? { editor: editorWords(f.editor, tilde) } : {}) });
  const link = f.link ?? {};
  const placed = win ? Boolean(f.inUserPath) : link.state === 'ours';
  if (f.script === 'missing') {
    if (placed) return out('partial', 'warn', win ? 'Half there: its folder is on your Path, but the scripts are gone.' : `Half there: ${tilde(link.file)} is there, but the script it runs is gone.`, 'Install again', true);
    if (!win && link.state === 'taken') return out('taken', 'warn', `There is another tinta at ${tilde(link.file)}, so Tinta leaves it alone. Remove that one to install Tinta's.`, null, false);
    const where = win ? 'Its folder goes on your Path, for the terminals you open from then on.' : f.admin ? `It goes in ${link.dir}: macOS asks for an administrator's password.` : `It goes in ${tilde(link.dir)}.`;
    return out('off', '', `Not installed. ${where}`, 'Install', false);
  }
  if (f.script === 'other') {
    if (f.applied && f.applied !== f.exe && f.appliedThere) return out('other', 'warn', `tinta starts another copy of Tinta: ${f.applied}.`, 'Use this copy', true);
    return out('other', 'warn', 'tinta was written for Tinta as it was before (moved, or another version).', 'Write it again', true);
  }
  if (win) {
    if (!f.inUserPath) return out('partial', 'warn', `The scripts are in ${f.binDir}, but that folder is not on your Path, so terminals do not find them.`, 'Install again', true);
    return out('on', 'ok', `Installed: ${f.binDir} is on your Path.${f.inProcessPath ? '' : ' Terminals opened from now on find it; ones open already need opening again (Tinta’s own find it now).'}`, null, true);
  }
  if (link.state === 'taken') return out('taken', 'warn', `There is another tinta at ${tilde(link.file)}, so Tinta leaves it alone and terminals run that one. Remove it, then install again.`, null, true);
  if (link.state !== 'ours') return out('partial', 'warn', `The script is there, but no tinta on your PATH runs it.${f.admin ? ` Installing again puts one in ${link.dir} (with an administrator's password).` : ''}`, 'Install again', true);
  if (!f.onPath) {
    const fix = link.dir === path.posix.join(home, '.local', 'bin') ? 'log out and in again, or add export PATH="$HOME/.local/bin:$PATH" to ~/.profile' : `add ${link.dir} to PATH in your shell's profile`;
    return out('on', 'warn', `Installed as ${tilde(link.file)}, but that folder is not on your PATH yet: ${fix}.`, null, true);
  }
  return out('on', 'ok', `Installed as ${tilde(link.file)}.`, null, true);
}

/** tinta-edit beside the command, in words (shown under the command's state). */
function editorWords(e, tilde = (p) => p) {
  if (!e.bundled) return { tone: '', text: 'tinta-edit (the editor for the terminal) is not in this build of Tinta.' };
  if (e.copy === 'missing') return { tone: 'warn', text: 'tinta-edit is not there yet: Install again puts it in.' };
  if (e.copy === 'other') return { tone: 'warn', text: `tinta-edit is from another version of Tinta${e.problem ? ` (${e.problem})` : ''}: Install again updates it.` };
  if (e.link === 'taken') return { tone: 'warn', text: `There is another tinta-edit at ${tilde(e.linkFile)}, so terminals run that one; Tinta's is in ${tilde(e.file)}.` };
  if (e.link === 'missing') return { tone: 'warn', text: 'tinta-edit is there, but not on your PATH: Install again links it.' };
  return { tone: 'ok', text: 'tinta-edit file edits it right in the terminal.' };
}

// ---- Doing it ----

/** A program's error output as words: PowerShell's (#< CLIXML, for -EncodedCommand) as its error lines. */
function readableError(stderr) {
  const s = String(stderr ?? '');
  if (!s.startsWith('#< CLIXML')) return s.trim();
  const xml = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  return [...s.matchAll(/<S S="Error">([^<]*)<\/S>/g)]
    .map((m) => m[1].replace(/_x000D_|_x000A_/g, ' ').replace(/&(lt|gt|amp|quot|apos);/g, (_, e) => xml[e]))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/** execFile as a promise: { stdout }; the program's own words when it fails. */
const runFile = (file, args, opts = {}) =>
  new Promise((resolve, reject) =>
    execFile(file, args, { windowsHide: true, timeout: 30000, encoding: 'utf8', ...opts }, (err, stdout, stderr) => {
      if (err) reject(new Error(readableError(stderr) || err.message));
      else resolve({ stdout });
    }),
  );

/**
 * The command for this copy of Tinta: `binDir` (<userData>/bin), `launch` (launchOf's), `applied()`
 * (the program it was last written for: prefs), `loginPath()` (the login shell's PATH: lsp.cjs
 * shellPath). `run` (execFile's stand-in: powershell.exe, osascript), `fsys` and `systemDir` are the
 * tests'. install({ scriptOnly }), remove(), facts(), status().
 */
function createCliCommand({ platform = process.platform, binDir, home = os.homedir(), env = process.env, launch, applied = () => '', loginPath = async () => '', run = runFile, fsys = fs, systemDir = SYSTEM_DIR, editor = null } = {}) {
  if (!PLATFORMS.includes(platform)) return null;
  const files = () => scriptFiles(platform, launch, { env });
  const target = path.join(binDir, NAME);
  // tinta-edit: the build this Tinta carries (`editor`), copied beside the scripts.
  const editorFile = path.join(binDir, platform === 'win32' ? `${EDITOR_NAME}.exe` : EDITOR_NAME);
  const editorBytes = () => {
    try {
      return editor ? fsys.readFileSync(editor) : null;
    } catch {
      return null;
    }
  };
  const bytesOf = (p) => {
    try {
      return fsys.readFileSync(p);
    } catch {
      return null;
    }
  };
  let editorProblem = '';
  const localDir = path.join(home, '.local', 'bin');
  const linkDirs = platform === 'darwin' ? [localDir, systemDir] : [localDir];
  const read = (p) => {
    try {
      return fsys.readFileSync(p, 'utf8');
    } catch {
      return null;
    }
  };
  const writable = (dir) => {
    try {
      fsys.accessSync(dir, fs.constants.W_OK);
      return fsys.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  };

  function writeScripts() {
    fsys.mkdirSync(binDir, { recursive: true });
    for (const f of files()) {
      const file = path.join(binDir, f.name);
      const part = `${file}.part-${process.pid}`;
      fsys.writeFileSync(part, f.text, { mode: f.mode ?? 0o644 });
      fsys.renameSync(part, file);
      if (f.mode) fsys.chmodSync(file, f.mode);
    }
    copyEditor();
  }
  // Its bytes written anew (not copied: no quarantine or other attributes come along). One that is
  // running (Windows keeps it locked) stays as it was: said in the status, updated next time.
  function copyEditor() {
    editorProblem = '';
    const bytes = editorBytes();
    if (!bytes) return;
    if (bytesOf(editorFile)?.equals(bytes)) return;
    const part = `${editorFile}.part-${process.pid}`;
    try {
      fsys.writeFileSync(part, bytes, { mode: 0o755 });
      fsys.renameSync(part, editorFile);
      fsys.chmodSync(editorFile, 0o755);
    } catch (err) {
      fsys.rmSync(part, { force: true });
      editorProblem = /EBUSY|EPERM|EACCES/.test(err.code ?? '') ? 'it is running, so it was left as it was' : err.message;
    }
  }
  const editorCurrent = () => {
    const bytes = editorBytes();
    return !bytes || Boolean(bytesOf(editorFile)?.equals(bytes));
  };

  // Windows: the user's Path, read raw; changed only while it still holds what was read.
  async function userPath() {
    return parseUserPath((await run('powershell.exe', psArgs(READ_PATH_PS))).stdout);
  }
  async function changeUserPath(change) {
    for (let tries = 0; tries < 3; tries++) {
      const now = await userPath();
      const next = change(now.value);
      if (next === null) return false;
      const { stdout } = await run('powershell.exe', psArgs(WRITE_PATH_PS), { env: { ...env, TINTA_PATH_OLD: b64(now.value), TINTA_PATH_NEW: b64(next), TINTA_PATH_KIND: regKind(next, now.kind) } });
      if (String(stdout).trim() === 'ok') return true;
    }
    throw new Error('Your Path kept changing while Tinta changed it: try again.');
  }

  // macOS and Linux: a `tinta` is ours when it links to our script or is a script of ours;
  // `dead` (a link to nothing) may be replaced; anything else is someone else's.
  function linkState(file, to = target) {
    let st;
    try {
      st = fsys.lstatSync(file);
    } catch {
      return 'missing';
    }
    if (st.isSymbolicLink()) {
      let dest = '';
      try {
        dest = path.resolve(path.dirname(file), fsys.readlinkSync(file));
      } catch {
        // unreadable: as someone else's
      }
      if (dest === to) return 'ours';
      if (!fsys.existsSync(file)) return 'dead';
    }
    if (to !== target) return 'taken'; // a tinta-edit that is not a link to ours: someone else's
    return (read(file) ?? '').includes(MARK) ? 'ours' : 'taken';
  }
  const linkedHere = (file, to = target) => {
    try {
      return path.resolve(path.dirname(file), fsys.readlinkSync(file)) === to;
    } catch {
      return false;
    }
  };
  const ownLink = () => linkDirs.map((dir) => ({ dir, file: path.join(dir, NAME) })).find((l) => linkState(l.file) === 'ours') ?? null;
  // Where a new link goes: ~/.local/bin (Linux; macOS when the login PATH has it), else /usr/local/bin.
  async function placeFor() {
    if (platform !== 'darwin') return { dir: localDir, admin: false };
    const login = (await loginPath().catch(() => '')) || envGet(env, 'PATH') || '';
    if (pathHas(login, localDir, { platform, home })) return { dir: localDir, admin: false };
    return { dir: systemDir, admin: !writable(systemDir) };
  }
  async function asAdmin(command, prompt) {
    try {
      await run('osascript', ['-e', adminScript(command, prompt)], { timeout: 300000 });
    } catch (err) {
      throw new Error(/-128|cancel/i.test(err.message) ? 'No password was given, so nothing changed.' : err.message);
    }
  }
  // tinta-edit's link goes beside tinta's, unless another tinta-edit is there.
  const editorLinkWanted = (dir) => fsys.existsSync(editorFile) && ['missing', 'dead'].includes(linkState(path.join(dir, EDITOR_NAME), editorFile));
  async function placeLink() {
    const own = ownLink();
    if (own && linkedHere(own.file) && !editorLinkWanted(own.dir)) return;
    const place = own ? { dir: own.dir, admin: !writable(own.dir) } : await placeFor();
    const file = path.join(place.dir, NAME);
    const edit = path.join(place.dir, EDITOR_NAME);
    const needTinta = !(own && linkedHere(own.file));
    const needEdit = editorLinkWanted(place.dir);
    if (needTinta && linkState(file) === 'taken') throw new Error(`There is another tinta at ${file}, so Tinta leaves it alone. Remove it, then install again.`);
    if (place.admin) {
      const steps = [`mkdir -p ${shq(place.dir)}`, ...(needTinta ? [`ln -sfn ${shq(target)} ${shq(file)}`] : []), ...(needEdit ? [`ln -sfn ${shq(editorFile)} ${shq(edit)}`] : [])];
      return asAdmin(steps.join(' && '), `Tinta wants to add the tinta command to ${place.dir}.`);
    }
    fsys.mkdirSync(place.dir, { recursive: true });
    if (needTinta) {
      fsys.rmSync(file, { force: true });
      fsys.symlinkSync(target, file);
    }
    if (needEdit) {
      fsys.rmSync(edit, { force: true });
      fsys.symlinkSync(editorFile, edit);
    }
  }
  // At start, after an update: tinta-edit linked beside an existing tinta link, where no password is needed.
  function linkEditorQuietly() {
    const own = ownLink();
    if (!own || !writable(own.dir) || !editorLinkWanted(own.dir)) return;
    try {
      const edit = path.join(own.dir, EDITOR_NAME);
      fsys.rmSync(edit, { force: true });
      fsys.symlinkSync(editorFile, edit);
    } catch {
      // Settings offers Install again
    }
  }

  const tool = {
    /** Writes the scripts and puts them on the PATH (`scriptOnly`: the scripts alone, when Tinta moved). */
    async install({ scriptOnly = false } = {}) {
      writeScripts();
      if (scriptOnly) {
        if (platform !== 'win32') linkEditorQuietly();
        return;
      }
      if (platform === 'win32') await changeUserPath((value) => withPathEntry(value, binDir, env));
      else await placeLink();
    },
    /** Takes it off the PATH, then removes the scripts (and their folder when nothing else is in it). */
    async remove() {
      if (platform === 'win32') await changeUserPath((value) => withoutPathEntry(value, binDir, env));
      else {
        for (const dir of linkDirs) {
          const ours = [path.join(dir, NAME), path.join(dir, EDITOR_NAME)].filter((file, i) => linkState(file, i ? editorFile : target) === 'ours');
          if (!ours.length) continue;
          if (writable(dir)) for (const file of ours) fsys.rmSync(file, { force: true });
          else await asAdmin(`rm -f ${ours.map(shq).join(' ')}`, `Tinta wants to remove the tinta command from ${dir}.`);
        }
      }
      for (const f of files()) fsys.rmSync(path.join(binDir, f.name), { force: true });
      fsys.rmSync(editorFile, { force: true });
      try {
        fsys.rmdirSync(binDir);
      } catch {
        // something else is in it
      }
    },
    /** Whether the scripts are there as this version writes them for this program. */
    scriptsCurrent: () => files().every((f) => read(path.join(binDir, f.name)) === f.text) && editorCurrent(),
    /** What is there now, for cliStatus. */
    async facts() {
      const expected = files();
      const texts = expected.map((f) => read(path.join(binDir, f.name)));
      const wrote = applied();
      const out = {
        platform,
        home,
        binDir,
        exe: launch.exe,
        applied: wrote,
        appliedThere: Boolean(wrote) && fsys.existsSync(wrote),
        script: texts[0] == null ? 'missing' : expected.every((f, i) => texts[i] === f.text) ? 'current' : 'other',
      };
      const bundled = Boolean(editorBytes());
      out.editor = { bundled, file: editorFile, copy: !fsys.existsSync(editorFile) ? 'missing' : editorCurrent() ? 'current' : 'other', ...(editorProblem ? { problem: editorProblem } : {}) };
      if (platform === 'win32') {
        try {
          out.inUserPath = pathHas((await userPath()).value, binDir, { platform, env });
        } catch (err) {
          out.problem = `the Path could not be read: ${err.message}`;
        }
        out.inProcessPath = pathHas(envGet(env, 'PATH') ?? '', binDir, { platform, env });
        return out;
      }
      const own = ownLink();
      const place = own ?? (await placeFor());
      const file = path.join(place.dir, NAME);
      const state = own ? 'ours' : linkState(file);
      out.link = { dir: place.dir, file, state: state === 'dead' ? 'missing' : state };
      const editLink = linkState(path.join(place.dir, EDITOR_NAME), editorFile);
      Object.assign(out.editor, { linkFile: path.join(place.dir, EDITOR_NAME), link: editLink === 'dead' ? 'missing' : editLink });
      out.admin = !own && Boolean(place.admin);
      out.onPath = pathHas((await loginPath().catch(() => '')) || envGet(env, 'PATH') || '', place.dir, { platform, home });
      return out;
    },
    async status() {
      return cliStatus(await tool.facts());
    },
  };
  return tool;
}

module.exports = {
  CLI_FLAG, MARK, NAME, EDITOR_NAME, REMOVE_SCRIPT, SYSTEM_DIR, PLATFORMS, editorWords,
  launchOf, cmdPath, cmdScript, bashScriptForWindows, linuxScript, macScript, bundleOf, scriptFiles, REMOVE_PS,
  entryKey, pathHas, withPathEntry, withoutPathEntry, regKind, withBinOnPath,
  READ_PATH_PS, WRITE_PATH_PS, psArgs, parseUserPath, readableError, adminScript, cliStatus, createCliCommand,
};
