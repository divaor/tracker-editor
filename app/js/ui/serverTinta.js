// The tinta command on an SSH server (0.57; electron/serverCli.cjs): whether it is there and whether
// a new terminal there finds it, setting it up (or updating it), what to type in a terminal that is
// open already, and taking it off. `id` null: which server first.
import { html, useEffect, useState } from '../../vendor/preact-htm.js';
import { servers } from '../servers.js';
import { connLabel } from '../where.js';
import { Modal, toast } from './components.js';
import { Icon } from './icons.js';

const ipcMessage = (err) => String(err?.message ?? err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

const USES = [
  ['tinta notes.txt', 'opens it here, in a tab'],
  ['tinta app.conf:42', 'at line 42'],
  ['tinta new.md', 'a new file, made when you save it'],
  ['tinta .', 'the folder in Folders'],
  ['tinta -w file', 'waits until you close it (git commit, crontab -e)'],
  ['tinta -t file', 'edits it right there in the terminal, with tinta-edit'],
];

/** tinta-edit on the server, in words: { tone, text } (null when there is nothing to say). */
function editorWords(e, name) {
  if (!e) return null;
  if (!e.target) return { tone: '', text: `tinta-edit (the editor for the terminal) has no build for ${name}'s system${e.machine ? ` (${e.machine})` : ''}.` };
  if (!e.available && !e.version) return { tone: '', text: 'This Tinta has no tinta-edit to put there (the Android app, or a build without it).' };
  if (!e.version) return { tone: 'warn', text: 'tinta-edit, the editor for the terminal, is not there yet: Update it puts it there.' };
  if (!e.current) return { tone: 'warn', text: `tinta-edit ${e.version} is there; this Tinta has a newer one.` };
  return { tone: 'ok', text: `tinta-edit ${e.version} is there too: tinta -t file edits right in the terminal, and so does tinta file whenever Tinta is not connected.` };
}

function Line({ text, onType }) {
  return html`<div class="stinta-line"><code>${text}</code>
    <button type="button" class="btn ghost sm" title="Copy" onClick=${() => navigator.clipboard.writeText(text).then(() => toast('Copied'))}><${Icon} name="copy" size=${13} /></button>
    ${onType && html`<button type="button" class="btn sm" onClick=${onType}><${Icon} name="terminal" size=${13} />Type it in the terminal</button>`}
  </div>`;
}

/** What a set-up changed on the server, in words. */
function changedWords(done) {
  if (!done?.how) return '';
  if (done.how === 'link') return `It put a small tinta in ${done.link.replace(/^\/(home|Users)\/[^/]+/, '~')}, a folder your PATH has.`;
  if (done.how === 'rc') return `It added a line that reads ~/.tinta/env to ${done.rc.map((f) => f.replace(/^.*\//, '~/')).join(', ') || 'your shell’s start file'}.`;
  if (done.how === 'path-added') return 'It added %USERPROFILE%\\.tinta\\bin to your user Path there.';
  return 'Your PATH there has its folder already.';
}

export function ServerTintaDialog({ id: given, actions, onClose }) {
  const bridge = window.desktop?.serverCli;
  const sshServers = servers().filter((c) => c.protocol === 'sftp');
  const [id, setId] = useState(given ?? (sshServers.length === 1 ? sshServers[0].id : null));
  const [status, setStatus] = useState(undefined); // undefined: looking; { … } or { error }
  const [done, setDone] = useState(null); // what install said
  const [busy, setBusy] = useState('');
  const [sure, setSure] = useState(false);
  const [open, setOpen] = useState([]); // terminals on that server
  const conn = sshServers.find((c) => c.id === id) ?? null;
  const name = conn ? connLabel(conn) : '';

  const look = () => {
    if (!id) return;
    setStatus(undefined);
    bridge.status(id).then(setStatus, (err) => setStatus({ error: ipcMessage(err) }));
    actions.serverTerminals(id).then(setOpen, () => setOpen([]));
  };
  useEffect(look, [id]);

  const run = async (what) => {
    setBusy(what);
    try {
      if (what === 'remove') {
        await bridge.remove(id);
        setDone(null);
        setSure(false);
        setStatus(await bridge.status(id));
        toast(`The tinta command is off ${name}.`);
      } else {
        const r = await bridge.install(id);
        setDone(r);
        setStatus(r);
      }
    } catch (err) {
      setStatus((s) => ({ ...s, problem: ipcMessage(err) }));
    } finally {
      setBusy('');
    }
  };
  const typeIn = (text) => () => {
    onClose();
    actions.typeInServerTerminal(open[0], `${text}\r`);
  };

  const windows = status?.windows;
  const editor = status?.installed ? editorWords(status.editor, name) : null;
  const stale = Boolean(status?.outdated || (status?.editor?.available && !status.editor.current));
  const now = done?.now ?? (status?.installed && !status.onPath && windows ? { powershell: '$env:Path += ";$HOME\\.tinta\\bin"', cmd: 'set "PATH=%PATH%;%USERPROFILE%\\.tinta\\bin"' } : null);
  return html`<${Modal} title=${name ? `The tinta command on ${name}` : 'The tinta command on a server'} onClose=${onClose} className="server-tinta-dialog"
    footer=${html`<span class="spacer" /><button type="button" class="btn" onClick=${onClose}>Close</button>
      ${status && !status.error && !status.installed && html`<button type="button" class="btn primary" disabled=${Boolean(busy)} onClick=${() => run('install')}>${busy === 'install' ? 'Setting it up…' : 'Set it up there'}</button>`}`}>
    <p class="small">Typed in a terminal on an SSH server, <code>tinta notes.txt</code> opens the server’s file here, in a tab saved over the same connection: no editor to learn there. When Tinta is not connected, <code>tinta-edit</code> edits it right in the terminal there.</p>
    ${!id &&
    (sshServers.length
      ? html`<p class="small">Which server?</p><div class="stinta-servers">${sshServers.map((c) => html`<button type="button" class="btn sm" onClick=${() => setId(c.id)}><${Icon} name="server" size=${14} />${connLabel(c)}</button>`)}</div>`
      : html`<p class="notice"><${Icon} name="info" size=${15} /><span>Add an SSH (SFTP) server first: Folders → Servers → New server connection.</span></p>`)}
    ${id && status === undefined && html`<p class="muted small" role="status">Looking at ${name}…</p>`}
    ${status?.error && html`<p class="notice error" role="alert"><${Icon} name="alert" size=${15} /><span>${status.error}</span> <button type="button" class="btn ghost sm" onClick=${look}>Try again</button></p>`}
    ${status && !status.error &&
    html`
      ${!status.installed &&
      html`<p class="small">Setting it up writes <code>${windows ? '%USERPROFILE%\\.tinta' : '~/.tinta'}</code> on ${name} (${windows ? 'tinta.cmd and a PowerShell script' : 'a small sh script'}, and a folder its requests go through) and puts its <code>bin</code> folder on your PATH there:
        ${windows ? ' your user Path, in the registry.' : ' a link in ~/.local/bin when your PATH has that folder, else a line in your shell’s start file (~/.bashrc, ~/.profile, ~/.zshenv…).'}
        ${status.editor?.available ? html` It brings <code>tinta-edit</code> too (about 3 MB), Tinta’s editor for the terminal: when Tinta is not connected, <code>tinta file</code> edits it right there.` : ''}
        <strong>Remove</strong> takes all of it off again.</p>`}
      ${status.installed &&
      html`<p class="notice small ${status.onPath ? 'ok' : 'warn'}" role="status"><${Icon} name=${status.onPath ? 'check' : 'alert'} size=${15} /><span>
        ${status.onPath ? `Set up on ${name}: new terminals there have it.` : status.other ? `Set up on ${name}, but a new terminal there finds another tinta first (${status.found}).` : `Set up on ${name}, but a new terminal there does not find it yet.`}
        ${status.outdated ? ' This Tinta has a newer one.' : ''}</span></p>
      ${editor && html`<p class="notice small ${editor.tone}" role="status"><${Icon} name=${editor.tone === 'warn' ? 'alert' : 'terminal'} size=${15} /><span>${editor.text}</span></p>`}
      ${done?.editorProblem && html`<p class="notice small warn" role="status"><${Icon} name="alert" size=${15} /><span>${done.editorProblem}</span></p>`}
      ${done && html`<p class="muted small">${changedWords(done)}</p>`}
      ${now &&
      html`<p class="small">${done?.how === 'path-added' || windows ? 'New connections to it have it. In a terminal there that is open already:' : 'New terminals there have it. In a terminal there that is open already, run:'}</p>
        ${now.posix && html`<${Line} text=${now.posix} onType=${open.length ? typeIn(now.posix) : null} />`}
        ${now.powershell && html`<p class="muted small">PowerShell:</p><${Line} text=${now.powershell} onType=${open.length ? typeIn(now.powershell) : null} />`}
        ${now.cmd && html`<p class="muted small">cmd:</p><${Line} text=${now.cmd} />`}`}
      <h4 class="stinta-sub">Then, in a terminal on ${name}</h4>
      <dl class="stinta-uses">${USES.map(([cmd, what]) => html`<dt><code>${cmd}</code></dt><dd>${what}</dd>`)}</dl>
      <p class="muted small">It works while Tinta is open here and connected to ${name}: in Tinta’s terminals on it; after <code>ssh</code> to it in a Tinta terminal (Tinta connects by itself when it can sign in without asking); and in any other terminal while Tinta is connected to it (Folders or a tab on it). For git: <code>git config --global core.editor "tinta -w"</code>.</p>`}
      ${status.problem && html`<p class="notice error small" role="alert"><${Icon} name="alert" size=${14} /><span>${status.problem}</span></p>`}
      ${status.installed &&
      html`<div class="card-actions">
        ${stale && html`<button type="button" class="btn sm primary" disabled=${Boolean(busy)} onClick=${() => run('install')}>${busy === 'install' ? 'Updating…' : 'Update it'}</button>`}
        ${!status.onPath && !stale && html`<button type="button" class="btn sm" disabled=${Boolean(busy)} onClick=${() => run('install')}>${busy === 'install' ? 'Setting it up…' : 'Set it up again'}</button>`}
        ${sure
          ? html`<button type="button" class="btn sm danger" disabled=${Boolean(busy)} onClick=${() => run('remove')}>${busy === 'remove' ? 'Removing…' : `Remove it from ${name}`}</button>
            <button type="button" class="btn sm ghost" onClick=${() => setSure(false)}>Keep it</button>`
          : html`<button type="button" class="btn sm ghost" disabled=${Boolean(busy)} onClick=${() => setSure(true)}>Remove…</button>`}
      </div>`}`}
  </${Modal}>`;
}
