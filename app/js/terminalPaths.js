// Paths in a terminal's lines, to open with a click (terminals.js's links, beside "file:line"): C:\…,
// \\server\share\…, /…, ~/…, a path in quotes with spaces, one that starts with a variable
// ("$n\out.txt", "${n}/x", "$env:APPDATA\x", "%USERPROFILE%\x") and relative ones that look like
// files (./x, src/app.js, out.txt), each with a ":line[:column]" after it when there is one. Where
// one goes (linkTarget): on the terminal's server, on the server an ssh login in it reaches
// (connectionForLogin), or on this computer. Pure, so the Node tests import it.

// Extensions a bare name ("out.txt") is a file by: without a folder in front, "e.g." or "Object.keys" are not.
const EXTS = new Set(
  (
    'txt md markdown rst adoc log csv tsv json jsonc json5 yaml yml toml ini cfg conf env properties xml html htm xhtml css scss sass less ' +
    'js mjs cjs jsx ts mts cts tsx vue svelte astro py pyw pyi ipynb rb php pl pm lua r go rs java kt kts scala groovy gradle c h cc cpp cxx hpp hh ' +
    'cs fs vb swift m mm dart ex exs erl hs clj zig nim sol sql sh bash zsh fish ps1 psm1 psd1 bat cmd btm mk cmake dockerfile tf hcl nix ' +
    'diff patch lock gitignore editorconfig pdf doc docx odt rtf epub xls xlsx ods ppt pptx odp png jpg jpeg gif webp svg bmp ico tif tiff ' +
    'mp3 wav ogg flac mp4 mkv mov webm zip 7z rar tar gz tgz bz2 xz zst iso jar war apk exe msi dll so dylib bin out err tmp bak orig old ' +
    'pem crt key pub db sqlite sqlite3 parquet avro proto graphql gql tex bib srt vtt'
  ).split(' '),
);

// Characters that end a path written without quotes, besides spaces (and ":" past a drive's).
const STOP = /[\s"'`<>|*?;,()[\]{}=]/;

/** Whether a variable's value is one absolute path (any platform's): see terminalTabs.js isPathValue. */
const isAbsolute = (p) => /^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/]|\/(?!\/))/.test(p);

/**
 * The paths in one line of a terminal: [{ from, to, path, form, name?, line?, column? }] (from–to:
 * where it is in the line, without quotes; `form`: 'windows', 'unc', 'posix', 'home' (~/…), 'var'
 * ($name, ${name}: `name`), 'env' ($env:NAME, ${env:NAME}, %NAME%: `name`), 'relative'). A $name
 * counts when `vars` holds it (`nocase`: without case, PowerShell's) or it is written in capitals
 * (an environment variable: $HOME); a variable alone counts too ($n is the folder it holds).
 */
export function findTerminalPaths(text, { vars = {}, nocase = false } = {}) {
  const line = String(text ?? '');
  if (!line || line.length > 4000) return [];
  const known = new Set(Object.keys(vars).map((n) => (nocase ? n.toLowerCase() : n)));
  const found = [];
  const add = (p) => {
    if (p && !found.some((f) => p.from < f.to && p.to > f.from)) found.push(p);
  };
  // Words: "…" and '…' (a path in them may have spaces), else runs of what is not a space or a quote.
  const words = /"([^"\n]*)"|'([^'\n]*)'|[^\s"']+/g;
  for (let m = words.exec(line); m; m = words.exec(line)) {
    const quoted = m[1] ?? m[2];
    if (quoted !== undefined) {
      const whole = pathAt(quoted, 0, { quoted: true, known, nocase });
      if (whole && whole.end === quoted.length) add(at(whole, m.index + 1));
      // A sentence in quotes: the paths in it, word by word.
      else scanRun(quoted, m.index + 1, { known, nocase }, add);
      continue;
    }
    scanRun(m[0], m.index, { known, nocase }, add);
  }
  return found.sort((a, b) => a.from - b.from);
}

