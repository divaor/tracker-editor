// The tinta command on SSH servers, in the page (0.57; electron/serverCli.cjs is the server's side
// and the main process's). `tinta notes.txt` typed on a server reaches here as a request whose items
// are that server's paths (made by the main process from what the server said; never a path here):
// files open as tabs (at a line, or new and made when saved), folders show in Folders. The text
// takes the keys; when a request's tabs are all closed the terminal that was in use gets them back
// (edit, Ctrl+S, Ctrl+W: back at the prompt, as with nano), and `tinta -w` is told it may stop
// waiting. The page also says which servers its terminals are on (theirs, or the one an ssh login
// typed in one reaches: a saved connection that matches), which the main process looks at every
// second and connects without questions when it can.
import { activeTerminal, allTerminals, focusTerminal, focusedTerminal, runningLogin, setActiveTerminal, PANEL } from './terminals.js';
import { servers } from './servers.js';
import { connectionForLogin } from './terminalPaths.js';
import { configHosts } from './terminalLinks.js';
import { diskKey } from './store.js';
import { isRemotePath, remoteParts } from './where.js';

const bridge = () => globalThis.window?.desktop?.serverCli;
const sshServer = (id) => servers().find((c) => c.id === id && c.protocol === 'sftp') ?? null;
const inTerminal = () => Boolean(document.activeElement?.closest?.('.xterm'));

/** The SSH server a terminal is on: its own, or the one the ssh login running in it reaches (a saved connection). */
export async function serverOfTerminal(s) {
  if (!s) return null;
  if (s.connId && s.connId !== 'local') return sshServer(s.connId);
  const login = runningLogin(s);
  if (!login) return null;
  const conn = connectionForLogin(login, { connections: servers(), sshHosts: await configHosts() });
  return conn?.protocol === 'sftp' ? conn : null;
}

/**
 * The page's side: `open(request)` → the answer for the command, `watchTerminals()` (call on every
 * change of terminals or servers), `tabsChanged()` (on every change of the open tabs),
 * `serverInContext()` (the server a command about it means), `terminalsOn(id)`.
 * `actions`: openFromCommand, showFolderPlaced, focusText (the editor takes the keys), openTab (a
 * Terminals tab by key).
 */
export function createServerCommand({ actions, store }) {
  const back = []; // { keys: Set, terminal, wait: { id, reqId } | null }
  const serverOf = new Map(); // terminal key → its SSH server's id, as last worked out (for menus, which cannot wait)
  let sent = '';
  let timer = null;

  async function open(q) {
    const terminal = inTerminal() ? focusedTerminal() : null;
    const keys = new Set();
    const notes = [];
    let opened = 0;
    for (const item of Array.isArray(q?.items) ? q.items : []) {
      if (typeof item?.path !== 'string' || !isRemotePath(item.path) || remoteParts(item.path)?.id !== q.id) continue;
      if (item.dir) {
        actions.showFolderPlaced(item.path);
        opened++;
        continue;
      }
      await actions.openFromCommand({ path: item.path, folder: item.folder, line: item.line, column: item.column, create: item.create }, { folders: false });
      if (store.diskTab(item.path)) {
        keys.add(diskKey(item.path));
        opened++;
      } else notes.push(`Not opened: ${item.shown ?? item.path}`);
    }
    if (!opened) return { ok: false, message: notes[0] ?? 'Tinta could not open it.', notes: notes.slice(1) };
    if (keys.size) {
      actions.focusText();
      if (terminal || q.wait) back.push({ keys, terminal, wait: q.wait ? { id: q.id, reqId: q.reqId } : null });
    }
    return { ok: true, waiting: Boolean(q.wait && keys.size), notes };
  }

  function tabsChanged() {
    const open = new Set(store.session.open);
    for (const entry of back.slice()) {
      if ([...entry.keys].some((k) => open.has(k))) continue;
      back.splice(back.indexOf(entry), 1);
      if (entry.wait) bridge()?.done(entry.wait.id, entry.wait.reqId).catch(() => {});
      const s = entry.terminal;
      // Back to the terminal it was typed in, unless the keys went somewhere else meanwhile.
      if (s && allTerminals().includes(s) && !s.closed && !document.activeElement?.closest?.('input, textarea, select, [contenteditable="true"]:not(.cm-content), .modal')) {
        if (s.host !== PANEL) actions.openTab(`c:${s.host}`);
        setActiveTerminal(s);
        setTimeout(() => focusTerminal(s), 80);
      }
    }
  }

  async function sendTerminals() {
    const ids = new Set();
    serverOf.clear();
    for (const s of allTerminals()) {
      if (s.exited || s.closed) continue;
      const conn = await serverOfTerminal(s).catch(() => null);
      if (!conn) continue;
      ids.add(conn.id);
      serverOf.set(s.key, conn.id);
    }
    const now = [...ids].sort().join(',');
    if (now === sent) return;
    sent = now;
    bridge()?.watch([...ids]).catch(() => {});
  }
  function watchTerminals() {
    if (!bridge()) return;
    clearTimeout(timer);
    timer = setTimeout(sendTerminals, 300);
  }

  /** The server a command about it means: the terminal in use's, else the open file's, else the folder in Folders'; or null. */
  async function serverInContext({ diskPath = '', folder = '' } = {}) {
    const fromTerminal = await serverOfTerminal(inTerminal() ? focusedTerminal() : null).catch(() => null);
    if (fromTerminal) return fromTerminal.id;
    for (const p of [diskPath, folder]) {
      const id = isRemotePath(p) ? remoteParts(p)?.id : null;
      if (id && sshServer(id)) return id;
    }
    const s = await serverOfTerminal(activeTerminal()).catch(() => null);
    return s?.id ?? null;
  }

  /** The terminals on a server (its own, or an ssh login to it), the one in use first. */
  async function terminalsOn(id) {
    const out = [];
    for (const s of allTerminals()) if (!s.exited && !s.closed && (await serverOfTerminal(s).catch(() => null))?.id === id) out.push(s);
    const first = focusedTerminal();
    return out.sort((a, b) => (b === first) - (a === first));
  }

  /** A terminal's SSH server as last worked out (a terminal's own at once), or null: for its menus. */
  const serverNow = (s) => (s?.connId && s.connId !== 'local' ? (sshServer(s.connId)?.id ?? null) : (serverOf.get(s?.key) ?? null));

  return { open, tabsChanged, watchTerminals, serverInContext, terminalsOn, serverNow };
}
