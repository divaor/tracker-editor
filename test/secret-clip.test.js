// electron/secretClip.cjs: the formats that keep a copied password out of clipboard histories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { rawFormat, secretFormats, writeSecret } = require('../electron/secretClip.cjs');
const { isConcealed } = require('../electron/clipHistory.cjs');

test('Windows: out of Win+V, the cloud clipboard and watchers (DWORD 0)', async () => {
  const f = secretFormats('pw', 'win32');
  assert.equal(f['text/plain'], 'pw');
  for (const name of ['ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard']) {
    const blob = f[rawFormat(name)];
    assert.ok(blob, name);
    assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [0, 0, 0, 0], name);
  }
});

test('macOS and Linux: the marks clipboard managers (and our history) skip', async () => {
  assert.ok(isConcealed(Object.keys(secretFormats('pw', 'darwin'))));
  const linux = secretFormats('pw', 'linux');
  assert.ok(isConcealed(Object.keys(linux)));
  assert.equal(await linux[rawFormat('x-kde-passwordManagerHint')].text(), 'secret');
});

test('a clipboard that refuses the formats gets the plain text', async () => {
  const wrote = [];
  class Item {
    constructor(formats) {
      this.formats = formats;
    }
  }
  const ok = await writeSecret({ write: async (items) => wrote.push(['items', Object.keys(items[0].formats)]), writeText: async (t) => wrote.push(['text', t]) }, Item, 'pw', 'linux');
  assert.equal(ok, true);
  assert.equal(wrote[0][0], 'items');
  const refused = await writeSecret({ write: async () => { throw new Error('no'); }, writeText: async (t) => wrote.push(['text', t]) }, Item, 'pw', 'win32');
  assert.equal(refused, false);
  assert.deepEqual(wrote.at(-1), ['text', 'pw']);
});
