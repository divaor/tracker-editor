// Passwords (0.64): making them (characters, words, PINs), judging them, and the data of a password
// vault: a file locked with its own password (locked.js) whose text is the JSON below, shown as a
// list of logins by ui/passwordVault.js. Pure (the tests run it in Node). Randomness comes from
// crypto.getRandomValues, never Math.random, and every pick is unbiased (rejection sampling).
//
// A vault's text:
//   { "tinta": "passwords", "v": 1, "created": "…", "entries": [ { id, title, username, password,
//     urls, notes, totp, fields: [{ name, value, secret }], tags, favorite, created, updated, changed,
//     history: [{ password, until }], deleted, pwned: { count, at } }, … ] }
// A deleted entry keeps its data (`deleted`, restorable) for DELETED_DAYS; then, or when deleted for
// good, it is a tombstone { id, updated, deleted, purged: true }, so a copy made on another device
// cannot bring it back when the two are merged.

const cryptoRandom = (n) => globalThis.crypto.getRandomValues(new Uint32Array(n));

/** An unbiased random integer in [0, n): 32-bit values over the largest multiple of n are drawn again. `random(count)` gives Uint32s. */
export function randomBelow(n, random = cryptoRandom) {
  if (!Number.isInteger(n) || n < 1 || n > 2 ** 32) throw new RangeError('randomBelow: n from 1 to 2^32');
  const limit = Math.floor(2 ** 32 / n) * n;
  for (;;) {
    for (const x of random(8)) if (x < limit) return x % n;
  }
}

// ---- Making passwords ----

export const CHARSETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  // Printable ASCII marks but the quotes, the backtick and the backslash, which some sites, shells
  // and keyboards make trouble with (CUSTOM symbols can have them).
  symbols: '!#$%&()*+,-./:;<=>?@[]^_{|}~',
};
/** Symbols nearly every site takes. */
export const SIMPLE_SYMBOLS = '!@#$%^&*-_=+?';
/** Characters easily read as one another: capital i, small L, one, bar; capital o, zero, small o. */
export const LOOK_ALIKE = 'Il1|O0o';
export const SEPARATORS = ['-', ' ', '.', '_', ',', '', 'digit'];
export const LIMITS = { length: [4, 128], words: [3, 12], pinLength: [4, 12] };

export const GEN_DEFAULTS = {
  mode: 'chars', // 'chars' | 'words' | 'pin'
  length: 20,
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
  symbolSet: 'all', // 'all' | 'simple' | 'custom'
  customSymbols: '',
  noLookAlike: true,
  everyKind: true, // at least one of each kind chosen
  startLetter: false,
  noRepeat: false, // no character twice in a row
  exclude: '', // characters never used
  words: 5,
  separator: '-', // one of SEPARATORS ('digit': a random digit between words)
  capitalize: true,
  wordNumber: true, // a digit after one of the words
  wordSymbol: false, // a symbol after one of the words
  pinLength: 6,
};

