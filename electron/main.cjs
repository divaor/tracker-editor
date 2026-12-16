// Electron main process: serves the web app from app:// (a secure, standard
// origin so IndexedDB and ES modules work), keeps the GitHub token encrypted
// with the OS keychain, opens and saves files on disk, forwards requests to a
// local model server (no CORS setup needed), opens tracker-editor:// links
// from the tracker, and lets the app save and sync before the window closes.
const { app, BrowserWindow, ClipboardItem, Menu, Notification, Tray, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, nativeImage, nativeTheme, net, powerMonitor, protocol, safeStorage, screen, shell } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// The app was called Tracker Editor until 0.53 (Tinta since): its settings, keychain-encrypted secrets
// and the page's storage stay in that folder, so an update keeps everything. Before anything reads
// userData; real Electron only (the phone's Node.js gives its own paths through the shim).
if (process.versions.electron && !app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), 'Tracker Editor'));
const { startTyping } = require('./typer.cjs');
const disk = require('./diskFiles.cjs');
const folders = require('./folders.cjs');
const os = require('node:os');
const clips = require('./clipHistory.cjs');
const archives = require('./archives.cjs');
const { eolFiles, eolScan, eolConvert, eolUndo } = require('./eolConvert.cjs');
const shellIntegration = require('./shellIntegration.cjs');
const shortcutRepair = require('./shortcutRepair.cjs');
const cliCommand = require('./cliCommand.cjs');
const tintaEdit = require('./tintaEdit.cjs');
// Using this computer from a phone (0.66, remoteHost.cjs): every handler registered below is kept,
// so a paired phone's page reaches the same ones (only those remoteWire.js allows). Before any
// ipcMain.handle.
const remoteHosting = require('./remoteHost.cjs');
const ipcRegistry = remoteHosting.recordHandlers(ipcMain);

const APP_DIR = path.join(__dirname, '..', 'app');
// draw.io, fetched at build time (scripts/drawio.mjs): served to its sandboxed frame with CORS.
const DRAWIO_DIR = path.join(APP_DIR, 'vendor', 'drawio');
const APP_ORIGIN = 'app://editor';
const LINK_SCHEME = 'tracker-editor';
const REPO_URL = 'https://github.com/divaor/tracker-editor';
// The model connections' keys are providers.js's LLM_KEY_SECRETS (test/providers.test.js checks the list).
const SECRET_KEYS = new Set(['github-token', 'llm-api-key', 'llm-webhook-secret', 'llm-key-local', 'llm-key-anthropic', 'llm-key-openai', 'llm-key-gemini', 'llm-key-openrouter', 'llm-key-mistral', 'llm-key-groq', 'llm-key-custom', 'tts-server-key']);
const MAX_FILE = 5 * 1024 * 1024;

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

if (!app.requestSingleInstanceLock()) app.quit();
// Windows groups the app's windows, its shortcuts and its taskbar pin by this id (electron-builder
// gives the shortcuts it makes the appId).
const APP_USER_MODEL_ID = 'com.divaor.tracker-editor';
if (process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID);

// tracker-editor://file/<id> and tracker-editor://repo/<path> (from the tracker).
if (process.defaultApp && process.argv.length >= 2) app.setAsDefaultProtocolClient(LINK_SCHEME, process.execPath, [path.resolve(process.argv[1])]);
else app.setAsDefaultProtocolClient(LINK_SCHEME);

let mainWindow = null;
let pendingRoute = null;
let closing = false;
let quitting = false;

// ---- Small JSON files in the user data folder ------------------------------

const dataFile = (name) => path.join(app.getPath('userData'), name);

function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(dataFile(name), 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(name, value) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(dataFile(name), JSON.stringify(value, null, 2));
  } catch (err) {
    console.error(`Could not write ${name}`, err);
  }
}

// ---- Secrets ------------------------------------------------------------

function getSecret(key) {
  const entry = readJson('secrets.json', {})[key];
  if (!entry) return '';
  const buffer = Buffer.from(entry.data, 'base64');
  if (!entry.encrypted) return buffer.toString('utf8');
  try {
    return safeStorage.decryptString(buffer);
  } catch {
    return '';
  }
}

function setSecret(key, value) {
  const secrets = readJson('secrets.json', {});
  if (!value) delete secrets[key];
  else if (safeStorage.isEncryptionAvailable()) secrets[key] = { encrypted: true, data: safeStorage.encryptString(value).toString('base64') };
  else secrets[key] = { encrypted: false, data: Buffer.from(value, 'utf8').toString('base64') };
  writeJson('secrets.json', secrets);
}

const fromApp = (event) => event.senderFrame?.url?.startsWith(`${APP_ORIGIN}/`);
const guard = (handler) => (event, ...args) => {
  if (!fromApp(event)) throw new Error('Not allowed');
  return handler(event, ...args);
};
// A question a handler asks, for the page that asked: this computer's dialog, or, for a phone
// using this computer (remoteHost.cjs), asked on the phone (a folder or file browsed there).
const dialogFor = (event) =>
  remoteHost?.isRemote(event?.sender)
    ? remoteHost.dialogs(event.sender)
    : {
        showMessageBox: (options) => dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender) ?? mainWindow, options),
        showOpenDialog: (options) => dialog.showOpenDialog(mainWindow, options),
      };
/** Only this computer's own window (not a phone using it). */
const fromWindow = (event) => fromApp(event) && Boolean(mainWindow) && event.sender === mainWindow.webContents;

ipcMain.handle('secret:get', guard((_e, key) => {
  if (!SECRET_KEYS.has(key)) throw new Error('Not allowed');
  return getSecret(key);
}));

ipcMain.handle('secret:set', guard((_e, key, value) => {
  if (!SECRET_KEYS.has(key) || typeof value !== 'string') throw new Error('Not allowed');
  setSecret(key, value);
  return true;
}));

// ---- Files on disk ----------------------------------------------------------

ipcMain.handle('files:open', guard(async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { title: 'Add files', properties: ['openFile', 'multiSelections'] });
  if (canceled) return [];
  const out = [];
  for (const file of filePaths) {
    const stat = fs.statSync(file);
    if (stat.size > MAX_FILE) {
      dialog.showMessageBox(mainWindow, { type: 'warning', message: `${path.basename(file)} is larger than 5 MB and was skipped.` });
      continue;
    }
    const text = fs.readFileSync(file, 'utf8');
    if (text.slice(0, 8000).includes('\u0000')) {
      dialog.showMessageBox(mainWindow, { type: 'warning', message: `${path.basename(file)} is not a text file and was skipped.` });
      continue;
    }
    out.push({ name: path.basename(file), text });
  }
  return out;
}));

// Save a copy: `eol` is the page's line endings for this computer (the setting, or its system's);
// a name picked in the dialog whose kind needs others (.bat CRLF, .sh LF) gets those.
ipcMain.handle('files:save', guard(async (_e, name, text, opts = {}) => {
  if (typeof name !== 'string' || typeof text !== 'string') throw new Error('Not allowed');
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { title: 'Save a copy', defaultPath: path.join(app.getPath('documents'), path.basename(name)) });
  if (canceled || !filePath) return null;
  const { lineEndings } = await loadAppModules();
  const eol = lineEndings.kindEol(path.basename(filePath), text) ?? (lineEndings.EOLS.includes(opts?.eol) ? opts.eol : null);
  fs.writeFileSync(filePath, disk.newFileText(text, eol), 'utf8');
  return filePath;
}));

// ---- Files on disk, edited in place -------------------------------------------
// The page may read and write only files the user picked in the open dialog,
// or files inside a folder picked there (both remembered across restarts),
// and is told when a watched one changes.

const allowedFiles = new Set(readJson('disk-files.json', []));
const allowFile = (file) => {
  allowedFiles.add(file);
  writeJson('disk-files.json', [...allowedFiles].slice(-500));
};
const allowedFolders = readJson('disk-folders.json', []).filter((f) => typeof f === 'string');
const saveFolders = () => writeJson('disk-folders.json', allowedFolders);
const checkFile = (file) => {
  if (typeof file !== 'string' || !(allowedFiles.has(file) || folders.allowedBy(allowedFolders, file))) throw new Error('That file was not opened here.');
  return file;
};
const watched = new Map(); // path → listener

// Files and folders the system gives the app: "Open with" or "Edit with Tinta" in
// Explorer, a file dropped on its icon, the command line, Finder's open-file. The person
// chose them, so they are allowed like a pick in the open dialog; the page takes them
// ('disk:take-launched') when it is ready, and is told when more come ('disk:launched').
const launched = [];
// argv[0] is the program; in development (`electron .`) the app's folder comes too and is not opened.
const launchOptions = (cwd) => ({ cwd, skip: 1, scheme: LINK_SCHEME, exclude: [app.getAppPath()] });
function takeLaunch(items) {
  const allowFolder = (dir) => {
    if (allowedFolders.includes(dir)) return;
    allowedFolders.push(dir);
    saveFolders();
  };
  for (const item of items) {
    // `tinta …` in a terminal (cliCommand.cjs): a name that is not there, nor its folder, is only told.
    if (item.missing) {
      launched.push({ path: item.path, missing: true, cli: true });
      continue;
    }
    if (item.dir) allowFolder(item.path);
    else {
      // A new name (`create`) is allowed too: saving the empty tab makes it.
      allowFile(item.path);
      // `tinta file`, typed in the person's own shell: its folder shows in Folders, so it is
      // allowed like a pick (the same act as `tinta folder`). Never for Explorer's Open with.
      if (item.cli && item.folder) allowFolder(item.folder);
    }
    launched.push(item);
  }
  if (!items.length || !app.isReady()) return;
  if (mainWindow && !mainWindow.webContents.isLoading()) mainWindow.webContents.send('disk:launched');
  showWindow();
}
ipcMain.handle('disk:take-launched', guard(() => launched.splice(0)));
// Files and folders pasted from another app (copied in Explorer or Finder): the preload takes
// their paths from the File objects of the paste (webUtils), so the page cannot name a path
// here. Like files opened with the app, files open as tabs and folders in the folders view.
ipcMain.handle('disk:take-pasted', guard((_e, paths) => {
  if (!Array.isArray(paths)) return 0;
  const items = shellIntegration.launchedPaths(paths.filter((p) => typeof p === 'string' && path.isAbsolute(p)).slice(0, 50), { skip: 0, scheme: LINK_SCHEME });
  takeLaunch(items);
  return items.length;
}));
// A path pasted as text or typed in quick open: the page names it, so a file or folder it
// cannot reach yet opens only after the person says so in a native dialog naming it.
// Its environment variables and ~ are expanded first (typedPaths.cjs: only variables holding a
// path), so the dialog names the folder they mean. The page may give the variables its own
// terminals said ($n after `$n = 'D:\\work'`; `vars`, checked by typedPaths.cleanVars): used before
// the environment's, granting nothing by themselves.
const typedPaths = require('./typedPaths.cjs');
const expandTypedWith = (typed, vars) => {
  if (typeof typed !== 'string' || !typed.trim() || typed.length > 1024) throw new Error('That is not a path.');
  const out = typedPaths.expandTyped(typed, { env: process.env, platform: process.platform, home: os.homedir(), exists: (p) => fs.existsSync(p), vars });
  if (out.problem) throw new Error(out.problem);
  if (!path.isAbsolute(out.path)) throw new Error('Give the whole path (C:\\… or /…).');
  return out;
};
const expandTyped = (typed, vars) => expandTypedWith(typed, vars).path;
// Where a typed path goes, for quick open's row while typing: nothing is allowed by it. `base` is
// the folder to list for completing the last part (`part`), listed by folder:list only when the
// page reaches it already (`reachable`).
ipcMain.handle('disk:expand-typed', guard((_e, typed, opts = {}) => {
  let full;
  let used;
  try {
    ({ path: full, used } = expandTypedWith(typed, opts?.vars));
  } catch (err) {
    return { problem: err.message };
  }
  const stat = (p) => {
    try {
      return fs.statSync(p);
    } catch {
      return null;
    }
  };
  const s = stat(full);
  const open = s?.isDirectory() && /[\\/]$/.test(full);
  const base = open ? full : path.dirname(full);
  const part = open ? '' : path.basename(full);
  const reachable = Boolean(stat(base)?.isDirectory()) && folders.allowedBy(allowedFolders, base);
  return { path: full, exists: Boolean(s), dir: Boolean(s?.isDirectory()), base, part, reachable, sep: path.sep, ...(used ? { used } : {}) };
}));
// `link` (a path clicked in a terminal): nothing is handed over as a launch; the page opens
// it and shows it in Folders itself. With `link.folder` (on unless false) a file's folder is what
// is asked about ("Open out.txt and its folder … in Tinta?") and allowed, so it can be shown too.
ipcMain.handle('disk:open-typed', guard(async (event, typed, opts = {}) => {
  const full = expandTyped(typed, opts?.vars);
  const [item] = shellIntegration.launchedPaths([full], { skip: 0, scheme: LINK_SCHEME });
  if (!item) return { missing: true, path: full };
  const link = Boolean(opts?.link) && typeof opts.link === 'object';
  const withFolder = link && !item.dir && opts.link.folder !== false;
  const folder = item.dir ? item.path : path.dirname(item.path);
  const reachable = withFolder ? folders.allowedBy(allowedFolders, folder) : folders.allowedBy(allowedFolders, item.path) || (!item.dir && allowedFiles.has(item.path));
  if (!reachable) {
    const name = path.basename(item.path) || item.path;
    const { response } = await dialogFor(event).showMessageBox({
      type: 'question',
      buttons: ['Cancel', item.dir ? 'Show it' : 'Open it'],
      defaultId: 1,
      cancelId: 0,
      noLink: true,
      title: item.dir ? 'Show a folder' : 'Open a file',
      message: item.dir ? `Show the folder ${name} in Folders?` : withFolder ? `Open ${name} and its folder ${folder} in Tinta?` : `Open ${name} here?`,
      detail: withFolder
        ? `${item.path}\n\nTinta will be able to open and change the files in ${folder}, as with a folder you pick.`
        : `${item.path}\n\n${item.dir ? 'Tinta will be able to open and change the files in it, as with a folder you pick.' : 'It opens where it is: what you save goes to this file.'}`,
    });
    if (response !== 1) return { cancelled: true };
  }
  if (link) {
    if (!reachable && (item.dir || withFolder)) {
      if (!allowedFolders.includes(folder)) {
        allowedFolders.push(folder);
        saveFolders();
      }
    } else if (!reachable) allowFile(item.path);
    return { opened: item.dir ? 'folder' : 'file', path: item.path, dir: item.dir, folder };
  }
  takeLaunch([item]);
  return { opened: item.dir ? 'folder' : 'file', path: item.path };
}));

// ---- Files on servers (SFTP, FTP, FTPS) and in places (Docker, WSL) ----------------
// remote.cjs; files there are remote://<id>/<path>, and the disk:* and folder:*
// handlers below send those to it. Passwords stay here (secrets.json, through the
// keychain); an unknown or changed SSH host key is asked about in the window. Docker
// containers and WSL distributions (places.cjs) are reached through the docker command
// line and wsl.exe, found here; the page picks one from remote:places by its name.

const remoteFiles = require('./remote.cjs');
const isRemote = remoteFiles.isRemote;
const hostKeyQuestions = new Map(); // question id → answer(ok)
const promptQuestions = new Map(); // question id → answer({ answers, remember } | null)
// Asks the window and waits (at most `ms`) for the answer; no window, no answer.
function askWindow(channel, questions, info, ms, fallback, noWindow = fallback) {
  return new Promise((resolve) => {
    if (!mainWindow || mainWindow.isDestroyed()) return resolve(noWindow);
    const question = crypto.randomBytes(6).toString('hex');
    const timer = setTimeout(() => {
      answer(fallback);
      // Not answered in time: the window's question goes away too.
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(`${channel}-gone`, { question });
    }, ms);
    const answer = (value) => {
      clearTimeout(timer);
      questions.delete(question);
      resolve(value);
    };
    questions.set(question, answer);
    showWindow();
    mainWindow.webContents.send(channel, { ...info, question });
  });
}
let serverCli = null; // the tinta command on servers (below)
const remote = remoteFiles.createRemote({
  store: { read: () => readJson('remote.json', {}), write: (data) => writeJson('remote.json', data) },
  secrets: { get: (id, kind) => getSecret(`remote:${id}:${kind}`), set: (id, kind, value) => setSecret(`remote:${id}:${kind}`, value) },
  askHostKey: (info) => askWindow('remote:host-key', hostKeyQuestions, info, 180000, false).then(Boolean),
  // A password that is not saved, a key passphrase, or the server's own questions (a one-time code).
  // No window: undefined (no one to ask, the server's answer stands); no answer in time: null (cancelled).
  askPrompt: (info) => askWindow('remote:prompt', promptQuestions, info, 180000, null, undefined),
  onStatus: (status) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('remote:status', status);
    mirrorsOnStatus(status);
    serverCli?.onStatus(status);
  },
});

// ---- The tinta command on SSH servers (serverCli.cjs, 0.57) ----
// `tinta file` typed on a server writes a request there; Tinta, connected, takes it and the page
// opens what it names (remote:// paths of that server only: serverCli.cjs makes them from the
// server's own answer, the page never names one). The page says which servers its terminals are on
// (looked at every second; one that has the command and signs in without questions is connected).
const serverCliQuestions = new Map(); // question id → answer(result)
const cleanNote = (n) => String(n ?? '').slice(0, 500);
// tinta-edit, the editor for the terminal: this Tinta's builds (resources/tinta-edit, or out/tinta-edit
// from npm run tinta-edit), one for this computer's tinta command and one for each server's system.
const tintaEditRoot = () => tintaEdit.buildsRoot({ packaged: Boolean(app.isPackaged), resourcesPath: process.resourcesPath ?? '' });
const tintaEditFor = (target) => tintaEdit.binaryFor(tintaEditRoot(), target);
serverCli = require('./serverCli.cjs').createServerCli({
  remote,
  editorFor: (target) => {
    const file = tintaEditFor(target);
    return file && { file, version: tintaEdit.buildVersion(tintaEditRoot()) };
  },
  store: { read: () => readJson('server-cli.json', {}), write: (data) => writeJson('server-cli.json', data) },
  onRequest: (info) => askWindow('server-cli:request', serverCliQuestions, info, 30000, { ok: false, message: 'Tinta did not open it in time.' }, { ok: false, message: "Tinta's window is not open." }),
});
const serverCliPages = new WeakSet();
// A page that reloads or closes has no tabs any more: every command waiting on one (-w) is let go.
function watchServerCliPage(sender) {
  if (serverCliPages.has(sender)) return;
  serverCliPages.add(sender);
  const release = () => serverCli.releaseAll().catch(() => {});
  sender.on('did-navigate', release);
  sender.once('destroyed', release);
}
const isId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);
ipcMain.handle('server-cli:status', guard((_e, id) => {
  if (!isId(id)) throw new Error('Which server?');
  return serverCli.status(id);
}));
ipcMain.handle('server-cli:install', guard((_e, id) => {
  if (!isId(id)) throw new Error('Which server?');
  return serverCli.install(id);
}));
ipcMain.handle('server-cli:remove', guard((_e, id) => {
  if (!isId(id)) throw new Error('Which server?');
  return serverCli.remove(id);
}));
ipcMain.handle('server-cli:watch', guard((event, ids) => {
  watchServerCliPage(event.sender);
  serverCli.setEager(Array.isArray(ids) ? ids.filter(isId).slice(0, 50) : []);
  return true;
}));
ipcMain.handle('server-cli:answer', guard((_e, question, result) => {
  const r = result && typeof result === 'object' ? result : {};
  serverCliQuestions.get(question)?.({
    ok: r.ok !== false,
    waiting: Boolean(r.waiting),
    message: cleanNote(r.message),
    notes: Array.isArray(r.notes) ? r.notes.slice(0, 10).map(cleanNote) : [],
  });
  return true;
}));
ipcMain.handle('server-cli:done', guard((_e, id, reqId) => {
  if (!isId(id) || typeof reqId !== 'string' || !/^[A-Za-z0-9]{8,64}$/.test(reqId)) return false;
  return serverCli.done(id, reqId).then(() => true);
}));

ipcMain.handle('remote:connections', guard(() => remote.connections()));
// What can be opened as a place (null for a kind that is not here), and starting a stopped
// container picked from that list (nothing else is ever started or run).
ipcMain.handle('remote:places', guard(() => remote.places()));
ipcMain.handle('remote:place-kinds', guard(() => remote.placeKinds()));
ipcMain.handle('remote:start-container', guard((_e, name) => remote.startContainer(typeof name === 'string' ? name : '')));
ipcMain.handle('remote:save', guard((_e, conn, secrets) => remote.saveConnection(conn ?? {}, secrets ?? {})));
ipcMain.handle('remote:delete', guard((_e, id) => {
  lspHost.stopRemote(id);
  gitTools.delete(id);
  gitTools.delete(`${id}:quiet`);
  return remote.deleteConnection(id);
}));
ipcMain.handle('remote:test', guard((_e, conn, secrets) => remote.test(conn ?? {}, secrets ?? {})));
ipcMain.handle('remote:connect', guard((_e, id) => remote.connect(id)));
ipcMain.handle('remote:disconnect', guard((_e, id) => remote.disconnect(id)));
ipcMain.handle('remote:expand-path', guard((_e, id, typed) => remote.expandPath(id, typed)));
ipcMain.handle('remote:forget-host-key', guard((_e, id) => remote.forgetHostKey(id)));
ipcMain.handle('remote:host-key-answer', guard((_e, question, ok) => {
  hostKeyQuestions.get(question)?.(Boolean(ok));
  return true;
}));
ipcMain.handle('remote:prompt-answer', guard((_e, question, answer) => {
  const ok = answer && Array.isArray(answer.answers) && answer.answers.every((a) => typeof a === 'string');
  promptQuestions.get(question)?.(ok ? { answers: answer.answers.slice(0, 20), remember: Boolean(answer.remember) } : null);
  return true;
}));
// Servers from the SSH config (~/.ssh/config): the page sees the hosts and picks
// which to set up by name; the key files they name are found here, not by the page.
const sshConfig = require('./sshConfig.cjs');
function readSshConfig() {
  const home = os.homedir();
  const file = path.join(home, '.ssh', 'config');
  if (!fs.existsSync(file)) return { file, hosts: [], missing: true };
  const readInclude = (pattern) => {
    const full = pattern.startsWith('~') ? path.join(home, pattern.slice(1)) : path.isAbsolute(pattern) ? pattern : path.join(home, '.ssh', pattern);
    const dir = path.dirname(full);
    const name = path.basename(full);
    let names = [name];
    try {
      if (/[*?]/.test(name)) names = fs.readdirSync(dir).filter((n) => sshConfig.globToRegExp(name).test(n)).sort();
    } catch {
      return [];
    }
    return names.slice(0, 50).flatMap((n) => {
      try {
        const st = fs.statSync(path.join(dir, n));
        return st.isFile() && st.size < 1024 * 1024 ? [fs.readFileSync(path.join(dir, n), 'utf8')] : [];
      } catch {
        return [];
      }
    });
  };
  const hosts = sshConfig.parseSshConfig(fs.readFileSync(file, 'utf8'), { readInclude, home, localUser: os.userInfo().username });
  return { file, hosts };
}
ipcMain.handle('remote:ssh-config', guard(() => {
  const { file, hosts, missing } = readSshConfig();
  const known = remote.connections();
  return {
    file,
    missing: Boolean(missing),
    hosts: hosts.map((h) => ({
      alias: h.alias,
      host: h.host,
      port: h.port,
      user: h.user,
      key: h.identityFiles.find((f) => fs.existsSync(f)) ? path.basename(h.identityFiles.find((f) => fs.existsSync(f))) : '',
      proxyJump: h.proxyJump,
      proxyCommand: h.proxyCommand,
      known: known.some((c) => c.protocol === 'sftp' && c.host.toLowerCase() === h.host.toLowerCase() && c.port === h.port && c.user === h.user),
    })),
  };
}));
ipcMain.handle('remote:import-ssh', guard((_e, aliases) => {
  if (!Array.isArray(aliases) || !aliases.length) throw new Error('Pick the hosts to set up.');
  const { hosts } = readSshConfig();
  return remote.importSsh(hosts, aliases.filter((a) => typeof a === 'string').slice(0, 200));
}));
// A private key file for SSH, picked in the dialog (only picked files can be used).
ipcMain.handle('remote:pick-key', guard(async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { title: 'Choose your private key', defaultPath: path.join(os.homedir(), '.ssh'), properties: ['openFile', 'showHiddenFiles'] });
  if (canceled || !filePaths[0]) return null;
  remote.allowKey(filePaths[0]);
  return filePaths[0];
}));

// ---- Mirrors: a folder on a server kept the same as one on this computer --------
// mirror.cjs plans and runs a sync; here are the settings (mirrors.json), each
// mirror's state (mirrors/<id>.json), and the automatic syncs: while its server is
// connected, every minute and a few seconds after a change here. The folder here
// is picked in the dialog (and so shown in Folders); deletions on the server wait
// for the person (mirror:sync with confirmDeletes).
const mirrorLib = require('./mirror.cjs');
let mirrors = readJson('mirrors.json', []).filter((m) => m && typeof m.id === 'string');
const saveMirrors = () => writeJson('mirrors.json', mirrors);
const mirrorLive = new Map(); // id → { state, progress, error, last, waiting, running }
const mirrorStatePath = (id) => path.join(app.getPath('userData'), 'mirrors', `${id}.json`);
const publicMirror = (m) => {
  const l = mirrorLive.get(m.id) ?? {};
  return { ...m, state: l.state ?? 'idle', progress: l.progress ?? null, error: l.error ?? '', waiting: l.waiting ?? [], conflicts: l.conflicts ?? [] };
};
const sendMirror = (m) => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('mirror:status', publicMirror(m));
const setMirror = (m, patch) => {
  mirrorLive.set(m.id, { ...mirrorLive.get(m.id), ...patch });
  sendMirror(m);
};

const mirrorIo = (m) =>
  mirrorLib.createMirrorIo(m, { remote, toUri: remoteFiles.toUri, statePath: mirrorStatePath(m.id), trash: (p) => shell.trashItem(p), connected: () => remote.isConnected(m.conn) });

/** One sync of a mirror at a time; `auto` ones do not connect, and say nothing when there was nothing to do. */
async function syncMirror(id, { confirmDeletes = false, restore = [], auto = false } = {}) {
  const m = mirrors.find((x) => x.id === id);
  if (!m) throw new Error('That mirror is not set up here any more.');
  const asked = (Array.isArray(confirmDeletes) ? confirmDeletes.length : confirmDeletes) || restore.length;
  const live = mirrorLive.get(id);
  if (live?.running) {
    // A sync is running: an answer about deletions waits for it, then runs its own.
    if (!asked) return live.running;
    await live.running.catch(() => {});
    return syncMirror(id, { confirmDeletes, restore, auto });
  }
  if (auto && !remote.isConnected(m.conn)) return null;
  const running = (async () => {
    setMirror(m, { state: 'syncing', progress: { done: 0, total: 0, current: '' }, error: '' });
    try {
      // An upload, download or undo by hand finishes first (they keep the same state).
      await mirrorTransfersLib?.idle(id).catch(() => {});
      const summary = await mirrorLib.runMirror(m, mirrorIo(m), { confirmDeletes, restore: Array.isArray(restore) ? restore : [], onProgress: (progress) => setMirror(m, { progress }) });
      m.last = { at: Date.now(), uploaded: summary.uploaded, downloaded: summary.downloaded, deletedLocal: summary.deletedLocal, deletedRemote: summary.deletedRemote, conflicts: summary.conflicts.length, errors: summary.errors.length };
      saveMirrors();
      setMirror(m, { state: summary.waiting.length ? 'waiting' : summary.errors.length ? 'error' : 'idle', progress: null, waiting: summary.waiting, conflicts: summary.conflicts, error: summary.errors.join('\n') });
      return summary;
    } catch (err) {
      const message = remoteFiles.friendlyError(err).message;
      setMirror(m, { state: 'error', progress: null, error: message });
      throw new Error(message);
    } finally {
      mirrorLive.set(id, { ...mirrorLive.get(id), running: null });
      const watch = mirrorWatchers.get(id);
      if (watch?.again) {
        watch.again = false;
        watch.soon();
      }
    }
  })();
  mirrorLive.set(id, { ...mirrorLive.get(id), running });
  return running;
}

// Automatic syncs: every minute while connected, and soon after a change here.
const mirrorWatchers = new Map(); // id → { watcher, timer }
function unwatchMirror(id) {
  const w = mirrorWatchers.get(id);
  w?.watcher?.close();
  clearTimeout(w?.timer);
  mirrorWatchers.delete(id);
}
function watchMirrors() {
  for (const [id, w] of mirrorWatchers) {
    if (!mirrors.some((m) => m.id === id && m.auto)) {
      w.watcher?.close();
      clearTimeout(w.timer);
      mirrorWatchers.delete(id);
    }
  }
  for (const m of mirrors.filter((x) => x.auto && !mirrorWatchers.has(x.id))) {
    const entry = { watcher: null, timer: null, again: false, soon: null };
    const soon = () => {
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => syncMirror(m.id, { auto: true }).catch(() => {}), 3000);
    };
    entry.soon = soon;
    try {
      entry.watcher = fs.watch(m.local, { recursive: true, persistent: false }, (_type, name) => {
        // Its own downloads (the .part files) are not changes to send.
        if (name && /\.part-[0-9a-f]{6}$/.test(String(name))) return;
        // During a sync: once more after it (a change may have come after its listing).
        if (mirrorLive.get(m.id)?.running) entry.again = true;
        else soon();
      });
      entry.watcher.on('error', () => entry.watcher?.close());
    } catch {
      // a folder that cannot be watched: the minute timer still syncs it
    }
    mirrorWatchers.set(m.id, entry);
  }
}
setInterval(() => {
  for (const m of mirrors.filter((x) => x.auto)) syncMirror(m.id, { auto: true }).catch(() => {});
}, 60000).unref?.();
// A server that connects: its automatic mirrors sync.
function mirrorsOnStatus({ id, state }) {
  if (state !== 'connected') return;
  for (const m of mirrors.filter((x) => x.auto && x.conn === id)) syncMirror(m.id, { auto: true }).catch(() => {});
}

