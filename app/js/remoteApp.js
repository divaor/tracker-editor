// Using a computer from this device (0.66): this page opened as `…/?computer=<id>` becomes a
// window of that computer's Tinta. `window.desktop` is then the computer's main process, reached
// through remoteClient.js (its own address through Tailscale, or your relay), so Folders,
// terminals, Git, finding and comparing work on its files. Settings and the store are this
// device's own for that computer (settings.js, kv.js), begun from this device's. Inside the
// Android app the phone's own parts stay (Back, the bars, its secrets, the model through its
// Node.js). Loaded after androidApp.js and before main.js.
import './androidApp.js';
import { createRemoteClient } from './remoteClient.js';
import { deviceName } from './remoteWire.js';

const STORE = 'tinta.computers';

/** The computers this device is paired with: [{ device, computer, paired, via }]. */
export function computers() {
  try {
    const list = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return Array.isArray(list) ? list.filter((c) => c?.device?.id && c.device.key && c.computer?.id) : [];
  } catch {
    return [];
  }
}

/** Keeps a pairing (a computer paired again replaces its old one). */
export function saveComputer(record) {
  const list = computers().filter((c) => c.computer.id !== record.computer.id);
  localStorage.setItem(STORE, JSON.stringify([...list, record]));
}

export function removeComputer(id) {
  localStorage.setItem(STORE, JSON.stringify(computers().filter((c) => c.computer.id !== id)));
}

const here = () => `${location.origin}${location.pathname}`;
/** This app's address using a computer. */
export const computerUrl = (id) => `${here()}?computer=${encodeURIComponent(id)}`;
/** This app's address on this device again. */
export const leaveUrl = () => here();

const wanted = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('computer') : null;
const record = wanted ? computers().find((c) => c.computer.id === wanted) : null;
/** A computer named in the address that this device is not paired with (main.js says so). */
export const missingComputer = wanted && !record ? wanted : '';

