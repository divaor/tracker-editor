// Using a computer from a phone (0.66): remoteWire.js (encryption, frames, pairing links),
// electron/remoteHost.cjs (the computer) and remoteClient.js (the phone), together in memory and
// over a real WebSocket on 127.0.0.1.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import * as wire from '../app/js/remoteWire.js';
import { createRemoteClient, pairWith, refusedWords } from '../app/js/remoteClient.js';

const require = createRequire(import.meta.url);
const { createRemoteHost, recordHandlers, RemotePage } = require('../electron/remoteHost.cjs');

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('Timed out');
    await tick(10);
  }
}

test('seal and unseal: the key and the additional data must match', async () => {
  const k = await wire.helloKey(wire.randomText(32));
  const other = await wire.helloKey(wire.randomText(32));
  const s = await wire.seal(k, 'héllo ✓', 'aad');
  assert.equal(await wire.unseal(k, s, 'aad'), 'héllo ✓');
  await assert.rejects(wire.unseal(k, s, 'other'));
  await assert.rejects(wire.unseal(other, s, 'aad'));
  const bytes = wire.fromB64url(s);
  bytes[20] ^= 1;
  await assert.rejects(wire.unseal(k, wire.b64url(bytes), 'aad'));
  assert.notEqual(await wire.seal(k, 'same', 'a'), await wire.seal(k, 'same', 'a'), 'a fresh IV each time');
});

test('sessions: frames in order, long messages in parts, nothing played again or crossed over', async () => {
  const key = wire.randomText(32);
  const pn = wire.randomText(32);
  const cn = wire.randomText(32);
  const keys = await wire.sessionKeys(key, pn, cn);
  const phone = new wire.Session({ id: 'session-aaaaaaaaaaaa', role: 'phone', keys });
  const computer = new wire.Session({ id: 'session-aaaaaaaaaaaa', role: 'computer', keys });
  const [f1] = await phone.wrap({ t: 'ready' });
  const [f2] = await phone.wrap({ t: 'invoke', id: 1, ch: 'disk:read', a: ['/x'] });
  assert.deepEqual(await computer.unwrap(f1), { t: 'ready' });
  await assert.rejects(computer.unwrap(f1), /out of order/);
  assert.equal((await computer.unwrap(f2)).ch, 'disk:read');
  // A phone's frame read as the computer's own direction: refused.
  const [f3] = await phone.wrap({ t: 'x' });
  await assert.rejects(phone.unwrap(f3));
  // 700,000 characters: three parts, joined.
  const big = 'x'.repeat(700000);
  const frames = await computer.wrap({ t: 'event', ch: 'term:data', a: [big] });
  assert.equal(frames.length, 3);
  let got = null;
  for (const f of frames) got = (await phone.unwrap(f)) ?? got;
  assert.equal(got.a[0].length, 700000);
  // Another session's keys cannot read it.
  const stranger = new wire.Session({ id: 'session-aaaaaaaaaaaa', role: 'phone', keys: await wire.sessionKeys(key, wire.randomText(32), cn) });
  const [f4] = await computer.wrap({ t: 'pong' });
  await assert.rejects(stranger.unwrap(f4));
});