const clampInt = (v, [lo, hi], d) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
// Printable ASCII that is neither a letter nor a digit, each once.
const markChars = (s) => [...new Set([...String(s ?? '')].filter((c) => /[!-/:-@[-`{-~ ]/.test(c)))].join('').slice(0, 64);

/** The options as they can be used: known keys only, numbers in their ranges, at least one kind of character. */
export function cleanGenOptions(options = {}) {
  const o = options && typeof options === 'object' ? options : {};
  const d = GEN_DEFAULTS;
  const b = (k) => (typeof o[k] === 'boolean' ? o[k] : d[k]);
  const out = {
    mode: ['chars', 'words', 'pin'].includes(o.mode) ? o.mode : d.mode,
    length: clampInt(o.length, LIMITS.length, d.length),
    lower: b('lower'),
    upper: b('upper'),
    digits: b('digits'),
    symbols: b('symbols'),
    symbolSet: ['all', 'simple', 'custom'].includes(o.symbolSet) ? o.symbolSet : d.symbolSet,
    customSymbols: markChars(o.customSymbols),
    noLookAlike: b('noLookAlike'),
    everyKind: b('everyKind'),
    startLetter: b('startLetter'),
    noRepeat: b('noRepeat'),
    exclude: [...new Set([...String(o.exclude ?? '')].filter((c) => c >= ' ' && c <= '~'))].join('').slice(0, 95),
    words: clampInt(o.words, LIMITS.words, d.words),
    separator: SEPARATORS.includes(o.separator) ? o.separator : d.separator,
    capitalize: b('capitalize'),
    wordNumber: b('wordNumber'),
    wordSymbol: b('wordSymbol'),
    pinLength: clampInt(o.pinLength, LIMITS.pinLength, d.pinLength),
  };
  if (!out.lower && !out.upper && !out.digits && !out.symbols) out.lower = true;
  return out;
}

/** The kinds of characters a password is made of (each a string of characters, none empty), after the look-alikes and exclusions are taken out. */
export function kindsOf(options) {
  const o = cleanGenOptions(options);
  const out = (s) => [...s].filter((c) => !(o.noLookAlike && LOOK_ALIKE.includes(c)) && !o.exclude.includes(c)).join('');
  const symbols = o.symbolSet === 'simple' ? SIMPLE_SYMBOLS : o.symbolSet === 'custom' ? o.customSymbols : CHARSETS.symbols;
  return [
    o.lower && { kind: 'lower', chars: out(CHARSETS.lower) },
    o.upper && { kind: 'upper', chars: out(CHARSETS.upper) },
    o.digits && { kind: 'digits', chars: out(CHARSETS.digits) },
    o.symbols && { kind: 'symbols', chars: out(symbols) },
  ].filter((k) => k && k.chars);
}

const isLetter = (c) => /[A-Za-z]/.test(c);

/** Why these options cannot make a password, or ''. */
export function genProblem(options) {
  const o = cleanGenOptions(options);
  if (o.mode !== 'chars') return '';
  const kinds = kindsOf(o);
  const pool = new Set(kinds.map((k) => k.chars).join(''));
  if (!pool.size) return 'Every character is left out: choose another kind of character or exclude fewer.';
  if (o.noRepeat && pool.size < 2) return 'With one character only, it cannot avoid repeating it.';
  if (o.startLetter && ![...pool].some(isLetter)) return 'To start with a letter, letters must be in it.';
  return '';
}

/** A password of random characters. Throws when the options cannot make one (genProblem). */
export function generatePassword(options, { random = cryptoRandom } = {}) {
  const o = cleanGenOptions(options);
  const problem = genProblem({ ...o, mode: 'chars' });
  if (problem) throw new Error(problem);
  const kinds = kindsOf(o);
  const pool = [...new Set(kinds.map((k) => k.chars).join(''))];
  const letters = pool.filter(isLetter);
  const needEvery = o.everyKind && o.length >= kinds.length;
  // Drawn whole and drawn again until it keeps every rule: each password that keeps them is as likely as any other.
  for (let tries = 0; tries < 10000; tries++) {
    const chars = Array.from({ length: o.length }, () => pool[randomBelow(pool.length, random)]);
    if (o.startLetter && !isLetter(chars[0])) chars[0] = letters[randomBelow(letters.length, random)];
    if (needEvery && !kinds.every((k) => chars.some((c) => k.chars.includes(c)))) continue;
    if (o.noRepeat && chars.some((c, i) => i > 0 && c === chars[i - 1])) continue;
    return chars.join('');
  }
  throw new Error('These options make a password too rarely: allow more kinds of characters or a longer one.');
}

const capital = (w) => w.charAt(0).toUpperCase() + w.slice(1);

/** A passphrase of `words` words picked from `list` (the EFF's 7,776), joined by the separator. */
export function generatePassphrase(options, list, { random = cryptoRandom } = {}) {
  const o = cleanGenOptions(options);
  if (!Array.isArray(list) || !list.length) throw new Error('No word list.');
  const words = Array.from({ length: o.words }, () => list[randomBelow(list.length, random)]).map((w) => (o.capitalize ? capital(w) : w));
  if (o.wordNumber) words[randomBelow(words.length, random)] += String(randomBelow(10, random));
  if (o.wordSymbol) words[randomBelow(words.length, random)] += SIMPLE_SYMBOLS[randomBelow(SIMPLE_SYMBOLS.length, random)];
  if (o.separator !== 'digit') return words.join(o.separator);
  return words.reduce((s, w, i) => (i ? `${s}${randomBelow(10, random)}${w}` : w), '');
}

// A PIN everyone tries first: one digit repeated, or counting up or down (1234, 9876…).
const trivialPin = (p) => /^(\d)\1+$/.test(p) || [...p].every((c, i) => i === 0 || +c === (+p[i - 1] + 1) % 10) || [...p].every((c, i) => i === 0 || +c === (+p[i - 1] + 9) % 10);

/** A PIN of `pinLength` digits (not one of the first ones tried). */
export function generatePin(options, { random = cryptoRandom } = {}) {
  const o = cleanGenOptions(options);
  for (;;) {
    const pin = Array.from({ length: o.pinLength }, () => String(randomBelow(10, random))).join('');
    if (!trivialPin(pin)) return pin;
  }
}

/** A password as the options' mode says. `words`: the word list (passphrases). */
export function generate(options, { words = null, random = cryptoRandom } = {}) {
  const o = cleanGenOptions(options);
  if (o.mode === 'words') return generatePassphrase(o, words, { random });
  if (o.mode === 'pin') return generatePin(o, { random });
  return generatePassword(o, { random });
}

/** About how many bits of randomness the options give (what an attacker who knows them must search). */
export function entropyOf(options, { wordCount = 7776 } = {}) {
  const o = cleanGenOptions(options);
  if (o.mode === 'pin') return o.pinLength * Math.log2(10);
  if (o.mode === 'words') {
    let bits = o.words * Math.log2(wordCount);
    if (o.wordNumber) bits += Math.log2(10) + Math.log2(o.words);
    if (o.wordSymbol) bits += Math.log2(SIMPLE_SYMBOLS.length) + Math.log2(o.words);
    if (o.separator === 'digit') bits += (o.words - 1) * Math.log2(10);
    return bits;
  }
  const pool = new Set(kindsOf(o).map((k) => k.chars).join('')).size;
  return pool > 1 ? o.length * Math.log2(pool) : 0;
}

/** 0–4 from bits: very weak, weak, fair, strong, very strong. */
export function scoreOfBits(bits) {
  return bits < 28 ? 0 : bits < 36 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
}
export const SCORE_LABELS = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'];

/** How long guessing takes on average at `rate` guesses a second (ten billion: a fast offline attack), in words. */
export function guessTime(bits, rate = 1e10) {
  const seconds = 2 ** Math.max(0, bits - 1) / rate;
  const steps = [
    [60, 'less than a minute'],
    [3600, (s) => `${Math.round(s / 60)} minutes`],
    [86400, (s) => `${Math.round(s / 3600)} hours`],
    [86400 * 365, (s) => `${Math.round(s / 86400)} days`],
    [86400 * 365 * 100, (s) => `${Math.round(s / (86400 * 365))} years`],
    [86400 * 365 * 1e6, (s) => `${Math.round(s / (86400 * 365 * 100)).toLocaleString('en')} centuries`],
    [86400 * 365 * 1.4e10, () => 'millions of years'],
  ];
  for (const [limit, words] of steps) if (seconds < limit) return typeof words === 'function' ? words(seconds) : words;
  return 'longer than the universe has existed';
}

// ---- Judging any password ----

// The passwords tried first (the usual leaked-password tops), and what people put in them.
const COMMON = new Set(
  (
    '123456 password 123456789 12345678 12345 qwerty 1234567 111111 1234567890 123123 abc123 1234 password1 iloveyou 1q2w3e4r 000000 qwerty123 ' +
    'zaq12wsx dragon sunshine princess letmein 654321 monkey 1qaz2wsx 123321 qwertyuiop superman asdfghjkl football baseball welcome admin master ' +
    'shadow michael jordan hello freedom whatever trustno1 starwars passw0rd login solo charlie batman access ninja mustang hunter killer soccer ' +
    'harley ranger buster tigger robert thomas hockey daniel andrew joshua maggie pepper ginger cheese summer flower computer secret iloveu ' +
    'contraseña contrasena hola123 teamo teamo123 senha senha123 123qwe qazwsx 112233 121212 7777777 888888 999999 987654321 asdf asdfgh ' +
    'qwer1234 abcd1234 changeme default guest root toor administrator welcome1 password123 admin123 letmein1 iloveyou1 princesa'
  ).split(' '),
);
const LEET = { 0: 'o', 1: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i' };
const unleet = (s) => [...s.toLowerCase()].map((c) => LEET[c] ?? c).join('');
const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890', 'abcdefghijklmnopqrstuvwxyz'];
// Two characters in a row on a keyboard row or in the alphabet, either way.
const nextTo = (a, b) => ROWS.some((r) => {
  const i = r.indexOf(a.toLowerCase());
  return i !== -1 && (r[i + 1] === b.toLowerCase() || r[i - 1] === b.toLowerCase());
});

/**
 * How hard a password someone chose is to guess, roughly: { bits, score 0–4, label, warnings }.
 * Repeats, runs along the keyboard or the alphabet, years and the passwords tried first count for
 * little; not a promise (it cannot know what others know of you).
 */
export function strengthOf(password) {
  const p = String(password ?? '');
  if (!p) return { bits: 0, score: 0, label: '', warnings: [] };
  const warnings = [];
  // "Password123!", "!!monkey": a common one with digits and marks around it; "P@ssw0rd": letters swapped.
  const core = p.toLowerCase().replace(/[\d!@#$%^&*?._-]+$/, '').replace(/^[\d!@#$%^&*?._-]+/, '');
  if (COMMON.has(p.toLowerCase()) || COMMON.has(unleet(p)) || (core.length >= 4 && (COMMON.has(core) || COMMON.has(unleet(core))))) {
    return { bits: 10, score: 0, label: SCORE_LABELS[0], warnings: ['One of the passwords tried first'] };
  }
  let pool = 0;
  if (/[a-z]/.test(p)) pool += 26;
  if (/[A-Z]/.test(p)) pool += 26;
  if (/\d/.test(p)) pool += 10;
  if (/[ -/:-@[-`{-~]/.test(p)) pool += 33;
  if (/[^\x20-\x7e]/.test(p)) pool += 100;
  // Each character counts fully unless it repeats the last one or follows it along a row.
  let length = 0;
  let repeats = 0;
  let runs = 0;
  const chars = [...p];
  chars.forEach((c, i) => {
    const prev = chars[i - 1];
    if (prev === c) (repeats++, (length += 0.15));
    else if (prev && nextTo(prev, c)) (runs++, (length += 0.25));
    else length += 1;
  });
  if (/(?:19|20)\d\d/.test(p)) (length -= 2, warnings.push('A year is easy to guess'));
  if (repeats >= 2) warnings.push('Repeated characters');
  if (runs >= 2) warnings.push('Letters or digits in a row');
  if (p.length < 10) warnings.push('Short');
  if (/^[A-Za-z]+$/.test(p) || /^\d+$/.test(p)) warnings.push('One kind of character');
  const bits = Math.max(0, Math.max(1, length) * Math.log2(Math.max(pool, 10)));
  // People's passwords are guessed far below their apparent randomness: a stricter scale than the generator's.
  const score = bits < 30 ? 0 : bits < 45 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  return { bits, score, label: SCORE_LABELS[score], warnings };
}

/** Each character of a password with its kind, to show it big (upper, lower, digit, symbol, space). */
export function charKinds(password) {
  return [...String(password ?? '')].map((ch) => ({ ch, kind: /[A-Z]/.test(ch) ? 'upper' : /[a-z]/.test(ch) ? 'lower' : /\d/.test(ch) ? 'digit' : ch === ' ' ? 'space' : 'symbol' }));
}

// ---- The vault ----

export const VAULT_KIND = 'passwords';
export const VAULT_VERSION = 1;
export const KEEP_HISTORY = 10;
export const DELETED_DAYS = 30;
export const TOMBSTONE_DAYS = 365;
export const OLD_DAYS = 365;
const DAY = 86400000;
const iso = (t) => (typeof t === 'string' && !Number.isNaN(Date.parse(t)) ? new Date(Date.parse(t)).toISOString() : '');
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const strList = (v, n, max) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, max)).slice(0, n) : []);

