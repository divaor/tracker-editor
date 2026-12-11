import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHARSETS,
  LOOK_ALIKE,
  SIMPLE_SYMBOLS,
  addImported,
  base32Decode,
  charKinds,
  cleanGenOptions,
  countInRange,
  deletedEntries,
  domainOf,
  emptyVault,
  entropyOf,
  exportCsv,
  genProblem,
  generate,
  generatePassphrase,
  generatePassword,
  generatePin,
  guessTime,
  importCsv,
  isVaultText,
  liveEntries,
  mergeVaults,
  newEntry,
  parseCsv,
  parseTotp,
  parseVault,
  purgeEntry,
  pwnedCount,
  randomBelow,
  removeEntry,
  restoreEntry,
  saveEntry,
  scoreOfBits,
  searchEntries,
  serializeVault,
  setFavorite,
  sha1Hex,
  sortEntries,
  strengthOf,
  tidyVault,
  totpCode,
  vaultHealth,
} from '../app/js/passwords.js';
import { EFF_WORDS } from '../app/js/effWords.js';

const fixed = (...values) => {
  let i = 0;
  return (n) => Uint32Array.from({ length: n }, () => values[i++ % values.length]);
};
// Each draw's first value is the next of `values` (randomBelow asks for 8 at a time and takes the first that fits).
const draws = (...values) => {
  let i = 0;
  return (n) => new Uint32Array(n).fill(values[i++ % values.length]);
};

test('randomBelow draws again past the largest multiple (no bias) and stays in range', () => {
  // 2^32 = 3 × 1431655765 + 1: 4294967295 is past the last whole multiple of 3.
  assert.equal(randomBelow(3, fixed(4294967295, 5)), 2);
  assert.throws(() => randomBelow(0));
  const counts = new Array(7).fill(0);
  for (let i = 0; i < 35000; i++) counts[randomBelow(7)]++;
  for (const c of counts) assert.ok(Math.abs(c - 5000) < 400, `about even: ${counts}`);
});

test('options are cleaned: ranges, known values, at least one kind', () => {
  const o = cleanGenOptions({ length: 999, words: 1, pinLength: 'x', mode: 'weird', lower: false, upper: false, digits: false, symbols: false, customSymbols: 'ab!!\u0001 #' });
  assert.equal(o.length, 128);
  assert.equal(o.words, 3);
  assert.equal(o.pinLength, 6);
  assert.equal(o.mode, 'chars');
  assert.equal(o.lower, true, 'nothing chosen: lower case');
  assert.equal(o.customSymbols, '! #');
});