ipcMain.handle('mirror:list', guard(() => mirrors.map(publicMirror)));
// The folder here: picked in the dialog (it becomes one of the folders in Folders).
ipcMain.handle('mirror:pick-local', guard(async (_e, suggested) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'The folder on this computer to keep the same',
    defaultPath: path.join(app.getPath('documents'), typeof suggested === 'string' ? folders.exportName(suggested).replace(/\.txt$/, '') : ''),
    properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
  });
  if (canceled || !filePaths[0]) return null;
  const picked = filePaths[0];
  fs.mkdirSync(picked, { recursive: true });
  if (!allowedFolders.includes(picked)) {
    allowedFolders.push(picked);
    saveFolders();
  }
  return picked;
}));
const mirrorBusy = (id) => {
  if (mirrorLive.get(id)?.running) throw new Error('That mirror is syncing. Try again when it is done.');
};
ipcMain.handle('mirror:save', guard((_e, input = {}) => {
  if (input.id) mirrorBusy(input.id);
  const existing = mirrors.find((m) => m.id === input.id);
  const conn = remote.connections().find((c) => c.id === input.conn);
  if (!conn) throw new Error('Choose the server.');
  const remotePath = path.posix.normalize(String(input.remote ?? '').trim() || '/');
  if (!remotePath.startsWith('/')) throw new Error('The folder on the server starts with /.');
  const local = String(input.local ?? '');
  if (!local || !folders.allowedBy(allowedFolders, local) || !fs.existsSync(local)) throw new Error('Choose the folder on this computer with “Choose…”.');
  const inside = (a, b) => a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
  const insideRemote = (a, b) => a === b || a.startsWith(b === '/' ? '/' : `${b}/`);
  for (const other of mirrors.filter((m) => m.id !== input.id)) {
    if (inside(path.resolve(local), path.resolve(other.local)) || inside(path.resolve(other.local), path.resolve(local))) throw new Error(`${other.local} is mirrored already; a mirror cannot be inside another.`);
    if (other.conn === conn.id && (insideRemote(remotePath, other.remote) || insideRemote(other.remote, remotePath))) throw new Error(`${other.remote} on ${conn.name} is mirrored already; a mirror cannot be inside another.`);
  }
  const mirror = {
    id: existing?.id ?? crypto.randomBytes(5).toString('hex'),
    conn: conn.id,
    remote: remotePath,
    local,
    mode: mirrorLib.MODES.includes(input.mode) ? input.mode : 'both',
    auto: Boolean(input.auto),
    // Mirrors by hand: a file saved in the editor inside the folder here is uploaded (when nothing is at risk).
    uploadOnSave: Boolean(input.uploadOnSave),
    exclude: String(input.exclude ?? mirrorLib.DEFAULT_EXCLUDE).slice(0, 1000),
    last: existing && existing.local === local && existing.remote === remotePath && existing.conn === conn.id ? existing.last : null,
  };
  // Another pair of folders: the old state does not apply (the same pair keeps it, synced or not:
  // a mirror kept by hand has a state from its transfers before any sync).
  if (existing && !(existing.local === local && existing.remote === remotePath && existing.conn === conn.id)) fs.rmSync(mirrorStatePath(mirror.id), { force: true });
  mirrors = existing ? mirrors.map((m) => (m.id === mirror.id ? mirror : m)) : [...mirrors, mirror];
  saveMirrors();
  // Its folder here may have changed: watched again.
  unwatchMirror(mirror.id);
  watchMirrors();
  return publicMirror(mirror);
}));
ipcMain.handle('mirror:delete', guard((_e, id) => {
  mirrorBusy(id);
  mirrors = mirrors.filter((m) => m.id !== id);
  saveMirrors();
  fs.rmSync(mirrorStatePath(id), { force: true });
  mirrorLive.delete(id);
  watchMirrors();
  return true;
}));
// `confirmDeletes`: the files deleted here the person agreed to delete on the server too.
ipcMain.handle('mirror:sync', guard((_e, id, opts = {}) =>
  syncMirror(id, {
    confirmDeletes: Array.isArray(opts.confirmDeletes) ? opts.confirmDeletes.filter((r) => typeof r === 'string') : false,
    restore: Array.isArray(opts.restore) ? opts.restore.filter((r) => typeof r === 'string') : [],
  }),
));
app.whenReady().then(watchMirrors);

// ---- Mirrors by hand (0.54): Upload, Download, Compare, Undo (mirrorTransfer.cjs) ----------
// The page names a mirror by its id and files by paths on either side of it; mirrorTransfer.cjs
// turns them into relative paths inside it (never anything else here is written). Each transfer
// keeps the destination's old versions in <userData>/mirror-history (mirror-history.json) for Undo.
const { createMirrorTransfers } = require('./mirrorTransfer.cjs');
let mirrorTransfersLib = null;
const mirrorTransfers = async () =>
  (mirrorTransfersLib ??= createMirrorTransfers({
    remote,
    toUri: remoteFiles.toUri,
    parseUri: remoteFiles.parseUri,
    isRemote,
    historyDir: path.join(app.getPath('userData'), 'mirror-history'),
    historyFile: path.join(app.getPath('userData'), 'mirror-history.json'),
    statePath: (m) => mirrorStatePath(m.id),
    check: (await loadAppModules()).mirrorCheck,
    trash: (p) => shell.trashItem(p),
    mirrorOf: (id) => mirrors.find((m) => m.id === id) ?? null,
    busy: (m) => Boolean(mirrorLive.get(m.id)?.running),
  }));
const mirrorById = (id) => {
  const m = mirrors.find((x) => x.id === id);
  if (!m) throw new Error('That mirror is not set up here any more.');
  return m;
};
const friendly = (fn) => async (...args) => {
  try {
    return await fn(...args);
  } catch (err) {
    throw new Error(remoteFiles.friendlyError(err).message);
  }
};
// What an upload or a download of `paths` would do, file by file. `quiet`: a server not connected
// is not connected for it (the note over a tab): { offline: true }.
ipcMain.handle('mirror:check', guard(friendly(async (_e, id, paths, direction, opts = {}) => {
  const m = mirrorById(id);
  if (opts?.quiet && !remote.isConnected(m.conn)) return { offline: true };
  return (await mirrorTransfers()).check(m, paths, direction);
})));
// Copies files one way ([{ rel, expect, size }]: what the check saw); many or large ones show as a transfer (Stop).
ipcMain.handle('mirror:transfer', guard(friendly(async (_e, id, items, direction) => {
  const m = mirrorById(id);
  mirrorBusy(id);
  const t = await mirrorTransfers();
  const stat = (x) => (x && Number.isFinite(x.size) && Number.isFinite(x.mtimeMs) ? { size: x.size, mtimeMs: x.mtimeMs } : null);
  const list = (Array.isArray(items) ? items : []).filter((i) => i && typeof i.rel === 'string').map((i) => ({ rel: i.rel, size: Number(i.size) || 0, ...('expect' in i ? { expect: stat(i.expect) } : {}) }));
  if (!list.length || !['upload', 'download'].includes(direction)) throw new Error('Nothing to do.');
  const big = list.length > 3 || list.reduce((n, i) => n + i.size, 0) > 2 * 1024 * 1024;
  if (!big) return t.transfer(m, list, direction);
  const up = direction === 'upload';
  const remoteRoot = remoteFiles.toUri(m.conn, m.remote);
  return startTransfer(
    { op: 'copy', kind: direction, paths: list.map((i) => (up ? path.join(m.local, ...i.rel.split('/')) : remoteFiles.toUri(m.conn, path.posix.join(m.remote, i.rel)))), dir: up ? remoteRoot : m.local },
    (job) => t.transfer(m, list, direction, { job }),
    { wait: true },
  );
})));
ipcMain.handle('mirror:undo', guard(friendly(async (_e, entryId) => {
  if (typeof entryId !== 'string') throw new Error('Nothing to undo.');
  return (await mirrorTransfers()).undo(entryId);
})));
ipcMain.handle('mirror:history', guard(async (_e, id) => (await mirrorTransfers()).history(typeof id === 'string' ? id : null)));
// A kept old version as text (to compare with the file now): { text } or { binary }, null when not kept.
ipcMain.handle('mirror:history-text', guard(async (_e, entryId, rel) => {
  const bytes = (await mirrorTransfers()).keptBytes(String(entryId), String(rel));
  if (!bytes) return null;
  try {
    return { text: disk.decode(bytes).text };
  } catch {
    return { binary: true };
  }
}));
app.whenReady().then(() => mirrorTransfers().then((t) => t.prune()).catch(() => {}));

// ---- Terminals (on servers over SSH, and on this computer) -----------------------
// A shell on the server, over the same connection as its files, or ('local') the person's
// own shell here (localShell.cjs: node-pty). The output goes to the page in small batches
// (term:data); keys come back with term:input. A local shell's folder needs no pick: the
// shell reaches everything anyway, and it starts only when the person opens one.
const { StringDecoder } = require('node:string_decoder');
const localShell = require('./localShell.cjs');
const elevate = require('./elevate.cjs');
const terminals = new Map(); // id → { stream }
const clampInt = (n, min, max, fallback) => (Number.isFinite(Number(n)) ? Math.min(max, Math.max(min, Math.round(Number(n)))) : fallback);
// The shells on this computer (Settings and the panel's New terminal): ids and names only; the
// page opens one by its id. WSL's distributions are asked once (they take a moment).
let wslDistros = null;
const shellsHere = async () => {
  if (process.platform === 'win32') wslDistros ??= localShell.listWslDistros();
  const list = localShell.listShells({ distros: process.platform === 'win32' ? await wslDistros : [] });
  // The Android app's Linux, once installed (phoneLinux.cjs): a shell like the others.
  const linux = linuxHere();
  if (linux.installed) list.push({ id: 'linux', label: linux.installed.label, kind: 'posix' });
  return list;
};

