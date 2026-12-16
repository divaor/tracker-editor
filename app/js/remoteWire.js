// Using a computer from a phone (0.66): the messages between a phone's Tinta (the web app or the
// Android app) and a computer's Tinta, and their encryption. Pure: WebCrypto only, so the page
// and the desktop's main process (electron/remoteHost.cjs) share it.
//
// A paired phone holds a device key (32 random bytes) that the computer gave it when the person
// allowed it there. Each connection starts with hello / welcome, sealed with a key derived from
// the device key, each carrying a fresh nonce; the session's two keys (phone → computer and
// computer → phone) come from the device key and both nonces, so a recorded session cannot be
// played again. Every frame is AES-256-GCM with a random IV and, as additional data, its
// session, direction and number; numbers only go up. Whatever carries the frames (the
// computer's own address through Tailscale, or a relay on your Cloudflare account) sees
// ciphertext only.

export const WIRE = 1;
/** Characters of a message per frame: a relay takes messages up to 1 MB, the base64 of a frame is a third larger. */
export const CHUNK = 256 * 1024;
/** How long a pairing link works. */
export const PAIR_MINUTES = 10;

// WebCrypto, looked up when used (the phone's Node.js 18 carries this file but never uses it).
const subtle = { importKey: (...a) => globalThis.crypto.subtle.importKey(...a), deriveKey: (...a) => globalThis.crypto.subtle.deriveKey(...a), encrypt: (...a) => globalThis.crypto.subtle.encrypt(...a), decrypt: (...a) => globalThis.crypto.subtle.decrypt(...a) };
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(text) {
  const t = String(text ?? '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Random bytes as base64url: ids (16), keys and nonces (32). */
export const randomText = (bytes = 32) => b64url(globalThis.crypto.getRandomValues(new Uint8Array(bytes)));

const isId = (v, min = 16) => typeof v === 'string' && v.length >= min && v.length <= 128 && /^[A-Za-z0-9_-]+$/.test(v);
export const isKeyText = (v) => isId(v, 43);

/** An AES-GCM key derived from a secret (base64url) for one use (`label`), salted. */
async function derive(secret, label, salt = '') {
  const base = await subtle.importKey('raw', fromB64url(secret), 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(`tinta-remote/${WIRE}|${salt}`), info: enc.encode(label) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export const helloKey = (deviceKey) => derive(deviceKey, 'hello');
export const pairKey = (token) => derive(token, 'pair');

/** A session's keys: `up` (phone → computer) and `down` (computer → phone). */
export async function sessionKeys(deviceKey, phoneNonce, computerNonce) {
  const salt = `${phoneNonce}|${computerNonce}`;
  return { up: await derive(deviceKey, 'up', salt), down: await derive(deviceKey, 'down', salt) };
}

/** `text` sealed with `key`: base64url of the IV and the ciphertext. `aad` is bound to it. */
export async function seal(key, text, aad = '') {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, enc.encode(text)));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return b64url(out);
}

/** The text sealed by `seal`; throws when the key, the additional data or a byte is wrong. */
export async function unseal(key, sealed, aad = '') {
  const bytes = fromB64url(sealed);
  if (bytes.length < 29) throw new Error('Too short');
  const plain = await subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: enc.encode(aad) }, key, bytes.subarray(12));
  return dec.decode(plain);
}

export const sealJson = (key, value, aad) => seal(key, JSON.stringify(value), aad);
export const unsealJson = async (key, sealed, aad) => JSON.parse(await unseal(key, sealed, aad));

/**
 * One connection's encryption, for either side (`role` 'phone' or 'computer'): `wrap(message)`
 * gives the frames to send (more than one for a long message), `unwrap(frame)` the message once
 * all its parts came (else null). Frames out of order, played again or tampered with throw.
 */
