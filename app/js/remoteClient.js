// Using a computer from a phone (0.66): the phone's side of the connection (remoteApp.js puts it
// behind `window.desktop`). Pure apart from the socket it is given (`open(url)`: an object like a
// browser WebSocket), so the tests drive it against electron/remoteHost.cjs in memory.
//
// It tries the computer's own address first (Tailscale), then the relay; it says hello with the
// device key, waits for the welcome, sends 'ready' sealed with the session's keys, then calls the
// computer's handlers (`invoke`), sends messages (`send`, in order), takes its events and
// questions. A dropped connection comes back by itself; the computer keeps the page meanwhile
// (`resumed`), so answers and events missed are delivered then.
import { deviceName, helloFrame, pairFrame, randomText, readPaired, readWelcome, Session, sessionKeys, unpackBytes, packBytes } from './remoteWire.js';

const OPEN_MS = 12000; // a route that does not answer this long is given up for the other
const PING_MS = 20000;
const QUIET_MS = 50000; // nothing heard this long: the connection is taken for lost
const WAIT_MS = 60000; // a call made while not connected waits this long

const routesOf = (computer) => [
  computer.direct && { route: 'direct', url: computer.direct },
  computer.relay && computer.room && { route: 'relay', url: `${computer.relay.replace(/\/+$/, '')}/room/${computer.room}?side=client` },
].filter(Boolean);

/** Why a computer refused, for the person. */
export function refusedWords(why, name = 'the computer') {
  return {
    unknown: `${name} does not know this device any more. Pair it again from ${name}: Settings → Use this computer from your phone.`,
    expired: 'This pairing link has expired or was used already. Show a new one on the computer.',
    declined: 'The computer did not allow it.',
    removed: `${name} removed this device. Pair it again to use it.`,
    stopped: `Using ${name} from other devices was turned off there.`,
    'not-connected': `${name} is not connected to the relay: is Tinta running there, with “Use this computer from your phone” on?`,
    bad: 'The connection was refused.',
  }[why] ?? `The connection was refused (${why}).`;
}

/** One socket: resolves with it once open, rejects when it fails or takes too long. */
function openSocket(open, url) {
  return new Promise((resolve, reject) => {
    let ws;
    try {
      ws = open(url);
    } catch (err) {
      return reject(err);
    }
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {}
      reject(new Error('No answer'));
    }, OPEN_MS);
    ws.onopen = () => {
      clearTimeout(timer);
      resolve(ws);
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error('Could not connect'));
    };
    ws.onclose = (e) => {
      clearTimeout(timer);
      reject(Object.assign(new Error(e?.reason || 'Closed'), { code: e?.code }));
    };
  });
}

/** The next frame on a socket, or a refusal. */
function nextFrame(ws, ms = OPEN_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('No answer')), ms);
    ws.onmessage = (e) => {
      clearTimeout(timer);
      let f;
      try {
        f = JSON.parse(typeof e.data === 'string' ? e.data : '');
      } catch {
        return reject(new Error('A bad answer'));
      }
      if (f.k === 'refused') return reject(Object.assign(new Error(f.why), { refused: f.why }));
      resolve(f);
    };
    ws.onclose = (e) => {
      clearTimeout(timer);
      reject(Object.assign(new Error(e?.reason || 'Closed'), { code: e?.code, refused: e?.code === 4404 ? 'not-connected' : undefined }));
    };
  });
}

/**
 * Pairs with a computer from a pairing link's contents (readPairingLink): the computer asks the
 * person there; resolves with the record to keep ({ device, computer }), or throws (`refused`).
 */
export async function pairWith(pairing, { open, name = deviceName() }) {
  let last = null;
  for (const { route, url } of routesOf(pairing)) {
    let ws;
    try {
      ws = await openSocket(open, url);
    } catch (err) {
      last = err;
      continue;
    }
    const nonce = randomText(32);
    try {
      ws.send(await pairFrame({ token: pairing.token, name, nonce }));
      // The person answers on the computer: give them time.
      const frame = await nextFrame(ws, 3 * 60 * 1000);
      if (frame.k !== 'paired') throw new Error('A bad answer');
      const body = await readPaired(frame, { token: pairing.token, nonce });
      return {
        device: { id: body.device.id, key: body.device.key },
        computer: { id: body.computer.id, name: body.computer.name || pairing.name, platform: body.computer.platform || pairing.platform, direct: pairing.direct, relay: pairing.relay, room: pairing.room },
        paired: new Date().toISOString(),
        via: route,
      };
    } finally {
      try {
        ws.close();
      } catch {}
    }
  }
  throw last ?? new Error('Nothing to connect to');
}