/** A new entry id. */
export function entryId(random = cryptoRandom) {
  return `p${[...random(3)].map((n) => n.toString(36).padStart(7, '0')).join('').slice(0, 18)}`;
}

/** An entry as kept: known fields only, each in its bounds (a tombstone keeps only its id and times). */
export function cleanEntry(e) {
  if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !/^[\w-]{1,40}$/.test(e.id)) return null;
  if (e.purged) return { id: e.id, updated: iso(e.updated), deleted: iso(e.deleted) || iso(e.updated), purged: true };
  const out = {
    id: e.id,
    title: str(e.title, 200),
    username: str(e.username, 500),
    password: str(e.password, 1000),
    urls: strList(e.urls, 20, 2000),
    notes: str(e.notes, 20000),
    totp: str(e.totp, 500).trim(),
    fields: (Array.isArray(e.fields) ? e.fields : [])
      .filter((f) => f && typeof f === 'object' && (str(f.name, 100) || str(f.value, 5000)))
      .slice(0, 30)
      .map((f) => ({ name: str(f.name, 100), value: str(f.value, 5000), secret: Boolean(f.secret) })),
    tags: [...new Set(strList(e.tags, 20, 50))],
    favorite: Boolean(e.favorite),
    created: iso(e.created),
    updated: iso(e.updated),
    changed: iso(e.changed) || iso(e.created),
    history: (Array.isArray(e.history) ? e.history : [])
      .filter((h) => h && typeof h.password === 'string' && h.password)
      .slice(0, KEEP_HISTORY)
      .map((h) => ({ password: h.password.slice(0, 1000), until: iso(h.until) })),
  };
  if (iso(e.deleted)) out.deleted = iso(e.deleted);
  if (e.pwned && Number.isFinite(e.pwned.count) && iso(e.pwned.at)) out.pwned = { count: Math.max(0, Math.floor(e.pwned.count)), at: iso(e.pwned.at) };
  return out;
}

