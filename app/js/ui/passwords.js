// Making passwords (0.64; passwords.js): the generator (random characters, words from the EFF's
// list, PINs) with how strong the result is, a password shown big (to type on another device), and
// the dialog that copies (secretClip.js: taken off the clipboard after a while), inserts or keeps it
// in a password vault (ui/passwordVault.js).
import { html, useEffect, useState } from '../../vendor/preact-htm.js';
import { charKinds, cleanGenOptions, entropyOf, genProblem, generate, guessTime, LIMITS, SCORE_LABELS, scoreOfBits, strengthOf } from '../passwords.js';
import { Modal, Segmented } from './components.js';
import { Icon } from './icons.js';

let wordList = null;
/** The EFF's word list, loaded for the first passphrase (62 KB). */
export const loadWords = () => (wordList ??= import('../effWords.js').then((m) => m.EFF_WORDS));

const MODES = [
  { id: 'chars', label: 'Characters' },
  { id: 'words', label: 'Words' },
  { id: 'pin', label: 'PIN' },
];
const SYMBOL_SETS = [
  { id: 'all', label: 'All' },
  { id: 'simple', label: 'Simple' },
  { id: 'custom', label: 'My own' },
];
const SEPARATOR_CHOICES = [
  { id: '-', label: '-' },
  { id: ' ', label: 'Space' },
  { id: '.', label: '.' },
  { id: '_', label: '_' },
  { id: 'digit', label: '0–9' },
  { id: '', label: 'None' },
];

/** A password with each kind of character in its color; `big`: large and numbered, to read it out or type it elsewhere. */
export function PasswordText({ password, big = false, masked = false }) {
  if (masked) return html`<span class="pw-text masked" aria-label="Hidden">${'•'.repeat(Math.min(16, Math.max(8, String(password ?? '').length)))}</span>`;
  return html`<span class="pw-text ${big ? 'big' : ''}">${charKinds(password).map(
    (c, i) => html`<span class="pw-${c.kind}" key=${i}>${big && html`<small aria-hidden="true">${i + 1}</small>`}${c.kind === 'space' ? '␣' : c.ch}</span>`,
  )}</span>`;
}

/** How strong: a bar in five steps, its word, and what it means. */
export function StrengthBar({ score, label, detail = '' }) {
  return html`<div class="pw-strength s${score}" aria-live="polite">
    <span class="bar"><span style=${{ width: `${(score + 1) * 20}%` }} /></span>
    <span class="pw-strength-label">${label}</span>
    ${detail && html`<span class="muted small">${detail}</span>`}
  </div>`;
}

/** The strength of a password someone chose (or one the generator did not make). */
export function ChosenStrength({ password }) {
  if (!password) return null;
  const s = strengthOf(password);
  return html`<${StrengthBar} score=${s.score} label=${s.label} detail=${s.warnings.join(' · ')} />`;
}

/** A password shown big, each character numbered: to read it out or type it on a TV, a phone, another computer. */
export function BigPassword({ password, title = 'Password', onClose }) {
  return html`<${Modal} title=${title} onClose=${onClose} className="pw-big-modal">
    <div class="pw-big"><${PasswordText} password=${password} big /></div>
    <p class="muted small pw-legend"><span class="pw-upper">ABC</span> capitals · <span class="pw-lower">abc</span> small letters · <span class="pw-digit">123</span> digits · <span class="pw-symbol">#$%</span> symbols</p>
  <//>`;
}

const Check = ({ checked, onChange, children, hint }) => html`<label class="field checkbox pw-check" title=${hint ?? ''}>
  <input type="checkbox" checked=${checked} onChange=${(e) => onChange(e.currentTarget.checked)} />
  <span>${children}</span>
</label>`;

/** A number with a slider beside it. */
function NumberRange({ label, value, min, max, sliderMax = max, onChange }) {
  return html`<label class="field pw-range"><span>${label}</span>
    <span class="pw-range-row">
      <input type="range" min=${min} max=${sliderMax} value=${Math.min(value, sliderMax)} aria-label=${label} onInput=${(e) => onChange(Number(e.currentTarget.value))} />
      <input type="number" min=${min} max=${max} value=${value} aria-label=${`${label}, as a number`} onChange=${(e) => onChange(Number(e.currentTarget.value))} />
    </span>
  </label>`;
}

