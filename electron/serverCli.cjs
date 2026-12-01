// The tinta command on servers (0.57): `tinta file` typed in a terminal on an SSH server (Linux,
// macOS, the BSDs, Windows) opens that server's file in Tinta on this computer, as a tab saved over
// the same SFTP connection, as VS Code's `code` does from its remote terminals.
//
// How it gets here: the server's `tinta` (a small sh script, or tinta.cmd and tinta.ps1 on Windows,
// that Tinta writes into ~/.tinta) writes a request file into ~/.tinta/requests (`<id>.open`: its
// version, the folder it ran in, its arguments as typed, whether to wait), and Tinta, connected to
// that server, looks there (every EAGER_MS while a terminal of Tinta's is on that server, else
// IDLE_MS), claims it by renaming it (`.<id>.taken`: a command that gave up renames it first, so one
// side wins), opens what it names, and answers (`<id>.reply`: "ok" or "error", then lines for the
// command to print); `tinta -w` then waits for `<id>.done`, written when its tabs are closed. Not an
// escape sequence through the terminal: Windows Server 2016's OpenSSH copies the console's screen
// and drops them, newer ConPTY may too, and a program's output could pass for one.
//
// What comes from the server is untrusted: a request names files on that same server only (resolved
// against its folder by the server's own path rules, then opened through this connection, which
// reaches them anyway); never a file here or on another server. The scripts are fixed texts: no
// value ever goes into one (sh scripts run through remote.cjs runArgs, PowerShell through
// -EncodedCommand), and they keep to what POSIX sh, busybox and Windows PowerShell 2.0+ have.
// Setting it up (`install`) writes the scripts and puts ~/.tinta/bin on the PATH there: on Linux and
// macOS a wrapper in ~/.local/bin or ~/bin when the login shell has one on its PATH, else a line
// that reads ~/.tinta/env in the shell's start file; on Windows the user's Path in the registry.
const posix = require('node:path').posix;
const win32 = require('node:path').win32;
const crypto = require('node:crypto');
const fs = require('node:fs');
const tintaEdit = require('./tintaEdit.cjs');
const { lineSuffix } = require('./shellIntegration.cjs');

const VERSION = 2; // 2: tinta-edit beside it (-t, and when Tinta is not watching)
const MARK = 'Tinta command (server)';
const ID = /^[A-Za-z0-9]{8,64}$/;
const MAX_REQUEST = 16 * 1024;
const MAX_ARGS = 32;
const MAX_NOTES = 12;
const EAGER_MS = 1000;
const IDLE_MS = 3000;
const FRESH_MS = 60 * 1000; // a request older than this (the server's clock) is left: its command gave up long ago
const OLD_MS = 24 * 3600 * 1000; // answers and leftovers nobody took, removed after a day
const CLEAN_EVERY_MS = 10 * 60 * 1000;
const QUIET_AGAIN_MS = 60 * 1000;
// While Tinta watches a server it touches ~/.tinta/requests/.watching this often; the command takes
// one younger than 3 minutes as Tinta being there (else, with tinta-edit, it edits in the terminal).
const TELL_EVERY_MS = 60 * 1000;
const WATCHING = '.watching';

// ---- What goes on the server (ASCII only: Windows PowerShell reads a script without a BOM as ANSI) ----
// String.raw texts with no "${" and no backquote, so what is written is what is read here.

const POSIX_SCRIPT = String.raw`#!/bin/sh
# Tinta command (server): tinta FILE opens it in Tinta on your computer.
# Tinta wrote this (a server's menu in Tinta: The tinta command on this server...) and writes it
# again to update it. Tinta, open on your computer and connected to this server, takes what it
# asks for from ~/.tinta/requests. Without Tinta there, tinta-edit (beside it) edits in the terminal.
TINTA_VERSION=2
dir="$HOME/.tinta/requests"
ed="$HOME/.tinta/bin/tinta-edit"
limit=$TINTA_ANSWER_SECONDS
case $limit in ''|*[!0-9]*) limit=10 ;; esac
nl='
'
usage() {
  cat <<'EOF'
Usage: tinta [-w] FILE...      opens the files in Tinta on your computer
       tinta FILE:LINE[:COL]   at that line
       tinta FOLDER            shows the folder in Tinta's Folders
  -w, --wait       waits until you close them in Tinta (EDITOR="tinta -w" for git, crontab -e)
  -t, --terminal   edits them here, in this terminal (tinta-edit)
A name that is not there opens as a new file, made when you save it.
When Tinta is not open on your computer and connected to this server, tinta-edit edits
them here instead (tinta-edit FILE does that too).
EOF
}
wait=0
term=0
opts=1
for a do
  shift
  if [ "$opts" = 1 ]; then
    case $a in
      --) opts=0; continue ;;
      -w|--wait) wait=1; continue ;;
      -t|--terminal) term=1; continue ;;
      -h|--help) usage; exit 0 ;;
      -) echo "tinta: reading from standard input is not supported" >&2; exit 2 ;;
      -?*) echo "tinta: unknown option: $a" >&2; usage >&2; exit 2 ;;
    esac
  fi
  case $a in *"$nl"*) echo "tinta: a name with a line break cannot be opened" >&2; exit 2 ;; esac
  set -- "$@" "$a"
done
if [ "$term" = 1 ]; then
  if [ -x "$ed" ]; then exec "$ed" -- "$@"; fi
  echo "tinta: tinta-edit is not on this server. Set the tinta command up again from Tinta to bring it." >&2
  exit 1
fi
if [ "$#" = 0 ]; then usage >&2; exit 2; fi
if [ -x "$ed" ]; then
  if [ -z "$(find "$dir" -maxdepth 1 -name .watching -mmin -3 2>/dev/null)" ]; then exec "$ed" -- "$@"; fi
  if [ "$limit" -gt 5 ]; then limit=5; fi
fi
here=$PWD
[ -n "$here" ] || here=$(pwd) || exit 1
case $here in *"$nl"*) echo "tinta: this folder's name has a line break" >&2; exit 2 ;; esac
umask 077
mkdir -p "$dir" || exit 1
id=$(od -An -N8 -tx1 /dev/urandom 2>/dev/null | tr -dc '0-9a-f')
case $id in ????????*) ;; *) id="$(date +%s)$$" ;; esac
tmp="$dir/.$id.tmp"
trap 'rm -f "$tmp" "$dir/$id.open"' EXIT
trap 'exit 130' INT TERM HUP
{
  echo "tinta $TINTA_VERSION"
  printf 'cwd %s\n' "$here"
  for a do printf 'arg %s\n' "$a"; done
  if [ "$wait" = 1 ]; then echo wait; fi
} > "$tmp" || exit 1
mv -f "$tmp" "$dir/$id.open" || exit 1
start=$(date +%s)
while [ ! -f "$dir/$id.reply" ]; do
  now=$(date +%s)
  if [ $((now - start)) -ge "$limit" ]; then
    if mv "$dir/$id.open" "$dir/.$id.gone" 2>/dev/null; then
      rm -f "$dir/.$id.gone"
      if [ -x "$ed" ]; then
        echo "tinta: Tinta did not answer, so tinta-edit edits it here." >&2
        exec "$ed" -- "$@"
      fi
      echo "tinta: Tinta did not answer. Open Tinta on your computer and connect it to this server (a terminal or Folders on it), then try again." >&2
      exit 1
    fi
    if [ $((now - start)) -ge $((limit * 4)) ]; then
      echo "tinta: Tinta took it but did not answer." >&2
      exit 1
    fi
  fi
  sleep 0.2 2>/dev/null || sleep 1
done
ok=
i=0
while IFS= read -r line || [ -n "$line" ]; do
  i=$((i + 1))
  if [ "$i" = 1 ]; then ok=$line; continue; fi
  [ -n "$line" ] || continue
  if [ "$ok" = ok ]; then printf '%s\n' "$line"; else printf 'tinta: %s\n' "$line" >&2; fi
done < "$dir/$id.reply"
rm -f "$dir/$id.reply"
[ "$ok" = ok ] || exit 1
if [ "$wait" = 1 ]; then
  echo "Waiting until you close it in Tinta (Ctrl+C stops waiting)..." >&2
  trap 'rm -f "$dir/$id.done"; exit 130' INT TERM HUP
  while [ ! -f "$dir/$id.done" ]; do sleep 0.5 2>/dev/null || sleep 1; done
  rm -f "$dir/$id.done"
fi
exit 0
`;

