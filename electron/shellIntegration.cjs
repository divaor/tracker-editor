// Windows: Tinta in Explorer's "Open with" list for text and code files
// (without becoming their default program), "Edit with Tinta" in the
// right-click menu of every file, and "Open in Tinta" on folders. Kept in the
// current user's part of the registry (no admin rights needed), written as a .reg
// file that reg.exe imports; turning it off imports one that removes the same keys.
// The uninstaller removes them too (build/installer.nsh).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { CLI_FLAG } = require('./cliCommand.cjs');

const PROG_ID = 'TrackerEditor.File';
const VERB = 'TrackerEditor';
const CLASSES = 'HKEY_CURRENT_USER\\Software\\Classes';
// The program's names before (Tracker Editor until 0.53): their Open with entries are removed.
const FORMER_EXES = ['Tracker Editor.exe'];

/** Text and code files the app offers to open ("Open with"). Any other file: "Edit with Tinta". */
const TEXT_EXTS = (
  'txt text md markdown log csv tsv json jsonc json5 geojson xml xsd xsl xslt svg yaml yml toml ini cfg conf config env properties ' +
  'html htm css scss sass less js mjs cjs jsx ts mts cts tsx vue svelte py pyw rb php pl pm lua r java kt kts scala groovy gradle ' +
  'c h cpp cc cxx hpp hh cs fs vb go rs swift m mm dart sql psql sh bash zsh fish ps1 psm1 psd1 bat cmd vbs ' +
  'dockerfile makefile mk cmake tf tfvars hcl proto graphql gql rst adoc tex bib srt vtt diff patch reg nfo url'
)
  .split(' ')
  .map((e) => `.${e}`);

// A .reg string: backslashes and quotes escaped.
const quote = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * The .reg file that registers (`on`) or removes the app as an editor for `exe` (the
 * program's full path; the portable exe's own path, not where it unpacks itself).
 */
function regFile(exe, { on = true, exts = TEXT_EXTS, name = 'Tinta' } = {}) {
  const exeName = path.win32.basename(exe);
  const open = `"${exe}" "%1"`;
  const lines = ['Windows Registry Editor Version 5.00', ''];
  const key = (k, values = {}) => {
    lines.push(`[${CLASSES}\\${k}]`);
    for (const [n, v] of Object.entries(values)) lines.push(`${n === '@' ? '@' : quote(n)}=${v === null ? '-' : quote(v)}`);
    lines.push('');
  };
  const drop = (k) => lines.push(`[-${CLASSES}\\${k}]`, '');
  for (const former of FORMER_EXES) if (former.toLowerCase() !== exeName.toLowerCase()) drop(`Applications\\${former}`);
  if (!on) {
    drop(`Applications\\${exeName}`);
    drop(PROG_ID);
    drop(`*\\shell\\${VERB}`);
    drop(`Directory\\shell\\${VERB}`);
    drop(`Directory\\Background\\shell\\${VERB}`);
    for (const ext of exts) key(`${ext}\\OpenWithProgids`, { [PROG_ID]: null });
    return lines.join('\r\n');
  }
  key(`Applications\\${exeName}`, { FriendlyAppName: name });
  key(`Applications\\${exeName}\\shell\\open\\command`, { '@': open });
  key(`Applications\\${exeName}\\SupportedTypes`, Object.fromEntries(exts.map((e) => [e, ''])));
  key(PROG_ID, { '@': `Text file (${name})` });
  key(`${PROG_ID}\\DefaultIcon`, { '@': `"${exe}",0` });
  key(`${PROG_ID}\\shell\\open\\command`, { '@': open });
  for (const ext of exts) key(`${ext}\\OpenWithProgids`, { [PROG_ID]: '' });
  key(`*\\shell\\${VERB}`, { '@': `Edit with ${name}`, Icon: `"${exe}",0` });
  key(`*\\shell\\${VERB}\\command`, { '@': open });
  key(`Directory\\shell\\${VERB}`, { '@': `Open in ${name}`, Icon: `"${exe}",0` });
  key(`Directory\\shell\\${VERB}\\command`, { '@': open });
  key(`Directory\\Background\\shell\\${VERB}`, { '@': `Open in ${name}`, Icon: `"${exe}",0` });
  key(`Directory\\Background\\shell\\${VERB}\\command`, { '@': `"${exe}" "%V"` });
  return lines.join('\r\n');
}

