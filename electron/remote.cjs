// Files on servers (desktop): SFTP (ssh2) and FTP/FTPS (basic-ftp) behind one
// interface. A file on a server is addressed as remote://<connection id>/<path>,
// so the editor's files-on-disk code (tabs, saving, reloading, following, the
// folders view) works with it through main.cjs. Connections are kept in
// remote.json; passwords and key passphrases go through the keychain store in
// main.cjs and never reach the page. SSH host keys are trusted on first use,
// after the person confirms the fingerprint, and a changed key is refused.
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const crypto = require('node:crypto');
const { Readable, Writable } = require('node:stream');
const disk = require('./diskFiles.cjs');
const { checkName, dirMode, fileMode } = require('./folders.cjs');
const { parseHop } = require('./sshConfig.cjs');
const places = require('./places.cjs');
const { expandOnServer } = require('./typedPaths.cjs');

const posix = nodePath.posix;
const SCHEME = 'remote://';
// Docker containers and WSL distributions (places.cjs) are connections too, with no host.
const PROTOCOLS = ['sftp', 'ftps', 'ftp', ...places.PLACE_PROTOCOLS];
const DEFAULT_PORT = { sftp: 22, ftps: 21, ftp: 21 };
// Connections with a shell: terminals, programs run there (language servers, tests, tasks).
const SHELL_PROTOCOLS = ['sftp', ...places.PLACE_PROTOCOLS];
const MAX_COPY_ENTRIES = 10000;
// Transfers with progress (putFile/getFile): requests in flight at once, and their size.
const XFER_PARALLEL = 32;
const XFER_CHUNK = 32 * 1024;
// Fixed scripts run on an SSH server (runArgs): at most this many at once on one connection
// (OpenSSH allows 10 sessions per connection: the file channel, terminals and language servers
// take some), and a command line well under the 256 KB of one SSH packet.
const EXEC_PARALLEL = 3;
const MAX_EXEC_COMMAND = 200 * 1024;
const stoppedError = () => Object.assign(new Error('Stopped.'), { stopped: true });

const isRemote = (p) => typeof p === 'string' && p.startsWith(SCHEME);
// A name a server lists that cannot be a file's own name (it would lead elsewhere): left out.
const listable = (name) => Boolean(name) && name !== '.' && name !== '..' && !/[/\u0000]/.test(name);
// Which system a server runs, for the line endings of new files there: an SFTP server gives a
// Windows server's paths as /C:/… (its home), an FTP server names it in its SYST answer.
const systemOfHome = (home) => (/^\/[A-Za-z]:/.test(String(home)) ? 'windows' : 'unix');
const ftpSystem = (message) => (/windows/i.test(String(message)) ? 'windows' : 'unix');
/** A path under `root` here for a relative path from a server, refused when it would lead outside. */
function localUnder(root, rel) {
  const parts = rel.split('/');
  const full = nodePath.resolve(root, ...parts);
  if (parts.some((p) => !p || p === '.' || p === '..') || !(full + nodePath.sep).startsWith(nodePath.resolve(root) + nodePath.sep)) throw new Error(`${rel}: that name from the server cannot be a file here.`);
  return full;
}
const protocolLabel = (protocol) => ({ sftp: 'SFTP', ftps: 'FTPS', ftp: 'FTP', docker: 'Docker', wsl: 'WSL' })[protocol] ?? protocol;

/** remote://<id>/<path> → { id, path } (the path absolute, '/' at least). */
function parseUri(uri) {
  if (!isRemote(uri)) throw new Error('Not a file on a server.');
  const rest = uri.slice(SCHEME.length);
  const slash = rest.indexOf('/');
  const id = slash === -1 ? rest : rest.slice(0, slash);
  const p = posix.normalize(slash === -1 ? '/' : rest.slice(slash) || '/');
  if (!/^[a-z0-9-]{4,40}$/.test(id)) throw new Error('Unknown server.');
  return { id, path: p.length > 1 ? p.replace(/\/+$/, '') : '/' };
}
const toUri = (id, p) => `${SCHEME}${id}${p.startsWith('/') ? p : `/${p}`}`;

/** OpenSSH's fingerprint of a host key: SHA256:<base64, no padding>. */
const fingerprintOf = (key) => `SHA256:${crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;

/** Messages a person can act on, for the usual network and login errors. */
function friendlyError(err, conn) {
  // A place's own messages say already what happened, and where.
  if (err?.place || err?.stopped) return err;
  const where = conn?.host ? `${conn.host}:${conn.port}` : (conn?.name ?? 'the server');
  const code = err?.code ?? '';
  const msg = String(err?.message ?? err);
  if (code === 'ECONNREFUSED') return new Error(`Nothing answers at ${where}. Check the host and the port.`);
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return new Error(`Cannot find ${conn?.host ?? 'the server'}. Check the host name and your network.`);
  if (code === 'ETIMEDOUT' || /Timed out while waiting for handshake/i.test(msg)) return new Error(`${where} did not answer in time.`);
  if (code === 'ECONNRESET') return new Error(`${where} closed the connection.`);
  if (/All configured authentication methods failed/i.test(msg) || /^530/.test(msg)) return new Error('The server did not accept the user name and password (or key).');
  if (/Cannot parse privateKey|Encrypted private key detected|bad passphrase/i.test(msg)) return new Error('The key file could not be read: check the file and its passphrase.');
  if (/self[- ]signed|unable to verify|certificate/i.test(msg)) return new Error(`The server's certificate is not trusted (${msg}). For a server with its own certificate, turn on "Allow self-signed certificates".`);
  if (code === 2 || /No such file/i.test(msg) || /^550/.test(msg)) return Object.assign(new Error('Not found on the server.'), { notFound: true });
  if (code === 3 || /Permission denied/i.test(msg)) return new Error('The server refused: permission denied.');
  return err instanceof Error ? err : new Error(msg);
}

const collect = () => {
  const chunks = [];
  const sink = new Writable({
    write(chunk, _enc, done) {
      chunks.push(chunk);
      done();
    },
  });
  return { sink, buffer: () => Buffer.concat(chunks) };
};

// ---- SFTP ---------------------------------------------------------------------

const agentSocket = () => process.env.SSH_AUTH_SOCK || (process.platform === 'win32' ? '\\\\.\\pipe\\openssh-ssh-agent' : undefined);
// The order sign-in methods are tried in, for each way of signing in; the server
// may ask for a second one after the first (a code after the key, for example).
const AUTH_ORDER = {
  password: ['password', 'keyboard-interactive'],
  key: ['publickey', 'keyboard-interactive', 'password'],
  agent: ['agent', 'keyboard-interactive', 'password'],
};
const PASSWORD_PROMPT = /password|contraseña|senha|kennwort|mot de passe/i;
/** A path quoted for a POSIX shell. */
const shellQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
// Terminals kept on a server (tmux): the session's name, made by the page ("te-" and letters and
// digits), and the mark a kept terminal prints first (OSC 7350), which the page reads.
const KEPT_NAME = /^te-[a-z0-9]{4,24}$/;
const KEPT_MARK_SH = '\\033]7350;tmux\\007';

/**
 * A timer that stops while the person is asked something (a host key, a code),
 * so the 20 seconds are for the server, not for reading a fingerprint.
 */
function pausableTimeout(ms, onTimeout) {
  let timer = null;
  let waiting = 0;
  let over = false; // cleared for good (signed in or failed): an answer coming later does not arm it again
  const arm = () => {
    clearTimeout(timer);
    timer = waiting || over ? null : setTimeout(onTimeout, ms);
  };
  return {
    arm,
    clear: () => {
      over = true;
      clearTimeout(timer);
    },
    async whileAsking(fn) {
      waiting++;
      clearTimeout(timer);
      try {
        return await fn();
      } finally {
        waiting--;
        arm();
      }
    },
  };
}

class SftpSession {
  /**
   * `secret(kind)` gives a saved password or passphrase, `ask(question)` asks the
   * person ({ answers, remember } or null), `remember(kind, value)` saves one,
   * `through()` gives a stream through a jump host (or null).
   */
  constructor(conn, { secret, verifyHost, onClose, ask = async () => undefined, remember = () => {}, through = async () => null }) {
    this.conn = conn;
    this.secret = secret;
    this.verifyHost = verifyHost;
    this.onClose = onClose;
    this.ask = ask;
    this.remember = remember;
    this.through = through;
  }