export class Session {
  constructor({ id, role, keys }) {
    this.id = id;
    this.role = role;
    this.sendKey = role === 'phone' ? keys.up : keys.down;
    this.readKey = role === 'phone' ? keys.down : keys.up;
    this.sendDir = role === 'phone' ? 'up' : 'down';
    this.readDir = role === 'phone' ? 'down' : 'up';
    this.sent = 0;
    this.read = 0;
    this.parts = new Map(); // part id → { n, got: [] }
    this.queue = Promise.resolve();
    this.reading = Promise.resolve();
  }

  aad(dir, c) {
    return `${this.id}|${dir}|${c}`;
  }

  /** The frames (JSON text) carrying `message` (a value made into JSON here). */
  wrap(message) {
    const text = JSON.stringify(message);
    const pieces = [];
    if (text.length <= CHUNK) pieces.push({ m: text });
    else {
      const id = randomText(9);
      const n = Math.ceil(text.length / CHUNK);
      for (let i = 0; i < n; i++) pieces.push({ p: id, i, n, m: text.slice(i * CHUNK, (i + 1) * CHUNK) });
    }
    // In the order asked: numbers are taken when each is sealed, so frames go out numbered in order.
    const run = this.queue.then(async () => {
      const frames = [];
      for (const piece of pieces) {
        const c = ++this.sent;
        frames.push(JSON.stringify({ s: this.id, c, f: await sealJson(this.sendKey, piece, this.aad(this.sendDir, c)) }));
      }
      return frames;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  /** The message a frame completes (a parsed frame or its text), null while parts are missing. One at a time, in the order given. */
  unwrap(frame) {
    const run = this.reading.then(() => this.unwrapNow(frame));
    this.reading = run.catch(() => {});
    return run;
  }

  async unwrapNow(frame) {
    const f = typeof frame === 'string' ? JSON.parse(frame) : frame;
    if (f?.s !== this.id || !Number.isSafeInteger(f.c) || f.c <= this.read) throw new Error('A frame out of order');
    const piece = await unsealJson(this.readKey, f.f, this.aad(this.readDir, f.c));
    if (f.c <= this.read) throw new Error('A frame out of order');
    this.read = f.c;
    if (typeof piece.m !== 'string') throw new Error('A frame without a message');
    if (!piece.p) return JSON.parse(piece.m);
    if (!Number.isInteger(piece.n) || piece.n < 2 || piece.n > 4096 || !Number.isInteger(piece.i) || piece.i < 0 || piece.i >= piece.n) throw new Error('A bad part');
    const held = this.parts.get(piece.p) ?? { n: piece.n, got: [], size: 0 };
    if (held.n !== piece.n || held.got[piece.i] !== undefined) throw new Error('A bad part');
    held.got[piece.i] = piece.m;
    held.size++;
    this.parts.set(piece.p, held);
    if (this.parts.size > 64) throw new Error('Too many messages in parts');
    if (held.size < held.n) return null;
    this.parts.delete(piece.p);
    return JSON.parse(held.got.join(''));
  }
}

/** The phone's first frame: who it is (`device`) and its nonce, sealed with the device key's hello key. */
export async function helloFrame({ device, key, nonce, page, name }) {
  return JSON.stringify({ k: 'hello', w: WIRE, d: device, f: await sealJson(await helloKey(key), { n: nonce, page, name, at: Date.now() }, `hello|${device}`) });
}

/** The computer reads a hello with the device's key: { nonce, page, name, at }. Throws when it is not that device's. */
export async function readHello(frame, key) {
  const body = await unsealJson(await helloKey(key), frame.f, `hello|${frame.d}`);
  if (!isId(body.n, 32) || !isId(body.page, 8)) throw new Error('A bad hello');
  return { nonce: body.n, page: body.page, name: typeof body.name === 'string' ? body.name.slice(0, 80) : '', at: Number(body.at) || 0 };
}

/** The computer's answer: its nonce, the session id and what the phone shows about it. */
export async function welcomeFrame({ device, key, phoneNonce, nonce, session, resumed, got = 0, info }) {
  return JSON.stringify({ k: 'welcome', w: WIRE, f: await sealJson(await helloKey(key), { n: nonce, s: session, resumed: Boolean(resumed), got, info }, `welcome|${device}|${phoneNonce}`) });
}

export async function readWelcome(frame, { device, key, phoneNonce }) {
  const body = await unsealJson(await helloKey(key), frame.f, `welcome|${device}|${phoneNonce}`);
  if (!isId(body.n, 32) || !isId(body.s, 16)) throw new Error('A bad welcome');
  return { nonce: body.n, session: body.s, resumed: Boolean(body.resumed), got: Number(body.got) || 0, info: body.info ?? {} };
}

// ---- Pairing ------------------------------------------------------------------------------
// The computer shows a link (a QR code) holding a one-time token; the phone opens it, connects
// by the routes it names and sends 'pair' sealed with the token's key; the computer asks the
// person (on its own screen) and answers 'paired' with the phone's device id and key, sealed the
// same way. The link's part after '#' never reaches a server.

/** What a pairing link carries, checked: { host, name, platform, token, direct, relay, room, expires }. */
export function cleanPairing(value) {
  const v = value && typeof value === 'object' ? value : {};
  const url = (u, scheme) => (typeof u === 'string' && u.length < 300 && new RegExp(`^${scheme}://[^\\s"'<>]+$`).test(u) ? u : '');
  const out = {
    host: isId(v.host) ? v.host : '',
    name: typeof v.name === 'string' ? v.name.trim().slice(0, 80) : '',
    platform: ['win32', 'darwin', 'linux'].includes(v.platform) ? v.platform : 'linux',
    token: isKeyText(v.token) ? v.token : '',
    direct: url(v.direct, 'wss?'),
    relay: url(v.relay, 'wss?'),
    room: isId(v.room, 32) ? v.room : '',
    expires: Number(v.expires) || 0,
  };
  if (!out.host || !out.token || (!out.direct && !(out.relay && out.room))) return null;
  return out;
}

/** The link for a pairing: the app's address with `#/pair/<payload>`. */
export function pairingLink(appUrl, pairing) {
  const v = cleanPairing(pairing);
  if (!v) throw new Error('Nothing to pair with');
  const { host, name, platform, token, direct, relay, room, expires } = v;
  return `${String(appUrl).replace(/[#?].*$/, '')}#/pair/${b64url(enc.encode(JSON.stringify({ host, name, platform, token, direct, relay, room, expires })))}`;
}

/** A pairing link's payload (or the whole link), null when it is not one. */
export function readPairingLink(text) {
  const m = /(?:^|#\/pair\/)([A-Za-z0-9_-]{40,2000})$/.exec(String(text ?? '').trim());
  if (!m) return null;
  try {
    return cleanPairing(JSON.parse(dec.decode(fromB64url(m[1]))));
  } catch {
    return null;
  }
}

export async function pairFrame({ token, name, nonce }) {
  return JSON.stringify({ k: 'pair', w: WIRE, f: await sealJson(await pairKey(token), { name, n: nonce }, 'pair') });
}

export async function readPair(frame, token) {
  const body = await unsealJson(await pairKey(token), frame.f, 'pair');
  if (!isId(body.n, 32)) throw new Error('A bad pairing');
  return { name: typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '', nonce: body.n };
}

export async function pairedFrame({ token, nonce, device, computer }) {
  return JSON.stringify({ k: 'paired', w: WIRE, f: await sealJson(await pairKey(token), { device, computer }, `paired|${nonce}`) });
}

/** The phone's new record from 'paired': { device: { id, key }, computer: { id, name, platform, direct, relay, room } }. */
export async function readPaired(frame, { token, nonce }) {
  const body = await unsealJson(await pairKey(token), frame.f, `paired|${nonce}`);
  if (!isId(body.device?.id) || !isKeyText(body.device?.key) || !isId(body.computer?.id)) throw new Error('A bad answer');
  return body;
}

// ---- Bytes in messages ----------------------------------------------------------------------
// As the Android bridge does: bytes travel as { __bytes: base64 }.

const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (text) => {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** The page's values for a message: Uint8Arrays (and ArrayBuffers) become { __bytes }. */
export function packBytes(value) {
  if (value instanceof Uint8Array) return { __bytes: toB64(value) };
  if (value instanceof ArrayBuffer) return { __bytes: toB64(new Uint8Array(value)) };
  if (Array.isArray(value)) return value.map(packBytes);
  if (value && typeof value === 'object' && (value.constructor === Object || value.constructor === undefined)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, packBytes(v)]));
  return value;
}

/** The other way: { __bytes } back to Uint8Arrays. */
export function unpackBytes(value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof value.__bytes === 'string' && Object.keys(value).length === 1) return fromB64(value.__bytes);
  if (Array.isArray(value)) return value.map(unpackBytes);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unpackBytes(v)]));
}

