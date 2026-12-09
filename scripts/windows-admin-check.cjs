// Release's Windows build: saving as administrator the whole way (electron/elevate.cjs), with
// Windows' own Start-Process -Verb RunAs. GitHub's Windows machines have UAC off, so it runs
// elevated without a question; a question would wait, so the check gives up after 2 minutes.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const elevate = require('../electron/elevate.cjs');

const fail = (message) => {
  console.error(`Save as administrator: ${message}`);
  process.exit(1);
};
setTimeout(() => fail('no answer in 2 minutes (did UAC ask?)'), 120000).unref();

(async () => {
  if (process.platform !== 'win32') fail('this check is for Windows');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-check-'));
  const file = path.join(dir, "it's a file (é).txt");
  fs.writeFileSync(file, 'old text that is longer than the new one');
  const bytes = Buffer.from('new text\r\nsecond line é\r\n', 'utf8');
  const done = await elevate.writeElevated({ platform: 'win32', file, bytes, run: elevate.spawnRun, fs, tmpdir: os.tmpdir(), findProgram: () => null, systemRoot: process.env.SystemRoot, name: path.basename(file) });
  if (!done.ok) fail(JSON.stringify(done));
  const now = fs.readFileSync(file);
  if (!now.equals(bytes)) fail(`the file holds ${JSON.stringify(now.toString('utf8'))}`);
  const left = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('tinta-admin-'));
  if (left.length) fail(`temporary folders left: ${left.join(', ')}`);
  console.log('Save as administrator: OK');
  process.exit(0);
})().catch((err) => fail(err.stack || err.message));