/** Saves bytes from the computer on this device (opening a file "with its program" there). */
function download(name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes]));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function install(rec) {
  globalThis.__tintaRemote = { id: rec.computer.id, name: rec.computer.name, platform: rec.computer.platform };
  const phone = window.desktop?.platform === 'android' ? window.desktop : null;
  const listeners = new Map(); // channel → Set of callbacks
  const stateListeners = new Set();
  const askListeners = new Set();
  const pendingAsks = new Map();
  let last = { state: 'connecting', info: {} };

  const client = createRemoteClient({
    record: rec,
    open: (url) => new WebSocket(url),
    name: phone ? deviceName().replace(/^\w+ on/, 'Tinta on') : deviceName(),
    log: (line) => console.info(line),
    onState(s) {
      last = s;
      for (const fn of stateListeners) fn(s);
    },
    onEvent(channel, args) {
      for (const cb of listeners.get(channel) ?? []) {
        try {
          cb(...args);
        } catch (err) {
          console.error(channel, err);
        }
      }
    },
    onAsk(ask) {
      pendingAsks.set(ask.id, ask);
      for (const fn of askListeners) fn(ask);
    },
  });

  const inv = (channel) => (...args) => client.invoke(channel, ...args);
  const on = (channel) => (cb) => {
    if (!listeners.has(channel)) listeners.set(channel, new Set());
    listeners.get(channel).add(cb);
    return () => listeners.get(channel)?.delete(cb);
  };
  const notHere = (what) => async () => {
    throw new Error(`${what} is not available from another device.`);
  };

  window.desktop = {
    platform: rec.computer.platform,
    versions: {},
    // What this page is: a window of that computer (Settings, the status bar, Back to this device).
    remoteComputer: {
      id: rec.computer.id,
      name: rec.computer.name,
      info: () => client.info(),
      route: () => client.route(),
      state: () => last,
      onState(fn) {
        stateListeners.add(fn);
        return () => stateListeners.delete(fn);
      },
      // Questions the computer asks (a yes/no, a folder or file to pick): shown here, answered here.
      onAsk(fn) {
        askListeners.add(fn);
        for (const ask of pendingAsks.values()) fn(ask);
        return () => askListeners.delete(fn);
      },
      answer(id, value) {
        pendingAsks.delete(id);
        client.answer(id, value);
      },
      browse: (askId, dir) => client.invoke('remote:browse', askId, dir),
      retry: () => client.retry(),
      leave() {
        client.close();
        location.href = leaveUrl();
      },
    },
    ...(phone ? { secrets: phone.secrets, llm: phone.llm, android: phone.android } : {}),
    disk: {
      open: inv('disk:open'),
      read: inv('disk:read'),
      readBytes: inv('disk:read-bytes'),
      editorConfig: inv('disk:editorconfig'),
      readAppended: inv('disk:read-appended'),
      write: inv('disk:write'),
      writeBytes: inv('disk:write-bytes'),
      stat: inv('disk:stat'),
      watch: inv('disk:watch'),
      pathOf: () => '',
      openTyped: inv('disk:open-typed'),
      expandTyped: inv('disk:expand-typed'),
      onChanged: on('disk:changed'),
      takeLaunched: async () => [],
      onLaunched: () => () => {},
    },
    folders: {
      pick: inv('folder:pick'),
      roots: inv('folder:roots'),
      allowParent: inv('folder:allow-parent'),
      allowUp: inv('folder:allow-up'),
      forget: inv('folder:forget'),
      list: inv('folder:list'),
      properties: inv('folder:properties'),
      size: inv('folder:size'),
      chmod: inv('folder:chmod'),
      find: inv('folder:find'),
      stopFind: inv('folder:find-stop'),
      findNames: inv('folder:find-names'),
      index: inv('folder:index'),
      replace: inv('folder:replace'),
      replaceUndo: inv('folder:replace-undo'),
      eolScan: inv('folder:eol-scan'),
      eolConvert: inv('folder:eol-convert'),
      eolUndo: inv('folder:eol-undo'),
      eolStop: inv('folder:eol-stop'),
      onEolProgress: on('folder:eol-progress'),
      onFound(cb) {
        const a = on('folder:found')((data) => cb({ type: 'found', ...data }));
        const b = on('folder:find-progress')((data) => cb({ type: 'progress', ...data }));
        return () => (a(), b());
      },
      newFile: inv('folder:new-file'),
      newFolder: inv('folder:new-folder'),
      rename: inv('folder:rename'),
      move: inv('folder:move'),
      copy: inv('folder:copy'),
      existing: inv('folder:existing'),
      existingCompare: inv('folder:existing-compare'),
      archiveList: inv('archive:list'),
      archiveExtract: inv('archive:extract'),
      archiveCompress: inv('archive:compress'),
      archiveStop: inv('archive:stop'),
      onArchiveProgress: on('archive:progress'),
      copyIn: notHere('Pasting files from this device'),
      trash: inv('folder:trash'),
      transfers: inv('transfer:list'),
      stopTransfer: inv('transfer:stop'),
      onTransfer: on('transfer:update'),
      // "Open with its program": the program is the computer's; here the file comes to this device.
      async openExternal(path) {
        const bytes = await client.invoke('disk:read-bytes', path);
        download(String(path).split(/[\\/]/).pop() || 'file', bytes);
      },
      readImage: inv('folder:read-image'),
      peekBytes: inv('folder:peek-bytes'),
      peekText: inv('folder:peek-text'),
      watch: inv('folder:watch'),
      onChanged: on('folder:changed'),
      // Its home, Desktop, Documents and Downloads (Folders' quick places).
      places: inv('folder:places'),
      paste: async () => {
        document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: new DataTransfer(), bubbles: true }));
      },
    },
    compare: {
      scan: inv('compare:scan'),
      scanPart: inv('compare:scan-part'),
      same: inv('compare:same'),
      copy: inv('compare:copy'),
      remove: inv('compare:remove'),
    },
    terminal: {
      open: inv('term:open'),
      shells: inv('term:shells'),
      tasks: inv('tasks:files'),
      testProject: inv('tests:project'),
      testPrepare: inv('tests:prepare'),
      testReport: inv('tests:report'),
      input: (id, data) => client.send('term:input', id, data),
      resize: inv('term:resize'),
      close: inv('term:close'),
      list: inv('term:list'),
      attach: inv('term:attach'),
      detach: inv('term:detach'),
      describe: inv('term:describe'),
      ownKeys: async () => {},
      onData: on('term:data'),
      onExit: on('term:exit'),
    },
    project: {
      settings: inv('project:settings'),
      trust: inv('project:trust'),
      untrust: inv('project:untrust'),
    },
    ask: {
      folders: inv('ask:folders'),
      stop: inv('ask:stop'),
    },
    code: {
      declarations: inv('code:declarations'),
      symbols: inv('code:symbols'),
    },
    git: {
      status: inv('git:status'),
      head: inv('git:head'),
      act: inv('git:act'),
      index: inv('git:index'),
      stageText: inv('git:stage-text'),
      blame: inv('git:blame'),
      commit: inv('git:commit'),
      fileAt: inv('git:file-at'),
      info: inv('git:info'),
      init: inv('git:init'),
      onProgress: on('git:progress'),
    },
    lsp: {
      start: inv('lsp:start'),
      // Synced notes' servers would run in a folder of the computer's: not from here.
      startNote: async () => ({ none: true }),
      send: (id, message) => client.send('lsp:send', id, message),
      stop: inv('lsp:stop'),
      restart: inv('lsp:restart'),
      list: inv('lsp:list'),
      multiRoot: inv('lsp:multi-root'),
      catalog: inv('lsp:catalog'),
      stopEntry: inv('lsp:stop-entry'),
      customList: async () => [],
      customSave: notHere('Adding a language server'),
      customRemove: async () => {},
      onMessage: on('lsp:message'),
      onStatus: on('lsp:status'),
    },
  };
  const root = document.documentElement;
  root.dataset.remote = 'on';
  addEventListener('pagehide', (e) => {
    if (!e.persisted) client.close();
  });
  // Brought back from the browser's back-forward cache: the connection was closed; start over.
  addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
}

if (record && typeof window !== 'undefined') install(record);