// Read by the line Tinta adds to a shell's start file (sh, bash, zsh, ksh, dash, ash).
const POSIX_ENV = String.raw`# Tinta command (server): ~/.tinta/bin on PATH (a line Tinta added to your shell's start file reads this).
case ":$PATH:" in
  *":$HOME/.tinta/bin:"*) ;;
  *) PATH="$HOME/.tinta/bin:$PATH"; export PATH ;;
esac
`;

// The login shell (for what it has on PATH and what it finds): `inlogin CMD`, its last line of output.
const LOGIN_SH = String.raw`sh_=$SHELL
[ -n "$sh_" ] || sh_=/bin/sh
shname=$(basename "$sh_")
to=
if command -v timeout >/dev/null 2>&1; then to="timeout 10"; fi
inlogin() {
  case $shname in
    csh|tcsh) (cd / && $to "$sh_" -c "$1" </dev/null 2>/dev/null | tail -n 1) ;;
    *) (cd / && $to "$sh_" -l -c "$1" </dev/null 2>/dev/null | tail -n 1) ;;
  esac
}
case $shname in csh|tcsh) findcmd='which tinta' ;; fish) findcmd='command -s tinta' ;; *) findcmd='command -v tinta' ;; esac
`;

// The server's system and the tinta-edit there (its first line of --version).
const EDITOR_SH = String.raw`echo "machine=$(uname -m 2>/dev/null)"
echo "editor=$("$HOME/.tinta/bin/tinta-edit" --version 2>/dev/null | head -n 1)"
`;
const PROBE_SH = String.raw`echo "system=$(uname -s 2>/dev/null)"
` + EDITOR_SH;

const STATUS_SH = [
  LOGIN_SH,
  String.raw`v=$(sed -n 's/^TINTA_VERSION=//p' "$HOME/.tinta/bin/tinta" 2>/dev/null | head -n 1)
echo "version=$v"
echo "shell=$shname"
echo "system=$(uname -s 2>/dev/null)"
echo "found=$(inlogin "$findcmd")"
`,
  EDITOR_SH,
].join('\n');