// ---- Linux on the phone (the Android app; electron/phoneLinux.cjs) ----
// PRoot is among the app's native libraries (scripts/android-linux.mjs); the system it runs is
// downloaded into the app's own folder when asked for. The page names a system from the list
// and nothing else: no address, file or program.
const phoneLinux = require('./phoneLinux.cjs');
const linuxBase = () => path.join(app.getPath('userData'), 'linux');
function linuxHere() {
  const dir = globalThis.__trackerAndroid?.config?.nativeLibDir ?? '';
  const proot = dir ? path.join(dir, 'libproot.so') : '';
  const loader = dir ? path.join(dir, 'libproot-loader.so') : '';
  const available = Boolean(proot && fs.existsSync(proot) && fs.existsSync(loader));
  return { available, proot, loader, installed: available ? phoneLinux.installed(linuxBase()) : null, arch: phoneLinux.archOf() };
}
function openLinuxShell({ cols, rows, cwd }) {
  const here = linuxHere();
  const cmd = phoneLinux.shellCommand(linuxBase(), { proot: here.proot, loader: here.loader, tmp: path.join(linuxBase(), '.proot-tmp'), cwd, hostEnv: localShell.shellEnv() });
  const proc = localShell.spawnPty(cmd.file, cmd.args, { name: 'xterm-256color', cols, rows, cwd: cmd.cwd, env: cmd.env });
  return localShell.ptyStream(proc, { shell: 'posix', profile: 'linux', label: cmd.info.label });
}
let linuxJob = null; // { controller }
ipcMain.handle('linux:status', guard(() => {
  const here = linuxHere();
  const offered = Object.values(phoneLinux.DISTROS)
    .filter((d) => d.files[here.arch])
    .map((d) => ({ id: d.id, label: d.label, version: d.version, download: d.files[here.arch].size }));
  const size = here.installed ? phoneLinux.treeSize(path.join(linuxBase(), here.installed.id)) : 0;
  return { available: here.available, installed: here.installed ? { ...here.installed, size } : null, offered, busy: Boolean(linuxJob) };
}));
ipcMain.handle('linux:install', guard(async (event, id) => {
  const here = linuxHere();
  if (!here.available) throw new Error('Linux comes with the Android app.');
  if (linuxJob) throw new Error('Linux is being installed already.');
  const distro = phoneLinux.DISTROS[String(id)];
  if (!distro) throw new Error('That Linux system is not offered.');
  const sender = event.sender;
  const controller = new AbortController();
  linuxJob = { controller };
  let last = 0;
  try {
    return await phoneLinux.install(linuxBase(), {
      id: distro.id,
      arch: here.arch,
      signal: controller.signal,
      onProgress: (p) => {
        const now = Date.now();
        if (now - last < 200 && p.done !== p.total) return;
        last = now;
        if (!sender.isDestroyed()) sender.send('linux:progress', p);
      },
    });
  } finally {
    linuxJob = null;
  }
}));
ipcMain.handle('linux:stop', guard(() => {
  linuxJob?.controller.abort();
  return true;
}));
ipcMain.handle('linux:remove', guard(async () => {
  if (linuxJob) throw new Error('Wait for the install to end, or stop it.');
  // Its terminals end first: their programs run from those files.
  for (const [id, t] of terminals) {
    if (t.stream.profile === 'linux') {
      t.stream.close();
      terminals.delete(id);
    }
  }
  return phoneLinux.remove(linuxBase());
}));
ipcMain.handle('term:shells', guard(async () => (await shellsHere()).map(({ id, label, kind }) => ({ id, label, kind }))));
// ---- Terminals as administrator (elevate.cjs adminTerminalOf) ----
// What the page types into a new terminal to elevate it, or that Windows opens an elevated window.
// Nothing runs here but `reg query` of Windows' sudo setting; programs are looked for in fixed places and on PATH.
function regSudoMode() {
  try {
    const out = require('node:child_process').execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'),
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Sudo', '/v', 'Enabled'], { windowsHide: true, timeout: 5000, encoding: 'utf8' });
    return elevate.sudoModeOf(out);
  } catch {
    return 0;
  }
}
function gsudoHere() {
  const dirs = (process.env.PATH ?? process.env.Path ?? '').split(';').filter(Boolean).map((d) => d.replace(/^"|"$/g, ''));
  const known = [
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'gsudo', 'Current'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'),
    process.env.ProgramData && path.join(process.env.ProgramData, 'chocolatey', 'bin'),
    path.join(os.homedir(), 'scoop', 'shims'),
  ].filter(Boolean);
  return [...dirs, ...known].some((d) => fs.existsSync(path.join(d, 'gsudo.exe')));
}
async function adminTerminalInfo(wanted = '') {
  if (process.platform === 'win32') {
    const hasSudo = fs.existsSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'sudo.exe'));
    const shells = await shellsHere();
    return elevate.adminTerminalOf({ platform: 'win32', hasSudo, sudoMode: hasSudo ? regSudoMode() : 0, gsudo: gsudoHere(), wanted: String(wanted ?? ''), shells });
  }
  const posixSudo = findSystemProgram('sudo') ? 'sudo' : findSystemProgram('doas') ? 'doas' : null;
  return elevate.adminTerminalOf({ platform: process.platform, posixSudo });
}
ipcMain.handle('term:admin', guard(async (_e, wanted) => adminTerminalInfo(wanted)));
ipcMain.handle('term:admin-window', guard(async (_e, dir) => {
  if (process.platform !== 'win32') throw new Error('An administrator’s window is for Windows.');
  if (dir && isRemote(dir)) throw new Error('Terminals on servers open in the editor.');
  const folder = dir ? checkDir(dir) : os.homedir();
  const info = await adminTerminalInfo('pwsh');
  const pwsh = info.shell === 'pwsh' ? (await shellsHere()).find((s) => s.id === 'pwsh')?.file ?? '' : '';
  return elevate.openAdminWindow({ dir: folder, run: elevate.spawnRun, systemRoot: process.env.SystemRoot, shellFile: pwsh });
}));
// ---- Settings per project: the nearest .tracker-editor.json above a file (projectSettings.cjs) ----
// Looked for up to the folder picked (only a file's own folder for a file opened alone), a Git
// repository's top or 6 up; on servers through their connection. What changes what runs (run
// commands, tasks, variables) reaches the page only once the person trusted the file as it is,
// in the native dialog of project:trust; the answers are kept in prefs.json (`projectTrust`, by
// path with the text's SHA-256), which prefs:set cannot touch. Languages are choices among the
// catalog's ways only: a project file never names a program.
const projectSettings = require('./projectSettings.cjs');
const projectCache = new Map(); // folder (as the page names it) → { at, info, text }
const projectCatalog = () => lsp.CATALOG.map((e) => ({ id: e.id, choices: (e.choices ?? []).map((c) => c.id) }));
async function loadProject(where, { fresh = false } = {}) {
  const remoteDir = isRemote(where) ? remoteFiles.parseUri(where) : null;
  const known = projectCache.get(where);
  if (!fresh && known && Date.now() - known.at < (remoteDir ? 10_000 : 2_000)) return known;
  const p = remoteDir ? path.posix : path;
  const uri = (d) => (remoteDir ? remoteFiles.toUri(remoteDir.id, d) : d);
  // A server not connected is not connected for this (a run, asking afresh, connects it anyway).
  if (remoteDir && !fresh && !remote.isConnected(remoteDir.id)) return known ?? { at: 0, info: { path: null, dir: null, root: where, settings: projectSettings.emptySettings(), held: null, trusted: false, declined: false, needsTrust: false, problems: [] }, text: null };
  const start = remoteDir ? remoteDir.path : where;
  const stop = remoteDir ? null : (allowedFolders.find((f) => folders.allowedBy([f], start)) ?? '');
  const list = async (d) => (remoteDir ? (await remote.list(uri(d))).map((e) => e.name) : fs.readdirSync(d));
  const found = await projectSettings.findProjectFile(start, { list, path: p, stop });
  let text = null;
  if (found.file) {
    try {
      const bytes = remoteDir ? await remote.readBytes(uri(found.file), projectSettings.MAX_BYTES) : fs.statSync(found.file).size <= projectSettings.MAX_BYTES ? fs.readFileSync(found.file) : null;
      text = bytes ? bytes.toString('utf8') : null;
    } catch {
      text = null;
    }
  }
  const join = (dir, rel) => (remoteDir ? remoteFiles.toUri(remoteDir.id, p.join(remoteFiles.parseUri(dir).path, rel)) : p.join(dir, rel));
  const info = found.file
    ? projectSettings.projectInfo(text, { path: uri(found.file), dir: uri(found.dir), root: uri(found.root), trust: prefs?.projectTrust, catalog: projectCatalog(), join })
    : { path: null, dir: null, root: uri(found.root), settings: projectSettings.emptySettings(), held: null, trusted: false, declined: false, needsTrust: false, problems: [] };
  const entry = { at: Date.now(), info, text };
  projectCache.set(where, entry);
  return entry;
}
// The project around a file (or a folder, `folder`), checked like the file itself.
async function projectFor(target, { folder = false, fresh = false } = {}) {
  if (isRemote(target)) {
    const { id, path: q } = remoteFiles.parseUri(target);
    return loadProject(remoteFiles.toUri(id, folder ? q : path.posix.dirname(q)), { fresh });
  }
  if (folder) checkDir(target);
  else checkFile(target);
  return loadProject(folder ? target : path.dirname(target), { fresh });
}
// A project file the page names (Trust, Stop trusting): one in a folder picked, or next to a file opened.
async function projectFileEntry(file) {
  const remoteFile = typeof file === 'string' && isRemote(file) ? remoteFiles.parseUri(file) : null;
  const base = typeof file !== 'string' ? '' : remoteFile ? path.posix.basename(remoteFile.path) : path.basename(file);
  if (base !== projectSettings.PROJECT_FILE) throw new Error('That is not a project settings file.');
  const where = remoteFile ? remoteFiles.toUri(remoteFile.id, path.posix.dirname(remoteFile.path)) : path.dirname(file);
  if (!remoteFile && !folders.allowedBy(allowedFolders, where) && ![...allowedFiles].some((f) => path.dirname(f) === where)) throw new Error('That folder was not opened here.');
  const entry = await loadProject(where, { fresh: true });
  if (entry.info.path !== file) throw new Error('That project settings file is not there any more.');
  return entry;
}
// What the page is told: never what waits for trust (only its names, in `held`).
const pageProject = ({ full, ...info }) => info;
ipcMain.handle('project:settings', guard(async (_e, target, opts = {}) => {
  if (typeof target !== 'string' || !target) return null;
  return pageProject((await projectFor(target, { folder: Boolean(opts?.folder), fresh: Boolean(opts?.fresh) })).info);
}));
// The person trusts a project file as it is now, or not, in a native dialog that names its
// folder and shows each command and variable it would use; a no is kept too (asked again when
// the file changes, or from Trust… in the page).
ipcMain.handle('project:trust', guard(async (event, file) => {
  const { info, text } = await projectFileEntry(file);
  if (info.broken || text === null) throw new Error(info.problems[0]?.message ?? 'The project settings file could not be read.');
  if (!info.needsTrust) return { trusted: true, nothing: true };
  const remoteDir = isRemote(info.dir) ? remoteFiles.parseUri(info.dir) : null;
  const shown = remoteDir ? `${remote.connections().find((c) => c.id === remoteDir.id)?.name ?? 'A server'}: ${remoteDir.path}` : info.dir;
  const name = (remoteDir ? remoteDir.path : info.dir).split(/[\\/]/).filter(Boolean).pop() || shown;
  const { response } = await dialogFor(event).showMessageBox({
    type: 'warning',
    buttons: ['Don’t allow', 'Allow it'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: 'Project settings',
    message: `Let the project “${name}” change what runs?`,
    detail: projectSettings.trustDetail(info.full, { folder: shown }),
  });
  const allow = response === 1;
  prefs.projectTrust = projectSettings.rememberTrust(prefs.projectTrust, info.path, projectSettings.trustHash(text), allow);
  writeJson('prefs.json', prefs);
  projectCache.clear();
  return { trusted: allow };
}));
// Stop trusting it: no question (trusting less needs none); kept as a no for the file as it is.
ipcMain.handle('project:untrust', guard(async (_e, file) => {
  const { info, text } = await projectFileEntry(file);
  if (text !== null) {
    prefs.projectTrust = projectSettings.rememberTrust(prefs.projectTrust, info.path, projectSettings.trustHash(text), false);
    writeJson('prefs.json', prefs);
  }
  projectCache.clear();
  return { trusted: false };
}));
// The tasks list: the project files (package.json, Makefile, pyproject.toml, composer.json) in
// each folder given and the folders above it, up to the folder picked (here) or a Git
// repository's top (both), at most 6 up; with the lock files next to each (which tool runs
// them). Here only inside folders picked; on servers through their connection. The page reads
// the tasks out of them (tasks.js).
const TASK_FILES = ['package.json', 'Makefile', 'makefile', 'GNUmakefile', 'pyproject.toml', 'composer.json'];
const LOCK_FILES = ['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'uv.lock', 'poetry.lock', 'pdm.lock'];
ipcMain.handle('tasks:files', guard(async (_e, dirs) => {
  const out = [];
  const projects = []; // the projects' settings (.tracker-editor.json), first
  const seen = new Set();
  for (const start of (Array.isArray(dirs) ? dirs : []).filter((d) => typeof d === 'string').slice(0, 12)) {
    const remoteDir = isRemote(start) ? remoteFiles.parseUri(start) : null;
    const p = remoteDir ? path.posix : path;
    let dir = remoteDir ? remoteDir.path : start;
    let stop = '';
    if (!remoteDir) {
      try {
        checkDir(dir);
      } catch {
        continue;
      }
      stop = allowedFolders.find((f) => folders.allowedBy([f], dir)) ?? '';
    }
    // The tasks of the project's settings: only once the file is trusted (else their names, to say so).
    try {
      const { info } = await loadProject(start);
      if (info.path && !projects.some((x) => x.project.path === info.path)) projects.push({ dir: info.dir, name: projectSettings.PROJECT_FILE, project: { path: info.path, tasks: info.settings.tasks, held: info.held?.tasks ?? [], trusted: info.trusted } });
    } catch {
      // unreadable: left out
    }
    for (let up = 0; up < 6; up++) {
      const where = remoteDir ? remoteFiles.toUri(remoteDir.id, dir) : dir;
      if (seen.has(where)) break;
      seen.add(where);
      let names = [];
      try {
        names = remoteDir ? (await remote.list(where)).map((e) => e.name) : fs.readdirSync(dir);
      } catch {
        break;
      }
      const siblings = names.filter((n) => LOCK_FILES.includes(n));
      for (const name of TASK_FILES.filter((n) => names.includes(n))) {
        try {
          const file = remoteDir ? remoteFiles.toUri(remoteDir.id, p.join(dir, name)) : path.join(dir, name);
          const bytes = remoteDir ? await remote.readBytes(file, 1024 * 1024) : fs.statSync(file).size <= 1024 * 1024 ? fs.readFileSync(file) : null;
          if (bytes) out.push({ dir: where, name, text: bytes.toString('utf8'), siblings });
        } catch {
          // unreadable: left out
        }
      }
      const parent = p.dirname(dir);
      // The top of a repository, the folder picked, or the root: no further.
      if (names.includes('.git') || parent === dir || (!remoteDir && (!stop || path.resolve(dir) === path.resolve(stop)))) break;
      dir = parent;
    }
  }
  return [...projects, ...out];
}));
// ---- Running tests: the project around a test file, and where a run writes its report ----
const testProject = require('./testProject.cjs');
const testReports = new Map(); // id → { path } here, or { uri } on a server
const TEST_REPORTS = path.join(os.tmpdir(), 'tracker-editor-tests');
// Reports left by runs that never finished, a day old: gone.
setTimeout(() => {
  try {
    for (const name of fs.readdirSync(TEST_REPORTS)) {
      const p = path.join(TEST_REPORTS, name);
      if (Date.now() - fs.statSync(p).mtimeMs > 86_400_000) fs.rmSync(p, { force: true });
    }
  } catch {
    // none yet
  }
}, 30_000).unref?.();
ipcMain.handle('tests:project', guard(async (_e, file) => {
  if (typeof file !== 'string') return [];
  if (isRemote(file)) {
    const { id, path: p } = remoteFiles.parseUri(file);
    const dirs = await testProject.projectAround(path.posix.dirname(p), {
      list: async (d) => (await remote.list(remoteFiles.toUri(id, d))).map((e) => e.name),
      read: (f) => remote.readBytes(remoteFiles.toUri(id, f), testProject.MAX_READ),
      join: path.posix.join,
      dirname: path.posix.dirname,
    });
    return dirs.map((d) => ({ ...d, dir: remoteFiles.toUri(id, d.dir) }));
  }
  checkFile(file);
  const stop = allowedFolders.find((f) => folders.allowedBy([f], file)) ?? '';
  return testProject.projectAround(path.dirname(file), {
    list: (d) => fs.readdirSync(d),
    read: (f) => (fs.statSync(f).size <= testProject.MAX_READ ? fs.readFileSync(f) : null),
    join: path.join,
    dirname: path.dirname,
    stop: stop ? path.resolve(stop) : '',
  });
}));
// The page asks where a run may write its report; the main process names the file (a temporary
// one, here or on the server), so the page never names a path to read back.
ipcMain.handle('tests:prepare', guard(async (_e, file, ext) => {
  const id = crypto.randomBytes(8).toString('hex');
  const suffix = ['.xml', '.json', '.tap', '.trx'].includes(ext) ? ext : '.txt';
  if (typeof file === 'string' && isRemote(file)) {
    const conn = remoteFiles.parseUri(file).id;
    const p = `/tmp/tracker-editor-test-${id}${suffix}`;
    testReports.set(id, { uri: remoteFiles.toUri(conn, p) });
    return { id, report: p };
  }
  fs.mkdirSync(TEST_REPORTS, { recursive: true });
  const p = path.join(TEST_REPORTS, `${id}${suffix}`);
  testReports.set(id, { path: p });
  return { id, report: p };
}));
// The report a run wrote (null: none), then removed.
ipcMain.handle('tests:report', guard(async (_e, id) => {
  const r = testReports.get(String(id));
  if (!r) return null;
  testReports.delete(String(id));
  try {
    if (r.uri) {
      const bytes = await remote.readBytes(r.uri, 16 * 1024 * 1024);
      await remote.remove([r.uri]).catch(() => {});
      return bytes ? bytes.toString('utf8') : null;
    }
    if (fs.statSync(r.path).size > 16 * 1024 * 1024) return null;
    const text = fs.readFileSync(r.path, 'utf8');
    fs.rmSync(r.path, { force: true });
    return text;
  } catch {
    return null;
  }
}));
// A kept terminal's tmux session on an SSH server ended (its × in the panel): remote.cjs checks the name.
ipcMain.handle('term:end-kept', guard(async (_event, connId, keep) => remote.endKeptShell(String(connId), String(keep ?? '').slice(0, 40))));
ipcMain.handle('term:open', guard(async (event, connId, opts = {}) => {
  const cols = clampInt(opts.cols, 20, 500, 100);
  const rows = clampInt(opts.rows, 5, 200, 24);
  const cwd = typeof opts.cwd === 'string' ? opts.cwd : '';
  // This computer's: the shell named (an id from term:shells), started so it says its folder.
  const shell = typeof opts.shell === 'string' ? opts.shell.slice(0, 80) : '';
  const stream =
    connId === 'local' && shell === 'linux' && linuxHere().installed
      ? openLinuxShell({ cols, rows, cwd })
      : connId === 'local'
      ? localShell.openLocalShell({ cols, rows, cwd, shell, hooksDir: path.join(app.getPath('userData'), 'shell-integration'), distros: process.platform === 'win32' && wslDistros ? await wslDistros : [], env: cliTerminalEnv() })
      : await remote.openShell(String(connId), { cols, rows, cwd, keep: typeof opts.keep === 'string' ? opts.keep.slice(0, 40) : '' });
  const id = crypto.randomBytes(6).toString('hex');
  const sender = event.sender;
  const info = { shell: stream.shell ?? 'posix', profile: stream.profile ?? '', label: stream.label ?? '', distro: stream.distro ?? '', integrated: Boolean(stream.integrated), nonce: stream.nonce ?? '' };
  // Every page showing it gets its output (this window, a phone using this computer); the last
  // output is kept so a page that joins later sees what came before.
  const t = { id, stream, owner: sender, viewers: new Set([sender]), sizes: new Map([[sender, { cols, rows }]]), active: sender, size: { cols, rows }, history: '', connId: String(connId), cwd, name: '', opened: Date.now(), info, ended: false };
  const decoder = new StringDecoder('utf8');
  let pending = '';
  let timer = null;
  let code = null;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (!pending) return;
    for (const v of t.viewers) if (!v.isDestroyed()) v.send('term:data', { id, data: pending });
    t.history += pending;
    if (t.history.length > 2 * TERMINAL_HISTORY) t.history = t.history.slice(-TERMINAL_HISTORY);
    pending = '';
  };
  const push = (chunk) => {
    pending += decoder.write(chunk);
    if (pending.length > 65536) flush();
    else timer ??= setTimeout(flush, 8);
  };
  stream.on('data', push);
  stream.stderr?.on('data', push);
  stream.on('exit', (exitCode) => (code = exitCode));
  stream.on('close', () => {
    pending += decoder.end();
    flush();
    t.ended = true;
    terminals.delete(id);
    for (const v of t.viewers) if (!v.isDestroyed()) v.send('term:exit', { id, code });
  });
  terminals.set(id, t);
  watchTerminalPage(sender);
  keepFewUnwatched();
  return { id, ...info };
}));
// The last output a terminal keeps for a page that joins it later.
const TERMINAL_HISTORY = 256 * 1024;
// Terminals no page shows (a phone's, after it went away) keep running for it to come back; the
// oldest go beyond this many.
const MAX_UNWATCHED = 12;
function keepFewUnwatched() {
  const alone = [...terminals.values()].filter((t) => !t.viewers.size).sort((a, b) => a.opened - b.opened);
  for (const t of alone.slice(0, Math.max(0, alone.length - MAX_UNWATCHED))) t.stream.close();
}
/** The terminal's size: that of the page typed in last (as tmux's "latest"). */
function applyTerminalSize(t, viewer = t.active) {
  const z = t.sizes.get(viewer);
  if (!z || (z.cols === t.size.cols && z.rows === t.size.rows)) return;
  t.size = z;
  t.stream.setWindow(z.rows, z.cols, 0, 0);
}
function leaveTerminal(t, sender) {
  if (!t.viewers.delete(sender)) return;
  t.sizes.delete(sender);
  if (t.active === sender) t.active = [...t.viewers][0] ?? null;
  if (t.active) applyTerminalSize(t);
}
// A page reloaded or closed (once per page, not once per shell). This window's own shells end
// with it, as always, unless a phone is in one now; a phone's keep running for it to come back to.
const terminalPages = new WeakSet();
function watchTerminalPage(sender) {
  if (terminalPages.has(sender)) return;
  terminalPages.add(sender);
  const gone = () => {
    for (const t of [...terminals.values()]) {
      if (!t.viewers.has(sender)) continue;
      leaveTerminal(t, sender);
      if (t.owner === sender && !remoteHost?.isRemote(sender) && !t.viewers.size) t.stream.close();
    }
    keepFewUnwatched();
  };
  sender.on('did-navigate', gone);
  sender.once('destroyed', gone);
}
// Keys from a page showing it; the size follows the page typed in.
ipcMain.on('term:input', (event, id, data) => {
  if (!fromApp(event) || typeof data !== 'string') return;
  const t = terminals.get(id);
  if (!t || !t.viewers.has(event.sender)) return;
  if (t.active !== event.sender) {
    t.active = event.sender;
    applyTerminalSize(t);
  }
  t.stream.write(data);
});
ipcMain.handle('term:resize', guard((event, id, cols, rows) => {
  const t = terminals.get(id);
  if (!t || !t.viewers.has(event.sender)) return false;
  t.sizes.set(event.sender, { cols: clampInt(cols, 20, 500, 100), rows: clampInt(rows, 5, 200, 24) });
  if (t.active === event.sender || t.viewers.size === 1) applyTerminalSize(t, event.sender);
  return true;
}));
ipcMain.handle('term:close', guard((event, id) => {
  const t = terminals.get(id);
  if (t?.viewers.has(event.sender)) t.stream.close();
  return true;
}));
// The terminals running on this computer, for a page to join (Terminals → On this computer).
ipcMain.handle('term:list', guard((event) =>
  [...terminals.values()]
    .filter((t) => !t.ended)
    .map((t) => ({
      id: t.id,
      connId: t.connId,
      label: t.info.label,
      shell: t.info.shell,
      name: t.name,
      cwd: t.cwd,
      opened: t.opened,
      here: t.viewers.has(event.sender),
      watchers: t.viewers.size,
      by: remoteHost?.isRemote(t.owner) ? t.owner.deviceName || 'another device' : 'this computer',
    }))
));
ipcMain.handle('term:attach', guard((event, id) => {
  const t = terminals.get(String(id));
  if (!t || t.ended) throw new Error('That terminal has ended.');
  t.viewers.add(event.sender);
  watchTerminalPage(event.sender);
  // What came before, from a line's start.
  let history = t.history.slice(-TERMINAL_HISTORY);
  const cut = history.length === TERMINAL_HISTORY ? history.indexOf('\n') : -1;
  if (cut >= 0) history = history.slice(cut + 1);
  return { id: t.id, ...t.info, connId: t.connId, history, cols: t.size.cols, rows: t.size.rows, name: t.name, cwd: t.cwd };
}));
// A page stops showing it; it keeps running (unless nothing shows it and it was this window's).
ipcMain.handle('term:detach', guard((event, id) => {
  const t = terminals.get(String(id));
  if (t) leaveTerminal(t, event.sender);
  return true;
}));
// What a page calls a terminal and the folder its shell is in, for the other pages' lists.
ipcMain.handle('term:describe', guard((event, id, { name, cwd } = {}) => {
  const t = terminals.get(String(id));
  if (!t || !t.viewers.has(event.sender)) return false;
  if (typeof name === 'string') t.name = name.slice(0, 60);
  if (typeof cwd === 'string' && cwd.length < 1000) t.cwd = cwd;
  return true;
}));
// While a terminal has the keys, the menu's shortcuts (Ctrl+W, Ctrl+N…) go to the shell.
ipcMain.handle('term:keys', guard((event, own) => {
  event.sender.setIgnoreMenuShortcuts(Boolean(own));
  return true;
}));

// ---- Language servers (lsp.cjs) ------------------------------------------------
// For files on this computer inside what the person opened, files on SSH servers (the server
// runs there) and synced files (single files under the notes folder): the page names the
// file, and lsp.cjs picks the server from its catalog (found on PATH or in the project). A
// page reloaded or closed stops its servers.
const lsp = require('./lsp.cjs');
const localStore = require('./localStore.cjs');

// ---- The data on this computer ("on this computer" mode, localStore.cjs) ----
// A folder Tracker uses too (Documents/Tracker data unless both were told
// another), made only once the page uses it (GitHub users never get one).
let dataStoreCache = null;
const dataStore = () => (dataStoreCache ??= localStore.createLocalStore(localStore.dataDir({ appData: app.getPath('appData'), documents: app.getPath('documents') })));
const dataSeen = new Map(); // branch head → its value this app wrote, or last told the page about
let stopDataWatch = null;
ipcMain.handle('data:get', guard((_e, key) => dataStore().get(key)));
ipcMain.handle('data:put', guard((_e, key, value) => dataStore().put(key, value)));
ipcMain.handle('data:cas', guard(async (_e, key, expected, value) => {
  const done = await dataStore().cas(key, expected, value);
  if (done && key.startsWith('ref/')) dataSeen.set(key, value);
  return done;
}));
ipcMain.handle('data:del', guard((_e, key) => dataStore().del(key)));
ipcMain.handle('data:list', guard((_e, prefix) => dataStore().list(prefix)));
ipcMain.handle('data:info', guard(() => ({ dir: dataStore().dir })));
ipcMain.handle('data:show', guard(() => shell.openPath(dataStore().dir)));
// The page in local mode: tell it when Tracker changed the data (it syncs at once).
ipcMain.on('data:watch', (event) => {
  if (!fromApp(event) || stopDataWatch) return;
  try {
    stopDataWatch = localStore.watchRefs(
      dataStore().dir,
      () => mainWindow?.webContents.send('data:changed'),
      (key, value) => {
        if (dataSeen.get(key) === value) return true;
        dataSeen.set(key, value);
        return false;
      },
    );
  } catch (err) {
    console.warn('Cannot watch the data folder', err);
  }
});
const lspHost = lsp.createLspHost({
  send: (sender, channel, payload) => {
    if (!sender.isDestroyed()) sender.send(channel, payload);
  },
  // The person's own servers (prefs.json) come before the catalog's.
  catalog: () => [...(prefs?.lspCustom ?? []).map(lsp.customEntry), ...lsp.CATALOG],
  // Files on SSH servers: their server is looked for and runs there, over the same connection.
  remote: {
    run: (id, script) => remote.run(id, script),
    exec: (id, command) => remote.exec(id, command),
    label: (id) => remote.connections().find((c) => c.id === id)?.name ?? 'the server',
    connected: (id) => remote.isConnected(id),
  },
});
const lspPages = new WeakSet();
function lspSender(sender) {
  if (!lspPages.has(sender)) {
    lspPages.add(sender);
    sender.on('did-navigate', () => lspHost.stopAll(sender));
    sender.once('destroyed', () => lspHost.stopAll(sender));
  }
  return sender;
}
ipcMain.handle('lsp:start', guard(async (event, file, opts = {}) => {
  if (typeof file !== 'string') return { none: true };
  // `languages`: Settings' languages turned off and servers chosen (entry ids; lsp.cjs checks
  // them), with the project's settings over them (a language off, one of its servers).
  const languages = projectSettings.withProjectLanguages(opts?.languages, (await projectFor(file).catch(() => null))?.info.settings.languages);
  if (isRemote(file)) {
    // On a server: the project search stops at the folder the page shows there, else at home.
    const { id, path: where } = remoteFiles.parseUri(file);
    const shown = typeof opts?.stop === 'string' && isRemote(opts.stop) ? remoteFiles.parseUri(opts.stop) : null;
    return lspHost.start(lspSender(event.sender), where, { remote: id, stop: shown?.id === id ? shown.path : '', languages });
  }
  checkFile(file);
  // The project folder is looked for up to the folder the person picked, not above it.
  const stop = allowedFolders.find((f) => folders.allowedBy([f], file)) ?? '';
  return lspHost.start(lspSender(event.sender), file, { stop, languages });
}));
// A synced file or tracker document (`key`, the tab's): a file that exists only in the editor,
// named `name`, in a folder of its own under the notes folder (empty folders: the servers look
// around a file). The page gets the path the server knows it by.
const lspNotesDir = () => path.join(app.getPath('userData'), 'lsp-notes');
let lspNotesTidied = false;
ipcMain.handle('lsp:start-note', guard(async (event, key, name, opts = {}) => {
  if (typeof key !== 'string' || typeof name !== 'string' || !key || key.length > 1000) return { none: true };
  const root = lspNotesDir();
  // What earlier runs left (empty folders only) goes first.
  if (!lspNotesTidied) {
    lspNotesTidied = true;
    fs.rmSync(root, { recursive: true, force: true });
  }
  const safe = name.replace(/[<>:"|?*\\/\u0000-\u001f]/g, '_').replace(/^\.+$/, '_').slice(-120) || 'note';
  const dir = path.join(root, crypto.createHash('sha1').update(key).digest('hex').slice(0, 12));
  const file = path.join(dir, safe);
  const { off } = lsp.cleanLanguages(opts?.languages);
  if (!lsp.catalogFor(file, [...(prefs?.lspCustom ?? []).map(lsp.customEntry), ...lsp.CATALOG].filter((e) => !off.includes(e.id)))) return { none: true };
  fs.mkdirSync(dir, { recursive: true });
  const info = await lspHost.start(lspSender(event.sender), file, { note: true, root, languages: opts?.languages });
  return info.id ? { ...info, path: file } : info;
}));
ipcMain.on('lsp:send', (event, id, message) => {
  if (fromApp(event)) lspHost.write(id, message, event.sender);
});
ipcMain.handle('lsp:stop', guard((event, id) => lspHost.stop(id, '', event.sender)));
ipcMain.handle('lsp:restart', guard((event, id) => lspHost.restart(id, event.sender)));
ipcMain.handle('lsp:list', guard((event) => lspHost.list(event.sender)));
// The server said it takes workspace folders as they change: other projects may share it.
ipcMain.handle('lsp:multi-root', guard((event, id, can) => lspHost.multiRoot(id, event.sender, can !== false)));
// Settings → Language servers: one row per language (the person's own servers first).
ipcMain.handle('lsp:catalog', guard(() => lsp.catalogRows([...(prefs?.lspCustom ?? []).map(lsp.customEntry), ...lsp.CATALOG])));
// A language's settings changed: its servers stop (they start again, as now set, with the next file).
ipcMain.handle('lsp:stop-entry', guard((event, entryId) => {
  if (typeof entryId === 'string') lspHost.stopEntry(entryId, '', event.sender);
  return true;
}));
// Servers the person adds (Settings → Language servers). The page describes one; this process
// finds the program, asks in a native dialog naming exactly what will run, and only then keeps
// it (prefs.json, with the program's full path, so a different one found later never runs).
ipcMain.handle('lsp:custom-list', guard(() => prefs.lspCustom));
ipcMain.handle('lsp:custom-save', guard(async (event, def) => {
  const clean = lsp.cleanCustom(def);
  const program = path.isAbsolute(clean.command) ? clean.command : lsp.searchPath(clean.command, { env: lsp.searchEnv(process.env, await lsp.shellPath()) });
  let isProgram = false;
  try {
    isProgram = Boolean(program) && fs.statSync(program).isFile();
  } catch {
    // missing
  }
  if (!isProgram) throw new Error(`${clean.command} was not found${path.isAbsolute(clean.command) ? '' : ' on this computer (PATH)'}. Give its full path.`);
  const editing = prefs.lspCustom.find((c) => c.id === def?.id);
  const others = prefs.lspCustom.filter((c) => c !== editing);
  let id = editing?.id ?? clean.id;
  for (let n = 2; !editing && others.some((c) => c.id === id); n++) id = `${clean.id}-${n}`;
  const { response } = await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender) ?? mainWindow, {
    type: 'warning',
    buttons: ['Cancel', 'Allow it'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: 'Language server',
    message: `Run ${path.basename(program)} as the language server for ${clean.exts.join(', ')} files?`,
    detail: `${[program, ...clean.args].join(' ')}\n\nTinta will start it whenever you open one of these files from Folders. It runs as you and can read and change your files, like any program you run: allow only one you trust.`,
  });
  if (response !== 1) return { cancelled: true, list: prefs.lspCustom };
  const saved = { ...clean, id, command: program };
  prefs.lspCustom = editing ? prefs.lspCustom.map((c) => (c === editing ? saved : c)) : [...prefs.lspCustom, saved];
  writeJson('prefs.json', prefs);
  lspHost.stopEntry(`custom:${id}`, `${clean.label} changed: it starts again with the next file.`);
  return { list: prefs.lspCustom };
}));
ipcMain.handle('lsp:custom-remove', guard((_e, id) => {
  const gone = prefs.lspCustom.find((c) => c.id === id);
  if (!gone) return prefs.lspCustom;
  prefs.lspCustom = prefs.lspCustom.filter((c) => c !== gone);
  writeJson('prefs.json', prefs);
  lspHost.stopEntry(`custom:${id}`, `${gone.label} was removed.`);
  return prefs.lspCustom;
}));
app.on('before-quit', () => lspHost.stopAll());

// ---- Debugging (dap.cjs) -------------------------------------------------------------
// For files on this computer inside what the person opened: the page names the file, and
// dap.cjs picks the adapter (debugpy, js-debug), finds what runs it and makes the launch
// configuration (a launch the page sends is filled in there). A page reloaded or closed ends
// its sessions. While one runs, F11 is the page's (Step into), not the View menu's.
const dap = require('./dap.cjs');
const dapHost = dap.createDapHost({
  send: (sender, channel, payload) => {
    if (!sender.isDestroyed()) sender.send(channel, payload);
  },
  debuggersDir: path.join(app.getPath('userData'), 'debuggers'),
});
const dapPages = new WeakSet();
function dapSender(sender) {
  if (!dapPages.has(sender)) {
    dapPages.add(sender);
    const gone = () => {
      dapHost.stopAll(sender);
      if (debugging) {
        debugging = false;
        buildMenu();
      }
    };
    sender.on('did-navigate', gone);
    sender.once('destroyed', gone);
  }
  return sender;
}
ipcMain.handle('dap:start', guard(async (event, file, opts = {}) => {
  if (typeof file !== 'string' || isRemote(file)) return { none: 'Debugging works for files on this computer (open them from Folders).' };
  checkFile(file);
  // The project (and its .venv) is looked for up to the folder the person picked, not above it.
  const stop = allowedFolders.find((f) => folders.allowedBy([f], file)) ?? '';
  return dapHost.start(dapSender(event.sender), file, { stop, test: opts?.test ?? null });
}));
ipcMain.handle('dap:child', guard((event, parentId, seq) => dapHost.child(event.sender, Number(parentId), Number(seq))));
ipcMain.on('dap:send', (event, id, message) => {
  if (fromApp(event)) dapHost.write(Number(id), message, event.sender);
});
ipcMain.handle('dap:stop', guard((event, id) => dapHost.stop(Number(id), event.sender)));
// The keys in effect (the page's keys.js: a preset's, the person's changes): command id → an
// accelerator, '' for none. The menu shows them, and registers the ones it registers by default.
let menuKeys = {};
const ACCELERATOR = /^[A-Za-z0-9+`\\=,./;'[\]-]{1,48}$/;
ipcMain.on('menu:keys', (event, keys) => {
  if (!fromApp(event) || !keys || typeof keys !== 'object' || Array.isArray(keys)) return;
  const clean = {};
  for (const [id, acc] of Object.entries(keys).slice(0, 500)) {
    if (/^[\w-]{1,48}$/.test(id) && typeof acc === 'string' && (acc === '' || ACCELERATOR.test(acc))) clean[id] = acc;
  }
  if (JSON.stringify(clean) === JSON.stringify(menuKeys)) return;
  menuKeys = clean;
  buildMenu();
});
let debugging = false;
ipcMain.on('debug:active', (event, on) => {
  if (!fromApp(event) || Boolean(on) === debugging) return;
  debugging = Boolean(on);
  buildMenu();
});
app.on('before-quit', () => dapHost.stopAll());
// What did not end by then does not outlive the app.
app.on('will-quit', () => dapHost.killAll());

// A file on a server is checked now and then while the server is connected (never
// connecting by itself), and 'disk:changed' says when it changed there.
const remoteWatches = new Map(); // remote:// path → { timer, last, busy }
function watchRemote(sender, uri, on) {
  const existing = remoteWatches.get(uri);
  if (!on) {
    if (existing) clearInterval(existing.timer);
    remoteWatches.delete(uri);
    return true;
  }
  if (existing) return true;
  const { id } = remoteFiles.parseUri(uri);
  const entry = { last: null, busy: false };
  entry.timer = setInterval(async () => {
    if (entry.busy || sender.isDestroyed() || !remote.isConnected(id)) return;
    entry.busy = true;
    try {
      const st = await remote.stat(uri);
      const now = st ? `${st.mtimeMs}:${st.size}` : 'gone';
      // The first look is reported too: the page compares it with what it read (a change may have come in between).
      if (now !== entry.last) sender.send('disk:changed', { path: uri, mtimeMs: st?.mtimeMs ?? 0, size: st?.size ?? 0, exists: Boolean(st) });
      entry.last = now;
    } catch {
      // unreachable for now: tried again on the next round
    } finally {
      entry.busy = false;
    }
  }, 3000);
  remoteWatches.set(uri, entry);
  sender.once('destroyed', () => clearInterval(entry.timer));
  return true;
}

ipcMain.handle('disk:open', guard(async (event, opts = {}) => {
  const title = typeof opts?.title === 'string' && opts.title.trim() ? opts.title.trim().slice(0, 80) : 'Open a file to edit in place';
  const { canceled, filePaths } = await dialogFor(event).showOpenDialog({ title, properties: opts?.single ? ['openFile'] : ['openFile', 'multiSelections'] });
  if (canceled) return [];
  const out = [];
  for (const file of filePaths) {
    try {
      out.push(disk.readTextFile(file));
      allowFile(file);
    } catch (err) {
      out.push({ path: file, name: path.basename(file), error: err.message });
    }
  }
  return out;
}));

ipcMain.handle('disk:read', guard((_e, file) => (isRemote(file) ? remote.read(file) : disk.readTextFile(checkFile(file)))));
// A document's bytes (a PDF, an e-book, a Word file…) for the page to show it.
const MAX_DOCUMENT = 200 * 1024 * 1024;
ipcMain.handle('disk:read-bytes', guard(async (_e, file) => {
  if (isRemote(file)) return remote.readBytes(file, MAX_DOCUMENT / 2);
  checkFile(file);
  if (fs.statSync(file).size > MAX_DOCUMENT) throw new Error(`${path.basename(file)} is larger than 200 MB.`);
  return fs.readFileSync(file);
}));
// What the .editorconfig files above a file give it: { indent: { tabs, size } | null, eol } or
// null: its folder's and the ones above (on a server, the nearest few), up to one with root =
// true. The page gets only that, never their text. The file need not exist yet (a new one).
ipcMain.handle('disk:editorconfig', guard(async (_e, file) => {
  const configs = [];
  const isRoot = (text) => /^\s*root\s*=\s*true\s*$/im.test(text.split(/^\s*\[/m)[0]);
  let target;
  if (isRemote(file)) {
    const { id, path: p } = remoteFiles.parseUri(file);
    target = p;
    let dir = path.posix.dirname(p);
    for (let i = 0; i < 8; i++) {
      try {
        const text = (await remote.readBytes(remoteFiles.toUri(id, path.posix.join(dir, '.editorconfig')), 65536)).toString('utf8');
        configs.push({ text, dir: dir.replace(/\/$/, '') });
        if (isRoot(text)) break;
      } catch {
        // none here
      }
      const up = path.posix.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  } else {
    target = checkFile(file).replace(/\\/g, '/');
    let dir = path.dirname(checkFile(file));
    for (let i = 0; i < 40; i++) {
      try {
        const text = fs.readFileSync(path.join(dir, '.editorconfig'), 'utf8').slice(0, 65536);
        configs.push({ text, dir: dir.replace(/\\/g, '/').replace(/\/$/, '') });
        if (isRoot(text)) break;
      } catch {
        // none here
      }
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  if (!configs.length) return null;
  const { indent } = await loadAppModules();
  return indent.editorConfigFor(configs, target);
}));
ipcMain.handle('disk:read-appended', guard((_e, file, offset, opts) =>
  isRemote(file) ? remote.readAppended(file, Number(offset) || 0, opts) : disk.readAppended(checkFile(file), Number(offset) || 0, opts),
));
ipcMain.handle('disk:write', guard((_e, file, text, opts) => {
  if (typeof text !== 'string') throw new Error('Nothing to save');
  if (isRemote(file)) return remote.write(file, text, opts ?? {});
  const target = checkFile(file);
  let saved;
  try {
    saved = disk.writeTextFile(target, text, opts ?? {});
  } catch (err) {
    // Not allowed to write it: the page offers Save as administrator (disk:write-elevated).
    if (elevate.isDenied(err)) return deniedWrite(target);
    throw err;
  }
  // Pages served from its folder reload (Run's browser page, the preview with its scripts).
  if (!saved.conflict) previewHost?.changed(file);
  return saved;
}));

// ---- Saving as administrator (electron/elevate.cjs) ----
// pkexec only from the system's own folders, never from PATH.
const findSystemProgram = (name) => ['/usr/bin', '/bin', '/usr/local/bin'].map((d) => path.join(d, name)).find((p) => fs.existsSync(p)) ?? null;
const elevationHere = () => elevate.elevationOf({ platform: process.platform, findProgram: findSystemProgram });
function deniedWrite(target) {
  let readOnly = false;
  try {
    // Windows' read-only attribute: no write bit. An administrator cannot write it either.
    readOnly = process.platform === 'win32' && fs.existsSync(target) && !(fs.statSync(target).mode & 0o200);
  } catch {
    // as denied
  }
  const how = readOnly ? null : elevationHere();
  return { denied: true, readOnly, elevate: how, words: elevate.elevationWords(how) };
}
// The same checks as disk:write (the file allowed, unchanged since it was read), then the system's question.
ipcMain.handle('disk:write-elevated', guard(async (_e, file, text, opts = {}) => {
  if (typeof text !== 'string') throw new Error('Nothing to save');
  if (isRemote(file)) throw new Error('Files on servers are saved as the user you connect as.');
  const target = checkFile(file);
  const { eol, bom, encoding, eols, expectedMtime, force = false } = opts ?? {};
  if (!force && expectedMtime && fs.existsSync(target)) {
    const now = fs.statSync(target).mtimeMs;
    if (Math.abs(now - expectedMtime) > 1) return { conflict: true, mtimeMs: now };
  }
  const bytes = disk.encode(text, { eol, bom, encoding, eols });
  const done = await elevate.writeElevated({
    platform: process.platform, file: target, bytes, run: elevate.spawnRun, fs, tmpdir: app.getPath('temp'),
    findProgram: findSystemProgram, systemRoot: process.env.SystemRoot, name: path.basename(target),
  });
  if (!done.ok) return done;
  previewHost?.changed(file);
  try {
    const stat = fs.statSync(target);
    return { mtimeMs: stat.mtimeMs, size: stat.size, elevated: true };
  } catch {
    return { mtimeMs: Date.now(), size: bytes.length, elevated: true };
  }
}));
// Bytes made by the page (a draw.io diagram's PNG export, ui/diagramView.js) into a file allowed as
// disk:write's are: a new one (refused when one is there) or, with `replace`, over it.
const MAX_BYTES_WRITE = 200 * 1024 * 1024;
ipcMain.handle('disk:write-bytes', guard((_e, file, bytes, { replace = false } = {}) => {
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error('Nothing to save');
  if (bytes.length > MAX_BYTES_WRITE) throw new Error('That is too large to save.');
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  if (isRemote(file)) return remote.writeBytes(file, data, { replace: Boolean(replace) });
  const target = checkFile(file);
  fs.writeFileSync(target, data, { flag: replace ? 'w' : 'wx' });
  previewHost?.changed(target);
  const stat = fs.statSync(target);
  return { mtimeMs: stat.mtimeMs, size: stat.size };
}));
ipcMain.handle('disk:stat', guard((_e, file) => {
  // A server that cannot be reached throws, so the page can tell it from a missing file.
  if (isRemote(file)) return remote.stat(file);
  try {
    const stat = fs.statSync(checkFile(file));
    return { mtimeMs: stat.mtimeMs, size: stat.size };
  } catch {
    return null;
  }
}));
ipcMain.handle('disk:watch', guard((event, file, on = true) => {
  if (isRemote(file)) return watchRemote(event.sender, file, on);
  checkFile(file);
  if (!on) {
    if (watched.has(file)) fs.unwatchFile(file, watched.get(file));
    watched.delete(file);
    return true;
  }
  if (watched.has(file)) return true;
  const sender = event.sender;
  // Polling works for network shares too, where change events do not arrive.
  const listener = (curr, prev) => {
    if (curr.mtimeMs === prev.mtimeMs && curr.size === prev.size) return;
    if (!sender.isDestroyed()) sender.send('disk:changed', { path: file, mtimeMs: curr.mtimeMs, size: curr.size, exists: curr.mtimeMs > 0 });
  };
  fs.watchFile(file, { interval: 1000 }, listener);
  watched.set(file, listener);
  return true;
}));
ipcMain.handle('disk:show', guard((_e, file) => {
  if (isRemote(file)) throw new Error('That file is on a server.');
  shell.showItemInFolder(checkFile(file));
}));

// ---- Folders: browse and open files inside folders picked in the dialog ------

ipcMain.handle('folder:pick', guard(async (event, defaultPath) => {
  const { canceled, filePaths } = await dialogFor(event).showOpenDialog({
    title: 'Open a folder',
    defaultPath: typeof defaultPath === 'string' && defaultPath ? defaultPath : undefined,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled || !filePaths[0]) return null;
  const picked = filePaths[0];
  if (!allowedFolders.includes(picked)) {
    allowedFolders.push(picked);
    saveFolders();
  }
  return picked;
}));
ipcMain.handle('folder:roots', guard(() => allowedFolders.filter((f) => fs.existsSync(f))));
// The folder of a file open here, for the folders view: one not inside a folder picked
// already is added only after the person says so in a native dialog naming it.
ipcMain.handle('folder:allow-parent', guard(async (event, file) => {
  const dir = path.dirname(checkFile(file));
  if (folders.allowedBy(allowedFolders, dir)) return { dir };
  const { response } = await dialogFor(event).showMessageBox({
    type: 'question',
    buttons: ['Cancel', 'Show it'],
    defaultId: 1,
    cancelId: 0,
    noLink: true,
    title: 'Show a folder',
    message: `Show the folder ${path.basename(dir) || dir} in Folders?`,
    detail: `${dir}\n\nTinta will be able to open and change the files in it, as with a folder you pick.`,
  });
  if (response !== 1) return { cancelled: true };
  if (!allowedFolders.includes(dir)) {
    allowedFolders.push(dir);
    saveFolders();
  }
  return { dir };
}));
// Going up past a picked folder (0.54): from a folder the page reaches, to the one above it (or,
// `to`, a folder above it: a crumb). One not reachable yet is added only after the person says
// so in a native dialog naming it; "Allow all of …" adds its drive (share, storage, home folder)
// instead, so going up there never asks again. folders.cjs allowUp has the rules.
ipcMain.handle('folder:allow-up', guard(async (event, dir, opts = {}) => {
  const { folders: names } = await loadAppModules();
  const home = os.homedir();
  return folders.allowUp(dir, { to: opts?.to }, {
    roots: () => allowedFolders,
    wideOf: (p) => names.wideOf(p, { home }),
    add: (p) => {
      if (allowedFolders.includes(p)) return;
      allowedFolders.push(p);
      saveFolders();
    },
    async ask({ dir: target, wide }) {
      // "F:\", "/", "\\nas\share", your home folder, the phone's storage by its name.
      const named = (p) => (p === home ? 'your home folder' : /^\/(storage|sdcard)\b/.test(p) ? names.folderLabel(p) : p);
      const buttons = wide ? ['Go up', `Allow all of ${named(wide)}`, 'Cancel'] : ['Go up', 'Cancel'];
      const { response } = await dialogFor(event).showMessageBox({
        type: 'question',
        buttons,
        defaultId: 0,
        cancelId: buttons.length - 1,
        noLink: true,
        title: 'Go up',
        message: `Go up to ${target}?`,
        detail: `Tinta will be able to open and change the files in it, as with a folder you pick.${wide ? `\n\nAllow all of ${wide}: every folder in it, so going up there never asks again.` : ''}`,
      });
      return response === 0 ? 'up' : response === 1 && wide ? 'all' : null;
    },
  });
}));
ipcMain.handle('folder:forget', guard((_e, folder) => {
  const at = allowedFolders.indexOf(folder);
  if (at !== -1) allowedFolders.splice(at, 1);
  saveFolders();
  return allowedFolders;
}));
ipcMain.handle('folder:list', guard((_e, dir) => (isRemote(dir) ? remote.list(dir) : folders.listFolder(checkFile(dir)))));
// Where the open dialog starts: the usual folders.
ipcMain.handle('folder:places', guard(() => Object.fromEntries(['home', 'desktop', 'documents', 'downloads'].map((name) => [name, app.getPath(name)]))));
// New files and folders, renaming, moving, copying and deleting, like a file
// explorer, always inside the picked folders. A picked folder itself is never
// renamed, moved or deleted from here.
const isRoot = (p) => allowedFolders.some((root) => path.resolve(root) === path.resolve(p));
const checkEntry = (p) => {
  checkFile(p);
  if (isRoot(p)) throw new Error('A folder you picked cannot be changed here; use your file explorer.');
  if (!fs.existsSync(p)) throw new Error(`${path.basename(p)} is not there any more.`);
  return p;
};
const checkDir = (dir) => {
  checkFile(dir);
  if (!fs.statSync(dir).isDirectory()) throw new Error(`${path.basename(dir)} is not a folder.`);
  return dir;
};
const checkList = (paths) => {
  if (!Array.isArray(paths) || !paths.length || paths.length > 5000) throw new Error('Nothing to do.');
  return paths;
};
// `text` fills the new file; `unique` picks a free name ("name (2).txt") instead of refusing one that
// exists; `eol` ('lf', 'crlf' or 'cr': the page's choice for the place and the kind of file,
// lineEndings.js newFileEol) makes the text's line breaks those (without one, written as given).
ipcMain.handle('folder:new-file', guard((_e, dir, name, { text = '', unique = false, eol } = {}) => {
  if (isRemote(dir)) return remote.newFile(dir, name, { text: typeof text === 'string' ? text : '', unique, eol });
  const clean = folders.checkName(name);
  checkDir(dir);
  const file = unique ? folders.freePath(dir, clean) : path.join(dir, clean);
  checkFile(file);
  if (fs.existsSync(file)) throw new Error(`${clean} already exists here.`);
  fs.writeFileSync(file, disk.newFileText(typeof text === 'string' ? text : '', eol), { flag: 'wx' });
  return file;
}));
ipcMain.handle('folder:new-folder', guard((_e, dir, name) => {
  if (isRemote(dir)) return remote.newFolder(dir, name);
  const clean = folders.checkName(name);
  const folder = path.join(checkDir(dir), clean);
  checkFile(folder);
  if (fs.existsSync(folder)) throw new Error(`${clean} already exists here.`);
  fs.mkdirSync(folder);
  return folder;
}));
ipcMain.handle('folder:rename', guard((_e, from, name) => {
  if (isRemote(from)) return remote.rename(from, name);
  const to = folders.renameEntry(checkEntry(from), name);
  checkFile(to);
  return to;
}));
// Copies between this computer and servers (or two servers): uploads and downloads.
async function copyAcross(paths, dir, job = null) {
  if (isRemote(dir)) return remote.copyInto(paths.map((p) => (isRemote(p) ? p : checkFile(p))), dir, { job });
  checkDir(dir);
  const local = paths.filter((p) => !isRemote(p)).map(checkFile);
  return [...(local.length ? folders.copyInto(local, dir) : []), ...(await remote.downloadInto(paths.filter(isRemote), dir, folders.freePath, { job }))];
}

// ---- Transfers: copies to, from and between servers, in the background ------------
// folder:copy, move and copy-in that involve a server (other than a move within one)
// return { transfer: id } at once and go on here; the page follows them through
// 'transfer:update' (throttled while bytes move) and can stop them ('transfer:stop').
// A job's `result` is the same list the call would have returned.

const transfers = new Map(); // id → job
let transferSeq = 0;
const crossesDevices = (paths, dir) => paths.some((p) => isRemote(p) !== isRemote(dir)) || (isRemote(dir) && !sameServer(paths, dir));
const nameOfPath = (p) => (isRemote(p) ? path.posix.basename(remoteFiles.parseUri(p).path) : path.basename(p));
// What the page sees of a job (no functions, no timers).
const transferView = (j) => ({ id: j.id, op: j.op, kind: j.kind, dir: j.dir, names: j.names, state: j.state, files: j.files, filesDone: j.filesDone, total: j.total, sent: j.sent, current: j.current, startedAt: j.startedAt, endedAt: j.endedAt, result: j.result, error: j.error });
function sendTransfer(job, now = false) {
  const send = () => {
    clearTimeout(job.timer);
    job.timer = null;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('transfer:update', transferView(job));
    remoteHost?.broadcast('transfer:update', transferView(job));
  };
  if (now) return send();
  if (!job.timer) job.timer = setTimeout(send, 250);
}
/**
 * Runs `work(job)` in the background and returns { transfer: id }. `op` is what the
 * page asked ('copy', 'move', 'copy-in'); `kind` 'upload', 'download' or 'copy'
 * (between servers). The copy functions report through the job: plan(files) for the
 * totals, then start(file), bytes(n so far of that file) and fileDone(file).
 */
function startTransfer({ op, kind, paths, dir }, work, { wait = false } = {}) {
  const controller = new AbortController();
  let doneBytes = 0;
  const job = {
    id: `t${++transferSeq}`,
    op,
    kind,
    dir,
    names: paths.map(nameOfPath),
    state: 'running',
    files: 0,
    filesDone: 0,
    total: 0,
    sent: 0,
    current: '',
    startedAt: Date.now(),
    endedAt: 0,
    result: null,
    error: '',
    signal: controller.signal,
    controller,
    timer: null,
    plan(items) {
      job.files += items.length;
      job.total += items.reduce((n, i) => n + (i.size || 0), 0);
      sendTransfer(job);
    },
    start(item) {
      job.current = String(item.path).split(/[\\/]/).pop();
      sendTransfer(job);
    },
    bytes(n) {
      job.sent = doneBytes + n;
      sendTransfer(job);
    },
    fileDone(item) {
      doneBytes += item.size || 0;
      job.sent = doneBytes;
      job.filesDone++;
      sendTransfer(job);
    },
  };
  transfers.set(job.id, job);
  // Finished ones are kept a while for the page (after a reload, say), then let go.
  const end = (patch) => {
    Object.assign(job, patch, { current: '', endedAt: Date.now() });
    sendTransfer(job, true);
    setTimeout(() => transfers.delete(job.id), 10 * 60 * 1000).unref?.();
  };
  const finished = work(job).then(
    (result) => {
      // `wait` (a mirror's transfer: an object with the files `done`): stopped between files is not an error.
      end(wait ? { state: controller.signal.aborted ? 'stopped' : 'done', result: result?.done ?? [] } : { state: 'done', result });
      return result;
    },
    (err) => {
      end({ state: err.stopped || controller.signal.aborted ? 'stopped' : 'failed', error: err.stopped ? '' : String(err.message ?? err), result: err.done ?? [] });
      throw err;
    },
  );
  sendTransfer(job, true);
  // `wait`: the call itself waits for the end (the card shows the progress meanwhile).
  if (wait) return finished;
  finished.catch(() => {});
  return { transfer: job.id };
}
ipcMain.handle('transfer:list', guard(() => [...transfers.values()].map(transferView)));
ipcMain.handle('transfer:stop', guard((_e, id) => {
  transfers.get(id)?.controller.abort();
  return true;
}));
const sameServer = (paths, dir) => isRemote(dir) && paths.every((p) => isRemote(p) && remoteFiles.parseUri(p).id === remoteFiles.parseUri(dir).id);
// Names already in a folder: asked about first ('folder:existing'); then `onExists` says what
// happens to them (placeExisting.cjs: keep, skip, replace, merge).
const placeExisting = require('./placeExisting.cjs');
const nameOf = (p) => (isRemote(p) ? path.posix.basename(remoteFiles.parseUri(p).path) : path.basename(p));
const childOf = (dir, name) => {
  if (!isRemote(dir)) return path.join(dir, name);
  const { id, path: d } = remoteFiles.parseUri(dir);
  return remoteFiles.toUri(id, path.posix.join(d, name));
};
async function takenNames(dir) {
  if (isRemote(dir)) {
    const byName = new Map((await remote.list(dir)).entries.map((e) => [e.name, e]));
    return { has: (name) => byName.has(name), isDir: (name) => Boolean(byName.get(name)?.dir) };
  }
  checkDir(dir);
  return { has: (name) => fs.existsSync(path.join(dir, name)), isDir: (name) => fs.statSync(path.join(dir, name)).isDirectory() };
}
const inFolder = (p, dir) => {
  if (isRemote(p) !== isRemote(dir)) return false;
  if (!isRemote(p)) return path.resolve(path.dirname(p)) === path.resolve(dir);
  const a = remoteFiles.parseUri(p);
  const b = remoteFiles.parseUri(dir);
  return a.id === b.id && path.posix.dirname(a.path) === b.path;
};
// How `source` stands to `target` (an existing entry): 'same' (the same file, also through a
// link or another letter case), 'inside' (the source is inside the target folder) or null.
function relation(source, target) {
  if (isRemote(source) !== isRemote(target)) return null;
  if (isRemote(source)) {
    const a = remoteFiles.parseUri(source);
    const b = remoteFiles.parseUri(target);
    if (a.id !== b.id) return null;
    return a.path === b.path ? 'same' : a.path.startsWith(`${b.path}/`) ? 'inside' : null;
  }
  const real = (p) => fs.realpathSync.native(p);
  const [rs, rt] = [real(source), real(target)];
  const [ss, st] = [fs.statSync(source), fs.statSync(target)];
  if (rs === rt || (ss.ino === st.ino && ss.dev === st.dev && ss.ino !== 0)) return 'same';
  return folders.isInside(rt, rs) ? 'inside' : null;
}
// What a folder holds, as paths (here or on a server).
async function childrenOf(p) {
  if (isRemote(p)) return (await remote.list(p)).entries.map((e) => childOf(p, e.name));
  return fs.readdirSync(p).map((n) => path.join(p, n));
}
// Names already where something goes: placeExisting.cjs (keep, skip, replace, merge).
const placeWithExisting = placeExisting.createPlacer({
  takenNames,
  inFolder,
  relation,
  entryAt: (p) => entryAt(p),
  childrenOf,
  childOf,
  nameOf,
  isRemote,
  // The new one is in under a free name; the old one goes (Recycle Bin here, deleted on a server).
  async replaceWith(dir, target, made, name) {
    if (isRemote(dir)) {
      await remote.remove([target]);
      return remote.rename(made, name);
    }
    await shell.trashItem(checkEntry(target));
    fs.renameSync(made, target);
    return target;
  },
});
// A move's source folder whose contents went elsewhere (a merge): removed when nothing is left in it.
const removeIfEmpty = async (p) => {
  if (isRemote(p)) return remote.removeEmptyDir(p);
  if (!fs.readdirSync(p).length) fs.rmdirSync(checkEntry(p));
};
const existsWay = (opts) => placeExisting.fileWayOf(opts);
ipcMain.handle('folder:existing', guard(async (_e, dir, names) => {
  if (!Array.isArray(names) || names.length > 5000) throw new Error('Nothing to check.');
  const taken = await takenNames(dir);
  return names.filter((n) => typeof n === 'string' && n && !/[\\/]/.test(n) && taken.has(n));
}));
// What a name already there is next to the one coming in (0.59, the Already there dialog): for each
// source whose name is taken in `dir`, { name, source, target, kind: 'same' | 'differs' | 'folder'
// (both folders) | 'kind' (a file and a folder) | 'unknown' (not read: too large, unreadable),
// sizes: [there, coming] }. Files of the same size are compared byte for byte (SAME_MAX each, 64 MB
// in all); only these words go back, never the bytes. Sources and the folder are checked as a copy
// checks them.
const entryAt = async (p) => {
  if (isRemote(p)) return remote.entry(p).catch(() => null);
  try {
    const st = fs.statSync(p);
    return { dir: st.isDirectory(), size: st.size };
  } catch {
    return null;
  }
};
ipcMain.handle('folder:existing-compare', guard(async (_e, dir, paths) => {
  if (!Array.isArray(paths) || paths.length > 500) throw new Error('Nothing to check.');
  if (!isRemote(dir)) checkDir(dir);
  for (const p of paths) if (typeof p === 'string' && p && !isRemote(p)) checkFile(p);
  return folderCompare.existingRows(paths, dir, { entryAt, childOf, nameOf, same: (a, b) => folderCompare.sameFiles(a, b, { remote, isRemote }) });
}));
ipcMain.handle('folder:move', guard(async (_e, paths, dir, opts = {}) => {
  checkList(paths);
  // Everything is checked before anything changes.
  for (const p of paths) if (!isRemote(p)) checkEntry(p);
  if (!isRemote(dir)) checkDir(dir);
  const place = (job) =>
    placeWithExisting(paths, dir, opts?.onExists, async (sources, into) => {
      if (!isRemote(into) && !sources.some(isRemote)) return folders.moveInto(sources, into);
      if (sameServer(sources, into)) return remote.moveWithin(sources, into);
      // Between this computer and a server: copied, then the originals removed (from here, to the
      // Recycle Bin). Stopped part way, only what got there is removed here.
      let copies;
      try {
        copies = await copyAcross(sources, into, job);
      } catch (err) {
        for (const c of err.done ?? []) await (isRemote(c.from) ? remote.remove([c.from]) : shell.trashItem(c.from)).catch(() => {});
        throw err;
      }
      for (const c of copies) await (isRemote(c.from) ? remote.remove([c.from]) : shell.trashItem(c.from));
      return copies;
    }, { ...existsWay(opts), emptied: removeIfEmpty });
  if (crossesDevices(paths, dir)) return startTransfer({ op: 'move', kind: isRemote(dir) ? (paths.some(isRemote) ? 'copy' : 'upload') : 'download', paths, dir }, place);
  return place(null);
}));
ipcMain.handle('folder:copy', guard(async (_e, paths, dir, opts = {}) => {
  checkList(paths);
  for (const p of paths) if (!isRemote(p) && !fs.existsSync(checkFile(p))) throw new Error(`${path.basename(p)} is not there any more.`);
  if (!isRemote(dir)) checkDir(dir);
  const place = (job) =>
    placeWithExisting(paths, dir, opts?.onExists, (sources, into) => {
      if (!isRemote(into) && !sources.some(isRemote)) return folders.copyInto(sources, into);
      return copyAcross(sources, into, job);
    }, existsWay(opts));
  if (paths.some(isRemote) || isRemote(dir)) return startTransfer({ op: 'copy', kind: !isRemote(dir) ? 'download' : paths.every(isRemote) ? 'copy' : 'upload', paths, dir }, place);
  return place(null);
}));
// Files pasted or dropped from another app: the preload takes their paths from the
// File objects (webUtils), so the page cannot name other files. They are copied in;
// they do not become reachable themselves.
// `eol`: a tab dragged out and dropped on a folder (its copy in the temporary folder) takes the line
// endings the page chose for that folder's place (a server's may differ from this computer's).
ipcMain.handle('folder:copy-in', guard(async (_e, paths, dir, opts = {}) => {
  const sources = (Array.isArray(paths) ? paths : []).filter((p) => typeof p === 'string' && path.isAbsolute(p) && fs.existsSync(p));
  if (!sources.length) throw new Error('Those files are not on disk.');
  checkList(sources);
  if (['lf', 'crlf', 'cr'].includes(opts?.eol)) {
    for (const src of sources.filter((p) => folders.isInside(path.resolve(DRAG_DIR), path.resolve(p)) && fs.statSync(p).isFile())) {
      try {
        const read = disk.decode(fs.readFileSync(src));
        fs.writeFileSync(src, disk.encode(read.text, { ...read, eols: '', eol: opts.eol }));
      } catch {
        // not text: copied as it is
      }
    }
  }
  if (!isRemote(dir)) checkDir(dir);
  if (!isRemote(dir)) return placeWithExisting(sources, dir, opts?.onExists, (list, into) => folders.copyInto(list, into), existsWay(opts));
  return startTransfer({ op: 'copy-in', kind: 'upload', paths: sources, dir }, (job) => placeWithExisting(sources, dir, opts?.onExists, (list, into) => remote.copyInto(list, into, { job }), existsWay(opts)));
}));
// Archives (folders on this computer; archives.cjs: 7-Zip in WebAssembly, in a worker behind a
// jail): what one holds, extracting it (into its own folder, or a new folder beside it, through a
// hidden staging folder), and compressing the selection into one. The page sends paths (checked
// here), ids from fixed lists, a password and a volume size; never a switch. Long ones report
// 'archive:progress' ({ id, done, total }) and stop with 'archive:stop'.
const archiveJobs = new Map(); // job id (the page's) → AbortController
const localArchive = (file) => {
  if (typeof file !== 'string' || isRemote(file)) throw new Error('Archives work with folders on this computer.');
  checkEntry(file);
  if (!fs.statSync(file).isFile()) throw new Error(`${path.basename(file)} is not a file.`);
  return file;
};
const archiveOpts = (opts) => (opts && typeof opts === 'object' ? opts : {});
function archiveJob(event, id, run) {
  if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id) || archiveJobs.has(id)) throw new Error('Not allowed');
  const controller = new AbortController();
  archiveJobs.set(id, controller);
  const sender = event.sender;
  let last = 0;
  const onProgress = ({ done, total }) => {
    const now = Date.now();
    if (now - last < 200) return;
    last = now;
    if (!sender.isDestroyed()) sender.send('archive:progress', { id, done, total });
  };
  return run({ signal: controller.signal, onProgress }).finally(() => archiveJobs.delete(id));
}
ipcMain.handle('archive:list', guard((_e, file, opts) => {
  const { password } = archiveOpts(opts);
  return archives.listArchive(localArchive(file), { password: typeof password === 'string' ? password : '' });
}));
ipcMain.handle('archive:extract', guard((event, id, file, opts) => {
  const o = archiveOpts(opts);
  localArchive(file);
  // What comes out goes into the archive's folder (or a new one in it): that folder must be reachable.
  checkDir(path.dirname(file));
  const to = o.to === 'here' ? 'here' : 'folder';
  const onExists = ['replace', 'keep', 'skip'].includes(o.onExists) ? o.onExists : 'keep';
  return archiveJob(event, id, ({ signal, onProgress }) =>
    archives.extractArchive(file, {
      to,
      name: typeof o.name === 'string' ? o.name : '',
      password: typeof o.password === 'string' ? o.password : '',
      onExists,
      // Replaced ones go to the Recycle Bin (a phone has none: deleted).
      trash: (p) => shell.trashItem(checkEntry(p)),
      signal,
      onProgress,
    }),
  );
}));
ipcMain.handle('archive:compress', guard((event, id, paths, dir, opts) => {
  checkList(paths);
  if (typeof dir !== 'string' || isRemote(dir) || paths.some((p) => typeof p !== 'string' || isRemote(p))) throw new Error('Archives work with folders on this computer.');
  checkDir(dir);
  const sources = paths.map(checkEntry);
  const o = archiveOpts(opts);
  const first = path.basename(sources[0]);
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : sources.length > 1 ? 'Archive' : fs.statSync(sources[0]).isDirectory() ? first : first.replace(/\.[^.]+$/, '') || first;
  const choices = { format: o.format, level: o.level, password: typeof o.password === 'string' ? o.password : '', hideNames: o.hideNames === true, volume: o.volume, exclude: o.exclude };
  return archiveJob(event, id, (run) => archives.compressPaths(sources, dir, name, choices, run)).then((got) => {
    for (const p of got.made) checkFile(p);
    return got;
  });
}));
ipcMain.handle('archive:stop', guard((_e, id) => {
  archiveJobs.get(id)?.abort();
  return true;
}));
// Copied or cut files on the system clipboard, so the file explorer (Explorer, Finder,
// Files) can paste them, with their paths as text; `clipStamp` recognizes them when they
// are pasted back here.
let clipStamp = null;
const { rawFormat, writeSecret } = require('./secretClip.cjs');
// The paths come on stdin (base64 of JSON, so any name survives the console's code page and
// a long list is not limited by the command line).
const fileClipboardScript = (cut, stamp) => `
Add-Type -AssemblyName System.Windows.Forms
$paths = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())) | ConvertFrom-Json
$list = New-Object System.Collections.Specialized.StringCollection
foreach ($p in $paths) { [void]$list.Add($p) }
$data = New-Object System.Windows.Forms.DataObject
$data.SetFileDropList($list)
$data.SetText(($paths -join [Environment]::NewLine))
$data.SetData('Preferred DropEffect', (New-Object System.IO.MemoryStream(,[byte[]](${cut ? 2 : 5},0,0,0))))
$data.SetData('TrackerEditorClip', (New-Object System.IO.MemoryStream(,[System.Text.Encoding]::ASCII.GetBytes('${stamp}'))))
[System.Windows.Forms.Clipboard]::SetDataObject($data, $true)
`;
const escapeXml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// The text of a raw format on the clipboard ('' when it is not there).
async function clipboardFormat(format) {
  try {
    if (!(await clipboard.has(rawFormat(format)))) return '';
    for (const item of await clipboard.read()) {
      if (item.types.includes(rawFormat(format))) return Buffer.from(await (await item.getType(rawFormat(format))).arrayBuffer()).toString('latin1');
    }
  } catch {
    // not readable: not ours
  }
  return '';
}
ipcMain.handle('folder:clip-files', guard(async (_e, paths, op) => {
  checkList(paths);
  if (paths.some(isRemote)) return false;
  const files = paths.map(checkEntry);
  const cut = op === 'cut';
  const stamp = crypto.randomBytes(8).toString('hex');
  clipStamp = null;
  if (process.platform === 'win32') {
    // Explorer reads CF_HDROP, which only the system's own data object writes.
    const script = Buffer.from(fileClipboardScript(cut, stamp), 'utf16le').toString('base64');
    await new Promise((resolve, reject) => {
      const child = require('node:child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', script], { windowsHide: true });
      const timer = setTimeout(() => child.kill(), 15000);
      child.on('error', (err) => (clearTimeout(timer), reject(err)));
      child.on('exit', (code) => (clearTimeout(timer), code === 0 ? resolve() : reject(new Error('The files could not be put on the clipboard.'))));
      child.stdin.end(Buffer.from(JSON.stringify(files)).toString('base64'));
    });
  } else {
    const urls = files.map((f) => pathToFileURL(f).href);
    const formats = {
      'text/plain': files.join('\n'),
      [rawFormat('TrackerEditorClip')]: new Blob([stamp]),
    };
    if (process.platform === 'darwin') {
      formats[rawFormat('NSFilenamesPboardType')] = new Blob([
        `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><array>${files.map((f) => `<string>${escapeXml(f)}</string>`).join('')}</array></plist>`,
      ]);
      formats[rawFormat('public.file-url')] = new Blob([urls[0]]);
    } else {
      // GNOME Files and most others (the first line says copy or cut), KDE, and the rest by their URLs.
      formats[rawFormat('x-special/gnome-copied-files')] = new Blob([`${cut ? 'cut' : 'copy'}\n${urls.join('\n')}`]);
      formats[rawFormat('text/uri-list')] = new Blob([`${urls.join('\r\n')}\r\n`]);
      if (cut) formats[rawFormat('application/x-kde-cutselection')] = new Blob(['1']);
    }
    await clipboard.write([new ClipboardItem(formats)]);
  }
  clipStamp = stamp;
  return true;
}));
ipcMain.handle('folder:clip-ours', guard(async () => Boolean(clipStamp) && (await clipboardFormat('TrackerEditorClip')).includes(clipStamp)));
// To the Recycle Bin (macOS: the Trash), from where they can be restored.
// Files on a server are deleted for good (servers have no Recycle Bin; the page asks first and says so).
ipcMain.handle('folder:trash', guard(async (_e, paths) => {
  checkList(paths);
  const done = paths.some(isRemote) ? await remote.remove(paths.filter(isRemote)) : [];
  for (const p of paths.filter((x) => !isRemote(x)).map(checkEntry)) {
    await shell.trashItem(p);
    done.push(p);
  }
  return done;
}));
// ---- Folder comparisons (the page's comparison tab): two folders, here or on servers ----
// Both are folders the person opened (picked here, or on a connected server); the page names
// what is inside them only by relative paths, made of plain names (folderCompare.safeRel).
const folderCompare = require('./folderCompare.cjs');
const compareRoot = (root) => {
  if (typeof root !== 'string' || !root) throw new Error('Pick a folder to compare.');
  return isRemote(root) ? root : checkDir(root);
};
const compareRels = (rels, max = 5000) => {
  if (!Array.isArray(rels) || !rels.length || rels.length > max || !rels.every(folderCompare.safeRel)) throw new Error('Nothing to do.');
  return rels;
};
const inRoot = (root, rel) => {
  const full = folderCompare.joinRel(root, rel, isRemote);
  return isRemote(full) ? full : checkFile(full);
};
ipcMain.handle('compare:scan', guard(async (_e, left, right, opts = {}) => {
  const io = { remote, isRemote, skip: folderCompare.skipper({ all: Boolean(opts?.all), hidden: opts?.hidden !== false }) };
  const [l, r] = await Promise.all([folderCompare.listSide(compareRoot(left), io), folderCompare.listSide(compareRoot(right), io)]);
  return { left: l, right: r };
}));
// Only some places on one side listed again (after a copy or a removal there): { entries, gone }.
ipcMain.handle('compare:scan-part', guard(async (_e, root, rels, opts = {}) => {
  const io = { remote, isRemote, skip: folderCompare.skipper({ all: Boolean(opts?.all), hidden: opts?.hidden !== false }) };
  return folderCompare.listParts(compareRoot(root), compareRels(rels), io);
}));
// Files with the same size and another date: the same bytes? { rel: true | false | null (could not tell) }.
ipcMain.handle('compare:same', guard(async (_e, left, right, rels) => {
  compareRoot(left);
  compareRoot(right);
  const out = {};
  for (const rel of compareRels(rels, 200)) out[rel] = await folderCompare.sameFiles(inRoot(left, rel), inRoot(right, rel), { remote, isRemote });
  return out;
}));
// Copies what `rels` name from one folder to the same places in the other: folders made as
// needed, files there replaced (the old ones to the Recycle Bin here; on a server, deleted).
// Through a server it runs as a transfer ({ transfer: id }), as Folders' copies do.
ipcMain.handle('compare:copy', guard(async (_e, from, to, rels) => {
  compareRoot(from);
  compareRoot(to);
  // Between a mirror's two sides: through the mirror, so the old versions are kept (Undo) and
  // its state follows (the next sync or check sees them in step). { mirror: { id, direction, entry, done, … } }
  const pair = (await mirrorTransfers()).pairOf(mirrors, from, to);
  if (pair) {
    mirrorBusy(pair.m.id);
    const list = compareRels(rels);
    const t = await mirrorTransfers();
    const out = await startTransfer({ op: 'copy', kind: pair.direction, paths: list.map((rel) => inRoot(from, rel)), dir: to }, (job) => t.copyFromCompare(pair.m, pair.direction, pair.base, list, { job }), { wait: true }).catch((err) => {
      throw new Error(remoteFiles.friendlyError(err).message);
    });
    return { mirror: { id: pair.m.id, direction: pair.direction, ...out } };
  }
  const groups = folderCompare.byParent(compareRels(rels));
  const work = async (job) => {
    const results = [];
    for (const [parent, list] of groups) {
      const dir = parent ? inRoot(to, parent) : to;
      if (isRemote(dir)) await remote.mkdirp(dir);
      else fs.mkdirSync(dir, { recursive: true });
      const sources = list.map((rel) => inRoot(from, rel));
      results.push(
        ...(await placeWithExisting(sources, dir, 'replace', (items) => (!isRemote(dir) && !items.some(isRemote) ? folders.copyInto(items, dir) : copyAcross(items, dir, job)))),
      );
    }
    return results;
  };
  if (isRemote(from) || isRemote(to)) return startTransfer({ op: 'copy', kind: !isRemote(to) ? 'download' : isRemote(from) ? 'copy' : 'upload', paths: rels.map((rel) => inRoot(from, rel)), dir: to }, work);
  return work(null);
}));
// What is only on one side, when the person ticked it: here to the Recycle Bin, on a server for good.
ipcMain.handle('compare:remove', guard(async (_e, root, rels) => {
  compareRoot(root);
  const paths = compareRels(rels).map((rel) => inRoot(root, rel));
  if (isRemote(root)) return remote.remove(paths);
  for (const p of paths) await shell.trashItem(checkEntry(p));
  return paths;
}));

// A file the editor cannot show, with its default program; a folder in the file explorer.
// Programs, scripts and shortcuts are never started (folders.canOpenExternally).
ipcMain.handle('folder:open-external', guard(async (_e, file) => {
  if (isRemote(file)) {
    // A copy, downloaded to open with its program (changes there are not sent back).
    const name = path.posix.basename(remoteFiles.parseUri(file).path);
    if (!folders.canOpenExternally(name)) throw new Error(`${name} is a program or a script; the editor does not start those.`);
    const copy = remoteFiles.tempCopyPath(file);
    fs.writeFileSync(copy, await remote.readBytes(file, 200 * 1024 * 1024));
    const failed = await shell.openPath(copy);
    if (failed) throw new Error(failed);
    return true;
  }
  checkFile(file);
  const isDir = fs.statSync(file).isDirectory();
  if (!isDir && !folders.canOpenExternally(path.basename(file))) throw new Error(`${path.basename(file)} is a program or a script; the editor does not start those. Use Show in the file explorer.`);
  const error = await shell.openPath(file);
  if (error) throw new Error(error);
  return true;
}));

// ---- HTML projects: pages served on 127.0.0.1 (previewServer.cjs) ----------------
// Run (F5) opens a page in the browser and the preview's Run scripts shows it in a frame, both
// from a small server here, so its scripts, modules and fetches load as from a web server. The
// page names a file the editor may open (checkFile; never one on a server), never a folder, a
// port or a program; the server serves only such files, from the page's site folder.
const previewServer = require('./previewServer.cjs');
let previewHost = null;
const mayOpen = (file) => allowedFiles.has(file) || folders.allowedBy(allowedFolders, file);
const preview = () =>
  (previewHost ??= previewServer.createPreviewServer({
    allowed: mayOpen,
    tops: () => allowedFolders,
    onChange: (info) => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('preview:changed', info),
  }));
const servable = (file) => {
  if (isRemote(file)) throw new Error('Files on servers are not served here: open the page from where it is published.');
  return checkFile(file);
};
// A link or a popup out of a page the preview runs opens in the browser: http(s) and mailto
// only, at most one a second (a page's script cannot open a flood of browser tabs).
let lastPreviewOpen = 0;
function openFromPreview(url) {
  if (!isSafeExternal(url) || Date.now() - lastPreviewOpen < 1000) return;
  lastPreviewOpen = Date.now();
  shell.openExternal(url);
}
// A page reloaded or closed: its unsaved texts and notes go (files are served from disk again).
const previewPages = new WeakSet();
function watchPreviewPage(sender) {
  if (previewPages.has(sender)) return;
  previewPages.add(sender);
  const forget = () => previewHost?.forget(sender);
  sender.on('did-navigate', forget);
  sender.once('destroyed', forget);
}
ipcMain.handle('preview:url', guard((event, file) => {
  watchPreviewPage(event.sender);
  return preview().url(servable(file));
}));
ipcMain.handle('preview:open', guard(async (_e, file) => {
  const { url } = await preview().url(servable(file));
  await shell.openExternal(url);
  return url;
}));
// The page a stylesheet or a script belongs to (an index.html in its folder or above, in its site).
ipcMain.handle('preview:page', guard((_e, file) => previewServer.pageOf(servable(file), { tops: allowedFolders, allowed: mayOpen })));
// The unsaved text of a file the preview shows with its scripts (null: the file again).
ipcMain.handle('preview:text', guard((event, file, text) => {
  if (typeof text !== 'string') return typeof file === 'string' ? (previewHost?.setText(file, null) ?? false) : false;
  watchPreviewPage(event.sender);
  return preview().setText(servable(file), text, event.sender);
}));
// A note, a tracker document or a file on a server shown with its scripts: its text as one page.
ipcMain.handle('preview:note', guard((event, key, name, text) => {
  if (typeof key !== 'string') throw new Error('Not allowed');
  if (typeof text !== 'string') return previewHost?.notePage(key, '', null) ?? null;
  watchPreviewPage(event.sender);
  return preview().notePage(key, String(name ?? ''), text, event.sender);
}));
// Properties: sizes, dates, owner and permissions; permissions can be changed
// (on Windows only "read-only" means something here).
ipcMain.handle('folder:properties', guard((_e, p) => (isRemote(p) ? remote.properties(p) : { ...folders.properties(checkFile(p)), platform: process.platform })));
ipcMain.handle('folder:size', guard((_e, p) => (isRemote(p) ? remote.folderSize(p) : folders.folderSize(checkDir(p)))));
ipcMain.handle('folder:chmod', guard((_e, paths, mode, opts = {}) => {
  checkList(paths);
  if (!Number.isInteger(mode) || mode < 0 || mode > 0o7777) throw new Error('Those permissions are not valid.');
  const recursive = Boolean(opts.recursive);
  if (paths.some(isRemote)) return remote.chmod(paths.filter(isRemote), mode, { recursive });
  return folders.chmodEntries(paths.map(checkFile), mode, { recursive });
}));
// The folders view's preview: a picture's bytes, the start of a text file (documents: disk:read-bytes).
const PEEK_BYTES = { png: 40, jpg: 40, jpeg: 40, gif: 40, bmp: 40, webp: 40, ico: 10, avif: 40 };
ipcMain.handle('folder:peek-bytes', guard(async (_e, file) => {
  const name = nameOf(file);
  const mb = PEEK_BYTES[/\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''];
  if (!mb) throw new Error('No preview for that kind of file.');
  if (isRemote(file)) return remote.readBytes(file, mb * 1024 * 1024);
  checkFile(file);
  if (fs.statSync(file).size > mb * 1024 * 1024) throw new Error(`${name} is larger than ${mb} MB.`);
  return fs.readFileSync(file);
}));
ipcMain.handle('folder:peek-text', guard(async (_e, file) => {
  if (!isRemote(file)) {
    checkFile(file);
    // An archive under another name (or none): the page lists it instead (archive:list).
    const archive = archives.sniffFile(file);
    return archive ? { archive, text: '', more: false } : disk.readHead(file, 256 * 1024);
  }
  // On a server the whole file comes over the network: only for files up to 2 MB.
  const st = await remote.stat(file);
  if (st?.size > 2 * 1024 * 1024) throw new Error('This file is too large to preview from the server. Open it to see it.');
  const bytes = Buffer.from(await remote.readBytes(file, 2 * 1024 * 1024));
  const cut = bytes.length > 256 * 1024 ? disk.cutText(bytes.subarray(0, 256 * 1024)) : bytes;
  return { text: disk.decode(cut).text, more: cut.length < bytes.length };
}));
// An image's bytes, for reading its text.
ipcMain.handle('folder:read-image', guard((_e, file) => {
  if (isRemote(file)) {
    if (!folders.isImage(path.posix.basename(file))) throw new Error('That is not an image.');
    return remote.readBytes(file, 40 * 1024 * 1024);
  }
  checkFile(file);
  if (!folders.isImage(path.basename(file))) throw new Error(`${path.basename(file)} is not an image.`);
  if (fs.statSync(file).size > 40 * 1024 * 1024) throw new Error(`${path.basename(file)} is larger than 40 MB.`);
  return fs.readFileSync(file);
}));
// The folder shown is watched, so the list follows changes made elsewhere ('folder:changed').
const folderWatches = new Map(); // `${webContents id}:${group}` → { close } of its watched folders
const watchedSenders = new Set();
// The folders shown (one, or several side by side): each watched here, polled on a server.
function watchFolder(sender, dir) {
  if (isRemote(dir)) {
    // A folder on a server: listed again now and then while connected.
    const { id } = remoteFiles.parseUri(dir);
    let last = null;
    let busy = false;
    const poll = setInterval(async () => {
      if (busy || sender.isDestroyed() || !remote.isConnected(id)) return;
      busy = true;
      try {
        const now = JSON.stringify((await remote.list(dir)).entries.map((e) => [e.name, e.size, e.mtimeMs]));
        if (last !== null && now !== last) sender.send('folder:changed', { dir });
        last = now;
      } catch {
        // tried again on the next round
      } finally {
        busy = false;
      }
    }, 4000);
    return { close: () => clearInterval(poll) };
  }
  checkDir(dir);
  let timer = null;
  try {
    const watcher = fs.watch(dir, { persistent: false }, () => {
      clearTimeout(timer);
      timer = setTimeout(() => !sender.isDestroyed() && sender.send('folder:changed', { dir }), 250);
    });
    watcher.on('error', () => watcher.close());
    return watcher;
  } catch {
    return null; // some network folders cannot be watched; Refresh still works
  }
}
// `group` keeps the sidebar's folders ('folders') apart from a two-pane tab's ('panes').
ipcMain.handle('folder:watch', guard((event, dirs, group = 'folders') => {
  const sender = event.sender;
  const key = `${sender.id}:${group === 'panes' ? 'panes' : 'folders'}`;
  folderWatches.get(key)?.close();
  folderWatches.delete(key);
  const list = (Array.isArray(dirs) ? dirs : [dirs]).filter((d) => typeof d === 'string' && d).slice(0, 20);
  if (!list.length) return false;
  const watches = [];
  for (const dir of list) {
    try {
      const w = watchFolder(sender, dir);
      if (w) watches.push(w);
    } catch {
      // not allowed or gone: the others are still watched
    }
  }
  folderWatches.set(key, { close: () => watches.forEach((w) => w.close()) });
  // Closed with the window (hooked once per window, not once per call).
  if (!watchedSenders.has(sender.id)) {
    watchedSenders.add(sender.id);
    const id = sender.id;
    sender.once('destroyed', () => {
      for (const g of ['folders', 'panes']) {
        folderWatches.get(`${id}:${g}`)?.close();
        folderWatches.delete(`${id}:${g}`);
      }
      watchedSenders.delete(id);
    });
  }
  return watches.length > 0;
}));
// Find in a folder (and the folders inside it), here or on a server: each file
// with matches goes to the page as soon as it is read ('folder:found').
const { findInFolder, findNames, listFiles } = require('./findInFolder.cjs');
const { findDeclarations, createSymbolIndex } = require('./codeIndex.cjs');
const { createGit, shellRunner } = require('./git.cjs');
const folderSearches = new Map(); // search id → AbortController
let appModules = null;
const loadAppModules = async () =>
  (appModules ??= {
    search: await import(pathToFileURL(path.join(APP_DIR, 'js', 'search.js')).href),
    folders: await import(pathToFileURL(path.join(APP_DIR, 'js', 'folders.js')).href),
    indent: await import(pathToFileURL(path.join(APP_DIR, 'js', 'indent.js')).href),
    codeNav: await import(pathToFileURL(path.join(APP_DIR, 'js', 'codeNav.js')).href),
    outline: await import(pathToFileURL(path.join(APP_DIR, 'js', 'outline.js')).href),
    gitStatus: await import(pathToFileURL(path.join(APP_DIR, 'js', 'gitStatus.js')).href),
    replace: await import(pathToFileURL(path.join(APP_DIR, 'js', 'replace.js')).href),
    askFind: await import(pathToFileURL(path.join(APP_DIR, 'js', 'askFind.js')).href),
    lineEndings: await import(pathToFileURL(path.join(APP_DIR, 'js', 'lineEndings.js')).href),
    mirrorCheck: await import(pathToFileURL(path.join(APP_DIR, 'js', 'mirrorCheck.js')).href),
  });
// The matching runs in a worker thread, so a pattern that takes very long (or a huge
// minified file) never freezes the window; Stop, or 15 s on one file, ends the worker.
const MATCH_WORKER = `
const { parentPort, workerData } = require('node:worker_threads');
const ready = import('data:text/javascript,' + encodeURIComponent(workerData.source));
parentPort.on('message', async ({ id, name, text }) => {
  try {
    const { findInFiles } = await ready;
    const hit = findInFiles([{ id: name, name, text }], workerData.query, { ...workerData.options, maxPerFile: 200, maxLines: 200 }).files[0] ?? null;
    parentPort.postMessage({ id, hit });
  } catch (err) {
    parentPort.postMessage({ id, error: String(err && err.message || err) });
  }
});`;
function matchWorker(query, options, signal) {
  const { Worker } = require('node:worker_threads');
  const source = fs.readFileSync(path.join(APP_DIR, 'js', 'search.js'), 'utf8');
  const worker = new Worker(MATCH_WORKER, { eval: true, workerData: { source, query, options } });
  const pending = new Map();
  let n = 0;
  let dead = null;
  const end = (reason) => {
    if (dead) return;
    dead = reason;
    worker.terminate();
    for (const p of pending.values()) p.reject(reason);
    pending.clear();
  };
  worker.on('message', ({ id, hit, error }) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    clearTimeout(p.timer);
    error ? p.reject(new Error(error)) : p.resolve(hit);
  });
  worker.on('error', (err) => end(err));
  signal.addEventListener('abort', () => end(new Error('Stopped.')));
  return {
    match: (name, text) =>
      new Promise((resolve, reject) => {
        if (dead) return reject(dead);
        const id = ++n;
        const timer = setTimeout(() => end(Object.assign(new Error(`Searching ${name} takes too long with this pattern, so the search stopped.`), { fatal: true })), 15000);
        pending.set(id, { resolve, reject, timer });
        worker.postMessage({ id, name, text });
      }),
    close: () => end(new Error('Done.')),
  };
}
ipcMain.handle('folder:find', guard(async (event, searchId, dir, query, opts = {}) => {
  if (typeof query !== 'string' || !query) throw new Error('Type what to find.');
  const { search, folders: names } = await loadAppModules();
  const options = { caseSensitive: Boolean(opts.caseSensitive), wholeWord: Boolean(opts.wholeWord), regex: Boolean(opts.regex) };
  search.buildMatcher(query, options); // a bad pattern says so before anything is read
  const onServer = isRemote(dir);
  if (!onServer) checkDir(dir);
  const controller = new AbortController();
  folderSearches.get(searchId)?.abort();
  folderSearches.set(searchId, controller);
  const sender = event.sender;
  const send = (channel, data) => !sender.isDestroyed() && sender.send(channel, { searchId, ...data });
  const root = onServer ? remoteFiles.parseUri(dir).path : dir;
  const matcher = matchWorker(query, options, controller.signal);
  try {
    const stats = await findInFolder({
      root: dir,
      // Links are not followed on this computer, so the search stays inside the folder.
      list: onServer
        ? async (d) => (await remote.list(d)).entries
        : async (d) =>
            (await fs.promises.readdir(d, { withFileTypes: true }))
              .filter((e) => !e.isSymbolicLink() && (e.isDirectory() || e.isFile()))
              .map((e) => ({ name: e.name, path: path.join(d, e.name), dir: e.isDirectory(), size: e.isFile() ? fs.statSync(path.join(d, e.name)).size : 0 })),
      read: onServer ? (p) => remote.readBytes(p, 2 * 1024 * 1024) : (p) => fs.promises.readFile(p),
      decode: (bytes) => disk.decode(bytes).text,
      match: matcher.match,
      // Text files, but not locked ones (their text is ciphertext).
      isText: names.searchesText,
      relative: (p) => (onServer ? path.posix.relative(root, remoteFiles.parseUri(p).path) : path.relative(dir, p)),
      onFound: (file) => send('folder:found', { file }),
      onProgress: (stats) => send('folder:find-progress', { stats }),
      signal: controller.signal,
      hidden: Boolean(opts.hidden),
      files: typeof opts.files === 'string' ? opts.files : '',
      maxFiles: onServer ? 2000 : 20000,
      maxSize: onServer ? 2 * 1024 * 1024 : 5 * 1024 * 1024,
      concurrency: onServer ? remote.concurrency(dir) : 8,
    });
    if (stats.error) throw new Error(stats.error);
    return stats;
  } finally {
    matcher.close();
    if (folderSearches.get(searchId) === controller) folderSearches.delete(searchId);
  }
}));
// The folders view's filter in the folders inside the one shown (names only; a newer
// search with the same id replaces it). Links are not followed, so it stays inside.
ipcMain.handle('folder:find-names', guard(async (_e, searchId, dir, query, opts = {}) => {
  if (typeof query !== 'string' || !query.trim()) return { found: [], folders: [], truncated: false };
  const onServer = isRemote(dir);
  if (!onServer) checkDir(dir);
  const { folders: names } = await loadAppModules();
  const controller = new AbortController();
  folderSearches.get(searchId)?.abort();
  folderSearches.set(searchId, controller);
  try {
    return await findNames({
      root: dir,
      list: onServer
        ? async (d) => (await remote.list(d)).entries
        : async (d) => folders.listFolder(d).entries.map((e) => (e.dir && fs.lstatSync(e.path).isSymbolicLink() ? { ...e, link: true } : e)),
      matches: names.nameMatcher(query),
      hidden: Boolean(opts.hidden),
      signal: controller.signal,
      maxFolders: onServer ? 1500 : 20000,
      timeLimit: onServer ? 15000 : 8000,
      concurrency: onServer ? remote.concurrency(dir) : 8,
    });
  } finally {
    if (folderSearches.get(searchId) === controller) folderSearches.delete(searchId);
  }
}));
// Every file in a folder and the ones inside it, for opening by name (Ctrl+P).
ipcMain.handle('folder:index', guard(async (_e, dir, opts = {}) => {
  const onServer = isRemote(dir);
  if (!onServer) checkDir(dir);
  else if (!remote.isConnected(remoteFiles.parseUri(dir).id)) return { files: [], truncated: false, offline: true };
  return listFiles({
    root: dir,
    list: onServer
      ? async (d) => (await remote.list(d)).entries
      : async (d) => folders.listFolder(d).entries.map((e) => (e.dir && fs.lstatSync(e.path).isSymbolicLink() ? { ...e, link: true } : e)),
    hidden: Boolean(opts.hidden),
    maxFiles: onServer ? 5000 : 20000,
    maxFolders: onServer ? 800 : 20000,
    timeLimit: onServer ? 10000 : 6000,
    concurrency: onServer ? remote.concurrency(dir) : 8,
  });
}));
// ---- Find by asking (0.40): the folders shown, measured against the page's plan ----
// askFind.js `measure` runs in a worker thread (its source as a data: URL: it imports nothing), so
// no file can freeze the window; one file taking over 10 s stops the search with what it found.
const { askFolders, cleanPlan } = require('./askFolders.cjs');
const MEASURE_WORKER = `
const { parentPort, workerData } = require('node:worker_threads');
const ready = import('data:text/javascript,' + encodeURIComponent(workerData.source));
parentPort.on('message', async ({ id, source, plan }) => {
  try {
    const { measure } = await ready;
    parentPort.postMessage({ id, entry: measure(source, plan) });
  } catch (err) {
    parentPort.postMessage({ id, error: String(err && err.message || err) });
  }
});`;
function measureWorker(signal) {
  const { Worker } = require('node:worker_threads');
  const source = fs.readFileSync(path.join(APP_DIR, 'js', 'askFind.js'), 'utf8');
  const worker = new Worker(MEASURE_WORKER, { eval: true, workerData: { source } });
  const pending = new Map();
  let n = 0;
  let dead = null;
  const end = (reason) => {
    if (dead) return;
    dead = reason;
    worker.terminate();
    for (const p of pending.values()) (clearTimeout(p.timer), p.reject(reason));
    pending.clear();
  };
  worker.on('message', ({ id, entry, error }) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    clearTimeout(p.timer);
    error ? p.reject(new Error(error)) : p.resolve(entry);
  });
  worker.on('error', (err) => end(err));
  signal.addEventListener('abort', () => end(new Error('Stopped.')));
  return {
    measure: (source, plan) =>
      new Promise((resolve, reject) => {
        if (dead) return reject(dead);
        const id = ++n;
        const timer = setTimeout(() => end(Object.assign(new Error(`Reading ${source.name} takes too long, so the search stopped.`), { fatal: true })), 10000);
        pending.set(id, { resolve, reject, timer });
        worker.postMessage({ id, source, plan });
      }),
    close: () => end(new Error('Done.')),
  };
}
const askSearches = new Map(); // search id → AbortController
ipcMain.handle('ask:folders', guard(async (_e, searchId, dirs, plan, opts = {}) => {
  const { askFind, folders: names } = await loadAppModules();
  const clean = cleanPlan(plan, askFind.patternProblem);
  const roots = usableRoots(dirs);
  if (!roots.length) return { entries: [], total: 0, scanned: 0, truncated: false, stopped: false };
  const controller = new AbortController();
  askSearches.get(searchId)?.abort();
  askSearches.set(searchId, controller);
  const worker = measureWorker(controller.signal);
  const projects = opts.projects && typeof opts.projects === 'object' ? opts.projects : {};
  const onServers = roots.some((d) => isRemote(d));
  try {
    return await askFolders({
      roots,
      plan: clean,
      list: anyList,
      read: anyRead,
      decode: anyDecode,
      // Text files, but not locked ones (their text is ciphertext).
      isText: names.searchesText,
      measure: worker.measure,
      projectOf: (root) => (typeof projects[root] === 'string' ? projects[root].slice(0, 200) : ''),
      relative: (root, p) => (isRemote(root) ? path.posix.relative(remoteFiles.parseUri(root).path, remoteFiles.parseUri(p).path) : path.relative(root, p).split(path.sep).join('/')),
      hidden: Boolean(opts.hidden),
      signal: controller.signal,
      maxFiles: onServers ? 1500 : 4000,
      timeLimit: onServers ? 15000 : 10000,
      concurrency: roots.some((d) => isRemote(d) && remote.isFtp(d)) ? 1 : 4,
    });
  } finally {
    worker.close();
    if (askSearches.get(searchId) === controller) askSearches.delete(searchId);
  }
}));
ipcMain.handle('ask:stop', guard((_e, searchId) => void askSearches.get(searchId)?.abort()));
// A tracker item found by asking opens in the Tracker app when it is installed (tracker-app://),
// else in the tracker's web app (`webUrl`, an https address the page gives).
ipcMain.handle('tracker:open-item', guard(async (_e, id, webUrl) => {
  if (typeof id !== 'string' || !/^[\w.-]{1,100}$/.test(id)) throw new Error('Not an item id.');
  if (app.getApplicationNameForProtocol?.('tracker-app://')) {
    await shell.openExternal(`tracker-app://item/${id}`);
    return 'app';
  }
  if (typeof webUrl === 'string' && isSafeExternal(webUrl)) {
    await shell.openExternal(webUrl);
    return 'web';
  }
  return null;
}));