// ---- What a phone may use of a computer --------------------------------------------------------
// The main process's channels a paired phone reaches (remoteHost.cjs refuses the rest): files and
// folders, terminals, Git, finding, comparing, archives, tasks, tests, language servers. Not
// secrets, the model, the clipboard, windows, menus, typing into other apps, servers' passwords.
export const REMOTE_CHANNELS = new Set([
  'archive:compress', 'archive:extract', 'archive:list', 'archive:stop',
  'ask:folders', 'ask:stop',
  'code:declarations', 'code:symbols',
  'compare:copy', 'compare:remove', 'compare:same', 'compare:scan', 'compare:scan-part',
  'disk:editorconfig', 'disk:expand-typed', 'disk:open', 'disk:open-typed', 'disk:read', 'disk:read-appended', 'disk:read-bytes', 'disk:stat', 'disk:watch', 'disk:write', 'disk:write-bytes',
  'folder:allow-parent', 'folder:allow-up', 'folder:chmod', 'folder:copy', 'folder:eol-convert', 'folder:eol-scan', 'folder:eol-stop', 'folder:eol-undo', 'folder:existing', 'folder:existing-compare',
  'folder:find', 'folder:find-names', 'folder:find-stop', 'folder:forget', 'folder:index', 'folder:list', 'folder:move', 'folder:new-file', 'folder:new-folder', 'folder:peek-bytes', 'folder:peek-text',
  'folder:pick', 'folder:places', 'folder:properties', 'folder:read-image', 'folder:rename', 'folder:replace', 'folder:replace-undo', 'folder:roots', 'folder:size', 'folder:trash', 'folder:watch',
  'git:act', 'git:blame', 'git:commit', 'git:file-at', 'git:head', 'git:index', 'git:info', 'git:init', 'git:stage-text', 'git:status',
  'lsp:catalog', 'lsp:list', 'lsp:multi-root', 'lsp:restart', 'lsp:send', 'lsp:start', 'lsp:stop', 'lsp:stop-entry',
  'project:settings', 'project:trust', 'project:untrust',
  'tasks:files', 'tests:prepare', 'tests:project', 'tests:report',
  'term:attach', 'term:close', 'term:describe', 'term:detach', 'term:input', 'term:keys', 'term:list', 'term:open', 'term:resize', 'term:shells',
  'transfer:list', 'transfer:stop',
]);

/** A short, readable name for this device, for the computer's list ("Chrome on Android"). */
export function deviceName(ua = globalThis.navigator?.userAgent ?? '') {
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iPhone' : /Windows/i.test(ua) ? 'Windows' : /Mac OS X|Macintosh/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'a device';
  const app = /; wv\)|Capacitor/i.test(ua) ? 'Tinta' : /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'a browser';
  return `${app} on ${os}`;
}