// One run of text without quotes: a path where it starts, else after each character that ends one.
function scanRun(run, offset, opts, add) {
  // A web address is not a path (nor anything in it).
  for (const piece of run.split(/(\s+)/)) {
    if (piece && !/\s/.test(piece) && !/^[a-z][\w+.-]*:\/\//i.test(piece.replace(/^file:\/\//i, ''))) scanWord(piece, offset, opts, add);
    offset += piece.length;
  }
}

function scanWord(word, offset, opts, add) {
  let i = 0;
  // file:///x and file:///C:/x as a path.
  if (/^file:\/\/\//i.test(word)) i = /^file:\/\/\/[A-Za-z]:[\\/]/i.test(word) ? 8 : 7;
  let afterColon = false;
  while (i < word.length) {
    // Right after "word:" only a whole path counts ("node:internal/x", "host:dir/x" are not here).
    const p = pathAt(word, i, opts);
    if (p && afterColon && p.form === 'relative' && !/^\.{1,2}[\\/]/.test(p.path)) {
      i = p.end + 1;
      continue;
    }
    if (p) {
      add(at(p, offset));
      i = p.end;
      continue;
    }
    // On to the next place a path could start: past what ends one (or a ":", as in /a:/b).
    let j = i;
    while (j < word.length && !STOP.test(word[j]) && word[j] !== ':') j++;
    afterColon = word[j] === ':' && j > 0 && /\w/.test(word[j - 1]);
    i = j + 1;
  }
}

const at = (p, offset) => {
  const { start, end, ...rest } = p;
  return { from: offset + start, to: offset + end, ...rest };
};

// The path that starts at `i` in `s` ({ start, end, path, form, name, line, column }), or null.
// `quoted`: spaces belong to it (it was in quotes).
function pathAt(s, i, { quoted = false, known, nocase }) {
  const rest = s.slice(i);
  let head = '';
  let form = null;
  let name;
  let m;
  if ((m = /^[A-Za-z]:[\\/]/.exec(rest))) (form = 'windows'), (head = m[0]);
  else if ((m = /^\\\\[^\\/\s:*?"<>|]+[\\/][^\\/\s:*?"<>|]/.exec(rest))) (form = 'unc'), (head = m[0]);
  else if ((m = /^~[\\/]/.exec(rest))) (form = 'home'), (head = m[0]);
  else if ((m = /^\/(?![/\s])/.exec(rest))) (form = 'posix'), (head = m[0]);
  else if ((m = /^(?:\$\{env:([A-Za-z_]\w*)\}|\$env:([A-Za-z_]\w*)|%([A-Za-z_][\w()-]*)%)(?=$|[\\/:.,;)\]}'"\s])/.exec(rest))) {
    form = 'env';
    name = m[1] ?? m[2] ?? m[3];
    head = m[0];
  } else if ((m = /^(?:\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*))(?=$|[\\/:.,;)\]}'"\s])/.exec(rest))) {
    name = m[1] ?? m[2];
    if (!known.has(nocase ? name.toLowerCase() : name) && !/^[A-Z][A-Z0-9_]*$/.test(name)) return null;
    form = 'var';
    head = m[0];
  } else if ((m = /^\.{1,2}[\\/]/.exec(rest))) (form = 'relative'), (head = m[0]);
  else if (/^[\w@+-]/.test(rest)) form = 'relative';
  else return null;
  // The rest of it: up to what ends a path (in quotes: up to the end), and a ":" past the drive.
  let end = head.length;
  while (end < rest.length && rest[end] !== ':' && (quoted ? !/["\n|<>*?\t]/.test(rest[end]) : !STOP.test(rest[end]))) end++;
  let body = rest.slice(0, end);
  // Punctuation after a path is the sentence's ("see /tmp/x.log.", "(in ./src)"), and $ or # a prompt's.
  const trimmed = body.replace(/[.,;:!?)\]}'"$#]+$/, '');
  if (trimmed.length < body.length && trimmed.length >= head.length) {
    // "./" and "../" keep their dots.
    if (!/(^|[\\/])\.{1,2}$/.test(body)) body = trimmed;
  }
  end = body.length;
  if (form === 'posix' && body.length < 2) return null;
  if (form === 'relative' && !looksLikeFile(body, head)) return null;
  if ((form === 'var' || form === 'env') && body.length > head.length && !/^[\\/]/.test(body.slice(head.length))) return null;
  // ":12" or ":12:5" right after it: the line (and column) it points at.
  let line;
  let column;
  const lc = /^:(\d{1,7})(?::(\d{1,5}))?(?!\d)/.exec(rest.slice(end));
  let to = end;
  if (lc) {
    line = Number(lc[1]);
    column = lc[2] ? Number(lc[2]) : undefined;
    to = end + lc[0].length;
  }
  return { start: i, end: i + to, path: body, form, ...(name ? { name } : {}), ...(line ? { line, ...(column ? { column } : {}) } : {}) };
}

// A relative path that names a file: ./x, a folder and a name ("src/app.js", "build\out"), or a
// name with a known extension; not numbers ("1/2", "2026/11/29", "1.2.3") nor a lone word.
function looksLikeFile(body, head) {
  if (head) return body.length > head.length;
  if (!/[A-Za-z]/.test(body)) return false;
  const parts = body.replace(/[\\/]$/, '').split(/[\\/]/);
  // Names that start or end with a space are words of a sentence in quotes ("see /tmp/x").
  if (parts.some((x) => !x || x !== x.trim())) return false;
  if (parts.length > 1) {
    // "HTTP/1.1" is a version, "4.2it/s" a rate, "and/or" and "I/O" words: a name with an
    // extension, three parts or a longer name makes it a path.
    if (/^\d+(\.\d+)+$/.test(parts.at(-1)) || /^\d[\d.,]*[A-Za-z]{0,3}$/.test(parts[0])) return false;
    return /\.[A-Za-z0-9]{1,12}$/.test(parts.at(-1)) || parts.length > 2 || parts.some((x) => x.length > 3);
  }
  const ext = /\.([A-Za-z0-9]{1,12})$/.exec(body)?.[1];
  const stem = ext ? body.slice(0, -ext.length - 1) : '';
  return Boolean(ext) && EXTS.has(ext.toLowerCase()) && /[A-Za-z0-9_]/.test(stem) && !CODE_OBJECTS.has(stem);
}
// "console.log", "process.env": code, not files.
const CODE_OBJECTS = new Set(['console', 'process', 'window', 'document', 'module', 'exports', 'this', 'self', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Promise', 'os', 'sys', 'np', 'pd']);

/** A path's form by how it starts (a "file:line" reference's path: fileRefs.js), as findTerminalPaths names them. */
export function formOf(p) {
  const text = String(p ?? '');
  if (/^[A-Za-z]:[\\/]/.test(text)) return 'windows';
  if (/^\\\\/.test(text)) return 'unc';
  if (/^~[\\/]/.test(text)) return 'home';
  if (text.startsWith('/')) return 'posix';
  return 'relative';
}

const POSIX_FORMS = new Set(['posix', 'home']);

/** a/b/../c → a/c, for POSIX paths ("/" stays). */
export function posixNormal(p) {
  const out = [];
  for (const part of String(p).split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return `/${out.join('/')}`;
}

/** `rel` from the folder `base` (its separators, ".." and "." gone): a POSIX or a Windows path. */
export function joinPath(base, rel) {
  const win = /^[A-Za-z]:[\\/]|^\\\\/.test(base);
  if (!win) return posixNormal(`${base}/${rel}`);
  const unc = /^\\\\/.test(base);
  const parts = `${base}\\${rel}`.split(/[\\/]+/).filter((x, i) => x || i === 0);
  const out = [];
  for (const part of parts) {
    if (part === '..') {
      if (out.length > (unc ? 2 : 1)) out.pop();
    } else if (part !== '.' && part !== '') out.push(part);
  }
  const joined = out.join('\\');
  return unc ? `\\\\${joined}` : /^[A-Za-z]:$/.test(joined) ? `${joined}\\` : joined;
}

/**
 * Where a path found in a terminal goes. `ctx`: { connId ('local' or a server's id), cwd (the
 * folder its shell is in: a path there), kind (its shell's: 'posix', 'powershell', 'cmd', 'wsl'),
 * distro (WSL's), windows (this computer runs Windows), login (the line is output of an ssh login
 * run in this terminal: POSIX paths are on that server) }. →
 * - { remote: connId, path } or { remote: connId, typed } (~/…, $HOME/…: the server's home): on a server;
 * - { login: true, path } or { login: true, typed }: on the server the login reaches;
 * - { local: path } or { local: true, typed } (variables and ~, which the main process expands);
 * - null: nowhere known (a variable on a server, a Windows path there, a relative one in a login).
 */
export function linkTarget(found, ctx = {}) {
  const { form, path } = found ?? {};
  if (!form || !path) return null;
  const { connId = 'local', cwd = '', kind = 'posix', distro = '', windows = false, login = false } = ctx;
  if (connId !== 'local') {
    if (form === 'posix') return { remote: connId, path: posixNormal(path) };
    if (form === 'home' || (form === 'var' && /^(HOME)$/.test(found.name))) return { remote: connId, typed: path.replace(/\\/g, '/') };
    if (form === 'relative') return { remote: connId, path: posixNormal(`${cwd.startsWith('/') ? cwd : '/'}/${path.replace(/\\/g, '/')}`) };
    return null;
  }
  if (login && (POSIX_FORMS.has(form) || (form === 'var' && found.name === 'HOME'))) return form === 'posix' ? { login: true, path: posixNormal(path) } : { login: true, typed: path.replace(/\\/g, '/') };
  if (login && form === 'relative') return null;
  if (form === 'posix') {
    // WSL's paths, as Windows reaches them; Git Bash's /c/x is C:\x; other POSIX paths on Windows are nowhere.
    if (kind === 'wsl') return { local: fromWslPath(path, distro) };
    if (windows) {
      const drive = /^\/([a-zA-Z])(\/.*)?$/.exec(path);
      return drive ? { local: `${drive[1].toUpperCase()}:${(drive[2] ?? '\\').replace(/\//g, '\\')}` } : null;
    }
    return { local: posixNormal(path) };
  }
  if (form === 'windows' || form === 'unc') return { local: windows ? path.replace(/\//g, '\\') : path };
  if (form === 'home' || form === 'var' || form === 'env') return { local: true, typed: path };
  if (form === 'relative') return cwd ? { local: joinPath(cwd, windows && kind !== 'wsl' ? path.replace(/\//g, '\\') : path) } : null;
  return null;
}

// /mnt/c/x → C:\x; others under \\wsl.localhost\<distro> (terminalTabs.js fromWsl's rule).
function fromWslPath(p, distro) {
  const m = /^\/mnt\/([a-z])(\/.*)?$/i.exec(p);
  if (m) return `${m[1].toUpperCase()}:${(m[2] ?? '\\').replace(/\//g, '\\')}`;
  return distro ? `\\\\wsl.localhost\\${distro}${p.replace(/\//g, '\\')}` : null;
}

/**
 * The server set up here that an ssh login reaches (sshCommand.js loginCommand's { program, host,
 * user, port, hostName }): a host of ~/.ssh/config (`sshHosts`: { alias, host, user, port }) by its
 * alias, then its HostName, User and Port; else the host, user and port the line says. Among the
 * SFTP connections (`connections`), the one with that host (or named like the host the line says)
 * and port; when the line or the config names a user, only one with that user (`localUser`, the
 * name ssh uses when none is said, picks among several). null when none matches.
 */
export function connectionForLogin(login, { connections = [], sshHosts = [], localUser = '' } = {}) {
  if (!login?.host || !['ssh', 'mosh', 'et'].includes(login.program)) return null;
  const alias = login.hostName ? null : (sshHosts.find((h) => h.alias === login.host) ?? null);
  const host = String(login.hostName || alias?.host || login.host).toLowerCase();
  const user = login.user || alias?.user || '';
  const port = (login.program === 'et' ? null : login.port) ?? alias?.port ?? 22;
  const sftp = connections.filter((c) => c?.protocol === 'sftp' && (Number(c.port) || 22) === port);
  const byHost = sftp.filter((c) => String(c.host ?? '').toLowerCase() === host);
  const candidates = byHost.length ? byHost : sftp.filter((c) => String(c.name ?? '').toLowerCase() === String(login.host).toLowerCase());
  if (!candidates.length) return null;
  if (user) return candidates.find((c) => c.user === user) ?? candidates.find((c) => !c.user && user === localUser) ?? null;
  return candidates.find((c) => localUser && c.user === localUser) ?? candidates.find((c) => !c.user) ?? candidates[0];
}

/** A terminal's variables as a Terminals tab keeps them: [{ name, value, at }], at most `max`. */
export function cleanVars(list, max = 50) {
  const out = [];
  const seen = new Set();
  for (const v of Array.isArray(list) ? list : []) {
    if (!v || typeof v.name !== 'string' || !/^(?:env:)?[A-Za-z_]\w{0,79}$/.test(v.name) || seen.has(v.name)) continue;
    if (typeof v.value !== 'string' || !isAbsoluteValue(v.value)) continue;
    seen.add(v.name);
    out.push({ name: v.name, value: v.value, at: Number.isFinite(v.at) ? v.at : 0 });
    if (out.length >= max) break;
  }
  return out;
}

const isAbsoluteValue = (v) => v.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(v) && (isAbsolute(v) || /^~(?:$|[\\/])/.test(v));
