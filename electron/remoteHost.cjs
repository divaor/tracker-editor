// Using this computer from a phone (0.66): the phone's Tinta (the web app or the Android app)
// drives this computer's main process as one more page of the app. A connected phone page is a
// "remote page": main.cjs's handlers get it as `event.sender` (it has send, id, isDestroyed and
// the events a webContents has), so files, folders, terminals, Git and the rest work as they do
// for the window here, through the same checks. Only the channels in remoteWire.js's
// REMOTE_CHANNELS are reached; questions a handler would ask in a dialog here are asked on the
// phone (`dialogs(sender)`), and a folder or file to pick is browsed there.
//
// Frames come from two routes, both only ciphertext (remoteWire.js): this computer's own
// address (a WebSocket on 127.0.0.1 that Tailscale serves to your devices: `listenDirect`), and
// a relay on your Cloudflare account, whose socket the page here holds (`relayIn` / `onRelayOut`).
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');

const QUEUE_MAX = 4000; // messages kept for a page while its phone is away
const QUEUE_BYTES = 32 * 1024 * 1024;
const AWAY_MS = 15 * 60 * 1000; // a page whose phone stays away this long ends (its terminals keep running)
const HELLO_MS = 20 * 1000; // a connection that says nothing useful this long is closed
const MAX_PAGES = 16;

/** Values for JSON: Buffers and typed arrays become { __bytes }. */
function pack(value) {
  if (value === undefined || value === null || typeof value !== 'object') return value;
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) return { __bytes: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64') };
  if (value instanceof ArrayBuffer) return { __bytes: Buffer.from(value).toString('base64') };
  if (Array.isArray(value)) return value.map(pack);
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Map || value instanceof Set) return pack([...value]);
  if (value instanceof Error) return { message: value.message };
  const out = {};
  for (const [k, v] of Object.entries(value)) if (typeof v !== 'function') out[k] = pack(v);
  return out;
}

function unpack(value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof value.__bytes === 'string' && Object.keys(value).length === 1) return Buffer.from(value.__bytes, 'base64');
  if (Array.isArray(value)) return value.map(unpack);
  const out = {};
  for (const [k, v] of Object.entries(value)) if (k !== '__proto__' && k !== 'constructor') out[k] = unpack(v);
  return out;
}

/**
 * Keeps every handler main.cjs registers, so a remote page's messages reach the same ones.
 * Call before any ipcMain.handle / ipcMain.on.
 */
function recordHandlers(ipcMain) {
  const handlers = new Map();
  const listeners = new Map();
  const handle = ipcMain.handle.bind(ipcMain);
  const on = ipcMain.on.bind(ipcMain);
  ipcMain.handle = (channel, fn) => {
    handlers.set(channel, fn);
    return handle(channel, fn);
  };
  ipcMain.on = (channel, fn) => {
    listeners.set(channel, [...(listeners.get(channel) ?? []), fn]);
    return on(channel, fn);
  };
  return { handlers, listeners };
}

let nextPageId = 1_000_000;

/** A phone's page as main.cjs's handlers see it: like a webContents. */
class RemotePage extends EventEmitter {
  constructor({ device, page, name, url }) {
    super();
    this.setMaxListeners(0);
    this.id = nextPageId++;
    this.remote = true;
    this.device = device;
    this.pageId = page;
    this.deviceName = name;
    this.url = url;
    this.mainFrame = { url };
    this.session = null; // remoteWire Session while connected
    this.out = null; // (text) => void while connected
    // Every message is numbered (q) and kept until the phone says it has it (an ack), so what was
    // sent while the network was going away is sent again when it comes back.
    this.q = 0;
    this.log = []; // [{ q, message, size }]
    this.logged = 0;
    this.gotUp = 0; // the last numbered message from the phone handled
    this.sinceAck = 0;
    this.asks = new Map(); // id → { kind, resolve, options }
    this.destroyed = false;
    this.awayTimer = null;
    this.lastSeen = Date.now();
  }

  send(channel, ...args) {
    this.post({ t: 'event', ch: channel, a: pack(args) });
  }

  post(message) {
    if (this.destroyed) return;
    const numbered = { ...message, q: ++this.q };
    const size = JSON.stringify(numbered).length;
    this.log.push({ q: numbered.q, message: numbered, size });
    this.logged += size;
    // Too much not taken by the phone: the page cannot be brought up to date; it ends.
    if (this.log.length > QUEUE_MAX || this.logged > QUEUE_BYTES) return void this.destroy('too-much-missed');
    if (this.session && this.out) this.deliver(numbered);
  }

