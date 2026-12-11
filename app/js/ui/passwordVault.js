// A password vault (0.64; passwords.js): a file locked with its own password whose text is the
// vault's JSON, shown here instead of the editor while it is open. Nothing of it goes to the model
// (the tab is private, as every locked one: app.js isPrivateKey). Copies go through
// `actions.copySecret` (secretClip.js: off the clipboard after a while, out of histories).
import { html, useEffect, useMemo, useRef, useState } from '../../vendor/preact-htm.js';
import {
  addImported,
  deletedEntries,
  domainOf,
  entryLabel,
  exportCsv,
  importCsv,
  liveEntries,
  newEntry,
  parseTotp,
  parseVault,
  purgeEntry,
  pwnedCount,
  removeEntry,
  restoreEntry,
  saveEntry,
  searchEntries,
  serializeVault,
  setFavorite,
  setPwned,
  sortEntries,
  tagsOf,
  tidyVault,
  totpCode,
  vaultHealth,
} from '../passwords.js';
import { timeAgo } from '../format.js';
import { ClearButton, Modal, toast } from './components.js';
import { Icon } from './icons.js';
import { MenuButton } from './menu.js';
import { usePhoneLayout } from './phone.js';
import { BigPassword, ChosenStrength, PasswordGenerator, PasswordText } from './passwords.js';

const hueOf = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const nowIso = () => new Date().toISOString();