// ---- Code across the folders shown (F12 in other files, Ctrl+T), here and on servers ----
// Listed and read through the same calls as the folders view: links are not followed here.
const anyList = async (d) =>
  isRemote(d) ? (await remote.list(d)).entries : folders.listFolder(d).entries.map((e) => (e.dir && fs.lstatSync(e.path).isSymbolicLink() ? { ...e, link: true } : e));
const anyRead = (p) => (isRemote(p) ? remote.readBytes(p, 2 * 1024 * 1024) : fs.promises.readFile(p));
const anyDecode = (bytes) => disk.decode(bytes).text;
// The folders that can be read now: picked ones here, and servers that are connected.
const usableRoots = (dirs) =>
  (Array.isArray(dirs) ? dirs : []).filter((d) => {
    if (typeof d !== 'string') return false;
    if (isRemote(d)) return remote.isConnected(remoteFiles.parseUri(d).id);
    try {
      checkDir(d);
      return true;
    } catch {
      return false;
    }
  });
ipcMain.handle('code:declarations', guard(async (_e, dirs, word) => {
  const { codeNav, outline, search } = await loadAppModules();
  if (typeof word !== 'string' || !new RegExp(`^[${search.WORD_CHARS}_$-]{1,100}$`, 'u').test(word)) return { found: [], truncated: false };
  const roots = usableRoots(dirs);
  return findDeclarations({
    roots,
    list: anyList,
    read: anyRead,
    decode: anyDecode,
    isCode: (name) => Boolean(outline.languageForName(name)),
    kindOf: codeNav.declarationKind,
    word,
    concurrency: roots.some(isRemote) ? 4 : 8,
  });
}));
let symbolIndex = null;
const symbolReads = new Map(); // folder → { at, promise, truncated }
ipcMain.handle('code:symbols', guard(async (_e, dirs, query = '') => {
  const { outline, search } = await loadAppModules();
  symbolIndex ??= createSymbolIndex({ list: anyList, read: anyRead, decode: anyDecode, outline: outline.outline, languageFor: outline.languageForName, score: search.fuzzyScore });
  const roots = usableRoots(dirs);
  let truncated = false;
  await Promise.all(
    roots.map(async (root) => {
      let known = symbolReads.get(root);
      // Read again when asked after a while (only files that changed are read).
      if (!known || (!known.promise && Date.now() - known.at > 20_000)) {
        const onServer = isRemote(root);
        const entry = { at: Date.now(), promise: null, truncated: false };
        entry.promise = symbolIndex
          .refresh(root, { concurrency: onServer ? remote.concurrency(root) : 8, maxFiles: onServer ? 1500 : 6000 })
          .then((r) => void (entry.truncated = r.truncated))
          .catch(() => {})
          .finally(() => {
            entry.promise = null;
            entry.at = Date.now();
          });
        symbolReads.set(root, entry);
        known = entry;
      }
      if (known.promise) await known.promise;
      truncated ||= known.truncated;
    }),
  );
  return { symbols: symbolIndex.query(roots, String(query).slice(0, 200), { limit: 200 }), truncated };
}));

