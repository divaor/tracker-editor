// Offline support: precache the app shell and every CodeMirror language
// chunk (listed in vendor/cm/files.json), then serve network-first so updates
// show up immediately when online. GitHub and model requests are never intercepted.
// Text recognition (vendor/ocr/, about 9 MB), the terminal (vendor/xterm/,
// desktop only), the formatters (vendor/format/) and pdf.js (vendor/pdf/, about 6 MB) are
// cached the first time they are used. The diagram editor (vendor/drawio/, about 40 MB, in
// builds made after scripts/drawio.mjs; files.json lists it) is neither: it runs in a frame
// sandboxed without allow-same-origin, an opaque origin no service worker controls, so its
// files come from the server (and the browser's HTTP cache) every time.
const CACHE = 'editor-v0.66.1';
const INBOX = 'editor-inbox'; // shared files waiting for the app (see js/inbox.js)
const ASSETS = [
  './',
  'css/styles.css',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/icon-maskable.svg',
  'icons/icon.svg',
  'index.html',
  'capture.html',
  'help/guide.md',
  'snip.html',
  'js/ai.js',
  'js/app.js',
  'js/askFind.js',
  'js/askSources.js',
  'js/asyncConnection.js',
  'js/asyncLlm.js',
  'js/checklist.js',
  'js/commands.js',
  'js/crypto.js',
  'js/editor.js',
  'js/format.js',
  'js/formatter.js',
  'js/github.js',
  'js/inbox.js',
  'js/keybindings.js',
  'js/keys.js',
  'js/kv.js',
  'js/llm.js',
  'js/localFetch.js',
  'js/claude.js',
  'js/providers.js',
  'js/logtools.js',
  'js/main.js',
  'js/markdown.js',
  'js/model.js',
  'js/naming.js',
  'js/outline.js',
  'js/crumbs.js',
  'js/cursorState.js',
  'js/breadcrumbs.js',
  'js/minimap.js',
  'js/minimapLayout.js',
  'js/codeNav.js',
  'js/codeMenu.js',
  'js/comments.js',
  'js/commentView.js',
  'js/commentStore.js',
  'js/remoteApp.js',
  'js/remoteClient.js',
  'js/remoteRelay.js',
  'js/remoteWire.js',
  'js/commentActions.js',
  'js/comparePick.js',
  'js/compares.js',
  'js/lineDiff.js',
  'js/diffLayout.js',
  'js/diffView.js',
  'js/folderCompare.js',
  'js/folderList.js',
  'js/folderPick.js',
  'js/panes.js',
  'js/paneLayout.js',
  'js/columnSelect.js',
  'js/tabGroups.js',
  'js/tabStrip.js',
  'js/localRepo.js',
  'js/locked.js',
  'js/passwords.js',
  'js/effWords.js',
  'js/secretClip.js',
  'js/lockedTabs.js',
  'js/localData.js',
  'js/moveData.js',
  'js/tabViews.js',
  'js/textSize.js',
  'js/editKeys.js',
  'js/androidApp.js',
  'js/textBytes.js',
  'js/lineEndings.js',
  'js/newText.js',
  'js/platform.js',
  'js/ui/editBar.js',
  'js/ui/tabViews.js',
  'js/ui/sideBySide.js',
  'js/ui/fileIcon.js',
  'js/fileTypes.js',
  'js/problems.js',
  'js/indent.js',
  'js/ui/problems.js',
  'js/gitAssist.js',
  'js/fences.js',
  'js/fileSteps.js',
  'js/filesWork.js',
  'js/gitStatus.js',
  'js/gitGutter.js',
  'js/gitBlame.js',
  'js/gitFiles.js',
  'js/gitGraph.js',
  'js/gitHistory.js',
  'js/gitConflicts.js',
  'js/conflictView.js',
  'js/conflictActions.js',
  'js/mergeEditor.js',
  'js/gitState.js',
  'js/replace.js',
  'js/quickRows.js',
  'js/ui/symbols.js',
  'js/emmet.js',
  'js/htmlTools.js',
  'js/completion.js',
  'js/inlineSuggest.js',
  'js/nextEdits.js',
  'js/nextEditView.js',
  'js/symbolContext.js',
  'js/fileRefs.js',
  'js/runFile.js',
  'js/lsp.js',
  'js/lspTools.js',
  'js/ui/languageServers.js',
  'js/errorHelp.js',
  'js/existing.js',
  'js/ui/palette.js',
  'js/previews.js',
  'js/reader.js',
  'js/search.js',
  'js/searchPanel.js',
  'js/selectionAsk.js',
  'js/chats.js',
  'js/chatStore.js',
  'js/editorHelp.js',
  'js/semantic.js',
  'js/settings.js',
  'js/snippets.js',
  'js/speech.js',
  'js/store.js',
  'js/sync.js',
  'js/syncManager.js',
  'js/tabLock.js',
  'js/theme-boot.js',
  'js/tracker-model.js',
  'js/versions.js',
  'js/ui/askPanel.js',
  'js/ui/askSelection.js',
  'js/ui/chats.js',
  'js/ui/assistant.js',
  'js/ui/comments.js',
  'js/ui/remoteAccess.js',
  'js/ui/compare.js',
  'js/ui/compareFolderPick.js',
  'js/ui/compareTab.js',
  'js/ui/comparePicker.js',
  'js/ui/diffOptions.js',
  'js/ui/components.js',
  'js/ui/dialogs.js',
  'js/ui/encryption.js',
  'js/ui/filterBar.js',
  'js/ui/floatFile.js',
  'js/ui/history.js',
  'js/ui/help.js',
  'js/ui/keysCard.js',
  'js/ui/trash.js',
  'js/ui/twoPanes.js',
  'js/ui/phone.js',
  'js/ui/typeOut.js',
  'js/ui/icons.js',
  'js/ui/macro.js',
  'js/ui/diskDialogs.js',
  'js/diskTabs.js',
  'js/docBookmarks.js',
  'js/docSpeech.js',
  'js/compat.js',
  'js/pdfWorker.js',
  'js/capture.js',
  'js/capturePage.js',
  'js/snipPage.js',
  'js/ocr.js',
  'js/ocrEngine.js',
  'js/dictation.js',
  'js/dragOut.js',
  'js/where.js',
  'js/servers.js',
  'js/ui/servers.js',
  'js/folders.js',
  'js/archives.js',
  'js/folderIndex.js',
  'js/ui/folderMenu.js',
  'js/ui/folderPreview.js',
  'js/ui/archives.js',
  'js/ui/fullScreen.js',
  'js/ui/gitAssist.js',
  'js/ui/filesAssist.js',
  'js/ui/gitPanel.js',
  'js/ui/blame.js',
  'js/ui/gitHistory.js',
  'js/ui/conflicts.js',
  'js/ui/mergeView.js',
  'js/ui/tasks.js',
  'js/ui/dockerize.js',
  'js/ui/readAlong.js',
  'js/ui/voicePicker.js',
  'js/ui/folders.js',
  'js/ui/ocr.js',
  'js/ui/dictation.js',
  'js/ui/clipboardHistory.js',
  'js/ui/menu.js',
  'js/ui/listNav.js',
  'js/ui/locked.js',
  'js/ui/passwords.js',
  'js/ui/passwordVault.js',
  'js/ui/lineEndings.js',
  'js/ui/outline.js',
  'js/ui/usages.js',
  'js/ui/panels.js',
  'js/ui/preview.js',
  'js/ui/zoomable.js',
  'js/zoomView.js',
  'js/ui/readAloud.js',
  'js/ui/settingsView.js',
  'js/ui/tintaCommand.js',
  'js/ui/serverTinta.js',
  'js/ui/savedCompares.js',
  'js/ui/share.js',
  'js/ui/snippets.js',
  'js/ui/splitter.js',
  'js/ui/sidebar.js',
  'js/ui/tabs.js',
  'js/typing.js',
  'js/vault.js',
  'js/version.js',
  'manifest.webmanifest',
  'vendor/anthropic.js',
  'vendor/marked.js',
  'vendor/preact-htm.js',
  'vendor/purify.js',
  'vendor/qrcode.js',
  'js/terminalInput.js',
  'js/terminalTabs.js',
  'js/terminalSessions.js',
  'js/terminalPaths.js',
  'js/terminalSend.js',
  'js/terminalLinks.js',
  'js/serverCommand.js',
  'js/sshCommand.js',
  'js/testGutter.js',
  'js/dap.js',
  'js/debugTools.js',
  'js/debugGutter.js',
  'js/testRun.js',
  'js/tasks.js',
  'js/project.js',
  'js/dockerize.js',
  'js/terminals.js',
  'js/terminalsTabs.js',
  'js/ui/terminal.js',
  'js/ui/terminalKeys.js',
  'js/ui/terminalsTab.js',
  'js/ui/tests.js',
  'js/ui/debugPanel.js',
  'js/ui/folderSearch.js',
  'js/ui/properties.js',
  'js/ui/mirrors.js',
  'js/mirrors.js',
  'js/mirrorCheck.js',
  'js/mirrorFlow.js',
  'js/transfers.js',
  'js/ui/transfers.js',
  'js/docTypes.js',
  'js/documents.js',
  'js/unzip.js',
  'js/xmlLite.js',
  'js/pdfDoc.js',
  'js/docs/common.js',
  'js/docs/docx.js',
  'js/docs/epub.js',
  'js/docs/fb2.js',
  'js/docs/odf.js',
  'js/docs/pptx.js',
  'js/docs/rtf.js',
  'js/docs/xlsx.js',
  'js/ui/documentView.js',
  'js/drawio.js',
  'js/ui/diagramView.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(ASSETS);
      try {
        const chunks = await (await fetch('vendor/cm/files.json', { cache: 'no-cache' })).json();
        await cache.addAll(chunks.map((f) => `vendor/cm/${f}`));
      } catch {
        // Languages are cached the first time they are used instead.
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== INBOX).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Android's Share menu posts text and files here (share_target in the
// manifest); they wait in the inbox until the app opens and takes them.
async function receiveShare(request) {
  try {
    const form = await request.formData();
    const inbox = await caches.open(INBOX);
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const files = form.getAll('files').filter((f) => typeof f !== 'string' && f.size > 0);
    const at = (path) => new URL(path, self.registration.scope).href;
    const meta = {
      title: String(form.get('title') ?? ''),
      text: String(form.get('text') ?? ''),
      url: String(form.get('url') ?? ''),
      files: files.map((f, i) => ({ name: f.name || `shared-${i + 1}.txt`, type: f.type, key: at(`inbox/${id}/${i}`) })),
    };
    await Promise.all(files.map((f, i) => inbox.put(meta.files[i].key, new Response(f))));
    await inbox.put(at(`inbox/${id}.json`), new Response(JSON.stringify(meta), { headers: { 'content-type': 'application/json' } }));
  } catch (err) {
    console.warn('Could not keep the shared items', err);
  }
  return Response.redirect(new URL('./#/inbox', self.registration.scope).href, 303);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/share-target')) {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  // A navigate-mode Request cannot be re-fetched with an init object, so use its URL.
  const network = request.mode === 'navigate' ? fetch(request.url, { cache: 'no-cache' }) : fetch(request, { cache: 'no-cache' });
  event.respondWith(
    network
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === 'navigate') return caches.match('index.html');
        return Response.error();
      }),
  );
});