test('random characters keep every rule', () => {
  for (let i = 0; i < 300; i++) {
    const p = generatePassword({ length: 12 });
    assert.equal(p.length, 12);
    assert.ok(/[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p), `one of each kind: ${p}`);
    assert.ok(![...p].some((c) => LOOK_ALIKE.includes(c)), `no look-alikes: ${p}`);
    assert.ok([...p].every((c) => (CHARSETS.lower + CHARSETS.upper + CHARSETS.digits + CHARSETS.symbols).includes(c)));
  }
  for (let i = 0; i < 100; i++) {
    const p = generatePassword({ length: 30, symbols: true, symbolSet: 'simple', startLetter: true, noRepeat: true, exclude: 'aeiou' });
    assert.ok(/^[A-Za-z]/.test(p), 'starts with a letter');
    assert.ok(![...p].some((c, j) => j && c === p[j - 1]), 'no character twice in a row');
    assert.ok(!/[aeiou]/.test(p), 'excluded ones left out');
    assert.ok([...p.replace(/[A-Za-z0-9]/g, '')].every((c) => SIMPLE_SYMBOLS.includes(c)));
  }
  const custom = generatePassword({ length: 40, lower: false, upper: false, digits: false, symbols: true, symbolSet: 'custom', customSymbols: '#*' });
  assert.match(custom, /^[#*]{40}$/);
  const digitsOnly = generatePassword({ length: 16, lower: false, upper: false, symbols: false, noLookAlike: false });
  assert.match(digitsOnly, /^\d{16}$/);
});

test('options that cannot make a password say why', () => {
  assert.match(genProblem({ lower: true, upper: false, digits: false, symbols: false, exclude: CHARSETS.lower }), /Every character/);
  assert.match(genProblem({ lower: false, upper: false, digits: false, symbols: true, symbolSet: 'custom', customSymbols: '#', noRepeat: true }), /one character/);
  assert.match(genProblem({ lower: false, upper: false, digits: true, symbols: false, startLetter: true }), /start with a letter/);
  assert.equal(genProblem({}), '');
  assert.throws(() => generatePassword({ lower: true, upper: false, digits: false, symbols: false, exclude: CHARSETS.lower }), /Every character/);
});

test('passphrases from the EFF list', () => {
  assert.equal(EFF_WORDS.length, 7776);
  assert.equal(new Set(EFF_WORDS).size, 7776);
  for (let i = 0; i < 50; i++) {
    const p = generatePassphrase({ words: 6, separator: '-', capitalize: true, wordNumber: true }, EFF_WORDS);
    // Four words of the list have a hyphen of their own (drop-down, felt-tip, t-shirt, yo-yo).
    const words = p.split('-');
    assert.ok(words.length >= 6);
    assert.ok(/\d/.test(p), 'a digit after one word');
    assert.ok(words.every((w) => /^[A-Z]/.test(w) || /^[a-z]/.test(w)));
  }
  const plain = generatePassphrase({ words: 4, separator: ' ', capitalize: false, wordNumber: false }, EFF_WORDS);
  assert.ok(plain.split(' ').length >= 4 && plain.split(' ').every((w) => EFF_WORDS.some((x) => x.includes(w) || w.includes(x))));
  const digits = generatePassphrase({ words: 4, separator: 'digit', capitalize: false, wordNumber: false }, ['alpha', 'beta']);
  assert.match(digits, /^(alpha|beta)\d(alpha|beta)\d(alpha|beta)\d(alpha|beta)$/);
  assert.equal(generate({ mode: 'words', words: 3, separator: '.', capitalize: false, wordNumber: false }, { words: ['one'] }), 'one.one.one');
  assert.throws(() => generatePassphrase({}, null), /No word list/);
});

test('PINs: digits, not the ones tried first', () => {
  // 1111 and 1234 are drawn again.
  const pin = generatePin({ pinLength: 4 }, { random: draws(1, 1, 1, 1, 1, 2, 3, 4, 5, 9, 2, 7) });
  assert.equal(pin, '5927');
  for (let i = 0; i < 50; i++) assert.match(generatePin({ pinLength: 8 }), /^\d{8}$/);
});

test('entropy, scores and how long guessing takes', () => {
  const all = entropyOf({ length: 20, noLookAlike: false });
  assert.ok(Math.abs(all - 20 * Math.log2(26 + 26 + 10 + CHARSETS.symbols.length)) < 1e-9);
  assert.ok(entropyOf({ mode: 'words', words: 5, wordNumber: false }) - 5 * Math.log2(7776) < 1e-9);
  assert.equal(entropyOf({ mode: 'pin', pinLength: 4 }), 4 * Math.log2(10));
  assert.equal(scoreOfBits(20), 0);
  assert.equal(scoreOfBits(100), 4);
  assert.equal(guessTime(10), 'less than a minute');
  assert.match(guessTime(50), /hours|days/);
  assert.match(guessTime(128), /universe/);
});

test('judging chosen passwords', () => {
  assert.equal(strengthOf('password').score, 0);
  assert.equal(strengthOf('P@ssw0rd').score, 0, 'common with letters swapped');
  assert.equal(strengthOf('Password123!').score, 0, 'common with digits and marks around it');
  assert.ok(strengthOf('aaaaaaaaaaaa').score <= 1);
  assert.ok(strengthOf('qwertyuiop12').score <= 1);
  assert.ok(strengthOf('Gatito2024').warnings.some((w) => /year/.test(w)));
  assert.equal(strengthOf('Summer2024').score, 0, 'a common word with a year');
  assert.equal(strengthOf(generatePassword({ length: 24 })).score, 4);
  assert.ok(strengthOf('correct horse battery staple').score >= 3);
  assert.equal(strengthOf('').label, '');
});

test('characters by kind, to show a password big', () => {
  assert.deepEqual(charKinds('aB3$ ').map((c) => c.kind), ['lower', 'upper', 'digit', 'symbol', 'space']);
});

const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-02-01T00:00:00.000Z';
const T2 = '2026-03-01T00:00:00.000Z';

test('a vault round-trips, and other texts are not vaults', () => {
  let v = emptyVault(T0);
  v = saveEntry(v, newEntry({ title: 'GitHub', username: 'me', password: 'pw-1', urls: ['https://github.com'], tags: ['work'] }, { now: T0, id: 'a1' }), { now: T0 });
  const text = serializeVault(v);
  assert.ok(isVaultText(text));
  const back = parseVault(text);
  assert.equal(back.entries.length, 1);
  assert.equal(back.entries[0].title, 'GitHub');
  assert.equal(back.entries[0].changed, T0);
  assert.equal(isVaultText('{"tinta":"other","v":1,"entries":[]}'), false);
  assert.equal(isVaultText('just text'), false);
  assert.equal(isVaultText('{"tinta":"passwords","v":1,"entries":[}'), false, 'broken JSON');
  const kept = parseVault('{"tinta":"passwords","v":1,"future":{"x":1},"entries":[{"id":"a"},{"id":"a"},{"id":"bad id!"},{"nope":1}]}');
  assert.equal(kept.entries.length, 1, 'duplicates and bad entries left out');
  assert.match(serializeVault(kept), /"future"/, 'fields of a newer version kept');
});

test('saving keeps the old password in the history and says when it changed', () => {
  let v = emptyVault(T0);
  v = saveEntry(v, newEntry({ title: 'Mail', password: 'old' }, { now: T0, id: 'm' }), { now: T0 });
  v = saveEntry(v, { ...v.entries[0], notes: 'just a note' }, { now: T1 });
  assert.equal(v.entries[0].updated, T1);
  assert.equal(v.entries[0].changed, T0, 'the password did not change');
  assert.deepEqual(v.entries[0].history, []);
  const same = saveEntry(v, { ...v.entries[0] }, { now: T2 });
  assert.equal(same.entries[0].updated, T1, 'nothing changed: updated stays');
  v = saveEntry(v, { ...v.entries[0], password: 'new' }, { now: T2 });
  assert.equal(v.entries[0].changed, T2);
  assert.deepEqual(v.entries[0].history, [{ password: 'old', until: T2 }]);
  for (let i = 0; i < 15; i++) v = saveEntry(v, { ...v.entries[0], password: `p${i}` }, { now: T2 });
  assert.equal(v.entries[0].history.length, 10, 'ten kept');
});

test('deleted, restored, deleted for good, tidied', () => {
  let v = emptyVault(T0);
  v = saveEntry(v, newEntry({ title: 'A', password: 'x' }, { now: T0, id: 'a' }), { now: T0 });
  v = saveEntry(v, newEntry({ title: 'B', password: 'y' }, { now: T0, id: 'b' }), { now: T0 });
  v = removeEntry(v, 'a', { now: T1 });
  assert.deepEqual(liveEntries(v).map((e) => e.id), ['b']);
  assert.deepEqual(deletedEntries(v).map((e) => e.id), ['a']);
  v = restoreEntry(v, 'a', { now: T1 });
  assert.equal(liveEntries(v).length, 2);
  v = purgeEntry(v, 'b', { now: T1 });
  assert.deepEqual(v.entries.find((e) => e.id === 'b'), { id: 'b', updated: T1, deleted: T1, purged: true });
  v = removeEntry(v, 'a', { now: T1 });
  const later = tidyVault(v, { now: '2026-04-15T00:00:00.000Z' });
  assert.equal(later.entries.find((e) => e.id === 'a').purged, true, 'deleted past 30 days: a tombstone');
  const much = tidyVault(later, { now: '2027-06-01T00:00:00.000Z' });
  assert.equal(much.entries.length, 0, 'tombstones go after a year');
  assert.equal(tidyVault(much, { now: T2 }), much, 'nothing to do: the same vault');
});

test('two copies merged: newer wins, no password lost, deletions hold', () => {
  let base = emptyVault(T0);
  base = saveEntry(base, newEntry({ title: 'Bank', password: 'first' }, { now: T0, id: 'bank' }), { now: T0 });
  base = saveEntry(base, newEntry({ title: 'Shop', password: 'shop' }, { now: T0, id: 'shop' }), { now: T0 });
  // This device changed Bank in January; the other in February, and deleted Shop for good, and added Mail.
  const ours = saveEntry(base, { ...base.entries[0], password: 'ours' }, { now: T1 });
  let theirs = saveEntry(base, { ...base.entries[0], password: 'theirs' }, { now: T2 });
  theirs = purgeEntry(theirs, 'shop', { now: T2 });
  theirs = saveEntry(theirs, newEntry({ title: 'Mail', password: 'm' }, { now: T2, id: 'mail' }), { now: T2 });
  const { vault, added, changed } = mergeVaults(ours, theirs);
  const bank = vault.entries.find((e) => e.id === 'bank');
  assert.equal(bank.password, 'theirs');
  assert.ok(bank.history.some((h) => h.password === 'ours'), 'ours kept in its history');
  assert.ok(bank.history.some((h) => h.password === 'first'));
  assert.equal(vault.entries.find((e) => e.id === 'shop').purged, true);
  assert.ok(vault.entries.some((e) => e.id === 'mail'));
  assert.equal(added, 1);
  assert.equal(changed, 2);
  const again = mergeVaults(vault, theirs);
  assert.equal(again.added, 0);
});

test('search, order, favorites, health', () => {
  let v = emptyVault(T0);
  v = saveEntry(v, newEntry({ title: 'Banco Estado', username: 'yo', password: 'password', urls: ['www.bancoestado.cl'], tags: ['bancos'] }, { now: T0, id: 'b1' }), { now: T0 });
  v = saveEntry(v, newEntry({ title: 'Zeta', password: 'same-pass-42!x' }, { now: T0, id: 'z' }), { now: T0 });
  v = saveEntry(v, newEntry({ title: 'alpha', password: 'same-pass-42!x' }, { now: '2024-01-01T00:00:00.000Z', id: 'a' }), { now: '2024-01-01T00:00:00.000Z' });
  v = setFavorite(v, 'z', true, { now: T1 });
  const live = liveEntries(v);
  assert.deepEqual(searchEntries(live, 'BANCOESTADO').map((e) => e.id), ['b1'], 'by its site');
  assert.deepEqual(searchEntries(live, 'éstado yo').map((e) => e.id), ['b1'], 'accents and every word');
  assert.deepEqual(sortEntries(live).map((e) => e.id), ['z', 'a', 'b1'], 'favorites first, then by title');
  const h = vaultHealth(live, { now: T2 });
  assert.deepEqual(h.weak, ['b1']);
  assert.deepEqual(h.reused.sort(), ['a', 'z']);
  assert.deepEqual(h.old, ['a']);
  assert.equal(domainOf('https://www.example.com/login'), 'example.com');
  assert.equal(domainOf('example.org'), 'example.org');
});

const base32 = (bytes) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return bits.match(/.{1,5}/g).map((c) => alphabet[parseInt(c.padEnd(5, '0'), 2)]).join('');
};

test('two-step codes match RFC 6238', async () => {
  const sha1 = base32(Buffer.from('12345678901234567890'));
  assert.equal(sha1, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  const vectors = [
    [59, '94287082', '46119246', '90693936'],
    [1111111109, '07081804', '68084774', '25091201'],
    [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'],
    [2000000000, '69279037', '90698825', '38618901'],
    [20000000000, '65353130', '77737706', '47863826'],
  ];
  const sha256 = base32(Buffer.from('12345678901234567890123456789012'));
  const sha512 = base32(Buffer.from('1234567890123456789012345678901234567890123456789012345678901234'));
  for (const [t, a, b, c] of vectors) {
    assert.equal((await totpCode({ secret: sha1, digits: 8, period: 30, algorithm: 'SHA-1' }, t * 1000)).code, a);
    assert.equal((await totpCode({ secret: sha256, digits: 8, period: 30, algorithm: 'SHA-256' }, t * 1000)).code, b);
    assert.equal((await totpCode({ secret: sha512, digits: 8, period: 30, algorithm: 'SHA-512' }, t * 1000)).code, c);
  }
  const { code, remaining } = await totpCode(sha1, 59 * 1000);
  assert.equal(code, '287082', 'six digits by default');
  assert.equal(remaining, 1);
});

test('two-step secrets from otpauth addresses or alone', () => {
  const t = parseTotp('otpauth://totp/Example:alice@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example&digits=6&period=30');
  assert.deepEqual(t, { secret: 'JBSWY3DPEHPK3PXP', digits: 6, period: 30, algorithm: 'SHA-1', issuer: 'Example', account: 'alice@example.com' });
  assert.equal(parseTotp('jbsw y3dp ehpk 3pxp').secret, 'JBSWY3DPEHPK3PXP');
  assert.equal(parseTotp('otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP'), null, 'counter-based codes are not these');
  assert.equal(parseTotp('not base32!'), null);
  assert.equal(parseTotp('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=5'), null);
  assert.deepEqual([...base32Decode('MZXW6===')], [...Buffer.from('foo')]);
});

test('CSV: quotes, commas and line breaks inside fields', () => {
  assert.deepEqual(parseCsv('﻿a,b,c\r\n"x, y","say ""hi""","line\nbreak"\n\n1,2,3'), [
    ['a', 'b', 'c'],
    ['x, y', 'say "hi"', 'line\nbreak'],
    ['1', '2', '3'],
  ]);
});

test('importing other managers and browsers', () => {
  const chrome = importCsv('name,url,username,password,note\nGitHub,https://github.com/login,me,s3cret,"two\nlines"\nOnly a name,,,,\n', { now: T0 });
  assert.equal(chrome.format, 'Chrome or Edge');
  assert.equal(chrome.entries.length, 1);
  assert.equal(chrome.skipped, 1);
  assert.deepEqual([chrome.entries[0].title, chrome.entries[0].username, chrome.entries[0].password, chrome.entries[0].urls[0], chrome.entries[0].notes], ['GitHub', 'me', 's3cret', 'https://github.com/login', 'two\nlines']);
  const firefox = importCsv('"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"\n"https://www.mozilla.org","fox","pw","","https://www.mozilla.org","{x}","1","2","3"\n');
  assert.equal(firefox.format, 'Firefox');
  assert.equal(firefox.entries[0].title, 'mozilla.org', 'no name: its site');
  const bitwarden = importCsv('folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nWork,1,login,Jira,,,0,https://jira.example.com,ana,pw,JBSWY3DPEHPK3PXP\nPersonal,,note,Wifi code,the code is 1234,,0,,,,\n');
  assert.equal(bitwarden.format, 'Bitwarden');
  assert.equal(bitwarden.entries.length, 2);
  assert.deepEqual([bitwarden.entries[0].tags, bitwarden.entries[0].favorite, bitwarden.entries[0].totp], [['Work'], true, 'JBSWY3DPEHPK3PXP']);
  assert.equal(bitwarden.entries[1].notes, 'the code is 1234', 'a note without a password comes too');
  const keepass = importCsv('"Group","Title","Username","Password","URL","Notes"\n"Root/Email","Gmail","me@gmail.com","pw","https://mail.google.com",""\n');
  assert.equal(keepass.format, 'KeePass');
  assert.deepEqual(keepass.entries[0].tags, ['Email']);
  assert.throws(() => importCsv('a,b\n1,2\n'), /no password or username column/);
  assert.throws(() => importCsv('name,password\n'), /No rows/);
});

test('exporting, and importing it back without doubles', () => {
  let v = emptyVault(T0);
  v = saveEntry(v, newEntry({ title: 'Quote "here"', username: 'a,b', password: 'p\nq', urls: ['https://x.example'], notes: '', totp: '', tags: ['t'] }, { now: T0, id: 'e' }), { now: T0 });
  const csv = exportCsv(liveEntries(v));
  assert.match(csv, /^name,url,username,password,note,totp,folder\r\n/);
  const back = importCsv(csv, { now: T1 });
  assert.deepEqual([back.entries[0].title, back.entries[0].username, back.entries[0].password, back.entries[0].tags], ['Quote "here"', 'a,b', 'p\nq', ['t']]);
  const { added, same } = addImported(v, back.entries);
  assert.equal(added, 0);
  assert.equal(same, 1);
});

test('breach checks send only the first five characters of the hash', async () => {
  const hash = await sha1Hex('password');
  assert.equal(hash, '5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8');
  assert.equal(countInRange('0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:9545824\r\nFFFF:0', hash.slice(5)), 9545824);
  const asked = [];
  const fetchImpl = async (url, init) => {
    asked.push({ url, init });
    return { ok: true, status: 200, text: async () => '1E4C9B93F3F0682250B6CF8331B7EE68FD8:42\r\nAAAA:0' };
  };
  assert.equal(await pwnedCount('password', { fetchImpl }), 42);
  assert.equal(asked[0].url, 'https://api.pwnedpasswords.com/range/5BAA6');
  assert.ok(!asked[0].url.includes(hash.slice(5)), 'the rest of the hash never leaves');
  assert.equal(asked[0].init.headers['Add-Padding'], 'true');
  await assert.rejects(pwnedCount('x', { fetchImpl: async () => ({ ok: false, status: 503 }) }), /503/);
});