// ---- Replace in a folder: the files Find in a folder found ----
// Each file is read, replaced and written back only if it did not change since it was read;
// what it held is kept for Undo (which also writes only over what it wrote).
const replaceUndos = new Map(); // id → [{ path, before: { text, eol, bom, encoding }, mtimeMs, size }]
const underDir = (p, dir) => {
  if (isRemote(dir)) {
    if (!isRemote(p)) return false;
    const a = remoteFiles.parseUri(p);
    const b = remoteFiles.parseUri(dir);
    return a.id === b.id && `${a.path}/`.startsWith(`${b.path.replace(/\/+$/, '')}/`);
  }
  return !isRemote(p) && folders.isInside(path.resolve(dir), path.resolve(p));
};
ipcMain.handle('folder:replace', guard(async (_e, dir, query, opts = {}, replacement = '', paths = []) => {
  if (typeof query !== 'string' || !query) throw new Error('Type what to find.');
  if (typeof replacement !== 'string') throw new Error('Type what to put instead.');
  checkList(paths);
  const { replace, lineEndings } = await loadAppModules();
  const options = { caseSensitive: Boolean(opts.caseSensitive), wholeWord: Boolean(opts.wholeWord), regex: Boolean(opts.regex) };
  if (!isRemote(dir)) checkDir(dir);
  const done = [];
  const skipped = [];
  const undo = [];
  for (const p of paths) {
    if (typeof p !== 'string' || !underDir(p, dir)) continue;
    try {
      const read = isRemote(p) ? await remote.read(p) : disk.readTextFile(checkFile(p));
      if (read.truncated) {
        skipped.push({ path: p, reason: 'too large' });
        continue;
      }
      const { text, count } = replace.replaceAll(read.text, query, options, replacement);
      if (!count) continue;
      // A file with mixed line endings keeps each line's own (new lines get its most common).
      const format = { eol: read.eol, bom: read.bom, encoding: read.encoding, eols: read.eols ? lineEndings.keepEols(read.text, read.eols, text, read.eol) : '' };
      const written = isRemote(p) ? await remote.write(p, text, { ...format, expectedMtime: read.mtimeMs, expectedSize: read.size }) : disk.writeTextFile(p, text, { ...format, expectedMtime: read.mtimeMs });
      if (written.conflict) {
        skipped.push({ path: p, reason: 'changed meanwhile' });
        continue;
      }
      undo.push({ path: p, before: { text: read.text, ...format, eols: read.eols ?? '' }, mtimeMs: written.mtimeMs, size: written.size });
      done.push({ path: p, count });
    } catch (err) {
      skipped.push({ path: p, reason: err.message });
    }
  }
  const id = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  if (undo.length) replaceUndos.set(id, undo);
  // The last few can be undone.
  while (replaceUndos.size > 10) replaceUndos.delete(replaceUndos.keys().next().value);
  return { id: undo.length ? id : null, files: done, total: done.reduce((n, f) => n + f.count, 0), skipped };
}));
ipcMain.handle('folder:replace-undo', guard(async (_e, id) => {
  const undo = replaceUndos.get(id);
  if (!undo) throw new Error('That can no longer be undone.');
  replaceUndos.delete(id);
  const restored = [];
  const skipped = [];
  for (const u of undo) {
    try {
      const written = isRemote(u.path)
        ? await remote.write(u.path, u.before.text, { ...u.before, expectedMtime: u.mtimeMs, expectedSize: u.size })
        : disk.writeTextFile(checkFile(u.path), u.before.text, { ...u.before, expectedMtime: u.mtimeMs });
      if (written.conflict) skipped.push({ path: u.path, reason: 'changed since' });
      else restored.push(u.path);
    } catch (err) {
      skipped.push({ path: u.path, reason: err.message });
    }
  }
  return { restored, skipped };
}));

