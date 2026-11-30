// draw.io diagrams: names, texts, the frame's address and sandbox, the messages both ways, exports,
// and the page Tinta frames (its CSP and configuration: offline, embed mode).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  blankDiagram,
  decodeExport,
  diagramFileName,
  diagramLang,
  diagramState,
  diagramStem,
  editorUrl,
  EXPORTS,
  exportKind,
  exportName,
  FRAME_ALLOW,
  FRAME_COMMANDS,
  FRAME_SANDBOX,
  fromFrame,
  isDiagramName,
  isDiagramText,
  loadMessage,
  MAX_DIAGRAM_CHARS,
  pageId,
  toFrame,
  xmlProblem,
} from '../app/js/drawio.js';

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');

test('diagram names: .drawio, .dio, .drawio.xml (not the pictures draw.io also writes)', () => {
  for (const name of ['network.drawio', 'Network.DRAWIO', 'a.dio', 'flow.drawio.xml', 'C:\\docs\\arch\\web.drawio', 'remote://web-1/srv/x.drawio']) assert.ok(isDiagramName(name), name);
  for (const name of ['network.drawio.svg', 'network.drawio.png', 'network.xml', '.drawio', 'drawio', 'notes.md', 'x.drawio.locked', '', null]) assert.ok(!isDiagramName(name), String(name));
});

test('a new diagram’s name gets .drawio; the stem drops it', () => {
  assert.equal(diagramFileName('flow'), 'flow.drawio');
  assert.equal(diagramFileName('flow.drawio'), 'flow.drawio');
  assert.equal(diagramFileName('flow.dio'), 'flow.dio');
  assert.equal(diagramFileName('flow.'), 'flow.drawio');
  assert.equal(diagramFileName('  '), 'Diagram.drawio');
  assert.equal(diagramStem('network.drawio'), 'network');
  assert.equal(diagramStem('network.drawio.xml'), 'network');
  assert.equal(diagramStem('/a/b/v2.network.dio'), 'v2.network');
  assert.equal(exportName('network.drawio', 'svg'), 'network.svg');
  assert.equal(exportName('flow.drawio.xml', 'png'), 'flow.png');
});

test('a diagram’s text: mxfile or mxGraphModel at its root', () => {
  assert.ok(isDiagramText('<mxfile host="x"><diagram/></mxfile>'));
  assert.ok(isDiagramText('\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n<!-- made by hand -->\n<mxfile>\n</mxfile>'));
  assert.ok(isDiagramText('<mxGraphModel><root/></mxGraphModel>'));
  assert.ok(!isDiagramText('<svg xmlns="http://www.w3.org/2000/svg"/>'));
  assert.ok(!isDiagramText('<mxfiles/>'));
  assert.ok(!isDiagramText('# notes'));
  assert.ok(!isDiagramText(''));
});

test('an empty diagram: one page, LF, a final line break, a diagram by its own rules', () => {
  const text = blankDiagram({ id: 'abc' });
  assert.ok(text.startsWith('<mxfile host="Tinta">\n  <diagram id="abc" name="Page-1">'));
  assert.ok(text.endsWith('</mxfile>\n'));
  assert.ok(!text.includes('\r'));
  assert.deepEqual(diagramState(text), { kind: 'diagram' });
  assert.equal(xmlProblem(text), null);
  assert.match(pageId(), /^[\w-]{20}$/);
  assert.notEqual(blankDiagram(), blankDiagram(), 'pages get their own ids');
  assert.ok(blankDiagram({ id: 'a"b<' }).includes('id="a&quot;b&lt;"'));
});

test('xmlProblem: where the tags go wrong (comments, CDATA and quotes are not tags)', () => {
  assert.equal(xmlProblem('<a x="1 > 2"><b/><!-- <c> --><![CDATA[ <d> ]]></a>'), null);
  assert.deepEqual(xmlProblem('<a>\n<b>\n</a>'), { line: 3, message: '</a> where <b> (line 2) should be closed first.' });
  assert.deepEqual(xmlProblem('<a>\n  <b/>\n'), { line: 1, message: '<a> (line 1) is never closed.' });
  assert.equal(xmlProblem('</a>').message, '</a> closes a tag that is not open.');
  assert.equal(xmlProblem('<a><!-- x </a>').message, 'A comment is not finished.');
  assert.equal(xmlProblem('<a x="1"').message, 'A tag is not finished.');
  assert.equal(xmlProblem('<a/><b/>').message, 'More than one root element.');
  assert.equal(xmlProblem('<a> 1 < 2 </a>').message, 'A “<” that starts no tag (write &lt; in text).');
});

test('diagramState: blank, diagram, other, broken', () => {
  assert.deepEqual(diagramState(''), { kind: 'blank' });
  assert.deepEqual(diagramState('  \n'), { kind: 'blank' });
  assert.deepEqual(diagramState('# not one'), { kind: 'other' });
  const broken = diagramState('<mxfile>\n  <diagram>\n</mxfile>');
  assert.equal(broken.kind, 'broken');
  assert.equal(broken.problem.line, 3);
});

