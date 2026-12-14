// User preferences (synchronous, localStorage) and the GitHub token (kept in
// the OS keychain via Electron's safeStorage on desktop, localStorage on web).
import { DEFAULT_LLM_URL } from './llm.js';
import { keySecret, LLM_KEY_SECRETS } from './providers.js';

const BASE_KEY = 'editor.settings.v1';
// Using a computer from this device (remoteApp.js): its own settings, begun from this device's
// without the ones that name places here (folders, terminals, breakpoints…), which are the
// computer's there.
const REMOTE_ID = globalThis.__tintaRemote?.id ?? '';
const KEY = REMOTE_ID ? `${BASE_KEY}@${REMOTE_ID}` : BASE_KEY;
export const PLACE_SETTINGS = ['indentChosen', 'runCommands', 'terminalShell', 'terminalLast', 'terminalRecent', 'terminalSessions', 'folderProjects', 'folderColors', 'sidebarMode', 'folder', 'folderSections', 'folderCollapsed', 'folderFavorites', 'folderRecent', 'docBookmarks', 'breakpoints', 'debugWatches', 'savedCompares', 'previewScripts', 'floatFile', 'terminalSide'];
/** This device's settings as the start of a computer's (remote mode). */
export function settingsForRemote(saved) {
  const out = { ...saved };
  for (const k of PLACE_SETTINGS) delete out[k];
  // Folders are what the computer is used for: the sidebar opens on them.
  out.sidebarMode = 'folders';
  return out;
}
const TOKEN_KEY = 'editor.token';

function defaultDevice() {
  const desktop = globalThis.window?.desktop;
  if (desktop && desktop.platform !== 'android') return `Desktop (${{ win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[desktop.platform] ?? desktop.platform})`;
  const ua = globalThis.navigator?.userAgent ?? '';
  if (/iPhone|Android.*Mobile/.test(ua)) return 'Phone';
  if (/iPad|Android/.test(ua)) return 'Tablet';
  return 'Browser';
}

export const PUBLIC_APP_URL = 'https://divaor.github.io/tracker-editor/';
export const TRACKER_APP_URL = 'https://divaor.github.io/tracking_app/';