// ---- Line endings of many files (Folders → Line endings: Windows (CRLF) / Unix (LF)) ----
// The page names files and folders it shows (checked here; a server's through remote.cjs) and a
// job id; the scan (a dry run: each text file's line endings) is kept here by that id, and the
// conversion works on its list, so the page never names the files to write. Each file is written
// only if unchanged since read; what it held is kept for Undo (the last few), which writes back
// only over what it wrote. Open tabs with unsaved edits (`skip`) are left out.
const eolScans = new Map(); // job id → { files: [{ path, eol, size }] } (the last few)
const eolUndos = new Map(); // undo id → [{ path, before, mtimeMs, size }]
const eolJobs = new Map(); // job id → AbortController
const eolSkip = (skip) => new Set((Array.isArray(skip) ? skip : []).filter((p) => typeof p === 'string'));
const eolRead = (p) => (isRemote(p) ? remote.read(p) : disk.readTextFile(checkFile(p)));
const eolWrite = (p, text, opts) => (isRemote(p) ? remote.write(p, text, opts) : disk.writeTextFile(checkFile(p), text, opts));
function eolJob(event, id) {
  if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id) || eolJobs.has(id)) throw new Error('Not allowed');
  const controller = new AbortController();
  eolJobs.set(id, controller);
  const sender = event.sender;
  let last = 0;
  const onProgress = ({ done, total }) => {
    const now = Date.now();
    if (now - last < 200 && done < total) return;
    last = now;
    if (!sender.isDestroyed()) sender.send('folder:eol-progress', { id, done, total });
  };
  return { signal: controller.signal, onProgress, end: () => eolJobs.delete(id) };
}
ipcMain.handle('folder:eol-scan', guard(async (event, id, paths, opts = {}) => {
  checkList(paths);
  const onServer = isRemote(paths[0]);
  if (paths.some((p) => typeof p !== 'string' || isRemote(p) !== onServer)) throw new Error('Pick files in one place at a time.');
  if (!onServer) paths.forEach(checkFile);
  const { folders: names } = await loadAppModules();
  const job = eolJob(event, id);
  try {
    const found = await eolFiles({
      paths,
      stat: onServer
        ? (p) => remote.entry(p)
        : (p) => {
            const st = fs.lstatSync(p);
            return { dir: st.isDirectory(), size: st.size, link: st.isSymbolicLink() };
          },
      // Links are not followed, so the walk stays inside what was picked.
      list: onServer
        ? async (d) => (await remote.list(d)).entries
        : async (d) =>
            (await fs.promises.readdir(d, { withFileTypes: true }))
              .filter((e) => !e.isSymbolicLink() && (e.isDirectory() || e.isFile()))
              .map((e) => ({ name: e.name, path: path.join(d, e.name), dir: e.isDirectory(), size: e.isFile() ? fs.statSync(path.join(d, e.name)).size : 0 })),
      // Text files the editor opens, but not locked ones (their text is ciphertext).
      isText: names.searchesText,
      skip: [...eolSkip(opts?.skip)],
      hidden: Boolean(opts?.hidden),
      maxFiles: onServer ? 2000 : 20000,
      maxSize: onServer ? 2 * 1024 * 1024 : 5 * 1024 * 1024,
      signal: job.signal,
      concurrency: onServer ? remote.concurrency(paths[0]) : 8,
    });
    const scan = await eolScan({ files: found.files, read: eolRead, signal: job.signal, onProgress: job.onProgress, concurrency: onServer ? remote.concurrency(paths[0]) : 8 });
    eolScans.set(id, { files: scan.files });
    while (eolScans.size > 5) eolScans.delete(eolScans.keys().next().value);
    return { files: scan.files, skipped: { ...found.skipped, ...scan.skipped }, truncated: found.truncated, stopped: found.stopped || scan.stopped };
  } finally {
    job.end();
  }
}));
// `id` the scan's; `jobId` this conversion's (progress and Stop).
ipcMain.handle('folder:eol-convert', guard(async (event, id, jobId, eol, opts = {}) => {
  const scan = eolScans.get(id);
  if (!scan) throw new Error('Count the files again first.');
  const skip = eolSkip(opts?.skip);
  const files = scan.files.filter((f) => f.eol !== eol && f.eol !== 'none' && !skip.has(f.path));
  const job = eolJob(event, jobId);
  try {
    const result = await eolConvert({ files, eol, read: eolRead, write: eolWrite, signal: job.signal, onProgress: job.onProgress });
    const undoId = result.undo.length ? `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` : null;
    if (undoId) eolUndos.set(undoId, result.undo);
    while (eolUndos.size > 10) eolUndos.delete(eolUndos.keys().next().value);
    eolScans.delete(id);
    // Pages served from those folders reload (Run's browser page, the preview with its scripts).
    for (const p of result.done) if (!isRemote(p)) previewHost?.changed(p);
    return { undoId, done: result.done, right: result.right, skipped: [...result.skipped, ...[...skip].filter((p) => scan.files.some((f) => f.path === p && f.eol !== eol && f.eol !== 'none')).map((p) => ({ path: p, reason: 'open with unsaved edits' }))], undoable: result.undoable, stopped: result.stopped };
  } finally {
    job.end();
  }
}));
ipcMain.handle('folder:eol-undo', guard(async (_e, undoId) => {
  const undo = eolUndos.get(undoId);
  if (!undo) throw new Error('That can no longer be undone.');
  eolUndos.delete(undoId);
  return eolUndo({ undo, write: eolWrite });
}));
ipcMain.handle('folder:eol-stop', guard((_e, id) => {
  eolJobs.get(id)?.abort();
  return true;
}));

// ---- Git: folders on this computer, on SSH servers and in places (Docker, WSL) ----
// Reading (status, a file at HEAD) and, asked by the person in the page, the commands that
// change the repository a folder they opened is in (git.cjs `act`: stage, commit, branches,
// stash, fetch, pull, push…). The page names a folder (checked here, or a remote:// one on a
// connection with a shell) and paths inside the repository, never a command; git.cjs checks every
// name it passes on, and on a server or in a place no value ever becomes shell text (shellRunner:
// a fixed script, its values base64-encoded, through remote.cjs runArgs).
const gitTools = new Map(); // 'local', a connection's id, or `<id>:quiet` → git.cjs's tool (each with its runner)
/**
 * The git tool for this computer (`id` null) or a connection. `quiet`: for the reads made when a
 * folder or tab shows (status, HEAD), which never connect to a server by themselves (nor ask for
 * its password): a server not connected now is `offline` to them.
 */
async function gitTool(id = null, { quiet = false } = {}) {
  const key = id ? `${id}${quiet ? ':quiet' : ''}` : 'local';
  if (gitTools.has(key)) return gitTools.get(key);
  const { gitStatus } = await loadAppModules();
  const runner = id ? shellRunner({ run: (script, args, opts) => remote.runArgs(id, script, args, { ...opts, what: 'Git', connect: !quiet }), where: () => gitPlaceName(id) }) : null;
  const tool = createGit({ parseStatus: gitStatus.parseStatus, parse: { parseBranches: gitStatus.parseBranches, parseStashes: gitStatus.parseStashes, parseBlame: gitStatus.parseBlame, parseHistory: gitStatus.parseHistory }, runner });
  if (!gitTools.has(key)) gitTools.set(key, tool);
  return gitTools.get(key);
}
// "build-box", "web-1 (Docker)", "Ubuntu (WSL)": where Git ran, in its messages.
const gitPlaceName = (id) => {
  const c = remote.describe(id);
  return !c ? 'the server' : c.protocol === 'docker' ? `${c.name} (Docker)` : c.protocol === 'wsl' ? `${c.name} (WSL)` : c.name;
};
// For the model's picture of the repository and the page's words: { kind: 'ssh'|'docker'|'wsl', name }.
const gitPlaceOf = (id) => {
  const c = remote.describe(id);
  return c ? { kind: c.protocol === 'sftp' ? 'ssh' : c.protocol, name: c.name } : null;
};
/**
 * Where a Git call goes: a folder (or with `file`, a file) on this computer, checked as every
 * page path is, or a remote:// one on a connection that has a shell (SFTP or a place; FTP has
 * none: an error with `noShell`). { tool, at (the path where git runs), uri (a path there → as
 * the page names it), id }. With `connected`, a server not connected now answers { offline }
 * (status and HEAD reads never connect by themselves).
 */
async function gitTarget(p, { file = false, connected = false } = {}) {
  if (typeof p !== 'string' || !p) throw new Error(file ? 'Not a file' : 'Not a folder');
  if (!isRemote(p)) {
    if (file) checkFile(p);
    else checkDir(p);
    return { tool: await gitTool(null), at: p, uri: (x) => x, id: null };
  }
  const { id, path: at } = remoteFiles.parseUri(p);
  const conn = remote.describe(id);
  if (!conn) throw new Error('That server is not set up here any more.');
  if (!remoteFiles.SHELL_PROTOCOLS.includes(conn.protocol)) throw Object.assign(new Error(`${conn.name} is an FTP server: Git needs a shell there (an SSH server, a Docker container or WSL).`), { noShell: true });
  if (connected && !remote.isConnected(id)) return { offline: true, id };
  return { tool: await gitTool(id, { quiet: connected }), at, uri: (x) => remoteFiles.toUri(id, x), id };
}
// A server or place that went away, or could not be reached.
const gitGone = (err) => Boolean(err?.lost || err?.offline);
const quietNoShell = (err) => {
  if (err?.noShell) return null;
  throw err;
};
ipcMain.handle('git:act', guard(async (event, dir, action) => {
  const t = await gitTarget(dir);
  let root;
  try {
    root = await t.tool.repoOf(t.at);
  } catch (err) {
    if (gitGone(err)) return { ok: false, offline: true, message: err.message, stdout: '', stderr: '' };
    throw err;
  }
  if (!root) throw new Error(t.tool.missing ? `Git is not installed ${t.id ? `on ${gitPlaceName(t.id)}` : 'on this computer'}` : 'This folder is not in a Git repository');
  const sender = event.sender;
  const pageRoot = t.uri(root);
  try {
    let result = await t.tool.act(root, action, { onProgress: (line) => !sender.isDestroyed() && sender.send('git:progress', { root: pageRoot, line }) });
    // The model's picture says where Git runs (a server's own Git, with its own sign-ins).
    if (action?.op === 'snapshot' && t.id && result) result = { ...result, place: gitPlaceOf(t.id) };
    // A file at a commit (the history view): decoded as the editor reads files.
    if (action?.op === 'file-text') result = gitFileText(result, action.path);
    // The history names the repository's top folder as the page names folders (its files open from there).
    if (action?.op === 'history' && result) result = { ...result, root: pageRoot };
    // A file's three sides in a conflict, decoded like files (the merge view shows them).
    if (action?.op === 'conflict-sides' && result) result = Object.fromEntries(Object.entries(result).map(([k, bytes]) => [k, bytes ? disk.decode(bytes) : null]));
    return { ok: true, result: typeof result === 'object' && result && 'stdout' in result ? { stdout: result.stdout, stderr: result.stderr } : result };
  } catch (err) {
    // Git's own words go back, for the page to say in its own (gitError).
    return { ok: false, message: err.message, stdout: String(err.stdout ?? ''), stderr: String(err.stderr ?? ''), ...(gitGone(err) ? { offline: true } : {}) };
  }
}));
/** A file's bytes at a commit (git.cjs file-text) → { text, rel } or { text: null, binary, rel } (not text), or null (not there). */
function gitFileText(bytes, rel) {
  if (!bytes) return null;
  try {
    return { text: disk.decode(bytes).text, rel };
  } catch {
    return { text: null, binary: true, rel };
  }
}
// One change of a file staged: the page gives the file's whole text as it should be staged
// (stageBlock); it is written with the file's own line endings and encoding.
ipcMain.handle('git:index', guard(async (_e, file) => {
  const t = await gitTarget(file, { file: true }).catch(quietNoShell);
  if (!t) return null;
  const found = await t.tool.indexBytes(t.at);
  if (!found) return null;
  try {
    return { text: disk.decode(found.bytes).text, rel: found.rel, root: t.uri(found.root) };
  } catch {
    return null;
  }
}));
ipcMain.handle('git:stage-text', guard(async (_e, file, text) => {
  if (typeof text !== 'string') throw new Error('Not a text');
  const t = await gitTarget(file, { file: true });
  let format = {};
  try {
    format = t.id ? await remote.read(file) : disk.decode(fs.readFileSync(file));
  } catch (err) {
    if (gitGone(err)) throw err;
    // gone or not text: as plain UTF-8 with LF
  }
  const done = await t.tool.setIndexBytes(t.at, disk.encode(text, format));
  return { ...done, root: t.uri(done.root) };
}));
// Blame (the editor's inline blame and its column): who changed each line of a file opened
// here, and when, for the editor's text (unsaved lines are not committed yet). The page gives the
// file (checked) and its text, never a command; the text goes to git with the file's own line
// endings and encoding (`format`: the tab's, else the file's on disk), so Git compares like with
// like. `known` ({ hash, head } of the answer before) gives { same } while nothing changed.
const textFormat = (format, file) => {
  const ok = format && ['lf', 'crlf', 'cr'].includes(format.eol) && ['utf-8', 'latin1'].includes(format.encoding ?? 'utf-8');
  // `eols`: a mixed file's line endings, a letter per line break (diskFiles.cjs).
  const eols = typeof format?.eols === 'string' && /^[CLR]*$/.test(format.eols) ? format.eols : '';
  if (ok) return { eol: format.eol, bom: Boolean(format.bom), encoding: format.encoding ?? 'utf-8', eols };
  try {
    return disk.decode(fs.readFileSync(file));
  } catch {
    return {};
  }
};
// Blame's calls: a file here or on a connection with a shell (not FTP), connected now (blame
// never connects by itself), and its repository: { t (gitTarget), root, rel } or null.
async function gitFileIn(file) {
  const t = await gitTarget(file, { file: true, connected: true }).catch(quietNoShell);
  if (!t || t.offline) return null;
  const p = t.id ? path.posix : path;
  try {
    const root = await t.tool.repoOf(p.dirname(t.at));
    if (!root) return null;
    const rel = p.relative(root, t.at).split(p.sep).join('/');
    return rel && !rel.startsWith('..') ? { t, root, rel } : null;
  } catch (err) {
    if (gitGone(err) || err.unusable) return null;
    throw err;
  }
}
// A server that went away while blame asked: nothing to show, not an error.
async function gitQuiet(fn) {
  try {
    return await fn();
  } catch (err) {
    if (gitGone(err) || err.unusable) return null;
    throw err;
  }
}
ipcMain.handle('git:blame', guard(async (_e, file, text, opts = {}) => {
  if (typeof file !== 'string' || typeof text !== 'string') return null;
  const at = await gitFileIn(file);
  if (!at) return null;
  const known = opts?.known && typeof opts.known.hash === 'string' && typeof opts.known.head === 'string' ? { hash: opts.known.hash, head: opts.known.head } : null;
  return gitQuiet(async () => {
    const res = await at.t.tool.blame(at.root, at.rel, disk.encode(text, textFormat(opts?.format, file)), { known });
    return res?.root ? { ...res, root: at.t.uri(res.root) } : res;
  });
}));
// A commit blame named, for its card: its whole message, who and when, the files it changed.
ipcMain.handle('git:commit', guard(async (_e, file, hash) => {
  if (typeof file !== 'string' || typeof hash !== 'string') return null;
  const at = await gitFileIn(file);
  return at ? gitQuiet(() => at.t.tool.commitInfo(at.root, hash)) : null;
}));
// A file of that repository at a commit (Show this commit: the file before and after it), decoded
// as the editor reads files: { text } or null when it was not there. `rel` (a path inside the
// repository: blame names the file as it was called then) defaults to the file's own.
ipcMain.handle('git:file-at', guard(async (_e, file, hash, rel = null) => {
  if (typeof file !== 'string' || typeof hash !== 'string') return null;
  const at = await gitFileIn(file);
  if (!at) return null;
  const name = typeof rel === 'string' && rel ? rel : at.rel;
  const bytes = await gitQuiet(() => at.t.tool.fileAt(at.root, hash, name));
  if (!bytes) return null;
  try {
    return { text: disk.decode(bytes).text, rel: name };
  } catch {
    return { text: null, rel: name, binary: true };
  }
}));
// Making a folder the person opened a repository (git init): what it would mean, then doing it.
// On a server or in a place where git is missing, `install` is the command that installs it
// there (typed into its terminal by the page, never run here).
ipcMain.handle('git:info', guard(async (_e, dir) => {
  const t = await gitTarget(dir).catch((err) => (err?.noShell ? { noShell: err.message } : Promise.reject(err)));
  if (t.noShell) return { installed: false, root: null, defaultBranch: '', unsupported: t.noShell };
  try {
    const info = await t.tool.info(t.at);
    // Asked again (git just installed there, a repository made): the reads ask again too.
    if (t.id) gitTools.get(`${t.id}:quiet`)?.forget();
    return { ...info, root: info.root && t.uri(info.root), ...(t.id ? { place: gitPlaceOf(t.id) } : {}) };
  } catch (err) {
    if (gitGone(err)) return { installed: null, root: null, defaultBranch: '', offline: true, message: err.message, place: gitPlaceOf(t.id) };
    // A Windows server: Git runs only on Linux and macOS servers.
    if (t.id) return { installed: false, root: null, defaultBranch: '', unsupported: err.message, place: gitPlaceOf(t.id) };
    throw err;
  }
}));
ipcMain.handle('git:init', guard(async (_e, dir, opts = {}) => {
  const t = await gitTarget(dir);
  const made = await t.tool.init(t.at, { branch: typeof opts?.branch === 'string' ? opts.branch.trim() : '' });
  // The reads' own tool forgets which folders were in no repository.
  if (t.id) gitTools.get(`${t.id}:quiet`)?.forget();
  return { ...made, root: made.root && t.uri(made.root) };
}));
// Docker here, for Dockerize: installed, its engine running (or why not), Compose and Buildx.
// docker.cjs runs `docker` with fixed arguments only; building and running are typed in a terminal.
const dockerTool = require('./docker.cjs');
ipcMain.handle('docker:info', guard(async () => dockerTool.dockerInfo({ env: dockerTool.dockerEnv(lsp.searchEnv(lsp.serverEnv(process.env), await lsp.shellPath())) })));
// Status and a file at HEAD are read when a folder or tab shows, and when the window comes back:
// on a server not connected now they answer { offline } (the page keeps what it had) rather
// than connecting by themselves.
ipcMain.handle('git:status', guard(async (_e, dir) => {
  if (typeof dir !== 'string') return null;
  const t = await gitTarget(dir, { connected: true }).catch(quietNoShell);
  if (!t) return null;
  if (t.offline) return { offline: true };
  try {
    const status = await t.tool.status(t.at);
    return status && { ...status, root: t.uri(status.root) };
  } catch (err) {
    if (gitGone(err)) return { offline: true };
    // Git cannot run there this way (a Windows server, no sh): none, quietly (git:info says why).
    if (err.unusable) return null;
    throw err;
  }
}));
ipcMain.handle('git:head', guard(async (_e, file) => {
  if (typeof file !== 'string') return null;
  const t = await gitTarget(file, { file: true, connected: true }).catch(quietNoShell);
  if (!t) return null;
  if (t.offline) return { offline: true };
  try {
    const found = await t.tool.headBytes(t.at);
    if (!found) {
      // A new file in a repository still has a branch to show.
      const root = await t.tool.repoOf((t.id ? path.posix : path).dirname(t.at));
      return root ? { text: null, root: t.uri(root), branch: await t.tool.branch(root) } : null;
    }
    let text = null;
    try {
      text = disk.decode(found.bytes).text;
    } catch {
      // not text
    }
    return { text, rel: found.rel, root: t.uri(found.root), branch: await t.tool.branch(found.root) };
  } catch (err) {
    if (gitGone(err)) return { offline: true };
    if (err.unusable) return null;
    throw err;
  }
}));
ipcMain.handle('folder:find-stop', guard((_e, searchId) => {
  folderSearches.get(searchId)?.abort();
  return true;
}));

// A folder on this computer in the system's terminal app (Windows Terminal or
// PowerShell, Terminal on macOS, the desktop's terminal on Linux).
function openSystemTerminal(dir) {
  const { spawn } = require('node:child_process');
  const candidates =
    process.platform === 'win32'
      ? // Windows Terminal reads ; in its arguments as a new command: the folder is its working folder, not an argument.
        [['wt.exe', ['-d', '.']], [process.env.ComSpec || 'cmd.exe', ['/c', 'start', '', 'powershell.exe', '-NoExit']]]
      : process.platform === 'darwin'
        ? [['open', ['-a', 'Terminal', dir]]]
        : [['x-terminal-emulator', []], ['gnome-terminal', [`--working-directory=${dir}`]], ['konsole', ['--workdir', dir]], ['xfce4-terminal', [`--working-directory=${dir}`]], ['kitty', ['--directory', dir]], ['alacritty', ['--working-directory', dir]], ['xterm', []]];
  const tryOne = ([cmd, args]) =>
    new Promise((resolve) => {
      try {
        const child = spawn(cmd, args, { cwd: dir, detached: true, stdio: 'ignore' });
        child.once('error', () => resolve(false));
        child.once('spawn', () => {
          child.unref();
          resolve(true);
        });
      } catch {
        resolve(false);
      }
    });
  return (async () => {
    for (const candidate of candidates) if (await tryOne(candidate)) return true;
    throw new Error('No terminal app was found on this computer.');
  })();
}
ipcMain.handle('folder:terminal', guard((_e, dir) => {
  if (isRemote(dir)) throw new Error('Terminals on servers open in the editor.');
  return openSystemTerminal(checkDir(dir));
}));
// Paste in the page as Ctrl+V does, so the Paste button gets the files copied in other apps.
ipcMain.handle('edit:paste', guard((event) => event.sender.paste()));

// Windows and Linux show the hidden menu bar when Alt is let go, even when Alt was held for
// something else: a column selection with the mouse (Alt+drag) or a shortcut. The page says
// when the mouse was used with Alt; `before-input-event` in createWindow sees the keys.
let altUsed = false;
ipcMain.on('menu:alt-used', (event) => {
  if (fromApp(event)) altUsed = true;
});

// ---- Dragging a tab out to other apps ------------------------------------------
// A real file drag: a file on disk is dragged as itself, an editor file as a
// copy written to a temporary folder. The other app decides what a drop does:
// the desktop or a folder keeps a copy, a terminal (Claude Code) pastes the
// path, the Claude app attaches the file.

const DRAG_DIR = path.join(os.tmpdir(), 'Tracker Editor drag');
let dragIcon = null;
const iconForDrag = () => (dragIcon ??= nativeImage.createFromPath(path.join(APP_DIR, 'icons', 'icon-192.png')).resize({ width: 32, height: 32 }));

ipcMain.on('drag:start', (event, item = {}) => {
  if (!fromApp(event)) return;
  let files;
  try {
    // { paths } several files and folders on disk, { path } one, or { name, text, eol } for a copy
    // (eol: the line endings the page chose for it on this computer).
    if (Array.isArray(item.paths) && item.paths.length) files = item.paths.slice(0, 1000).map(checkFile);
    else files = [item.path ? checkFile(item.path) : folders.writeExport(DRAG_DIR, item.name, disk.newFileText(String(item.text ?? ''), item.eol))];
  } catch (err) {
    event.sender.send('drag:end', { error: err.message });
    return;
  }
  event.sender.startDrag({ file: files[0], files, icon: iconForDrag() });
  // Windows and Linux return when the drop is done; the page also clears it on its own.
  if (!event.sender.isDestroyed()) event.sender.send('drag:end', { files });
});

// ---- Typing into another window ----------------------------------------------
// For remote desktops that block pasting: key presses into whichever window has
// the focus when the countdown ends (typer.cjs). One at a time.

let typing = null;

ipcMain.handle('type:start', guard(async (event, text, opts = {}) => {
  if (typeof text !== 'string' || !text) throw new Error('Nothing to type');
  if (typing) throw new Error('Already typing');
  const delay = Math.min(200, Math.max(1, Number(opts.delay) || 15));
  const wait = Math.min(30000, Math.max(1000, Number(opts.wait) || 5000));
  // This window's handle, so Windows never types into the editor itself.
  const handle = mainWindow?.getNativeWindowHandle();
  const self = process.platform === 'win32' && handle ? (handle.length >= 8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE())).toString() : '0';
  const sender = event.sender;
  typing = startTyping(text, { delay, at: Date.now() + wait, self, unicode: Boolean(opts.unicode), lineStart: Boolean(opts.lineStart) }, {
    onProgress: (n) => !sender.isDestroyed() && sender.send('type:progress', n),
    isSelfFocused: () => Boolean(mainWindow?.isFocused()),
  });
  if (opts.minimize) mainWindow?.minimize();
  try {
    return await typing.done;
  } finally {
    typing = null;
  }
}));

ipcMain.on('type:stop', (event) => {
  if (fromApp(event)) typing?.cancel();
});

// ---- Model requests (Ollama, LM Studio, a model service, …) ------------------
// Made here rather than in the page so the server needs no CORS settings.
// The body streams back to the page in chunks.

const requests = new Map(); // id → AbortController

ipcMain.handle('llm:request', guard(async (event, id, url, init) => {
  const target = new URL(url);
  if (!['http:', 'https:'].includes(target.protocol)) throw new Error('Only http and https model servers are supported');
  const controller = new AbortController();
  requests.set(id, controller);
  let res;
  try {
    // Chromium's network stack: the system's certificates and proxy, as at work.
    res = await net.fetch(target.href, { method: init.method, headers: init.headers, body: init.body ?? undefined, signal: controller.signal, bypassCustomProtocolHandlers: true });
  } catch (err) {
    requests.delete(id);
    const refused = err?.cause?.code === 'ECONNREFUSED' || /ERR_CONNECTION_REFUSED/.test(err?.message ?? '');
    throw new Error(refused ? `Nothing is listening at ${target.origin}` : (err?.message ?? 'Request failed'));
  }
  const sender = event.sender;
  (async () => {
    try {
      if (res.body) for await (const chunk of res.body) if (!sender.isDestroyed()) sender.send('llm:chunk', id, chunk, false, null);
      if (!sender.isDestroyed()) sender.send('llm:chunk', id, null, true, null);
    } catch (err) {
      if (!sender.isDestroyed()) sender.send('llm:chunk', id, null, true, err?.name === 'AbortError' ? 'Stopped' : (err?.message ?? 'Stream failed'));
    } finally {
      requests.delete(id);
    }
  })();
  return { status: res.status, statusText: res.statusText, headers: Object.fromEntries(res.headers) };
}));

ipcMain.on('llm:abort', (event, id) => {
  if (fromApp(event)) requests.get(id)?.abort();
});

// ---- Answers from a model service, by webhook --------------------------------
// For services that answer later (see asyncLlm.js): they POST each task's
// events here. With a webhook secret set, the body must carry its HMAC-SHA256
// (hex, in the profile's signature header); anything else is refused.

let hook = null; // { server, port, path, header, sender }

function onHook(req, res) {
  if (req.method !== 'POST' || new URL(req.url, 'http://localhost').pathname !== hook.path) {
    res.writeHead(404).end();
    return;
  }
  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > 2 * 1024 * 1024) req.destroy();
    else chunks.push(chunk);
  });
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const secret = getSecret('llm-webhook-secret');
    if (secret) {
      const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
      const got = String(req.headers[hook.header.toLowerCase()] ?? '').trim().replace(/^sha256=/i, '').toLowerCase();
      if (got.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected))) {
        res.writeHead(401).end();
        return;
      }
    }
    // Answered at once: services wait only a few seconds.
    res.writeHead(204).end();
    let data;
    try {
      data = JSON.parse(body.toString('utf8'));
    } catch {
      return;
    }
    if (hook && !hook.sender.isDestroyed()) hook.sender.send('webhook:event', data);
  });
}