/**
 * The generator: the password made, its strength, and the choices (kept by `onOptions`). `onPassword`
 * hears each new one. `compact`: inside a vault's entry form.
 */
export function PasswordGenerator({ options, onOptions, onPassword = () => {}, compact = false }) {
  const o = cleanGenOptions(options);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [turn, setTurn] = useState(0);
  const [words, setWords] = useState(null);
  const set = (patch) => onOptions(cleanGenOptions({ ...o, ...patch }));
  useEffect(() => {
    if (o.mode === 'words' && !words) loadWords().then(setWords, () => setError('The word list could not be loaded.'));
  }, [o.mode]);
  useEffect(() => {
    if (o.mode === 'words' && !words) return;
    const problem = genProblem(o);
    if (problem) {
      setError(problem);
      setPassword('');
      onPassword('');
      return;
    }
    try {
      const p = generate(o, { words });
      setError('');
      setPassword(p);
      onPassword(p);
    } catch (err) {
      setError(err.message);
      setPassword('');
      onPassword('');
    }
  }, [JSON.stringify(o), words, turn]);
  const bits = entropyOf(o, { wordCount: words?.length ?? 7776 });
  const score = scoreOfBits(bits);
  return html`<div class="pw-gen ${compact ? 'compact' : ''}">
    <div class="pw-result">
      <div class="pw-shown" aria-live="polite">${password ? html`<${PasswordText} password=${password} />` : html`<span class="muted">${error || '…'}</span>`}</div>
      <button type="button" class="icon-btn" title="Another one" aria-label="Make another password" onClick=${() => setTurn((t) => t + 1)}><${Icon} name="rotate" size=${17} /></button>
    </div>
    ${password && html`<${StrengthBar} score=${score} label=${SCORE_LABELS[score]} detail=${`About ${Math.round(bits)} bits: guessing it would take ${guessTime(bits)} at ten billion tries a second`} />`}
    ${error && password === '' && html`<p class="field-error">${error}</p>`}
    <${Segmented} small options=${MODES} value=${o.mode} onChange=${(mode) => set({ mode })} label="Kind of password" />
    ${o.mode === 'chars' &&
    html`<div class="pw-options">
      <${NumberRange} label="Length" value=${o.length} min=${LIMITS.length[0]} max=${LIMITS.length[1]} sliderMax=${64} onChange=${(length) => set({ length })} />
      <div class="pw-kinds" role="group" aria-label="Characters">
        <${Check} checked=${o.lower} onChange=${(lower) => set({ lower })}>a–z</${Check}>
        <${Check} checked=${o.upper} onChange=${(upper) => set({ upper })}>A–Z</${Check}>
        <${Check} checked=${o.digits} onChange=${(digits) => set({ digits })}>0–9</${Check}>
        <${Check} checked=${o.symbols} onChange=${(symbols) => set({ symbols })}>Symbols</${Check}>
      </div>
      ${o.symbols &&
      html`<div class="pw-symbols">
        <${Segmented} small options=${SYMBOL_SETS} value=${o.symbolSet} onChange=${(symbolSet) => set({ symbolSet })} label="Which symbols" />
        ${o.symbolSet === 'custom'
          ? html`<input class="pw-custom" value=${o.customSymbols} placeholder="The symbols the site takes, e.g. !@#$" aria-label="Symbols allowed" spellcheck=${false} onInput=${(e) => set({ customSymbols: e.currentTarget.value })} />`
          : html`<code class="muted small">${o.symbolSet === 'simple' ? '! @ # $ % ^ & * - _ = + ?' : '! # $ % & ( ) * + , - . / : ; < = > ? @ [ ] ^ _ { | } ~'}</code>`}
      </div>`}
      ${!compact &&
      html`<details class="pw-more">
        <summary>More rules</summary>
        <${Check} checked=${o.noLookAlike} onChange=${(noLookAlike) => set({ noLookAlike })} hint="Capital i, small L, one, bar; capital o, zero, small o">Avoid characters that look alike (I l 1 | O 0 o)</${Check}>
        <${Check} checked=${o.everyKind} onChange=${(everyKind) => set({ everyKind })}>At least one of each kind chosen</${Check}>
        <${Check} checked=${o.startLetter} onChange=${(startLetter) => set({ startLetter })}>Start with a letter</${Check}>
        <${Check} checked=${o.noRepeat} onChange=${(noRepeat) => set({ noRepeat })}>No character twice in a row</${Check}>
        <label class="field"><span>Never use these characters</span><input value=${o.exclude} placeholder="e.g. < > & ' &quot;" spellcheck=${false} onInput=${(e) => set({ exclude: e.currentTarget.value })} /></label>
      </details>`}
    </div>`}
    ${o.mode === 'words' &&
    html`<div class="pw-options">
      <${NumberRange} label="Words" value=${o.words} min=${LIMITS.words[0]} max=${LIMITS.words[1]} onChange=${(n) => set({ words: n })} />
      <div class="pw-separator"><span class="muted small">Between words</span><${Segmented} small options=${SEPARATOR_CHOICES} value=${o.separator} onChange=${(separator) => set({ separator })} label="Between words" /></div>
      <div class="pw-kinds">
        <${Check} checked=${o.capitalize} onChange=${(capitalize) => set({ capitalize })}>Capitals</${Check}>
        <${Check} checked=${o.wordNumber} onChange=${(wordNumber) => set({ wordNumber })}>A number</${Check}>
        <${Check} checked=${o.wordSymbol} onChange=${(wordSymbol) => set({ wordSymbol })}>A symbol</${Check}>
      </div>
      ${!compact && html`<p class="muted small">Words are easy to remember and to type, and five of them are as hard to guess as 13 random characters. Good for passwords you type by hand: a vault's own, a computer's.</p>`}
    </div>`}
    ${o.mode === 'pin' &&
    html`<div class="pw-options">
      <${NumberRange} label="Digits" value=${o.pinLength} min=${LIMITS.pinLength[0]} max=${LIMITS.pinLength[1]} onChange=${(pinLength) => set({ pinLength })} />
      ${!compact && html`<p class="muted small">For cards, phones and doors: never 1111, 1234 or a date.</p>`}
    </div>`}
  </div>`;
}