export const DEFAULT_SETTINGS = {
  // Data repo (the same one the tracker syncs to) and the tracker's data file.
  // Where the data is kept: 'local' (this computer: a data folder the tracker shares on desktop,
  // the browser's storage on the web; no GitHub) or 'github' (the data repo, synced across devices).
  storage: 'local',
  owner: '',
  repo: '',
  branch: '',
  trackerPath: 'tracker.json',
  device: defaultDevice(),
  autoSync: true,
  // Appearance and editing.
  theme: 'system',
  fontSize: 14,
  tabSize: 4,
  // Untitled tabs get a name from their content (by the local model when it is on).
  autoName: true,
  // New files without a project or tags get them from the local model (when it is on).
  autoFile: true,
  // Phones wrap long lines; on a computer you scroll sideways like Notepad++.
  wordWrap: typeof matchMedia === 'function' && matchMedia('(max-width: 860px)').matches,
  showWhitespace: false,
  lineNumbers: true,
  // Touch screens: the edit bar (Tab, Ctrl, arrows, symbols, copy and paste…) in the status
  // bar's place while you type.
  editBar: true,
  // Each file's indentation from its text (tabs or spaces, how many) or its .editorconfig;
  // `tabSize` is for files that do not say. The ones picked in the status bar: key → { tabs, size }.
  detectIndent: true,
  indentChosen: {},
  // The line endings of files Tinta makes (new files, copies saved or dragged out): 'auto' those of
  // the place's system (Windows: CRLF; Linux, macOS, Android, Docker, WSL: LF; a server's own), or
  // 'crlf' / 'lf' for all. Batch files are always CRLF and shell scripts LF; an .editorconfig wins.
  lineEndings: 'auto',
  // draw.io diagrams (the diagram editor's own words): '' the system's language when it is Spanish or
  // Portuguese (else English), or 'en', 'es', 'pt'.
  diagramLanguage: '',
  // Problems as you type (JSON, YAML, XML, HTML, code), a guide at each indentation level,
  // brackets colored by how deep they are, and the enclosing function or section kept at the top.
  problems: true,
  // HTML, XML, JSX: Tab expands Emmet abbreviations; renaming a tag renames its other end.
  emmet: true,
  linkedTags: true,
  // Code: Ctrl+click (Cmd on a Mac) on a name goes to its definition (off: it adds a cursor, as in plain text).
  ctrlClickDefinition: true,
  // Suggestions as you type from the model (grey text, Tab takes it); off until turned on.
  inlineSuggest: false,
  // Next-edit suggestions: after an edit and a pause, the model's next related edits in the file
  // (Tab goes to one, Tab again makes it); off until turned on.
  nextEdits: false,
  // Find by asking (Ctrl+P, a question): send the model only the names of what was found, not the lines that matched.
  askNamesOnly: false,
  // Language servers for code files on this computer (desktop): types, completion, F12 across files.
  languageServers: true,
  // Files on SSH servers get theirs there; synced files and tracker documents one of their own.
  languageServersRemote: true,
  languageServersNotes: true,
  // Per language (a catalog entry id → { off, server, formatter }): turned off, which server when
  // there is a choice ('' = the usual one), and which formatter goes first ('' = as `formatter`).
  lspLanguages: {},
  // Run this file (F5): "extension: command" lines that replace or add to runFile.js's.
  runCommands: '',
  // The shell new terminals on this computer start (an id from term:shells: 'pwsh', 'gitbash',
  // 'wsl:Ubuntu', 'zsh'…); '' = the first one found. F5 and the tasks run in it too.
  terminalShell: '',
  // Terminals to open again (terminalSessions.js): the ones open when the app last went away, and
  // the recent ones, newest first ({ connId, cwd, shell, name }; kept on this device).
  terminalLast: [],
  // A terminal of your own on an SSH server runs in tmux there when the server has it: a reconnect
  // or a reopen takes it up again, its output and what runs in it too.
  terminalTmux: true,
  terminalRecent: [],
  // Terminals tabs (terminalsTabs.js): their output kept on this device (kv, never synced) to show
  // above the new shell when they come back; false keeps none.
  terminalKeepOutput: true,
  // A path clicked in a terminal (terminalLinks.js): its folder shown in Folders too (false: only the file opens).
  terminalLinkFolders: true,
  // A right-click on a terminal (terminalTabs.js rightClickPastes): 'paste' copies the selection, else
  // pastes (the menu with Shift), 'menu' shows the menu; null: paste on Windows, the menu elsewhere.
  terminalRightClick: null,
  // Terminals' text size (terminalInput.js: null = TERMINAL_FONT, 13), on this device: a pinch on a
  // terminal, Aa in a Terminals tab, Ctrl+= / Ctrl+- in a terminal, the keys row's A− A+.
  terminalFontSize: null,
  // Touch screens: the keys row (ui/terminalKeys.js) in the status bar's place while a terminal is
  // used (false: the status bar stays). Saved commands it types: [{ id, name, text, enter }].
  terminalKeys: true,
  terminalCommands: [],
  // Terminal sessions saved by name (terminalSessions.js: { id, name, terminals, layout, runAgain, savedAt }; kept on this device).
  terminalSessions: [],
  indentGuides: true,
  bracketColors: true,
  stickyScroll: true,
  // The breadcrumbs bar over the text and the minimap beside it: null = as usual (breadcrumbs on but
  // not on phones; the minimap in the desktop app only), else on or off.
  breadcrumbs: null,
  minimap: null,
  // Git blame at the end of the cursor's line, while it rests (desktop, files in a repository):
  // 'line', or 'off'; null = on.
  gitBlame: null,
  fileIcons: true,
  // Files locked with a password (locked.js): they lock again after this many minutes without use
  // (0 = never), and when the app goes away (`lockedWhenHidden`: the desktop's window:away, else the page hidden).
  lockedIdleMinutes: 10,
  lockedWhenHidden: true,
  // Passwords (0.64; passwords.js): the generator's choices (never a password), and how long a
  // copied password stays on the clipboard (0 = until something else is copied).
  passwordGen: null,
  passwordClearSeconds: 30,
  // Format document: 'server' (a language server's formatter first) or 'builtin' (Prettier and the editor's own first).
  formatter: 'server',
  // Tabs gathered by group (project, folder, notes) in the tab bar, each group foldable.
  groupTabs: false,
  // Tab views (tabGroups.js): pinned tabs show in every view; a line in each tab's group color
  // ('auto': when tabs of two or more colored groups show, 'always', 'off').
  pinnedEverywhere: true,
  tabColors: 'auto',
  // Folders as tab groups: linked to a tracker project ({ path: name }; '' = not linked, already
  // offered) and their colors ({ path: '#rrggbb' }).
  folderProjects: {},
  folderColors: {},
  // A frame around the editor in the color of where the file lives (my files, tracker, this computer, a server).
  whereFrame: true,
  // Project filter for the file list (see matchesScope in tracker-model.js).
  projectScope: [],
  // The sidebar (desktop): your files ('files'), or folders on this computer ('folders', not synced):
  // the folder shown, whether dot files are listed, and the order (folders.js FOLDER_SORTS).
  sidebarMode: 'files',
  folder: '',
  // Folders open side by side in the folders view, each a root of the tree (`folder` is among
  // them), and the ones collapsed to their header.
  folderSections: [],
  folderCollapsed: [],
  showHidden: false,
  folderSort: 'name',
  folderSortReverse: false,
  // 'list' (names, with size and age) or 'details' (columns: name, size, date, sortable by their headers).
  folderView: 'list',
  // Folders starred in the folders view, and the ones visited last (paths here or remote:// on servers).
  folderFavorites: [],
  folderRecent: [],
  // The preview under the list of files (on or off) and its height in pixels.
  folderPreview: false,
  folderPreviewHeight: 260,
  // Opening a picture or a PDF in the folders view (double-click, Enter): 'viewer' shows it
  // large here (as Space does), 'program' opens it with its own program.
  folderMediaOpens: 'viewer',
  // Bookmarks in documents (PDFs, e-books, Word…) by the file's path: { page } or { block, into }
  // with their label's parts (docBookmarks.js). A document opens at its bookmark until cleared.
  docBookmarks: {},
  // Debugging (desktop): breakpoints by the file's path ([{ line, enabled?, condition?,
  // logMessage?, hitCondition? }], debugTools.js), the exceptions a run stops on, the watch
  // expressions evaluated at each stop.
  breakpoints: {},
  debugExceptions: { uncaught: true, all: false },
  debugWatches: [],
  // Servers: permissions (rwxr-xr-x) next to each file in the folders view.
  showPermissions: false,
  // Mirrors by hand: an upload or a download asks first only when something is at risk ('risky'), or 'always'.
  mirrorConfirm: 'risky',
  // The terminal panel's height (desktop), in pixels.
  terminalHeight: 280,
  // The terminal panel beside the file ('right') or under it (null); its width there (0: 40% of the window).
  terminalSide: null,
  // The floating file's window (ui/floatFile.js): { wrap, fontSize }.
  floatFile: null,
  terminalWidth: 0,
  // The left terminal's share when two show side by side (0 = half).
  terminalSplit: 0,
  // Comparisons in tabs: the ones saved (☆: { id, name, mode, left, right, show?, all? }) and
  // the share of a folder comparison its tree takes (0 = the usual).
  savedCompares: [],
  compareSplit: 0,
  // Two texts compared (lineDiff.js, the comparisons' bar): which spaces count ('exact', 'trim':
  // not those at the ends of lines, 'ignore': none), what is marked inside changed lines
  // ('words', 'chars', 'lines', 'none'), unchanged stretches folded away, and one text instead
  // of side by side (phones always show one text).
  compareWhitespace: 'exact',
  compareHighlight: 'words',
  compareCollapse: true,
  compareUnified: false,
  // On a phone: folder comparisons and two panes turn the app sideways by themselves (Sideways / Upright).
  compareSideways: false,
  // The HTML preview runs the page's scripts (desktop: served from this computer) for these tab keys.
  previewScripts: [],
  // Sizes dragged by hand: the sidebar's width in pixels (0 = the default), and the share of
  // the editor next to a preview or the side view.
  sidebarWidth: 0,
  splitRatio: 0.5,
  // Where links to files point (the tracker opens these).
  appUrl: PUBLIC_APP_URL,
  trackerUrl: TRACKER_APP_URL,
  // The model: a server with an OpenAI-compatible API (Ollama, LM Studio, …), or
  // provider 'async': a service that answers later (asyncLlm.js), described by
  // `profile` (JSON). Its API key and webhook secret are kept with getSecret.
  // `webhook` (desktop app): receive its answers on this port and address.
  llm: {
    enabled: false,
    provider: 'openai',
    baseUrl: DEFAULT_LLM_URL,
    chatModel: '',
    embedModel: '',
    // For text from images (a model that reads pictures); '' = the chat model.
    visionModel: '',
    // Which connection (providers.js): 'local' (a server on this computer) or an AI provider's id.
    service: 'local',
    // For suggestions as you type (a code model that fills in the middle); '' = the chat model.
    completeModel: '',
    apiKey: '',
    profile: '',
    webhook: { enabled: false, port: 8765, path: '/llm-webhook', publicUrl: '' },
  },
  // Reading aloud: the device's voices (a voice URI, '' = the best one for the
  // text's language) or a speech server with an OpenAI-compatible API, and the speed.
  tts: {
    engine: 'device',
    voice: '',
    // The Android app's text-to-speech engine (a package, e.g. VoxSherpa's), '' = the phone's preferred one.
    androidEngine: '',
    rate: 1,
    // otherVoices: voices for other languages, as "es=ef_dora, pt=pf_dora" (Kokoro voices speak one language each).
    // The server's API key is a secret (TTS_KEY_SECRET), sent only to the origin it was saved for (`keyOrigin`).
    server: { baseUrl: 'http://localhost:8880/v1', apiKey: '', keyOrigin: '', model: 'kokoro', voice: 'af_heart', otherVoices: 'es=ef_dora, pt=pf_dora', instructions: '' },
  },
  // Typing into another window (desktop app): seconds to switch windows, speed (typing.js), whether the
  // other editor indents new lines by itself, and whether to minimize this window meanwhile.
  // `unicode` (Windows): characters instead of key presses, for keyboard layouts that differ from the remote one.
  typing: { countdown: 5, speed: 'normal', autoIndent: false, minimize: false, unicode: false },
  // The round model button at the bottom right of the editor (when a model is connected).
  assistBubble: true,
  // The model panel's questions take what the file's language server knows about the names in the
  // text (types, signatures, where each is defined); never for encrypted files.
  symbolContext: true,
  // Text from images: the languages to read (ocr.js OCR_LANGUAGES), and who reads them:
  // 'device' (on this device) or 'model' (the connected model, when it reads images).
  ocrLang: 'eng+spa',
  ocrEngine: 'device',
  // Dictation (voice notes): a BCP 47 language, '' = the device's.
  dictationLang: '',
  // Keys your way (keybindings.js, Settings → Keys): a preset's keys ('' = the editor's own,
  // 'vscode', 'notepadpp'), and the person's changes on top: command id → [combinations], [] for none.
  keyPreset: '',
  keyBindings: {},
  // Settings migrations already applied on this device.
  version: 2,
};

