// Using this computer from a phone (0.66): the relay's socket, held by this computer's window
// (the desktop app) so it goes through Chromium's network (the system's proxy and certificates).
// It carries ciphertext only: each phone's frame comes as { from, m } and goes to the main process
// (remoteHost.cjs relayIn); what the main process sends a phone comes back here (onRelayOut).
// The relay knows this Tinta by its key, sent as the WebSocket protocol "key.<key>".

const PING_MS = 30000; // answered by the relay itself ("pong"), without waking it
const QUIET_MS = 75000;

let ws = null;
let config = null;
let timer = null;
let pinger = null;
let attempt = 0;
let started = false;
let heard = 0;

const rh = () => window.desktop?.remoteHost;
const backoff = () => Math.min(60000, 2000 * 2 ** Math.min(attempt, 5));

function closeSocket(problem = '') {
  clearInterval(pinger);
  const old = ws;
  ws = null;
  try {
    old?.close();
  } catch {}
  if (old) rh()?.relayState(false, problem);
}

async function connect() {
  clearTimeout(timer);
  const next = await rh()
    ?.relayConfig()
    .catch(() => null);
  // Turned off, no relay, or not claimed: nothing to hold.
  if (!next) {
    config = null;
    closeSocket();
    return;
  }
  if (ws && config && next.url === config.url && next.key === config.key) return;
  closeSocket();
  config = next;
  let socket;
  try {
    socket = new WebSocket(next.url, ['tinta-relay', `key.${next.key}`]);
  } catch (err) {
    rh()?.relayState(false, err.message);
    return void (timer = setTimeout(connect, backoff()));
  }
  ws = socket;
  socket.onopen = () => {
    if (ws !== socket) return;
    attempt = 0;
    heard = Date.now();
    rh()?.relayState(true, '');
    clearInterval(pinger);
    pinger = setInterval(() => {
      if (Date.now() - heard > QUIET_MS) return closeSocket('The relay stopped answering.');
      if (socket.readyState === 1) socket.send('ping');
    }, PING_MS);
  };
  socket.onmessage = (e) => {
    heard = Date.now();
    if (typeof e.data !== 'string' || e.data === 'pong') return;
    try {
      rh()?.relayIn(JSON.parse(e.data));
    } catch {}
  };
  socket.onclose = (e) => {
    if (ws !== socket) return;
    ws = null;
    clearInterval(pinger);
    attempt++;
    rh()?.relayState(false, e.code === 4000 ? 'Another window of Tinta took the relay over.' : e.code === 1006 ? 'The relay cannot be reached from here.' : e.reason || '');
    if (started && e.code !== 4000) timer = setTimeout(connect, backoff());
  };
}

/** Starts holding the relay's socket when Settings say so; looks again on every change. */
export function startRelay() {
  if (started || !rh()) return;
  started = true;
  rh().onRelayOut((msg) => {
    if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
  });
  rh().onChanged(() => connect());
  connect();
  // Back from sleep or a network change: try at once.
  window.addEventListener('online', () => {
    attempt = 0;
    if (!ws) connect();
  });
}