/**
 * The connection to a paired computer. `record` is what pairWith gave; `open(url)` a WebSocket;
 * `onState({ state, route, why, info })`: 'connecting' | 'connected' | 'away' | 'refused' |
 * 'reset' (the computer no longer had this page: the page should start again);
 * `onEvent(channel, args)`; `onAsk({ id, kind, options })` and `onUnask(id)`.
 */
export function createRemoteClient({ record, open, pageId = randomText(12), name = deviceName(), onState = () => {}, onEvent = () => {}, onAsk = () => {}, log = () => {} }) {
  const routes = routesOf(record.computer);
  let ws = null;
  let session = null;
  let state = 'connecting';
  let info = {};
  let route = '';
  let wasConnected = false;
  let closed = false;
  let attempt = 0;
  let pingTimer = null;
  let heard = Date.now();
  let nextId = 1;
  const calls = new Map(); // id → { resolve, reject, timer }
  // Messages for the computer, numbered (q) and kept until it says it has them, so a message
  // sent as the network went away goes again when it comes back.
  let q = 0;
  const outLog = []; // [{ q, message }]
  let lastQ = 0; // the last numbered message from the computer handled
  let sinceAck = 0;
  const preferred = { i: 0 };

  const setState = (s, extra = {}) => {
    state = s;
    onState({ state: s, route, info, ...extra });
  };

  /** A numbered message: kept until acknowledged, sent now when connected. */
  function post(message) {
    const numbered = { ...message, q: ++q };
    outLog.push({ q: numbered.q, message: numbered });
    return sendNow(numbered);
  }

  /** Sent on this connection only (control messages, and the log again after a reconnect). */
  async function sendNow(message) {
    if (!session || !ws) return;
    const s = session;
    const socket = ws;
    const frames = await s.wrap(message);
    if (session === s && ws === socket) for (const f of frames) socket.send(f);
  }

  function acked(got) {
    if (!Number.isSafeInteger(got)) return;
    let i = 0;
    while (i < outLog.length && outLog[i].q <= got) i++;
    if (i) outLog.splice(0, i);
  }

  async function connectOnce() {
    let lastErr = null;
    // The route that worked last first.
    const order = routes.map((_, i) => routes[(i + preferred.i) % routes.length]);
    for (const r of order) {
      let socket;
      try {
        socket = await openSocket(open, r.url);
      } catch (err) {
        lastErr = err;
        log(`remote: ${r.route} did not open (${err.message})`);
        continue;
      }
      try {
        const nonce = randomText(32);
        socket.send(await helloFrame({ device: record.device.id, key: record.device.key, nonce, page: pageId, name }));
        const frame = await nextFrame(socket);
        if (frame.k !== 'welcome') throw new Error('A bad answer');
        const welcome = await readWelcome(frame, { device: record.device.id, key: record.device.key, phoneNonce: nonce });
        const s = new Session({ id: welcome.session, role: 'phone', keys: await sessionKeys(record.device.key, nonce, welcome.nonce) });
        return { socket, session: s, welcome, route: r.route, index: routes.indexOf(r) };
      } catch (err) {
        try {
          socket.close();
        } catch {}
        if (err.refused && err.refused !== 'not-connected') throw err;
        lastErr = err;
      }
    }
    throw lastErr ?? new Error('Nothing to connect to');
  }

  let connecting = false;
  async function connect() {
    if (closed || connecting || ws) return;
    connecting = true;
    try {
      await connectNow();
    } finally {
      connecting = false;
    }
  }

  async function connectNow() {
    setState('connecting');
    let got;
    try {
      got = await connectOnce();
    } catch (err) {
      if (err.refused && err.refused !== 'not-connected') {
        closed = true;
        failAll(refusedWords(err.refused, record.computer.name));
        return setState('refused', { why: err.refused });
      }
      attempt++;
      setState('away', { why: err.refused ?? '', retryIn: backoff() });
      return void setTimeout(connect, backoff());
    }
    attempt = 0;
    preferred.i = got.index;
    route = got.route;
    info = got.welcome.info ?? {};
    // The computer had forgotten this page (restarted, or away too long): what this page holds of it is gone.
    if (wasConnected && !got.welcome.resumed) {
      try {
        got.socket.close();
      } catch {}
      closed = true;
      failAll('The connection to the computer started over.');
      return setState('reset');
    }
    ws = got.socket;
    session = got.session;
    heard = Date.now();
    ws.onmessage = (e) => receive(e.data);
    ws.onclose = () => lost();
    ws.onerror = () => {};
    const first = await session.wrap({ t: 'ready', got: lastQ });
    for (const f of first) ws.send(f);
    wasConnected = true;
    setState('connected');
    // What the computer did not get yet goes again (all of it on a first connection).
    acked(got.welcome.resumed ? got.welcome.got : 0);
    for (const { message } of outLog) sendNow(message);
    clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (Date.now() - heard > QUIET_MS) return void ws?.close();
      sendNow({ t: 'ping', got: lastQ });
    }, PING_MS);
  }

  const backoff = () => Math.min(30000, 1000 * 2 ** Math.min(attempt, 5));

  function lost() {
    if (!ws) return;
    ws = null;
    session = null;
    clearInterval(pingTimer);
    if (closed) return;
    setState('away', { retryIn: 1000 });
    setTimeout(connect, 1000);
  }

  let reading = Promise.resolve();
  function receive(text) {
    const s = session;
    reading = reading
      .then(async () => {
        if (!s || s !== session) return;
        const f = JSON.parse(text);
        if (f.k === 'refused') {
          closed = true;
          failAll(refusedWords(f.why, record.computer.name));
          setState('refused', { why: f.why });
          return ws?.close();
        }
        const m = await s.unwrap(f);
        heard = Date.now();
        if (m) handle(m);
      })
      .catch((err) => {
        log(`remote: ${err.message}`);
        ws?.close();
      });
  }

  function handle(m) {
    if (m.t === 'pong') return acked(m.got);
    if (Number.isSafeInteger(m.q)) {
      // Sent again after a reconnect and handled already.
      if (m.q <= lastQ) return;
      lastQ = m.q;
      if (++sinceAck >= 32) {
        sinceAck = 0;
        sendNow({ t: 'ack', got: lastQ });
      }
    }
    if (m.t === 'reply') {
      const call = calls.get(m.id);
      if (!call) return;
      calls.delete(m.id);
      clearTimeout(call.timer);
      if (m.ok) call.resolve(unpackBytes(m.v));
      else call.reject(new Error(m.e));
    } else if (m.t === 'event') onEvent(m.ch, unpackBytes(Array.isArray(m.a) ? m.a : []));
    else if (m.t === 'ask') onAsk({ id: m.id, kind: m.kind, options: unpackBytes(m.o ?? {}) });
    else if (m.t === 'bye') {
      closed = true;
      failAll(refusedWords(m.why, record.computer.name));
      setState(m.why === 'away' || m.why === 'too-much-missed' || m.why === 'replaced' ? 'reset' : 'refused', { why: m.why });
      ws?.close();
    }
  }

  function failAll(message) {
    for (const [id, call] of calls) {
      clearTimeout(call.timer);
      call.reject(new Error(message));
      calls.delete(id);
    }
    outLog.length = 0;
  }

  connect();

  return {
    /** A handler of the computer's main process (ipcRenderer.invoke there). */
    invoke(channel, ...args) {
      if (closed) return Promise.reject(new Error(state === 'reset' ? 'The connection to the computer started over: reload.' : `Not connected to ${record.computer.name}.`));
      const id = nextId++;
      return new Promise((resolve, reject) => {
        // Waits while not connected; once sent, the computer answers whenever it can (a picker, a question).
        const timer = setTimeout(() => {
          if (state === 'connected') return;
          calls.delete(id);
          reject(new Error(`${record.computer.name} cannot be reached right now.`));
        }, WAIT_MS);
        calls.set(id, { resolve, reject, timer });
        post({ t: 'invoke', id, ch: channel, a: packBytes(args) });
      });
    },
    /** A message with no answer, in the order sent (keys for a terminal). */
    send(channel, ...args) {
      if (!closed) post({ t: 'send', ch: channel, a: packBytes(args) });
    },
    /** The answer to a question the computer asked (onAsk). */
    answer(id, value) {
      if (!closed) post({ t: 'answer', id, v: packBytes(value) });
    },
    /** Ends the connection (the page goes, or the person went back to this device). */
    close() {
      closed = true;
      clearInterval(pingTimer);
      failAll('Disconnected.');
      try {
        ws?.close();
      } catch {}
    },
    /** Tries again at once (after "away"). */
    retry() {
      if (!closed && !ws) connect();
    },
    state: () => state,
    route: () => route,
    info: () => info,
    pageId,
  };
}