  async open() {
    const { Client, utils } = require('ssh2');
    const { conn } = this;
    const client = new Client();
    this.client = client;
    const who = `${conn.user}@${conn.host}`;
    let cancelled = false;
    let offered = null; // the methods the server accepts
    let passwordTries = 0;
    let keyboardTries = 0;
    let savedPasswordUsed = false;
    let failure = null; // why it failed, when we know better than ssh2
    const tried = new Set();
    const timeout = pausableTimeout(20000, () => {
      failure = Object.assign(new Error(`${conn.host}:${conn.port} did not answer in time.`), { code: 'ETIMEDOUT' });
      client.destroy();
    });

    const asking = (question) =>
      timeout.whileAsking(async () => {
        const answer = await this.ask({ host: conn.host, port: conn.port, user: conn.user, ...question });
        // null: the person cancelled; undefined: there was no one to ask (the server's refusal stands).
        if (answer === null) cancelled = true;
        return answer ?? null;
      });
    const password = async () => {
      const saved = this.secret('password');
      passwordTries++;
      if (saved && passwordTries === 1) {
        savedPasswordUsed = true;
        return saved;
      }
      const answer = await asking({
        kind: 'password',
        title: 'Password',
        instructions: passwordTries > 1 || saved ? 'The server did not accept the password. Type it again.' : '',
        prompts: [{ prompt: `Password for ${who}`, echo: false }],
      });
      if (!answer) return null;
      if (answer.remember) this.remember('password', answer.answers[0]);
      return answer.answers[0];
    };
    const privateKey = async () => {
      const bytes = fs.readFileSync(conn.keyPath);
      let passphrase = this.secret('passphrase');
      for (let round = 0; round < 3; round++) {
        let key = utils.parseKey(bytes, passphrase || undefined);
        if (Array.isArray(key)) [key] = key;
        if (!(key instanceof Error)) return key;
        if (!/passphrase|encrypted|decrypt/i.test(key.message)) throw new Error('The key file could not be read: check the file and its passphrase.');
        const answer = await asking({
          kind: 'passphrase',
          title: 'Key passphrase',
          instructions: passphrase ? 'That passphrase does not open the key. Type it again.' : '',
          prompts: [{ prompt: `Passphrase for ${nodePath.basename(conn.keyPath)}`, echo: false }],
        });
        if (!answer) return null;
        passphrase = answer.answers[0];
        if (answer.remember) this.remember('passphrase', passphrase);
      }
      throw new Error('The key file could not be read: check the file and its passphrase.');
    };
    // Questions from the server (a password, a one-time code…); a lone password question is answered with the saved password once.
    const keyboard = (name, instructions, _lang, prompts, finish) => {
      if (!prompts.length) return finish([]);
      const saved = this.secret('password');
      const lonePassword = prompts.length === 1 && !prompts[0].echo && PASSWORD_PROMPT.test(prompts[0].prompt);
      if (conn.auth === 'password' && saved && !savedPasswordUsed && lonePassword) {
        savedPasswordUsed = true;
        return finish([saved]);
      }
      const again = lonePassword && savedPasswordUsed ? 'The server did not accept the password. Type it again.' : '';
      asking({
        kind: 'interactive',
        title: name || 'Sign in',
        instructions: [instructions, again].filter(Boolean).join('\n'),
        prompts: prompts.map((p) => ({ prompt: String(p.prompt ?? '').trim(), echo: Boolean(p.echo) })),
        // A one-time code is never kept; a password asked this way may be.
        canRemember: lonePassword && conn.auth === 'password',
      }).then(
        (answer) => {
          if (answer?.remember && lonePassword) this.remember('password', answer.answers[0]);
          finish(answer ? answer.answers : prompts.map(() => ''));
        },
        () => finish(prompts.map(() => '')),
      );
    };
    const authHandler = (methodsLeft, _partial, next) => {
      // First: no credentials, to learn what the server accepts.
      if (methodsLeft === null) return next({ type: 'none', username: conn.user });
      offered = methodsLeft;
      (async () => {
        for (const method of AUTH_ORDER[conn.auth] ?? AUTH_ORDER.password) {
          if (cancelled) return false;
          const name = method === 'agent' ? 'publickey' : method;
          if (!methodsLeft.includes(name)) continue;
          if (method === 'password' && passwordTries < 3) {
            const pw = await password();
            return pw === null ? false : { type: 'password', username: conn.user, password: pw };
          }
          if (method === 'keyboard-interactive' && keyboardTries < 3) {
            keyboardTries++;
            return { type: 'keyboard-interactive', username: conn.user, prompt: keyboard };
          }
          if (tried.has(method)) continue;
          tried.add(method);
          if (method === 'publickey') {
            const key = await privateKey();
            return key ? { type: 'publickey', username: conn.user, key } : false;
          }
          if (method === 'agent') {
            if (agentSocket()) return { type: 'agent', username: conn.user, agent: agentSocket() };
            failure = new Error('No SSH agent is running on this computer. Start it (on Windows: the OpenSSH Authentication Agent service) or sign in with a key file.');
          }
        }
        return false;
      })().then(next, (err) => {
        failure = err;
        next(false);
      });
    };
    const sock = await this.through();
    const options = {
      host: conn.host,
      port: conn.port,
      username: conn.user,
      readyTimeout: 0, // ours, which waits while the person is asked
      keepaliveInterval: 15000,
      keepaliveCountMax: 4,
      authHandler,
      hostVerifier: (key, verify) => {
        timeout.whileAsking(() => this.verifyHost(fingerprintOf(key))).then(verify, () => verify(false));
      },
      ...(sock ? { sock } : {}),
    };
    try {
      await new Promise((resolve, reject) => {
        client.once('ready', resolve);
        client.once('error', reject);
        client.once('close', () => reject(failure ?? Object.assign(new Error('The server closed the connection.'), { code: 'ECONNRESET' })));
        timeout.arm();
        client.connect(options);
      });
    } catch (err) {
      if (failure) throw failure;
      if (cancelled) throw Object.assign(new Error('Sign-in cancelled.'), { cancelled: true });
      if (/All configured authentication methods failed/i.test(err.message) && offered?.length && !(AUTH_ORDER[conn.auth] ?? []).some((m) => offered.includes(m === 'agent' ? 'publickey' : m))) {
        throw new Error(`The server only accepts ${offered.join(', ')}. Edit the server and choose another way to sign in.`);
      }
      throw err;
    } finally {
      timeout.clear();
    }
    client.removeAllListeners('error');
    client.removeAllListeners('close');
    client.on('error', () => {});
    this.sftp = await new Promise((resolve, reject) => client.sftp((err, sftp) => (err ? reject(err) : resolve(sftp))));
    client.on('close', () => {
      this.closed = true;
      this.onClose();
    });
    return this;
  }

  /** Whether the connection still works. */
  get alive() {
    return Boolean(this.client) && !this.closed;
  }

  close() {
    this.client?.end();
  }

  /** A connection to `host:port` made by the server (for a server reached through this one). */
  forward(host, port) {
    return new Promise((resolve, reject) => this.client.forwardOut('127.0.0.1', 0, host, port, (err, stream) => (err ? reject(err) : resolve(stream))));
  }

  /** 'windows' or 'unix' (SFTP gives a Windows server's paths as /C:/…), or null when it could not tell. */
  async system() {
    const home = await this.home().catch(() => null);
    return home === null ? null : systemOfHome(home);
  }

  /** Whether the server runs Windows (SFTP gives its paths as /C:/…). */
  async windows() {
    this.isWindows ??= /^\/[A-Za-z]:/.test(await this.home().catch(() => ''));
    return this.isWindows;
  }

  /** A terminal on the server: a login shell, in `cwd` when given. Resolves with the channel (a duplex stream). */
  /**
   * A terminal: the login shell in `cwd`. With `keep` (a name, KEPT_NAME), inside that tmux session
   * when the server has tmux: attached again when it is there (a reconnect, a reopen), made in
   * `cwd` when not; the channel closing only detaches it. It says so first (`KEPT_MARK`).
   */
  async shell({ cols = 80, rows = 24, cwd = '', keep = '' } = {}) {
    const pty = { term: 'xterm-256color', cols, rows };
    const windows = await this.windows();
    const name = !windows && KEPT_NAME.test(keep) ? keep : '';
    const plain = `${cwd ? `cd -- ${shellQuote(cwd)} 2>/dev/null; ` : ''}exec "\${SHELL:-/bin/sh}" -l`;
    return new Promise((resolve, reject) => {
      const done = (err, stream) => (err ? reject(err) : resolve(stream));
      if (name) {
        // The mouse on for this session only: the wheel scrolls its history (Shift+drag still selects).
        const tmux = `tmux new-session -A -s ${shellQuote(name)}${cwd ? ` -c ${shellQuote(cwd)}` : ''} \\; set-option -q mouse on`;
        // Through sh: the login shell runs the command line, and it may be fish.
        const script = `if command -v tmux >/dev/null 2>&1; then printf '${KEPT_MARK_SH}'; exec ${tmux}; fi; ${plain}`;
        this.client.exec(`exec sh -c ${shellQuote(script)}`, { pty }, done);
      } else if (cwd && !windows) this.client.exec(plain, { pty }, done);
      else this.client.shell(pty, done);
    });
  }

  /** Ends a kept terminal's tmux session (closed with ×); nothing when it is gone already. */
  async endKept(keep) {
    if (!KEPT_NAME.test(keep) || (await this.windows())) return false;
    const stream = await this.openExec(`exec sh -c ${shellQuote(`tmux kill-session -t ${shellQuote(`=${keep}`)} 2>/dev/null; exit 0`)}`);
    await new Promise((resolve) => {
      stream.on('close', resolve);
      stream.resume();
      stream.stderr?.resume();
    });
    return true;
  }

  /** A command on the server without a terminal (a language server): resolves with its channel. */
  exec(command) {
    return new Promise((resolve, reject) => this.client.exec(command, (err, stream) => (err ? reject(err) : resolve(stream))));
  }

  /** Why a command did not finish: the connection went away meanwhile. */
  lostError() {
    return Object.assign(new Error(`The connection to ${this.conn.name} was lost while the command ran (it may or may not have finished there).`), { lost: true });
  }

  // At most EXEC_PARALLEL commands at once on this connection.
  async execSlot(fn) {
    this.execRunning ??= 0;
    this.execWaiting ??= [];
    if (this.execRunning >= EXEC_PARALLEL) await new Promise((resolve) => this.execWaiting.push(resolve));
    this.execRunning++;
    try {
      return await fn();
    } finally {
      this.execRunning--;
      this.execWaiting.shift()?.();
    }
  }