  /** A message that needs no number (pongs, the goodbye): sent only while connected. */
  postNow(message) {
    if (!this.destroyed && this.session && this.out) this.deliver(message);
  }

  /** The phone has everything up to `q`. */
  ack(q) {
    if (!Number.isSafeInteger(q)) return;
    let i = 0;
    while (i < this.log.length && this.log[i].q <= q) this.logged -= this.log[i++].size;
    if (i) this.log.splice(0, i);
  }

  deliver(message, { last = false } = {}) {
    const { session, out } = this;
    return session
      .wrap(message)
      .then((frames) => {
        if (this.session === session || last) for (const f of frames) out(f);
      })
      .catch(() => {});
  }

  /** A connection takes the page; `got` is the last message the phone had: the rest go again. */
  attach(session, out, got = 0, close = null) {
    clearTimeout(this.awayTimer);
    this.session = session;
    this.out = out;
    this.closeConnection = close;
    this.lastSeen = Date.now();
    this.ack(got);
    for (const { message } of this.log) this.deliver(message);
  }

  detach(session) {
    if (this.session !== session) return;
    this.session = null;
    this.out = null;
    clearTimeout(this.awayTimer);
    this.awayTimer = setTimeout(() => this.destroy('away'), AWAY_MS);
    this.awayTimer.unref?.();
  }

  ask(kind, options) {
    const id = crypto.randomBytes(8).toString('hex');
    return new Promise((resolve) => {
      if (this.destroyed) return resolve(null);
      this.asks.set(id, { kind, resolve, options });
      this.post({ t: 'ask', id, kind, o: pack(options) });
    });
  }

  answer(id, value) {
    const ask = this.asks.get(id);
    if (!ask) return;
    this.asks.delete(id);
    ask.resolve(value);
  }

  destroy(why = 'closed') {
    if (this.destroyed) return;
    // The phone is told why, then its connection ends.
    if (this.session && this.out) {
      const close = this.closeConnection;
      this.deliver({ t: 'bye', why }, { last: true }).then(() => close?.());
    }
    this.destroyed = true;
    clearTimeout(this.awayTimer);
    for (const ask of this.asks.values()) ask.resolve(null);
    this.asks.clear();
    this.log = [];
    this.session = null;
    this.out = null;
    this.emit('destroyed');
  }

  isDestroyed() {
    return this.destroyed;
  }
  isLoading() {
    return false;
  }
  getURL() {
    return this.url;
  }
  // What a window's webContents does that has no meaning for a phone.
  setIgnoreMenuShortcuts() {}
  paste() {}
  startDrag() {}
}

/** A folder's listing for the phone's picker: folders first, then files; nothing hidden by the system. */
function listForPicker(dir, { files }) {
  const entries = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    let isDir = e.isDirectory();
    if (e.isSymbolicLink()) {
      try {
        isDir = fs.statSync(path.join(dir, e.name)).isDirectory();
      } catch {
        continue;
      }
    }
    if (isDir || (files && e.isFile())) entries.push({ name: e.name, dir: isDir });
    if (entries.length >= 5000) break;
  }
  entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.dir ? -1 : 1));
  return entries;
}

function driveRoots() {
  if (process.platform !== 'win32') return ['/'];
  const out = [];
  for (let c = 67; c <= 90; c++) {
    const root = `${String.fromCharCode(c)}:\\`;
    try {
      fs.accessSync(root);
      out.push(root);
    } catch {}
  }
  return out;
}

/**
 * The host. `registry` from recordHandlers; `wire` is remoteWire.js; `devices` keeps the paired
 * phones ({ list(), save(list) }: each { id, name, key, created, seen }); `info()` what a phone
 * is told about this computer; `confirmPair(name)` asks the person here; `pageUrl` what a remote
 * page's frame url is (main.cjs's guard checks the app's origin).
 */