/** An empty vault. */
export function emptyVault(now = new Date().toISOString()) {
  return { tinta: VAULT_KIND, v: VAULT_VERSION, created: now, entries: [] };
}

let memo = { text: null, vault: null };
/** The vault a text holds, or null (any other text: a locked file that is not a vault). */
export function parseVault(text) {
  if (typeof text !== 'string') return null;
  if (memo.text === text) return memo.vault;
  let vault = null;
  if (/^\s*\{/.test(text) && /"tinta"\s*:\s*"passwords"/.test(text.slice(0, 400))) {
    try {
      const data = JSON.parse(text);
      if (data?.tinta === VAULT_KIND && data.v === VAULT_VERSION && Array.isArray(data.entries)) {
        const seen = new Set();
        const entries = data.entries.map(cleanEntry).filter((e) => e && !seen.has(e.id) && seen.add(e.id));
        vault = { ...data, tinta: VAULT_KIND, v: VAULT_VERSION, created: iso(data.created), entries };
      }
    } catch {
      vault = null;
    }
  }
  memo = { text, vault };
  return vault;
}

/** True when a text is a password vault's. */
export const isVaultText = (text) => parseVault(text) != null;

/** The vault's text (other top-level fields a newer version wrote are kept). */
export function serializeVault(vault) {
  const { entries, ...rest } = vault;
  return `${JSON.stringify({ ...rest, tinta: VAULT_KIND, v: VAULT_VERSION, entries: entries.map(cleanEntry).filter(Boolean) }, null, 1)}\n`;
}

export const liveEntries = (vault) => (vault?.entries ?? []).filter((e) => !e.purged && !e.deleted);
export const deletedEntries = (vault) => (vault?.entries ?? []).filter((e) => !e.purged && e.deleted);

// What the person typed for an entry (times and history aside): to tell whether a save changed it.
const userSide = (e) => JSON.stringify([e.title, e.username, e.password, e.urls, e.notes, e.totp, e.fields, e.tags, e.favorite]);

/** A new entry from `fields` (not in a vault yet). */
export function newEntry(fields = {}, { now = new Date().toISOString(), id = entryId() } = {}) {
  return cleanEntry({ ...fields, id, created: now, updated: now, changed: now });
}

/**
 * The vault with `entry` saved (added, or put in its place): when its password changed, the old
 * one goes into its history (KEEP_HISTORY) and `changed` is now; `updated` moves only when
 * something the person typed changed.
 */
export function saveEntry(vault, entry, { now = new Date().toISOString() } = {}) {
  const clean = cleanEntry(entry);
  if (!clean || clean.purged) throw new Error('Not an entry.');
  const old = vault.entries.find((e) => e.id === clean.id && !e.purged);
  let next = clean;
  if (!old) next = { ...clean, created: clean.created || now, updated: now, changed: clean.changed || now };
  else if (userSide(old) !== userSide(clean)) {
    const changedPassword = old.password !== clean.password;
    next = {
      ...clean,
      created: old.created || now,
      updated: now,
      changed: changedPassword ? now : old.changed || old.created || now,
      history: changedPassword && old.password ? [{ password: old.password, until: now }, ...old.history.filter((h) => h.password !== clean.password)].slice(0, KEEP_HISTORY) : clean.history,
    };
    if (changedPassword) delete next.pwned;
    else if (old.pwned) next.pwned = old.pwned;
  } else next = { ...clean, created: old.created, updated: old.updated, changed: old.changed, history: old.history, ...(old.pwned ? { pwned: old.pwned } : {}) };
  delete next.deleted;
  if (old?.deleted && userSide(old) === userSide(clean)) next.deleted = old.deleted;
  const entries = old ? vault.entries.map((e) => (e.id === clean.id ? next : e)) : [...vault.entries, next];
  return { ...vault, entries };
}

const patchEntry = (vault, id, fn) => ({ ...vault, entries: vault.entries.map((e) => (e.id === id && !e.purged ? fn(e) : e)) });

/** Moved to Deleted (restorable for DELETED_DAYS). */
export const removeEntry = (vault, id, { now = new Date().toISOString() } = {}) => patchEntry(vault, id, (e) => ({ ...e, deleted: now, updated: now }));
/** Back from Deleted. */
export const restoreEntry = (vault, id, { now = new Date().toISOString() } = {}) =>
  patchEntry(vault, id, (e) => {
    const { deleted, ...rest } = e;
    return { ...rest, updated: now };
  });
/** Deleted for good: only a tombstone stays (so a merge does not bring it back). */
export const purgeEntry = (vault, id, { now = new Date().toISOString() } = {}) => patchEntry(vault, id, (e) => ({ id: e.id, updated: now, deleted: e.deleted || now, purged: true }));
/** A favorite, or not (`updated` moves: it is a change to keep across devices). */
export const setFavorite = (vault, id, on, { now = new Date().toISOString() } = {}) => patchEntry(vault, id, (e) => ({ ...e, favorite: Boolean(on), updated: now }));
/** A breach check's answer kept with the entry (its password unchanged, so `updated` stays). */
export const setPwned = (vault, id, count, { now = new Date().toISOString() } = {}) => patchEntry(vault, id, (e) => ({ ...e, pwned: { count, at: now } }));

/** Deleted entries past DELETED_DAYS become tombstones; tombstones past TOMBSTONE_DAYS go. */
export function tidyVault(vault, { now = new Date().toISOString() } = {}) {
  const t = Date.parse(now);
  const entries = vault.entries
    .map((e) => (!e.purged && e.deleted && t - Date.parse(e.deleted) > DELETED_DAYS * DAY ? { id: e.id, updated: e.updated, deleted: e.deleted, purged: true } : e))
    .filter((e) => !(e.purged && t - Date.parse(e.updated || e.deleted) > TOMBSTONE_DAYS * DAY));
  return entries.length === vault.entries.length && entries.every((e, i) => e === vault.entries[i]) ? vault : { ...vault, entries };
}

/**
 * Two copies of a vault made one (another device saved it at the same time: a sync conflict),
 * entry by entry, the newer `updated` winning (ours on a tie). A password the losing copy had that
 * the winner does not goes into the winner's history, so none is lost. Returns { vault, added, changed }.
 */
export function mergeVaults(ours, theirs) {
  const mine = new Map(ours.entries.map((e) => [e.id, e]));
  let added = 0;
  let changed = 0;
  const entries = [...ours.entries];
  for (const t of theirs.entries) {
    const o = mine.get(t.id);
    if (!o) {
      entries.push(t);
      if (!t.purged) added++;
      continue;
    }
    const theirsWin = (t.updated || '') > (o.updated || '');
    const win = theirsWin ? t : o;
    const lose = theirsWin ? o : t;
    let next = win;
    if (!win.purged && !lose.purged && lose.password && lose.password !== win.password && !win.history.some((h) => h.password === lose.password)) {
      next = { ...win, history: [{ password: lose.password, until: lose.changed || lose.updated }, ...win.history].sort((a, b) => (b.until || '').localeCompare(a.until || '')).slice(0, KEEP_HISTORY) };
    }
    if (next !== o) {
      entries[entries.indexOf(o)] = next;
      changed++;
    }
  }
  return { vault: { ...ours, entries }, added, changed };
}

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** The host of a web address without "www.", or ''. */
export function domainOf(url) {
  const s = String(url ?? '').trim();
  if (!s) return '';
  try {
    return new URL(/^[a-z][\w+.-]*:\/\//i.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** The entries that have every word of `query` in their title, username, addresses, tags, notes or field names. */
export function searchEntries(entries, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter((e) => {
    const hay = fold([e.title, e.username, ...e.urls, ...e.urls.map(domainOf), ...e.tags, e.notes, ...e.fields.map((f) => f.name)].join('\n'));
    return words.every((w) => hay.includes(w));
  });
}

/** Sorted: favorites first, then by `by` ('title', 'updated': newest first). */
export function sortEntries(entries, by = 'title') {
  const title = (e) => fold(e.title || domainOf(e.urls[0]) || e.username);
  return [...entries].sort((a, b) => Number(b.favorite) - Number(a.favorite) || (by === 'updated' ? (b.updated || '').localeCompare(a.updated || '') : title(a).localeCompare(title(b))) || a.id.localeCompare(b.id));
}

/** The name an entry shows: its title, else its site, else its username. */
export const entryLabel = (e) => e.title || domainOf(e.urls?.[0]) || e.username || 'Untitled';

/** Every tag used, most used first. */
export function tagsOf(entries) {
  const n = new Map();
  for (const e of entries) for (const t of e.tags) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
}

/**
 * What to fix: { weak (ids), reused (ids, each sharing its password with another), old (the
 * password set more than OLD_DAYS ago), breached (found in known breaches), groups (reused: [[ids]]) }.
 */
export function vaultHealth(entries, { now = new Date().toISOString(), strength = strengthOf } = {}) {
  const t = Date.parse(now);
  const withPassword = entries.filter((e) => e.password);
  const byPassword = new Map();
  for (const e of withPassword) byPassword.set(e.password, [...(byPassword.get(e.password) ?? []), e.id]);
  const groups = [...byPassword.values()].filter((ids) => ids.length > 1);
  return {
    weak: withPassword.filter((e) => strength(e.password).score <= 1).map((e) => e.id),
    reused: groups.flat(),
    groups,
    old: withPassword.filter((e) => e.changed && t - Date.parse(e.changed) > OLD_DAYS * DAY).map((e) => e.id),
    breached: withPassword.filter((e) => e.pwned?.count > 0).map((e) => e.id),
  };
}

// ---- Two-step codes (TOTP, RFC 6238) ----

/** Base32 (RFC 4648; spaces, hyphens and padding ignored, any case) to bytes, or null. */
export function base32Decode(text) {
  const s = String(text ?? '').toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  if (!s || /[^A-Z2-7]/.test(s)) return null;
  const out = [];
  let bits = 0;
  let value = 0;
  for (const c of s) {
    value = (value << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/**
 * The two-step secret of an entry: an otpauth:// address (what a QR code holds) or the secret
 * alone in base32. { secret, digits, period, algorithm, issuer, account } or null.
 */
export function parseTotp(input) {
  const s = String(input ?? '').trim();
  if (!s) return null;
  let secret = s;
  let digits = 6;
  let period = 30;
  let algorithm = 'SHA-1';
  let issuer = '';
  let account = '';
  if (/^otpauth:\/\//i.test(s)) {
    let url;
    try {
      url = new URL(s);
    } catch {
      return null;
    }
    if (url.hostname.toLowerCase() !== 'totp') return null;
    const p = url.searchParams;
    secret = p.get('secret') ?? '';
    digits = Number(p.get('digits') ?? 6);
    period = Number(p.get('period') ?? 30);
    algorithm = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' }[(p.get('algorithm') ?? 'SHA1').toUpperCase().replace('-', '')];
    const label = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
    issuer = p.get('issuer') ?? (label.includes(':') ? label.split(':')[0] : '');
    account = label.includes(':') ? label.split(':').slice(1).join(':').trim() : label;
  }
  const bytes = base32Decode(secret);
  if (!bytes || bytes.length < 5 || ![6, 7, 8].includes(digits) || !(period >= 10 && period <= 300) || !algorithm) return null;
  return { secret: secret.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, ''), digits, period, algorithm, issuer, account };
}

/** The code for `time` (ms) and the seconds it stays good: { code, remaining }. */
export async function totpCode(totp, time = Date.now()) {
  const t = typeof totp === 'string' ? parseTotp(totp) : totp;
  if (!t) throw new Error('Not a two-step secret.');
  const counter = Math.floor(time / 1000 / t.period);
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setUint32(0, Math.floor(counter / 2 ** 32));
  new DataView(msg.buffer).setUint32(4, counter >>> 0);
  const key = await globalThis.crypto.subtle.importKey('raw', base32Decode(t.secret), { name: 'HMAC', hash: t.algorithm }, false, ['sign']);
  const mac = new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', key, msg));
  const at = mac[mac.length - 1] & 15;
  const number = (((mac[at] & 127) << 24) | (mac[at + 1] << 16) | (mac[at + 2] << 8) | mac[at + 3]) % 10 ** t.digits;
  return { code: String(number).padStart(t.digits, '0'), remaining: t.period - (Math.floor(time / 1000) % t.period) };
}

// ---- Importing and exporting (CSV) ----

/** Rows of a CSV text (RFC 4180: quoted fields with commas, quotes doubled, line breaks inside; a BOM; CRLF or LF). */
export function parseCsv(text) {
  const s = String(text ?? '').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') (field += '"', i++);
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') (row.push(field), (field = ''));
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

// The columns other password managers and browsers export, by what they hold.
const COLUMNS = {
  title: ['name', 'title', 'account', 'item name', 'entry'],
  username: ['username', 'login_username', 'user name', 'user', 'login', 'email', 'login name', 'e-mail'],
  password: ['password', 'login_password', 'pass'],
  url: ['url', 'login_uri', 'website', 'web site', 'uri', 'origin', 'urls', 'login url'],
  notes: ['notes', 'note', 'extra', 'comments', 'comment'],
  totp: ['totp', 'login_totp', 'otp', 'otpauth', 'one-time password', 'one time password', 'otp secret'],
  tags: ['folder', 'group', 'tags', 'grouping', 'category', 'collections'],
  favorite: ['favorite', 'fav', 'favourite'],
  type: ['type'],
};
const FORMATS = [
  ['Bitwarden', ['login_uri', 'login_username', 'login_password']],
  ['Firefox', ['httprealm', 'formactionorigin']],
  ['KeePass', ['group', 'title', 'username', 'password']],
  ['LastPass', ['grouping', 'extra']],
  ['Chrome or Edge', ['name', 'url', 'username', 'password', 'note']],
  ['Safari', ['title', 'url', 'username', 'password', 'otpauth']],
];

/**
 * Entries from another manager's or a browser's CSV export (Chrome, Edge, Firefox, Safari,
 * Bitwarden, KeePass, LastPass, 1Password and others by their column names): { entries, format,
 * skipped } (rows with neither a password nor notes are skipped). Throws when no column is known.
 */
export function importCsv(text, { now = new Date().toISOString(), random = cryptoRandom } = {}) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('No rows to import: export the passwords as CSV, with its header row.');
  const head = rows[0].map((h) => fold(h).trim());
  const col = (name) => head.findIndex((h) => COLUMNS[name].includes(h));
  const at = Object.fromEntries(Object.keys(COLUMNS).map((k) => [k, col(k)]));
  if (at.password === -1 && at.username === -1) throw new Error('This CSV has no password or username column.');
  const format = FORMATS.find(([, cols]) => cols.every((c) => head.includes(c)))?.[0] ?? 'CSV';
  const entries = [];
  let skipped = 0;
  for (const row of rows.slice(1)) {
    const get = (k) => (at[k] === -1 ? '' : String(row[at[k]] ?? '').trim());
    const url = get('url');
    const password = at.password === -1 ? '' : String(row[at.password] ?? '');
    const notes = get('notes');
    if (!password && !notes && !get('username')) {
      skipped++;
      continue;
    }
    const tag = get('tags').replace(/^\/+|\/+$/g, '');
    const fav = fold(get('favorite'));
    entries.push(
      newEntry(
        {
          title: get('title') || domainOf(url) || get('username'),
          username: get('username'),
          password,
          urls: url ? url.split(/[\n,]\s*/).filter(Boolean) : [],
          notes,
          totp: get('totp'),
          tags: tag ? [tag.split('/').pop()] : [],
          favorite: fav === '1' || fav === 'true' || fav === 'yes',
        },
        { now, id: entryId(random) },
      ),
    );
  }
  return { entries, format, skipped };
}

/** The vault with `entries` added, leaving out those it has already (same title, username, password and address). */
export function addImported(vault, entries) {
  const key = (e) => JSON.stringify([fold(e.title), e.username, e.password, e.urls[0] ?? '']);
  const have = new Set(liveEntries(vault).map(key));
  const fresh = entries.filter((e) => !have.has(key(e)) && have.add(key(e)));
  return { vault: { ...vault, entries: [...vault.entries, ...fresh] }, added: fresh.length, same: entries.length - fresh.length };
}

const csvField = (v) => (/[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The entries as CSV that Chrome, Edge, Firefox, Bitwarden and others import (name, url, username, password, note, totp, folder). Plain text: anyone who gets it reads every password. */
export function exportCsv(entries) {
  const lines = [['name', 'url', 'username', 'password', 'note', 'totp', 'folder'].join(',')];
  for (const e of entries) lines.push([entryLabel(e), e.urls[0] ?? '', e.username, e.password, e.notes, e.totp, e.tags[0] ?? ''].map((v) => csvField(String(v ?? ''))).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

// ---- Known breaches (Have I Been Pwned's Pwned Passwords, by k-anonymity) ----

/** Where the first five characters of a password's SHA-1 go; nothing else leaves the device. */
export const PWNED_RANGE_URL = 'https://api.pwnedpasswords.com/range/';

/** A text's SHA-1 in upper-case hex. */
export async function sha1Hex(text) {
  const hash = await globalThis.crypto.subtle.digest('SHA-1', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** How often the hash's rest appears in a range's answer ("SUFFIX:COUNT" lines; padding lines count 0). */
export function countInRange(body, suffix) {
  const want = String(suffix).toUpperCase();
  for (const line of String(body ?? '').split(/\r?\n/)) {
    const [s, n] = line.trim().split(':');
    if (s?.toUpperCase() === want) return Number(n) || 0;
  }
  return 0;
}

/** How many times a password is in known breaches: only its hash's first five characters are sent (`fetchImpl(url, init)`). */
export async function pwnedCount(password, { fetchImpl = globalThis.fetch } = {}) {
  const hash = await sha1Hex(password);
  const res = await fetchImpl(`${PWNED_RANGE_URL}${hash.slice(0, 5)}`, { headers: { 'Add-Padding': 'true' } });
  if (!res.ok) throw new Error(`The breach list did not answer (${res.status}).`);
  return countInRange(await res.text(), hash.slice(5));
}
