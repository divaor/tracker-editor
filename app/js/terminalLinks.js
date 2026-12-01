// A path clicked in a terminal (terminals.js setPathHandler): the file opens in a tab (at its line
// for "file:line"), a folder shows in Folders, and the file's folder is shown beside the folders
// shown, the file picked in it (setting terminalLinkFolders, on unless false; a folder shown already,
// or one holding it, is only revealed). Where it is (terminalPaths.js linkTarget): on the terminal's
// server; on the server an ssh login run in it reaches (a saved connection that matches, else Save
// as a server connection… and then it opens); else on this computer, where one not reachable yet is
// asked about in a native dialog naming it and its folder (disk:open-typed with `link`): nothing is
// allowed any other way. Whether it is there is looked at on the click, never on hover.
import { connectionForLogin, linkTarget, posixNormal } from './terminalPaths.js';
import { server, servers } from './servers.js';
import { getSettings } from './settings.js';
import { isWithin, opensHere, samePath, withCurrent } from './folders.js';
import { isAndroidApp } from './platform.js';
import { terminalFolder, terminalVariables } from './terminals.js';
import { toRemoteUri } from './where.js';
import { toast } from './ui/components.js';

const message = (err) => String(err?.message ?? err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
const nameOf = (p) => String(p).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
const withFolders = () => getSettings().terminalLinkFolders !== false;

// ~/.ssh/config's hosts (desktop): read once a while, for matching a login to a saved server.
let sshHosts = null;
let sshHostsAt = 0;
export async function configHosts() {
  if (!window.desktop?.remote?.sshConfig || isAndroidApp()) return [];
  if (sshHosts && Date.now() - sshHostsAt < 30_000) return sshHosts;
  const config = await window.desktop.remote.sshConfig().catch(() => null);
  sshHosts = config?.hosts ?? [];
  sshHostsAt = Date.now();
  return sshHosts;
}

/** The actions for a clicked terminal path, given the app's `actions` (openDiskPath, showFolderOf, showInFolders, saveLoginAsServer, cannotConnect). */
export function createTerminalLinkActions({ actions }) {
  // A file: in a tab (at its line), its folder in Folders beside the others; a file that does not
  // open here (a picture, an archive) is shown picked in its folder.
  async function openFound(path, { dir, line, column }) {
    if (dir) {
      // A folder shown: worked in; one inside a folder shown: revealed there; else beside the others.
      const shown = withCurrent(getSettings().folderSections, getSettings().folder);
      if (shown.some((f) => samePath(f, path))) return actions.showFolderPlaced(path);
      if (shown.some((f) => isWithin(path, f))) return actions.showFolderOf(path);
      return actions.showInFolders(path, { beside: true });
    }
    if (!opensHere(nameOf(path))) return actions.showFolderOf(path);
    const failed = await actions.openDiskPath(path, { line, column });
    if (!failed && withFolders()) await actions.showFolderOf(path);
  }

  // On a server (connected first: the person clicked), `path` or `typed` (~/…, $HOME/…: its home).
  async function openOnServer(id, { path, typed, line, column }) {
    const conn = server(id);
    if (!conn) return toast('That server is not set up here any more.', { kind: 'error' });
    try {
      await window.desktop.remote.connect(id);
    } catch (err) {
      return actions.cannotConnect(id, err, () => openOnServer(id, { path, typed, line, column }));
    }
    let p = path;
    try {
      if (!p) p = await window.desktop.remote.expandPath(id, typed);
    } catch (err) {
      return toast(message(err), { kind: 'error' });
    }
    if (!p?.startsWith('/')) return toast(`Where is ${typed ?? path} on ${conn.name}?`);
    p = posixNormal(p);
    const uri = toRemoteUri(id, p);
    if (p === '/') return openFound(uri, { dir: true });
    const parent = p.slice(0, p.lastIndexOf('/')) || '/';
    const listed = await window.desktop.folders.list(toRemoteUri(id, parent)).catch(() => null);
    const entry = listed?.entries?.find((e) => e.name === nameOf(p));
    if (!entry) return toast(`Not found on ${conn.name}: ${p}`, { kind: 'error' });
    return openFound(uri, { dir: entry.dir, line, column });
  }

  // On this computer: the main process expands the variables (the terminal's own first), says
  // whether it is there, and asks about one not reachable yet (with its folder, when it goes to Folders).
  async function openHere(text, s, { line, column }) {
    if (!window.desktop?.disk?.openTyped) return toast('Opening paths from a terminal works in the desktop app.');
    let r;
    try {
      r = await window.desktop.disk.openTyped(text, { vars: terminalVariables({ prefer: s }).vars, link: { folder: withFolders() } });
    } catch (err) {
      return toast(message(err), { kind: 'error' });
    }
    if (r?.missing) return toast(`Not found: ${r.path ?? text}`, { kind: 'error' });
    if (!r?.path) return; // cancelled
    return openFound(r.path, { dir: r.dir, line, column });
  }

  return {
    /**
     * A path clicked in terminal `s` (found: findTerminalPaths's, or a "file:line" reference's;
     * `login`: the ssh login whose output it is). Opens it where it is.
     */
    async openTerminalPath(found, s, { login = null } = {}) {
      const windows = window.desktop?.platform === 'win32';
      const target = linkTarget(found, { connId: s.connId, cwd: terminalFolder(s), kind: s.shell, distro: s.distro, windows, login: Boolean(login) });
      const at = { line: found.line, column: found.column };
      if (!target) return toast(`Where is ${found.path}? Give the whole path, or open it from Folders.`);
      if (target.remote) return openOnServer(target.remote, { ...target, ...at });
      if (target.login) {
        const conn = connectionForLogin(login, { connections: servers(), sshHosts: await configHosts() });
        if (conn) return openOnServer(conn.id, { ...target, ...at });
        const where = `${login.user ? `${login.user}@` : ''}${login.host}`;
        return toast(`${found.path} is on ${where}, which is not one of your servers.`, {
          timeout: 12000,
          action: { label: 'Save as a server connection…', run: () => actions.saveLoginAsServer(s, login, { then: (saved) => openOnServer(saved.id, { ...target, ...at }) }) },
        });
      }
      return openHere(target.typed ?? target.local, s, at);
    },
  };
}