let settings = { ...DEFAULT_SETTINGS };
try {
  let saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  if (!saved) saved = REMOTE_ID ? settingsForRemote(JSON.parse(localStorage.getItem(BASE_KEY) ?? '{}')) : {};
  settings = {
    ...DEFAULT_SETTINGS,
    ...saved,
    llm: { ...DEFAULT_SETTINGS.llm, ...saved.llm, webhook: { ...DEFAULT_SETTINGS.llm.webhook, ...saved.llm?.webhook } },
    tts: { ...DEFAULT_SETTINGS.tts, ...saved.tts, server: { ...DEFAULT_SETTINGS.tts.server, ...saved.tts?.server } },
    typing: { ...DEFAULT_SETTINGS.typing, ...saved.typing },
  };
  // Installs from before local mode that sync with GitHub stay on it.
  if (!saved.storage) settings = { ...settings, storage: saved.owner && saved.repo ? 'github' : 'local' };
  // Version 2: phones wrap long lines by default (earlier versions stored `false` for everyone).
  if ((saved.version ?? 1) < 2) settings = { ...settings, wordWrap: DEFAULT_SETTINGS.wordWrap || settings.wordWrap, version: 2 };
} catch {
  // keep defaults
}

const listeners = new Set();

export const getSettings = () => settings;