test('draw.io’s language: the setting, else the system’s when it is one draw.io has here', () => {
  assert.equal(diagramLang('', 'es-ES'), 'es');
  assert.equal(diagramLang('', 'pt-BR'), 'pt-br');
  assert.equal(diagramLang('', 'pt-PT'), 'pt');
  assert.equal(diagramLang('', 'de-DE'), 'en');
  assert.equal(diagramLang('en', 'es-MX'), 'en');
  assert.equal(diagramLang('pt', 'en-US'), 'pt');
  assert.equal(diagramLang(undefined, undefined), 'en');
});

test('the frame’s address: embed mode, JSON, the theme, the language; read-only is the lightbox', () => {
  const url = editorUrl({ dark: true, lang: 'es' });
  assert.ok(url.startsWith('vendor/drawio/tinta.html?'));
  const q = new URLSearchParams(url.split('?')[1]);
  assert.equal(q.get('embed'), '1');
  assert.equal(q.get('proto'), 'json');
  assert.equal(q.get('dark'), '1');
  assert.equal(q.get('lang'), 'es');
  assert.equal(q.get('lightbox'), null);
  assert.equal(new URLSearchParams(editorUrl({ readOnly: true, lang: 'xx' }).split('?')[1]).get('lightbox'), '1');
  assert.equal(new URLSearchParams(editorUrl({ lang: 'xx' }).split('?')[1]).get('lang'), 'en');
});

test('the sandbox never shares the app’s origin nor lets the frame move the window', () => {
  const flags = FRAME_SANDBOX.split(/\s+/);
  assert.ok(flags.includes('allow-scripts'));
  for (const never of ['allow-same-origin', 'allow-top-navigation', 'allow-top-navigation-by-user-activation', 'allow-top-navigation-to-custom-protocols', 'allow-modals', 'allow-forms'])
    assert.ok(!flags.includes(never), never);
  // Copy writes the clipboard; reading it is left to the paste event (a diagram never reads it by itself).
  assert.equal(FRAME_ALLOW, 'clipboard-write');
});

test('fromFrame: only the protocol’s events, with checked fields', () => {
  assert.deepEqual(fromFrame('{"event":"init"}'), { event: 'init' });
  assert.deepEqual(fromFrame({ event: 'autosave', xml: '<mxfile>\r\n</mxfile>', bounds: { x: 1 } }), { event: 'autosave', xml: '<mxfile>\n</mxfile>' });
  assert.deepEqual(fromFrame(JSON.stringify({ event: 'shortcut', command: 'save' })), { event: 'shortcut', command: 'save' });
  assert.deepEqual(fromFrame({ event: 'load', error: 'x'.repeat(900) }).error.length, 500);
  const png = `data:image/png;base64,${btoa('\x89PNG\r\n')}`;
  assert.deepEqual(fromFrame({ event: 'export', format: 'xmlpng', data: png, xml: '<mxfile/>' }), { event: 'export', xml: '<mxfile/>', data: png, format: 'xmlpng' });
  for (const bad of [
    null,
    42,
    'not json',
    '[]',
    { event: 'remoteInvoke', funtionName: 'x' },
    { event: 'autosave' },
    { event: 'autosave', xml: 12 },
    { event: 'autosave', xml: 'x'.repeat(MAX_DIAGRAM_CHARS + 1) },
    { event: 'shortcut', command: 'close-tab' },
    { event: 'shortcut', command: 'constructor' },
    { event: 'export', format: 'pdf', data: png },
    { event: 'export', format: 'png', data: 'javascript:alert(1)' },
    { event: 'export', format: 'svg', data: 'data:text/html;base64,PGI+' },
    { event: 'export', format: 'svg', data: 'data:image/svg+xml;utf8,<svg/>' },
  ])
    assert.equal(fromFrame(bad), null, JSON.stringify(bad)?.slice(0, 60));
  assert.deepEqual(Object.keys(FRAME_COMMANDS).sort(), ['quick-open', 'save']);
});

test('toFrame: the action and its known fields only, as draw.io’s JSON', () => {
  assert.equal(toFrame('export', { format: 'xmlsvg', theme: 'light', spinKey: 'export', evil: 1 }), '{"action":"export","format":"xmlsvg","spinKey":"export","theme":"light"}');
  assert.throws(() => toFrame('remoteInvoke', {}));
  const load = JSON.parse(loadMessage('<mxfile/>', { title: 'network.drawio' }));
  assert.deepEqual(load, { action: 'load', xml: '<mxfile/>', autosave: 1, title: 'network.drawio', noSaveBtn: 1, noExitBtn: 1, saveAndExit: 0 });
  assert.equal(JSON.parse(loadMessage('', { readOnly: true })).autosave, 0);
  assert.ok(isDiagramText(JSON.parse(loadMessage('  ')).xml), 'an empty file shows an empty diagram');
});