const INSTALL_SH = [
  String.raw`[ -n "$HOME" ] || exit 43
t="$HOME/.tinta"
mkdir -p "$t/bin" "$t/requests" || exit 41
chmod 700 "$t" "$t/requests" 2>/dev/null
umask 022
cat > "$t/bin/.tinta.new" <<'TINTA_END_OF_SCRIPT'`,
  POSIX_SCRIPT.replace(/\n$/, ''),
  'TINTA_END_OF_SCRIPT',
  String.raw`[ -s "$t/bin/.tinta.new" ] || exit 42
chmod 755 "$t/bin/.tinta.new" && mv -f "$t/bin/.tinta.new" "$t/bin/tinta" || exit 42
if [ -s "$t/bin/.tinta-edit.new" ]; then
  chmod 755 "$t/bin/.tinta-edit.new" && mv -f "$t/bin/.tinta-edit.new" "$t/bin/tinta-edit" || exit 44
fi
rm -f "$t/bin/.tinta-edit.new"
cat > "$t/env" <<'TINTA_END_OF_SCRIPT'`,
  POSIX_ENV.replace(/\n$/, ''),
  'TINTA_END_OF_SCRIPT',
  LOGIN_SH,
  String.raw`echo "shell=$shname"
lp=$(inlogin 'printenv PATH')
[ -n "$lp" ] || lp=$PATH
on() { case ":$lp:" in *":$1:"*) return 0 ;; esac; return 1; }
ours() { grep -q 'Tinta command (server)' "$1" 2>/dev/null; }
how=
if on "$t/bin"; then how=path; fi
if [ -z "$how" ]; then
  for d in "$HOME/.local/bin" "$HOME/bin"; do
    if on "$d" && [ -d "$d" ] && [ -w "$d" ]; then
      if [ ! -e "$d/tinta" ] || ours "$d/tinta"; then
        if printf '%s\n' '#!/bin/sh' '# Tinta command (server): runs ~/.tinta/bin/tinta (Tinta put this here, on your PATH).' 'exec "$HOME/.tinta/bin/tinta" "$@"' > "$d/tinta" && chmod 755 "$d/tinta"; then
          how=link
          echo "link=$d/tinta"
          if [ -x "$t/bin/tinta-edit" ] && { [ ! -e "$d/tinta-edit" ] || ours "$d/tinta-edit"; }; then
            printf '%s\n' '#!/bin/sh' '# Tinta command (server): runs ~/.tinta/bin/tinta-edit (Tinta put this here, on your PATH).' 'exec "$HOME/.tinta/bin/tinta-edit" "$@"' > "$d/tinta-edit" && chmod 755 "$d/tinta-edit"
          fi
          break
        fi
      fi
    fi
  done
fi
if [ -z "$how" ]; then
  how=rc
  line='. "$HOME/.tinta/env" # Tinta command (server)'
  add() {
    if [ -f "$1" ] && grep -q 'Tinta command (server)' "$1"; then echo "rc=$1"; return 0; fi
    printf '\n%s\n' "$line" >> "$1" && echo "rc=$1"
  }
  zd=$ZDOTDIR
  [ -n "$zd" ] || zd=$HOME
  case $shname in
    zsh) add "$zd/.zshenv" ;;
    fish)
      f="$HOME/.config/fish/conf.d/tinta.fish"
      mkdir -p "$HOME/.config/fish/conf.d" && printf '%s\n' '# Tinta command (server): ~/.tinta/bin on PATH.' 'contains -- $HOME/.tinta/bin $PATH; or set -gx PATH $HOME/.tinta/bin $PATH' > "$f" && echo "rc=$f" ;;
    csh|tcsh)
      line='if ( ":$PATH:" !~ *":$HOME/.tinta/bin:"* ) setenv PATH "$HOME/.tinta/bin:$PATH" # Tinta command (server)'
      if [ "$shname" = tcsh ] && [ -f "$HOME/.tcshrc" ]; then add "$HOME/.tcshrc"; else add "$HOME/.cshrc"; fi ;;
    bash)
      if [ -f "$HOME/.bashrc" ]; then add "$HOME/.bashrc"; fi
      if [ -f "$HOME/.bash_profile" ]; then add "$HOME/.bash_profile"
      elif [ -f "$HOME/.bash_login" ]; then add "$HOME/.bash_login"
      else add "$HOME/.profile"; fi ;;
    *) add "$HOME/.profile" ;;
  esac
fi
echo "how=$how"
`,
  EDITOR_SH,
].join('\n');

const REMOVE_SH = String.raw`[ -n "$HOME" ] || exit 43
for d in "$HOME/.local/bin" "$HOME/bin"; do
  for n in tinta tinta-edit; do
    if [ -f "$d/$n" ] && grep -q 'Tinta command (server)' "$d/$n"; then rm -f "$d/$n" && echo "removed=$d/$n"; fi
  done
done
zd=$ZDOTDIR
[ -n "$zd" ] || zd=$HOME
for f in "$HOME/.profile" "$HOME/.bashrc" "$HOME/.bash_profile" "$HOME/.bash_login" "$zd/.zshenv" "$HOME/.cshrc" "$HOME/.tcshrc"; do
  if [ -f "$f" ] && grep -q 'Tinta command (server)' "$f"; then
    grep -v 'Tinta command (server)' "$f" > "$f.tinta-tmp"
    if [ $? -le 1 ]; then cat "$f.tinta-tmp" > "$f" && echo "rc=$f"; fi
    rm -f "$f.tinta-tmp"
  fi
done
f="$HOME/.config/fish/conf.d/tinta.fish"
if [ -f "$f" ] && grep -q 'Tinta command (server)' "$f"; then rm -f "$f" && echo "rc=$f"; fi
rm -rf "$HOME/.tinta" && echo "removed=$HOME/.tinta"
`;

const crlf = (text) => text.replace(/\r?\n/g, '\r\n');

// tinta.cmd in ~\.tinta\bin (the folder on the Path): cmd and PowerShell both find it, and it runs
// tinta.ps1 from the folder above (not on the Path, so PowerShell never runs it by itself, where a
// policy that allows no scripts would stop it).
const WIN_CMD = crlf(String.raw`@echo off
rem Tinta command (server): tinta FILE opens it in Tinta on your computer.
rem Tinta wrote this and writes it again to update it (TINTA_VERSION=2). It runs ..\tinta.ps1.
powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0..\tinta.ps1" %*
exit /b %ERRORLEVEL%
`);