function createRemoteHost({ registry, wire, devices, info, confirmPair, pageUrl, onChange = () => {}, log = () => {} }) {
  const pages = new Map(); // `${device}|${page}` → RemotePage
  const connections = new Set();
  let pairing = null; // { token, expires }
  let relayOut = null;
  const relayConnections = new Map(); // relay client id → connection

  const deviceById = (id) => devices.list().find((d) => d.id === id) ?? null;

  function seen(device, via) {
    const list = devices.list();
    const d = list.find((x) => x.id === device.id);
    if (!d) return;
    d.seen = new Date().toISOString();
    d.via = via;
    devices.save(list);
    onChange();
  }

  /** A connection on either route: `out(text)` sends a frame, `close()` ends it. */
  function connection(out, close, { route }) {
    const c = { route, page: null, session: null, closed: false, device: null };
    connections.add(c);
    const quiet = setTimeout(() => !c.page && end(), HELLO_MS);
    quiet.unref?.();
    const end = () => {
      if (c.closed) return;
      c.closed = true;
      clearTimeout(quiet);
      connections.delete(c);
      c.page?.detach(c.session);
      try {
        close();
      } catch {}
    };
    const refuse = (why) => {
      try {
        out(JSON.stringify({ k: 'refused', why }));
      } catch {}
      end();
    };

    let busy = Promise.resolve();
    const receive = (text) => {
      busy = busy.then(() => handle(text)).catch((err) => {
        log(`remote: ${err.message}`);
        refuse('bad');
      });
    };

    async function handle(text) {
      if (c.closed) return;
      if (typeof text !== 'string' || text.length > 2 * 1024 * 1024) return refuse('bad');
      const frame = JSON.parse(text);
      if (c.session) {
        const message = await c.session.unwrap(frame);
        if (message) await onMessage(message);
        return;
      }
      if (frame.k === 'pair') return pair(frame);
      if (frame.k !== 'hello') return refuse('bad');
      const device = deviceById(frame.d);
      if (!device) return refuse('unknown');
      let hello;
      try {
        hello = await wire.readHello(frame, device.key);
      } catch {
        return refuse('unknown');
      }
      c.device = device;
      const nonce = wire.randomText(32);
      const id = wire.randomText(16);
      c.session = new wire.Session({ id, role: 'computer', keys: await wire.sessionKeys(device.key, hello.nonce, nonce) });
      const key = `${device.id}|${hello.page}`;
      const existing = pages.get(key);
      const resumed = Boolean(existing && !existing.destroyed);
      c.pending = { key, page: hello.page, name: hello.name || device.name };
      out(await wire.welcomeFrame({ device: device.id, key: device.key, phoneNonce: hello.nonce, nonce, session: id, resumed, got: resumed ? existing.gotUp : 0, info: info() }));
    }

    // The phone's 'ready' (its first frame, sealed with the new keys) proves it holds the key:
    // only then is a page made or the one it had taken over by this connection.
    function ready(got) {
      const { key, page, name } = c.pending;
      let p = pages.get(key);
      if (!p || p.destroyed) {
        for (const [k, other] of pages) if (other.destroyed) pages.delete(k);
        if (pages.size >= MAX_PAGES) {
          // The one away longest makes room.
          const oldest = [...pages.values()].filter((x) => !x.session).sort((a, b) => a.lastSeen - b.lastSeen)[0];
          oldest?.destroy('replaced');
          if (oldest) pages.delete(`${oldest.device}|${oldest.pageId}`);
        }
        p = new RemotePage({ device: c.device.id, page, name, url: pageUrl });
        pages.set(key, p);
        p.once('destroyed', () => {
          if (pages.get(key) === p) pages.delete(key);
          onChange();
        });
        log(`remote: ${name} connected (${c.route})`);
      } else if (p.session && p.out) {
        // Another connection of the same page (the phone came back by another route): it moves here.
        const before = connectionOf(p);
        p.detach(p.session);
        if (before && before !== c) before.end?.();
      }
      c.page = p;
      clearTimeout(quiet);
      p.attach(c.session, out, Number(got) || 0, () => end());
      seen(c.device, c.route);
      onChange();
    }

    async function onMessage(m) {
      if (!c.page) {
        if (m.t === 'ready' && c.pending) return ready(m.got);
        return refuse('bad');
      }
      const p = c.page;
      p.lastSeen = Date.now();
      if (m.t === 'ping' || m.t === 'ack') {
        p.ack(m.got);
        if (m.t === 'ping') p.postNow({ t: 'pong', got: p.gotUp });
        return;
      }
      // Numbered messages: one already handled (sent again after a reconnect) is let go.
      if (!Number.isSafeInteger(m.q) || m.q <= p.gotUp) return;
      p.gotUp = m.q;
      if (++p.sinceAck >= 32) {
        p.sinceAck = 0;
        p.postNow({ t: 'pong', got: p.gotUp });
      }
      if (m.t === 'answer') return p.answer(String(m.id), unpack(m.v));
      if (m.t === 'send') {
        if (!REMOTE().has(m.ch)) return;
        for (const fn of registry.listeners.get(m.ch) ?? []) {
          try {
            fn(eventFor(p), ...(Array.isArray(m.a) ? unpack(m.a) : []));
          } catch (err) {
            log(`remote ${m.ch}: ${err.message}`);
          }
        }
        return;
      }
      if (m.t === 'invoke') {
        const id = m.id;
        const args = Array.isArray(m.a) ? unpack(m.a) : [];
        Promise.resolve()
          .then(() => invoke(p, String(m.ch), args))
          .then(
            (v) => p.post({ t: 'reply', id, ok: true, v: pack(v) }),
            (err) => p.post({ t: 'reply', id, ok: false, e: String(err?.message ?? err) })
          );
      }
    }

    c.end = end;
    // A pairing: the token shown here (a link or QR code, ten minutes), then the person's yes here.
    async function pair(frame) {
      const now = pairing;
      if (!now || now.expires < Date.now()) return refuse('expired');
      let asked;
      try {
        asked = await wire.readPair(frame, now.token);
      } catch {
        return refuse('expired');
      }
      // One phone per link: the token goes whatever the answer.
      if (pairing === now) pairing = null;
      onChange();
      const name = asked.name || 'A phone';
      const yes = await confirmPair(name);
      if (!yes) return refuse('declined');
      const device = { id: wire.randomText(16), name, key: wire.randomText(32), created: new Date().toISOString(), seen: '', via: route };
      devices.save([...devices.list(), device]);
      onChange();
      log(`remote: paired ${name}`);
      out(await wire.pairedFrame({ token: now.token, nonce: asked.nonce, device: { id: device.id, key: device.key }, computer: { id: info().id, name: info().name, platform: process.platform } }));
      end();
    }

    return { receive, close: end };
  }

  const connectionOf = (p) => [...connections].find((c) => c.page === p) ?? null;
  const REMOTE = () => wire.REMOTE_CHANNELS;
  const eventFor = (p) => ({ sender: p, senderFrame: { url: pageUrl }, remote: true, frameId: 0, processId: 0 });

  async function invoke(p, channel, args) {
    if (channel === 'remote:browse') return browse(p, ...args);
    if (!REMOTE().has(channel)) throw new Error('Not available from another device.');
    const handler = registry.handlers.get(channel);
    if (!handler) throw new Error(`Not available (${channel}).`);
    return handler(eventFor(p), ...args);
  }

  // The phone's picker: folders (and files when asked) of this computer, only while it asks.
  function browse(p, askId, dir) {
    const ask = p.asks.get(String(askId));
    if (!ask || ask.kind !== 'open') throw new Error('Nothing is being picked.');
    const props = Array.isArray(ask.options?.properties) ? ask.options.properties : [];
    const files = props.includes('openFile');
    const home = require('node:os').homedir();
    const start = typeof dir === 'string' && dir ? dir : typeof ask.options?.defaultPath === 'string' && ask.options.defaultPath ? ask.options.defaultPath : home;
    const where = path.resolve(start);
    let entries;
    try {
      entries = listForPicker(where, { files });
    } catch (err) {
      return { dir: where, parent: path.dirname(where) === where ? '' : path.dirname(where), entries: [], error: err.code === 'ENOENT' ? 'This folder is not there.' : 'This folder cannot be read.', roots: driveRoots(), home, sep: path.sep };
    }
    return { dir: where, parent: path.dirname(where) === where ? '' : path.dirname(where), entries, roots: driveRoots(), home, sep: path.sep };
  }

  /** What a handler asks with a dialog, for the page that asked: here, or on the phone. */
  function dialogs(sender) {
    return {
      async showMessageBox(options = {}) {
        const o = { type: options.type, title: options.title, message: String(options.message ?? ''), detail: String(options.detail ?? ''), buttons: (options.buttons ?? ['OK']).map(String), defaultId: options.defaultId ?? 0, cancelId: options.cancelId ?? (options.buttons?.length ?? 1) - 1, checkboxLabel: options.checkboxLabel ?? '' };
        const v = await sender.ask('message', o);
        const response = Number.isInteger(v?.response) && v.response >= 0 && v.response < o.buttons.length ? v.response : o.cancelId;
        return { response, checkboxChecked: Boolean(v?.checkboxChecked) };
      },
      async showOpenDialog(options = {}) {
        const o = { title: String(options.title ?? ''), properties: Array.isArray(options.properties) ? options.properties.filter((x) => typeof x === 'string') : [], defaultPath: typeof options.defaultPath === 'string' ? options.defaultPath : '' };
        const v = await sender.ask('open', o);
        const filePaths = Array.isArray(v?.paths) ? v.paths.filter((x) => typeof x === 'string' && path.isAbsolute(x)) : [];
        return { canceled: !filePaths.length, filePaths };
      },
      async showSaveDialog() {
        return { canceled: true, filePath: undefined };
      },
    };
  }

  // ---- Routes ----
  let server = null;
  /** This computer's own address: a WebSocket on 127.0.0.1:port/connect (Tailscale serves it to your devices). */
  async function listenDirect(port, { origins = [] } = {}) {
    await stopDirect();
    const { WebSocketServer } = require('ws');
    const allowed = (origin) => !origin || origins.some((o) => (o instanceof RegExp ? o.test(origin) : o === origin));
    server = new WebSocketServer({ host: '127.0.0.1', port, path: '/connect', maxPayload: 4 * 1024 * 1024, perMessageDeflate: false, verifyClient: ({ origin }) => allowed(origin) });
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    server.on('connection', (ws) => {
      const conn = connection((text) => ws.readyState === 1 && ws.send(text), () => ws.close(), { route: 'direct' });
      ws.on('message', (data, binary) => !binary && conn.receive(data.toString('utf8')));
      ws.on('close', () => conn.close());
      ws.on('error', () => conn.close());
      // Kept alive through proxies that close quiet connections.
      const ping = setInterval(() => ws.readyState === 1 && ws.ping(), 25000);
      ping.unref?.();
      ws.on('close', () => clearInterval(ping));
    });
    return server.address().port;
  }
  async function stopDirect() {
    if (!server) return;
    const s = server;
    server = null;
    for (const ws of s.clients) ws.terminate();
    await new Promise((resolve) => s.close(() => resolve()));
  }

  /** A relay frame from the page's socket: { from, m } (a phone's frame) or { from, gone }. */
  function relayIn(msg) {
    if (!msg || typeof msg.from !== 'string' || msg.from.length > 64) return;
    let c = relayConnections.get(msg.from);
    if (msg.gone) {
      c?.close();
      relayConnections.delete(msg.from);
      return;
    }
    if (typeof msg.m !== 'string') return;
    if (!c) {
      const from = msg.from;
      c = connection(
        (text) => relayOut?.({ to: from, m: text }),
        () => {
          relayConnections.delete(from);
          relayOut?.({ to: from, close: 'ended' });
        },
        { route: 'relay' }
      );
      relayConnections.set(from, c);
    }
    c.receive(msg.m);
  }
  /** The relay's socket went away (the page reloaded, the network): its phones reconnect. */
  function relayLost() {
    for (const c of relayConnections.values()) c.close();
    relayConnections.clear();
  }

  return {
    connection,
    dialogs,
    isRemote: (sender) => Boolean(sender?.remote && sender instanceof RemotePage),
    pages: () => [...pages.values()].filter((p) => !p.destroyed),
    /** Every connected phone page (for events this computer sends to all its pages). */
    broadcast(channel, ...args) {
      for (const p of pages.values()) if (!p.destroyed) p.send(channel, ...args);
    },
    startPairing() {
      pairing = { token: wire.randomText(32), expires: Date.now() + wire.PAIR_MINUTES * 60 * 1000 };
      onChange();
      return { ...pairing };
    },
    stopPairing() {
      pairing = null;
      onChange();
    },
    pairing: () => (pairing && pairing.expires > Date.now() ? { expires: pairing.expires } : null),
    /** A phone no longer allowed: its pages end now. */
    removeDevice(id) {
      devices.save(devices.list().filter((d) => d.id !== id));
      for (const p of pages.values()) if (p.device === id) p.destroy('removed');
      onChange();
    },
    /** Remote access turned off: every phone page ends; paired phones stay paired. */
    async stop() {
      pairing = null;
      for (const p of pages.values()) p.destroy('stopped');
      pages.clear();
      relayLost();
      await stopDirect();
      onChange();
    },
    listenDirect,
    stopDirect,
    directPort: () => server?.address()?.port ?? 0,
    relayIn,
    relayLost,
    onRelayOut: (fn) => (relayOut = fn),
  };
}

module.exports = { createRemoteHost, recordHandlers, RemotePage, pack, unpack, listForPicker };