/** Imports the .reg file (UTF-16 with a BOM, as reg.exe expects). */
function importReg(content) {
  const file = path.join(os.tmpdir(), `tracker-editor-${process.pid}-${Date.now()}.reg`);
  fs.writeFileSync(file, `﻿${content}`, 'utf16le');
  return new Promise((resolve, reject) =>
    execFile('reg.exe', ['import', file], { windowsHide: true, timeout: 20000 }, (err, _out, stderr) => {
      fs.rmSync(file, { force: true });
      err ? reject(new Error(String(stderr || err.message).trim())) : resolve(true);
    }),
  );
}

/**
 * A `tinta` argument naming a line, `file.txt:12` or `file.txt:12:3` (C:\x\file.txt:12 too):
 * [{ name, line, column }], each way it can be read (`a:1:2` is a at 1:2, or a:1 at line 2), or [].
 */
function lineSuffix(arg) {
  const m = /^(.+?):(\d+)(?::(\d+))?$/.exec(String(arg ?? ''));
  if (!m || /^[A-Za-z]$/.test(m[1])) return [];
  const out = [{ name: m[1], line: Number(m[2]), column: m[3] ? Number(m[3]) : undefined }];
  if (m[3]) out.push({ name: `${m[1]}:${m[2]}`, line: Number(m[3]), column: undefined });
  return out.filter((w) => w.line > 0);
}

const statOf = (p) => {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
};

/**
 * What `tinta <arg>` means when no file or folder has that name (cliCommand.cjs): a file at a line
 * (`notes.txt:12`), a new file in a folder that is there (`create`: it opens empty and saving makes
 * it), or `missing` (nor its folder).
 */
function commandTarget(arg, cwd) {
  const ways = lineSuffix(arg);
  for (const w of ways) {
    const p = path.resolve(cwd, w.name);
    if (statOf(p)?.isFile()) return { path: p, dir: false, folder: path.dirname(p), line: w.line, ...(w.column ? { column: w.column } : {}) };
  }
  const p = path.resolve(cwd, ways[0]?.name ?? arg);
  const named = !/[\\/]$/.test(arg) && path.basename(p);
  if (named && statOf(path.dirname(p))?.isDirectory()) return { path: p, dir: false, folder: path.dirname(p), create: true };
  return { path: p, dir: false, missing: true };
}

/**
 * The paths the system gave the app to open (Open with, a file dropped on its icon,
 * the command line, a .desktop file's %U), from an argv: [{ path, dir }]. Switches,
 * tracker-editor:// links and the app's own path are left out; file:// URLs and
 * relative paths (from `cwd`) are turned into paths. `skip` is how many leading
 * arguments are the program; `exclude` lists paths that are not files to open (the
 * app's own folder when it runs as `electron .`).
 *
 * From the tinta command (--tinta-cli in argv, typed in the person's own shell) each item has
 * `cli`, files their `folder` (shown in Folders too), and names that are not there are read as
 * commandTarget says (a line, a new file, or missing) instead of left out.
 */
function launchedPaths(argv, { cwd = process.cwd(), skip = 1, scheme = 'tracker-editor', exclude = [] } = {}) {
  const out = [];
  const skipped = new Set(exclude.map((p) => path.resolve(p)));
  const cli = argv.includes(CLI_FLAG);
  for (const arg of argv.slice(skip)) {
    if (typeof arg !== 'string' || !arg || arg.startsWith('-') || arg.startsWith(`${scheme}:`)) continue;
    let p = arg;
    if (/^file:\/\//i.test(arg)) {
      try {
        p = require('node:url').fileURLToPath(arg);
      } catch {
        continue;
      }
    } else if (/^[a-z][a-z0-9+.-]+:\/\//i.test(arg)) continue;
    p = path.resolve(cwd, p);
    if (skipped.has(p)) continue;
    const st = statOf(p);
    if (st && (st.isFile() || st.isDirectory())) out.push(cli ? { path: p, dir: st.isDirectory(), cli, ...(st.isFile() ? { folder: path.dirname(p) } : {}) } : { path: p, dir: st.isDirectory() });
    // Not there: ignored, unless typed after tinta.
    else if (cli && !st && p === path.resolve(cwd, arg)) out.push({ ...commandTarget(arg, cwd), cli });
  }
  return out;
}

module.exports = { regFile, importReg, launchedPaths, lineSuffix, TEXT_EXTS, PROG_ID, VERB, FORMER_EXES };