const WIN_PS1 = crlf(String.raw`# Tinta command (server): tinta FILE opens it in Tinta on your computer.
# Tinta wrote this (a server's menu in Tinta: The tinta command on this server...) and writes it
# again to update it. Tinta, open on your computer and connected to this server, takes what it
# asks for from ~\.tinta\requests. tinta.cmd (in ~\.tinta\bin, on your Path) runs it. Without
# Tinta there, tinta-edit.exe (beside tinta.cmd) edits in the terminal.
$TintaVersion = 2
$ErrorActionPreference = 'Stop'
$dir = Join-Path $HOME '.tinta\requests'
$ed = Join-Path $HOME '.tinta\bin\tinta-edit.exe'
$limit = 10
if ($env:TINTA_ANSWER_SECONDS -match '^\d+$') { $limit = [int]$env:TINTA_ANSWER_SECONDS }
function Say([string]$text) { [Console]::Out.WriteLine($text) }
function Complain([string]$text) { [Console]::Error.WriteLine($text) }
function Show-Usage([string]$to) {
  $lines = @(
    'Usage: tinta [-w] FILE...      opens the files in Tinta on your computer',
    '       tinta FILE:LINE[:COL]   at that line',
    '       tinta FOLDER            shows the folder in Tinta''s Folders',
    '  -w, --wait       waits until you close them in Tinta (git config --global core.editor "tinta -w")',
    '  -t, --terminal   edits them here, in this terminal (tinta-edit)',
    'A name that is not there opens as a new file, made when you save it.',
    'When Tinta is not open on your computer and connected to this server, tinta-edit edits',
    'them here instead (tinta-edit FILE does that too).')
  foreach ($l in $lines) { & $to $l }
}
$wait = $false
$term = $false
$opts = $true
$files = @()
foreach ($a in $args) {
  $a = [string]$a
  if ($opts) {
    if ($a -eq '--') { $opts = $false; continue }
    if ($a -eq '-w' -or $a -eq '--wait') { $wait = $true; continue }
    if ($a -eq '-t' -or $a -eq '--terminal') { $term = $true; continue }
    if ($a -eq '-h' -or $a -eq '--help') { Show-Usage 'Say'; exit 0 }
    if ($a -like '-?*') { Complain ('tinta: unknown option: ' + $a); Show-Usage 'Complain'; exit 2 }
  }
  if ($a.IndexOf([char]10) -ge 0 -or $a.IndexOf([char]13) -ge 0) { Complain 'tinta: a name with a line break cannot be opened'; exit 2 }
  $files += $a
}
function Edit-Here {
  $pass = @($files | ForEach-Object { if ($_ -like '-*') { '.\' + $_ } else { $_ } })
  & $ed @pass
  exit $LASTEXITCODE
}
$hasEd = Test-Path -LiteralPath $ed
if ($term) {
  if ($hasEd) { Edit-Here }
  Complain 'tinta: tinta-edit is not on this server. Set the tinta command up again from Tinta to bring it.'
  exit 1
}
if ($files.Count -eq 0) { Show-Usage 'Complain'; exit 2 }
if ($hasEd) {
  $mark = Join-Path $dir '.watching'
  $watched = $false
  if (Test-Path -LiteralPath $mark) { $watched = ((Get-Date) - (Get-Item -LiteralPath $mark).LastWriteTime).TotalMinutes -lt 3 }
  if (-not $watched) { Edit-Here }
  if ($limit -gt 5) { $limit = 5 }
}
$here = (Get-Location).ProviderPath
if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
$id = [guid]::NewGuid().ToString('N')
$nl = [string][char]10
$text = 'tinta ' + $TintaVersion + $nl + 'cwd ' + $here + $nl
foreach ($f in $files) { $text += 'arg ' + $f + $nl }
if ($wait) { $text += 'wait' + $nl }
$tmp = Join-Path $dir ('.' + $id + '.tmp')
$open = Join-Path $dir ($id + '.open')
$reply = Join-Path $dir ($id + '.reply')
$done = Join-Path $dir ($id + '.done')
[IO.File]::WriteAllText($tmp, $text, (New-Object Text.UTF8Encoding $false))
[IO.File]::Move($tmp, $open)
try {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  while (-not [IO.File]::Exists($reply)) {
    $s = $clock.Elapsed.TotalSeconds
    if ($s -ge $limit) {
      $gone = Join-Path $dir ('.' + $id + '.gone')
      $withdrawn = $false
      try { [IO.File]::Move($open, $gone); $withdrawn = $true } catch { }
      if ($withdrawn) {
        [IO.File]::Delete($gone)
        if ($hasEd) { Complain 'tinta: Tinta did not answer, so tinta-edit edits it here.'; Edit-Here }
        Complain 'tinta: Tinta did not answer. Open Tinta on your computer and connect it to this server (a terminal or Folders on it), then try again.'
        exit 1
      }
      if ($s -ge $limit * 4) { Complain 'tinta: Tinta took it but did not answer.'; exit 1 }
    }
    Start-Sleep -Milliseconds 200
  }
  $answer = [IO.File]::ReadAllText($reply, [Text.Encoding]::UTF8)
  [IO.File]::Delete($reply)
  $lines = $answer.Replace([string][char]13, '').Split([char]10)
  $ok = $lines[0] -eq 'ok'
  for ($i = 1; $i -lt $lines.Length; $i++) {
    if ($lines[$i] -eq '') { continue }
    if ($ok) { Say $lines[$i] } else { Complain ('tinta: ' + $lines[$i]) }
  }
  if (-not $ok) { exit 1 }
  if ($wait) {
    Complain 'Waiting until you close it in Tinta (Ctrl+C stops waiting)...'
    while (-not [IO.File]::Exists($done)) { Start-Sleep -Milliseconds 500 }
    [IO.File]::Delete($done)
  }
  exit 0
} finally {
  if ([IO.File]::Exists($open)) { try { [IO.File]::Delete($open) } catch { } }
}
`);

// Run over SSH with -EncodedCommand (fixed texts, no values; short enough for cmd's 8,191 characters).
// What a new session finds as tinta, and the versions there; base64 back (the console's code page).
const WIN_STATUS_PS = String.raw`$ErrorActionPreference = 'SilentlyContinue'
$c = @(Get-Command tinta -CommandType Application)
$found = ''
if ($c.Count -gt 0) { $found = [string]$c[0].Path }
$m = $env:PROCESSOR_ARCHITEW6432
if (-not $m) { $m = $env:PROCESSOR_ARCHITECTURE }
$e = Join-Path $HOME '.tinta\bin\tinta-edit.exe'
$v = ''
if (Test-Path -LiteralPath $e) { $v = [string](& $e --version | Select-Object -First 1) }
$o = 'ps=' + $PSVersionTable.PSVersion.ToString() + [char]10 + 'os=' + [Environment]::OSVersion.Version.ToString() + [char]10 + 'found=' + $found + [char]10 + 'machine=' + $m + [char]10 + 'editor=' + $v
[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($o)))`;
// ~\.tinta\bin at the end of the user's Path (read and written raw: %VARIABLES% stay as written).
const WIN_PATH_ADD_PS = String.raw`$ErrorActionPreference = 'Stop'
$dir = (Join-Path $HOME '.tinta\bin').TrimEnd('\')
$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
$v = $k.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
$kind = 'ExpandString'
if ($null -ne $v) { $kind = $k.GetValueKind('Path').ToString() }
$has = $false
foreach ($e in ([string]$v).Split(';')) {
  $x = [Environment]::ExpandEnvironmentVariables($e.Trim().Trim('"')).TrimEnd('\', '/')
  if ($x -and $x -eq $dir) { $has = $true }
}
$said = 'had'
if (-not $has) {
  $now = ([string]$v).TrimEnd(';')
  $new = $dir
  if ($now.Trim()) { $new = $now + ';' + $dir }
  if ($kind -ne 'String' -and $kind -ne 'ExpandString') { $kind = 'ExpandString' }
  $k.SetValue('Path', $new, [Microsoft.Win32.RegistryValueKind]$kind)
  $said = 'added'
}
$k.Close()
[Console]::Out.Write('path=' + $said)`;
const WIN_PATH_REMOVE_PS = String.raw`$ErrorActionPreference = 'Stop'
$dir = (Join-Path $HOME '.tinta\bin').TrimEnd('\')
$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
$said = 'none'
if ($k) {
  $v = $k.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  if ($null -ne $v) {
    $kind = $k.GetValueKind('Path')
    $kept = @(([string]$v).Split(';') | Where-Object { [Environment]::ExpandEnvironmentVariables($_.Trim().Trim('"')).TrimEnd('\', '/') -ne $dir })
    $new = $kept -join ';'
    if ($new -cne $v) {
      if ($new) { $k.SetValue('Path', $new, $kind) } else { $k.DeleteValue('Path', $false) }
      $said = 'removed'
    }
  }
  $k.Close()
}
[Console]::Out.Write('path=' + $said)`;

