// Tinta's relay (0.66): lets a phone reach a computer's Tinta when the two cannot reach each other
// (no Tailscale, a network that allows only ordinary HTTPS). It passes frames between them and
// cannot read them: they are encrypted end to end with a key only the computer and the phone
// hold (app/js/remoteWire.js). Deployed on your own Cloudflare account (.github/workflows/relay.yml).
//
//   POST /claim {key}              the first Tinta to claim it owns it (only a hash of the key is kept)
//   GET  /room/<id>?side=host      the computer, its key as the WebSocket protocol "key.<key>"
//   GET  /room/<id>?side=client    a phone; the room must have its computer
//
// One Durable Object per room. To the computer, each phone's frames come as { from, m } and its
// going as { from, gone }; it answers { to, m } or { to, close }. Sockets sleep between messages
// (WebSocket hibernation), so a connection that is quiet costs nothing.

const ROOM = /^\/room\/([A-Za-z0-9_-]{43,64})$/;
const KEY = /^[A-Za-z0-9_-]{43,64}$/;
const MAX_CLIENTS = 8;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });

async function sha256(text) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The key a computer gives as its WebSocket protocol ("tinta-relay, key.<key>"). */
export function keyFromProtocols(header) {
  for (const p of String(header ?? '').split(',').map((s) => s.trim())) if (p.startsWith('key.') && KEY.test(p.slice(4))) return p.slice(4);
  return '';
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type' } });
    if (url.pathname === '/') return new Response('Tinta relay. It passes encrypted frames between your computer and your phone.\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const owner = env.OWNER.get(env.OWNER.idFromName('owner'));
    if (url.pathname === '/claim' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      if (!KEY.test(body?.key ?? '')) return json({ ok: false, error: 'A key is needed.' }, 400);
      const res = await owner.fetch('https://owner/claim', { method: 'POST', body: await sha256(body.key) });
      return json(await res.json(), res.status);
    }
    const m = ROOM.exec(url.pathname);
    if (!m) return json({ ok: false, error: 'Not found' }, 404);
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json({ ok: false, error: 'Expected a WebSocket' }, 426);
    const side = url.searchParams.get('side');
    if (side !== 'host' && side !== 'client') return json({ ok: false, error: 'Which side?' }, 400);
    if (side === 'host') {
      const key = keyFromProtocols(request.headers.get('sec-websocket-protocol'));
      const res = key ? await owner.fetch('https://owner/check', { method: 'POST', body: await sha256(key) }) : null;
      if (!res?.ok) return json({ ok: false, error: 'Not this relay’s owner' }, 403);
    }
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(request);
  },
};

/** Who owns this relay: the hash of the first key claimed. */
export class Owner {
  constructor(state) {
    this.state = state;
  }
  async fetch(request) {
    const url = new URL(request.url);
    const hash = await request.text();
    if (!/^[0-9a-f]{64}$/.test(hash)) return json({ ok: false }, 400);
    const known = await this.state.storage.get('hash');
    if (url.pathname === '/claim') {
      if (!known) {
        await this.state.storage.put('hash', hash);
        return json({ ok: true, claimed: true });
      }
      return known === hash ? json({ ok: true, claimed: false }) : json({ ok: false, error: 'This relay belongs to another Tinta.' }, 403);
    }
    return known && known === hash ? json({ ok: true }) : json({ ok: false }, 403);
  }
}

/** One room: a computer and the phones using it. */
export class Room {
  constructor(state) {
    this.state = state;
    // The computer's keep-alive is answered here without waking the room.
    try {
      this.state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    } catch {}
  }

  async fetch(request) {
    const url = new URL(request.url);
    const side = url.searchParams.get('side');
    const [client, server] = Object.values(new WebSocketPair());
    const headers = {};
    if (side === 'host') {
      // A new connection from the computer takes the room over (the old one was lost).
      for (const ws of this.state.getWebSockets('host')) ws.close(4000, 'replaced');
      this.state.acceptWebSocket(server, ['host']);
      server.serializeAttachment({ side: 'host' });
      headers['sec-websocket-protocol'] = 'tinta-relay';
    } else {
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      this.state.acceptWebSocket(server, ['client', `c:${id}`]);
      server.serializeAttachment({ side: 'client', id });
      if (!this.state.getWebSockets('host').length) server.close(4404, 'not-connected');
      else if (this.state.getWebSockets('client').length > MAX_CLIENTS) server.close(4429, 'too-many');
    }
    return new Response(null, { status: 101, webSocket: client, headers });
  }

  webSocketMessage(ws, message) {
    if (typeof message !== 'string') return;
    const a = ws.deserializeAttachment() ?? {};
    if (a.side === 'client') {
      for (const host of this.state.getWebSockets('host')) host.send(JSON.stringify({ from: a.id, m: message }));
      return;
    }
    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    if (typeof msg?.to !== 'string') return;
    for (const c of this.state.getWebSockets(`c:${msg.to}`)) {
      if (msg.close) c.close(4001, String(msg.close).slice(0, 60));
      else if (typeof msg.m === 'string') c.send(msg.m);
    }
  }

  webSocketClose(ws) {
    this.gone(ws);
  }

  webSocketError(ws) {
    this.gone(ws);
  }

  gone(ws) {
    const a = ws.deserializeAttachment() ?? {};
    if (a.side === 'client') {
      for (const host of this.state.getWebSockets('host')) host.send(JSON.stringify({ from: a.id, gone: true }));
    } else if (a.side === 'host' && !this.state.getWebSockets('host').some((h) => h !== ws)) {
      // The computer went: its phones are told, and reconnect when it is back.
      for (const c of this.state.getWebSockets('client')) c.close(4404, 'not-connected');
    }
  }
}