  // An exec channel; the server's limit on sessions ("open failed") is waited out a moment.
  async openExec(command) {
    for (let attempt = 0; ; attempt++) {
      if (!this.alive) throw this.lostError();
      try {
        return await this.exec(command);
      } catch (err) {
        if (!this.alive) throw this.lostError();
        if (attempt >= 4 || !/open failed|Channel open failure|administratively prohibited/i.test(err.message)) throw err;
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
  }

  /**
   * A fixed sh script of the caller's (git.cjs's: never made from what the page sends) run on the
   * server with `args`, as places.cjs runs one in a container: the script and each value
   * base64-encoded (places.bootCommand), so no value goes through the login shell's quoting,
   * whichever shell it is. Resolves { code, stdout, stderr } (Buffers), whatever the code. `input`
   * goes to its stdin; `onStderr(chunk)` sees its error output as it comes. Past `timeout` ms it is
   * stopped (an error with `timedOut`); a connection that goes away meanwhile rejects with `lost`.
   */
  async runArgs(script, args = [], opts = {}) {
    return this.runCommand(places.bootCommand(script, args), opts);
  }

  /**
   * A command line run on the server as its login shell runs one (runArgs's, or a fixed PowerShell
   * command for a Windows server: serverCli.cjs): { code, stdout, stderr } (Buffers), as runArgs.
   */
  async runCommand(command, { input = null, timeout = 30000, onStderr = null, maxOut = 256 * 1024 * 1024 } = {}) {
    if (command.length > MAX_EXEC_COMMAND) throw new Error('That command is too long to send to the server.');
    return this.execSlot(
      () =>
        new Promise((resolve, reject) => {
          const out = [];
          const err = [];
          let outSize = 0;
          let errSize = 0;
          let code = null;
          let signal = null;
          let settled = false;
          let stream = null;
          const stop = () => {
            if (!stream) return;
            try {
              stream.signal('KILL');
            } catch {
              // not every server takes signals: closing the channel ends it
            }
            try {
              stream.close();
            } catch {
              // closed already
            }
          };
          const settle = (fn) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            fn();
          };
          // The time limit counts from the asking: a channel the server never opens is given up too.
          const timer = setTimeout(() => {
            settle(() => reject(Object.assign(new Error(`${this.conn.name} did not answer in ${Math.round(timeout / 1000)} s.`), { timedOut: true })));
            stop();
          }, timeout);
          timer.unref?.();
          this.openExec(command).then(
            (opened) => {
              stream = opened;
              if (settled) return stop();
              stream.on('data', (chunk) => {
                outSize += chunk.length;
                if (outSize > maxOut) {
                  settle(() => reject(new Error(`More came back from ${this.conn.name} than expected; it was stopped.`)));
                  return stop();
                }
                out.push(chunk);
              });
              stream.stderr.on('data', (chunk) => {
                if (errSize < 1024 * 1024) err.push(chunk);
                errSize += chunk.length;
                onStderr?.(chunk);
              });
              // The exit status comes with 'exit', and again with 'close' (a fast command's 'exit' can
              // come in the same packet as the channel's opening, before anyone listens).
              const exited = (c, sig) => {
                if (typeof c === 'number') code = c;
                else if (sig) signal = sig;
              };
              stream.on('exit', exited);
              stream.on('close', (c, sig) =>
                settle(() => {
                  exited(c, sig);
                  if (code !== null) return resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err) });
                  if (signal && this.alive) return reject(new Error(`The command on ${this.conn.name} was stopped (${signal}).`));
                  reject(this.lostError());
                }),
              );
              stream.on('error', (e) => settle(() => reject(this.alive ? e : this.lostError())));
              if (input !== null && input !== undefined) stream.write(input);
              stream.end();
            },
            (e) => settle(() => reject(e)),
          );
        }),
    );
  }

  call(method, ...args) {
    return new Promise((resolve, reject) => this.sftp[method](...args, (err, result) => (err ? reject(err) : resolve(result))));
  }

  async home() {
    return this.call('realpath', '.');
  }

  async stat(p) {
    try {
      const s = await this.call('stat', p);
      return { dir: s.isDirectory(), size: s.size, mtimeMs: s.mtime * 1000, mode: s.mode & 0o7777, uid: s.uid, gid: s.gid };
    } catch (err) {
      if (err.code === 2) return null;
      throw err;
    }
  }

  async list(dir) {
    const items = (await this.call('readdir', dir)).filter((item) => listable(item.filename));
    return Promise.all(
      items.map(async ({ filename, longname, attrs }) => {
        let isDir = attrs.isDirectory();
        // A link: what it points at.
        if (attrs.isSymbolicLink()) isDir = Boolean((await this.stat(posix.join(dir, filename)).catch(() => null))?.dir);
        // "-rw-r--r--  1 owner group …": the names of the owner and the group.
        const [, , owner = '', group = ''] = String(longname ?? '').split(/\s+/);
        return { name: filename, path: posix.join(dir, filename), dir: isDir, size: isDir ? 0 : attrs.size, mtimeMs: attrs.mtime * 1000, mode: attrs.mode & 0o7777, owner, group, link: attrs.isSymbolicLink() };
      }),
    );
  }

  async chmod(p, mode) {
    await this.call('chmod', p, mode);
  }

  /** A file's modification time set back (Undo of a mirror's upload). */
  async setTime(p, mtimeMs) {
    const seconds = Math.floor(mtimeMs / 1000);
    await this.call('utimes', p, seconds, seconds);
  }

  // Whole files to and from this computer, streamed (for mirrors).
  async downloadTo(p, localPath) {
    await this.call('fastGet', p, localPath, {});
  }

  async uploadFrom(localPath, p) {
    await this.call('fastPut', localPath, p, {});
  }

  /**
   * A file here written to `p`, many requests at a time (as fastPut does), reporting
   * the bytes sent so far (`onBytes`); when `signal` aborts it stops and throws.
   */
  async putFile(localPath, p, { onBytes = () => {}, signal } = {}) {
    const size = fs.statSync(localPath).size;
    const fd = fs.openSync(localPath, 'r');
    let handle = null;
    try {
      handle = await this.call('open', p, 'w');
      await new Promise((resolve, reject) => {
        let pos = 0;
        let sent = 0;
        let inFlight = 0;
        let error = null;
        // Stopped or failed: settled once the requests already sent have come back.
        const settle = () => !inFlight && reject(error);
        const stop = (err) => ((error ??= err), settle());
        const pump = () => {
          if (error) return settle();
          if (signal?.aborted) return stop(stoppedError());
          if (pos >= size && !inFlight) return resolve();
          while (inFlight < XFER_PARALLEL && pos < size) {
            const at = pos;
            const len = Math.min(XFER_CHUNK, size - at);
            pos += len;
            const buf = Buffer.allocUnsafe(len);
            fs.readSync(fd, buf, 0, len, at);
            inFlight++;
            this.sftp.write(handle, buf, 0, len, at, (err) => {
              inFlight--;
              if (err) return stop(err);
              if (error) return settle();
              sent += len;
              onBytes(sent);
              pump();
            });
          }
        };
        pump();
      });
    } finally {
      fs.closeSync(fd);
      if (handle) await this.call('close', handle).catch(() => {});
    }
  }

  /** A file on the server written to `localPath` here, like putFile the other way. */
  async getFile(p, localPath, { onBytes = () => {}, signal } = {}) {
    const size = (await this.call('stat', p)).size;
    const handle = await this.call('open', p, 'r');
    const fd = fs.openSync(localPath, 'wx');
    try {
      await new Promise((resolve, reject) => {
        let pos = 0;
        let got = 0;
        let inFlight = 0;
        let error = null;
        // Stopped or failed: settled once the reads already asked for have come back, so
        // none of them writes to the file after it is closed.
        const settle = () => !inFlight && reject(error);
        const stop = (err) => ((error ??= err), settle());
        // A read that comes back short is asked again for the rest.
        const request = (at, len) => {
          inFlight++;
          const buf = Buffer.allocUnsafe(len);
          this.sftp.read(handle, buf, 0, len, at, (err, n) => {
            inFlight--;
            if (err) return stop(err);
            if (error) return settle();
            if (n > 0) {
              try {
                fs.writeSync(fd, buf, 0, n, at);
              } catch (writeErr) {
                return stop(writeErr);
              }
              got += n;
              onBytes(got);
              if (n < len) request(at + n, len - n);
            }
            pump();
          });
        };
        const pump = () => {
          if (error) return settle();
          if (signal?.aborted) return stop(stoppedError());
          if (pos >= size && !inFlight) return resolve();
          while (inFlight < XFER_PARALLEL && pos < size) {
            const len = Math.min(XFER_CHUNK, size - pos);
            request(pos, len);
            pos += len;
          }
        };
        pump();
      });
    } finally {
      fs.closeSync(fd);
      await this.call('close', handle).catch(() => {});
    }
  }

  async rmdir(p) {
    await this.call('rmdir', p);
  }

  async read(p) {
    return this.call('readFile', p);
  }

  async readRange(p, start, length) {
    const handle = await this.call('open', p, 'r');
    try {
      const buf = Buffer.alloc(length);
      let done = 0;
      while (done < length) {
        const read = await new Promise((resolve, reject) => this.sftp.read(handle, buf, done, length - done, start + done, (err, n) => (err ? reject(err) : resolve(n))));
        if (!read) break;
        done += read;
      }
      return buf.subarray(0, done);
    } finally {
      await this.call('close', handle).catch(() => {});
    }
  }

  async write(p, data) {
    await this.call('writeFile', p, data);
  }

  async mkdir(p) {
    await this.call('mkdir', p);
  }

  async rename(from, to) {
    await this.call('rename', from, to);
  }

  async remove(p) {
    const s = await this.call('lstat', p);
    if (!s.isDirectory()) return this.call('unlink', p);
    for (const item of await this.call('readdir', p)) await this.remove(posix.join(p, item.filename));
    return this.call('rmdir', p);
  }
}

// ---- FTP and FTPS ---------------------------------------------------------------

// A listed file's time: MLSD's exact one, else the one a plain listing shows (`approxTime`:
// to the minute or the day, in the server's local time; what needs it exact asks MDTM).
function ftpTime(f) {
  const exact = f.modifiedAt?.getTime?.();
  if (exact) return { mtimeMs: exact };
  const shown = listedTime(f.rawModifiedAt);
  return shown ? { mtimeMs: shown, approxTime: true } : { mtimeMs: 0 };
}

// Unix permissions and owners from an FTP listing, when the server gives them.
function ftpPermissions(f) {
  const p = f.permissions;
  return {
    ...(p ? { mode: (p.user << 6) | (p.group << 3) | p.world } : {}),
    ...(f.user ? { owner: f.user } : {}),
    ...(f.group ? { group: f.group } : {}),
  };
}

// Month abbreviations in `ls`-style listings: English, Spanish, German, Portuguese.
const MONTHS = { jan: 0, ene: 0, feb: 1, fev: 1, mar: 2, mär: 2, mrz: 2, apr: 3, abr: 3, may: 4, mai: 4, jun: 5, jul: 6, aug: 7, ago: 7, sep: 8, set: 8, oct: 9, okt: 9, out: 9, nov: 10, dec: 11, dic: 11, dez: 11 };

/**
 * The time a plain FTP listing (LIST, without MLSD) shows for a file, read as this computer's
 * local time: "Oct 23 14:05" (this year, or the last if that is ahead), "Oct 23 2024",
 * "23 Oct 14:05", "2024-10-23 14:05", "10月 23日 14:05" or Windows/IIS "10-23-26 02:05PM".
 * To the minute at best; 0 when it cannot be read.
 */
function listedTime(raw, now = new Date()) {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  let y;
  let mo;
  let d;
  let h = 0;
  let mi = 0;
  let thisYear = false;
  let m;
  const clock = (t) => {
    const c = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (c) [h, mi] = [+c[1], +c[2]];
    else if (/^\d{4}年?$/.test(t)) y = parseInt(t, 10);
    else return false;
    thisYear = Boolean(c);
    return true;
  };
  if ((m = /^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4}) (\d{1,2}):(\d{2}) ?([AP]M)?$/i.exec(text))) {
    // Windows / IIS: MM-DD-YY hh:mmAM, or 24-hour.
    [mo, d, y, h, mi] = [+m[1] - 1, +m[2], +m[3], +m[4], +m[5]];
    if (y < 100) y += y < 70 ? 2000 : 1900;
    if (m[6]) h = (h % 12) + (/p/i.test(m[6]) ? 12 : 0);
  } else if ((m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2}) (\d{1,2}):(\d{2})$/.exec(text))) {
    [y, mo, d, h, mi] = [+m[1], +m[2] - 1, +m[3], +m[4], +m[5]];
  } else if ((m = /^([^\d\s.]{3})\.? (\d{1,2}) (\S+)$/u.exec(text)) || (m = /^(\d{1,2}) ([^\d\s.]{3})\.? (\S+)$/u.exec(text))) {
    const [name, day] = /^\d/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
    mo = MONTHS[name.toLowerCase()];
    d = +day;
    if (mo === undefined || !clock(m[3])) return 0;
  } else if ((m = /^(\d{1,2})月 (\d{1,2})日 (\S+)$/.exec(text))) {
    [mo, d] = [+m[1] - 1, +m[2]];
    if (!clock(m[3])) return 0;
  } else return 0;
  if (thisYear) y = now.getFullYear();
  if (!(mo >= 0 && mo <= 11 && d >= 1 && d <= 31 && h <= 23 && mi <= 59 && y > 1900)) return 0;
  let date = new Date(y, mo, d, h, mi);
  // Without a year, listings show the last 6 months: a date ahead is last year's.
  if (thisYear && date.getTime() > now.getTime() + 86400000) date = new Date(y - 1, mo, d, h, mi);
  return date.getTime();
}