/** The code of an entry's two-step secret, again each second: { code, remaining, period } or null. */
function useTotp(secret) {
  const [state, setState] = useState(null);
  useEffect(() => {
    const t = parseTotp(secret);
    if (!t) return setState(null);
    let live = true;
    const tick = () => totpCode(t).then((s) => live && setState({ ...s, period: t.period }), () => live && setState(null));
    tick();
    const id = setInterval(tick, 1000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [secret]);
  return state;
}

const Avatar = ({ entry }) => {
  const label = entryLabel(entry);
  return html`<span class="vault-avatar" style=${{ '--hue': hueOf(domainOf(entry.urls[0]) || label) }} aria-hidden="true">${label.charAt(0).toUpperCase()}</span>`;
};

/** A copy button: `what` names it in the toast. */
const CopyButton = ({ text, what, actions, label = `Copy the ${what.toLowerCase()}` }) =>
  html`<button type="button" class="icon-btn sm" title=${label} aria-label=${label} disabled=${!text} onClick=${(e) => (e.stopPropagation(), actions.copySecret(text, { what }))}><${Icon} name="copy" size=${15} /></button>`;

function TotpRow({ secret, actions }) {
  const t = useTotp(secret);
  if (!parseTotp(secret)) return html`<div class="vault-field"><span class="vault-label">One-time code</span><span class="field-error small">This is not a two-step secret (otpauth://… or the key in letters and digits 2–7).</span></div>`;
  if (!t) return null;
  const spaced = t.code.length === 6 ? `${t.code.slice(0, 3)} ${t.code.slice(3)}` : t.code;
  return html`<div class="vault-field">
    <span class="vault-label">One-time code</span>
    <span class="vault-value vault-totp"><span class="vault-code">${spaced}</span>
      <span class="vault-ring ${t.remaining <= 5 ? 'soon' : ''}" style=${{ '--left': t.remaining / t.period }} title=${`Changes in ${t.remaining} s`}>${t.remaining}</span></span>
    <${CopyButton} text=${t.code} what="Code" actions=${actions} />
  </div>`;
}

/** A secret value: hidden until shown, with copy and (for passwords) Big. */
function SecretRow({ label, value, what, actions, onBig, entryKey }) {
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(false), [entryKey]);
  return html`<div class="vault-field">
    <span class="vault-label">${label}</span>
    <span class="vault-value vault-secret">${value ? html`<${PasswordText} password=${value} masked=${!shown} />` : html`<span class="muted">none</span>`}</span>
    ${value &&
    html`<span class="vault-tools">
      <button type="button" class="icon-btn sm" title=${shown ? 'Hide' : 'Show'} aria-label=${shown ? `Hide the ${what.toLowerCase()}` : `Show the ${what.toLowerCase()}`} aria-pressed=${shown} onClick=${() => setShown(!shown)}><${Icon} name=${shown ? 'eyeOff' : 'eye'} size=${15} /></button>
      ${onBig && html`<button type="button" class="icon-btn sm" title="Show it big, to type it elsewhere" aria-label="Show it big" onClick=${onBig}><${Icon} name="widen" size=${15} /></button>`}
      <${CopyButton} text=${value} what=${what} actions=${actions} />
    </span>`}
  </div>`;
}

const PlainRow = ({ label, value, what, actions, children }) => html`<div class="vault-field">
  <span class="vault-label">${label}</span>
  <span class="vault-value">${children ?? (value || html`<span class="muted">none</span>`)}</span>
  ${what && value && html`<${CopyButton} text=${value} what=${what} actions=${actions} />`}
</div>`;

/** What is wrong with an entry's password, as notices. */
function Warnings({ entry, health }) {
  const items = [];
  if (entry.pwned?.count > 0) items.push(['alert', `Found ${entry.pwned.count.toLocaleString()} time${entry.pwned.count === 1 ? '' : 's'} in known breaches: change it where it is used.`, 'error']);
  if (health.weak.includes(entry.id)) items.push(['alert', 'Weak: easy to guess. Generate a new one where you can.', 'warn']);
  if (health.reused.includes(entry.id)) {
    const others = health.groups.find((g) => g.includes(entry.id)).length - 1;
    items.push(['alert', `Used for ${others} other entr${others === 1 ? 'y' : 'ies'} too: if one site leaks it, the others open with it.`, 'warn']);
  }
  if (health.old.includes(entry.id)) items.push(['clock', `Not changed since ${new Date(entry.changed).toLocaleDateString()}.`, 'info']);
  return items.map(([icon, text, kind]) => html`<p class="notice ${kind}" key=${text}><${Icon} name=${icon} size=${15} /><span>${text}</span></p>`);
}

function EntryDetail({ entry, health, actions, onEdit, onDelete, onFavorite, onRestore, onPurge, onBack }) {
  const [big, setBig] = useState(null);
  const [history, setHistory] = useState(false);
  useEffect(() => setHistory(false), [entry.id]);
  const deleted = Boolean(entry.deleted);
  return html`<div class="vault-detail-body">
    <div class="vault-detail-head">
      ${onBack && html`<button type="button" class="icon-btn" aria-label="Back to the list" onClick=${onBack}><${Icon} name="arrowLeft" size=${17} /></button>`}
      <${Avatar} entry=${entry} />
      <h2 class="vault-title">${entryLabel(entry)}</h2>
      ${!deleted &&
      html`<button type="button" class="icon-btn ${entry.favorite ? 'on' : ''}" aria-pressed=${entry.favorite} title=${entry.favorite ? 'A favorite: first in the list' : 'Make it a favorite'} aria-label="Favorite" onClick=${onFavorite}><${Icon} name="star" size=${17} /></button>
        <button type="button" class="btn sm" onClick=${onEdit}><${Icon} name="edit" size=${15} />Edit</button>
        <button type="button" class="icon-btn" title="Delete (it can come back from Deleted)" aria-label="Delete" onClick=${onDelete}><${Icon} name="trash" size=${16} /></button>`}
      ${deleted &&
      html`<button type="button" class="btn sm" onClick=${onRestore}><${Icon} name="undo" size=${15} />Restore</button>
        <button type="button" class="btn sm danger" onClick=${onPurge}><${Icon} name="trash" size=${15} />Delete for good</button>`}
    </div>
    ${deleted && html`<p class="notice info"><${Icon} name="trash" size=${15} /><span>Deleted ${timeAgo(entry.deleted)}: it is kept here for 30 days.</span></p>`}
    <${Warnings} entry=${entry} health=${health} />
    <div class="vault-fields">
      <${PlainRow} label="Username" value=${entry.username} what="Username" actions=${actions} />
      <${SecretRow} label="Password" value=${entry.password} what="Password" actions=${actions} entryKey=${entry.id} onBig=${() => setBig({ title: entryLabel(entry), password: entry.password })} />
      ${entry.password && html`<div class="vault-field slim"><span class="vault-label" /><span class="vault-value"><${ChosenStrength} password=${entry.password} /></span></div>`}
      ${entry.totp && html`<${TotpRow} secret=${entry.totp} actions=${actions} />`}
      ${entry.urls.map(
        (u) => html`<${PlainRow} key=${u} label="Website" value=${u} what="Address" actions=${actions}>
          <a href=${/^[a-z][\w+.-]*:\/\//i.test(u) ? u : `https://${u}`} target="_blank" rel="noopener noreferrer" onClick=${(e) => (e.preventDefault(), actions.openLink?.(/^[a-z][\w+.-]*:\/\//i.test(u) ? u : `https://${u}`))}>${u}</a>
        </${PlainRow}>`,
      )}
      ${entry.fields.map((f, i) =>
        f.secret
          ? html`<${SecretRow} key=${i} label=${f.name || 'Field'} value=${f.value} what=${f.name || 'Value'} actions=${actions} entryKey=${entry.id} onBig=${() => setBig({ title: f.name, password: f.value })} />`
          : html`<${PlainRow} key=${i} label=${f.name || 'Field'} value=${f.value} what=${f.name || 'Value'} actions=${actions} />`,
      )}
      ${entry.notes && html`<div class="vault-field notes"><span class="vault-label">Notes</span><span class="vault-value vault-notes">${entry.notes}</span></div>`}
      ${entry.tags.length > 0 && html`<${PlainRow} label="Tags">${entry.tags.map((t) => html`<span class="tag" key=${t}>#${t}</span>`)}</${PlainRow}>`}
    </div>
    ${entry.history.length > 0 &&
    html`<details class="vault-history" open=${history} onToggle=${(e) => setHistory(e.currentTarget.open)}>
      <summary>Earlier passwords (${entry.history.length})</summary>
      ${history && entry.history.map((h, i) => html`<${SecretRow} key=${i} label=${h.until ? `Until ${new Date(h.until).toLocaleDateString()}` : 'Earlier'} value=${h.password} what="Old password" actions=${actions} entryKey=${`${entry.id}:${i}`} />`)}
    </details>`}
    <p class="muted small vault-dates">${entry.created && `Made ${timeAgo(entry.created)}`}${entry.updated && entry.updated !== entry.created ? ` · changed ${timeAgo(entry.updated)}` : ''}${entry.changed && entry.changed !== entry.created ? ` · password set ${timeAgo(entry.changed)}` : ''}</p>
    ${big && html`<${BigPassword} title=${big.title} password=${big.password} onClose=${() => setBig(null)} />`}
  </div>`;
}

const toDraft = (e) => ({ ...e, urlsText: e.urls.join('\n'), tagsText: e.tags.join(', '), fields: e.fields.map((f) => ({ ...f })) });
const fromDraft = (d) => ({
  ...d,
  title: d.title.trim(),
  username: d.username.trim(),
  urls: d.urlsText.split(/\n+/).map((u) => u.trim()).filter(Boolean),
  tags: d.tagsText.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean),
  totp: d.totp.trim(),
  fields: d.fields.filter((f) => f.name.trim() || f.value),
});

function EntryEditor({ entry, isNew, genOptions, onGenOptions, onSave, onCancel, onBack }) {
  const [d, setD] = useState(() => toDraft(entry));
  const [shown, setShown] = useState(isNew && Boolean(entry.password));
  const [gen, setGen] = useState(false);
  const [made, setMade] = useState('');
  const [error, setError] = useState('');
  const set = (patch) => setD((x) => ({ ...x, ...patch }));
  const field = (i, patch) => setD((x) => ({ ...x, fields: x.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));
  const save = (e) => {
    e?.preventDefault();
    const out = fromDraft(d);
    if (!out.title && !out.urls.length && !out.username) return setError('Give it a title, a website or a username.');
    if (out.totp && !parseTotp(out.totp)) return setError('The one-time code’s secret is not one: paste the otpauth://… address or the key the site shows (letters and digits 2–7).');
    onSave(out);
  };
  return html`<form class="vault-detail-body vault-editor" onSubmit=${save}
    onKeyDown=${(e) => (e.key === 'Escape' ? (e.preventDefault(), e.stopPropagation(), onCancel()) : (e.ctrlKey || e.metaKey) && e.key === 'Enter' && save(e))}>
    <div class="vault-detail-head">
      ${onBack && html`<button type="button" class="icon-btn" aria-label="Back" onClick=${onBack}><${Icon} name="arrowLeft" size=${17} /></button>`}
      <h2 class="vault-title">${isNew ? 'New entry' : `Edit ${entryLabel(entry)}`}</h2>
    </div>
    <label class="field"><span>Title</span><input value=${d.title} placeholder="GitHub, Bank, Wi-Fi at home…" onInput=${(e) => set({ title: e.currentTarget.value })} ref=${(el) => el && isNew && !el.dataset.done && ((el.dataset.done = '1'), setTimeout(() => el.focus(), 0))} /></label>
    <label class="field"><span>Username or email</span><input value=${d.username} autocomplete="off" spellcheck=${false} autocapitalize="off" onInput=${(e) => set({ username: e.currentTarget.value })} /></label>
    <label class="field"><span>Password</span>
      <span class="locked-password">
        <input type=${shown ? 'text' : 'password'} value=${d.password} autocomplete="new-password" spellcheck=${false} autocapitalize="off" autocorrect=${false} onInput=${(e) => set({ password: e.currentTarget.value })} />
        <button type="button" class="icon-btn" aria-label=${shown ? 'Hide the password' : 'Show the password'} aria-pressed=${shown} onClick=${() => setShown(!shown)}><${Icon} name=${shown ? 'eyeOff' : 'eye'} size=${16} /></button>
        <button type="button" class="btn sm ${gen ? 'on' : ''}" aria-expanded=${gen} onClick=${() => setGen(!gen)}><${Icon} name="rotate" size=${14} />Generate</button>
      </span>
    </label>
    ${!gen && d.password && html`<${ChosenStrength} password=${d.password} />`}
    ${gen &&
    html`<div class="vault-gen">
      <${PasswordGenerator} compact options=${genOptions} onOptions=${onGenOptions} onPassword=${setMade} />
      <div class="vault-gen-use"><button type="button" class="btn primary sm" disabled=${!made} onClick=${() => (set({ password: made }), setShown(true), setGen(false))}>Use this password</button>
        ${!isNew && entry.password && html`<span class="muted small">The one it replaces is kept under Earlier passwords.</span>`}</div>
    </div>`}
    <label class="field"><span>Websites</span><textarea rows="2" value=${d.urlsText} placeholder="https://example.com (one a line)" spellcheck=${false} onInput=${(e) => set({ urlsText: e.currentTarget.value })} /></label>
    <label class="field"><span>One-time codes (two-step)</span><input value=${d.totp} placeholder="otpauth://totp/… or the setup key" spellcheck=${false} autocomplete="off" onInput=${(e) => set({ totp: e.currentTarget.value })} />
      <small>When the site shows a QR code to set up two-step sign-in, ask it for the key (“can’t scan?”) and paste it here: the vault shows the codes.</small></label>
    <label class="field"><span>Notes</span><textarea rows="3" value=${d.notes} onInput=${(e) => set({ notes: e.currentTarget.value })} /></label>
    <fieldset class="vault-fields-edit"><legend>Other fields</legend>
      ${d.fields.map(
        (f, i) => html`<div class="vault-field-edit" key=${i}>
          <input value=${f.name} placeholder="Name (PIN, card number, recovery code…)" aria-label="Field name" onInput=${(e) => field(i, { name: e.currentTarget.value })} />
          <input type=${f.secret ? 'password' : 'text'} value=${f.value} placeholder="Value" aria-label="Field value" autocomplete="off" spellcheck=${false} onInput=${(e) => field(i, { value: e.currentTarget.value })} />
          <label class="checkbox small" title="Hidden until shown, kept out of clipboard histories"><input type="checkbox" checked=${f.secret} onChange=${(e) => field(i, { secret: e.currentTarget.checked })} />Secret</label>
          <button type="button" class="icon-btn sm" aria-label="Remove this field" onClick=${() => setD((x) => ({ ...x, fields: x.fields.filter((_, j) => j !== i) }))}><${Icon} name="x" size=${14} /></button>
        </div>`,
      )}
      <button type="button" class="btn ghost sm" onClick=${() => setD((x) => ({ ...x, fields: [...x.fields, { name: '', value: '', secret: true }] }))}><${Icon} name="plus" size=${14} />Add a field</button>
    </fieldset>
    <label class="field"><span>Tags</span><input value=${d.tagsText} placeholder="work, bank" onInput=${(e) => set({ tagsText: e.currentTarget.value })} /></label>
    <label class="field checkbox"><input type="checkbox" checked=${d.favorite} onChange=${(e) => set({ favorite: e.currentTarget.checked })} /><span>Favorite (first in the list)</span></label>
    ${error && html`<p class="notice error" role="alert"><${Icon} name="alert" size=${15} /><span>${error}</span></p>`}
    <div class="vault-editor-foot">
      <button type="button" class="btn" onClick=${onCancel}>Cancel</button>
      <button type="submit" class="btn primary"><${Icon} name="check" size=${15} />Save</button>
    </div>
  </form>`;
}

/** Import from another manager or a browser: what the CSV holds, then Import. */
function ImportDialog({ result, onImport, onClose }) {
  return html`<${Modal} title="Import passwords" onClose=${onClose}
    footer=${html`<button type="button" class="btn" onClick=${onClose}>Cancel</button><button type="button" class="btn primary" disabled=${!result.entries.length} onClick=${onImport}>Import ${result.entries.length}</button>`}>
    <p>${result.entries.length} entr${result.entries.length === 1 ? 'y' : 'ies'} from ${result.format === 'CSV' ? 'this CSV' : `a ${result.format} export`}${result.skipped ? ` (${result.skipped} empty row${result.skipped === 1 ? '' : 's'} left out)` : ''}. Ones the vault has already (same title, username, password and site) are left out.</p>
    <p class="notice warn"><${Icon} name="alert" size=${15} /><span>Once imported, delete the CSV file (and empty the Recycle Bin): it holds every password as plain text.</span></p>
  <//>`;
}

/** Export: a warning first; the file is plain text. */
function ExportDialog({ count, onExport, onClose }) {
  return html`<${Modal} title="Export to CSV" onClose=${onClose}
    footer=${html`<button type="button" class="btn" onClick=${onClose}>Cancel</button><button type="button" class="btn danger" onClick=${onExport}>Export ${count} as plain text</button>`}>
    <p>A CSV file that Chrome, Edge, Firefox, Bitwarden and other managers import, to move to one of them.</p>
    <p class="notice error"><${Icon} name="alert" size=${15} /><span>It is <strong>not encrypted</strong>: anyone or any program that reads it has every password. Import it at once, then delete it. To keep a backup, keep a copy of the vault itself: it stays locked.</span></p>
  <//>`;
}

/** The breach check: what is sent first, then its progress. */
function BreachDialog({ count, progress, onStart, onClose }) {
  return html`<${Modal} title="Check against known breaches" onClose=${onClose}
    footer=${html`<button type="button" class="btn" onClick=${onClose}>${progress ? 'Close' : 'Cancel'}</button>${!progress && html`<button type="button" class="btn primary" onClick=${onStart}>Check ${count} password${count === 1 ? '' : 's'}</button>`}`}>
    <p>Each password is looked up in Have I Been Pwned’s list of passwords leaked in breaches (over 900 million).</p>
    <p class="muted small">Your passwords do not leave this device: for each one, only the first 5 of the 40 characters of its SHA-1 hash go to api.pwnedpasswords.com, which answers with the hundreds of hashes that start so; the match is found here. The service never learns which password, or whether one matched.</p>
    ${progress && html`<p aria-live="polite">${progress.done < progress.total ? `Checking ${progress.done + 1} of ${progress.total}…` : `Done: ${progress.found ? `${progress.found} found in breaches. They are marked: change them first.` : 'none found in known breaches.'}`}${progress.error ? html`<br /><span class="field-error">${progress.error}</span>` : ''}</p>`}
  <//>`;
}

/** Merge another copy (a sync conflict's, or one kept elsewhere): pick it, its password when it has another one. */
function MergeDialog({ candidates, onMerge, onClose }) {
  const [pick, setPick] = useState(candidates[0]?.key ?? '');
  const [password, setPassword] = useState('');
  const [needs, setNeeds] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e?.preventDefault();
    if (!pick || busy) return;
    setBusy(true);
    setError('');
    try {
      await onMerge(pick, needs ? password : null);
    } catch (err) {
      if (err.code === 'needs-password') setNeeds(true);
      else setError(err.message);
      setBusy(false);
    }
  };
  return html`<${Modal} title="Merge another copy" onClose=${onClose}
    footer=${html`<button type="button" class="btn" onClick=${onClose}>Cancel</button><button type="button" class="btn primary" disabled=${!pick || busy || (needs && !password)} onClick=${go}>Merge</button>`}>
    <p>Another device saved this vault at the same time, and its version was kept as a copy? Merge it: entry by entry, the newer one stays; a password only the other had goes under its Earlier passwords.</p>
    ${candidates.length
      ? html`<form onSubmit=${go}>
          <div class="vault-candidates" role="radiogroup">${candidates.map((c) => html`<label class="field checkbox" key=${c.key}><input type="radio" name="merge" checked=${pick === c.key} onChange=${() => (setPick(c.key), setNeeds(false))} /><span>${c.name}<small>${c.where}</small></span></label>`)}</div>
          ${needs && html`<label class="field"><span>Its password (it has another one)</span><input type="password" value=${password} autocomplete="current-password" onInput=${(e) => setPassword(e.currentTarget.value)} ref=${(el) => el && setTimeout(() => el.focus(), 0)} /></label>`}
          <button type="submit" hidden />
        </form>`
      : html`<p class="muted">No other locked file to merge: a copy is another locked note or an open locked file.</p>`}
    ${error && html`<p class="notice error" role="alert"><${Icon} name="alert" size=${15} /><span>${error}</span></p>`}
  <//>`;
}

/**
 * The vault in the editor's place. `text`: its JSON (the plain text of the open locked tab);
 * `onSave(text)` seals and keeps it. `intent`: { password } from the generator: a new entry with it.
 */
export function VaultView({ name, text, genOptions, onGenOptions, actions, onSave, intent = null, onIntentTaken = () => {} }) {
  const vault = parseVault(text);
  const phone = usePhoneLayout();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const [editing, setEditing] = useState(null); // { entry, isNew }
  const [dialog, setDialog] = useState(null);
  const [breach, setBreach] = useState(null);
  const fileInput = useRef(null);
  const list = useRef(null);
  const live = useMemo(() => liveEntries(vault), [text]);
  const deleted = useMemo(() => deletedEntries(vault), [text]);
  const health = useMemo(() => vaultHealth(live), [text]);
  const tags = useMemo(() => tagsOf(live), [text]);

  const commit = async (next) => {
    await onSave(serializeVault(tidyVault(next, { now: nowIso() })));
  };

  // A password from the generator: a new entry holding it.
  useEffect(() => {
    if (!intent) return;
    setEditing({ entry: newEntry({ password: intent.password }), isNew: true });
    onIntentTaken();
  }, [intent]);

  const filters = [
    { id: 'all', label: 'All', count: live.length },
    { id: 'favorites', label: 'Favorites', icon: 'star', count: live.filter((e) => e.favorite).length },
    { id: 'weak', label: 'Weak', icon: 'alert', count: health.weak.length, tone: 'warn' },
    { id: 'reused', label: 'Reused', icon: 'copy', count: health.reused.length, tone: 'warn' },
    { id: 'old', label: 'Old', icon: 'clock', count: health.old.length },
    { id: 'breached', label: 'Breached', icon: 'alert', count: health.breached.length, tone: 'error' },
    { id: 'deleted', label: 'Deleted', icon: 'trash', count: deleted.length },
  ].filter((f) => f.id === 'all' || f.id === filter || f.count > 0);
  const pool =
    filter === 'deleted'
      ? deleted
      : filter === 'favorites'
        ? live.filter((e) => e.favorite)
        : ['weak', 'reused', 'old', 'breached'].includes(filter)
          ? live.filter((e) => health[filter].includes(e.id))
          : filter.startsWith('tag:')
            ? live.filter((e) => e.tags.includes(filter.slice(4)))
            : live;
  const shown = sortEntries(searchEntries(pool, query), filter === 'deleted' ? 'updated' : 'title');
  const current = selected && [...live, ...deleted].find((e) => e.id === selected);
  // A phone starts at the list (what a wide screen had picked is let go).
  useEffect(() => {
    if (phone && !editing) setSelected(null);
  }, [phone]);
  // The first entry is picked on a wide screen (nothing picked, or the picked one gone).
  useEffect(() => {
    if (!phone && !editing && shown.length && (!current || !shown.includes(current))) setSelected(shown[0].id);
  }, [phone, query, filter, text]);

  if (!vault) return html`<div class="vault vault-broken"><p class="notice error"><${Icon} name="alert" size=${15} /><span>This vault’s contents could not be read.</span></p></div>`;

  const save = async (entry, isNew) => {
    const next = saveEntry(vault, entry, { now: nowIso() });
    await commit(next);
    setEditing(null);
    setSelected(entry.id);
    toast(isNew ? `${entryLabel(entry)} is in the vault.` : `${entryLabel(entry)} saved.`, { key: 'vault-save', timeout: 2500 });
  };
  const remove = async (entry) => {
    await commit(removeEntry(vault, entry.id, { now: nowIso() }));
    setSelected(null);
    toast(`${entryLabel(entry)} deleted: it stays in Deleted for 30 days.`, {
      key: 'vault-delete',
      timeout: 7000,
      action: { label: 'Undo', run: async () => commit(restoreEntry(parseVault(actions.vaultText()) ?? vault, entry.id, { now: nowIso() })) },
    });
  };
  const purge = async (entry) => {
    if (!confirm(`Delete ${entryLabel(entry)} for good? It cannot come back.`)) return;
    await commit(purgeEntry(vault, entry.id, { now: nowIso() }));
    setSelected(null);
  };
  const emptyDeleted = async () => {
    if (!deleted.length || !confirm(`Delete the ${deleted.length} deleted entr${deleted.length === 1 ? 'y' : 'ies'} for good? They cannot come back.`)) return;
    let next = vault;
    for (const e of deleted) next = purgeEntry(next, e.id, { now: nowIso() });
    await commit(next);
    setFilter('all');
  };
  const importFile = async (file) => {
    try {
      const result = importCsv(await file.text(), { now: nowIso() });
      setDialog({ type: 'import', result });
    } catch (err) {
      toast(err.message, { kind: 'error' });
    }
  };
  const doImport = async () => {
    const { vault: next, added, same } = addImported(vault, dialog.result.entries);
    await commit(next);
    setDialog(null);
    setFilter('all');
    toast(`${added} imported${same ? `; ${same} the vault had already` : ''}. Now delete the CSV file.`, { timeout: 9000 });
  };
  const doExport = async () => {
    await actions.saveTextFile(`${name.replace(/\.vault(\.locked)?$/i, '')} export.csv`, exportCsv(live));
    setDialog(null);
  };
  const runBreach = async () => {
    const unique = [...new Map(live.filter((e) => e.password).map((e) => [e.password, e])).keys()];
    const progress = { done: 0, total: unique.length, found: 0, error: '' };
    setBreach({ ...progress });
    const counts = new Map();
    for (const pw of unique) {
      try {
        const n = await pwnedCount(pw);
        counts.set(pw, n);
        if (n > 0) progress.found++;
      } catch (err) {
        progress.error = err.message;
        break;
      }
      progress.done++;
      setBreach({ ...progress });
    }
    let next = parseVault(actions.vaultText()) ?? vault;
    for (const e of liveEntries(next)) if (counts.has(e.password)) next = setPwned(next, e.id, counts.get(e.password), { now: nowIso() });
    await commit(next);
    progress.done = Math.max(progress.done, counts.size);
    setBreach({ ...progress, done: progress.error ? progress.done : progress.total });
    if (progress.found) setFilter('breached');
  };
  const merge = async (otherKey, password) => {
    const { added, changed } = await actions.mergeVault(otherKey, password);
    setDialog(null);
    toast(`Merged: ${added} new entr${added === 1 ? 'y' : 'ies'}, ${changed} newer there. You can move the other copy to the trash.`, { timeout: 9000 });
  };

  const menuItems = [
    { label: 'Import from CSV…', icon: 'upload', hint: 'Chrome, Edge, Firefox, Safari, Bitwarden, KeePass, LastPass, 1Password', run: () => fileInput.current?.click() },
    { label: 'Export to CSV…', icon: 'download', hint: 'Plain text: to move to another manager', disabled: !live.length, run: () => setDialog({ type: 'export' }) },
    { label: 'Merge another copy…', icon: 'compare', hint: 'A copy kept after a sync conflict', run: () => setDialog({ type: 'merge', candidates: actions.vaultCandidates() }) },
    { separator: true },
    { label: 'Check against known breaches…', icon: 'shield', hint: 'Have I Been Pwned, without sending your passwords', disabled: !live.some((e) => e.password), run: () => setBreach(null) || setDialog({ type: 'breach' }) },
    { label: 'Generate a password…', icon: 'rotate', run: () => actions.passwordGenerator() },
    { separator: true },
    { label: 'Change the master password…', icon: 'key', run: () => actions.changeLockPassword() },
    deleted.length > 0 && { label: `Empty Deleted (${deleted.length})`, icon: 'trash', danger: true, run: emptyDeleted },
    { label: 'Lock now', icon: 'lock', run: () => actions.lockNow() },
  ].filter(Boolean);

  const showList = !phone || (!editing && !current);
  const listKeys = (e) => {
    if (e.target.closest('input, textarea')) return;
    const i = shown.findIndex((x) => x.id === selected);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = shown[Math.max(0, Math.min(shown.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) {
        setSelected(next.id);
        list.current?.querySelector(`[data-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && current && !current.deleted) {
      // As in KeePass: Ctrl+B the username, Ctrl+C the password.
      const k = e.key.toLowerCase();
      if (k === 'c' && !getSelection()?.toString()) (e.preventDefault(), actions.copySecret(current.password, { what: 'Password' }));
      else if (k === 'b') (e.preventDefault(), actions.copySecret(current.username, { what: 'Username' }));
    }
  };

  return html`<div class="vault ${phone ? 'phone' : ''}" onKeyDown=${listKeys}>
    <div class="vault-head">
      <span class="vault-name"><${Icon} name="key" size=${16} />${name.replace(/\.locked$/i, '')}</span>
      <span class="vault-search">
        <${Icon} name="search" size=${15} />
        <input value=${query} placeholder=${`Search ${live.length} entr${live.length === 1 ? 'y' : 'ies'}`} aria-label="Search the vault" spellcheck=${false}
          onInput=${(e) => setQuery(e.currentTarget.value)} onKeyDown=${(e) => e.key === 'Escape' && query && (e.preventDefault(), e.stopPropagation(), setQuery(''))} />
        <${ClearButton} value=${query} onClear=${() => setQuery('')} label="Clear the search" />
      </span>
      <button type="button" class="btn primary sm" onClick=${() => (setEditing({ entry: newEntry({}), isNew: true }), setSelected(null))}><${Icon} name="plus" size=${15} /><span class="label">New</span></button>
      <button type="button" class="icon-btn" title="Lock it now (its master password opens it again)" aria-label="Lock now" onClick=${() => actions.lockNow()}><${Icon} name="lock" size=${16} /></button>
      <${MenuButton} items=${menuItems} label="More for the vault" />
      <input type="file" accept=".csv,text/csv" hidden ref=${fileInput} onChange=${(e) => (e.currentTarget.files[0] && importFile(e.currentTarget.files[0]), (e.currentTarget.value = ''))} />
    </div>
    <div class="vault-filters" role="group" aria-label="Show">
      ${filters.map(
        (f) => html`<button type="button" key=${f.id} class="chip ${filter === f.id ? 'on' : ''} ${f.tone ?? ''}" aria-pressed=${filter === f.id} onClick=${() => setFilter(filter === f.id ? 'all' : f.id)}>
          ${f.icon && html`<${Icon} name=${f.icon} size=${13} />`}${f.label} <span class="muted">${f.count}</span></button>`,
      )}
      ${tags.slice(0, 12).map((t) => html`<button type="button" key=${t} class="chip ${filter === `tag:${t}` ? 'on' : ''}" aria-pressed=${filter === `tag:${t}`} onClick=${() => setFilter(filter === `tag:${t}` ? 'all' : `tag:${t}`)}>#${t}</button>`)}
    </div>
    <div class="vault-body">
      ${showList &&
      html`<div class="vault-list" role="listbox" aria-label="Entries" ref=${list} tabindex="0">
        ${shown.map(
          (e) => html`<div key=${e.id} data-id=${e.id} role="option" aria-selected=${e.id === selected} class="vault-row ${e.id === selected ? 'active' : ''}"
            onClick=${() => (setSelected(e.id), setEditing(null))} onDblClick=${() => !e.deleted && actions.copySecret(e.password, { what: 'Password' })}>
            <${Avatar} entry=${e} />
            <span class="vault-row-main">
              <span class="vault-row-title">${e.favorite && html`<${Icon} name="star" size=${12} class="vault-star" />`}${entryLabel(e)}</span>
              <span class="vault-row-sub">${e.username || domainOf(e.urls[0]) || ' '}</span>
            </span>
            ${(health.breached.includes(e.id) || health.weak.includes(e.id) || health.reused.includes(e.id)) && html`<span class="vault-flag ${health.breached.includes(e.id) ? 'error' : ''}" title=${health.breached.includes(e.id) ? 'In known breaches' : 'Weak or reused'}><${Icon} name="alert" size=${13} /></span>`}
            ${!e.deleted &&
            html`<span class="vault-row-tools">
              <${CopyButton} text=${e.username} what="Username" actions=${actions} label="Copy the username" />
              <button type="button" class="icon-btn sm" title="Copy the password" aria-label="Copy the password" disabled=${!e.password} onClick=${(ev) => (ev.stopPropagation(), actions.copySecret(e.password, { what: 'Password' }))}><${Icon} name="key" size=${15} /></button>
            </span>`}
          </div>`,
        )}
        ${!shown.length &&
        html`<div class="vault-empty">${live.length || deleted.length
          ? html`<p class="muted">Nothing matches.</p>`
          : html`<p>An empty vault.</p><p class="muted small">Add your first login with <strong>New</strong>, or bring them all from a browser or another manager: ⋯ → Import from CSV.</p>`}</div>`}
        ${filter === 'deleted' && deleted.length > 0 && html`<div class="vault-list-foot"><button type="button" class="btn ghost sm danger" onClick=${emptyDeleted}>Empty Deleted</button></div>`}
      </div>`}
      ${(!phone || editing || current) &&
      html`<div class="vault-detail">
        ${editing
          ? html`<${EntryEditor} key=${editing.entry.id} entry=${editing.entry} isNew=${editing.isNew} genOptions=${genOptions} onGenOptions=${onGenOptions}
              onSave=${(e) => save(e, editing.isNew)} onCancel=${() => setEditing(null)} onBack=${phone ? () => setEditing(null) : null} />`
          : current
            ? html`<${EntryDetail} entry=${current} health=${health} actions=${actions}
                onEdit=${() => setEditing({ entry: current, isNew: false })} onDelete=${() => remove(current)} onFavorite=${() => commit(setFavorite(vault, current.id, !current.favorite, { now: nowIso() }))}
                onRestore=${async () => (await commit(restoreEntry(vault, current.id, { now: nowIso() })), setFilter('all'))} onPurge=${() => purge(current)} onBack=${phone ? () => setSelected(null) : null} />`
            : html`<div class="vault-empty muted"><${Icon} name="key" size=${28} /><p>Pick an entry, or make one with New.</p></div>`}
      </div>`}
    </div>
    ${dialog?.type === 'import' && html`<${ImportDialog} result=${dialog.result} onImport=${doImport} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'export' && html`<${ExportDialog} count=${live.length} onExport=${doExport} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'breach' && html`<${BreachDialog} count=${new Set(live.filter((e) => e.password).map((e) => e.password)).size} progress=${breach} onStart=${runBreach} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'merge' && html`<${MergeDialog} candidates=${dialog.candidates} onMerge=${merge} onClose=${() => setDialog(null)} />`}
  </div>`;
}