test('exports: SVG and PNG with the diagram inside, light; the answer read back', () => {
  assert.equal(EXPORTS.svg.format, 'xmlsvg');
  assert.equal(EXPORTS.png.format, 'xmlpng');
  assert.equal(exportKind('svg'), 'svg');
  assert.equal(exportKind('xmlsvg'), 'svg');
  assert.equal(exportKind('xmlpng'), 'png');
  assert.equal(exportKind('pdf'), null);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" content="&lt;mxfile&gt;">é</svg>';
  const b64 = Buffer.from(svg, 'utf8').toString('base64');
  assert.deepEqual(decodeExport(`data:image/svg+xml;base64,${b64}`), { text: svg });
  assert.deepEqual([...decodeExport(`data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64')}`).bytes], [0x89, 0x50, 0x4e, 0x47]);
  assert.equal(decodeExport('data:image/gif;base64,R0lG'), null);
  assert.equal(decodeExport('data:image/png;base64,***'), null);
});

test('the page Tinta frames: its own CSP, offline, no inline scripts, no eval', async () => {
  const page = await read('vendor-src/drawio/tinta.html');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(page)?.[1] ?? '';
  const directives = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(' ')]));
  assert.equal(directives['default-src'], "'none'");
  assert.equal(directives['script-src'], "'self'", 'scripts: its own files only (no unsafe-eval, no inline)');
  assert.equal(directives['connect-src'], "'self'", 'no requests anywhere else');
  assert.equal(directives['img-src'], "'self' data: blob:", 'no pictures from the network');
  assert.equal(directives['font-src'], "'self' data:");
  for (const k of ['frame-src', 'object-src', 'form-action', 'base-uri']) assert.ok(directives[k] === "'none'", k);
  assert.ok(!/https?:|\*/.test(csp), 'no host is allowed');
  assert.doesNotMatch(page, /<script(?![^>]*\bsrc=)[^>]*>/, 'no inline scripts');
  assert.match(page, /<meta name="referrer" content="no-referrer">/);
  assert.ok(page.indexOf('Content-Security-Policy') < page.indexOf('<script'), 'the CSP comes before any script');
});

test('draw.io’s configuration: embed mode and no network services, whatever the address says', async () => {
  const source = await read('vendor-src/drawio/PreConfig.js');
  const window = { urlParams: { dark: '1', lang: 'es', ui: 'simple', embed: '0', stealth: '0', plugins: '1', dev: '1', gitlab: 'https://evil.example', lightbox: 'yes' } };
  new Function('window', source)(window);
  const p = window.urlParams;
  assert.equal(p.dark, '1');
  assert.equal(p.lang, 'es');
  assert.equal(p.lightbox, undefined, 'a value it does not know is dropped');
  for (const [k, v] of Object.entries({ embed: '1', proto: 'json', stealth: '1', lockdown: '1', pwa: '0', plugins: '0', math: '0', noSaveBtn: '1', noExitBtn: '1' })) assert.equal(p[k], v, k);
  assert.equal(p.dev, undefined);
  assert.equal(p.gitlab, undefined);
  assert.equal(window.EXPORT_URL, null);
  const config = window.DRAWIO_CONFIG;
  assert.equal(config.compressXml, false);
  assert.equal(config.enableAi, false);
  assert.deepEqual(config.passThroughKeys.map((k) => k.command).sort(), Object.keys(FRAME_COMMANDS).sort());
  const post = await read('vendor-src/drawio/PostConfig.js');
  assert.match(post, /ICONSEARCH_PATH = null/);
});

test('the fetch script pins a tag and its commit, and keeps the license', async () => {
  const { DRAWIO, KEEP, OWN, SKIP } = await import('../scripts/drawio.mjs');
  assert.match(DRAWIO.tag, /^v\d+\.\d+\.\d+$/);
  assert.match(DRAWIO.commit, /^[0-9a-f]{40}$/);
  assert.equal(DRAWIO.repo, 'https://github.com/jgraph/drawio');
  assert.ok(KEEP.includes('js/app.min.js') && KEEP.includes('js/bootstrap.js') && KEEP.includes('resources/dia.txt'));
  assert.ok(!KEEP.some((k) => /^(WEB-INF|templates|math4|plugins)\/|service-worker|integrate|\.map$/.test(k)), 'nothing it does not need');
  assert.ok(SKIP.test('js/x.js.map'));
  assert.deepEqual(Object.keys(OWN).sort(), ['js/PostConfig.js', 'js/PreConfig.js', 'tinta.html']);
  const ignore = await read('.gitignore');
  assert.match(ignore, /^app\/vendor\/drawio\/$/m, 'never committed');
});