export function saveSettings(patch) {
  settings = {
    ...settings,
    ...patch,
    llm: { ...settings.llm, ...patch.llm, webhook: { ...settings.llm.webhook, ...patch.llm?.webhook } },
    tts: { ...settings.tts, ...patch.tts, server: { ...settings.tts.server, ...patch.tts?.server } },
    typing: { ...settings.typing, ...patch.typing },
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // storage full or blocked: settings stay in memory for this session
  }
  for (const fn of listeners) fn(settings);
}

export function onSettings(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const isSyncConfigured = (s = settings) => Boolean(s.owner && s.repo);
/** The data stays on this device (no GitHub, nothing about syncing shown). */
export const isLocal = (s = settings) => s.storage !== 'github';

export function resolvedTheme(theme = settings.theme) {
  if (theme === 'light' || theme === 'dark') return theme;
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(theme = settings.theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
}

let tokenCache;

export async function getToken() {
  if (tokenCache !== undefined) return tokenCache;
  const secrets = globalThis.window?.desktop?.secrets;
  try {
    tokenCache = secrets ? ((await secrets.get('github-token')) ?? '') : (localStorage.getItem(TOKEN_KEY) ?? '');
  } catch {
    tokenCache = '';
  }
  return tokenCache;
}

export async function setToken(value) {
  const token = value.trim();
  const secrets = globalThis.window?.desktop?.secrets;
  if (secrets) await secrets.set('github-token', token);
  else if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
  tokenCache = token;
}

// Other secrets (the model service's API key and webhook secret, the API key of each model
// connection: providers.js, the speech server's key): the keychain on desktop, this browser's
// storage on the web.
export const TTS_KEY_SECRET = 'tts-server-key';
export const SECRET_NAMES = ['llm-api-key', 'llm-webhook-secret', ...LLM_KEY_SECRETS, TTS_KEY_SECRET];

/** The origin of a server address ('' when it is not one). */
export function originOf(url) {
  try {
    return new URL(String(url ?? '').trim()).origin;
  } catch {
    return '';
  }
}
const secretCache = new Map();

export async function getSecret(name) {
  if (!SECRET_NAMES.includes(name)) throw new Error(`Unknown secret ${name}`);
  if (secretCache.has(name)) return secretCache.get(name);
  const secrets = globalThis.window?.desktop?.secrets;
  let value = '';
  try {
    value = secrets ? ((await secrets.get(name)) ?? '') : (localStorage.getItem(`${TOKEN_KEY}:${name}`) ?? '');
  } catch {
    value = '';
  }
  secretCache.set(name, value);
  return value;
}

export async function setSecret(name, value) {
  if (!SECRET_NAMES.includes(name)) throw new Error(`Unknown secret ${name}`);
  const v = String(value ?? '').trim();
  const secrets = globalThis.window?.desktop?.secrets;
  if (secrets) await secrets.set(name, v);
  else if (v) localStorage.setItem(`${TOKEN_KEY}:${name}`, v);
  else localStorage.removeItem(`${TOKEN_KEY}:${name}`);
  secretCache.set(name, v);
}

/** The tracker's setup code ("tracker-setup:" + base64 JSON) works here too. */
export function parseSetupCode(code) {
  const raw = code.trim().replace(/^(tracker|editor)-setup:/, '');
  const binary = atob(raw.replace(/\s+/g, ''));
  const json = new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
  const data = JSON.parse(json);
  if (!data || typeof data !== 'object' || !data.owner || !data.repo) throw new Error('Not a setup code');
  return {
    owner: String(data.owner),
    repo: String(data.repo),
    branch: String(data.branch ?? ''),
    trackerPath: String(data.path ?? data.trackerPath ?? 'tracker.json'),
    token: typeof data.token === 'string' ? data.token : '',
  };
}

// Before, a local model server's API key was kept in the settings; it moves to the secrets
// (the keychain on desktop), and the settings forget it.
if (settings.llm.apiKey) {
  const key = settings.llm.apiKey;
  setSecret(keySecret('local'), key).then(
    () => saveSettings({ llm: { apiKey: '' } }),
    () => {},
  );
}
// The speech server's key too: from then on it goes only to the server it was saved for.
if (settings.tts.server.apiKey) {
  const { apiKey, baseUrl } = settings.tts.server;
  setSecret(TTS_KEY_SECRET, apiKey).then(
    () => saveSettings({ tts: { server: { apiKey: '', keyOrigin: originOf(baseUrl) } } }),
    () => {},
  );
}
