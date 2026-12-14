// Using a computer from a phone (0.66): this computer's side in Settings (turn it on, Tailscale,
// the relay, a pairing QR code, the phones allowed), and a phone's side: its computers, pairing
// from a link (#/pair/…), the questions the computer asks while it is used from here, and what
// shows that this page is that computer's.
import { html, useEffect, useMemo, useState } from '../../vendor/preact-htm.js';
import qrcode from '../../vendor/qrcode.js';
import { computers, computerUrl, removeComputer, saveComputer } from '../remoteApp.js';
import { pairWith, refusedWords } from '../remoteClient.js';
import { deviceName, readPairingLink } from '../remoteWire.js';
import { Card, Check, Field, Modal, toast } from './components.js';
import { Icon } from './icons.js';

const ipcMessage = (err) => String(err?.message ?? err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
const ago = (iso) => {
  const t = Date.parse(iso);
  if (!t) return 'never';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString();
};
const routeWords = (via) => (via === 'relay' ? 'through the relay' : via === 'direct' ? 'through Tailscale' : '');

/** A QR code as SVG (dark modules on a light square, whatever the theme: phones read it so). */
export function QrCode({ text, size = 260 }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4},${r + 4}h1v1h-1z`;
    return { n: n + 8, d };
  }, [text]);
  return html`<svg class="qr-code" width=${size} height=${size} viewBox="0 0 ${svg.n} ${svg.n}" role="img" aria-label="QR code" shape-rendering="crispEdges">
    <rect width=${svg.n} height=${svg.n} fill="#fff" /><path d=${svg.d} fill="#000" />
  </svg>`;
}

// ---- This computer (the desktop app): Settings → Use this computer from your phone ----

export function RemoteHostCard() {
  const bridge = window.desktop?.remoteHost;
  const [state, setState] = useState(null);
  const [ts, setTs] = useState(null);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [relayUrl, setRelayUrl] = useState('');
  const [pairing, setPairing] = useState(null);
  const [sure, setSure] = useState('');
  const [showKey, setShowKey] = useState(null);

  const look = async () => {
    const s = await bridge.state().catch(() => null);
    setState(s);
    if (s && relayUrl === '' && s.relay.url) setRelayUrl(s.relay.url);
    if (s?.enabled && s.direct.on) bridge.tailscale().then(setTs, (err) => setTs({ problem: ipcMessage(err) }));
  };
  useEffect(() => {
    look();
    return bridge.onChanged(look);
  }, []);
  if (!bridge || !state?.available) return null;

  const run = (what, fn) => async () => {
    setBusy(what);
    setProblem('');
    try {
      await fn();
      await look();
    } catch (err) {
      setProblem(ipcMessage(err));
    } finally {
      setBusy('');
    }
  };
  const set = (patch) => run('set', () => bridge.set(patch))();
  const pair = run('pair', async () => setPairing(await bridge.pair()));

  return html`<${Card} title="Use this computer from your phone" icon="disk" id="remote-access">
    <p class="muted small">Tinta on your phone (the app, or this web app in its browser) opens this computer’s folders and files, runs terminals here and joins the ones open here, and uses Git, wherever you are. Only phones you allow here can; everything between them is encrypted end to end.</p>
    <${Check} checked=${state.enabled} label="Allow phones I pair to use this computer" hint="Off: nothing listens and paired phones cannot connect; they stay paired." onChange=${(v) => set({ enabled: v })} />
    ${state.enabled &&
    html`
      <${Field} label="This computer’s name" hint="What your phone calls it.">
        <input type="text" value=${state.customName} placeholder=${state.name} maxlength="60" spellcheck=${false} onChange=${(e) => set({ name: e.currentTarget.value })} />
      </${Field}>
      <h3 class="remote-sub"><${Icon} name="link" size=${15} /> Through Tailscale <span class="muted">(recommended)</span></h3>
      <p class="muted small">Tailscale joins your devices in a private network: install it here and on the phone, signed in to the same account. Tinta then asks it to give this computer’s address to your devices only.</p>
      <${Check} checked=${state.direct.on} label="Listen on this computer for Tailscale" hint=${state.direct.listening ? `On 127.0.0.1:${state.direct.port}, not reachable from the network by itself.` : 'Not listening.'} onChange=${(v) => set({ direct: v })} />
      ${state.direct.on && ts && html`<${TailscaleStatus} ts=${ts} busy=${busy} serve=${(on) => run('serve', () => bridge.serve(on))()} />`}
      <h3 class="remote-sub"><${Icon} name="cloud" size=${15} /> Through your relay</h3>
      <p class="muted small">For networks where Tailscale cannot run: a small Worker on your Cloudflare account passes the encrypted messages and cannot read them. Deploy it once (the <strong>Deploy Tinta relay</strong> workflow in Actions), then paste its address and claim it: the first Tinta to claim it owns it.</p>
      <div class="remote-row">
        <input type="url" class="grow" value=${relayUrl} placeholder="https://tinta-relay.you.workers.dev" spellcheck=${false} onInput=${(e) => setRelayUrl(e.currentTarget.value)} />
        <button type="button" class="btn sm" disabled=${Boolean(busy) || relayUrl.trim() === state.relay.url} onClick=${() => set({ relay: relayUrl.trim() })}>Save</button>
      </div>
      ${state.relay.url &&
      html`<p class="notice small ${state.relay.connected ? 'ok' : 'warn'}" role="status"><${Icon} name=${state.relay.connected ? 'check' : 'alert'} size=${15} /><span>
        ${!state.relay.claimed ? 'Not claimed yet: claim it so this computer can use it.' : state.relay.connected ? 'Connected to the relay.' : state.relay.problem || 'Connecting to the relay…'}</span>
        ${!state.relay.claimed && html`<button type="button" class="btn sm primary" disabled=${Boolean(busy)} onClick=${run('claim', () => bridge.claimRelay())}>${busy === 'claim' ? 'Claiming…' : 'Claim it'}</button>`}</p>
      <p class="muted small">Another computer of yours can use the same relay with its key:
        ${showKey === null
          ? html` <button type="button" class="btn ghost sm" onClick=${async () => setShowKey((await bridge.relayKey()) || '')}>Show the key</button>`
          : html` <code class="remote-key">${showKey || '(not claimed)'}</code>`}
        <button type="button" class="btn ghost sm" onClick=${async () => {
          const key = prompt('The relay key from your other computer:');
          if (key) run('key', () => bridge.relayKey(key.trim()))();
        }}>Use a key from another computer…</button></p>`}
      <h3 class="remote-sub"><${Icon} name="key" size=${15} /> Phones</h3>
      ${state.devices.length
        ? html`<ul class="remote-devices">${state.devices.map(
            (d) => html`<li>
              <${Icon} name=${d.connected ? 'check' : 'disk'} size=${15} />
              <span class="grow"><strong>${d.name}</strong><small class="muted">${d.connected ? `Connected now ${routeWords(d.via)}` : `Last here ${ago(d.seen)}${d.via ? ` ${routeWords(d.via)}` : ''}`} · paired ${ago(d.created)}</small></span>
              ${sure === d.id
                ? html`<button type="button" class="btn sm danger" onClick=${run('remove', async () => (await bridge.remove(d.id), setSure('')))}>Remove it</button><button type="button" class="btn sm ghost" onClick=${() => setSure('')}>Keep</button>`
                : html`<button type="button" class="btn sm ghost" onClick=${() => setSure(d.id)}>Remove…</button>`}
            </li>`
          )}</ul>`
        : html`<p class="muted small">No phone is paired yet.</p>`}
      <div class="card-actions">
        <button type="button" class="btn primary" disabled=${Boolean(busy)} onClick=${pair}><${Icon} name="plus" size=${15} />${busy === 'pair' ? 'Getting ready…' : 'Pair a phone…'}</button>
      </div>
      ${!state.keychain && html`<p class="notice small warn"><${Icon} name="alert" size=${15} /><span>This computer has no keychain Tinta can use: the phones’ keys are kept in a file Tinta can read without it.</span></p>`}`}
    ${(problem || state.problem) && html`<p class="notice error small" role="alert"><${Icon} name="alert" size=${15} /><span>${problem || state.problem}</span></p>`}
    ${pairing && html`<${PairQrDialog} pairing=${pairing} onClose=${() => (setPairing(null), bridge.stopPairing())} />`}
  </${Card}>`;
}

function TailscaleStatus({ ts, busy, serve }) {
  if (!ts.installed)
    return html`<p class="notice small warn"><${Icon} name="alert" size=${15} /><span>Tailscale is not installed here. Get it from tailscale.com/download, sign in, then come back. Or use the relay below.</span></p>`;
  if (!ts.running) return html`<p class="notice small warn"><${Icon} name="alert" size=${15} /><span>${ts.problem}</span></p>`;
  return html`<p class="notice small ${ts.served ? 'ok' : 'warn'}" role="status"><${Icon} name=${ts.served ? 'check' : 'alert'} size=${15} />
    <span>${ts.served ? html`Your devices reach this computer at <code>${ts.url.replace(/^wss:\/\//, '').replace(/\/connect$/, '')}</code>.` : html`Tailscale runs here as <code>${ts.name}</code>; it does not serve Tinta yet.`}</span>
    ${ts.served
      ? html`<button type="button" class="btn sm ghost" disabled=${Boolean(busy)} onClick=${() => serve(false)}>Stop</button>`
      : html`<button type="button" class="btn sm primary" disabled=${Boolean(busy)} onClick=${() => serve(true)}>${busy === 'serve' ? 'Setting it up…' : 'Set it up'}</button>`}</p>
    ${!ts.served && html`<p class="muted small">It runs <code>${ts.command}</code>. HTTPS certificates must be on in your tailnet (Tailscale’s admin console → DNS).</p>`}`;
}

function PairQrDialog({ pairing, onClose }) {
  const [left, setLeft] = useState(() => pairing.expires - Date.now());
  useEffect(() => {
    const t = setInterval(() => setLeft(pairing.expires - Date.now()), 1000);
    return () => clearInterval(t);
  }, [pairing]);
  const expired = left <= 0;
  const mm = Math.max(0, Math.floor(left / 60000));
  const ss = String(Math.max(0, Math.floor(left / 1000) % 60)).padStart(2, '0');
  return html`<${Modal} title="Pair a phone" onClose=${onClose} className="pair-dialog"
    footer=${html`<button type="button" class="btn" onClick=${() => navigator.clipboard?.writeText(pairing.link).then(() => toast('Pairing link copied: open it on the phone.'))}><${Icon} name="copy" size=${15} />Copy the link</button><span class="spacer" /><button type="button" class="btn primary" onClick=${onClose}>Done</button>`}>
    <ol class="pair-steps small">
      <li>On the phone, scan this code with the camera (or open the copied link there).</li>
      <li>It opens Tinta’s web app: tap <strong>Pair</strong>.</li>
      <li>Allow it here, in the question this computer shows.</li>
    </ol>
    <div class="pair-qr ${expired ? 'expired' : ''}"><${QrCode} text=${pairing.link} /></div>
    <p class="muted small center">${expired ? 'This code has expired: close and pair again.' : `Works once, for ${mm}:${ss} more. It goes ${[pairing.direct && 'through Tailscale', pairing.relay && 'through your relay'].filter(Boolean).join(' or ')}.`}</p>
  </${Modal}>`;
}

// ---- A phone (the web app, the Android app): its computers, pairing ----

export function ComputersCard() {
  const [list, setList] = useState(computers);
  const [link, setLink] = useState('');
  const remote = window.desktop?.remoteComputer;
  const pairing = readPairingLink(link);
  return html`<${Card} title="Use a computer from here" icon="disk" id="computers">
    <p class="muted small">Open a computer’s Tinta from this device: its folders, files, terminals and Git. Pair once: on the computer, Settings → <strong>Use this computer from your phone</strong> → <strong>Pair a phone</strong>, and scan its code.</p>
    ${remote && html`<p class="notice small ok"><${Icon} name="disk" size=${15} /><span>This page is ${remote.name}’s now.</span><button type="button" class="btn sm" onClick=${() => remote.leave()}>Back to this device</button></p>`}
    ${list.length
      ? html`<ul class="remote-devices">${list.map(
          (c) => html`<li>
            <${Icon} name="disk" size=${15} />
            <span class="grow"><strong>${c.computer.name}</strong><small class="muted">Paired ${ago(c.paired)} · ${[c.computer.direct && 'Tailscale', c.computer.relay && 'relay'].filter(Boolean).join(', ')}</small></span>
            ${remote?.id !== c.computer.id && html`<a class="btn sm primary" href=${computerUrl(c.computer.id)}>Open</a>`}
            <button type="button" class="btn sm ghost" onClick=${() => {
              if (!confirm(`Forget ${c.computer.name} on this device? To use it again, pair again.`)) return;
              removeComputer(c.computer.id);
              setList(computers());
            }}>Forget</button>
          </li>`
        )}</ul>`
      : html`<p class="muted small">No computer is paired with this device.</p>`}
    <${Field} label="Or paste a pairing link" hint=${link && !pairing ? 'That is not a pairing link (or it is cut short).' : ''}>
      <input type="url" value=${link} placeholder="https://divaor.github.io/tracker-editor/#/pair/…" spellcheck=${false} onInput=${(e) => setLink(e.currentTarget.value.trim())} />
    </${Field}>
    ${pairing && html`<${PairWith} pairing=${pairing} onDone=${() => (setLink(''), setList(computers()))} />`}
  </${Card}>`;
}

/** Pairing from a link: asks the computer, which asks the person there. */
export function PairWith({ pairing, onDone = () => {}, onClose = null }) {
  const [state, setState] = useState('ready'); // ready | waiting | done | failed
  const [why, setWhy] = useState('');
  const [record, setRecord] = useState(null);
  const expired = pairing.expires && pairing.expires < Date.now();
  const go = async () => {
    setState('waiting');
    try {
      const rec = await pairWith(pairing, { open: (url) => new WebSocket(url), name: deviceName() });
      saveComputer(rec);
      setRecord(rec);
      setState('done');
      onDone(rec);
    } catch (err) {
      setWhy(err.refused ? refusedWords(err.refused, pairing.name || 'The computer') : `Could not reach ${pairing.name || 'the computer'}: ${err.message}. Is Tinta open there, with “Use this computer from your phone” on? Through Tailscale, the phone must be in your tailnet too.`);
      setState('failed');
    }
  };
  const body = html`<div class="pair-with">
    <p><${Icon} name="disk" size=${18} /> <strong>${pairing.name || 'A computer'}</strong> <span class="muted small">${[pairing.direct && 'through Tailscale', pairing.relay && 'through your relay'].filter(Boolean).join(' or ')}</span></p>
    ${state === 'ready' && html`<p class="small">${expired ? 'This link has expired: show a new code on the computer.' : 'Pairing lets this device open that computer’s folders, files and terminals. The computer asks you to allow it.'}</p>
      <button type="button" class="btn primary" disabled=${expired} onClick=${go}>Pair</button>`}
    ${state === 'waiting' && html`<p class="small" role="status">Now allow it on the computer…</p>`}
    ${state === 'done' && html`<p class="notice small ok" role="status"><${Icon} name="check" size=${15} /><span>Paired with ${record.computer.name}.</span></p>
      <a class="btn primary" href=${computerUrl(record.computer.id)}>Open ${record.computer.name}</a>`}
    ${state === 'failed' && html`<p class="notice small error" role="alert"><${Icon} name="alert" size=${15} /><span>${why}</span></p><button type="button" class="btn" onClick=${go}>Try again</button>`}
  </div>`;
  return onClose ? html`<${Modal} title="Pair with a computer" onClose=${onClose}>${body}</${Modal}>` : body;
}

// ---- While this page is a computer's ----

/** The status bar's mark: which computer, and whether it is connected. */
export function RemoteStatus() {
  const remote = window.desktop?.remoteComputer;
  const [s, setS] = useState(() => remote?.state());
  useEffect(() => remote?.onState(setS), []);
  if (!remote) return null;
  const words = { connecting: 'connecting…', connected: s?.route === 'relay' ? 'through the relay' : 'connected', away: 'reconnecting…', refused: 'not allowed', reset: 'started over' }[s?.state] ?? '';
  const tone = s?.state === 'connected' ? 'ok' : s?.state === 'refused' || s?.state === 'reset' ? 'error' : 'warn';
  return html`<button type="button" class="status-remote tone-${tone}" title=${`This page is ${remote.name}’s (${words}). Click: back to this device, or reconnect.`}
    onClick=${() => {
      if (s?.state === 'away') return remote.retry();
      if (s?.state === 'reset') return location.reload();
      if (confirm(`Back to this device? ${remote.name} stays as it is.`)) remote.leave();
    }}><${Icon} name="disk" size=${13} /><span class="status-remote-name">${remote.name}</span><span class="status-remote-state">${words}</span></button>`;
}

/** What the computer could not do here without asking: shown so (refused, started over). */
export function RemoteNotice() {
  const remote = window.desktop?.remoteComputer;
  const [s, setS] = useState(() => remote?.state());
  useEffect(() => remote?.onState(setS), []);
  if (!remote || (s?.state !== 'refused' && s?.state !== 'reset')) return null;
  return html`<div class="remote-notice" role="alert"><${Icon} name="alert" size=${16} />
    <span>${s.state === 'reset' ? `The connection to ${remote.name} started over (it restarted, or this page was away too long).` : refusedWords(s.why, remote.name)}</span>
    ${s.state === 'reset' && html`<button type="button" class="btn sm primary" onClick=${() => location.reload()}>Reload</button>`}
    <button type="button" class="btn sm" onClick=${() => remote.leave()}>Back to this device</button></div>`;
}

/** The computer's questions (a yes/no, a folder or file to pick), answered here. */
export function RemoteAsks() {
  const remote = window.desktop?.remoteComputer;
  const [asks, setAsks] = useState([]);
  useEffect(() => remote?.onAsk((a) => setAsks((list) => (list.some((x) => x.id === a.id) ? list : [...list, a]))), []);
  if (!remote || !asks.length) return null;
  const ask = asks[0];
  const answer = (value) => {
    remote.answer(ask.id, value);
    setAsks((list) => list.filter((x) => x.id !== ask.id));
  };
  return ask.kind === 'open' ? html`<${RemotePicker} key=${ask.id} ask=${ask} remote=${remote} answer=${answer} />` : html`<${RemoteQuestion} key=${ask.id} ask=${ask} remote=${remote} answer=${answer} />`;
}

function RemoteQuestion({ ask, remote, answer }) {
  const o = ask.options ?? {};
  const [checked, setChecked] = useState(false);
  const buttons = Array.isArray(o.buttons) && o.buttons.length ? o.buttons : ['OK'];
  return html`<${Modal} title=${o.title || remote.name} onClose=${() => answer({ response: o.cancelId ?? buttons.length - 1 })}
    footer=${html`<span class="spacer" />${buttons.map((b, i) => html`<button type="button" class="btn ${i === o.defaultId ? 'primary' : ''}" onClick=${() => answer({ response: i, checkboxChecked: checked })}>${b}</button>`)}`}>
    <p><strong>${o.message}</strong></p>
    ${o.detail && html`<p class="small pre-wrap">${o.detail}</p>`}
    ${o.checkboxLabel && html`<${Check} checked=${checked} label=${o.checkboxLabel} onChange=${setChecked} />`}
    <p class="muted small">${remote.name} asks this.</p>
  </${Modal}>`;
}

function RemotePicker({ ask, remote, answer }) {
  const props = ask.options?.properties ?? [];
  const folders = props.includes('openDirectory');
  const many = props.includes('multiSelections');
  const [where, setWhere] = useState(null); // the listing
  const [problem, setProblem] = useState('');
  const [picked, setPicked] = useState([]);
  const go = (dir) => {
    setProblem('');
    remote.browse(ask.id, dir).then(
      (l) => (setWhere(l), setPicked([])),
      (err) => setProblem(ipcMessage(err))
    );
  };
  useEffect(() => go(''), []);
  const join = (name) => (where.dir.endsWith(where.sep) ? where.dir + name : where.dir + where.sep + name);
  const cancel = () => answer({ paths: [] });
  return html`<${Modal} title=${ask.options?.title || (folders ? 'Choose a folder' : 'Choose a file')} onClose=${cancel} className="remote-picker"
    footer=${html`<button type="button" class="btn" onClick=${cancel}>Cancel</button><span class="spacer" />
      ${folders
        ? html`<button type="button" class="btn primary" disabled=${!where} onClick=${() => answer({ paths: [where.dir] })}>Use this folder</button>`
        : html`<button type="button" class="btn primary" disabled=${!picked.length} onClick=${() => answer({ paths: picked })}>Open${picked.length > 1 ? ` ${picked.length}` : ''}</button>`}`}>
    ${where &&
    html`<div class="remote-picker-head">
        <button type="button" class="btn sm ghost" disabled=${!where.parent} onClick=${() => go(where.parent)} title="Up one folder"><${Icon} name="arrowUp" size=${15} /></button>
        <code class="grow">${where.dir}</code>
      </div>
      <div class="remote-picker-roots">
        <button type="button" class="btn sm ghost" onClick=${() => go(where.home)}><${Icon} name="home" size=${14} />Home</button>
        ${where.roots.filter((r) => r !== '/').map((r) => html`<button type="button" class="btn sm ghost" onClick=${() => go(r)}>${r}</button>`)}
      </div>
      ${where.error && html`<p class="notice small warn"><${Icon} name="alert" size=${14} /><span>${where.error}</span></p>`}
      <ul class="remote-picker-list">
        ${where.entries.map((e) => {
          const p = join(e.name);
          const on = picked.includes(p);
          return html`<li><button type="button" class="${on ? 'on' : ''}" onClick=${() => (e.dir ? go(p) : setPicked(many ? (on ? picked.filter((x) => x !== p) : [...picked, p]) : [p]))}>
            <${Icon} name=${e.dir ? 'folder' : 'file'} size=${15} /><span>${e.name}</span>${e.dir && html`<${Icon} name="chevronRight" size=${14} />`}</button></li>`;
        })}
        ${!where.entries.length && !where.error && html`<li class="muted small">${folders ? 'No folders in it.' : 'Nothing in it.'}</li>`}
      </ul>`}
    ${problem && html`<p class="notice small error" role="alert"><${Icon} name="alert" size=${14} /><span>${problem}</span></p>`}
    <p class="muted small">On ${remote.name}.</p>
  </${Modal}>`;
}
