// Exposes a small, explicit API to the web app. Runs sandboxed with context
// isolation, so the page never gets direct access to Node or Electron.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Alt held for the mouse (Alt+drag selects a column) must not show the menu bar when it is let go.
if (process.platform !== 'darwin') {
  for (const type of ['mousedown', 'wheel']) {
    window.addEventListener(type, (e) => e.altKey && ipcRenderer.send('menu:alt-used'), { capture: true, passive: true });
  }
}

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  // The window minimized or hidden in the tray, or the computer locked or asleep (files locked with a password lock).
  onWindowAway(callback) {
    const listener = () => callback();
    ipcRenderer.on('window:away', listener);
    return () => ipcRenderer.removeListener('window:away', listener);
  },
  versions: { electron: process.versions.electron, chrome: process.versions.chrome },
  secrets: {
    get: (key) => ipcRenderer.invoke('secret:get', key),
    set: (key, value) => ipcRenderer.invoke('secret:set', key, value),
  },
  openFiles: () => ipcRenderer.invoke('files:open'),
  // opts: { eol } the line endings for this computer (a name picked whose kind needs others gets those).
  saveFile: (name, text, opts) => ipcRenderer.invoke('files:save', name, text, opts),
  llm: {
    request: (id, url, init) => ipcRenderer.invoke('llm:request', id, url, init),
    abort: (id) => ipcRenderer.send('llm:abort', id),
    onChunk(id, callback) {
      const listener = (_event, chunkId, chunk, done, error) => chunkId === id && callback(chunk, done, error);
      ipcRenderer.on('llm:chunk', listener);
      return () => ipcRenderer.removeListener('llm:chunk', listener);
    },
  },
  // Files on disk, edited in place: only ones picked in the open dialog.
  disk: {
    // { title, single }: the dialog's title, one file only (Compare with… Browse).
    open: (opts) => ipcRenderer.invoke('disk:open', opts),
    read: (path) => ipcRenderer.invoke('disk:read', path),
    readBytes: (path) => ipcRenderer.invoke('disk:read-bytes', path),
    editorConfig: (path) => ipcRenderer.invoke('disk:editorconfig', path),
    readAppended: (path, offset, opts) => ipcRenderer.invoke('disk:read-appended', path, offset, opts),
    write: (path, text, opts) => ipcRenderer.invoke('disk:write', path, text, opts),
    writeElevated: (path, text, opts) => ipcRenderer.invoke('disk:write-elevated', path, text, opts),
    // Bytes made here (a diagram's PNG): a new file, or `opts.replace` one there.
    writeBytes: (path, bytes, opts) => ipcRenderer.invoke('disk:write-bytes', path, bytes, opts),
    stat: (path) => ipcRenderer.invoke('disk:stat', path),
    watch: (path, on = true) => ipcRenderer.invoke('disk:watch', path, on),
    show: (path) => ipcRenderer.invoke('disk:show', path),
    // The path of a file dropped on the page ('' for one that is not on disk).
    pathOf: (file) => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        return '';
      }
    },
    // Files and folders pasted from another app: their paths come from the File objects here,
    // never from the page; the main process opens them as if opened with the app.
    openPasted: (files) =>
      ipcRenderer.invoke(
        'disk:take-pasted',
        [...files]
          .map((file) => {
            try {
              return webUtils.getPathForFile(file);
            } catch {
              return '';
            }
          })
          .filter(Boolean),
      ),
    // A path pasted as text: opened after the person confirms it in a native dialog (unless reachable already).
    // `opts`: { vars } (its terminals' variables), { link } (a path clicked in a terminal: its folder asked about too).
    openTyped: (path, opts) => ipcRenderer.invoke('disk:open-typed', path, opts),
    // Where a typed path goes (its variables and ~ expanded), for quick open's row: nothing is allowed by it.
    expandTyped: (path, opts) => ipcRenderer.invoke('disk:expand-typed', path, opts),
    onChanged(callback) {
      const listener = (_event, change) => callback(change);
      ipcRenderer.on('disk:changed', listener);
      return () => ipcRenderer.removeListener('disk:changed', listener);
    },
    // Files and folders the system gave the app ("Open with", the command line): [{ path, dir }].
    takeLaunched: () => ipcRenderer.invoke('disk:take-launched'),
    onLaunched(callback) {
      const listener = () => callback();
      ipcRenderer.on('disk:launched', listener);
      return () => ipcRenderer.removeListener('disk:launched', listener);
    },
  },
  // Two folders compared (here or on servers): listed, files checked byte for byte, copies and removals by relative path.
  compare: {
    scan: (left, right, opts) => ipcRenderer.invoke('compare:scan', left, right, opts),
    // Only `rels` on one side listed again (after a copy there): { entries, gone }.
    scanPart: (root, rels, opts) => ipcRenderer.invoke('compare:scan-part', root, rels, opts),
    same: (left, right, rels) => ipcRenderer.invoke('compare:same', left, right, rels),
    copy: (from, to, rels) => ipcRenderer.invoke('compare:copy', from, to, rels),
    remove: (root, rels) => ipcRenderer.invoke('compare:remove', root, rels),
  },
  // Folders picked in the open dialog: their files can be listed and opened.
  folders: {
    pick: (defaultPath) => ipcRenderer.invoke('folder:pick', defaultPath),
    roots: () => ipcRenderer.invoke('folder:roots'),
    // The folder of a file open here, for the folders view (asked about in a native dialog when new).
    allowParent: (file) => ipcRenderer.invoke('folder:allow-parent', file),
    // Going up past a picked folder: the one above it (or `to`, one further up), asked about in a native dialog when new.
    allowUp: (dir, opts) => ipcRenderer.invoke('folder:allow-up', dir, opts),
    forget: (folder) => ipcRenderer.invoke('folder:forget', folder),
    list: (dir) => ipcRenderer.invoke('folder:list', dir),
    // A folder on this computer in the system's terminal app.
    terminal: (dir) => ipcRenderer.invoke('folder:terminal', dir),
    // Properties: { name, path, dir, size, mtimeMs, mode, owner, group, … }; a folder's size; permissions.
    properties: (p) => ipcRenderer.invoke('folder:properties', p),
    size: (p) => ipcRenderer.invoke('folder:size', p),
    chmod: (paths, mode, opts) => ipcRenderer.invoke('folder:chmod', paths, mode, opts),
    // Find in a folder and the ones inside it: files with matches come through onFound.
    find: (searchId, dir, query, opts) => ipcRenderer.invoke('folder:find', searchId, dir, query, opts),
    stopFind: (searchId) => ipcRenderer.invoke('folder:find-stop', searchId),
    // The filter in the folders inside `dir`: { found: [{ entry, parent }], folders, truncated, stopped }.
    findNames: (searchId, dir, query, opts) => ipcRenderer.invoke('folder:find-names', searchId, dir, query, opts),
    index: (dir, opts) => ipcRenderer.invoke('folder:index', dir, opts),
    replace: (dir, query, opts, replacement, paths) => ipcRenderer.invoke('folder:replace', dir, query, opts, replacement, paths),
    replaceUndo: (id) => ipcRenderer.invoke('folder:replace-undo', id),
    // Line endings of many files: counted (each file's), converted (the scan's list), undone, stopped;
    // progress ({ id, done, total }) for the page's job id.
    eolScan: (id, paths, opts) => ipcRenderer.invoke('folder:eol-scan', id, paths, opts),
    eolConvert: (id, jobId, eol, opts) => ipcRenderer.invoke('folder:eol-convert', id, jobId, eol, opts),
    eolUndo: (undoId) => ipcRenderer.invoke('folder:eol-undo', undoId),
    eolStop: (id) => ipcRenderer.invoke('folder:eol-stop', id),
    onEolProgress(callback) {
      const listener = (_event, progress) => callback(progress);
      ipcRenderer.on('folder:eol-progress', listener);
      return () => ipcRenderer.removeListener('folder:eol-progress', listener);
    },
    onFound(callback) {
      const found = (_event, data) => callback({ type: 'found', ...data });
      const progress = (_event, data) => callback({ type: 'progress', ...data });
      ipcRenderer.on('folder:found', found);
      ipcRenderer.on('folder:find-progress', progress);
      return () => {
        ipcRenderer.removeListener('folder:found', found);
        ipcRenderer.removeListener('folder:find-progress', progress);
      };
    },
    places: () => ipcRenderer.invoke('folder:places'),
    newFile: (dir, name, opts) => ipcRenderer.invoke('folder:new-file', dir, name, opts),
    newFolder: (dir, name) => ipcRenderer.invoke('folder:new-folder', dir, name),
    rename: (from, name) => ipcRenderer.invoke('folder:rename', from, name),
    // `opts.onExists`: 'keep' (both, "name (2)"), 'replace' or 'skip' for names already in `dir`; 'merge'
    // (a folder there takes what the one coming in holds, at every level; `opts.files` for files there: replace, keep, skip).
    // To, from or between servers they return { transfer: id } at once and go on in the
    // background (see `transfers`); otherwise [{ from, to }].
    move: (paths, dir, opts) => ipcRenderer.invoke('folder:move', paths, dir, opts),
    copy: (paths, dir, opts) => ipcRenderer.invoke('folder:copy', paths, dir, opts),
    // Which of these names are in `dir` already.
    existing: (dir, names) => ipcRenderer.invoke('folder:existing', dir, names),
    existingCompare: (dir, paths) => ipcRenderer.invoke('folder:existing-compare', dir, paths),
    // Archives on this computer (7-Zip): what one holds ({ entries, tops, … } or { needsPassword, wrong });
    // extracting one (`opts`: { to: 'here' | 'folder', name, password, onExists }); compressing paths into
    // one in `dir` (`opts`: { name, format, level, password, hideNames, volume, exclude }). `id` is the
    // page's own, for archive:progress ({ id, done, total }) and Stop.
    archiveList: (file, opts) => ipcRenderer.invoke('archive:list', file, opts),
    archiveExtract: (id, file, opts) => ipcRenderer.invoke('archive:extract', id, file, opts),
    archiveCompress: (id, paths, dir, opts) => ipcRenderer.invoke('archive:compress', id, paths, dir, opts),
    archiveStop: (id) => ipcRenderer.invoke('archive:stop', id),
    onArchiveProgress(callback) {
      const listener = (_event, progress) => callback(progress);
      ipcRenderer.on('archive:progress', listener);
      return () => ipcRenderer.removeListener('archive:progress', listener);
    },
    // Copied or cut files on the system clipboard for the file explorer; whether they are still there.
    clipFiles: (paths, op) => ipcRenderer.invoke('folder:clip-files', paths, op),
    clipOurs: () => ipcRenderer.invoke('folder:clip-ours'),
    // Files pasted or dropped from other apps (File objects): copied into `dir`.
    copyIn(files, dir, opts) {
      const paths = [...files].map((file) => {
        try {
          return webUtils.getPathForFile(file);
        } catch {
          return '';
        }
      });
      return ipcRenderer.invoke('folder:copy-in', paths.filter(Boolean), dir, opts);
    },
    trash: (paths) => ipcRenderer.invoke('folder:trash', paths),
    // Copies to, from and between servers running in the background: their state now, a
    // stop, and every change (throttled while bytes move).
    transfers: () => ipcRenderer.invoke('transfer:list'),
    stopTransfer: (id) => ipcRenderer.invoke('transfer:stop', id),
    onTransfer(callback) {
      const listener = (_event, job) => callback(job);
      ipcRenderer.on('transfer:update', listener);
      return () => ipcRenderer.removeListener('transfer:update', listener);
    },
    openExternal: (file) => ipcRenderer.invoke('folder:open-external', file),
    readImage: (file) => ipcRenderer.invoke('folder:read-image', file),
    // For the preview: a picture's or PDF's bytes; the start of a text file ({ text, more }).
    peekBytes: (file) => ipcRenderer.invoke('folder:peek-bytes', file),
    peekText: (file) => ipcRenderer.invoke('folder:peek-text', file),
    // The folders shown (a path, or several side by side; null stops): 'folder:changed' tells.
    // `group` 'panes': a two-pane tab's, watched apart from the sidebar's.
    watch: (dirs, group) => ipcRenderer.invoke('folder:watch', dirs, group),
    onChanged(callback) {
      const listener = (_event, change) => callback(change);
      ipcRenderer.on('folder:changed', listener);
      return () => ipcRenderer.removeListener('folder:changed', listener);
    },
    // Ctrl+V in the page: a paste event with the files copied in other apps.
    paste: () => ipcRenderer.invoke('edit:paste'),
  },
  // The data on this computer in local mode: the folder Tracker shares (localStore.cjs), for localRepo.js.
  data: {
    get: (key) => ipcRenderer.invoke('data:get', key),
    put: (key, value) => ipcRenderer.invoke('data:put', key, value),
    cas: (key, expected, value) => ipcRenderer.invoke('data:cas', key, expected, value),
    del: (key) => ipcRenderer.invoke('data:del', key),
    list: (prefix) => ipcRenderer.invoke('data:list', prefix),
    info: () => ipcRenderer.invoke('data:info'),
    show: () => ipcRenderer.invoke('data:show'),
    onChanged(callback) {
      const listener = () => callback();
      ipcRenderer.on('data:changed', listener);
      ipcRenderer.send('data:watch');
      return () => ipcRenderer.removeListener('data:changed', listener);
    },
  },
  // Servers (SFTP, FTP, FTPS): files there are remote://<id>/<path> and go through disk and folders above.
  // Find by asking: the folders shown measured against a plan (askFind.js); a tracker item opened in the Tracker app.
  ask: {
    folders: (searchId, dirs, plan, opts) => ipcRenderer.invoke('ask:folders', searchId, dirs, plan, opts),
    stop: (searchId) => ipcRenderer.invoke('ask:stop', searchId),
  },
  tracker: {
    openItem: (id, webUrl) => ipcRenderer.invoke('tracker:open-item', id, webUrl),
  },
  // Code across the folders shown: where a name is declared, symbols by name (Ctrl+T).
  code: {
    declarations: (dirs, word) => ipcRenderer.invoke('code:declarations', dirs, word),
    symbols: (dirs, query) => ipcRenderer.invoke('code:symbols', dirs, query),
  },
  // Docker here (Dockerize): { installed, running, client, arch, server, compose, buildx, problem, message }.
  docker: {
    info: () => ipcRenderer.invoke('docker:info'),
  },
  // Git for folders on this computer, on SSH servers and in places (remote:// folders with a
  // shell): status, a file at the last commit ({ offline } for a server not connected now).
  git: {
    status: (dir) => ipcRenderer.invoke('git:status', dir),
    head: (file) => ipcRenderer.invoke('git:head', file),
    // The commands that change a repository (stage, commit, branches, stash, fetch, pull, push).
    act: (dir, action) => ipcRenderer.invoke('git:act', dir, action),
    index: (file) => ipcRenderer.invoke('git:index', file),
    stageText: (file, text) => ipcRenderer.invoke('git:stage-text', file, text),
    // Blame of the editor's text ({ format, known }), a commit for its card, a file at a commit.
    blame: (file, text, opts) => ipcRenderer.invoke('git:blame', file, text, opts),
    commit: (file, hash) => ipcRenderer.invoke('git:commit', file, hash),
    fileAt: (file, hash, rel) => ipcRenderer.invoke('git:file-at', file, hash, rel),
    // Making a folder a repository: { installed, root, defaultBranch }, then git init.
    info: (dir) => ipcRenderer.invoke('git:info', dir),
    init: (dir, opts) => ipcRenderer.invoke('git:init', dir, opts),
    onProgress(callback) {
      const listener = (_event, progress) => callback(progress);
      ipcRenderer.on('git:progress', listener);
      return () => ipcRenderer.removeListener('git:progress', listener);
    },
  },
  remote: {
    connections: () => ipcRenderer.invoke('remote:connections'),
    // `secrets`: { password, passphrase } to keep (sent once; never read back).
    save: (conn, secrets) => ipcRenderer.invoke('remote:save', conn, secrets),
    delete: (id) => ipcRenderer.invoke('remote:delete', id),
    test: (conn, secrets) => ipcRenderer.invoke('remote:test', conn, secrets),
    // Docker containers and WSL distributions to open ({ docker, wsl, notes }), whether each
    // kind is here at all, and starting a stopped container picked from the list.
    places: () => ipcRenderer.invoke('remote:places'),
    placeKinds: () => ipcRenderer.invoke('remote:place-kinds'),
    startContainer: (name) => ipcRenderer.invoke('remote:start-container', name),
    connect: (id) => ipcRenderer.invoke('remote:connect', id),
    // A path typed for a server: ~ and $HOME at its start are its home.
    expandPath: (id, typed) => ipcRenderer.invoke('remote:expand-path', id, typed),
    disconnect: (id) => ipcRenderer.invoke('remote:disconnect', id),
    forgetHostKey: (id) => ipcRenderer.invoke('remote:forget-host-key', id),
    pickKey: () => ipcRenderer.invoke('remote:pick-key'),
    // The hosts in ~/.ssh/config, and setting some of them up (by their Host names).
    sshConfig: () => ipcRenderer.invoke('remote:ssh-config'),
    importSsh: (aliases) => ipcRenderer.invoke('remote:import-ssh', aliases),
    answerHostKey: (question, ok) => ipcRenderer.invoke('remote:host-key-answer', question, ok),
    // `answer`: { answers: [text], remember } or null to cancel.
    answerPrompt: (question, answer) => ipcRenderer.invoke('remote:prompt-answer', question, answer),
    onPrompt(callback) {
      const listener = (_event, info) => callback(info);
      ipcRenderer.on('remote:prompt', listener);
      return () => ipcRenderer.removeListener('remote:prompt', listener);
    },
    // A question not answered in time (the sign-in gave up): { question }.
    onPromptGone(callback) {
      const listener = (_event, info) => callback(info);
      ipcRenderer.on('remote:prompt-gone', listener);
      return () => ipcRenderer.removeListener('remote:prompt-gone', listener);
    },
    onStatus(callback) {
      const listener = (_event, status) => callback(status);
      ipcRenderer.on('remote:status', listener);
      return () => ipcRenderer.removeListener('remote:status', listener);
    },
    onHostKey(callback) {
      const listener = (_event, info) => callback(info);
      ipcRenderer.on('remote:host-key', listener);
      return () => ipcRenderer.removeListener('remote:host-key', listener);
    },
  },
  // Mirrors: a folder on a server kept the same as one here.
  mirrors: {
    list: () => ipcRenderer.invoke('mirror:list'),
    pickLocal: (suggested) => ipcRenderer.invoke('mirror:pick-local', suggested),
    save: (mirror) => ipcRenderer.invoke('mirror:save', mirror),
    delete: (id) => ipcRenderer.invoke('mirror:delete', id),
    // { confirmDeletes: [rel] } deletes those (deleted here) on the server too; { restore: [rel] } brings them back instead.
    sync: (id, opts) => ipcRenderer.invoke('mirror:sync', id, opts),
    // By hand: what an upload or a download would do ({ quiet }: not connecting), the transfer, its history and Undo.
    check: (id, paths, direction, opts) => ipcRenderer.invoke('mirror:check', id, paths, direction, opts),
    transfer: (id, items, direction) => ipcRenderer.invoke('mirror:transfer', id, items, direction),
    undo: (entryId) => ipcRenderer.invoke('mirror:undo', entryId),
    history: (id) => ipcRenderer.invoke('mirror:history', id),
    historyText: (entryId, rel) => ipcRenderer.invoke('mirror:history-text', entryId, rel),
    onStatus(callback) {
      const listener = (_event, mirror) => callback(mirror);
      ipcRenderer.on('mirror:status', listener);
      return () => ipcRenderer.removeListener('mirror:status', listener);
    },
  },
  // Terminals on servers (SSH): a shell over the server's connection.
  terminal: {
    open: (connId, opts) => ipcRenderer.invoke('term:open', connId, opts),
    // A terminal kept on a server (tmux) ended for good: its session there goes too.
    endKept: (connId, keep) => ipcRenderer.invoke('term:end-kept', connId, keep),
    // The shells on this computer ({ id, label, kind }), to open one by its id.
    shells: () => ipcRenderer.invoke('term:shells'),
    // A terminal as administrator: what to type into a new one ({ how, line, shell }), or Windows' elevated window.
    admin: (wanted) => ipcRenderer.invoke('term:admin', wanted),
    adminWindow: (dir) => ipcRenderer.invoke('term:admin-window', dir),
    // Tasks in the projects around these folders (package.json, Makefile, pyproject.toml, composer.json).
    tasks: (dirs) => ipcRenderer.invoke('tasks:files', dirs),
    // Running tests: the project around a test file, a report file for a run, and what it wrote.
    testProject: (file) => ipcRenderer.invoke('tests:project', file),
    testPrepare: (file, ext) => ipcRenderer.invoke('tests:prepare', file, ext),
    testReport: (id) => ipcRenderer.invoke('tests:report', id),
    input: (id, data) => ipcRenderer.send('term:input', id, data),
    resize: (id, cols, rows) => ipcRenderer.invoke('term:resize', id, cols, rows),
    close: (id) => ipcRenderer.invoke('term:close', id),
    // The terminals running on this computer (this window's and a phone's), to join one.
    list: () => ipcRenderer.invoke('term:list'),
    attach: (id) => ipcRenderer.invoke('term:attach', id),
    detach: (id) => ipcRenderer.invoke('term:detach', id),
    describe: (id, what) => ipcRenderer.invoke('term:describe', id, what),
    // true while a terminal has the keys: the menu's shortcuts go to it.
    ownKeys: (own) => ipcRenderer.invoke('term:keys', own),
    onData(callback) {
      const listener = (_event, chunk) => callback(chunk);
      ipcRenderer.on('term:data', listener);
      return () => ipcRenderer.removeListener('term:data', listener);
    },
    onExit(callback) {
      const listener = (_event, info) => callback(info);
      ipcRenderer.on('term:exit', listener);
      return () => ipcRenderer.removeListener('term:exit', listener);
    },
  },
  // Settings per project (.tracker-editor.json): what the main process found for a file or a folder
  // ({ folder, fresh }); trusting one is asked in a native dialog there, never answered here.
  project: {
    settings: (target, opts) => ipcRenderer.invoke('project:settings', target, opts),
    trust: (path) => ipcRenderer.invoke('project:trust', path),
    untrust: (path) => ipcRenderer.invoke('project:untrust', path),
  },
  // Language servers (lsp.cjs) for files here, on SSH servers and synced: the page names a file, never a program.
  lsp: {
    start: (path, opts) => ipcRenderer.invoke('lsp:start', path, opts),
    startNote: (key, name, opts) => ipcRenderer.invoke('lsp:start-note', key, name, opts),
    send: (id, message) => ipcRenderer.send('lsp:send', id, message),
    stop: (id) => ipcRenderer.invoke('lsp:stop', id),
    restart: (id) => ipcRenderer.invoke('lsp:restart', id),
    list: () => ipcRenderer.invoke('lsp:list'),
    multiRoot: (id, can) => ipcRenderer.invoke('lsp:multi-root', id, can),
    catalog: () => ipcRenderer.invoke('lsp:catalog'),
    stopEntry: (entryId) => ipcRenderer.invoke('lsp:stop-entry', entryId),
    // Servers the person adds: saving one asks in a native dialog (the page cannot add one alone).
    customList: () => ipcRenderer.invoke('lsp:custom-list'),
    customSave: (def) => ipcRenderer.invoke('lsp:custom-save', def),
    customRemove: (id) => ipcRenderer.invoke('lsp:custom-remove', id),
    onMessage(callback) {
      const listener = (_event, message) => callback(message);
      ipcRenderer.on('lsp:message', listener);
      return () => ipcRenderer.removeListener('lsp:message', listener);
    },
    onStatus(callback) {
      const listener = (_event, status) => callback(status);
      ipcRenderer.on('lsp:status', listener);
      return () => ipcRenderer.removeListener('lsp:status', listener);
    },
  },
  // Debugging (dap.cjs): the page names a file; the main process picks the adapter and fills
  // in the launch. `child` opens a session the adapter asked for (js-debug's startDebugging).
  dap: {
    start: (path, opts) => ipcRenderer.invoke('dap:start', path, opts),
    child: (parentId, seq) => ipcRenderer.invoke('dap:child', parentId, seq),
    send: (id, message) => ipcRenderer.send('dap:send', id, message),
    stop: (id) => ipcRenderer.invoke('dap:stop', id),
    // F11 is Step into while a session runs (the View menu gives it up).
    active: (on) => ipcRenderer.send('debug:active', Boolean(on)),
    onMessage(callback) {
      const listener = (_event, message) => callback(message);
      ipcRenderer.on('dap:message', listener);
      return () => ipcRenderer.removeListener('dap:message', listener);
    },
    onExit(callback) {
      const listener = (_event, info) => callback(info);
      ipcRenderer.on('dap:exit', listener);
      return () => ipcRenderer.removeListener('dap:exit', listener);
    },
  },
  // HTML projects served on 127.0.0.1 (previewServer.cjs): the page names a file the editor may
  // open; the main process makes the address. `open` shows it in the browser; `text` is a file's
  // unsaved text (null: the file again); `note` a note's text as one page (null forgets it).
  preview: {
    url: (path) => ipcRenderer.invoke('preview:url', path),
    open: (path) => ipcRenderer.invoke('preview:open', path),
    page: (path) => ipcRenderer.invoke('preview:page', path),
    text: (path, text) => ipcRenderer.invoke('preview:text', path, text),
    note: (key, name, text) => ipcRenderer.invoke('preview:note', key, name, text),
    onChanged(callback) {
      const listener = (_event, info) => callback(info);
      ipcRenderer.on('preview:changed', listener);
      return () => ipcRenderer.removeListener('preview:changed', listener);
    },
  },
  // Dragging tabs or files out to other apps: { path } or { paths } on disk, or { name, text } for a copy.
  drag: {
    start: (item) => ipcRenderer.send('drag:start', item),
    onEnd(callback) {
      const listener = (_event, info) => callback(info);
      ipcRenderer.on('drag:end', listener);
      return () => ipcRenderer.removeListener('drag:end', listener);
    },
  },
  // Receives a model service's answers by webhook (port and path from Settings).
  webhook: {
    listen: (opts) => ipcRenderer.invoke('webhook:listen', opts),
    close: () => ipcRenderer.invoke('webhook:close'),
    onEvent(callback) {
      const listener = (_event, data) => callback(data);
      ipcRenderer.on('webhook:event', listener);
      return () => ipcRenderer.removeListener('webhook:event', listener);
    },
  },
  // Types text into the window that has the focus after `wait` ms (remote desktops that block pasting).
  typing: {
    start: (text, opts) => ipcRenderer.invoke('type:start', text, opts),
    stop: () => ipcRenderer.send('type:stop'),
    onProgress(callback) {
      const listener = (_event, typed) => callback(typed);
      ipcRenderer.on('type:progress', listener);
      return () => ipcRenderer.removeListener('type:progress', listener);
    },
  },
  // Tray, quick capture and clipboard history settings (kept by the main process).
  prefs: {
    get: () => ipcRenderer.invoke('prefs:get'),
    set: (patch) => ipcRenderer.invoke('prefs:set', patch),
  },
  // The tinta command for terminals (electron/cliCommand.cjs): its state, and putting it in or taking it out.
  cli: {
    status: () => ipcRenderer.invoke('cli:status'),
    install: () => ipcRenderer.invoke('cli:install'),
    remove: () => ipcRenderer.invoke('cli:remove'),
  },
  // The tinta command on SSH servers (0.57): set up there, and what a server's `tinta` asks to open
  // ({ question, id, name, reqId, items, wait } → answer(question, { ok, waiting, notes, message })).
  serverCli: {
    status: (id) => ipcRenderer.invoke('server-cli:status', id),
    install: (id) => ipcRenderer.invoke('server-cli:install', id),
    remove: (id) => ipcRenderer.invoke('server-cli:remove', id),
    // The servers this page's terminals are on (theirs, or an ssh login's).
    watch: (ids) => ipcRenderer.invoke('server-cli:watch', ids),
    answer: (question, result) => ipcRenderer.invoke('server-cli:answer', question, result),
    done: (id, reqId) => ipcRenderer.invoke('server-cli:done', id, reqId),
    onRequest(callback) {
      const listener = (_event, info) => callback(info);
      ipcRenderer.on('server-cli:request', listener);
      return () => ipcRenderer.removeListener('server-cli:request', listener);
    },
  },
  capture: {
    open: () => ipcRenderer.invoke('capture:open'),
    take: () => ipcRenderer.invoke('capture:take'),
  },
  // Text from a screenshot: you drag around part of the screen; resolves to its PNG bytes (or null).
  ocr: {
    snip: () => ipcRenderer.invoke('ocr:snip'),
  },
  // The floating file (0.65): its window on top of others or not, and the main window brought back.
  float: {
    allow: () => ipcRenderer.invoke('float:allow'),
    onTop: (on) => ipcRenderer.invoke('float:on-top', Boolean(on)),
    state: () => ipcRenderer.invoke('float:state'),
    showMain: () => ipcRenderer.invoke('float:show-main'),
  },
  clipboardHistory: {
    list: () => ipcRenderer.invoke('clip:list'),
    copy: (id) => ipcRenderer.invoke('clip:copy', id),
    remove: (id) => ipcRenderer.invoke('clip:remove', id),
    pin: (id, on) => ipcRenderer.invoke('clip:pin', id, on),
    clear: () => ipcRenderer.invoke('clip:clear'),
    // The next copy (from a file locked with a password) stays out of the history.
    skipNext: () => ipcRenderer.invoke('clip:skip-next'),
    // A password (0.64): put on the clipboard kept out of histories, taken off after `seconds`
    // while still there; `clearSecret` takes it off now (the vault locked).
    copySecret: (text, seconds) => ipcRenderer.invoke('clip:secret', text, seconds),
    clearSecret: () => ipcRenderer.invoke('clip:secret-clear'),
    onChanged(callback) {
      const listener = () => callback();
      ipcRenderer.on('clip:changed', listener);
      return () => ipcRenderer.removeListener('clip:changed', listener);
    },
  },
  // Using this computer from a phone (0.66): Settings' controls, and the relay's socket, which
  // this window holds (relayIn: a frame it got; onRelayOut: a frame to send).
  remoteHost: {
    state: () => ipcRenderer.invoke('remote-host:state'),
    set: (patch) => ipcRenderer.invoke('remote-host:set', patch),
    pair: () => ipcRenderer.invoke('remote-host:pair'),
    stopPairing: () => ipcRenderer.invoke('remote-host:pair-stop'),
    remove: (id) => ipcRenderer.invoke('remote-host:remove', id),
    tailscale: () => ipcRenderer.invoke('remote-host:tailscale'),
    serve: (on) => ipcRenderer.invoke('remote-host:serve', on),
    claimRelay: () => ipcRenderer.invoke('remote-host:relay-claim'),
    relayKey: (key) => ipcRenderer.invoke('remote-host:relay-key', key),
    relayConfig: () => ipcRenderer.invoke('remote-host:relay-config'),
    relayIn: (msg) => ipcRenderer.send('remote-host:relay-in', msg),
    relayState: (connected, problem) => ipcRenderer.send('remote-host:relay-state', connected, problem),
    onRelayOut(callback) {
      const listener = (_event, msg) => callback(msg);
      ipcRenderer.on('remote-host:relay-out', listener);
      return () => ipcRenderer.removeListener('remote-host:relay-out', listener);
    },
    onChanged(callback) {
      const listener = () => callback();
      ipcRenderer.on('remote-host:changed', listener);
      return () => ipcRenderer.removeListener('remote-host:changed', listener);
    },
  },
  closeReady: () => ipcRenderer.send('app:close-ready'),
  // The keys in effect (command id → accelerator, '' for none), for the menu to show and register.
  setMenuKeys: (keys) => ipcRenderer.send('menu:keys', keys),
  onCommand(callback) {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('command', listener);
    return () => ipcRenderer.removeListener('command', listener);
  },
});