ipcMain.handle('webhook:listen', guard(async (event, opts = {}) => {
  const port = Number(opts.port);
  const hookPath = String(opts.path || '/llm-webhook');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Use a port between 1024 and 65535.');
  if (!hookPath.startsWith('/')) throw new Error('The webhook path must start with /.');
  const header = String(opts.signatureHeader || 'X-Signature');
  if (hook?.port === port) {
    Object.assign(hook, { path: hookPath, header, sender: event.sender });
    return { port };
  }
  hook?.server.close();
  hook = null;
  const server = http.createServer(onHook);
  await new Promise((resolve, reject) => {
    server.once('error', (err) => reject(new Error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use on this computer.` : err.message)));
    server.listen(port, '0.0.0.0', resolve);
  });
  hook = { server, port, path: hookPath, header, sender: event.sender };
  return { port };
}));

ipcMain.handle('webhook:close', guard(() => {
  hook?.server.close();
  hook = null;
  return true;
}));

// ---- Desktop preferences: tray, quick capture, clipboard history ------------
// Kept by the main process (prefs.json), which needs them before the page loads.

const DEFAULT_CAPTURE = 'CommandOrControl+Alt+N';
const DEFAULT_SNIP = 'CommandOrControl+Alt+O';
let prefs = null;
function loadPrefs() {
  const saved = readJson('prefs.json', {});
  prefs = {
    background: Boolean(saved.background),
    capture: { enabled: false, shortcut: DEFAULT_CAPTURE, ...saved.capture },
    snip: { enabled: false, shortcut: DEFAULT_SNIP, ...saved.snip },
    clipboard: { enabled: false, max: clips.DEFAULT_MAX, ...saved.clipboard },
    toldAboutTray: Boolean(saved.toldAboutTray),
    // Windows: Open with / Edit with Tinta (on by default where installed; the portable app asks).
    shell: { enabled: saved.shell?.enabled ?? !process.env.PORTABLE_EXECUTABLE_FILE, applied: saved.shell?.applied ?? '' },
    // The tinta command (cliCommand.cjs): `enabled` null until installed or removed in Settings
    // (cliEnabled: then on in Windows' installed app only); `applied`: the program its scripts name.
    cli: {
      enabled: typeof saved.cli?.enabled === 'boolean' ? saved.cli.enabled : null,
      applied: typeof saved.cli?.applied === 'string' ? saved.cli.applied : '',
    },
    // Language servers the person added (lsp:custom-save); ones that no longer check out are dropped.
    lspCustom: (Array.isArray(saved.lspCustom) ? saved.lspCustom : []).flatMap((c) => {
      try {
        return [lsp.cleanCustom(c)];
      } catch {
        return [];
      }
    }),
    // Projects' settings files trusted or not (project:trust), by path with their text's hash.
    projectTrust: projectSettings.cleanTrust(saved.projectTrust),
    // The floating file's window: on top or not, and where it was left.
    float: cleanFloat(saved.float),
    // Using this computer from a phone (remoteHost.cjs): off until turned on.
    remote: cleanRemote(saved.remote),
  };
  // The computer's id and the relay's room are made once and kept.
  if (!saved.remote?.id && process.versions.electron && !globalThis.__trackerAndroid) writeJson('prefs.json', prefs);
}
function cleanFloat(f) {
  const b = f?.bounds;
  const num = (n) => Number.isFinite(n) ? Math.round(n) : null;
  const bounds = b && [b.x, b.y, b.width, b.height].every((n) => num(n) !== null) ? { x: num(b.x), y: num(b.y), width: num(b.width), height: num(b.height) } : null;
  return { onTop: f?.onTop !== false, ...(bounds ? { bounds } : {}) };
}
const prefsState = () => ({
  background: prefs.background,
  capture: { ...prefs.capture, status: shortcutStatus.capture },
  snip: { ...prefs.snip, status: shortcutStatus.snip },
  clipboard: { ...prefs.clipboard, encrypted: safeStorage.isEncryptionAvailable() },
  tray: Boolean(tray),
  shell: process.platform === 'win32' ? { enabled: prefs.shell.enabled, error: shellError } : null,
});

ipcMain.handle('prefs:get', guard(() => prefsState()));
ipcMain.handle('prefs:set', guard(async (_e, patch = {}) => {
  if ('background' in patch) prefs.background = Boolean(patch.background);
  for (const name of ['capture', 'snip']) {
    if (!patch[name]) continue;
    const { enabled, shortcut } = patch[name];
    if (enabled !== undefined) prefs[name].enabled = Boolean(enabled);
    if (typeof shortcut === 'string' && shortcut.trim()) prefs[name].shortcut = shortcut.trim().slice(0, 60);
  }
  if (patch.shell && process.platform === 'win32') prefs.shell.enabled = Boolean(patch.shell.enabled);
  if (patch.clipboard) {
    const { enabled, max } = patch.clipboard;
    if (enabled !== undefined) {
      prefs.clipboard.enabled = Boolean(enabled);
      // Turning it off forgets the history.
      if (!prefs.clipboard.enabled) setClips([]);
    }
    if (max !== undefined) prefs.clipboard.max = Math.min(500, Math.max(5, Math.round(Number(max)) || clips.DEFAULT_MAX));
  }
  writeJson('prefs.json', prefs);
  applyPrefs();
  if (patch.shell) await applyShellIntegration();
  return prefsState();
}));

// Windows: registers (or removes) the app as an editor in Explorer, when that changed or the
// program moved (an update to another folder, the portable exe somewhere else).
let shellError = '';
async function applyShellIntegration() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  const want = prefs.shell.enabled ? exe : '';
  if (prefs.shell.applied === want) return;
  try {
    // Moved: the old program's entries go first.
    if (prefs.shell.applied && prefs.shell.applied !== want) await shellIntegration.importReg(shellIntegration.regFile(prefs.shell.applied, { on: false }));
    if (want) await shellIntegration.importReg(shellIntegration.regFile(want));
    prefs.shell.applied = want;
    shellError = '';
    writeJson('prefs.json', prefs);
  } catch (err) {
    shellError = err.message;
  }
}

// Windows: shortcuts and a taskbar pin still naming the program's old file (Tracker Editor.exe until
// 0.53) point at this one again (shortcutRepair.cjs): a pin naming a file that is gone shows a blank
// icon, and Tinta's window shows under it. The installed app only (the portable exe's file is a
// temporary copy).
function repairOldShortcuts() {
  if (process.platform !== 'win32' || !app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return;
  try {
    const repaired = shortcutRepair.repairShortcuts({
      shell,
      fs,
      exe: process.execPath,
      appId: APP_USER_MODEL_ID,
      formerExes: shellIntegration.FORMER_EXES,
      folders: shortcutRepair.shortcutFolders(process.env, { desktop: app.getPath('desktop') }),
    });
    if (repaired.length) console.log(`Shortcuts pointed at ${process.execPath}: ${repaired.join(', ')}`);
  } catch (err) {
    console.error('Repairing shortcuts:', err);
  }
}

// ---- The tinta command: `tinta file` in any terminal (cliCommand.cjs) ------------------
// Its scripts are in <userData>/bin and name this copy of Tinta; Settings → Desktop installs and
// removes it (cli:*). Not on the phone (its Node.js has no real `process.versions.electron`).
const cliBinDir = () => path.join(app.getPath('userData'), 'bin');
// Not decided in Settings yet: on in Windows' installed app (not the portable exe, whose own default
// must not stay in prefs.json for the installed one).
const cliEnabled = () => prefs?.cli?.enabled ?? (process.platform === 'win32' && app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE);
let cliTool;
function cliCommandTool() {
  if (cliTool !== undefined) return cliTool;
  cliTool = null;
  if (!process.versions.electron) return cliTool;
  const launch = cliCommand.launchOf({ execPath: process.execPath, env: process.env, appPath: app.getAppPath(), defaultApp: Boolean(process.defaultApp), noSandbox: app.commandLine.hasSwitch('no-sandbox') });
  cliTool = cliCommand.createCliCommand({ binDir: cliBinDir(), launch, applied: () => prefs.cli.applied, loginPath: () => lsp.shellPath(), editor: tintaEditFor(tintaEdit.targetOf(process.platform, process.arch)) });
  if (cliTool) cliTool.launch = launch;
  return cliTool;
}
async function cliAnswer(work) {
  const tool = cliCommandTool();
  if (!tool) return null;
  let error = '';
  try {
    await work(tool);
  } catch (err) {
    error = err.message;
  }
  writeJson('prefs.json', prefs);
  return { ...(await tool.status()), ...(error ? { error } : {}) };
}
ipcMain.handle('cli:status', guard(async () => (cliCommandTool() ? cliCommandTool().status() : null)));
ipcMain.handle('cli:install', guard(() =>
  cliAnswer(async (tool) => {
    await tool.install();
    prefs.cli = { enabled: true, applied: tool.launch.exe };
  }),
));
ipcMain.handle('cli:remove', guard(() =>
  cliAnswer(async (tool) => {
    await tool.remove();
    prefs.cli = { enabled: false, applied: '' };
  }),
));
// At start: put in by default (Windows' installed app, the first time), or its scripts written again
// when this copy moved (the program they named is gone: a portable exe or an AppImage somewhere
// else) or this version writes them otherwise. Another copy that still exists keeps it; Settings
// offers "Use this copy".
async function applyCliCommand() {
  const tool = app.isPackaged && cliCommandTool();
  const { applied } = prefs.cli;
  if (!tool || !cliEnabled()) return;
  if (applied === tool.launch.exe ? tool.scriptsCurrent() : applied && fs.existsSync(applied)) return;
  try {
    await tool.install({ scriptOnly: Boolean(applied) });
    prefs.cli.applied = tool.launch.exe;
    writeJson('prefs.json', prefs);
  } catch (err) {
    console.warn('The tinta command was not put in', err);
  }
}
// Tinta's own terminals find it at once: its environment does not change when the system's does.
const cliTerminalEnv = () => (cliEnabled() && fs.existsSync(path.join(cliBinDir(), cliCommand.NAME)) ? cliCommand.withBinOnPath(process.env, cliBinDir(), process.platform) : process.env);

function applyPrefs() {
  registerShortcuts();
  watchClipboard();
  updateTray();
}

// ---- Background mode (system tray) --------------------------------------------

let tray = null;
function updateTray() {
  if (!prefs.background) {
    tray?.destroy();
    tray = null;
    return;
  }
  try {
    if (!tray) {
      tray = new Tray(nativeImage.createFromPath(path.join(APP_DIR, 'icons', 'icon-192.png')).resize({ width: 18, height: 18 }));
      tray.setToolTip('Tinta');
      tray.on('click', showWindow);
    }
  } catch (err) {
    console.warn('System tray is not available', err);
    tray = null;
    return;
  }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Tinta', click: showWindow },
      { label: 'Quick Capture', accelerator: prefs.capture.enabled ? prefs.capture.shortcut : undefined, registerAccelerator: false, click: openCapture },
      { label: 'Text from a Screenshot', accelerator: prefs.snip.enabled ? prefs.snip.shortcut : undefined, registerAccelerator: false, click: snipFromShortcut },
      { label: 'Clipboard History', enabled: prefs.clipboard.enabled, click: () => send('clipboard-history') },
      { type: 'separator' },
      { label: 'Quit Tinta', click: () => app.quit() },
    ]),
  );
}

// ---- Quick capture: a small window from a global shortcut ----------------------
// What is written there goes to the main window (a new note, or the Inbox note),
// through captures.json so nothing is lost if that window is not up yet.

let captureWindow = null;
let captureDraft = '';
const pendingCaptures = [];

// Global shortcuts: quick capture and text from a screenshot. Status per
// shortcut: 'ok' | 'taken' (another app has it) | 'invalid' | 'off'.
const shortcutStatus = { capture: 'off', snip: 'off' };
const registered = {};
function registerShortcuts() {
  const actions = { capture: openCapture, snip: snipFromShortcut };
  for (const name of Object.keys(actions)) {
    if (registered[name]) globalShortcut.unregister(registered[name]);
    registered[name] = null;
    shortcutStatus[name] = 'off';
  }
  for (const [name, run] of Object.entries(actions)) {
    const { enabled, shortcut } = prefs[name];
    if (!enabled) continue;
    try {
      if (Object.values(registered).includes(shortcut)) shortcutStatus[name] = 'taken';
      else if (globalShortcut.register(shortcut, run)) {
        registered[name] = shortcut;
        shortcutStatus[name] = 'ok';
      } else shortcutStatus[name] = 'taken';
    } catch {
      shortcutStatus[name] = 'invalid';
    }
  }
}

function openCapture() {
  if (captureWindow) {
    captureWindow.show();
    captureWindow.focus();
    return;
  }
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(560, area.width - 40);
  const height = 300;
  captureWindow = new BrowserWindow({
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + area.height * 0.2),
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    title: 'Quick capture',
    backgroundColor: '#f6f5f1',
    webPreferences: {
      preload: path.join(__dirname, 'capturePreload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });
  captureWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  captureWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  captureWindow.once('ready-to-show', () => {
    captureWindow.show();
    captureWindow.focus();
  });
  captureWindow.on('closed', () => {
    captureWindow = null;
  });
  captureWindow.loadURL(`${APP_ORIGIN}/capture.html`);
}

const fromCapture = (event) => captureWindow && event.sender === captureWindow.webContents;
ipcMain.handle('capture:open', guard(() => openCapture()));
ipcMain.handle('capture:draft', guard(() => captureDraft));
ipcMain.handle('capture:keep-draft', guard((_e, text) => {
  captureDraft = String(text ?? '').slice(0, clips.MAX_TEXT);
  return true;
}));
ipcMain.handle('capture:close', guard((event) => fromCapture(event) && captureWindow.close()));
ipcMain.handle('capture:submit', guard((event, entry) => {
  const text = String(entry?.text ?? '');
  if (!fromCapture(event) || !text.trim()) return false;
  pendingCaptures.push({ text: text.slice(0, 1_000_000), mode: entry.mode === 'inbox' ? 'inbox' : 'new', at: Date.now() });
  writeJson('captures.json', pendingCaptures);
  captureDraft = '';
  captureWindow.close();
  // A window that is still loading takes them when it starts.
  if (!mainWindow) createWindow();
  else if (!mainWindow.webContents.isLoading()) mainWindow.webContents.send('command', 'captures');
  return true;
}));
// The main window takes what was captured.
ipcMain.handle('capture:take', guard((event) => {
  if (event.sender !== mainWindow?.webContents) return [];
  const taken = pendingCaptures.splice(0);
  writeJson('captures.json', []);
  return taken;
}));

// ---- Text from a screenshot: drag around a part of the screen -----------------
// The screen under the pointer is captured (this app's window hidden first) and
// shown full screen in snip.html, where you drag around the text. The page
// gets that part as a PNG and reads the text from it (tesseract, in the page).

let snipWindow = null;
let snipShot = null; // { image: NativeImage, display }
let snipResolve = null;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function openSnipWindow(display) {
  snipWindow = new BrowserWindow({
    ...display.bounds,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    enableLargerThanScreen: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    title: 'Text from a screenshot',
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'snipPreload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  snipWindow.setAlwaysOnTop(true, 'screen-saver');
  snipWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  snipWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  snipWindow.once('ready-to-show', () => {
    snipWindow.show();
    snipWindow.focus();
  });
  snipWindow.on('closed', () => {
    snipWindow = null;
    snipResolve?.(null);
    snipResolve = null;
  });
  snipWindow.loadURL(`${APP_ORIGIN}/snip.html`);
}

/** Lets you pick a part of the screen: its PNG, or null when cancelled. */
async function snip() {
  if (snipWindow) return null;
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const hidden = mainWindow?.isVisible() && !mainWindow.isMinimized();
  if (hidden) {
    mainWindow.hide();
    await wait(350);
  }
  try {
    const thumbnailSize = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
    const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
    if (!source || source.thumbnail.isEmpty()) {
      throw new Error(process.platform === 'darwin' ? 'The screen could not be captured. Allow Tinta to record the screen in System Settings, Privacy & Security, then try again.' : 'The screen could not be captured.');
    }
    snipShot = { image: source.thumbnail, display };
    const rect = await new Promise((resolve) => {
      snipResolve = resolve;
      openSnipWindow(display);
    });
    if (!rect) return null;
    const scale = snipShot.image.getSize().width / display.bounds.width;
    const px = (n) => Math.max(0, Math.round(n * scale));
    return snipShot.image.crop({ x: px(rect.x), y: px(rect.y), width: Math.max(1, px(rect.width)), height: Math.max(1, px(rect.height)) }).toPNG();
  } finally {
    snipShot = null;
    if (hidden) showWindow();
  }
}

// From the tray or the global shortcut: the page asks for the snip, so the result shows there.
function snipFromShortcut() {
  if (!mainWindow) return createWindow();
  mainWindow.webContents.send('command', 'screenshot-ocr');
}

const fromSnip = (event) => snipWindow && event.sender === snipWindow.webContents;
ipcMain.handle('snip:image', guard((event) => (fromSnip(event) && snipShot ? `data:image/jpeg;base64,${snipShot.image.toJPEG(85).toString('base64')}` : null)));
ipcMain.handle('snip:done', guard((event, rect) => {
  if (!fromSnip(event)) return false;
  const ok = rect && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(rect[k])) && rect.width >= 4 && rect.height >= 4;
  snipResolve?.(ok ? rect : null);
  snipResolve = null;
  snipWindow.close();
  return true;
}));
ipcMain.handle('ocr:snip', guard(async (event) => {
  if (event.sender !== mainWindow?.webContents) return null;
  const png = await snip();
  if (png) showWindow();
  return png;
}));

// ---- Clipboard history (opt-in) -----------------------------------------------
// Texts copied anywhere, polled once a second. Kept on this computer only,
// encrypted with the system keychain (in memory only when there is none).
// Copies that password managers mark as concealed are skipped.

let clipList = [];
let clipTimer = null; // { timer } of the running watch
let clipSaveTimer = null;
let lastClip = null;
const CLIP_FILE = 'clipboard-history.bin';

function loadClips() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return [];
    return JSON.parse(safeStorage.decryptString(fs.readFileSync(dataFile(CLIP_FILE))));
  } catch {
    return [];
  }
}

function saveClips() {
  clearTimeout(clipSaveTimer);
  clipSaveTimer = null;
  try {
    if (!clipList.length) return fs.rmSync(dataFile(CLIP_FILE), { force: true });
    if (!safeStorage.isEncryptionAvailable()) return;
    fs.writeFileSync(dataFile(CLIP_FILE), safeStorage.encryptString(JSON.stringify(clipList)));
  } catch (err) {
    console.error('Could not save the clipboard history', err);
  }
}

function setClips(list) {
  if (list === clipList) return;
  clipList = list;
  if (!clipSaveTimer) clipSaveTimer = setTimeout(saveClips, 1000);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('clip:changed');
}

async function concealedNow() {
  try {
    const items = await clipboard.read();
    if (clips.isConcealed(items.flatMap((i) => i.types))) return true;
    // Windows: CanIncludeInClipboardHistory set to 0 means "keep out of histories".
    const allowed = items.flatMap((i) => i.types.filter((t) => clips.formatName(t) === 'CanIncludeInClipboardHistory').map((t) => i.getType(t)));
    for (const blob of await Promise.all(allowed)) {
      const bytes = Buffer.from(await blob.arrayBuffer());
      if (bytes.length >= 4 && bytes.readUInt32LE(0) === 0) return true;
    }
  } catch {
    // formats that cannot be read: not concealed
  }
  return false;
}

// A copy from a file locked with a password: the page says so as it copies (clip:skip-next), and
// the next change of the clipboard within a few seconds is not kept.
let clipSkipUntil = 0;

async function checkClipboard() {
  let text;
  try {
    text = await clipboard.readText();
  } catch {
    return;
  }
  if (text === lastClip || !prefs.clipboard.enabled) return;
  lastClip = text;
  if (Date.now() < clipSkipUntil) {
    clipSkipUntil = 0;
    return;
  }
  if (!(await concealedNow())) setClips(clips.addClip(clipList, text, { max: prefs.clipboard.max }));
}

function watchClipboard() {
  clearTimeout(clipTimer?.timer);
  clipTimer = null;
  if (!prefs.clipboard.enabled) return;
  const watching = {};
  clipTimer = watching;
  const step = async () => {
    await checkClipboard();
    if (clipTimer === watching) watching.timer = setTimeout(step, 1000);
  };
  // What is on the clipboard already is not a new copy.
  clipboard.readText().then(
    (text) => {
      lastClip = text;
      if (clipTimer === watching) watching.timer = setTimeout(step, 1000);
    },
    () => {},
  );
}

ipcMain.handle('clip:list', guard(() => (prefs.clipboard.enabled ? clipList : [])));
ipcMain.handle('clip:copy', guard(async (_e, id) => {
  const entry = clipList.find((c) => c.id === id);
  if (!entry) return false;
  lastClip = entry.text;
  await clipboard.writeText(entry.text);
  setClips(clips.addClip(clipList, entry.text, { max: prefs.clipboard.max }));
  return true;
}));
ipcMain.handle('clip:remove', guard((_e, id) => setClips(clips.removeClip(clipList, id))));
ipcMain.handle('clip:pin', guard((_e, id, on) => setClips(clips.pinClip(clipList, id, on))));
ipcMain.handle('clip:clear', guard(() => setClips(clips.clearClips(clipList))));
ipcMain.handle('clip:skip-next', guard(() => {
  clipSkipUntil = Date.now() + 3000;
}));

// A password copied from a vault or the generator (passwords.js, 0.64): written here with the
// formats that keep it out of clipboard histories (Windows' Win+V history and its cloud clipboard,
// macOS managers that honor nspasteboard.org's ConcealedType, KDE's Klipper) and out of ours, and
// taken off again after `seconds` while the clipboard still holds it (also when the app quits).
let secretClip = null; // { id, text, timer }
async function clearSecretClip(only = null) {
  const s = secretClip;
  if (!s || (only && only !== s.id)) return false;
  clearTimeout(s.timer);
  secretClip = null;
  try {
    if ((await clipboard.readText()) !== s.text) return false;
    lastClip = '';
    await clipboard.writeText('');
    return true;
  } catch {
    return false;
  }
}
ipcMain.handle('clip:secret', guard(async (_e, text, seconds) => {
  if (typeof text !== 'string' || !text || text.length > 10000) return null;
  await clearSecretClip();
  // Our history's watcher sees no new copy.
  lastClip = text;
  await writeSecret(clipboard, ClipboardItem, text);
  const id = crypto.randomBytes(6).toString('hex');
  const after = Math.max(0, Math.min(3600, Math.floor(Number(seconds) || 0)));
  secretClip = { id, text, timer: after ? setTimeout(() => clearSecretClip(id), after * 1000) : null };
  return { id, seconds: after };
}));
ipcMain.handle('clip:secret-clear', guard(() => clearSecretClip()));

// ---- Closing: let the app save and sync first --------------------------------

ipcMain.on('app:close-ready', (event) => {
  if (!fromApp(event) || !mainWindow) return;
  closing = true;
  mainWindow.close();
  if (quitting) app.quit();
});

// ---- Window -------------------------------------------------------------

function isSafeExternal(url) {
  try {
    return ['https:', 'http:', 'mailto:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

function routeFromLink(link) {
  try {
    const url = new URL(link);
    if (url.protocol !== `${LINK_SCHEME}:`) return null;
    const rest = `${url.host}${url.pathname}`.replace(/^\/+/, '');
    return rest.startsWith('file/') || rest.startsWith('repo/') ? `#/${rest}` : null;
  } catch {
    return null;
  }
}

function openLink(link) {
  const route = routeFromLink(link);
  if (!route) return;
  if (mainWindow && !mainWindow.webContents.isLoading()) send(`route:${route}`);
  else pendingRoute = route;
}

function restoreBounds() {
  const saved = readJson('window-state.json', null);
  const defaults = { width: 1360, height: 880 };
  if (!saved?.bounds) return defaults;
  const area = screen.getDisplayMatching(saved.bounds).workArea;
  const visible =
    saved.bounds.x < area.x + area.width - 80 &&
    saved.bounds.y < area.y + area.height - 80 &&
    saved.bounds.x + saved.bounds.width > area.x + 80 &&
    saved.bounds.y >= area.y - 20;
  return visible ? { ...saved.bounds, maximized: saved.maximized } : defaults;
}

// ---- The floating file (0.65): one window, always on top unless unpinned, where it was left. ----
const FLOAT_NAME = 'tinta-float';
let floatWindow = null;
let floatAllowed = 0;
function floatWindowOptions() {
  const kept = prefs.float?.bounds;
  // Where it was left, when that is still on a screen.
  const onScreen = kept && screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return kept.x + 60 < a.x + a.width && kept.x + kept.width - 60 > a.x && kept.y >= a.y - 10 && kept.y + 40 < a.y + a.height;
  });
  return {
    width: Math.max(260, kept?.width ?? 460),
    height: Math.max(180, kept?.height ?? 620),
    ...(onScreen ? { x: kept.x, y: kept.y } : {}),
    minWidth: 260,
    minHeight: 180,
    title: 'Tinta',
    icon: path.join(APP_DIR, 'icons', 'icon-512.png'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1f22' : '#f6f5f1',
    autoHideMenuBar: true,
    fullscreenable: false,
    alwaysOnTop: prefs.float?.onTop !== false,
    webPreferences: { preload: path.join(__dirname, 'floatPreload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  };
}
function setUpFloat(win) {
  if (floatWindow && floatWindow !== win && !floatWindow.isDestroyed()) floatWindow.destroy();
  floatWindow = win;
  // The app's menu keys are the main window's: none here (Windows, Linux).
  if (process.platform !== 'darwin') win.setMenu(null);
  if (prefs.float?.onTop !== false) win.setAlwaysOnTop(true, 'floating');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  let timer = null;
  const save = () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    prefs.float = { ...prefs.float, bounds: win.getNormalBounds() };
    writeJson('prefs.json', prefs);
  };
  const keep = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  };
  // move/resize (every system; moved/resized are only macOS's and Windows'), and on closing.
  win.on('move', keep);
  win.on('resize', keep);
  win.on('close', save);
  win.on('closed', () => {
    clearTimeout(timer);
    if (floatWindow === win) floatWindow = null;
  });
}
ipcMain.handle('float:on-top', guard((_e, on) => {
  prefs.float = { ...prefs.float, onTop: Boolean(on) };
  writeJson('prefs.json', prefs);
  if (floatWindow && !floatWindow.isDestroyed()) floatWindow.setAlwaysOnTop(Boolean(on), 'floating');
  return Boolean(on);
}));
ipcMain.handle('float:allow', guard((event) => {
  if (event.senderFrame !== mainWindow?.webContents.mainFrame) throw new Error('Not allowed');
  floatAllowed = Date.now() + 2000;
  return true;
}));
ipcMain.handle('float:state', guard(() => ({ onTop: prefs.float?.onTop !== false })));
ipcMain.handle('float:show-main', guard(() => showWindow()));

function showWindow() {
  if (!mainWindow) return createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function send(command) {
  if (!mainWindow) return;
  // The floating file has the focus (a menu's key on macOS, where the menu is the app's): Close
  // Tab closes it, the rest is the main window's and waits for it (it does not jump in front).
  if (floatWindow && !floatWindow.isDestroyed() && floatWindow.isFocused()) {
    if (command === 'close-tab') floatWindow.close();
    return;
  }
  showWindow();
  mainWindow.webContents.send('command', command);
}

// Files locked with a password lock when the window really goes away: minimized, hidden in the tray,
// the computer locked or asleep. Not on Chromium's own "hidden", which on Windows also means covered.
const windowAway = () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('window:away');
};
let awayWatched = false;
function watchAway(win) {
  win.on('minimize', windowAway);
  win.on('hide', windowAway);
  if (awayWatched) return;
  awayWatched = true;
  powerMonitor.on('lock-screen', windowAway);
  powerMonitor.on('suspend', windowAway);
}
function createWindow() {
  const { maximized, ...bounds } = restoreBounds();
  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 380,
    minHeight: 480,
    show: false,
    title: 'Tinta',
    icon: path.join(APP_DIR, 'icons', 'icon-512.png'),
    backgroundColor: '#f6f5f1',
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  if (maximized) mainWindow.maximize();
  mainWindow.once('ready-to-show', () => mainWindow.show());
  // Only a plain Alt (pressed and let go alone) shows the menu bar: letting go of Alt after a
  // drag or another key never reaches the window then.
  if (process.platform !== 'darwin') {
    let altDown = false;
    mainWindow.webContents.on('before-input-event', (event, input) => {
      if (input.key === 'Alt') {
        if (input.type === 'keyDown') {
          // Held down, Alt repeats: only the first press starts afresh.
          if (!altDown) altUsed = false;
          altDown = true;
        } else if (input.type === 'keyUp') {
          altDown = false;
          if (altUsed) event.preventDefault();
          altUsed = false;
        }
      } else if (input.type === 'keyDown' && input.alt) altUsed = true;
    });
    // Alt let go in another window (Alt+Tab) is never seen here.
    mainWindow.on('blur', () => {
      altDown = false;
      altUsed = false;
    });
  }
  watchAway(mainWindow);
  mainWindow.webContents.on('did-finish-load', () => {
    if (pendingRoute) {
      mainWindow.webContents.send('command', `route:${pendingRoute}`);
      pendingRoute = null;
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url, frameName, referrer }) => {
    // The floating file (0.65, ui/floatFile.js): an empty window the app opens by name and fills
    // itself (same origin: the page draws into it), always on top. An empty window says nothing of
    // who opened it, so the app's page asks first (float:allow, its own frame only) and that lets
    // one through within two seconds.
    if (frameName === FLOAT_NAME && (url === 'about:blank' || url === '') && floatAllowed > Date.now()) {
      floatAllowed = 0;
      return { action: 'allow', overrideBrowserWindowOptions: floatWindowOptions() };
    }
    // From a page the preview runs (allow-popups): at most one a second, as the frame's links. A
    // popup opened with noreferrer says nothing of where it came from: anything not from the app
    // itself is held to the same pace, so a page's script cannot open tab after tab.
    if (previewHost?.owns(referrer?.url) || !String(referrer?.url ?? '').startsWith(`${APP_ORIGIN}/`)) openFromPreview(url);
    else if (isSafeExternal(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('did-create-window', (win, { frameName }) => {
    if (frameName !== FLOAT_NAME) return void win.destroy();
    setUpFloat(win);
  });
  mainWindow.on('closed', () => floatWindow && !floatWindow.isDestroyed() && floatWindow.destroy());
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(`${APP_ORIGIN}/`)) return;
    event.preventDefault();
    if (isSafeExternal(url)) shell.openExternal(url);
  });
  // A page the preview runs (served on 127.0.0.1): its links to other places open in the browser
  // and the frame stays on the site. The window's CSP (frame-src) refuses other origins before
  // will-frame-navigate, so those are caught as they start and the page is told to load the frame
  // again once the refusal lands; other servers on 127.0.0.1 are stopped in will-frame-navigate.
  const leaving = new Map(); // the address a frame was refused → its site (the refusal comes from another frame host)
  mainWindow.webContents.on('did-start-navigation', (event) => {
    const { url, isMainFrame, isSameDocument, frame } = event;
    if (isMainFrame || isSameDocument || !frame || !/^https?:/i.test(url) || url.startsWith('http://127.0.0.1:') || !previewHost?.owns(frame.url)) return;
    openFromPreview(url);
    leaving.set(url, previewHost.siteOf(frame.url));
    if (leaving.size > 20) leaving.delete(leaving.keys().next().value);
  });
  mainWindow.webContents.on('did-fail-provisional-load', (_e, _code, _text, url, isMainFrame) => {
    if (isMainFrame || !leaving.has(url)) return;
    mainWindow.webContents.send('preview:changed', { site: leaving.get(url), files: [], back: true });
    leaving.delete(url);
  });
  mainWindow.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame || !previewHost?.owns(event.frame?.url) || previewHost.owns(event.url)) return;
    event.preventDefault();
    openFromPreview(event.url);
  });

  mainWindow.on('close', (event) => {
    writeJson('window-state.json', { bounds: mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() });
    if (closing) return;
    // In the tray: hide, so quick capture and the clipboard history keep working.
    if (!quitting && prefs.background && tray) {
      event.preventDefault();
      mainWindow.hide();
      if (!prefs.toldAboutTray && Notification.isSupported()) {
        new Notification({ title: 'Tinta is still running', body: 'Quick capture and the clipboard history keep working. Quit it from the tray icon.' }).show();
        prefs.toldAboutTray = true;
        writeJson('prefs.json', prefs);
      }
      return;
    }
    // Let the app write what was just typed and sync; it answers with close-ready.
    event.preventDefault();
    mainWindow.webContents.send('command', 'flush');
    setTimeout(() => {
      if (!closing && mainWindow) {
        closing = true;
        mainWindow.close();
      }
    }, 6000);
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(`${APP_ORIGIN}/index.html`);
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  // A command's key now (the page's, once it said; else the usual one); undefined for none.
  const keyOf = (command, usual) => (Object.hasOwn(menuKeys, command) ? menuKeys[command] || undefined : usual);
  const taken = (accelerator) => Object.values(menuKeys).includes(accelerator);
  // Shortcuts the editor itself handles are shown but left to it (registerAccelerator: false).
  const shown = (label, accelerator, command) => ({ label, accelerator: keyOf(command, accelerator), registerAccelerator: false, click: () => send(command) });
  const zoomWindow = (by) => {
    const wc = mainWindow?.webContents;
    if (wc) wc.setZoomLevel(by ? wc.getZoomLevel() + by : 0);
  };
  const item = (label, accelerator, command) => ({ label, accelerator: keyOf(command, accelerator), click: () => send(command) });
  // Run This File and Continue share F5 by default: each shows it only when it is the one F5 runs.
  const runKey = keyOf('run-file', 'F5');
  const continueKey = keyOf('debug-continue', 'F5');
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        item('New File', 'CmdOrCtrl+N', 'new'),
        item('New Locked File…', undefined, 'locked-new'),
        item('Passwords', undefined, 'passwords-open'),
        item('New Password Vault…', undefined, 'passwords-new'),
        item('Generate a Password…', undefined, 'password-generate'),
        item('Open a File…', 'CmdOrCtrl+P', 'quick-open'),
        item('Open File (Edit in Place)…', 'CmdOrCtrl+O', 'disk-open'),
        item('Open Folder…', undefined, 'folder-open'),
        item('Folders Side by Side…', undefined, 'folder-beside'),
        item('Connect to a Server…', undefined, 'server-add'),
        item('Servers from the SSH Config…', undefined, 'servers-ssh'),
        item('Open a Docker Container…', undefined, 'docker-open'),
        ...(process.platform === 'win32' ? [item('Open a WSL Distribution…', undefined, 'wsl-open')] : []),
        item('Import Files…', undefined, 'open-disk'),
        item('Save a Copy to Disk…', 'CmdOrCtrl+Shift+S', 'save-copy'),
        item('Trash…', undefined, 'trash'),
        { type: 'separator' },
        item('Lock with a Password…', undefined, 'locked-lock'),
        shown('Lock All Locked Files Now', 'Alt+Shift+L', 'locked-lock-all'),
        { type: 'separator' },
        item('Close Tab', 'CmdOrCtrl+W', 'close-tab'),
        item('Reopen Closed Tab', 'CmdOrCtrl+Shift+T', 'reopen-tab'),
        { type: 'separator' },
        item('Sync Now', 'CmdOrCtrl+S', 'sync'),
        item('Settings', 'CmdOrCtrl+,', 'settings'),
        { type: 'separator' },
        // Ctrl+Q stays Quit unless a command was given it (Notepad++'s comment key).
        isMac ? { role: 'close' } : { label: 'Quit', accelerator: taken('CmdOrCtrl+Q') ? undefined : 'CmdOrCtrl+Q', click: () => app.quit() },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        // Undo and redo follow their keys (a role keeps its own when the page has not said).
        { role: 'undo', ...(Object.hasOwn(menuKeys, 'undo') ? { accelerator: keyOf('undo') } : {}) },
        { role: 'redo', ...(Object.hasOwn(menuKeys, 'redo') ? { accelerator: keyOf('redo') } : {}) },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        shown('Find', 'CmdOrCtrl+F', 'find'),
        shown('Replace', 'CmdOrCtrl+H', 'replace'),
        shown('Go to Line', 'CmdOrCtrl+G', 'goto-line'),
        item('Find in Files', 'CmdOrCtrl+Shift+F', 'find-in-files'),
        shown('Filter Lines', 'Alt+L', 'filter-lines'),
        { type: 'separator' },
        shown('Format Document', 'Shift+Alt+F', 'format'),
        {
          label: 'Text',
          submenu: [
            shown('Comment or Uncomment Lines', 'CmdOrCtrl+/', 'toggleComment'),
            shown('Duplicate Line', 'CmdOrCtrl+Shift+D', 'duplicateLine'),
            shown('Delete Line', 'CmdOrCtrl+Shift+K', 'deleteLine'),
            shown('Add Cursor Above', 'CmdOrCtrl+Alt+Up', 'addCursorAbove'),
            shown('Add Cursor Below', 'CmdOrCtrl+Alt+Down', 'addCursorBelow'),
            { type: 'separator' },
            item('UPPER CASE', undefined, 'upperCase'),
            item('lower case', undefined, 'lowerCase'),
            item('Sort Lines', undefined, 'sortLines'),
            item('Remove Duplicate Lines', undefined, 'removeDuplicateLines'),
            item('Trim Trailing Spaces', undefined, 'trimTrailing'),
          ],
        },
        {
          label: 'Code',
          submenu: [
            shown('Go to Declaration', 'F12', 'goto-definition'),
            shown('Find Usages', 'Shift+F12', 'find-usages'),
            shown('Rename Everywhere It Is Used', 'F2', 'rename-symbol'),
            shown('Quick Fix…', 'CmdOrCtrl+.', 'quick-fix'),
            shown('Organize Imports', 'Shift+Alt+O', 'organize-imports'),
            item('Go to Function or Section…', undefined, 'goto-symbol'),
            shown('Go to Function or Section in Any File…', 'CmdOrCtrl+T', 'goto-symbol-all'),
            shown('Go to Matching Bracket', 'CmdOrCtrl+Shift+\\', 'matchingBracket'),
            { type: 'separator' },
            shown('Fold Everything', 'Alt+0', 'foldAll'),
            shown('Unfold Everything', 'Alt+Shift+0', 'unfoldAll'),
            shown('Fold the Outer Blocks', 'Alt+1', 'foldTop'),
            shown('Fold One Level In', 'Alt+2', 'foldLevel2'),
            shown('Fold Two Levels In', 'Alt+3', 'foldLevel3'),
            { type: 'separator' },
            shown('Problems', 'CmdOrCtrl+Shift+M', 'problems'),
            shown('Next Problem', 'F8', 'nextProblem'),
            shown('Previous Problem', 'Shift+F8', 'previousProblem'),
            { type: 'separator' },
            shown('Git Panel', 'CmdOrCtrl+Shift+G', 'git-panel'),
            item('Ask the Model about Git…', undefined, 'git-ask'),
            item('Switch Branch (Git)…', undefined, 'git-branch'),
            item('History (Git)', undefined, 'git-history'),
            item('History of This File (Git)', undefined, 'git-file-history'),
            item('Stage the Change at the Cursor (Git)', undefined, 'git-stage-change'),
            item('Revert the Change at the Cursor (Git)', undefined, 'git-revert-change'),
            item('Show the Change at the Cursor (Git)', undefined, 'git-show-change'),
            shown('Next Change (Git)', 'Alt+F3', 'git-next-change'),
            shown('Previous Change (Git)', 'Shift+Alt+F3', 'git-prev-change'),
            item('Compare with the Last Commit (Git)', undefined, 'git-compare'),
            item('Blame the Whole File (Git)', undefined, 'git-blame-file'),
            item('Blame on the Cursor’s Line, On or Off (Git)', undefined, 'git-blame-toggle'),
            item('Pull (Git)', undefined, 'git-pull'),
            item('Push (Git)', undefined, 'git-push'),
            { type: 'separator' },
            item('Indent This File with Spaces', undefined, 'indent-spaces'),
            item('Indent This File with Tabs', undefined, 'indent-tabs'),
            item('Convert the Indentation to Spaces', undefined, 'indent-to-spaces'),
            item('Convert the Indentation to Tabs', undefined, 'indent-to-tabs'),
            item('Indentation from the Text', undefined, 'indent-detect'),
          ],
        },
        { type: 'separator' },
        shown('Start or Stop Recording a Macro', 'CmdOrCtrl+Shift+R', 'macro-record'),
        shown('Play the Macro', 'Alt+Shift+P', 'macro-play'),
        item('Run the Macro…', undefined, 'macro-run'),
        { type: 'separator' },
        shown('Type into Another Window', 'Alt+T', 'type-out'),
        shown('Insert Snippet…', 'Alt+I', 'snippets'),
        shown('Ask the Model About the Selection…', 'CmdOrCtrl+K', 'ask-selection'),
        { type: 'separator' },
        shown('Clipboard History…', 'CmdOrCtrl+Shift+V', 'clipboard-history'),
        { label: 'Quick Capture', click: () => openCapture() },
        item('Text from a Screenshot…', undefined, 'screenshot-ocr'),
        item('Text from an Image…', undefined, 'image-ocr'),
      ],
    },
    {
      label: 'View',
      submenu: [
        item('Files', 'CmdOrCtrl+B', 'toggle-sidebar'),
        item('Folders', 'CmdOrCtrl+Shift+E', 'folders'),
        item('Word Wrap', 'Alt+Z', 'toggle-wrap'),
        item('Read Aloud', 'Alt+R', 'read-aloud'),
        {
          // Up to four panes side by side (the page handles the keys; the menu shows them).
          label: 'Panes',
          submenu: [
            shown('Split: the Next Tab in a New Pane', 'CmdOrCtrl+\\', 'split'),
            shown('Main Pane', 'CmdOrCtrl+1', 'pane-1'),
            shown('Pane 2', 'CmdOrCtrl+2', 'pane-2'),
            shown('Pane 3', 'CmdOrCtrl+3', 'pane-3'),
            shown('Pane 4', 'CmdOrCtrl+4', 'pane-4'),
            { type: 'separator' },
            shown('Move the Tab to the Next Pane', 'CmdOrCtrl+Alt+Right', 'pane-move-next'),
            shown('Move the Tab to the Previous Pane', 'CmdOrCtrl+Alt+Left', 'pane-move-prev'),
            { type: 'separator' },
            item('Close This Pane', undefined, 'pane-close'),
            item('Only the Main Pane', undefined, 'panes-close'),
          ],
        },
        item('The Model', 'CmdOrCtrl+Shift+A', 'assistant'),
        shown('Outline and Links', 'CmdOrCtrl+Shift+O', 'outline'),
        shown('Terminal', 'Ctrl+`', 'terminal'),
        shown('Terminals Tab', 'Ctrl+Shift+`', 'terminals-tab'),
        // While debugging, F5 continues (the page's keys; the menu only shows them).
        { ...shown('Run This File', undefined, 'run-file'), accelerator: debugging && runKey === continueKey ? undefined : runKey },
        shown('Run the Test at the Cursor', 'CmdOrCtrl+F5', 'test-at-cursor'),
        shown('Run This File’s Tests', 'CmdOrCtrl+Shift+F5', 'test-file'),
        item('Run the Tests Again', undefined, 'test-again'),
        item('Tests Panel', undefined, 'tests-panel'),
        {
          label: 'Debug',
          submenu: [
            shown('Debug This File', 'Alt+F5', 'debug-file'),
            shown('Debug the Test at the Cursor', 'CmdOrCtrl+Alt+F5', 'debug-test'),
            shown('Toggle a Breakpoint', 'F9', 'breakpoint-toggle'),
            { type: 'separator' },
            { ...shown('Continue', undefined, 'debug-continue'), accelerator: !debugging && runKey === continueKey ? undefined : continueKey, enabled: debugging },
            { ...shown('Pause', undefined, 'debug-pause'), enabled: debugging },
            { ...shown('Step Over', 'F10', 'debug-step-over'), enabled: debugging },
            { ...shown('Step Into', 'F11', 'debug-step-into'), enabled: debugging },
            { ...shown('Step Out', 'Shift+F11', 'debug-step-out'), enabled: debugging },
            { ...shown('Restart', undefined, 'debug-restart'), enabled: debugging },
            { ...shown('Stop Debugging', 'Shift+F5', 'debug-stop'), enabled: debugging },
            { type: 'separator' },
            item('Debug Panel', undefined, 'debug-panel'),
            item('Remove All Breakpoints', undefined, 'breakpoints-remove-all'),
          ],
        },
        { type: 'separator' },
        item('Indentation Guides', undefined, 'indent-guides'),
        item('Colored Bracket Pairs', undefined, 'bracket-colors'),
        item('Sticky Scroll', undefined, 'sticky-scroll'),
        item('Breadcrumbs', undefined, 'breadcrumbs-toggle'),
        shown('Go to the Breadcrumbs', 'CmdOrCtrl+Shift+.', 'breadcrumbs-focus'),
        item('Minimap', undefined, 'minimap-toggle'),
        { type: 'separator' },
        item('Next Tab', 'Ctrl+Tab', 'next-tab'),
        item('Previous Tab', 'Ctrl+Shift+Tab', 'prev-tab'),
        item('Show the Open Tab', undefined, 'reveal-tab'),
        item('All Open Tabs…', undefined, 'tab-list'),
        shown('Which Tabs Show…', 'Alt+V', 'tab-view'),
        shown('Next Group of Tabs', 'CmdOrCtrl+Alt+PageDown', 'tab-group-next'),
        shown('Previous Group of Tabs', 'CmdOrCtrl+Alt+PageUp', 'tab-group-prev'),
        shown('All Tabs', 'CmdOrCtrl+Alt+Home', 'tab-view-all'),
        { type: 'separator' },
        shown('Larger Text', 'CmdOrCtrl+=', 'text-larger'),
        shown('Smaller Text', 'CmdOrCtrl+-', 'text-smaller'),
        shown('Usual Text Size', 'CmdOrCtrl+0', 'text-reset'),
        // The whole window (menus, lists, text): no keys, those are the text's.
        { label: 'Zoom the Whole Window In', click: () => zoomWindow(0.5) },
        { label: 'Zoom the Whole Window Out', click: () => zoomWindow(-0.5) },
        { label: 'Whole Window at Its Usual Size', click: () => zoomWindow(0) },
        { type: 'separator' },
        // While debugging, F11 steps into (the page's key): full screen keeps its item, not the key.
        debugging && keyOf('debug-step-into', 'F11') === 'F11' ? { label: 'Toggle Full Screen', click: () => mainWindow?.setFullScreen(!mainWindow.isFullScreen()) } : { role: 'togglefullscreen' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        shown('Commands and Shortcuts', 'F1', 'help'),
        shown('Run a Command…', 'CmdOrCtrl+Shift+P', 'command-palette'),
        item('Keys…', undefined, 'keys-settings'),
        item('Guide', undefined, 'help-guide'),
        { type: 'separator' },
        { label: 'Project on GitHub', click: () => shell.openExternal(REPO_URL) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on('second-instance', (_event, argv, cwd) => {
  showWindow();
  // `tinta …` from a terminal: Tinta comes to the front (macOS: away from the app in front, Terminal).
  if (argv.includes(cliCommand.CLI_FLAG) && process.platform === 'darwin') app.focus({ steal: true });
  const link = argv.find((a) => a.startsWith(`${LINK_SCHEME}://`));
  if (link) openLink(link);
  takeLaunch(shellIntegration.launchedPaths(argv, launchOptions(cwd)));
});

// macOS: files opened with the app in Finder (also before it is ready).
app.on('open-file', (event, file) => {
  event.preventDefault();
  takeLaunch(shellIntegration.launchedPaths([file], { skip: 0, scheme: LINK_SCHEME }));
});

app.on('open-url', (event, url) => {
  event.preventDefault();
  openLink(url);
});

// ---- Using this computer from a phone (0.66; remoteHost.cjs, remoteWire.js, tailscale.cjs) -------
// Off until turned on in Settings → Use this computer from your phone. Phones pair by a link (a QR
// code) the person opens on them, and allow here in this computer's own dialog; each gets a key
// (kept encrypted here, removable). Two routes, both carrying only ciphertext: this computer's
// own address on 127.0.0.1 that Tailscale serves to your devices, and a relay (relay/worker.js)
// on your Cloudflare account, whose socket this window holds. Not in the Android app.
const tailscale = require('./tailscale.cjs').createTailscale();
const REMOTE_WEB_APP = 'https://divaor.github.io/tracker-editor/';
// Pages that may open this computer's own address: the web app, the Android app, a page served here for tests.
const REMOTE_ORIGINS = ['https://divaor.github.io', 'https://localhost', /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const RELAY_KEY = 'remote-relay-key';
// A relay's address: https, or plain http only on this computer (a relay run here, wrangler dev).
const RELAY_URL = /^(https:\/\/[A-Za-z0-9.-]+(:\d+)?|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;
const remoteHere = () => Boolean(process.versions.electron) && !globalThis.__trackerAndroid;
let remoteHost = null;
let remoteWireModule = null;
const remoteRelay = { connected: false, problem: '' };
let remoteProblem = '';

function cleanRemote(r = {}) {
  const id = typeof r.id === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(r.id) ? r.id : crypto.randomBytes(16).toString('base64url');
  const room = typeof r.relay?.room === 'string' && /^[A-Za-z0-9_-]{43,64}$/.test(r.relay.room) ? r.relay.room : crypto.randomBytes(32).toString('base64url');
  const url = typeof r.relay?.url === 'string' && RELAY_URL.test(r.relay.url.replace(/\/+$/, '')) ? r.relay.url.replace(/\/+$/, '') : '';
  return {
    enabled: Boolean(r.enabled),
    id,
    name: typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '',
    direct: { on: r.direct?.on !== false, port: Number.isInteger(r.direct?.port) && r.direct.port > 1024 && r.direct.port < 65536 ? r.direct.port : 0 },
    relay: { url, room },
  };
}

// Paired phones: their keys encrypted with the keychain (as the secrets are).
let remoteDeviceCache = null;
const remoteDevices = {
  list() {
    if (!remoteDeviceCache) {
      const saved = readJson('remote-devices.json', { devices: [] });
      remoteDeviceCache = (Array.isArray(saved.devices) ? saved.devices : []).flatMap((d) => {
        if (typeof d?.id !== 'string' || typeof d.key !== 'string') return [];
        let key = '';
        try {
          key = d.encrypted ? safeStorage.decryptString(Buffer.from(d.key, 'base64')) : d.key;
        } catch {
          return [];
        }
        return [{ id: d.id, name: String(d.name ?? ''), key, created: String(d.created ?? ''), seen: String(d.seen ?? ''), via: String(d.via ?? '') }];
      });
    }
    return remoteDeviceCache.map((d) => ({ ...d }));
  },
  save(list) {
    remoteDeviceCache = list.map((d) => ({ ...d }));
    const enc = safeStorage.isEncryptionAvailable();
    writeJson('remote-devices.json', {
      devices: remoteDeviceCache.map((d) => ({ ...d, key: enc ? safeStorage.encryptString(d.key).toString('base64') : d.key, encrypted: enc })),
    });
  },
};

const remoteName = () => prefs.remote.name || os.hostname().replace(/\.local$/, '');
const remoteInfo = () => ({ id: prefs.remote.id, name: remoteName(), platform: process.platform, version: app.getVersion(), home: os.homedir(), sep: path.sep });
const relayWs = (url) => (url ? url.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:') : '');

async function remoteHostNow() {
  if (remoteHost) return remoteHost;
  remoteWireModule ??= await import(pathToFileURL(path.join(APP_DIR, 'js', 'remoteWire.js')).href);
  remoteHost = remoteHosting.createRemoteHost({
    registry: ipcRegistry,
    wire: remoteWireModule,
    devices: remoteDevices,
    info: remoteInfo,
    pageUrl: `${APP_ORIGIN}/remote`,
    // A phone asks to pair: the person allows it here, in this computer's own dialog.
    async confirmPair(name) {
      showWindow();
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'question',
        message: `Allow “${name}” to use this computer?`,
        detail: 'It will open files and folders here, run terminals and use Git, as this window can. You can remove it any time: Settings → Use this computer from your phone.',
        buttons: ['Don’t allow', 'Allow'],
        defaultId: 1,
        cancelId: 0,
        noLink: true,
      });
      return response === 1;
    },
    onChange: () => remoteChanged(),
    log: (line) => console.log(line),
  });
  remoteHost.onRelayOut((msg) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('remote-host:relay-out', msg);
  });
  return remoteHost;
}

let remoteChangeTimer = null;
function remoteChanged() {
  clearTimeout(remoteChangeTimer);
  remoteChangeTimer = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('remote-host:changed');
  }, 100);
}

/** Starts or stops what the settings say. */
async function applyRemote() {
  if (!remoteHere() || !prefs) return;
  remoteProblem = '';
  if (!prefs.remote.enabled) {
    if (remoteHost) await remoteHost.stop();
    remoteChanged();
    return;
  }
  const host = await remoteHostNow();
  if (prefs.remote.direct.on) {
    try {
      const want = prefs.remote.direct.port;
      let port;
      try {
        port = await host.listenDirect(want, { origins: REMOTE_ORIGINS });
      } catch (err) {
        // The port it had is taken now: another one (Tailscale is pointed at it again).
        if (!want || err.code !== 'EADDRINUSE') throw err;
        port = await host.listenDirect(0, { origins: REMOTE_ORIGINS });
      }
      if (port !== want) {
        prefs.remote.direct.port = port;
        writeJson('prefs.json', prefs);
      }
    } catch (err) {
      remoteProblem = `This computer’s address could not start: ${err.message}`;
    }
  } else await host.stopDirect();
  remoteChanged();
}

async function remoteState() {
  const r = prefs.remote;
  const host = remoteHost;
  const connected = new Map();
  for (const p of host?.pages() ?? []) if (p.session) connected.set(p.device, (connected.get(p.device) ?? 0) + 1);
  return {
    available: remoteHere(),
    enabled: r.enabled,
    name: remoteName(),
    customName: r.name,
    direct: { on: r.direct.on, port: host?.directPort() || r.direct.port, listening: Boolean(host?.directPort()) },
    relay: { url: r.relay.url, connected: remoteRelay.connected, problem: remoteRelay.problem, claimed: Boolean(getSecret(RELAY_KEY)) },
    devices: remoteDevices.list().map(({ id, name, created, seen, via }) => ({ id, name, created, seen, via, connected: connected.get(id) ?? 0 })),
    pairing: host?.pairing() ?? null,
    problem: remoteProblem,
    keychain: safeStorage.isEncryptionAvailable(),
  };
}

ipcMain.handle('remote-host:state', async (event) => {
  if (!fromWindow(event)) throw new Error('Not allowed');
  return remoteState();
});
ipcMain.handle('remote-host:set', async (event, patch = {}) => {
  if (!fromWindow(event)) throw new Error('Not allowed');
  const r = prefs.remote;
  if (typeof patch.enabled === 'boolean') r.enabled = patch.enabled;
  if (typeof patch.name === 'string') r.name = patch.name.trim().slice(0, 60);
  if (typeof patch.direct === 'boolean') r.direct.on = patch.direct;
  if (typeof patch.relay === 'string') {
    const url = patch.relay.trim().replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/+$/, '');
    if (url && !RELAY_URL.test(url)) throw new Error('A relay’s address looks like https://tinta-relay.you.workers.dev');
    r.relay.url = url;
    if (!url) remoteRelay.connected = false;
  }
  prefs.remote = cleanRemote(r);
  writeJson('prefs.json', prefs);
  await applyRemote();
  return remoteState();
});
// A pairing link (shown as a QR code), working ten minutes for one phone.
ipcMain.handle('remote-host:pair', async (event) => {
  if (!fromWindow(event)) throw new Error('Not allowed');
  if (!prefs.remote.enabled) throw new Error('Turn it on first.');
  const host = await remoteHostNow();
  const ts = prefs.remote.direct.on && host.directPort() ? await tailscale.state(host.directPort()).catch(() => null) : null;
  const direct = ts?.served ? ts.url : '';
  const relay = prefs.remote.relay.url && getSecret(RELAY_KEY) ? relayWs(prefs.remote.relay.url) : '';
  if (!direct && !relay) throw new Error('Neither route is ready: set up Tailscale (Serve) or the relay first.');
  const { token, expires } = host.startPairing();
  const link = remoteWireModule.pairingLink(REMOTE_WEB_APP, { host: prefs.remote.id, name: remoteName(), platform: process.platform, token, direct, relay, room: relay ? prefs.remote.relay.room : '', expires });
  return { link, expires, direct: Boolean(direct), relay: Boolean(relay) };
});
ipcMain.handle('remote-host:pair-stop', (event) => {
  if (!fromWindow(event)) throw new Error('Not allowed');
  remoteHost?.stopPairing();
  return true;
});
ipcMain.handle('remote-host:remove', (event, id) => {
  if (!fromWindow(event)) throw new Error('Not allowed');
  if (remoteHost) remoteHost.removeDevice(String(id));
  else remoteDevices.save(remoteDevices.list().filter((d) => d.id !== id));
  remoteChanged();
  return true;
});
ipcMain.handle('remote-host:tailscale', async (event) => {
  if (!fromWindow(event)) throw new Error('Not allowed');
  return tailscale.state(remoteHost?.directPort() || prefs.remote.direct.port);
});
ipcMain.handle('remote-host:serve', async (event, on) => {
  if (!fromWindow(event)) throw new Error('Not allowed');
  const port = remoteHost?.directPort();
  if (on && !port) throw new Error('Turn on this computer’s address first.');
  const r = on ? await tailscale.serve(port) : await tailscale.unserve();
  if (!r.ok) throw new Error(r.problem);
  remoteChanged();
  return tailscale.state(port);
});
// The relay: the first Tinta to claim it with a key owns it (relay/worker.js); this computer keeps the key.
ipcMain.handle('remote-host:relay-claim', async (event) => {
  if (!fromWindow(event)) throw new Error('Not allowed');
  const url = prefs.remote.relay.url;
  if (!url) throw new Error('Give the relay’s address first.');
  let key = getSecret(RELAY_KEY);
  if (!key) key = crypto.randomBytes(32).toString('base64url');
  let res;
  try {
    res = await net.fetch(`${url}/claim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }) });
  } catch (err) {
    throw new Error(`The relay cannot be reached from here: ${err.message}`);
  }
  const body = await res.json().catch(() => ({}));
  if (res.status === 403) throw new Error('This relay belongs to another Tinta already. Use the relay key from that computer (Settings there), or deploy a relay of your own.');
  if (!res.ok || !body.ok) throw new Error(body.error || `The relay answered ${res.status}.`);
  setSecret(RELAY_KEY, key);
  remoteChanged();
  return true;
});
// Another computer of yours uses the same relay: its key, given there.
ipcMain.handle('remote-host:relay-key', (event, key) => {
  if (!fromWindow(event)) throw new Error('Not allowed');
  if (typeof key === 'string') {
    if (key && !/^[A-Za-z0-9_-]{43,64}$/.test(key)) throw new Error('That is not a relay key.');
    setSecret(RELAY_KEY, key);
    remoteChanged();
    return true;
  }
  return getSecret(RELAY_KEY);
});
// The relay's socket lives in this window (Chromium's network: the system's proxy and certificates).
ipcMain.handle('remote-host:relay-config', (event) => {
  if (!fromWindow(event)) throw new Error('Not allowed');
  const r = prefs.remote;
  const key = getSecret(RELAY_KEY);
  if (!remoteHere() || !r.enabled || !r.relay.url || !key) return null;
  return { url: `${relayWs(r.relay.url)}/room/${r.relay.room}?side=host`, key };
});
ipcMain.on('remote-host:relay-in', (event, msg) => {
  if (fromWindow(event)) remoteHost?.relayIn(msg);
});
ipcMain.on('remote-host:relay-state', (event, connected, problem) => {
  if (!fromWindow(event)) return;
  remoteRelay.connected = Boolean(connected);
  remoteRelay.problem = typeof problem === 'string' ? problem.slice(0, 300) : '';
  if (!connected) remoteHost?.relayLost();
  remoteChanged();
});

app.whenReady().then(() => {
  protocol.handle('app', async (request) => {
    const { pathname } = new URL(request.url);
    const relative = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
    const filePath = path.normalize(path.join(APP_DIR, relative));
    if (!filePath.startsWith(APP_DIR + path.sep)) return new Response('Not found', { status: 404 });
    // The diagram editor (draw.io, ui/diagramView.js) runs in a frame sandboxed without
    // allow-same-origin: an opaque origin, whose requests for its own files (strings, shapes) come
    // from "null". Its folder alone says anyone may read it; only GET.
    if (filePath.startsWith(DRAWIO_DIR + path.sep)) {
      if (request.method !== 'GET') return new Response('', { status: 405 });
      // A picture a diagram names that is not there (draw.io asks, and shows a placeholder).
      if (!fs.existsSync(filePath)) return new Response('Not found', { status: 404, headers: { 'Access-Control-Allow-Origin': '*' } });
      const res = await net.fetch(pathToFileURL(filePath).toString());
      const headers = new Headers(res.headers);
      headers.set('Access-Control-Allow-Origin', '*');
      return new Response(res.body, { status: res.status, headers });
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });
  buildMenu();
  loadPrefs();
  clipList = prefs.clipboard.enabled ? loadClips() : [];
  pendingCaptures.push(...readJson('captures.json', []));
  applyPrefs();
  folders.cleanExports(DRAG_DIR);
  const link = process.argv.find((a) => a.startsWith(`${LINK_SCHEME}://`));
  if (link) pendingRoute = routeFromLink(link);
  takeLaunch(shellIntegration.launchedPaths(process.argv, launchOptions(process.cwd())));
  // Files given at launch opened the window already (takeLaunch): a second one would be hidden
  // behind it with the files, the shown one empty.
  if (!mainWindow) createWindow();
  applyShellIntegration();
  applyCliCommand();
  applyRemote().catch((err) => console.warn('remote', err));
  setTimeout(repairOldShortcuts, 3000);
  app.on('activate', showWindow);
});

app.on('before-quit', () => {
  quitting = true;
  // Commands waiting on Tinta (tinta -w) are let go while the connections are still there.
  serverCli?.releaseAll().catch(() => {});
  captureWindow?.destroy();
  snipWindow?.destroy();
});

app.on('will-quit', () => {
  clearSecretClip();
  remoteHost?.stop().catch(() => {});
  globalShortcut.unregisterAll();
  serverCli?.stop();
  remote.disconnectAll();
  previewHost?.stop();
  if (clipSaveTimer) saveClips();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