test('pairing links: made, read back, and anything odd refused', () => {
  const p = { host: 'host-aaaaaaaaaaaaaa', name: 'Desk', platform: 'win32', token: wire.randomText(32), direct: 'wss://desk.tail1.ts.net:8443/connect', relay: '', room: '', expires: 123 };
  const link = wire.pairingLink('https://example.test/tracker-editor/?x=1#/old', p);
  assert.match(link, /^https:\/\/example\.test\/tracker-editor\/#\/pair\/[A-Za-z0-9_-]+$/);
  assert.deepEqual(wire.readPairingLink(link), p);
  assert.deepEqual(wire.readPairingLink(link.split('#/pair/')[1]), p);
  assert.equal(wire.readPairingLink('https://x/#/pair/!!'), null);
  assert.equal(wire.cleanPairing({ ...p, direct: 'javascript:alert(1)' }), null, 'a route must be a WebSocket address');
  assert.equal(wire.cleanPairing({ ...p, token: 'short' }), null);
  assert.equal(wire.cleanPairing({ ...p, direct: '', relay: 'wss://r.example', room: '' }), null, 'a relay needs its room');
  assert.ok(wire.cleanPairing({ ...p, direct: '', relay: 'wss://r.example', room: wire.randomText(32) }));
});

test('bytes travel as { __bytes } both ways', () => {
  const packed = wire.packBytes({ a: [new Uint8Array([1, 2, 255])], b: 'x' });
  assert.deepEqual(packed, { a: [{ __bytes: 'AQL/' }], b: 'x' });
  assert.deepEqual(wire.unpackBytes(packed).a[0], new Uint8Array([1, 2, 255]));
  assert.equal(wire.deviceName('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36'), 'Chrome on Android');
});

// ---- The computer and the phone together ----

function fakeIpc() {
  const ipc = { handle() {}, on() {} };
  const registry = recordHandlers(ipc);
  return { ipc, registry };
}

function makeHost(extra = {}) {
  const { ipc, registry } = fakeIpc();
  let list = [];
  const asked = [];
  const host = createRemoteHost({
    registry,
    wire,
    devices: { list: () => list.map((d) => ({ ...d })), save: (l) => (list = l.map((d) => ({ ...d }))) },
    info: () => ({ id: 'computer-aaaaaaaaaaaa', name: 'Desk', platform: 'linux', version: '0.66.0' }),
    confirmPair: async (name) => (asked.push(name), extra.allow ?? true),
    pageUrl: 'app://editor/remote',
    ...extra,
  });
  return { host, ipc, registry, devices: () => list, asked };
}

// A socket like a browser's WebSocket, joined to host.connection in memory.
function memoryOpen(host, opens = []) {
  return (url) => {
    opens.push(url);
    const ws = { readyState: 0 };
    let conn = null;
    const fireClose = () => {
      if (ws.readyState === 3) return;
      ws.readyState = 3;
      setImmediate(() => ws.onclose?.({ code: 1000 }));
    };
    setImmediate(() => {
      conn = host.connection((text) => ws.readyState === 1 && setImmediate(() => ws.onmessage?.({ data: text })), fireClose, { route: url.includes('/room/') ? 'relay' : 'direct' });
      ws.readyState = 1;
      ws.onopen?.();
    });
    ws.send = (text) => setImmediate(() => conn?.receive(text));
    ws.close = () => {
      conn?.close();
      fireClose();
    };
    ws.drop = () => fireClose(); // the network went away without a word to the computer
    return ws;
  };
}

async function paired(h, open) {
  const { token, expires } = h.host.startPairing();
  const pairing = wire.cleanPairing({ host: 'host-aaaaaaaaaaaaaa', name: 'Desk', platform: 'linux', token, direct: 'wss://desk.example/connect', expires });
  return pairWith(pairing, { open, name: 'Test phone' });
}

test('pairing: the person allows it on the computer; the link works once', async () => {
  const h = makeHost();
  const open = memoryOpen(h.host);
  const record = await paired(h, open);
  assert.deepEqual(h.asked, ['Test phone']);
  assert.equal(h.devices().length, 1);
  assert.equal(record.device.id, h.devices()[0].id);
  assert.equal(record.device.key, h.devices()[0].key);
  assert.equal(record.computer.name, 'Desk');
  // The same link again: used.
  const again = wire.cleanPairing({ host: 'host-aaaaaaaaaaaaaa', name: 'Desk', token: wire.randomText(32), direct: 'wss://desk.example/connect' });
  await assert.rejects(pairWith(again, { open }), (err) => err.refused === 'expired');
  // Declined on the computer: nothing kept.
  const no = makeHost({ allow: false });
  await assert.rejects(paired(no, memoryOpen(no.host)), (err) => err.refused === 'declined');
  assert.equal(no.devices().length, 0);
  assert.match(refusedWords('declined'), /did not allow/);
});

test('a paired phone calls the allowed handlers as a page of its own, and nothing else', async () => {
  const h = makeHost();
  const open = memoryOpen(h.host);
  const record = await paired(h, open);
  const senders = [];
  h.ipc.handle('disk:read', (event, p) => (senders.push(event.sender), { text: `read ${p}`, bytes: Buffer.from([7, 8]), url: event.senderFrame.url }));
  h.ipc.handle('secret:get', () => 'the token');
  const got = [];
  h.ipc.on('term:input', (event, id, data) => got.push([id, data, event.sender.remote]));
  const states = [];
  const client = createRemoteClient({ record, open, onState: (s) => states.push(s.state) });
  await until(() => client.state() === 'connected');
  assert.equal(client.info().name, 'Desk');
  const r = await client.invoke('disk:read', '/home/x.txt');
  assert.equal(r.text, 'read /home/x.txt');
  assert.deepEqual(r.bytes, new Uint8Array([7, 8]));
  assert.equal(r.url, 'app://editor/remote');
  assert.ok(senders[0] instanceof RemotePage);
  assert.ok(h.host.isRemote(senders[0]));
  await assert.rejects(client.invoke('secret:get', 'github-token'), /Not available from another device/);
  client.send('term:input', 't1', 'e');
  client.send('term:input', 't1', 'c');
  client.send('term:input', 't1', 'ho');
  await until(() => got.length === 3);
  assert.deepEqual(got.map((g) => g[1]).join(''), 'echo', 'keys arrive in order');
  assert.equal(got[0][2], true);
  // Events the computer sends to that page.
  client.close();
});

test('events, questions asked on the phone, and its picker', async () => {
  const h = makeHost();
  const open = memoryOpen(h.host);
  const record = await paired(h, open);
  let page = null;
  h.ipc.handle('term:open', (event) => ((page = event.sender), { id: 'abc' }));
  h.ipc.handle('folder:pick', async (event) => h.host.dialogs(event.sender).showOpenDialog({ title: 'Pick', properties: ['openDirectory'], defaultPath: process.cwd() }));
  h.ipc.handle('project:trust', async (event) => h.host.dialogs(event.sender).showMessageBox({ message: 'Trust it?', buttons: ['No', 'Allow'], cancelId: 0 }));
  const events = [];
  const asks = [];
  const client = createRemoteClient({ record, open, onEvent: (ch, args) => events.push([ch, args]), onAsk: (a) => asks.push(a) });
  await until(() => client.state() === 'connected');
  await client.invoke('term:open', 'local', {});
  page.send('term:data', { id: 'abc', data: 'hello' });
  await until(() => events.length);
  assert.deepEqual(events[0], ['term:data', [{ id: 'abc', data: 'hello' }]]);
  // A yes/no question: shown on the phone, its button back to the handler.
  const trust = client.invoke('project:trust', '/p');
  await until(() => asks.length === 1);
  assert.equal(asks[0].kind, 'message');
  assert.equal(asks[0].options.message, 'Trust it?');
  client.answer(asks[0].id, { response: 1 });
  assert.equal((await trust).response, 1);
  // A folder to pick: listed on the phone through remote:browse while it asks, never after.
  const pick = client.invoke('folder:pick');
  await until(() => asks.length === 2);
  assert.equal(asks[1].kind, 'open');
  const listing = await client.invoke('remote:browse', asks[1].id, '');
  assert.equal(listing.dir, process.cwd());
  assert.ok(listing.entries.some((e) => e.name === 'app' && e.dir));
  assert.ok(!listing.entries.some((e) => !e.dir), 'folders only when picking a folder');
  client.answer(asks[1].id, { paths: [listing.dir] });
  assert.deepEqual((await pick).filePaths, [process.cwd()]);
  await assert.rejects(client.invoke('remote:browse', asks[1].id, ''), /Nothing is being picked/);
  client.close();
});

test('a phone that drops and comes back gets what it missed; a removed one is refused', async () => {
  const h = makeHost();
  const opens = [];
  const open = memoryOpen(h.host, opens);
  const record = await paired(h, open);
  let page = null;
  h.ipc.handle('term:open', (event) => ((page = event.sender), { id: 'abc' }));
  const events = [];
  const states = [];
  const sockets = [];
  const tracking = (url) => {
    const ws = open(url);
    sockets.push(ws);
    return ws;
  };
  const client = createRemoteClient({ record, open: tracking, onEvent: (ch, a) => events.push(a[0].data), onState: (s) => states.push(s.state) });
  await until(() => client.state() === 'connected');
  await client.invoke('term:open', 'local', {});
  // The network goes; the computer has not noticed yet. Output meanwhile is kept for the page.
  sockets.at(-1).drop();
  await until(() => client.state() !== 'connected');
  page.send('term:data', { id: 'abc', data: 'while away' });
  await until(() => client.state() === 'connected', 5000);
  await until(() => events.includes('while away'));
  assert.ok(!page.isDestroyed(), 'the same page');
  // Removed on the computer: the phone is told and stops.
  h.host.removeDevice(record.device.id);
  await until(() => client.state() === 'refused');
  assert.ok(page.isDestroyed());
  await assert.rejects(client.invoke('term:open'), /Not connected/);
  // An unknown device is refused at hello.
  const stranger = createRemoteClient({ record: { ...record, device: { id: 'nobody-aaaaaaaaaaaa', key: wire.randomText(32) } }, open });
  await until(() => stranger.state() === 'refused');
});

test('a hello played again cannot take a page over: only a phone holding the key moves it', async () => {
  const h = makeHost();
  const open = memoryOpen(h.host);
  const record = await paired(h, open);
  const client = createRemoteClient({ record, open });
  await until(() => client.state() === 'connected');
  // Someone without the key repeats a hello they saw: they get a welcome, but cannot send 'ready'.
  const hello = await wire.helloFrame({ device: record.device.id, key: record.device.key, nonce: wire.randomText(32), page: client.pageId, name: 'x' });
  const frames = [];
  const conn = h.host.connection((t) => frames.push(t), () => {}, { route: 'direct' });
  conn.receive(hello);
  await until(() => frames.length);
  assert.equal(JSON.parse(frames[0]).k, 'welcome');
  conn.receive(JSON.stringify({ s: 'whatever', c: 1, f: 'AAAA' }));
  await until(() => frames.length === 2);
  assert.equal(JSON.parse(frames[1]).k, 'refused');
  assert.equal(h.host.pages().length, 1);
  assert.ok(h.host.pages()[0].session, 'the real phone keeps the page');
  client.close();
});

test('the direct route: a real WebSocket on 127.0.0.1, origins checked', async () => {
  const h = makeHost();
  h.ipc.handle('disk:stat', () => ({ size: 3 }));
  const port = await h.host.listenDirect(0, { origins: ['https://example.test'] });
  try {
    const url = `ws://127.0.0.1:${port}/connect`;
    // A browser on another site: refused at the handshake.
    const refused = await new Promise((resolve) => {
      const ws = new WebSocket(url, { headers: { origin: 'https://evil.test' } });
      ws.onopen = () => resolve(false);
      ws.onerror = () => resolve(true);
    });
    assert.ok(refused);
    const open = (u) => new WebSocket(u);
    const { token, expires } = h.host.startPairing();
    const record = await pairWith(wire.cleanPairing({ host: 'host-aaaaaaaaaaaaaa', name: 'Desk', token, direct: url, expires }), { open, name: 'Phone' });
    const client = createRemoteClient({ record, open });
    await until(() => client.state() === 'connected');
    assert.equal(client.route(), 'direct');
    assert.deepEqual(await client.invoke('disk:stat', '/x'), { size: 3 });
    client.close();
  } finally {
    await h.host.stop();
  }
});

test('the relay route: frames through the page here, tagged by the relay with the phone they are from', async () => {
  const h = makeHost();
  h.ipc.handle('disk:stat', () => ({ size: 5 }));
  // The relay: a phone's socket in the room; what it sends goes to the host as { from, m }.
  const phones = new Map();
  h.host.onRelayOut(({ to, m, close }) => {
    const ws = phones.get(to);
    if (!ws) return;
    if (close) return ws.close();
    setImmediate(() => ws.onmessage?.({ data: m }));
  });
  let n = 0;
  const open = (url) => {
    assert.match(url, /\/room\/[A-Za-z0-9_-]+\?side=client$/);
    const id = `c${++n}`;
    const ws = { readyState: 0 };
    phones.set(id, ws);
    setImmediate(() => {
      ws.readyState = 1;
      ws.onopen?.();
    });
    ws.send = (text) => setImmediate(() => h.host.relayIn({ from: id, m: text }));
    ws.close = () => {
      if (ws.readyState === 3) return;
      ws.readyState = 3;
      h.host.relayIn({ from: id, gone: true });
      setImmediate(() => ws.onclose?.({ code: 1000 }));
    };
    return ws;
  };
  const room = wire.randomText(32);
  const { token, expires } = h.host.startPairing();
  const record = await pairWith(wire.cleanPairing({ host: 'host-aaaaaaaaaaaaaa', name: 'Desk', token, relay: 'wss://relay.example', room, expires }), { open, name: 'Phone' });
  assert.equal(record.via, 'relay');
  const client = createRemoteClient({ record, open });
  await until(() => client.state() === 'connected');
  assert.equal(client.route(), 'relay');
  assert.deepEqual(await client.invoke('disk:stat', '/x'), { size: 5 });
  client.close();
});