/** The command line that runs a fixed PowerShell text on a Windows server (any default shell: cmd, PowerShell, bash). */
const psCommand = (script) => `powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${Buffer.from(script, 'utf16le').toString('base64')}`;

// ---- Requests ----

/**
 * A request file's text: { cwd, args, wait } or { problem }. Lines "key value": `tinta N` first,
 * then `cwd`, `arg` (each argument as typed), `wait`; keys it does not know (a newer command's) are
 * left out.
 */
function parseRequest(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  if (!/^tinta \d+$/.test(lines[0] ?? '')) return { problem: 'That was not a request from the tinta command.' };
  let cwd = null;
  const args = [];
  let wait = false;
  for (const line of lines.slice(1)) {
    if (!line) continue;
    const sp = line.indexOf(' ');
    const key = sp < 0 ? line : line.slice(0, sp);
    const value = sp < 0 ? '' : line.slice(sp + 1);
    if (key === 'cwd' && cwd === null) cwd = value;
    else if (key === 'arg') {
      if (args.length >= MAX_ARGS) return { problem: `At most ${MAX_ARGS} files at once.` };
      args.push(value);
    } else if (key === 'wait') wait = true;
  }
  if (!cwd) return { problem: 'The request did not say which folder it came from.' };
  if (!args.length) return { problem: 'The request named nothing to open.' };
  if ([cwd, ...args].some((v) => !v || v.length > 4096 || v.includes('\u0000'))) return { problem: 'The request named something Tinta cannot open.' };
  return { cwd, args, wait };
}

/**
 * A name typed on the server, made whole against the folder it was typed in, by the server's own
 * path rules: { native (as the server writes it), sftp (as its SFTP server names it: /C:/… on
 * Windows) }, or { native, problem } (Windows: a network share or a device path, which SFTP does
 * not reach).
 */
function serverPath(name, cwd, { windows = false } = {}) {
  if (!windows) {
    if (!cwd.startsWith('/')) return { native: name, problem: `Where is ${name}? The folder it was typed in is not a whole path.` };
    const p = posix.resolve(cwd, name);
    return { native: p, sftp: p };
  }
  // D:notes.txt (relative to that drive's own folder, which only the shell knows): from the drive's top.
  const n = /^[A-Za-z]:(?![\\/])/.test(name) ? `${name.slice(0, 2)}\\${name.slice(2)}` : name;
  const whole = (p) => /^([A-Za-z]:[\\/]|[\\/]{2})/.test(p);
  if (!whole(cwd) && !whole(n)) return { native: name, problem: `Where is ${name}? The folder it was typed in is not a whole path.` };
  // win32.resolve from a whole path never looks at this computer's own folder.
  const p = whole(n) ? win32.resolve(n) : win32.resolve(cwd, n);
  if (!/^[A-Za-z]:\\/.test(p)) return { native: p, problem: `${p} is on a network share or a device; Tinta reaches the server's own drives (C:\\…).` };
  return { native: p, sftp: `/${p.replace(/\\/g, '/')}`.replace(/\/+$/, '') || '/' };
}

/**
 * What `tinta <arg>` means on the server (shellIntegration.cjs commandTarget's rules, the server's
 * files looked at through `stat(sftpPath)` → { dir } | null): the file or folder; a file at a line
 * (name:12[:3]); a new file in a folder that is there (`create`); or `missing`. Each with `native`
 * and `sftp`, or `problem`.
 */
async function targetFor(arg, cwd, { windows = false, stat }) {
  const at = (name) => serverPath(name, cwd, { windows });
  const whole = at(arg);
  if (whole.problem) return whole;
  const st = await stat(whole.sftp);
  if (st) return { ...whole, dir: Boolean(st.dir) };
  const ways = lineSuffix(arg);
  for (const w of ways) {
    const p = at(w.name);
    if (p.problem) continue;
    const s = await stat(p.sftp);
    if (s && !s.dir) return { ...p, dir: false, line: w.line, ...(w.column ? { column: w.column } : {}) };
  }
  const named = ways[0] ? at(ways[0].name) : whole;
  if (named.problem) return named;
  const sep = windows ? /[\\/]$/ : /\/$/;
  const parent = posix.dirname(named.sftp);
  if (!sep.test(arg) && named.sftp !== parent && (await stat(parent))?.dir) return { ...named, dir: false, create: true };
  return { ...named, dir: false, missing: true };
}

/** An answer's text for the command: "ok" or "error", then lines for it to print (one line each, no control characters). */
function replyText(ok, notes = []) {
  const lines = notes
    .map((n) => String(n ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 500))
    .filter(Boolean)
    .slice(0, MAX_NOTES);
  return `${[ok ? 'ok' : 'error', ...lines].join('\n')}\n`;
}

/** "key=value" lines (the sh scripts' answers): { key: value } (`rc` and `removed` lists). */
function parseKv(text) {
  const out = { rc: [], removed: [] };
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^([a-z]+)=(.*)$/.exec(line.trim());
    if (!m) continue;
    if (m[1] === 'rc' || m[1] === 'removed') out[m[1]].push(m[2]);
    else out[m[1]] = m[2];
  }
  return out;
}

/** A PowerShell answer: the base64 (or `path=…`) it wrote, without the noise old servers add (CLIXML progress). */
function psAnswer(stdout) {
  const text = Buffer.isBuffer(stdout) ? stdout.toString('utf8') : String(stdout ?? '');
  const said = /path=(had|added|removed|none)/.exec(text);
  if (said) return { path: said[1] };
  const b64 = text.match(/[A-Za-z0-9+/]{8,}={0,2}/g)?.pop();
  return b64 ? parseKv(Buffer.from(b64, 'base64').toString('utf8')) : {};
}

