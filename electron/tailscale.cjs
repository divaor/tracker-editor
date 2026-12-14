// Tailscale on this computer (0.66), for using it from a phone: whether its command is here, this
// computer's name in your tailnet, and `tailscale serve`, which gives Tinta's local address
// (127.0.0.1) an HTTPS address only your own devices reach. Only `status --json`, `serve status
// --json` and `serve` with fixed arguments run; the port is Tinta's own number.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

/** The HTTPS port Tinta asks Tailscale to serve on (8443 leaves 443 to the person's own use). */
const SERVE_PORT = 8443;

const PLACES = {
  win32: [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe')],
  darwin: ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale'],
  linux: ['/usr/bin/tailscale', '/usr/local/bin/tailscale', '/usr/sbin/tailscale', '/snap/bin/tailscale'],
};

/** Tailscale's command: where it installs, else on PATH. '' when it is not here. */
function findTailscale({ platform = process.platform, exists = fs.existsSync, envPath = process.env.PATH ?? '' } = {}) {
  for (const p of PLACES[platform] ?? []) if (exists(p)) return p;
  const name = platform === 'win32' ? 'tailscale.exe' : 'tailscale';
  const paths = platform === 'win32' ? path.win32 : path.posix;
  for (const dir of envPath.split(platform === 'win32' ? ';' : ':').filter(Boolean)) {
    const p = paths.join(dir, name);
    if (exists(p)) return p;
  }
  return '';
}

function runner(file) {
  return (args) =>
    new Promise((resolve) => {
      execFile(file, args, { timeout: 20000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), failed: err && typeof err.code !== 'number' ? err.message : '' }));
    });
}

/** What `status --json` says: { running, name (this computer's DNS name), problem }. */
function readStatus(json) {
  let s;
  try {
    s = JSON.parse(json);
  } catch {
    return { running: false, name: '', problem: 'Tailscale did not answer.' };
  }
  const state = String(s.BackendState ?? '');
  const name = String(s.Self?.DNSName ?? '').replace(/\.$/, '');
  if (state === 'NeedsLogin') return { running: false, name, problem: 'Tailscale is not signed in on this computer: open Tailscale and sign in.' };
  if (state === 'Stopped') return { running: false, name, problem: 'Tailscale is turned off on this computer: open Tailscale and connect.' };
  if (state !== 'Running') return { running: false, name, problem: `Tailscale is not connected (${state || 'unknown'}).` };
  if (!name) return { running: false, name, problem: 'This computer has no name in your tailnet yet: turn on MagicDNS in Tailscale’s admin console (DNS).' };
  return { running: true, name, problem: '' };
}

/** Whether `serve status --json` serves HTTPS on `httpsPort` to 127.0.0.1:`port`. */
function servesTinta(json, { port, httpsPort = SERVE_PORT }) {
  let s;
  try {
    s = JSON.parse(json || '{}');
  } catch {
    return false;
  }
  for (const [host, web] of Object.entries(s.Web ?? {})) {
    if (!host.endsWith(`:${httpsPort}`)) continue;
    for (const h of Object.values(web?.Handlers ?? {})) if (typeof h?.Proxy === 'string' && new RegExp(`^(https?://)?(127\\.0\\.0\\.1|localhost):${port}/?$`).test(h.Proxy)) return true;
  }
  return false;
}

/** Tailscale's refusal in the person's words. */
function serveProblem(text) {
  const t = String(text ?? '');
  if (/HTTPS.*(not enabled|disabled)|enable HTTPS|https certificates/i.test(t)) return 'HTTPS certificates are off in your tailnet: turn them on in Tailscale’s admin console (DNS → HTTPS Certificates), then try again.';
  if (/access denied|permission|operator|must be root|run as/i.test(t)) return process.platform === 'linux' ? 'Tailscale needs you to be its operator: run “sudo tailscale set --operator=$USER” once, then try again.' : 'Tailscale refused: open Tailscale on this computer and try again.';
  if (/serve.*(not available|not allowed)|feature/i.test(t)) return 'Your tailnet does not allow Tailscale Serve (its access rules).';
  return (t.split('\n').find((l) => l.trim()) ?? 'Tailscale refused.').trim().slice(0, 300);
}

function createTailscale({ find = findTailscale, run = null } = {}) {
  const file = () => find();
  const exec = (args) => (run ?? runner(file()))(args);
  return {
    SERVE_PORT,
    /** { installed, running, name, served, url, problem, command } for Settings. */
    async state(port) {
      const f = file();
      const command = `tailscale serve --bg --https=${SERVE_PORT} http://127.0.0.1:${port}`;
      if (!f && !run) return { installed: false, running: false, name: '', served: false, url: '', problem: 'Tailscale is not installed on this computer.', command };
      const st = await exec(['status', '--json']);
      if (st.failed) return { installed: true, running: false, name: '', served: false, url: '', problem: `Tailscale did not run: ${st.failed}`, command };
      const status = readStatus(st.stdout);
      let served = false;
      if (status.running && port) {
        const sv = await exec(['serve', 'status', '--json']);
        served = sv.code === 0 && servesTinta(sv.stdout, { port });
      }
      return { installed: true, ...status, served, url: status.name ? `wss://${status.name}:${SERVE_PORT}/connect` : '', command };
    },
    /** Serves 127.0.0.1:`port` on HTTPS to your devices: { ok, problem }. */
    async serve(port) {
      const r = await exec(['serve', '--bg', `--https=${SERVE_PORT}`, `http://127.0.0.1:${port}`]);
      return r.code === 0 ? { ok: true, problem: '' } : { ok: false, problem: serveProblem(r.stderr || r.stdout || r.failed) };
    },
    async unserve() {
      const r = await exec(['serve', `--https=${SERVE_PORT}`, 'off']);
      return r.code === 0 ? { ok: true, problem: '' } : { ok: false, problem: serveProblem(r.stderr || r.stdout || r.failed) };
    },
  };
}

module.exports = { createTailscale, findTailscale, readStatus, servesTinta, serveProblem, SERVE_PORT };
