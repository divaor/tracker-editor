import { html, useEffect, useState } from '../../vendor/preact-htm.js';
import { Icon } from './icons.js';

const ipcMessage = (err) => String(err?.message ?? err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
const TONE_ICON = { ok: 'check', warn: 'alert' };

/**
 * Settings → Desktop: the tinta command (electron/cliCommand.cjs, through window.desktop.cli): what
 * it does, where it stands (cli:status: { state, tone, text, install, remove }), Install / Remove;
 * and the one for SSH servers (0.57: actions.serverTinta).
 */
export function TintaCommandSection({ actions = null } = {}) {
  const cli = window.desktop?.cli;
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    cli?.status().then(setStatus, (err) => setStatus({ state: 'error', tone: 'warn', text: ipcMessage(err) }));
  }, []);
  if (!cli) return null;
  const run = async (what) => {
    setBusy(what);
    try {
      setStatus(await cli[what]());
    } catch (err) {
      setStatus((s) => ({ ...s, error: ipcMessage(err) }));
    } finally {
      setBusy('');
    }
  };
  return html`<h3 class="settings-sub" id="tinta-command">The tinta command</h3>
    <p class="muted small">In any terminal, <code>tinta notes.txt</code> opens the file here with its folder in Folders, <code>tinta .</code> shows the folder you are in, <code>tinta notes.txt:12</code> opens it at line 12, and a name that is not there yet opens as a new file. <code>tinta</code> alone brings Tinta to the front. <code>tinta-edit notes.txt</code> edits it right in the terminal, without a window.</p>
    ${status?.text &&
    html`<p class="notice small ${status.tone ?? ''}" role="status"><${Icon} name=${TONE_ICON[status.tone] ?? 'terminal'} size=${15} /><span>${status.text}</span></p>`}
    ${status?.editor && html`<p class="notice small ${status.editor.tone}" role="status"><${Icon} name=${TONE_ICON[status.editor.tone] ?? 'terminal'} size=${15} /><span>${status.editor.text}</span></p>`}
    ${status?.error && html`<p class="notice small error" role="alert"><${Icon} name="alert" size=${15} /><span>${status.error}</span></p>`}
    ${(status?.install || status?.remove) &&
    html`<div class="card-actions">
      ${status.install && html`<button type="button" class="btn sm" disabled=${Boolean(busy)} onClick=${() => run('install')}><${Icon} name="terminal" size=${15} />${busy === 'install' ? 'Installing…' : status.install}</button>`}
      ${status.remove && html`<button type="button" class="btn sm" disabled=${Boolean(busy)} onClick=${() => run('remove')}>${busy === 'remove' ? 'Removing…' : 'Remove'}</button>`}
    </div>`}
    ${window.desktop?.serverCli && actions?.serverTinta &&
    html`<p class="muted small">On an SSH server too (Linux, macOS, Windows): set it up there, and <code>tinta notes.txt</code> typed in a terminal on it opens the server’s file here.</p>
      <div class="card-actions"><button type="button" class="btn sm" onClick=${() => actions.serverTinta()}><${Icon} name="server" size=${15} />On a server…</button></div>`}`;
}