class FtpSession {
  constructor(conn, { secret, onClose, ask = async () => undefined, remember = () => {} }) {
    this.conn = conn;
    this.secret = secret;
    this.onClose = onClose;
    this.ask = ask;
    this.remember = remember;
    this.queue = Promise.resolve();
  }

  async open() {
    const ftp = require('basic-ftp');
    const { conn } = this;
    const user = conn.user || 'anonymous';
    const options = (password) => ({
      host: conn.host,
      port: conn.port,
      user,
      password,
      secure: conn.protocol === 'ftps',
      secureOptions: { rejectUnauthorized: !conn.allowSelfSigned, servername: require('node:net').isIP(conn.host) ? undefined : conn.host },
    });
    // No saved password (or not accepted): asked, twice at most. Anonymous FTP needs none.
    // undefined when there is no one to ask.
    const askPassword = async (retry) => {
      const answer = await this.ask({ kind: 'password', title: 'Password', instructions: retry ? 'The server did not accept the password. Type it again.' : '', prompts: [{ prompt: `Password for ${user}@${conn.host}`, echo: false }] });
      if (answer === null) throw Object.assign(new Error('Sign-in cancelled.'), { cancelled: true });
      if (answer?.remember) this.remember('password', answer.answers[0]);
      return answer?.answers[0];
    };
    let password = this.secret('password');
    if (!password && user !== 'anonymous') password = (await askPassword(false)) ?? '';
    for (let round = 0; ; round++) {
      this.client = new ftp.Client(30000);
      try {
        await this.client.access(options(password));
        this.access = options(password);
        break;
      } catch (err) {
        this.client.close();
        if (!/^530/.test(err.message) || user === 'anonymous' || round >= 2) throw err;
        password = await askPassword(true);
        if (password === undefined) throw err;
      }
    }
    this.client.ftp.socket.on('close', () => this.lost());
    return this;
  }

  /**
   * Whether the control connection still works. basic-ftp closes it by itself on a timeout or
   * when the server hangs up (an idle timeout), and removes our listeners first: so it is asked.
   */
  get alive() {
    return Boolean(this.client) && !this.client.closed;
  }

  // Gone (the server hung up, a timeout): the session is given up, once.
  lost() {
    if (this.gone) return;
    this.gone = true;
    this.onClose();
  }

  close() {
    this.client?.close();
  }

  // One command at a time on an FTP control connection.
  run(fn) {
    const next = this.queue.then(async () => {
      if (!this.alive) {
        this.lost();
        throw Object.assign(new Error('The connection was closed.'), { code: 'ECONNRESET' });
      }
      try {
        return await fn(this.client);
      } finally {
        if (!this.alive) this.lost();
      }
    });
    this.queue = next.catch(() => {});
    return next;
  }

  async home() {
    return this.run((c) => c.pwd());
  }

  /** 'windows' when SYST names Windows (IIS: "215 Windows_NT"), else 'unix'; null when it would not say. */
  async system() {
    const answer = await this.run((c) => c.send('SYST')).catch(() => null);
    return answer ? ftpSystem(answer.message) : null;
  }

  async stat(p) {
    if (p === '/') return { dir: true, size: 0, mtimeMs: 0 };
    const listing = await this.run((c) => c.list(posix.dirname(p))).catch((err) => {
      if (/^550/.test(err.message)) return [];
      throw err;
    });
    const hit = listing.find((f) => f.name === posix.basename(p));
    if (!hit) return null;
    let mtimeMs = hit.modifiedAt?.getTime?.() ?? 0;
    if (!hit.isDirectory) {
      const exact = await this.run((c) => c.lastMod(p)).catch(() => null);
      if (exact) mtimeMs = exact.getTime();
    } else if (!mtimeMs) mtimeMs = listedTime(hit.rawModifiedAt);
    return { dir: hit.isDirectory, size: hit.isDirectory ? 0 : hit.size, mtimeMs, ...ftpPermissions(hit) };
  }

  async list(dir) {
    const listing = await this.run((c) => c.list(dir));
    return listing
      .filter((f) => listable(f.name))
      .map((f) => ({ name: f.name, path: posix.join(dir, f.name), dir: f.isDirectory, size: f.isDirectory ? 0 : f.size, ...ftpTime(f), ...ftpPermissions(f), link: f.isSymbolicLink }));
  }

  async downloadTo(p, localPath) {
    await this.run((c) => c.downloadTo(localPath, p));
  }

  /**
   * putFile and getFile as for SFTP: the bytes so far from basic-ftp's progress. They go
   * on a connection of their own, so the folder can be browsed meanwhile and stopping
   * closes only that one; a server that allows only one connection gets them in turn.
   */
  async putFile(localPath, p, opts = {}) {
    return this.transfer((c) => c.uploadFrom(localPath, p), opts);
  }

  async getFile(p, localPath, opts = {}) {
    return this.transfer((c) => c.downloadTo(fs.createWriteStream(localPath, { flags: 'wx' }), p), opts);
  }

  async transfer(fn, { onBytes = () => {}, signal } = {}) {
    if (signal?.aborted) throw stoppedError();
    const ftp = require('basic-ftp');
    const own = new ftp.Client(30000);
    try {
      await own.access(this.access);
    } catch {
      own.close();
      return this.run((c) => this.transferOn(c, fn, { onBytes, signal, own: false }));
    }
    return this.transferOn(own, fn, { onBytes, signal, own: true });
  }

  async transferOn(c, fn, { onBytes, signal, own }) {
    // Stopped: a connection of its own is closed (the main one is left for the rest).
    const onAbort = () => own && c.close();
    signal?.addEventListener('abort', onAbort);
    c.trackProgress((info) => {
      onBytes(info.bytes);
      if (signal?.aborted && !own) c.close();
    });
    try {
      await fn(c);
    } catch (err) {
      throw signal?.aborted ? stoppedError() : err;
    } finally {
      c.trackProgress();
      signal?.removeEventListener('abort', onAbort);
      if (own) c.close();
    }
    if (signal?.aborted) throw stoppedError();
  }

  /** A file's time by MDTM (for listings without MLSD), or 0. */
  async lastMod(p) {
    return (await this.run((c) => c.lastMod(p)).catch(() => null))?.getTime() ?? 0;
  }

  async uploadFrom(localPath, p) {
    await this.run((c) => c.uploadFrom(localPath, p));
  }

  async rmdir(p) {
    await this.run((c) => c.send(`RMD ${p}`));
  }

  /** MFMT (most servers take it; others say they do not). */
  async setTime(p, mtimeMs) {
    const stamp = new Date(mtimeMs).toISOString().replace(/[-:T]/g, '').slice(0, 14);
    await this.run((c) => c.send(`MFMT ${stamp} ${p}`));
  }

  // SITE CHMOD: most Unix FTP servers take it; others say they do not.
  async chmod(p, mode) {
    try {
      await this.run((c) => c.send(`SITE CHMOD ${mode.toString(8).padStart(3, '0')} ${p}`));
    } catch (err) {
      if (/^5(00|02|04)/.test(err.message)) throw new Error('This FTP server does not change permissions.');
      throw err;
    }
  }

  async read(p, start = 0) {
    const { sink, buffer } = collect();
    await this.run((c) => c.downloadTo(sink, p, start));
    return buffer();
  }

  async readRange(p, start, length) {
    return (await this.read(p, start)).subarray(0, length);
  }

  async write(p, data) {
    await this.run((c) => c.uploadFrom(Readable.from([data]), p));
  }

  async mkdir(p) {
    await this.run((c) => c.send(`MKD ${p}`));
  }

  async rename(from, to) {
    await this.run((c) => c.rename(from, to));
  }

  async remove(p) {
    const s = await this.stat(p);
    if (!s) return;
    await this.run((c) => (s.dir ? c.removeDir(p) : c.remove(p)));
  }
}

// ---- Connections ------------------------------------------------------------------

/**
 * The servers: `store` reads and writes remote.json ({ connections, knownHosts, keys }),
 * `secrets` gets and sets a connection's password or passphrase, `askHostKey`
 * asks the person about an unknown or changed host key, `onStatus` reports
 * connecting / connected / disconnected / error. `placeTools` (places.cjs) finds the
 * programs Docker containers and WSL distributions are reached through.
 */