const versionOf = (text) => Number(/^(?:TINTA_VERSION=|\$TintaVersion = )(\d+)/m.exec(String(text ?? ''))?.[1] ?? 0);
/** What to run in a terminal that is open already so it has the command (the start files are read by new ones). */
function nowLine({ windows, shell = '', how = '' }) {
  if (windows) return { powershell: '$env:Path += ";$HOME\\.tinta\\bin"', cmd: 'set "PATH=%PATH%;%USERPROFILE%\\.tinta\\bin"' };
  if (how !== 'rc') return null;
  if (shell === 'fish') return { posix: 'source ~/.config/fish/conf.d/tinta.fish' };
  if (shell === 'csh' || shell === 'tcsh') return { posix: 'setenv PATH "$HOME/.tinta/bin:$PATH"' };
  return { posix: '. ~/.tinta/env' };
}

/**
 * The tinta command on SSH servers: `status(id)`, `install(id)`, `remove(id)`; requests from
 * connected servers taken and passed to `onRequest({ id, name, reqId, items, wait })` → { ok,
 * notes, waiting, message }; `done(id, reqId)` once a waiting request's tabs are closed. `remote`
 * is remote.cjs's api (sshSession, isConnected, signsInQuietly, describe, toUri); `store` keeps the
 * servers known to have it ({ read, write }). `onStatus(status)` follows remote.cjs's status events;
 * `setEager(ids)`: the servers a terminal of Tinta's is on (looked at more often; one known to have
 * the command and that signs in without questions is connected for it).
 */