/**
 * Generate a password: Copy (taken off the clipboard after a while), Insert (into the open text,
 * at the cursor) and Keep in a vault (a new entry in the vault open, or the one to open).
 */
export function PasswordGeneratorDialog({ options, onOptions, canInsert, insertWhy = '', vaultOpen = false, onCopy, onInsert, onKeep, onClose }) {
  const [password, setPassword] = useState('');
  const [big, setBig] = useState(false);
  const footer = html`
    <button type="button" class="btn" disabled=${!password} title="Shown big, to type it elsewhere" onClick=${() => setBig(true)}><${Icon} name="widen" size=${15} />Big</button>
    ${onInsert && html`<button type="button" class="btn" disabled=${!password || !canInsert} title=${insertWhy || 'At the cursor in the open file'} onClick=${() => onInsert(password)}><${Icon} name="edit" size=${15} />Insert</button>`}
    <button type="button" class="btn" disabled=${!password} title=${vaultOpen ? 'A new entry in the vault open' : 'In a password vault: opens or makes one'} onClick=${() => onKeep(password)}><${Icon} name="key" size=${15} />Keep in a vault</button>
    <button type="button" class="btn primary" disabled=${!password} onClick=${() => onCopy(password)}><${Icon} name="copy" size=${15} />Copy</button>`;
  return html`<${Modal} title="Generate a password" onClose=${onClose} footer=${footer} className="pw-dialog">
    <${PasswordGenerator} options=${options} onOptions=${onOptions} onPassword=${setPassword} />
    ${big && html`<${BigPassword} password=${password} onClose=${() => setBig(false)} />`}
  <//>`;
}