function createRemote({ store, secrets, askHostKey, askPrompt = async () => undefined, onStatus = () => {}, placeTools = places.createPlaceTools() }) {
  let data = { connections: [], knownHosts: {}, keys: [], ...store.read() };
  const save = () => store.write(data);
  const live = new Map(); // id → { session, opening, state, error }

  const find = (id) => {
    const conn = data.connections.find((c) => c.id === id);
    if (!conn) throw new Error('That server is not set up here any more.');
    return conn;
  };
  // `system`: 'windows' or 'unix' as the server said the last time it connected (kept in remote.json's
  // `systems`), so the page knows before connecting again: new files there get its line endings.
  const status = (id) => {
    const l = live.get(id);
    return { id, state: l?.state ?? 'disconnected', error: l?.error ?? '', system: data.systems?.[id] ?? null };
  };
  /** Asks a server that just connected which system it runs (not places: they are Linux), and keeps it. */
  async function learnSystem(id, s) {
    const system = await s.system?.().catch(() => null);
    if (!system || data.systems?.[id] === system || live.get(id)?.session !== s) return;
    data.systems = { ...data.systems, [id]: system };
    save();
    onStatus(status(id));
  }
  const setState = (id, state, error = '') => {
    const l = live.get(id) ?? {};
    live.set(id, { ...l, state, error });
    onStatus({ id, state, error });
  };

  /** A connection's settings as the page sees them: no secrets, whether they are saved. */
  const publicConn = (c) => ({ ...c, hasPassword: Boolean(secrets.get(c.id, 'password')), hasPassphrase: Boolean(secrets.get(c.id, 'passphrase')), ...status(c.id) });

  function clean(input, existing) {
    const protocol = PROTOCOLS.includes(input.protocol) ? input.protocol : 'sftp';
    if (places.isPlace(protocol)) {
      // A Docker container or a WSL distribution: picked from the list, no host, port or password.
      const fields = places.cleanPlace({ ...input, protocol });
      const start = String(input.path ?? '').trim();
      return {
        id: existing?.id ?? crypto.randomBytes(5).toString('hex'),
        name: String(input.name ?? '').trim().slice(0, 60) || fields.container || fields.distro,
        protocol,
        host: '',
        port: 0,
        user: fields.user,
        auth: 'password',
        keyPath: '',
        path: start ? posix.normalize(start.startsWith('/') ? start : `/${start}`) : '',
        autoSave: Boolean(input.autoSave),
        allowSelfSigned: false,
        jump: '',
        ...(protocol === 'docker' ? { container: fields.container } : { distro: fields.distro }),
      };
    }
    const host = String(input.host ?? '').trim();
    if (!host || /[\s/@]/.test(host)) throw new Error('Type the server name or address, without spaces, slashes or @.');
    const port = Number(input.port) || DEFAULT_PORT[protocol];
    if (port < 1 || port > 65535) throw new Error('The port is a number from 1 to 65535.');
    const auth = protocol === 'sftp' && ['password', 'key', 'agent'].includes(input.auth) ? input.auth : 'password';
    const keyPath = auth === 'key' ? String(input.keyPath ?? '') : '';
    // A key file only from the file picker (remote:pick-key), so the page cannot point at other files.
    if (auth === 'key' && !data.keys.includes(keyPath)) throw new Error('Choose the key file with "Choose…".');
    const start = String(input.path ?? '').trim();
    const id = existing?.id ?? crypto.randomBytes(5).toString('hex');
    const jump = protocol === 'sftp' && input.jump ? String(input.jump) : '';
    if (jump) {
      // Another SFTP server set up here, and no loop (a jump host reached through this one).
      const seen = new Set([id]);
      for (let at = jump; at; at = data.connections.find((c) => c.id === at)?.jump) {
        const via = data.connections.find((c) => c.id === at);
        if (!via) throw new Error('The jump host is not set up here any more.');
        if (via.protocol !== 'sftp') throw new Error(`${via.name} is not an SFTP server, so it cannot be a jump host.`);
        if (seen.has(at)) throw new Error(`${via.name} is reached through this server, so it cannot be its jump host.`);
        seen.add(at);
      }
    }
    return {
      id,
      name: String(input.name ?? '').trim().slice(0, 60) || host,
      protocol,
      host,
      port,
      user: String(input.user ?? '').trim(),
      auth,
      keyPath,
      path: start ? posix.normalize(start.startsWith('/') ? start : `/${start}`) : '',
      autoSave: Boolean(input.autoSave),
      allowSelfSigned: protocol === 'ftps' && Boolean(input.allowSelfSigned),
      jump,
    };
  }

  // `quiet` (serverCli.cjs: a login typed in a terminal to a server with the tinta command): no one is
  // asked anything, so a host key not known yet or a password not saved makes it fail.
  async function open(conn, { probe = false, depth = 0, quiet = false } = {}) {
    const secret = (kind) => (probe && conn.draftSecrets?.[kind] !== undefined ? conn.draftSecrets[kind] : secrets.get(conn.id, kind));
    // Questions for the person (a password not saved, a one-time code); a test from the dialog does not save answers.
    const ask = quiet ? async () => undefined : (question) => askPrompt({ id: conn.id, name: conn.name, ...question, canRemember: !probe && (question.canRemember ?? true) });
    const remember = (kind, value) => {
      if (!probe && typeof value === 'string' && value) secrets.set(conn.id, kind, value);
    };
    // Through a jump host: another SFTP server here, connected first, opens the way.
    const through = async () => {
      if (!conn.jump) return null;
      if (depth > 4) throw new Error('Too many jump hosts in a row.');
      const jump = find(conn.jump);
      const via = await session(conn.jump, { depth: depth + 1, quiet });
      if (!(via instanceof SftpSession)) throw new Error(`${jump.name} is not an SFTP server, so it cannot be a jump host.`);
      return via.forward(conn.host, conn.port).catch((err) => {
        throw new Error(`${jump.name} could not reach ${conn.host}:${conn.port} (${err.message}).`);
      });
    };
    const hostKey = `[${conn.host}]:${conn.port}`;
    const verifyHost = async (fingerprint) => {
      const known = data.knownHosts[hostKey];
      if (known === fingerprint) return true;
      if (quiet) return false;
      const ok = await askHostKey({ id: conn.id, name: conn.name, host: conn.host, port: conn.port, fingerprint, previous: known ?? '' });
      if (ok) {
        data.knownHosts[hostKey] = fingerprint;
        save();
      }
      return ok;
    };
    // `message`: why, when it is known (a container that stopped).
    const onClose = (message = '') => {
      if (probe) return;
      const l = live.get(conn.id);
      // Only when this is the session in use (one given up while connecting closes on its own).
      if (l?.session && l.session === opened) {
        live.set(conn.id, { state: 'disconnected', error: message });
        onStatus({ id: conn.id, state: 'disconnected', error: message });
      }
    };
    const opened = places.isPlace(conn.protocol)
      ? new places.ExecSession(conn, { tool: conn.protocol === 'docker' ? await placeTools.docker() : await placeTools.wsl(), onClose })
      : conn.protocol === 'sftp'
        ? new SftpSession(conn, { secret, verifyHost, onClose, ask, remember, through })
        : new FtpSession(conn, { secret, onClose, ask, remember });
    try {
      return await opened.open();
    } catch (err) {
      opened.close();
      throw friendlyError(err, conn);
    }
  }

  /** A session that died without a word (an FTP server's idle timeout) is given up, and the page told. */
  function checkAlive(id) {
    const l = live.get(id);
    if (!l?.session || l.state !== 'connected' || l.session.alive !== false) return;
    live.set(id, { state: 'disconnected', error: '' });
    onStatus({ id, state: 'disconnected', error: '' });
  }

  /**
   * The open session of a server, connecting when needed (one attempt at a time). `quiet`: asking
   * no one (open's), and a failure leaves it disconnected without an error to show.
   */
  async function session(id, { depth = 0, quiet = false } = {}) {
    checkAlive(id);
    const l = live.get(id);
    if (l?.session && l.state === 'connected') return l.session;
    if (l?.opening) return l.opening;
    const conn = find(id);
    setState(id, 'connecting');
    const opening = open(conn, { depth, quiet }).then(
      (s) => {
        // Disconnected (or changed) while it was connecting: this one is not used.
        if (live.get(id)?.opening !== opening) {
          s.close();
          throw new Error('Disconnected.');
        }
        live.set(id, { session: s, state: 'connected', error: '' });
        onStatus({ id, state: 'connected', error: '', system: data.systems?.[id] ?? null });
        learnSystem(id, s);
        return s;
      },
      (err) => {
        if (live.get(id)?.opening === opening) {
          const state = quiet ? 'disconnected' : 'error';
          const error = quiet ? '' : err.message;
          live.set(id, { state, error });
          onStatus({ id, state, error });
        }
        throw err;
      },
    );
    live.set(id, { ...live.get(id), opening });
    return opening;
  }

  /**
   * Runs `fn(session, path)` for a remote:// path, with friendly errors. With `again` (reads
   * only), a connection found dead on the way is replaced and `fn` runs once more.
   */
  async function withPath(uri, fn, { again = false } = {}) {
    const { id, path: p } = parseUri(uri);
    const conn = find(id);
    const s = await session(id);
    try {
      return await fn(s, p, id);
    } catch (err) {
      // Once more on a new connection only when the old one died without a word (an FTP server's idle
      // timeout). A place that said why it ended (its container stopped) is not connected again by a read:
      // that only fails, and its error hid why (a file's watch looking as the container stopped did it).
      if (!again || s.alive !== false || s.endedWith || err?.stopped) throw friendlyError(err, conn);
      try {
        return await fn(await session(id), p, id);
      } catch (retried) {
        throw friendlyError(retried, conn);
      }
    }
  }

  async function freeRemotePath(s, dir, name, { copy = false } = {}) {
    const dot = name.lastIndexOf('.');
    const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    const taken = new Set((await s.list(dir)).map((e) => e.name));
    for (let n = 1; n < 10000; n++) {
      const candidate = copy ? `${base} - Copy${n > 1 ? ` (${n})` : ''}${ext}` : n > 1 ? `${base} (${n})${ext}` : name;
      if (!taken.has(candidate)) return posix.join(dir, candidate);
    }
    throw new Error(`No free name for ${name}.`);
  }

  // A folder and what is in it, links left out: [{ path, dir, mode }], the folder first.
  async function walkNoLinks(s, p) {
    // A place lists a level of folders per command.
    if (s.walk) return s.walk(p, { links: false, max: MAX_COPY_ENTRIES });
    const st = await s.stat(p);
    if (!st) throw Object.assign(new Error('Not found on the server.'), { notFound: true });
    const out = [{ path: p, dir: st.dir, mode: st.mode }];
    const pending = st.dir ? [p] : [];
    while (pending.length) {
      for (const e of await s.list(pending.shift())) {
        if (e.link) continue;
        out.push({ path: e.path, dir: e.dir, mode: e.mode });
        if (out.length > MAX_COPY_ENTRIES) throw new Error('Too many files at once (more than 10,000).');
        if (e.dir) pending.push(e.path);
      }
    }
    return out;
  }

  // A folder and the ones above it, where missing.
  async function mkdirp(s, p) {
    if (p === '/' || p === '.' || !p) return;
    if (await s.stat(p)) return;
    await mkdirp(s, posix.dirname(p));
    await s.mkdir(p).catch(async (err) => {
      if (!(await s.stat(p))) throw err;
    });
  }

  // Files and folders under `p` (for copying between places), at most MAX_COPY_ENTRIES.
  async function walk(s, p, out = []) {
    if (s.walk && !out.length) return s.walk(p, { max: MAX_COPY_ENTRIES });
    const st = await s.stat(p);
    if (!st) throw Object.assign(new Error('Not found on the server.'), { notFound: true });
    out.push({ path: p, dir: st.dir, mode: st.mode, size: st.dir ? 0 : st.size });
    if (out.length > MAX_COPY_ENTRIES) throw new Error('Too many files at once (more than 10,000).');
    if (st.dir) for (const e of await s.list(p)) await walk(s, e.path, out);
    return out;
  }

  // A hidden name beside `dest` that a transfer writes to before taking the real name, so a
  // stopped or failed one never leaves half a file under it.
  const partOf = (dest, join = posix.join, dirname = posix.dirname, basename = posix.basename) => join(dirname(dest), `.${basename(dest)}.part-${crypto.randomBytes(3).toString('hex')}`);

  const api = {
    isRemote,
    parseUri,
    toUri,

    // ---- Settings ----
    connections: () => data.connections.map(publicConn),
    saveConnection(input, { password, passphrase } = {}) {
      const existing = input.id ? data.connections.find((c) => c.id === input.id) : null;
      const conn = clean(input, existing);
      // Connection details changed: the old session goes (and what it runs is asked again).
      api.disconnect(conn.id);
      if (existing && (existing.host !== conn.host || existing.port !== conn.port || existing.protocol !== conn.protocol) && data.systems?.[conn.id]) {
        const { [conn.id]: _gone, ...rest } = data.systems;
        data.systems = rest;
      }
      data.connections = existing ? data.connections.map((c) => (c.id === conn.id ? conn : c)) : [...data.connections, conn];
      save();
      if (typeof password === 'string') secrets.set(conn.id, 'password', password);
      if (typeof passphrase === 'string') secrets.set(conn.id, 'passphrase', passphrase);
      return publicConn(conn);
    },
    deleteConnection(id) {
      const through = data.connections.filter((c) => c.jump === id);
      if (through.length) throw new Error(`${through.map((c) => c.name).join(', ')} ${through.length === 1 ? 'is' : 'are'} reached through this server. Change ${through.length === 1 ? 'its' : 'their'} jump host first.`);
      api.disconnect(id);
      const conn = data.connections.find((c) => c.id === id);
      data.connections = data.connections.filter((c) => c.id !== id);
      if (conn && !data.connections.some((c) => c.host === conn.host && c.port === conn.port)) delete data.knownHosts[`[${conn.host}]:${conn.port}`];
      if (data.systems?.[id]) delete data.systems[id];
      save();
      secrets.set(id, 'password', '');
      secrets.set(id, 'passphrase', '');
      return true;
    },
    /**
     * Sets up hosts from an SSH config (parseSshConfig) as servers: `aliases` the
     * ones picked. Their jump hosts (ProxyJump) come too. A key named by
     * IdentityFile (or a default key) is used when it exists, else the agent when
     * one runs, else a password (asked when connecting). Servers already set up
     * (same host, port and user) are reused. Returns { made, reused } (ids).
     */
    importSsh(hosts, aliases, { home = os.homedir(), exists = fs.existsSync, agent = Boolean(agentSocket()) } = {}) {
      const byAlias = new Map(hosts.map((h) => [h.alias, h]));
      const made = [];
      const reused = [];
      const authFor = (identityFiles) => {
        const defaults = ['id_ed25519', 'id_ecdsa', 'id_rsa'].map((n) => nodePath.join(home, '.ssh', n));
        const file = identityFiles.find((f) => exists(f)) ?? (identityFiles.length || agent ? undefined : defaults.find((f) => exists(f)));
        if (file) {
          api.allowKey(file);
          return { auth: 'key', keyPath: file };
        }
        return { auth: agent ? 'agent' : 'password' };
      };
      const upsert = (entry) => {
        const same = data.connections.find((c) => c.protocol === 'sftp' && c.host.toLowerCase() === entry.host.toLowerCase() && c.port === entry.port && c.user === entry.user);
        if (same) {
          if (!reused.includes(same.id) && !made.includes(same.id)) reused.push(same.id);
          return same.id;
        }
        const conn = clean({ protocol: 'sftp', ...entry }, null);
        data.connections = [...data.connections, conn];
        save();
        made.push(conn.id);
        return conn.id;
      };
      const importAlias = (alias, seen) => {
        if (seen.has(alias)) throw new Error(`${alias}: its jump hosts lead back to it.`);
        const h = byAlias.get(alias);
        if (!h) throw new Error(`${alias} is not in the SSH config any more.`);
        let jump = '';
        // "a,b": b is reached through a, and the host through b.
        for (const hop of h.proxyJump ? h.proxyJump.split(',').map((x) => x.trim()) : []) {
          if (byAlias.has(hop)) jump = importAlias(hop, new Set([...seen, alias]));
          else {
            const at = parseHop(hop);
            if (!at) throw new Error(`${alias}: the jump host "${hop}" could not be read.`);
            jump = upsert({ name: at.host, host: at.host, port: at.port, user: at.user || h.user, ...authFor([]), jump });
          }
        }
        return upsert({ name: alias, host: h.host, port: h.port, user: h.user, ...authFor(h.identityFiles), jump });
      };
      for (const alias of aliases) importAlias(alias, new Set());
      return { made, reused };
    },
    allowKey(keyPath) {
      if (!data.keys.includes(keyPath)) data.keys = [...data.keys, keyPath].slice(-50);
      save();
    },
    forgetHostKey(id) {
      const conn = find(id);
      delete data.knownHosts[`[${conn.host}]:${conn.port}`];
      save();
      return true;
    },
    /** Tries a connection's settings (saved or not) and returns its start folder. */
    async test(input, draftSecrets = {}) {
      const existing = input.id ? data.connections.find((c) => c.id === input.id) : null;
      const conn = { ...clean(input, existing), draftSecrets };
      const s = await open(conn, { probe: true });
      try {
        const start = conn.path || (await s.home());
        const entries = await s.list(start);
        return { ok: true, path: start, entries: entries.length };
      } catch (err) {
        throw friendlyError(err, conn);
      } finally {
        s.close();
      }
    },

    // ---- Places to open: Docker containers and WSL distributions (places.cjs) ----
    /** { docker: [containers] | null, wsl: [names] | null, notes }: null where the kind is not available. */
    places: () => places.listPlaces(placeTools),
    /** Whether each kind can be offered at all (its program is here), without asking Docker anything. */
    async placeKinds() {
      return { docker: Boolean(await placeTools.docker()), wsl: Boolean(await placeTools.wsl()) };
    },
    /** Starts a stopped container picked from the list. */
    startContainer: (name) => places.startContainer(placeTools, name),

    // ---- Connecting ----
    status,
    async connect(id) {
      const s = await session(id);
      const conn = find(id);
      return { ...status(id), root: toUri(id, conn.path || (await s.home().catch(() => '/'))) };
    },
    /** A path typed for a server (0.54): "~" and "$HOME" at its start are its home (connecting for it). */
    async expandPath(id, typed) {
      const text = String(typed ?? '').trim();
      if (!/^(~|\$HOME|\$\{HOME\})(?=$|\/)/.test(text)) return text;
      const s = await session(id);
      return expandOnServer(text, await s.home());
    },
    disconnect(id) {
      const l = live.get(id);
      if (!l) return;
      live.delete(id);
      l.session?.close();
      onStatus({ id, state: 'disconnected', error: '' });
    },
    disconnectAll() {
      for (const id of [...live.keys()]) api.disconnect(id);
    },
    isConnected: (id) => (checkAlive(id), live.get(id)?.state === 'connected'),
    /** Whether a path is on an FTP or FTPS server (one command at a time there). */
    isFtp: (uri) => ['ftp', 'ftps'].includes(data.connections.find((c) => c.id === parseUri(uri).id)?.protocol),
    /**
     * How many folders or files a walk (find, the index, the filter) asks for at once on a path's
     * server: FTP one at a time; a place many (they go in one command); SSH a few.
     */
    concurrency(uri) {
      const protocol = data.connections.find((c) => c.id === parseUri(uri).id)?.protocol;
      return ['ftp', 'ftps'].includes(protocol) ? 1 : places.isPlace(protocol) ? 16 : 4;
    },
    /** What a connection is, without its secrets: { id, name, protocol, container, distro, user }, or null. */
    describe(id) {
      const c = data.connections.find((x) => x.id === id);
      return c ? { id: c.id, name: c.name, protocol: c.protocol, container: c.container ?? '', distro: c.distro ?? '', user: c.user ?? '' } : null;
    },
    /** A readable name for a path: "name: /path". */
    label(uri) {
      const { id, path: p } = parseUri(uri);
      const conn = data.connections.find((c) => c.id === id);
      return `${conn?.name ?? 'Server'}: ${p}`;
    },

    /** A terminal on an SFTP (SSH) server or in a place, in `cwd`: resolves with its channel (a place's: a pseudo-terminal here). */
    async openShell(id, { cols, rows, cwd, keep = '' } = {}) {
      const conn = find(id);
      if (!SHELL_PROTOCOLS.includes(conn.protocol)) throw new Error(`${conn.name} is an ${protocolLabel(conn.protocol)} server; a terminal needs SSH (SFTP).`);
      const s = await session(id);
      try {
        // Kept (tmux) on SSH servers only: places' terminals are on this computer's pseudo-terminal.
        return await s.shell({ cols, rows, cwd, ...(conn.protocol === 'sftp' ? { keep } : {}) });
      } catch (err) {
        throw friendlyError(err, conn);
      }
    },

    /** Ends a kept terminal's tmux session on an SSH server (its × in the panel); not connected: nothing. */
    async endKeptShell(id, keep) {
      const conn = find(id);
      if (conn.protocol !== 'sftp' || !api.isConnected(id)) return false;
      try {
        return await (await session(id)).endKept(keep);
      } catch {
        return false;
      }
    },

    // ---- The tinta command on SSH servers (serverCli.cjs) ----
    /**
     * An SSH (SFTP) server's session: its files and commands for the tinta command. Not connected:
     * `offline` unless `connect`; `quiet` connects only without asking anyone, and only when it can
     * (its host key known, and a key, the agent or a saved password to sign in with).
     */
    async sshSession(id, { connect = true, quiet = false } = {}) {
      const conn = find(id);
      if (conn.protocol !== 'sftp') throw Object.assign(new Error(`${conn.name} is not an SSH server.`), { unusable: true });
      if (!api.isConnected(id)) {
        if (!connect) throw Object.assign(new Error(`${conn.name} is not connected.`), { offline: true });
        if (quiet && !api.signsInQuietly(id)) throw Object.assign(new Error(`${conn.name} needs a question answered to connect.`), { offline: true });
      }
      try {
        return await session(id, { quiet });
      } catch (err) {
        throw Object.assign(friendlyError(err, conn), { offline: true });
      }
    },
    /** Whether a server can connect without asking anything: its host key known, and a key, the agent or a saved password (jump hosts too). */
    signsInQuietly(id, depth = 0) {
      const conn = data.connections.find((c) => c.id === id);
      if (!conn || conn.protocol !== 'sftp' || depth > 4) return false;
      if (!data.knownHosts[`[${conn.host}]:${conn.port}`]) return false;
      if (conn.auth === 'password' && !secrets.get(conn.id, 'password')) return false;
      return !conn.jump || api.isConnected(conn.jump) || api.signsInQuietly(conn.jump, depth + 1);
    },

    // ---- Language servers (lsp.cjs, lspRemote.cjs): on SSH servers that are not Windows, and in places ----
    /** The session for running programs on a server or in a place (connecting when needed). */
    async commandSession(id) {
      const conn = find(id);
      if (!SHELL_PROTOCOLS.includes(conn.protocol)) throw new Error(`${conn.name} is an ${protocolLabel(conn.protocol)} server; programs run only over SSH (SFTP).`);
      const s = await session(id);
      if (await s.windows()) throw new Error(`${conn.name} runs Windows: language servers run there only on Linux and macOS servers.`);
      return s;
    },
    /**
     * A fixed sh script (git.cjs's) with its arguments on an SSH server (not Windows) or in a place,
     * each value base64-encoded (no value is ever shell text): { code, stdout, stderr } (Buffers).
     * Connects when needed, unless `connect` is false (then a server not connected is `offline`).
     * Errors say why: `noShell` (FTP), `offline` (it could not be reached), `lost` (it went away
     * while the command ran), `timedOut`.
     */
    async runArgs(id, script, args = [], { connect = true, what = 'Git', ...opts } = {}) {
      const conn = find(id);
      if (!SHELL_PROTOCOLS.includes(conn.protocol)) throw Object.assign(new Error(`${conn.name} is an ${protocolLabel(conn.protocol)} server: ${what} needs a shell there (an SSH server, a Docker container or WSL).`), { noShell: true, unusable: true });
      if (!connect && !api.isConnected(id)) throw Object.assign(new Error(`${conn.name} is not connected.`), { offline: true });
      let s;
      try {
        s = await session(id);
      } catch (err) {
        throw Object.assign(friendlyError(err, conn), { offline: true });
      }
      if (await s.windows()) throw Object.assign(new Error(`${conn.name} runs Windows: ${what} runs there only on Linux and macOS servers.`), { unusable: true });
      try {
        return await s.runArgs(script, args, opts);
      } catch (err) {
        if (!s.alive) err.lost = true;
        throw err.lost || err.timedOut || err.place || err.stopped ? err : friendlyError(err, conn);
      }
    },
    /** Runs a shell script on the server: its output (`max` bytes at most), within `timeout` ms. */
    async run(id, script, { timeout = 30000, max = 256 * 1024 } = {}) {
      const conn = find(id);
      const s = await this.commandSession(id);
      if (s.runScript) return s.runScript(script, { timeout, max });
      let stream;
      try {
        stream = await s.exec(`sh -c ${shellQuote(script)}`);
      } catch (err) {
        throw friendlyError(err, conn);
      }
      return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        const timer = setTimeout(() => {
          stream.close();
          reject(new Error(`${conn.name} did not answer in ${Math.round(timeout / 1000)} s.`));
        }, timeout);
        timer.unref?.();
        stream.on('data', (chunk) => {
          if (size < max) chunks.push(chunk);
          size += chunk.length;
        });
        stream.stderr.on('data', () => {});
        stream.on('close', () => {
          clearTimeout(timer);
          resolve(Buffer.concat(chunks).toString('utf8').slice(0, max));
        });
        stream.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });
    },
    /** A program on the server with its input and output over the channel (no terminal). */
    async exec(id, command) {
      const conn = find(id);
      const s = await this.commandSession(id);
      try {
        return await s.exec(command);
      } catch (err) {
        throw friendlyError(err, conn);
      }
    },

    // ---- Files (as diskFiles.cjs does for files on disk) ----
    read: (uri) =>
      withPath(uri, async (s, p) => {
        // A place reads the file and its stat in one command.
        if (s.readFile && !disk.documentKind(posix.basename(p))) {
          const got = await s.readFile(p, { max: disk.MAX_FULL, keep: disk.TAIL });
          const decoded = got.truncated ? disk.fromWholeLine(disk.decode(got.bytes)) : disk.decode(got.bytes);
          return { path: uri, name: posix.basename(p), ...decoded, mtimeMs: got.st.mtimeMs, size: got.st.size, truncated: got.truncated };
        }
        const st = await s.stat(p);
        if (!st) throw Object.assign(new Error('Not found on the server.'), { notFound: true });
        if (st.dir) throw new Error(`${posix.basename(p)} is a folder.`);
        if (disk.documentKind(posix.basename(p))) return disk.documentInfo(uri, posix.basename(p), st);
        const truncated = st.size > disk.MAX_FULL;
        const buf = truncated ? await s.readRange(p, st.size - disk.TAIL, disk.TAIL) : await s.read(p);
        const decoded = truncated ? disk.fromWholeLine(disk.decode(buf)) : disk.decode(buf);
        return { path: uri, name: posix.basename(p), ...decoded, mtimeMs: st.mtimeMs, size: st.size, truncated };
      }, { again: true }),
    write: (uri, text, { eol, bom, encoding, eols, expectedMtime, expectedSize, force = false } = {}) =>
      withPath(uri, async (s, p) => {
        // A place checks and writes in one command (through a .part file there).
        if (s.writeChecked) return s.writeChecked(p, disk.encode(text, { eol, bom, encoding, eols }), force || expectedMtime === undefined ? {} : { expectedMtime, expectedSize });
        if (!force && expectedMtime !== undefined) {
          const now = await s.stat(p);
          // Changed on the server since it was read here (FTP servers may not give a time: the size then).
          if (now && (Math.abs(now.mtimeMs - expectedMtime) > 1 || (expectedSize !== undefined && now.size !== expectedSize))) return { conflict: true, mtimeMs: now.mtimeMs };
        }
        await s.write(p, disk.encode(text, { eol, bom, encoding, eols }));
        const st = await s.stat(p);
        return { mtimeMs: st?.mtimeMs ?? Date.now(), size: st?.size ?? 0 };
      }),
    /** Bytes made here (a diagram's PNG) into a file: a new one (refused when one is there) or `replace` it. */
    writeBytes: (uri, bytes, { replace = false } = {}) =>
      withPath(uri, async (s, p) => {
        if (!replace && (await s.stat(p))) throw new Error(`${posix.basename(p)} is there already.`);
        if (s.writeChecked) return s.writeChecked(p, bytes, {});
        await s.write(p, bytes);
        const st = await s.stat(p);
        return { mtimeMs: st?.mtimeMs ?? Date.now(), size: st?.size ?? 0 };
      }),
    stat: (uri) =>
      withPath(uri, async (s, p) => {
        const st = await s.stat(p);
        return st && { mtimeMs: st.mtimeMs, size: st.size };
      }, { again: true }),
    /** A file or folder picked in Folders: { dir, size, mtimeMs }, or null when it is not there. */
    entry: (uri) =>
      withPath(uri, async (s, p) => {
        const st = await s.stat(p);
        return st && { dir: Boolean(st.dir), size: st.size ?? 0, mtimeMs: st.mtimeMs ?? 0 };
      }, { again: true }),
    readAppended: (uri, offset, { encoding = 'utf-8' } = {}) =>
      withPath(uri, async (s, p) => {
        const st = await s.stat(p);
        if (!st) throw Object.assign(new Error('Not found on the server.'), { notFound: true });
        if (st.size < offset) return { reset: true, size: st.size, mtimeMs: st.mtimeMs };
        const length = Math.min(st.size - offset, 2 * 1024 * 1024);
        const start = st.size - length;
        const buf = length ? await s.readRange(p, start, length) : Buffer.alloc(0);
        return { text: disk.decodeAppended(buf, encoding), size: st.size, mtimeMs: st.mtimeMs, skipped: start - offset };
      }),
    readBytes: (uri, max) =>
      withPath(uri, async (s, p) => {
        // A place reads several files asked for at once in one command.
        if (s.readUpTo) {
          const got = await s.readUpTo(p, max);
          if (got.truncated) throw new Error(`${posix.basename(p)} is too large.`);
          return got.bytes;
        }
        const st = await s.stat(p);
        if (!st || st.dir) throw new Error('Not found on the server.');
        if (st.size > max) throw new Error(`${posix.basename(p)} is too large.`);
        return s.read(p);
      }),

    // ---- Folders (as the folders view does on disk) ----
    list: (uri) =>
      withPath(uri, async (s, p, id) => {
        const entries = await s.list(p);
        return { dir: uri, entries: entries.map((e) => ({ ...e, path: toUri(id, e.path), hidden: e.name.startsWith('.') })), truncated: false };
      }, { again: true }),
    // `eol` (the page's choice for the place and the kind: lf, crlf or cr): the text's line breaks become those.
    newFile: (dirUri, name, { text = '', unique = false, eol } = {}) =>
      withPath(dirUri, async (s, dir, id) => {
        const clean = checkName(name);
        const target = unique ? await freeRemotePath(s, dir, clean) : posix.join(dir, clean);
        if (!unique && (await s.stat(target))) throw new Error(`${clean} already exists here.`);
        await s.write(target, Buffer.from(disk.newFileText(text, eol), 'utf8'));
        return toUri(id, target);
      }),
    newFolder: (dirUri, name) =>
      withPath(dirUri, async (s, dir, id) => {
        const clean = checkName(name);
        const target = posix.join(dir, clean);
        if (await s.stat(target)) throw new Error(`${clean} already exists here.`);
        await s.mkdir(target);
        return toUri(id, target);
      }),
    rename: (uri, name) =>
      withPath(uri, async (s, p, id) => {
        const clean = checkName(name);
        const target = posix.join(posix.dirname(p), clean);
        if (target === p) return uri;
        if ((await s.stat(target)) && target.toLowerCase() !== p.toLowerCase()) throw new Error(`${clean} already exists here.`);
        await s.rename(p, target);
        return toUri(id, target);
      }),
    /** Moves within one server (a rename). Returns [{ from, to }]. */
    async moveWithin(uris, dirUri) {
      const { id, path: dir } = parseUri(dirUri);
      const done = [];
      for (const uri of uris) {
        const from = parseUri(uri);
        if (from.id !== id) throw new Error('Moving between servers goes through Copy.');
        if (posix.dirname(from.path) === dir) continue;
        if (dir === from.path || dir.startsWith(`${from.path}/`)) throw new Error(`${posix.basename(from.path)} cannot go inside itself.`);
        const to = await withPath(dirUri, async (s) => {
          const target = await freeRemotePath(s, dir, posix.basename(from.path));
          await s.rename(from.path, target);
          return toUri(id, target);
        });
        done.push({ from: uri, to });
      }
      return done;
    },
    /** What Properties shows for a file or folder on a server. */
    properties: (uri) =>
      withPath(uri, async (s, p) => {
        const st = await s.stat(p);
        if (!st) throw Object.assign(new Error('Not found on the server.'), { notFound: true });
        // The owner's and the group's names come with the listing of the folder above.
        const entry = p === '/' ? null : ((await s.list(posix.dirname(p)).catch(() => [])).find((e) => e.name === posix.basename(p)) ?? null);
        return {
          name: posix.basename(p) || '/',
          path: uri,
          dir: st.dir,
          link: Boolean(entry?.link),
          size: st.size,
          mtimeMs: st.mtimeMs,
          mode: st.mode ?? entry?.mode ?? null,
          owner: entry?.owner || (st.uid !== undefined ? String(st.uid) : ''),
          group: entry?.group || (st.gid !== undefined ? String(st.gid) : ''),
        };
      }),
    /** Sets permissions (`mode`, e.g. 0o644); `recursive` also inside folders, where folders keep their x for every r. */
    async chmod(uris, mode, { recursive = false } = {}) {
      let changed = 0;
      for (const uri of uris) {
        await withPath(uri, async (s, p) => {
          // The one asked for gets `mode`; inside it, folders dirMode and files fileMode. Links are
          // left alone (chmod on one changes what it points at, anywhere on the server).
          const items = recursive ? await walkNoLinks(s, p) : [{ path: p }];
          for (const [i, item] of items.entries()) {
            await s.chmod(item.path, i === 0 ? mode : item.dir ? dirMode(mode) : fileMode(mode, item.mode ?? 0));
            changed++;
          }
        });
      }
      return changed;
    },
    /** The size of a folder and what is in it: { size, files, folders, truncated }. */
    folderSize: (uri) =>
      withPath(uri, async (s, p) => {
        if (s.folderSize) return s.folderSize(p);
        const out = { size: 0, files: 0, folders: 0, truncated: false };
        const pending = [p];
        const until = Date.now() + 60000;
        while (pending.length) {
          if (out.files + out.folders > 200000 || Date.now() > until) {
            out.truncated = true;
            break;
          }
          for (const e of await s.list(pending.shift()).catch(() => [])) {
            if (e.dir && !e.link) {
              out.folders++;
              pending.push(e.path);
            } else if (!e.dir) {
              out.files++;
              out.size += e.size;
            }
          }
        }
        return out;
      }),
    // ---- Mirrors (mirror.cjs): whole folders and files ----
    /** Everything under a folder: { 'rel/path': { dir, size, mtimeMs } }, without what `skip(rel)` leaves out. */
    listTree: (uri, skip = () => false, max = 50000) =>
      withPath(uri, async (s, root) => {
        if (s.listTree) return s.listTree(root, skip, max);
        const out = {};
        const pending = [''];
        let count = 0;
        while (pending.length) {
          const rel = pending.shift();
          for (const e of await s.list(rel ? posix.join(root, rel) : root)) {
            const child = rel ? `${rel}/${e.name}` : e.name;
            if (skip(child) || e.link) continue;
            // FTP without MLSD lists times only to the minute: MDTM gives the one a transfer reports too.
            const listed = e.approxTime ? 0 : e.mtimeMs;
            const mtimeMs = !e.dir && !listed && s.lastMod ? await s.lastMod(e.path) : listed;
            out[child] = { dir: e.dir, size: e.dir ? 0 : e.size, mtimeMs };
            if (++count > max) throw new Error(`Too many files to mirror (more than ${max.toLocaleString()}).`);
            if (e.dir) pending.push(child);
          }
        }
        return out;
      }),
    /** A file from a server written to a path here; returns its { size, mtimeMs } on the server. */
    downloadFile: (uri, localPath) =>
      withPath(uri, async (s, p) => {
        await s.downloadTo(p, localPath);
        const st = await s.stat(p);
        return { dir: false, size: st?.size ?? 0, mtimeMs: st?.mtimeMs ?? 0 };
      }),
    /**
     * A file here written to a server (its folders made as needed); returns its
     * { size, mtimeMs } there. `expected` ({ size, mtimeMs } or null for none): the
     * file there as it was listed; when it changed since, nothing is written.
     */
    uploadFile: (localPath, uri, expected) =>
      withPath(uri, async (s, p) => {
        if (expected !== undefined) {
          const now = await s.stat(p);
          const changed = expected ? !now || now.size !== expected.size || Math.abs(now.mtimeMs - expected.mtimeMs) >= 1000 : Boolean(now);
          if (changed) throw new Error('changed on the server during the sync; it is looked at again next time.');
        }
        await mkdirp(s, posix.dirname(p));
        await s.uploadFrom(localPath, p);
        const st = await s.stat(p);
        return { dir: false, size: st?.size ?? 0, mtimeMs: st?.mtimeMs ?? 0 };
      }),
    /** Sets a file's modification time where the server lets it (SFTP, FTP's MFMT): true, else false. */
    setTime: (uri, mtimeMs) =>
      withPath(uri, async (s, p) => {
        if (!s.setTime) return false;
        return s.setTime(p, mtimeMs).then(
          () => true,
          () => false,
        );
      }),
    /** A folder and the ones above it, where missing. */
    mkdirp: (uri) => withPath(uri, (s, p) => mkdirp(s, p)),
    /** A folder removed only when it is empty. */
    removeEmptyDir: (uri) =>
      withPath(uri, async (s, p) => {
        if (p !== '/' && !(await s.list(p)).length) await s.rmdir(p);
      }),
    /** Deletes for good (servers have no Recycle Bin). */
    async remove(uris) {
      const done = [];
      for (const uri of uris) {
        await withPath(uri, (s, p) => {
          if (p === '/') throw new Error('The server\'s top folder cannot be deleted.');
          return s.remove(p);
        });
        done.push(uri);
      }
      return done;
    },
    /**
     * Copies into a folder on a server: from the same server, another one, or
     * this computer (local paths). Returns [{ from, to }]. With `job` (see main.cjs's
     * transfers) everything is listed first for the totals, files go through putFile
     * with progress, and when the job stops, what was done so far is on the error
     * (`done`).
     */
    async copyInto(sources, dirUri, { sameNameAsCopy = true, job = null } = {}) {
      const { id, path: dir } = parseUri(dirUri);
      const plans = [];
      for (const source of sources) {
        const name = isRemote(source) ? posix.basename(parseUri(source).path) : nodePath.basename(source);
        const same = isRemote(source) && parseUri(source).id === id && posix.dirname(parseUri(source).path) === dir;
        if (isRemote(source) && parseUri(source).id === id && (dir === parseUri(source).path || dir.startsWith(`${parseUri(source).path}/`))) throw new Error(`${name} cannot go inside itself.`);
        const items = isRemote(source) ? await withPath(source, (s, p) => walk(s, p)) : localWalk(source);
        plans.push({ source, name, same, items });
      }
      job?.plan(plans.flatMap((pl) => pl.items.filter((i) => !i.dir)));
      const done = [];
      try {
        for (const { source, name, same, items } of plans) {
          const target = await withPath(dirUri, (s) => freeRemotePath(s, dir, name, { copy: same && sameNameAsCopy }));
          const root = isRemote(source) ? parseUri(source).path : source;
          for (const item of items) {
            if (job?.signal.aborted) throw stoppedError();
            const rel = isRemote(source) ? posix.relative(root, item.path) : nodePath.relative(root, item.path).split(nodePath.sep).join('/');
            const dest = rel ? posix.join(target, rel) : target;
            if (item.dir) await withPath(dirUri, (s) => s.mkdir(dest));
            else if (!job) {
              const bytes = isRemote(source) ? await withPath(source, (s) => s.read(item.path)) : fs.readFileSync(item.path);
              await withPath(dirUri, (s) => s.write(dest, bytes));
            } else await sendFile(source, item, dirUri, dest, job);
          }
          done.push({ from: source, to: toUri(id, target) });
        }
      } catch (err) {
        throw Object.assign(err, { done });
      }
      return done;
    },
    /** Copies files and folders from a server into a folder on this computer. Returns [{ from, to }]; `job` as for copyInto. */
    async downloadInto(uris, localDir, freePath, { job = null } = {}) {
      const plans = [];
      for (const uri of uris) plans.push({ uri, items: await withPath(uri, (s, p) => walk(s, p)) });
      job?.plan(plans.flatMap((pl) => pl.items.filter((i) => !i.dir)));
      const done = [];
      try {
        for (const { uri, items } of plans) {
          const { path: root } = parseUri(uri);
          const target = freePath(localDir, posix.basename(root));
          for (const item of items) {
            if (job?.signal.aborted) throw stoppedError();
            const rel = posix.relative(root, item.path);
            const dest = rel ? localUnder(target, rel) : target;
            if (item.dir) fs.mkdirSync(dest, { recursive: true });
            else if (!job) fs.writeFileSync(dest, await withPath(uri, (s) => s.read(item.path)), { flag: 'wx' });
            else {
              const part = partOf(dest, nodePath.join, nodePath.dirname, nodePath.basename);
              job.start(item);
              try {
                await withPath(uri, (s) => s.getFile(item.path, part, { onBytes: (n) => job.bytes(n), signal: job.signal }));
                fs.renameSync(part, dest);
              } catch (err) {
                fs.rmSync(part, { force: true });
                throw err;
              }
              job.fileDone(item);
            }
          }
          done.push({ from: uri, to: target });
        }
      } catch (err) {
        throw Object.assign(err, { done });
      }
      return done;
    },
  };

  // One file to `dest` on a server, through a .part name, with progress: from this computer
  // with putFile; from a server through a temporary file here (or in memory when small).
  async function sendFile(source, item, dirUri, dest, job) {
    const part = partOf(dest);
    job.start(item);
    let temp = null;
    try {
      let from = item.path;
      if (isRemote(source)) {
        if (item.size <= 4 * 1024 * 1024) {
          const bytes = await withPath(source, (s) => s.read(item.path));
          job.bytes(Math.floor(bytes.length / 2));
          await withPath(dirUri, (s) => s.write(part, bytes));
        } else {
          temp = nodePath.join(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'tracker-editor-xfer-')), 'file');
          await withPath(source, (s) => s.getFile(item.path, temp, { onBytes: (n) => job.bytes(Math.floor(n / 2)), signal: job.signal }));
          from = temp;
        }
      }
      if (!isRemote(source) || temp) {
        const half = isRemote(source) ? Math.floor(item.size / 2) : 0;
        await withPath(dirUri, (s) => s.putFile(from, part, { onBytes: (n) => job.bytes(half + (isRemote(source) ? Math.floor(n / 2) : n)), signal: job.signal }));
      }
      await withPath(dirUri, (s) => s.rename(part, dest));
    } catch (err) {
      // What a stopped connection left behind goes too (once more a moment later, when an
      // FTP server's only connection was closed to stop it and opens again).
      const removePart = () => withPath(dirUri, (s) => s.remove(part));
      await removePart().catch(() => new Promise((r) => setTimeout(r, 300)).then(removePart)).catch(() => {});
      throw err;
    } finally {
      if (temp) fs.rmSync(nodePath.dirname(temp), { recursive: true, force: true });
    }
    job.fileDone(item);
  }
  return api;
}

// Files and folders under a local path, for uploading.
function localWalk(p, out = []) {
  const st = fs.statSync(p);
  out.push({ path: p, dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size });
  if (out.length > MAX_COPY_ENTRIES) throw new Error('Too many files at once (more than 10,000).');
  if (st.isDirectory()) for (const name of fs.readdirSync(p)) localWalk(nodePath.join(p, name), out);
  return out;
}

/** A temporary copy of a file on a server, to open with its program. */
function tempCopyPath(uri) {
  const dir = nodePath.join(os.tmpdir(), 'Tracker Editor remote', crypto.createHash('sha1').update(uri).digest('hex').slice(0, 10));
  fs.mkdirSync(dir, { recursive: true });
  return nodePath.join(dir, posix.basename(parseUri(uri).path));
}

module.exports = { createRemote, isRemote, parseUri, toUri, fingerprintOf, friendlyError, tempCopyPath, localUnder, listedTime, systemOfHome, ftpSystem, SCHEME, PROTOCOLS, SHELL_PROTOCOLS, DEFAULT_PORT };