function createServerCli({ remote, store, onRequest, editorFor = () => null, now = () => Date.now(), timers = { setTimeout, clearTimeout } }) {
  const saved = (() => {
    try {
      return store.read() ?? {};
    } catch {
      return {};
    }
  })();
  const known = new Set(Array.isArray(saved.servers) ? saved.servers.filter((id) => typeof id === 'string') : []);
  const keep = () => {
    try {
      store.write({ servers: [...known] });
    } catch {
      // kept in memory this run
    }
  };
  const watched = new Map(); // id → { home, windows, dir, skew, timer, busy, cleanedAt }
  const waits = new Map(); // `${id}\n${reqId}` → { id, reqId }
  let eager = new Set();
  const quietTried = new Map(); // id → when
  let stopped = false;

  const remember = (id, has) => {
    if (has === known.has(id)) return;
    if (has) known.add(id);
    else known.delete(id);
    keep();
  };

  const sessionOf = (id, opts) => remote.sshSession(id, { connect: false, ...opts });
  async function placeOf(s) {
    const home = await s.home();
    const windows = /^\/[A-Za-z]:/.test(home);
    return { home, windows, dir: posix.join(home, '.tinta', 'requests') };
  }
  async function runPs(s, script, timeout = 30000) {
    const r = await s.runCommand(psCommand(script), { timeout });
    const out = psAnswer(r.stdout);
    if (r.code !== 0 && !Object.keys(out).some((k) => !['rc', 'removed'].includes(k))) {
      const why = r.stderr.toString('utf8').replace(/#< CLIXML[\s\S]*$/, '').trim().split(/\r?\n/)[0];
      throw new Error(why || `PowerShell on the server ended with ${r.code}.`);
    }
    return out;
  }
  async function readText(s, p) {
    try {
      return (await s.read(p)).toString('utf8');
    } catch {
      return '';
    }
  }
  async function mkdirs(s, ...dirs) {
    for (const d of dirs) if (!(await s.stat(d))) await s.mkdir(d);
  }

  // ---- Watching a server's requests ----

  function schedule(id) {
    const w = watched.get(id);
    if (!w || stopped) return;
    timers.clearTimeout(w.timer);
    w.timer = timers.setTimeout(() => look(id).finally(() => schedule(id)), eager.has(id) ? EAGER_MS : IDLE_MS);
    w.timer?.unref?.();
  }
  function unwatch(id) {
    const w = watched.get(id);
    if (!w) return;
    timers.clearTimeout(w.timer);
    watched.delete(id);
  }
  /** A server that connected: its requests are looked at when it has the command. */
  async function watch(id) {
    if (watched.has(id) || stopped) return;
    const w = { starting: true };
    watched.set(id, w);
    try {
      const s = await sessionOf(id);
      const place = await placeOf(s);
      if (!(await s.stat(place.dir))?.dir) {
        remember(id, false);
        if (watched.get(id) === w) watched.delete(id);
        return;
      }
      remember(id, true);
      // The server's clock against this one's (a request's age is the server's time), from a file just written.
      let skew = 0;
      try {
        const clock = posix.join(place.dir, `.clock-${crypto.randomBytes(4).toString('hex')}`);
        const before = now();
        await s.write(clock, Buffer.from(''));
        const st = await s.stat(clock);
        await s.remove(clock).catch(() => {});
        if (st) skew = st.mtimeMs - (before + now()) / 2;
      } catch {
        // its clock taken as this one's
      }
      if (watched.get(id) !== w) return;
      Object.assign(w, place, { skew, starting: false, cleanedAt: 0 });
      // Answers owed from before (a waiting command's tabs closed while it was away).
      for (const pending of [...waits.values()].filter((p) => p.id === id && p.closed)) finish(pending);
      await look(id);
      schedule(id);
    } catch {
      if (watched.get(id) === w) watched.delete(id);
    }
  }

  async function look(id) {
    const w = watched.get(id);
    if (!w || w.busy || w.starting) return;
    w.busy = true;
    try {
      const s = await sessionOf(id);
      let entries;
      try {
        entries = await s.list(w.dir);
      } catch (err) {
        // The folder went (the command removed there): nothing more to look at.
        if (err?.code === 2) {
          remember(id, false);
          unwatch(id);
        }
        return;
      }
      // Tinta is here: the command waits for it instead of editing in the terminal.
      if (now() - (w.toldAt ?? 0) > TELL_EVERY_MS) {
        w.toldAt = now();
        await s.write(posix.join(w.dir, WATCHING), Buffer.from('Tinta takes what tinta asks for while this file is younger than 3 minutes.\n')).catch(() => {});
      }
      const serverNow = now() + w.skew;
      const fresh = entries.filter((e) => !e.dir && e.name.endsWith('.open') && ID.test(e.name.slice(0, -5))).sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (const e of fresh) {
        if (serverNow - e.mtimeMs > FRESH_MS) continue; // its command gave up long ago (cleaned below)
        await take(id, s, w, e.name.slice(0, -5));
      }
      if (now() - w.cleanedAt > CLEAN_EVERY_MS) {
        w.cleanedAt = now();
        for (const e of entries) {
          const leftover = /^\.?[A-Za-z0-9]{8,64}\.(open|reply|done|tmp|gone|taken|rtmp)$/.test(e.name) || /^\.clock-[0-9a-f]+$/.test(e.name);
          const age = serverNow - e.mtimeMs;
          if (!e.dir && leftover && age > (e.name.endsWith('.open') ? FRESH_MS * 2 : OLD_MS)) await s.remove(posix.join(w.dir, e.name)).catch(() => {});
        }
      }
    } catch (err) {
      // Not connected any more: watched again when it connects.
      if (err?.offline || err?.lost || !remote.isConnected(id)) unwatch(id);
    } finally {
      w.busy = false;
    }
  }

  async function answer(s, w, reqId, ok, notes) {
    const tmp = posix.join(w.dir, `.${reqId}.rtmp`);
    await s.write(tmp, Buffer.from(replyText(ok, notes), 'utf8'));
    await s.rename(tmp, posix.join(w.dir, `${reqId}.reply`));
  }

  async function take(id, s, w, reqId) {
    const claimed = posix.join(w.dir, `.${reqId}.taken`);
    try {
      await s.rename(posix.join(w.dir, `${reqId}.open`), claimed);
    } catch {
      return; // the command gave up meanwhile (or another Tinta took it)
    }
    let text = '';
    try {
      const st = await s.stat(claimed);
      text = st && st.size <= MAX_REQUEST ? (await s.read(claimed)).toString('utf8') : '';
    } catch {
      text = '';
    } finally {
      await s.remove(claimed).catch(() => {});
    }
    const req = text ? parseRequest(text) : { problem: 'The request could not be read (or it was too long).' };
    if (req.problem) return answer(s, w, reqId, false, [req.problem]).catch(() => {});
    const stat = (p) => s.stat(p).catch(() => null);
    const notes = [];
    const items = [];
    for (const arg of req.args) {
      const t = await targetFor(arg, req.cwd, { windows: w.windows, stat });
      if (t.problem) notes.push(t.problem);
      else if (t.missing) notes.push(`Not found: ${t.native} (nor its folder)`);
      else {
        items.push({
          path: remote.toUri(id, t.sftp),
          dir: t.dir,
          ...(t.dir ? {} : { folder: remote.toUri(id, posix.dirname(t.sftp)) }),
          ...(t.line ? { line: t.line } : {}),
          ...(t.column ? { column: t.column } : {}),
          ...(t.create ? { create: true } : {}),
          shown: t.native,
        });
      }
    }
    if (!items.length) return answer(s, w, reqId, false, notes).catch(() => {});
    let result;
    try {
      result = (await onRequest({ id, name: remote.describe(id)?.name ?? '', reqId, items, wait: req.wait })) ?? {};
    } catch (err) {
      result = { ok: false, message: err?.message };
    }
    const ok = result.ok !== false;
    const said = [...notes, ...(Array.isArray(result.notes) ? result.notes : []), ...(ok ? [] : [result.message || 'Tinta could not open it.'])];
    if (ok && req.wait && result.waiting) waits.set(`${id}\n${reqId}`, { id, reqId, closed: false });
    await answer(s, w, reqId, ok, said).catch(() => {});
    // Asked to wait for nothing it can wait for (a folder): done at once.
    if (ok && req.wait && !result.waiting) await s.write(posix.join(w.dir, `${reqId}.done`), Buffer.from('')).catch(() => {});
  }

  async function finish(pending) {
    pending.closed = true;
    const w = watched.get(pending.id);
    if (!w || w.starting) return; // written when the server connects again
    try {
      const s = await sessionOf(pending.id);
      await s.write(posix.join(w.dir, `${pending.reqId}.done`), Buffer.from(''));
      waits.delete(`${pending.id}\n${pending.reqId}`);
    } catch {
      // kept: written when it connects again
    }
  }

  const api = {
    VERSION,
    /** remote.cjs's status events: a server that connects is looked at, one that goes is not. */
    onStatus({ id, state } = {}) {
      if (state === 'connected') watch(id);
      else if (state === 'disconnected' || state === 'error') unwatch(id);
    },
    /** The servers a terminal of Tinta's is on now (its own, or one an ssh login in it reaches). */
    setEager(ids) {
      eager = new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string'));
      for (const id of eager) {
        const w = watched.get(id);
        if (w && !w.starting) schedule(id);
        else if (!w && remote.isConnected(id)) watch(id);
        else if (!w && known.has(id) && (quietTried.get(id) ?? 0) < now() - QUIET_AGAIN_MS && remote.signsInQuietly(id)) {
          quietTried.set(id, now());
          // Connected without a question (its status event starts watching it); else the command says Tinta did not answer.
          remote.sshSession(id, { connect: true, quiet: true }).catch(() => {});
        }
      }
    },
    known: (id) => known.has(id),
    /** A waiting request's tabs were all closed: the command stops waiting. */
    done(id, reqId) {
      const pending = waits.get(`${id}\n${reqId}`);
      if (pending) return finish(pending);
      return Promise.resolve();
    },
    /** Every waiting command let go (the page reloaded or closed: its tabs are gone). */
    releaseAll() {
      return Promise.all([...waits.values()].map(finish));
    },

    /**
     * Whether a server has the command and whether a new terminal there finds it: { system,
     * windows, installed, version, current, outdated, found, onPath, other, shell }.
     */
    async status(id, { connect = true } = {}) {
      const s = await remote.sshSession(id, { connect });
      const { home, windows } = await placeOf(s);
      if (windows) {
        const version = versionOf(await readText(s, posix.join(home, '.tinta', 'tinta.ps1')));
        const cmd = await s.stat(posix.join(home, '.tinta', 'bin', 'tinta.cmd'));
        const probe = await runPs(s, WIN_STATUS_PS).catch(() => ({}));
        return summary({ home, windows, version: cmd ? version : 0, found: probe.found ?? '', shell: 'powershell', ps: probe.ps ?? '', os: probe.os ?? '', editor: editorState('windows', probe) }, id);
      }
      const r = await s.runArgs(STATUS_SH, [], { timeout: 30000 });
      const kv = parseKv(r.stdout.toString('utf8'));
      return summary({ home, windows, version: Number(kv.version) || 0, found: /^\//.test(kv.found ?? '') ? kv.found : '', shell: kv.shell ?? '', system: kv.system ?? '', editor: editorState(kv.system, kv) }, id);
    },

    /** Writes the command there (again, to update it) and puts it on the PATH: status plus { how, rc, link, now }. */
    async install(id) {
      const s = await remote.sshSession(id);
      const { home, windows, dir } = await placeOf(s);
      let done;
      const t = posix.join(home, '.tinta');
      await mkdirs(s, t, posix.join(t, 'bin'), dir);
      const editor = await putEditor(s, { home, windows });
      if (windows) {
        await s.write(posix.join(t, 'tinta.ps1'), Buffer.from(WIN_PS1, 'utf8'));
        await s.write(posix.join(t, 'bin', 'tinta.cmd'), Buffer.from(WIN_CMD, 'utf8'));
        const path = await runPs(s, WIN_PATH_ADD_PS);
        done = { how: path.path === 'added' ? 'path-added' : 'path', rc: [], link: '' };
      } else {
        const r = await s.runArgs(INSTALL_SH, [], { timeout: 60000 });
        if (r.code !== 0) throw new Error(`Setting it up there failed (${r.code}): ${r.stderr.toString('utf8').trim().split('\n')[0] || 'no word why'}.`);
        const kv = parseKv(r.stdout.toString('utf8'));
        done = { how: kv.how ?? '', rc: kv.rc, link: kv.link ?? '', shell: kv.shell ?? '' };
      }
      remember(id, true);
      if (remote.isConnected(id)) {
        unwatch(id);
        watch(id);
      }
      const now = await api.status(id);
      return { ...now, ...done, ...(editor.problem ? { editorProblem: editor.problem } : {}), now: nowLine({ windows, shell: now.shell || done.shell, how: done.how }) };
    },

    /** Takes it off the server: the scripts, ~/.tinta, the PATH entry or start-file line Tinta added. */
    async remove(id) {
      const s = await remote.sshSession(id);
      const { home, windows } = await placeOf(s);
      let removed;
      if (windows) {
        const path = await runPs(s, WIN_PATH_REMOVE_PS);
        const t = posix.join(home, '.tinta');
        if (await s.stat(t)) await s.remove(t);
        removed = { path: path.path, rc: [], removed: [t] };
      } else {
        const r = await s.runArgs(REMOVE_SH, [], { timeout: 30000 });
        const kv = parseKv(r.stdout.toString('utf8'));
        removed = { rc: kv.rc, removed: kv.removed };
      }
      remember(id, false);
      unwatch(id);
      return removed;
    },

    stop() {
      stopped = true;
      for (const id of [...watched.keys()]) unwatch(id);
    },
  };

  // tinta-edit there: its version, the build that fits the server, and ours of it (null: none in this Tinta).
  function editorState(system, kv) {
    const target = tintaEdit.targetOfUname(system, kv.machine);
    const ours = target ? editorFor(target) : null;
    const version = tintaEdit.versionFromOutput(kv.editor);
    return {
      version,
      machine: String(kv.machine ?? ''),
      target: target ? tintaEdit.targetKey(target) : '',
      available: Boolean(ours),
      current: Boolean(version) && (!ours?.version || version === ours.version),
    };
  }

  // Our build of tinta-edit for the server's system, put there unless that version is there already.
  async function putEditor(s, { home, windows }) {
    let kv;
    if (windows) kv = await runPs(s, WIN_STATUS_PS).catch(() => ({}));
    else kv = parseKv((await s.runArgs(PROBE_SH, [], { timeout: 30000 }).catch(() => ({ stdout: Buffer.from('') }))).stdout.toString('utf8'));
    const state = editorState(windows ? 'windows' : kv.system, kv);
    const target = tintaEdit.targetOfUname(windows ? 'windows' : kv.system, kv.machine);
    const ours = target ? editorFor(target) : null;
    if (!ours) return { ...state, problem: target ? '' : `tinta-edit has no build for this server (${kv.system || 'its system'} ${kv.machine || ''}).`.replace(' )', ')') };
    if (state.version && state.version === ours.version) return state;
    const bytes = fs.readFileSync(ours.file);
    const bin = posix.join(home, '.tinta', 'bin');
    if (!windows) {
      await s.write(posix.join(bin, '.tinta-edit.new'), bytes); // INSTALL_SH makes it runnable and puts it in place
      return state;
    }
    const file = posix.join(bin, 'tinta-edit.exe');
    const part = posix.join(bin, '.tinta-edit.new.exe');
    await s.write(part, bytes);
    try {
      if (await s.stat(file)) await s.remove(file);
      await s.rename(part, file);
    } catch {
      await s.remove(part).catch(() => {});
      return { ...state, problem: 'tinta-edit is running on the server, so it was left as it was: set it up again once it is closed.' };
    }
    return state;
  }

  // `found`: what a new terminal there runs as tinta; ours when it is the script or the wrapper Tinta wrote.
  function summary({ home, windows, version, found, shell, system = '', ps = '', os = '', editor = null }, id) {
    const installed = version > 0;
    remember(id, installed);
    const ours = windows ? /[\\/]\.tinta[\\/]bin[\\/]tinta\.cmd$/i.test(found) : /\/\.tinta\/bin\/tinta$/.test(found) || [`${home}/.local/bin/tinta`, `${home}/bin/tinta`].includes(found);
    return {
      system: windows ? 'windows' : (system || 'unix').toLowerCase(),
      windows,
      installed,
      version,
      current: VERSION,
      outdated: installed && version < VERSION,
      found,
      onPath: Boolean(found) && ours,
      other: Boolean(found) && !ours,
      shell,
      ...(windows ? { ps, os } : {}),
      ...(editor ? { editor } : {}),
    };
  }

  return api;
}

module.exports = {
  createServerCli,
  parseRequest,
  serverPath,
  targetFor,
  replyText,
  parseKv,
  psAnswer,
  psCommand,
  versionOf,
  nowLine,
  VERSION,
  MARK,
  POSIX_SCRIPT,
  POSIX_ENV,
  STATUS_SH,
  INSTALL_SH,
  REMOVE_SH,
  WIN_CMD,
  WIN_PS1,
  WIN_STATUS_PS,
  WIN_PATH_ADD_PS,
  WIN_PATH_REMOVE_PS,
  EAGER_MS,
  IDLE_MS,
  FRESH_MS,
};
