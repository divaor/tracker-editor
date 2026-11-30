/*
 * Tinta's configuration of the draw.io editor (jgraph/drawio, Apache-2.0). scripts/drawio.mjs
 * copies it over draw.io's own js/PreConfig.js, which draw.io's bootstrap.js loads before
 * app.min.js on any host but draw.io's own.
 *
 * Of the URL's parameters only the looks are kept (dark, lang, ui, lightbox: each checked); the
 * rest is forced: embed mode with the JSON protocol (the app gives the diagram and takes it back),
 * no cloud storage, sign-ins, plugins, math, logging, service worker, AI or export server, no
 * buttons of its own to save or exit (the app saves). The page's CSP (tinta.html) refuses any
 * connection outside its own files whatever this says.
 */
(function () {
  var looks = { dark: /^[01]$/, lang: /^(en|es|pt|pt-br)$/, ui: /^(simple|min|kennedy|sketch)$/, lightbox: /^1$/ };
  var given = window.urlParams || {};
  var params = {};
  for (var key in looks) {
    if (Object.prototype.hasOwnProperty.call(given, key) && looks[key].test(String(given[key]))) params[key] = String(given[key]);
  }
  var forced = {
    embed: '1',
    proto: 'json',
    // No network: stealth and lockdown turn off Google Drive, OneDrive, GitHub, GitLab, Trello,
    // Microsoft 365, the picker, logging, the realtime cache and remote icons.
    stealth: '1',
    lockdown: '1',
    pwa: '0',
    plugins: '0',
    math: '0',
    sync: 'manual',
    noExitBtn: '1',
    noSaveBtn: '1',
    saveAndExit: '0',
    spin: '1',
    splash: '0',
    libraries: '1',
  };
  for (var name in forced) params[name] = forced[name];
  window.urlParams = params;
})();

window.DRAWIO_PUBLIC_BUILD = true;
// Exports are made here, never by a server.
window.EXPORT_URL = null;
window.DRAWIO_VIEWER_URL = null;
window.DRAWIO_LIGHTBOX_URL = null;
window.DRAW_MATH_URL = 'math4/es5';
window.DRAWIO_CONFIG = {
  // Plain XML (not deflated): readable as text in Tinta, and diffs in Git show what changed.
  compressXml: false,
  enableAi: false,
  enableChatGpt: false,
  aiActions: [],
  enableExportUrl: false,
  // Printing needs allow-modals, which the frame does not have (Tinta's ⋯ exports a picture).
  hideMenuItems: ['print'],
  // Keys that belong to Tinta: draw.io tells the app (an event 'shortcut' with the command), which
  // runs its own command. Ctrl+S saves the file; Ctrl+P opens Tinta's quick open (draw.io's print
  // cannot run in the sandboxed frame anyway).
  passThroughKeys: [
    { key: 's', ctrl: true, command: 'save' },
    { key: 'p', ctrl: true, command: 'quick-open' },
  ],
};
