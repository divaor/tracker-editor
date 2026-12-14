// Tinta's relay (relay/worker.js) and Tailscale on the computer (electron/tailscale.cjs): what can
// be checked without Cloudflare's runtime or Tailscale itself. The real-app check runs the relay
// in wrangler's local runtime.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import worker, { keyFromProtocols, Owner, Room } from '../relay/worker.js';

const require = createRequire(import.meta.url);
const { createTailscale, findTailscale, readStatus, servesTinta, serveProblem } = require('../electron/tailscale.cjs');

const KEY = 'k'.repeat(43);

function memoryStorage() {
  const m = new Map();
  return { get: async (k) => m.get(k), put: async (k, v) => void m.set(k, v) };
}

test('the relay: only the first key claims it; the computer gives its key as the WebSocket protocol', async () => {
  assert.equal(keyFromProtocols(`tinta-relay, key.${KEY}`), KEY);
  assert.equal(keyFromProtocols('tinta-relay'), '');
  assert.equal(keyFromProtocols('key.short'), '');
  const owner = new Owner({ storage: memoryStorage() });
  const hash = (c) => c.repeat(64);
  const call = async (path, h) => {
    const res = await owner.fetch(new Request(`https://owner${path}`, { method: 'POST', body: h }));
    return { status: res.status, body: await res.json() };
  };
  assert.equal((await call('/check', hash('a'))).status, 403, 'nobody owns it yet');
  assert.deepEqual((await call('/claim', hash('a'))).body, { ok: true, claimed: true });
  assert.deepEqual((await call('/claim', hash('a'))).body, { ok: true, claimed: false }, 'the same key again is fine');
  assert.equal((await call('/claim', hash('b'))).status, 403, 'another key is refused');
  assert.equal((await call('/check', hash('a'))).status, 200);
  assert.equal((await call('/check', hash('b'))).status, 403);
  assert.equal((await call('/check', 'not a hash')).status, 400);
});

test('the relay: addresses it answers, and a computer without the key is turned away', async () => {
  const stubs = [];
  const ns = (name) => ({ idFromName: (n) => n, get: (id) => ({ fetch: async (req) => (stubs.push([name, id, new URL(typeof req === 'string' ? req : req.url).pathname]), name === 'OWNER' ? new Response(JSON.stringify({ ok: false }), { status: 403 }) : new Response('room')) }) });
  const env = { OWNER: ns('OWNER'), ROOMS: ns('ROOMS') };
  const get = (path, headers = {}) => worker.fetch(new Request(`https://relay.example${path}`, { headers }), env);
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/nothing')).status, 404);
  const room = `/room/${'r'.repeat(43)}`;
  assert.equal((await get(`${room}?side=client`)).status, 426, 'a WebSocket only');
  assert.equal((await get(`${room}?side=other`, { upgrade: 'websocket' })).status, 400);
  assert.equal((await get(`${room}?side=host`, { upgrade: 'websocket' })).status, 403, 'no key');
  assert.equal((await get(`${room}?side=host`, { upgrade: 'websocket', 'sec-websocket-protocol': `tinta-relay, key.${KEY}` })).status, 403, 'a key the owner does not know');
  assert.equal(await (await get(`${room}?side=client`, { upgrade: 'websocket' })).text(), 'room', 'a phone goes to the room');
  assert.deepEqual(stubs.at(-1), ['ROOMS', 'r'.repeat(43), room]);
  const claim = await worker.fetch(new Request('https://relay.example/claim', { method: 'POST', body: JSON.stringify({ key: 'x' }) }), env);
  assert.equal(claim.status, 400);
});

test('a room passes each phone’s frames to the computer, tagged, and the answers back to that phone', () => {
  const sockets = [];
  const state = {
    getWebSockets: (tag) => sockets.filter((s) => !s.closed && (!tag || s.tags.includes(tag))),
  };
  const room = new Room(state);
  const sock = (tags, attachment) => {
    const s = { tags, sent: [], closed: null, send: (m) => s.sent.push(m), close: (code, why) => (s.closed = { code, why }), deserializeAttachment: () => attachment };
    sockets.push(s);
    return s;
  };
  const host = sock(['host'], { side: 'host' });
  const a = sock(['client', 'c:a'], { side: 'client', id: 'a' });
  const b = sock(['client', 'c:b'], { side: 'client', id: 'b' });
  room.webSocketMessage(a, 'frame-from-a');
  assert.deepEqual(host.sent.map(JSON.parse), [{ from: 'a', m: 'frame-from-a' }]);
  room.webSocketMessage(host, JSON.stringify({ to: 'b', m: 'for-b' }));
  assert.deepEqual(b.sent, ['for-b']);
  assert.deepEqual(a.sent, []);
  room.webSocketMessage(host, 'ping');
  room.webSocketMessage(host, JSON.stringify({ to: 'a', close: 'ended' }));
  assert.equal(a.closed.code, 4001);
  // A phone goes: the computer is told; the computer goes: its phones are told.
  b.closed = { code: 1000 };
  room.webSocketClose(b);
  assert.deepEqual(JSON.parse(host.sent.at(-1)), { from: 'b', gone: true });
  const c = sock(['client', 'c:c'], { side: 'client', id: 'c' });
  host.closed = { code: 1000 };
  room.webSocketClose(host);
  assert.deepEqual(c.closed, { code: 4404, why: 'not-connected' });
});

test('Tailscale: found where it installs or on PATH, its state read, Tinta’s serve recognized', async () => {
  assert.equal(findTailscale({ platform: 'linux', exists: (p) => p === '/usr/bin/tailscale' }), '/usr/bin/tailscale');
  assert.equal(findTailscale({ platform: 'linux', exists: (p) => p === '/opt/x/tailscale', envPath: '/opt/x:/bin' }), '/opt/x/tailscale');
  assert.equal(findTailscale({ platform: 'linux', exists: () => false, envPath: '/bin' }), '');
  assert.deepEqual(readStatus(JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'desk.tail1234.ts.net.' } })), { running: true, name: 'desk.tail1234.ts.net', problem: '' });
  assert.match(readStatus(JSON.stringify({ BackendState: 'NeedsLogin' })).problem, /not signed in/);
  assert.match(readStatus(JSON.stringify({ BackendState: 'Running', Self: {} })).problem, /MagicDNS/);
  const served = { Web: { 'desk.tail1234.ts.net:8443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:47390' } } } } };
  assert.equal(servesTinta(JSON.stringify(served), { port: 47390 }), true);
  assert.equal(servesTinta(JSON.stringify(served), { port: 1 }), false);
  assert.equal(servesTinta('{}', { port: 47390 }), false);
  assert.match(serveProblem('error: HTTPS is not enabled for your tailnet'), /admin console/);
  // The commands it runs: fixed words and Tinta's own port.
  const ran = [];
  const ts = createTailscale({
    find: () => '/usr/bin/tailscale',
    run: async (args) => {
      ran.push(args);
      if (args[0] === 'status') return { code: 0, stdout: JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'desk.tail1234.ts.net.' } }), stderr: '' };
      if (args[0] === 'serve' && args[1] === 'status') return { code: 0, stdout: JSON.stringify(served), stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    },
  });
  const st = await ts.state(47390);
  assert.equal(st.served, true);
  assert.equal(st.url, 'wss://desk.tail1234.ts.net:8443/connect');
  await ts.serve(47390);
  await ts.unserve();
  assert.deepEqual(ran.slice(-2), [
    ['serve', '--bg', '--https=8443', 'http://127.0.0.1:47390'],
    ['serve', '--https=8443', 'off'],
  ]);
});
