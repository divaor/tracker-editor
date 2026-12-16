import { html, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from '../vendor/preact-htm.js';
import { createEditorHost, findLanguage, guessLanguage, PLAIN_TEXT } from './editor.js';
import { documentKind } from './docTypes.js';
import { onLaunchFiles, takeShared } from './inbox.js';
import { cleanModelName, filingMessages, isUntitled, MIN_NAMING_TEXT, nameFromHeading, namingMessages, parseFiling, uniqueName } from './naming.js';
import { llmClient } from './semantic.js';
import { connectionOf } from './providers.js';
import { completionMessages } from './completion.js';
import { nextEditMessages } from './nextEdits.js';
import { hoverParts, pickIdentifiers, SYMBOLS_WAIT, symbolsBlock, whereLabel } from './symbolContext.js';
import { fileLink, parseRoute, safeName } from './model.js';
import { fileVersions, versionName } from './versions.js';
import { formatDateTime } from './format.js';
import { previewKind } from './previews.js';
import { FORMATTABLE, formatText, formatterFor, guessFormatter } from './formatter.js';
import { getReaderState, onReaderState, setReaderHighlighter, startReading, stopReading, toggleReading } from './reader.js';
import { getSettings, isLocal, isSyncConfigured, onSettings, resolvedTheme, saveSettings } from './settings.js';
import { cleanEntries, cleanSavedSessions, entryLabel, entryOf, MAX_SESSION, notOpen, recordOfSaved, sessionOf, sessionSummary, terminalsTabName, withRecent } from './terminalSessions.js';
import { dropTerminalOutputs, endTerminalsTab, isTerminalsRecord, openTerminalsTabs, pruneTerminalOutputs, runOffer, saveTerminalsTabs, startTerminalsTab, terminalsTabStarted } from './terminalsTabs.js';
import { serverDraftOf } from './sshCommand.js';
import { diskKey, fileKey, flush, parseKey, repoKey, setEolFallback, store } from './store.js';
import { diskAvailable, diskReadOnly, openDiskFiles, recheckServerTabs, reloadDiskTab, saveDiskTab, setSaveQuestions, unwatchDisk, watchDiskTabs } from './diskTabs.js';
import { convertEndings, eolChoices, EOL_NAMES, fileEolOf, keepEols, mixedWords, saveTarget, writeFormat } from './lineEndings.js';
import { childOf, defaultEol, hereEol, newTextFile } from './newText.js';
import { withEols } from './textBytes.js';
import { connIcon, connLabel, hasShell, isContentPath, isRemotePath, KINDS, kindOfKey, remoteAddress, remoteParts, remoteRoot, toRemoteUri } from './where.js';
import { onServers, placeKinds, refreshPlaceKinds, refreshServers, server, servers, watchServers } from './servers.js';
import { HostKeyDialog, PromptDialog, ServerDialog, SshImportDialog } from './ui/servers.js';
import { activeTerminal, allTerminals, applyTerminalFont, focusedTerminal, focusTerminal, localShells, moveTerminalTo, nextEnd, onTerminals, openTerminal, PANEL, terminalFontSize, terminalOfElement, terminalTextSize, renameTerminal, retheme, runAndWait, runInTerminal, setActiveTerminal, setKeyHandler, setPathHandler, setRefHandler, setToggleHandler, showTerminalOn, splitTerminals, terminalFolder, terminals, terminalsAvailable, terminalText, terminalVariables, typeInTerminal, typeTerminalText, terminalShown as terminalOnScreen, terminalLabel, unsplitTerminals } from './terminals.js';
import { commandText, sendAt } from './terminalSend.js';
import { closeFloat, floatAvailable, floatFile, floatingKey, refreshFloat } from './ui/floatFile.js';
import { createCommentActions } from './commentActions.js';
import { commentsOf, dropComments, keepsComments, moveComments, onComments } from './commentStore.js';
import { CommentCard, CommentsPanel } from './ui/comments.js';
import { parseRunCommands, quoteFor, runCommandFor, runLine, wslPath } from './runFile.js';
import { detectFramework, firstMessageLine, FRAMEWORKS, looksLikeTestFile, parseOutput, parseReport, placeFailures, reportExt, summaryText, testAt, testCommand, testLanguage, testsInFile, testStates } from './testRun.js';
import { TestsPanel } from './ui/tests.js';
import { createDebugger } from './dap.js';
import { allOff, cleanBreakpoints, cleanWatches, debugAdapterFor, DEBUG_FRAMEWORKS, movedBreakpoints, setAllEnabled, toggleBreakpoint, updateBreakpoint, withBreakpoints } from './debugTools.js';
import { BreakpointDialog, DebugPanel, debugStatus, SetupDebuggerDialog } from './ui/debugPanel.js';
import { taskLine } from './tasks.js';
import { createProjects, heldFor, PROJECT_FILE, PROJECT_TEMPLATE, typeOf, withProjectRun } from './project.js';
import { TasksDialog } from './ui/tasks.js';
import { DockerizeDialog } from './ui/dockerize.js';
import { offlineBuildLine, reviewQuestion } from './dockerize.js';
import { findFileRefs, pastedPath, resolveRef } from './fileRefs.js';
import { claudeAppPrompt, claudeAppUrl, codeAround, errorContextText, EXPLAIN_ERROR, explainProblemAction, fixForErrorAction, fixProblemsAction } from './errorHelp.js';
import { savedSessionItems, TerminalAgain, TerminalPanel } from './ui/terminal.js';
import { TerminalCommandsDialog, TerminalKeys } from './ui/terminalKeys.js';
import { MAX_TERMINAL_FONT, MIN_TERMINAL_FONT, TERMINAL_FONT } from './terminalInput.js';
import { useMedia } from './ui/phone.js';
import { SavedTerminalSessionsDialog, SaveTerminalSessionDialog, TerminalsTab } from './ui/terminalsTab.js';
import { createLanguageServers } from './lsp.js';
import { applyTextEdits, changedLanguages, changedLines, codeActionRows, editPlan, formatFirst, languageOptions, lineOf, locations, textChanges, uriPath } from './lspTools.js';
import { Menu } from './ui/menu.js';
import { listingRows, placeCrumbs } from './crumbs.js';
import { minimapShown } from './minimapLayout.js';
import { parentPath } from './folderPick.js';
import { LanguageServersPanel, ReferencesPanel, RenameSymbolDialog, SetupServerDialog, WorkspaceEditDialog } from './ui/languageServers.js';
import { BranchDialog, GitInitDialog, GitPanel } from './ui/gitPanel.js';
import { ServerTintaDialog } from './ui/serverTinta.js';
import { BlameCard } from './ui/blame.js';
import { GitAssist } from './ui/gitAssist.js';
import { FilesAssist } from './ui/filesAssist.js';
import { createFilesWork } from './filesWork.js';
import { CHANGES_FILES, cleanCommitMessage, commitMessageMessages } from './gitAssist.js';
import { gitError, mergeRequestLink, stageBlock } from './gitStatus.js';
import { historyName, relIn } from './gitHistory.js';
import { createConflictActions } from './conflictActions.js';
import { refreshAllGit, refreshGit } from './gitState.js';
import { FolderSearchPanel } from './ui/folderSearch.js';
import { AskPanel } from './ui/askPanel.js';
import { findResults, measure, parseFindPlan, parsePick, pickMessages, plainPlan, planMessages, questionOf, rankMeasured, wantsPick } from './askFind.js';
import { askPicture, diskPlace, docSources, foundLabel, itemSources, searchedWords, syncedSources, tabKeyOf, trackerItemUrl } from './askSources.js';
import { FOUND, groupOf } from './tabGroups.js';
import { chats } from './chatStore.js';
import { PropertiesDialog } from './ui/properties.js';
import { lastSyncText, mirror as mirrorById, onMirrors, watchMirrors as watchMirrorStatus } from './mirrors.js';
import { MirrorDeletesDialog, MirrorDialog, MirrorHistoryDialog, MirrorsDialog, TransferDialog } from './ui/mirrors.js';
import { createMirrorActions } from './mirrorFlow.js';
import { createTerminalLinkActions } from './terminalLinks.js';
import { createServerCommand } from './serverCommand.js';
import { onTransfers, watchTransfers } from './transfers.js';
import { TransfersCard } from './ui/transfers.js';
import { baseName, besideSettings, claudeText, folderLabel, inPlaceSettings, isImageName, isWithin, openPlacement, opensHere, pushRecent, remapPath, samePath, upOf, withCurrent } from './folders.js';
import { folderOfPath, nearestTabs } from './comparePick.js';
import { clampFont, DEFAULT_FONT, pinchFont, stepFont } from './textSize.js';
import { keyboardState } from './editKeys.js';
import { draggedPaths, draggedTab, dropped, isOwnDrop } from './dragOut.js';
import { dataClient, getSyncState, movedTo, onSyncResult, onSyncState, syncNow } from './syncManager.js';
import { setCursor as reportCursor, useCursor } from './cursorState.js';
import { emptyVault, isVaultText, mergeVaults, parseVault, serializeVault } from './passwords.js';
import { clearSecret, copySecret } from './secretClip.js';
import { VaultView } from './ui/passwordVault.js';
import { PasswordGeneratorDialog } from './ui/passwords.js';
import { isTextAttachment, matchesScope, projectKey, projectList } from './tracker-model.js';
import { AssistantPanel } from './ui/assistant.js';
import { dismissToast, Toasts, toast } from './ui/components.js';
import { ChecklistDialog, FileDialog, SendDialog } from './ui/dialogs.js';
import { Icon } from './ui/icons.js';
import { QuickOpen, SearchPanel } from './ui/panels.js';
import { Preview } from './ui/preview.js';
import { HelpDialog } from './ui/help.js';
import { CompareView } from './ui/compare.js';
import { CompareTab } from './ui/compareTab.js';
import { CompareFolderDialog } from './ui/compareFolderPick.js';
import { SaveCompareDialog, SavedComparesDialog } from './ui/savedCompares.js';
import { canSave, sameSides } from './compares.js';
import { ComparePicker } from './ui/comparePicker.js';
import { binName, revealInFolders, runInFolders, showSectionInView } from './ui/folders.js';
import { ConvertEolDialog, EncodingSaveDialog, MixedSaveDialog } from './ui/lineEndings.js';
import { HistoryPanel } from './ui/history.js';
import { TrashDialog } from './ui/trash.js';
import { LockedFile } from './ui/encryption.js';
import { DocumentView } from './ui/documentView.js';
import { DiagramView, diagramEditor } from './ui/diagramView.js';
import { blankDiagram, diagramLang, exportName, EXPORTS, isDiagramName } from './drawio.js';
import { movedBookmarks } from './docBookmarks.js';
import { TypeOutPanel } from './ui/typeOut.js';
import { SnippetPicker } from './ui/snippets.js';
import { AssistBubble, AssistPanel } from './ui/askSelection.js';
import { resultExtension } from './selectionAsk.js';
import { OutlinePanel } from './ui/outline.js';
import { UsagesPanel } from './ui/usages.js';
import { ProblemsPanel } from './ui/problems.js';
import { DeclarationPicker, SymbolSearch } from './ui/symbols.js';
import { CommandPalette } from './ui/palette.js';
import { SYNTAX_LANGUAGES } from './problems.js';
import { DASHED_LANGUAGES, declarationKind, findDefinition, isMemberAt, lineStart, occurrences, wordAt } from './codeNav.js';
import { codeMenuItems, EDIT_KEYS } from './codeMenu.js';
import { COMMAND_LIST } from './commands.js';
import { FilterBar } from './ui/filterBar.js';
import { MacroDialog } from './ui/macro.js';
import { CloseDiskDialog, ReloadDiskDialog } from './ui/diskDialogs.js';
import { ClipboardHistory } from './ui/clipboardHistory.js';
import { OcrDialog } from './ui/ocr.js';
import { DictationBar, dictationSupported } from './ui/dictation.js';
import { joinDictated } from './dictation.js';
import { appendToInbox, findInbox, INBOX_NAME } from './capture.js';
import { snippetNameFrom } from './snippets.js';
import { linkName, resolveLink } from './outline.js';
import { prepareTyping, typingDelay } from './typing.js';
import { isSealed } from './crypto.js';
import { createLockedTabs, shownNameOf } from './lockedTabs.js';
import { idleMinutesOf, innerName, isLockedName, isLockedText, lockedName, lockText } from './locked.js';
import { ChangePasswordDialog, LockFileDialog, LockScreen, NewLockedDialog, RemoveLockDialog } from './ui/locked.js';
import { decodeFor, encodeFor, lock, onVault, openText, setUpVault, unlock, vaultState } from './vault.js';
import { ReadAloudBar } from './ui/readAloud.js';
import { EditBar, LineMenu } from './ui/editBar.js';
import { ShareDialog } from './ui/share.js';
import { SettingsView } from './ui/settingsView.js';
import { Sidebar } from './ui/sidebar.js';
import { Splitter } from './ui/splitter.js';
import { FileBar, StatusBar, SyncBadge, TabBar } from './ui/tabs.js';
import { FolderGroupDialog } from './ui/tabViews.js';
import { SideBySideDialog } from './ui/sideBySide.js';
import { activeFor, folderGroupOf, loadRoots, rememberFolders, sectionFolders, tabViewState } from './tabViews.js';
import { MAX_EXTRA, dragSizes, evenSizes, nextUnshown, paneSizes, panesThatFit, withSizes } from './paneLayout.js';
import { stepView, suggestedProject, viewKey } from './tabGroups.js';
import { isAndroidApp, isDesktopApp, isRemoteMode } from './platform.js';
import { missingComputer } from './remoteApp.js';
import { startRelay } from './remoteRelay.js';
import { readPairingLink } from './remoteWire.js';
import { PairWith, RemoteAsks, RemoteNotice } from './ui/remoteAccess.js';
import { EDITOR_COMMANDS, combosOf, formatCombo, typesText } from './keybindings.js';
import { commandOfEvent, isMacKeys, keyContext, shownKeys, startKeys } from './keys.js';

/** Why the model panel does not open on an encrypted file: its text and name never go to the model. */
const ENCRYPTED_NOT_SENT = 'This file is encrypted: its text and its name never go to the model.';
const LOCKED_NOT_SENT = 'This file is locked with a password: its text and its name never go to the model.';

// Files locked with a password (locked.js): the open ones' keys and texts, in this page's memory
// only (lockedTabs.js), and the editor host they open in.
let editorHost = null;
// A password vault open (passwords.js): when the last one locks, a password copied from it comes off the clipboard.
let vaultWasOpen = false;
const locks = createLockedTabs({
  host: () => editorHost,
  onChange: () => {
    window.dispatchEvent(new Event('locked:change'));
    const vaultOpen = locks.openKeys().some((k) => isVaultText(locks.plainOf(k)));
    if (vaultWasOpen && !vaultOpen) clearSecret();
    vaultWasOpen = vaultOpen;
  },
  onLost: (key, why) =>
    toast(why === 'unlocked' ? `${tabName(key)} is not locked any more: its lock was taken off elsewhere.` : `${tabName(key)} changed elsewhere and is locked with another password now, so it locked here.`, { timeout: 9000 }),
});
/** Everything typed into open locked tabs sealed and in the store (main.js, before another tab takes over). */
export const settleLocked = () => locks.settled().catch(() => {});
// A file with no line break yet gets the line endings of its place and kind (newText.js).
setEolFallback((path, text) => defaultEol(path, text).eol);
/** The line endings of a tab's copy written out: a file's own, else those for its kind on this computer (or at `path`). */
const copyEol = (key, c, path = null) => {
  const k = parseKey(key);
  const d = k?.kind === 'disk' ? store.diskTab(k.path) : null;
  return d ? (saveTarget(d)?.eol ?? d.eol ?? 'lf') : defaultEol(path ?? c.name, c.text).eol;
};
/** Whether a disk tab's file is locked with a password: its text, or its name (".locked") says so. */
const lockedDisk = (path) => isLockedName(path) || isLockedText(store.diskTab(path)?.text);
/**
 * Whether a tab's text and name stay in the editor (never to the model, a language server, Git's
 * blame, an index): an encrypted note, or a file locked with a password, open here or not.
 */
const isPrivateKey = (key) => {
  const k = parseKey(key ?? '');
  if (k?.kind === 'file') {
    const f = store.get(k.id);
    return Boolean(f?.encrypted || store.isSealed(k.id) || store.isLocked(k.id) || locks.isOpen(key));
  }
  if (k?.kind === 'disk') return lockedDisk(k.path) || locks.isOpen(key);
  return false;
};
/** Why a private tab's text does not go to the model. */
const notSentWhy = (key) => (locks.isLocked(key) || (parseKey(key ?? '')?.kind === 'disk' && lockedDisk(parseKey(key).path)) ? LOCKED_NOT_SENT : ENCRYPTED_NOT_SENT);

const isNarrow = () => matchMedia('(max-width: 860px)').matches;

// What the model may file a note under: your projects, and the tags in use (most used first).
function filingChoices() {
  const projects = projectList(store.live(), store.projects());
  const counts = new Map();
  for (const f of store.live()) for (const t of f.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return { projects, tags: [...counts].sort((a, b) => b[1] - a[1]).map(([t]) => t) };
}

/** Asks the model to file a text: { name, project, tags } (name only when `name`), or null. */
async function askFiling(text, { ext = '', name = true } = {}) {
  const { llm } = getSettings();
  const choices = filingChoices();
  const reply = await llmClient().chat({ model: llm.chatModel, messages: filingMessages(text, { ext, name, ...choices }), purpose: name ? 'name' : 'file', signal: AbortSignal.timeout?.(60000), temperature: 0.2 });
  return parseFiling(reply, { ...choices, ext: ext || 'txt' });
}

// "Platform · #sql #reports"
const filedAs = ({ project, tags }) => [project, tags.map((t) => `#${t}`).join(' ')].filter(Boolean).join(' · ');
const looksBinary = (text) => text.slice(0, 8000).includes('\u0000');
// "Error invoking remote method 'disk:read': Error: This is not a text file." → "This is not a text file."
const ipcMessage = (err) => String(err?.message ?? err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

/** The bytes of a file in the data repo (a PDF or other document attached in the tracker). */
async function repoBytes(path) {
  const { client, branch, local } = await dataClient();
  const got = await client.getFileBytes(path, branch || undefined);
  if (!got) throw new Error(local ? `${path} is not in the data on this computer (yet).` : `${path} is not in ${getSettings().owner}/${getSettings().repo} (yet). Try syncing.`);
  return got.bytes;
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Phones: the breadcrumbs left as they are do not show there.
const PHONE_QUERY = () => typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches;
/** Whether the breadcrumbs show now: turned on, or left as they are and not on a phone. */
const crumbsShown = (s) => s.breadcrumbs === true || (s.breadcrumbs !== false && !PHONE_QUERY());

/** Everything the components need, in one place. */
// The folders open in Folders, for quick open: [{ dir, label, kind }] (desktop only).
const folderRoots = (settings) =>
  window.desktop?.folders
    ? withCurrent(settings.folderSections, settings.folder).map((dir) =>
        isRemotePath(dir) ? { dir, kind: 'remote', label: server(remoteParts(dir).id)?.name ?? 'Server' } : { dir, kind: 'disk', label: folderLabel(dir) },
      )
    : [];
/** The name a tab shows: a synced file's, a tracker document's, a file's on disk. */
const tabName = (key) => {
  const k = parseKey(key);
  if (k?.kind === 'file') return store.get(k.id)?.name ?? 'file';
  if (k?.kind === 'repo') return store.repoTab(k.path)?.name ?? k.path.split('/').pop();
  if (k?.kind === 'disk') return k.path.split(/[\\/]/).pop();
  return String(key);
};
// A path as "folder/inside/it" when it is in one of the folders open in Folders, else as it is.
const relInFolders = (path, settings) => {
  const root = folderRoots(settings).find((r) => path.startsWith(`${r.dir.replace(/[\\/]+$/, '')}/`) || path.startsWith(`${r.dir.replace(/[\\/]+$/, '')}\\`));
  return root ? `${root.label}/${path.slice(root.dir.replace(/[\\/]+$/, '').length + 1).replace(/\\/g, '/')}` : path;
};
// Where a file is, under its name in Compare with… and the comparison: its folder (on a
// server, with the server's name), "My files · project", "Tracker · item".
const placeOfPath = (path) => {
  if (!isRemotePath(path)) return folderOfPath(path);
  const { id, path: inside } = remoteParts(path);
  return `${server(id)?.name ?? 'Server'}: ${folderOfPath(inside)}`;
};
const placeOfKey = (key) => {
  const k = parseKey(key);
  if (k?.kind === 'disk') return placeOfPath(k.path);
  if (k?.kind === 'file') return ['My files', store.get(k.id)?.project].filter(Boolean).join(' · ');
  if (k?.kind === 'repo') return ['Rumbo', store.doc(k.path)?.item.title].filter(Boolean).join(' · ');
  return '';
};

// The document shown as it looks in the open tab, when it reads aloud: { listen } (ui/documentView.js).
let docReader = null;
// The Markdown preview's reading (ui/preview.js), used by Alt+R while the preview hides the text.
let previewReader = null;
// The diagram shown in the open tab, once draw.io loaded it: { key, export(kind) } (ui/diagramView.js).
let diagramApi = null;

function useActions({ hostRef, setView, setPanel, setDialog, setSidebar, setCompare, setUsagesOf, setSearchSeed }) {
  return useMemo(() => {
    const activeFile = () => {
      const key = parseKey(store.session.active);
      return key?.kind === 'file' ? store.get(key.id) : null;
    };
    // The open tab with its latest text: an editor file or a tracker document.
    const activeInfo = (key = store.session.active) => {
      const k = parseKey(key);
      if (!k) return null;
      hostRef.current?.flushAll();
      // A file locked with a password: its text as the editor has it while it is open here ('' while locked; `locked`).
      const lockedText = () => (locks.isOpen(key) ? (hostRef.current?.stateOf(key)?.doc.toString() ?? locks.plainOf(key) ?? '') : '');
      if (k.kind === 'file') {
        const f = store.get(k.id);
        if (f && locks.isLocked(key)) return { key, kind: 'file', id: f.id, name: f.name, language: f.language, project: f.project, tags: f.tags, dirty: f.dirty, text: lockedText(), locked: true };
        return f && { key, kind: 'file', id: f.id, name: f.name, language: f.language, project: f.project, tags: f.tags, dirty: f.dirty, text: store.text(f.id) };
      }
      if (k.kind === 'disk') {
        const d = store.diskTab(k.path);
        if (d && locks.isLocked(key)) return { key, kind: 'disk', path: k.path, name: innerName(d.name), language: '', project: '', tags: [], dirty: d.dirty, text: lockedText(), locked: true };
        return d && { key, kind: 'disk', path: k.path, name: d.name, language: '', project: '', tags: [], dirty: d.dirty, text: d.text };
      }
      const tab = store.repoTab(k.path);
      return tab && { key, kind: 'repo', path: k.path, name: tab.name, language: '', project: store.doc(k.path)?.project ?? '', tags: store.doc(k.path)?.tags ?? [], dirty: tab.dirty, text: tab.text };
    };
    // Where the data is: on this device (local mode) or GitHub's repo.
    const syncedClient = async () => {
      const { client, branch } = await dataClient();
      return { client, branch: branch || undefined };
    };
    const actions = {
      toast,
      /** A new tab (its id). `focus: false` leaves the keyboard closed on phones (dictation). */
      newFile({ focus = true, ...fields } = {}) {
        const scope = getSettings().projectScope;
        // In the view of one group, the new file belongs to it: filed under its project, or put in it.
        const vs = tabViewState();
        const only = vs.view?.length === 1 && vs.view[0] !== 'pinned' ? vs.view[0] : null;
        const viewProject = only?.startsWith('p:') ? vs.nameOf(only) : '';
        const project = fields.project ?? (viewProject || (scope.length === 1 && scope[0].startsWith('project:') ? (projectList(store.live(), store.projects()).find((p) => `project:${p.key}` === scope[0])?.name ?? '') : ''));
        const id = store.create({ ...fields, project });
        if (only && !only.startsWith('p:') && only !== 'notes') store.assignGroup(fileKey(id), only);
        setView('editor');
        if (isNarrow()) setSidebar(false);
        if (focus) setTimeout(() => hostRef.current?.focus(), 30);
        return id;
      },
      // Ids starting with "r:" are tracker documents (files elsewhere in the data repo).
      openFile(id, position = {}) {
        if (id.startsWith('r:')) return actions.openRepoFile(id.slice(2), position);
        const { line, column, length } = position;
        if (!store.get(id)) {
          toast('That file is not on this device yet. Sync, then try again.', { kind: 'error' });
          return;
        }
        if (isNarrow()) setSidebar(false);
        // Already in a pane beside the main one: go there.
        if (store.session.panes.includes(fileKey(id)) && !isNarrow() && !line && hostRef.current?.focusKey(fileKey(id))) return setView('editor');
        store.open(fileKey(id));
        setView('editor');
        if (line) setTimeout(() => hostRef.current?.reveal(line, column, length), 60);
      },
      /** Opens several files at once (Find in files): [{ id, line, column, length }], the first in front at its line. */
      async openFiles(list) {
        if (!list.length) return;
        hostRef.current?.flushAll();
        for (const f of list) {
          if (f.id.startsWith('r:')) await actions.openRepoFile(f.id.slice(2));
          else if (store.get(f.id)) store.open(fileKey(f.id), { silent: true });
        }
        const [first] = list;
        await actions.openFile(first.id, { line: first.line, column: first.column, length: first.length });
        // On a phone the panel covers the file.
        if (isNarrow()) setPanel(null);
        if (list.length > 1) toast(`Opened ${list.length} files`);
      },
      async openRepoFile(path, { line, column, length } = {}) {
        // A PDF, Word or other document attached in the tracker: shown as it looks (its bytes read when shown).
        const docKind = documentKind(path.split('/').pop());
        if (!docKind && !isTextAttachment({ path })) {
          toast(`${path.split('/').pop()} is not text: open it in the tracker.`, { kind: 'error' });
          return;
        }
        if (docKind) {
          store.openRepoFile({ path, text: '', sha: '', doc: docKind });
          setView('editor');
          if (isNarrow()) setSidebar(false);
          return;
        }
        const doc = store.doc(path);
        const tab = store.repoTab(path);
        if (tab && (tab.dirty || (doc && tab.baseSha === doc.sha))) store.open(repoKey(path));
        else {
          // The downloaded copy when there is one (works offline), else from GitHub.
          let file = doc && store.hasDocText(doc.sha) ? { text: store.cachedDocText(doc.sha), sha: doc.sha } : null;
          if (!file) {
            try {
              const { client, branch, local } = await dataClient();
              file = await client.getFile(path, branch || undefined);
              if (!file) throw new Error(local ? `${path} is not in the tracker's files on this computer.` : `${path} is not in ${getSettings().owner}/${getSettings().repo}.`);
            } catch (err) {
              toast(err.message, { kind: 'error' });
              return;
            }
          }
          store.openRepoFile({ path, text: file.text, sha: file.sha });
          if (tab) hostRef.current?.replaceText(repoKey(path), file.text);
        }
        setView('editor');
        if (isNarrow()) setSidebar(false);
        if (line) setTimeout(() => hostRef.current?.reveal(line, column, length), 60);
      },
      /** A click on a tab: a pane's tab is focused there, any other shows in the main pane. */
      activate(key) {
        setView('editor');
        if (store.session.panes.includes(key) && !isNarrow() && hostRef.current?.focusKey(key)) return;
        store.open(key);
      },
      /** Shows a tab in the main pane (from a pane beside it too: they swap). */
      showInMain(key) {
        store.open(key);
        setView('editor');
      },
      closeMany(keys) {
        for (const key of keys) actions.close(key);
      },
      close(key, { discard = false, settled = false } = {}) {
        const k = parseKey(key);
        // A locked file on disk: what was typed is sealed and in its tab first, so "not saved" is known.
        if (k?.kind === 'disk' && locks.isOpen(key) && !settled) return void locks.settled(key).then(() => actions.close(key, { discard, settled: true }));
        // The open tab closed in a view: its neighbor in the view comes next, not one from elsewhere.
        const vs = store.session.active === key && store.session.view ? tabViewState() : null;
        const shown = vs ? [...vs.keys, ...vs.guests].filter((x) => !store.session.panes.includes(x)) : [];
        const file = k?.kind === 'file' ? store.get(k.id) : null;
        if (k?.kind === 'compare' && store.compare(k.id)?.dirty && !discard && !confirm('Close the comparison? Your edits in it that are not saved go.')) return;
        // A Terminals tab: its terminals end (asked first while some run); Ctrl+Shift+T brings them back as they were.
        if (k?.kind === 'compare' && isTerminalsRecord(store.compare(k.id))) {
          const open = terminals(k.id).filter((t) => !t.exited);
          if (open.length && !discard && !confirm(`Close “${store.compare(k.id).name || 'Terminals'}”? Its ${open.length === 1 ? 'terminal ends' : `${open.length} terminals end`}${open.some((t) => t.tmux) ? ' (on servers, their tmux sessions too)' : ''}. Ctrl+Shift+T opens ${open.length === 1 ? 'it' : 'them'} again in ${open.length === 1 ? 'its folder' : 'their folders'}.`)) return;
          endTerminalsTab(k.id);
        }
        if (k?.kind === 'disk') {
          hostRef.current?.flushAll();
          // Unsaved changes to a file on disk: ask first.
          if (store.diskTab(k.path)?.dirty && !discard) return setDialog({ type: 'closeDisk', key });
          unwatchDisk(k.path);
        }
        hostRef.current?.drop(key);
        // A locked file's key goes with its tab (what was typed was passed on as the editor let go of it).
        locks.forget(key);
        if (getReaderState().key === key) stopReading();
        store.close(key);
        if (vs) {
          const rest = shown.filter((x) => x !== key && store.session.open.includes(x));
          const next = rest[Math.min(Math.max(shown.indexOf(key), 0), rest.length - 1)] ?? null;
          if (store.session.active !== next) store.setTabView(store.session.view, next, viewKey);
        }
        // Empty untitled tabs are not worth keeping (a locked one is not empty).
        if (file && /^new \d+$/.test(file.name) && !store.text(file.id).trim() && !store.isLocked(file.id) && !file.sha) store.remove(file.id);
      },
      reopenClosed: () => store.reopenClosed() || toast('No closed tabs to reopen'),
      // Ctrl+Tab: through the tabs the bar shows.
      cycleTab(step) {
        const { active, side } = store.session;
        const vs = tabViewState();
        const open = [...vs.keys, ...vs.guests].filter((k) => k !== side);
        if (!open.length || (open.length === 1 && open[0] === active)) return;
        const at = open.indexOf(active);
        store.open(open[at === -1 ? 0 : (at + step + open.length) % open.length]);
      },
      // ---- Tab views: which groups of tabs the bar shows ----
      /** Shows these groups (null: all tabs), with the tab last open in that view. */
      setTabView(view) {
        const vs = tabViewState();
        store.setTabView(view, activeFor(view, vs), viewKey);
        setView('editor');
      },
      stepTabView(step) {
        const vs = tabViewState();
        actions.setTabView(stepView(vs.view, vs.groups, step));
      },
      /** Only the open tab's group. */
      onlyActiveGroup() {
        const key = store.session.active;
        if (key) actions.setTabView([tabViewState().groupOfKey(key)]);
      },
      moveToGroup(key, group) {
        store.assignGroup(key, group);
        const name = group ? tabViewState().nameOf(group) : '';
        toast(group ? `Moved to ${name}` : 'Back in its own group', { timeout: 2500 });
      },
      tabViews: () => window.dispatchEvent(new CustomEvent('tabs:views')),
      moveActiveToGroup: () => store.session.active && window.dispatchEvent(new CustomEvent('tabs:move', { detail: { key: store.session.active } })),
      /** A folder as a tab group: linked to a project, its color. */
      folderGroup: (path) => setDialog({ type: 'folderGroup', path }),
      /** Folders: only the tabs of a folder shown there (its picked folder's group). */
      showFolderTabs: (section) => actions.setTabView([folderGroupOf(section).id]),
      remove(id) {
        const previous = store.remove(id);
        hostRef.current?.drop(fileKey(id));
        if (previous) toast(`Moved “${previous.file.name}” to the trash`, { action: { label: 'Undo', run: () => store.restore(previous) } });
      },
      patch(id, patch) {
        store.patch(id, patch);
        const file = store.get(id);
        if (file && ('name' in patch || 'language' in patch)) hostRef.current?.setLanguage(fileKey(id), file.name, file.language);
      },
      run: (name) => {
        if (name === 'format' || name === 'formatJson') return actions.formatDocument();
        try {
          hostRef.current?.run(name);
        } catch (err) {
          toast(err.message, { kind: 'error' });
        }
      },
      /**
       * Format document (Shift+Alt+F): the selection, or the whole file, by its kind (formatter.js);
       * an edit Ctrl+Z takes back. Text with no known kind is formatted when it looks like JSON or XML.
       */
      // ---- Code: declarations and usages in the open file ----
      /** The name at the cursor in the pane typed in last: { ctx, word, from, to }, or null (says why). */
      codeWord() {
        const ctx = hostRef.current?.codeContext();
        if (!ctx) return null;
        const w = wordAt(ctx.text, ctx.pos, { dashes: DASHED_LANGUAGES.has(ctx.language) });
        if (!w) toast('Put the cursor on a name first.');
        return w && { ctx, ...w };
      },
      /** Goes to where the name at the cursor is declared (F12); on the declaration, lists its usages. */
      goToDefinition() {
        const w = actions.codeWord();
        if (!w) return;
        // obj.name, self.name: where the object gets it (self.name = …) before a local of that name.
        const found = findDefinition(w.ctx.text, w.word, w.from, undefined, { member: isMemberAt(w.ctx.text, w.from) });
        if (!found) return actions.declarationElsewhere(w.word, w.ctx.key);
        if (found.from === w.from) return actions.findUsages();
        hostRef.current.selectRanges([found]);
      },
      /** Lists where the name at the cursor is used in this file (Shift+F12). */
      findUsages() {
        const w = actions.codeWord();
        if (!w) return;
        setUsagesOf({ word: w.word });
        setPanel('usages');
      },
      /** Selects every use of the name at the cursor, to retype them all at once (F2). */
      renameSymbol() {
        const w = actions.codeWord();
        if (w) actions.selectOccurrences(w.word, w.from);
      },
      /** Selects every use of `word` in the pane typed in last (the main cursor on the one at or after `near`). */
      selectOccurrences(word, near = null, key = null) {
        const ctx = hostRef.current?.codeContext(key);
        const found = ctx ? occurrences(ctx.text, word) : [];
        if (!found.length) return toast(`“${word}” is not in this file.`);
        const at = near ?? ctx.pos;
        hostRef.current.selectRanges(found, Math.max(0, found.findIndex((o) => o.to >= at)), ctx.key);
        toast(found.length > 1 ? `${found.length} × “${word}” selected: type the new name. Esc leaves one cursor.` : `“${word}” is used only here.`);
      },
      /** Selects `from`–`to` in the pane typed in last, or the one showing `key` (a usage). */
      revealRange: (from, to = from, key = null) => hostRef.current?.selectRanges([{ from, to }], 0, key),
      /** Goes to an outline entry ({ line, title }) in the pane typed in last, its name selected. */
      revealSymbol(entry) {
        const ctx = hostRef.current?.codeContext();
        if (!ctx) return;
        const from = lineStart(ctx.text, entry.line);
        const lineText = ctx.text.slice(from, ctx.text.indexOf('\n', from) === -1 ? undefined : ctx.text.indexOf('\n', from));
        const at = lineText.indexOf(entry.title);
        hostRef.current.selectRanges([at === -1 ? { from, to: from } : { from: from + at, to: from + at + entry.title.length }]);
      },
      /** Lists the classes, functions and sections of this file to jump to (Ctrl+P, then @). */
      gotoSymbol: () => setDialog({ type: 'quickOpen', query: '@' }),
      /** Ctrl+T: a class, function or section in any file (yours, and those in the folders open in Folders). */
      gotoSymbolAll: (query = '') => setDialog({ type: 'symbols', query }),
      /** Opens a place: { id } of your files or { path } on disk or a server, at line and column; `title` is selected there. */
      openAt(place) {
        const position = { line: place.line, column: place.column ?? 1, length: place.title?.length ?? 0 };
        return place.id ? actions.openFile(place.id, position) : actions.openDiskPath(place.path, position);
      },
      /**
       * F12 when the name is not declared in the open file: your other files, then the files in the
       * folders open in Folders (read in the main process). One place opens; several are listed.
       */
      async declarationElsewhere(word, fromKey) {
        const places = [];
        for (const f of store.live()) {
          if (fileKey(f.id) === fromKey) continue;
          const text = store.text(f.id);
          if (!text.includes(word)) continue;
          for (const o of occurrences(text, word, { limit: 500 })) {
            if (declarationKind(o.text, o.column, word) === 'strong') places.push({ id: f.id, fileName: f.name, line: o.line, column: o.column, text: o.text.trim().slice(0, 200) });
          }
        }
        const roots = folderRoots(getSettings());
        if (roots.length && window.desktop?.code) {
          toast(`Looking for “${word}” in your folders…`, { key: 'declarations', timeout: 4000 });
          const found = await window.desktop.code.declarations(roots.map((r) => r.dir), word).catch(() => ({ found: [] }));
          dismissToast('declarations');
          const here = fromKey?.startsWith('d:') ? fromKey.slice(2) : '';
          // The nearest to the open file first (the most of its path in common).
          const near = (p) => {
            let n = 0;
            while (n < p.length && p[n] === here[n]) n++;
            return n;
          };
          places.push(...found.found.filter((f) => f.path !== here).sort((a, b) => near(b.path) - near(a.path)));
        }
        if (!places.length) {
          return toast(`No declaration of “${word}” found in this file, your files${roots.length ? ' or your folders' : ''}.`, { key: 'declarations', action: { label: 'Find in all files', run: () => actions.findEverywhere(word) }, timeout: 8000 });
        }
        if (places.length === 1) return actions.openAt({ ...places[0], title: word });
        setDialog({ type: 'declarations', word, places: places.slice(0, 60) });
      },
      /** Find in files with `word` as a whole word. */
      findEverywhere(word) {
        setSearchSeed({ query: word, wholeWord: true, at: Date.now() });
        setPanel('search');
      },

      /** `key`: a tab shown in a pane (the text right-clicked), else the open one. */
      async formatDocument({ key } = {}) {
        const now = activeInfo(typeof key === 'string' ? key : undefined);
        if (!now) return;
        const disk = now.kind === 'disk' ? store.diskTab(now.path) : null;
        if (diskReadOnly(disk)) return toast(disk.readOnly ? 'This file is read-only here: the app it came from does not let it be saved.' : 'This tab is read-only (followed, or the end of a large file).');
        if ((now.kind === 'file' && store.isSealed(now.id)) || locks.isClosed(now.key)) return;
        const sel = hostRef.current?.selectionInfo();
        const part = sel && sel.key === now.key && sel.from !== sel.to ? sel : null;
        const source = part ? part.text : now.text;
        if (!source.trim()) return;
        const formatter = formatterFor(now.name, findLanguage(now.name, now.language)?.name ?? '') ?? guessFormatter(source);
        // A language server that formats: first, unless the editor's own are chosen (Settings), or alone.
        // Per language when Settings says so (the tab's server's language).
        if ((formatFirst(getSettings(), actions.lspEntryOf?.(now.key), now.kind === 'disk' ? actions.projectNow?.(now.path)?.settings : null) !== 'builtin' || !formatter) && (await actions.formatWithServer?.(now.key, part))) return;
        if (!formatter) return toast(`No formatter for this kind of file. Pick its language in the status bar; these can be formatted: ${FORMATTABLE}.`, { timeout: 8000 });
        if (source.length > 5 * 1024 * 1024 && !['json', 'xml'].includes(formatter.kind)) return toast('This is too large to format here.');
        const { tabSize = 4 } = getSettings();
        let out;
        try {
          out = await formatText(source, formatter, { tabSize });
        } catch (err) {
          toast(`Not formatted as ${formatter.label}: ${err.message}`, { kind: 'error', timeout: 9000 });
          if (!part && err.line) hostRef.current?.reveal(err.line, err.column ?? 1, 1);
          return;
        }
        if (part) out = out.replace(/\n$/, '');
        if (out === source) return toast(`Already formatted (${formatter.label})`);
        const done = part ? hostRef.current?.replaceRange(now.key, part.from, part.to, part.text, out) : hostRef.current?.setTextAsEdit(now.key, out);
        if (!done) return toast('The text changed meanwhile; format it again.');
        toast(`Formatted ${part ? 'the selection ' : ''}as ${formatter.label}`, { action: { label: 'Undo', run: () => hostRef.current?.run('undo') } });
      },
      reveal: (line, column, length) => hostRef.current?.reveal(line, column, length),
      selectionText: () => hostRef.current?.selectionText() ?? '',
      sync: () => syncNow(),
      async importFiles(fileList) {
        let added = 0;
        // Images: their text is read instead.
        const images = fileList.filter((f) => f.type?.startsWith('image/'));
        if (images.length) actions.readImages(images.map((blob) => ({ blob, name: blob.name || 'Image' })));
        for (const f of fileList.filter((x) => !images.includes(x))) {
          if (f.size > 5 * 1024 * 1024) {
            toast(`${f.name} is larger than 5 MB`, { kind: 'error' });
            continue;
          }
          const text = await f.text();
          if (looksBinary(text)) {
            toast(`${f.name} is not a text file`, { kind: 'error' });
            continue;
          }
          actions.newFile({ name: safeName(f.name), text: text.replace(/\r\n?/g, '\n') });
          added++;
        }
        if (added > 1) toast(`Added ${added} files`);
        return added;
      },
      // Text or files shared from another app: each becomes a new file that syncs like the rest.
      async importShared({ title = '', text = '', url = '', files = [] }) {
        const added = files.length ? await actions.importFiles(files) : 0;
        const body = [text.trim(), url && !text.includes(url) ? url : ''].filter(Boolean).join('\n\n');
        if (body) {
          const name = title.trim() ? safeName(title.trim().slice(0, 80)) : undefined;
          actions.newFile({ name, text: body, language: (name && findLanguage(name)) ? '' : (guessLanguage(body) ?? '') });
        }
        if (added + (body ? 1 : 0) === 1) toast('Saved what you shared as a new file. It syncs like your other files.');
      },
      async openFromDisk() {
        if (window.desktop?.openFiles) {
          const files = await window.desktop.openFiles();
          for (const f of files) actions.newFile({ name: safeName(f.name), text: f.text.replace(/\r\n?/g, '\n') });
          return;
        }
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.onchange = () => actions.importFiles([...input.files]);
        input.click();
      },
      async saveCopy() {
        const key = parseKey(store.session.active);
        if (!key) return;
        // A locked note's copy stays locked: its locked text, as "<name>.locked".
        const locked = key.kind === 'file' && store.isLocked(key.id);
        const name = key.kind === 'file' ? (locked ? lockedName(store.get(key.id)?.name ?? 'file') : store.get(key.id)?.name) : store.repoTab(key.path)?.name;
        const text = key.kind === 'file' ? (locked ? store.lockedText(key.id) : store.text(key.id)) : store.repoTab(key.path)?.text;
        // With this computer's line endings (a locked note's stays as it is: its text is the locked one).
        if (window.desktop?.saveFile) {
          const saved = await window.desktop.saveFile(name, text, { eol: locked ? 'lf' : hereEol() });
          if (saved) toast(`Saved a copy to ${saved}`);
        } else download(name, locked ? text : withEols(text, defaultEol(name, text).eol));
      },
      activeFile,
      activeInfo,

      /** The model suggests a project and tags for the active file (Undo puts back what it had). */
      async suggestFiling() {
        const now = activeInfo();
        if (now?.kind !== 'file') return;
        if (isPrivateKey(now.key)) return toast(notSentWhy(now.key));
        const { llm } = getSettings();
        if (!llm.enabled || !llm.chatModel) return toast('Turn on the model in Settings first.', { kind: 'error' });
        if (!now.text.trim()) return toast('Write something first: the model files a note by what it says.');
        toast('Asking the model…', { timeout: 2500 });
        let filing;
        try {
          filing = await askFiling(now.text, { ext: findLanguage(now.name, now.language)?.extensions?.[0] ?? '', name: false });
        } catch (err) {
          return toast(err.message, { kind: 'error' });
        }
        const file = store.get(now.id);
        if (!file || (!filing?.project && !filing?.tags.length)) return toast('The model had no project or tags to suggest.');
        const before = { project: file.project, tags: file.tags };
        const next = { project: filing.project || file.project, tags: filing.tags.length ? filing.tags : file.tags };
        actions.patch(file.id, next);
        toast(`Filed under ${filedAs(next)}`, { action: { label: 'Undo', run: () => actions.patch(file.id, before) } });
      },

      // ---- Asking the model about the selection (Ctrl+K) ----

      /** What the model panel asks about: the selection of the pane typed in last, or its whole file. */
      assistContext() {
        const host = hostRef.current;
        host?.flushAll();
        const sel = host?.selectionInfo();
        if (!sel) return toast('Open a file first.'), null;
        const k = parseKey(sel.key);
        const file = k.kind === 'file' ? store.get(k.id) : null;
        if (isPrivateKey(sel.key)) return toast(notSentWhy(sel.key)), null;
        const name = file?.name ?? (k.kind === 'disk' ? store.diskTab(k.path) : store.repoTab(k.path))?.name ?? '';
        const language = findLanguage(name, file?.language)?.name ?? '';
        const whole = sel.from === sel.to;
        const text = whole ? sel.doc() : sel.text;
        if (!text.trim()) return toast('There is nothing to ask about yet.'), null;
        return { key: sel.key, from: whole ? 0 : sel.from, to: whole ? sel.docLength : sel.to, text, whole, name, language };
      },
      /** The open file's name and language, for questions about the editor (nothing of its text), or null. */
      openFileInfo() {
        const k = parseKey(store.session.active ?? '');
        if (!k) return null;
        const file = k.kind === 'file' ? store.get(k.id) : null;
        if (isPrivateKey(store.session.active)) return null;
        const name = file?.name ?? (k.kind === 'disk' ? store.diskTab(k.path) : store.repoTab(k.path))?.name ?? '';
        return name ? { name, language: findLanguage(name, file?.language)?.name ?? '' } : null;
      },
      /** The model's new version of the text (for `action`), as a comparison to accept, keep as a new file, or copy. */
      proposeReplacement(context, text, action) {
        const label = action.label;
        if (store.session.active !== context.key) store.open(context.key);
        const asNewFile = () => {
          setCompare(null);
          const base = context.name.replace(/\.[^.]+$/, '') || 'Untitled';
          const ext = resultExtension(action) || /\.([^.]+)$/.exec(context.name)?.[1] || 'txt';
          actions.newFile({ name: uniqueName(safeName(`${base} - ${label}.${ext}`), store.live().map((f) => f.name)), text });
        };
        const accept = () => {
          setCompare(null);
          setTimeout(() => {
            if (!hostRef.current?.replaceRange(context.key, context.from, context.to, context.text, text)) {
              toast('The text changed meanwhile, so it was left as it is. Ask again, or copy the new version.', { kind: 'error' });
              return;
            }
            toast(`${label}: done`, { action: { label: 'Undo', run: () => hostRef.current?.run('undo') } });
          }, 0);
        };
        setCompare({
          key: context.key,
          name: context.name,
          language: context.language,
          left: { label: context.whole ? 'Now' : 'The selection now', text: context.text },
          right: { label, text },
          actions: [
            { label: 'Accept', icon: 'check', primary: true, run: accept },
            { label: 'As a new file', icon: 'filePlus', run: asNewFile },
            { label: 'Copy', icon: 'copy', run: () => navigator.clipboard.writeText(text).then(() => toast('Copied')) },
          ],
        });
      },
      /** An answer put below the text it is about. */
      insertAfter(context, answer) {
        if (store.session.active !== context.key) store.open(context.key);
        setTimeout(() => {
          // After the text it was about where it is now (the file may have changed since: a chat kept
          // from earlier); the whole file's end for a whole file; the end when the text is not there.
          const doc = hostRef.current?.stateOf(context.key)?.doc.toString();
          let to = context.to;
          if (doc !== undefined) {
            if (context.whole) to = doc.length;
            else if (doc.slice(context.from, context.to) !== context.text) {
              const at = doc.indexOf(context.text);
              to = at >= 0 ? at + context.text.length : doc.length;
            }
          }
          if (!hostRef.current?.insertBelow(context.key, to, answer)) return toast('The file is not open any more. Copy the answer instead.', { kind: 'error' });
          toast('Added below', { action: { label: 'Undo', run: () => hostRef.current?.run('undo') } });
        }, 0);
      },
      /** An answer from the model panel kept as a Markdown note. */
      answerAsNote(context, label, answer) {
        const quote = context.text.length > 600 ? `${context.text.slice(0, 600)}…` : context.text;
        const name = uniqueName(safeName(`${label} - ${context.name.replace(/\.[^.]+$/, '')}.md`), store.live().map((f) => f.name));
        actions.newFile({ name, text: `# ${label}: ${context.name}\n\n\`\`\`\n${quote}\n\`\`\`\n\n${answer}\n` });
      },

      // ---- Files on disk (desktop) ----

      async openDiskFiles() {
        if (!diskAvailable()) return toast('Editing files on disk works in the desktop app.', { kind: 'error' });
        const problems = await openDiskFiles();
        setView('editor');
        for (const p of problems) toast(p, { kind: 'error' });
      },
      /** Ctrl+S: saves a file on disk, or syncs. */
      async saveOrSync() {
        hostRef.current?.flushAll();
        const k = parseKey(store.session.active);
        if (k?.kind !== 'disk') return syncNow();
        await actions.saveDisk(k.path);
      },
      async saveDisk(path, { force = false, asAdmin = false } = {}) {
        hostRef.current?.flushAll();
        // A locked file: what was typed is sealed first (the file gets only its locked text).
        await locks.settled(diskKey(path));
        // Saved as administrator once: the next saves go straight to the system's question.
        const elevated = Boolean(window.desktop?.disk?.writeElevated) && (asAdmin || Boolean(store.diskTab(path)?.asAdmin));
        try {
          const result = await saveDiskTab(path, { force, elevated });
          if (result === 'saved' && elevated) toast('Saved as administrator.', { key: `admin:${path}` });
          if (result === 'denied') actions.saveDeniedNote(path);
          if (result === 'declined') toast('Not saved: no permission was given.', { key: `admin:${path}` });
          // A test file: its tests' marks follow what was saved.
          if (result === 'saved') actions.refreshTests?.(diskKey(path));
          // Inside a mirror: uploaded when it says so, else its note looked at again.
          if (result === 'saved') actions.mirrorAfterSave?.(path);
          if (result === 'saved' && path.split(/[\\/]/).pop() === '.tracker-editor.json') actions.projectSaved?.();
          if (result === 'conflict') {
            const conn = isRemotePath(path) ? server(remoteParts(path).id) : null;
            const where = !conn ? 'on disk' : conn.protocol === 'docker' ? 'in the container' : conn.protocol === 'wsl' ? 'in WSL' : 'on the server';
            toast(`The file changed ${where} since you opened it, so it was not saved. Reload it, or keep yours and save over it.`, { kind: 'error', timeout: 10000 });
          }
          return result;
        } catch (err) {
          // A server that cannot be reached: the file bar says so, with Reconnect.
          if (!store.diskTab(path)?.offline) toast(ipcMessage(err), { kind: 'error', timeout: 8000 });
          return 'error';
        }
      },
      /** A save this user may not do: why, and Save as administrator where the system can ask. */
      saveDeniedNote(path) {
        const denied = store.diskTab(path)?.denied;
        const name = baseName(path);
        if (denied?.readOnly) {
          return toast(`“${name}” is marked read-only, so it was not saved. Clear Read-only in its Properties (Explorer), then save again.`, { kind: 'error', timeout: 10000, key: `admin:${path}` });
        }
        if (!denied?.elevate || !window.desktop?.disk?.writeElevated) {
          return toast(`You do not have permission to save “${name}”, so it was not saved. Save a copy elsewhere (Ctrl+Shift+S), or change the file's permissions.`, { kind: 'error', timeout: 10000, key: `admin:${path}` });
        }
        toast(`You do not have permission to save “${name}”. ${denied.words}`, {
          kind: 'error',
          timeout: 15000,
          key: `admin:${path}`,
          action: { label: 'Save as administrator', run: () => actions.saveDisk(path, { asAdmin: true }) },
        });
      },
      /** The open disk tab saved as administrator (command save-admin, the file bar's ⋯). */
      saveAsAdmin(path = parseKey(store.session.active)?.kind === 'disk' ? parseKey(store.session.active).path : null) {
        if (!path) return toast('Saving as administrator is for files on this computer.');
        if (isRemotePath(path) || isContentPath(path)) return toast('Files on servers and from other apps are saved as their own user, not as administrator.');
        if (!window.desktop?.disk?.writeElevated) return toast('Saving as administrator works in the desktop app.');
        return actions.saveDisk(path, { asAdmin: true });
      },
      /** Files written elsewhere (Folders' Line endings): their open tabs without unsaved edits read them again. */
      reloadCleanDiskTabs(paths) {
        for (const p of paths ?? []) if (store.diskTab(p) && !store.diskTab(p).dirty) actions.reloadDisk(p);
      },
      /** Folders' Line endings: the picked files and folders counted, then converted to `eol` ('crlf' or 'lf'). */
      convertEolIn(paths, eol) {
        if (!window.desktop?.folders?.eolScan) return toast('Converting the line endings of files in a folder works in the desktop app.');
        if (!paths?.length) return;
        setDialog({ type: 'convertEol', paths, eol });
      },
      async reloadDisk(path) {
        try {
          // A document: its view reads it again too.
          const tab = store.diskTab(path);
          if (tab?.doc) store.diskPatch(path, { reloads: (tab.reloads ?? 0) + 1 });
          hostRef.current?.replaceText(diskKey(path), await reloadDiskTab(path));
        } catch (err) {
          toast(err.message, { kind: 'error' });
        }
      },
      /** Follow mode (tail -f): new lines appear as they are written; the tab is read-only meanwhile. */
      followDisk(path, on) {
        const tab = store.diskTab(path);
        if (!tab) return;
        if (on && lockedDisk(path)) return toast('A file locked with a password is not followed.');
        if (on && tab.dirty) return toast('Save or reload the file first: following shows the file as it is on disk.');
        store.diskPatch(path, { follow: on });
        hostRef.current?.setReadOnly(diskKey(path), on || tab.truncated || tab.readOnly);
        if (on) actions.reloadDisk(path).then(() => hostRef.current?.appendText(diskKey(path), '', { follow: true }));
      },
      /** A file that changed on disk while edited here: what is on disk (left) against your edits. */
      async compareDisk(path) {
        hostRef.current?.flushAll();
        const tab = store.diskTab(path);
        if (!tab) return;
        // A locked file is not shown side by side: keep yours (save over it) or take the one on disk.
        if (lockedDisk(path)) {
          return toast(`${tab.name} changed on disk while you edited it here. It is locked, so the two are not compared: reload it, or keep yours and save over it.`, {
            timeout: 12000,
            action: { label: 'Keep mine and save', run: () => actions.saveDisk(path, { force: true }) },
          });
        }
        let onDisk;
        try {
          onDisk = (await window.desktop.disk.read(path)).text;
        } catch (err) {
          return toast(err.message, { kind: 'error' });
        }
        if (store.session.active !== diskKey(path)) store.open(diskKey(path));
        setCompare({
          key: diskKey(path),
          name: tab.name,
          language: '',
          left: { label: isRemotePath(path) ? 'On the server now' : 'On disk now', text: onDisk },
          right: { label: 'Your edits', text: tab.text },
          actions: [
            { label: 'Use the disk version', icon: 'rotate', run: () => (setCompare(null), actions.reloadDisk(path)) },
            { label: 'Keep mine and save', icon: 'save', primary: true, run: () => (setCompare(null), actions.saveDisk(path, { force: true })) },
          ],
        });
      },
      /** Shows a file in the file explorer; one on a server, in the folders view at its folder. */
      showOnDisk(path) {
        if (!isRemotePath(path)) return window.desktop?.disk?.show?.(path);
        actions.showInFolders(path.slice(0, path.lastIndexOf('/')) || remoteRoot(remoteParts(path).id));
      },
      /** A file on disk or a server with its own program (on the phone: an app of the person's choice). */
      async openOutside(path) {
        if (isContentPath(path)) return actions.openWithApp(path);
        try {
          await window.desktop.folders.openExternal(path);
        } catch (err) {
          toast(ipcMessage(err), { kind: 'error' });
        }
      },
      /** A document's text, as its view read it: the tab's text (search, the model, "As text"). */
      documentText(path, text) {
        const tab = store.diskTab(path);
        if (!tab?.doc || tab.text === text) return;
        store.diskPatch(path, { text });
        hostRef.current?.replaceText(diskKey(path), text);
      },
      /** A document shown as text in the editor (to select, search, copy), or as it looks again. */
      documentAsText(path, on) {
        if (!store.diskTab(path)?.doc) return;
        store.diskPatch(path, { asText: on });
      },
      /** Android: a file from another app, opened with an app of the person's choice. */
      async openWithApp(path) {
        try {
          await window.desktop.android.openWith(path, '');
        } catch (err) {
          toast(err.message, { kind: 'error' });
        }
      },
      /** Connects to a server again (its tabs are looked at again when it is back). */
      async reconnectServer(id) {
        try {
          await window.desktop.remote.connect(id);
        } catch (err) {
          actions.cannotConnect(id, err, () => actions.reconnectServer(id));
        }
      },
      /**
       * Why a server or a place could not be opened; a Docker container that is not running can
       * be started from the toast (then `again`).
       */
      cannotConnect(id, err, again) {
        const conn = server(id);
        const text = ipcMessage(err);
        if (conn?.protocol === 'docker' && /is not running|is paused/.test(text) && window.desktop?.remote?.startContainer) {
          return toast(text, {
            kind: 'error',
            timeout: 12000,
            action: {
              label: 'Start it',
              run: async () => {
                try {
                  await window.desktop.remote.startContainer(conn.container);
                  again();
                } catch (startErr) {
                  toast(ipcMessage(startErr), { kind: 'error', timeout: 8000 });
                }
              },
            },
          });
        }
        toast(text, { kind: 'error', timeout: 8000 });
      },
      /**
       * Opens a Docker container or a WSL distribution (`kind`): the dialog that lists them. Where
       * this computer has none of that kind, says why.
       */
      async pickPlace(kind) {
        if (!window.desktop?.remote?.places) return toast('Docker containers and WSL distributions open in the desktop app.');
        const kinds = await refreshPlaceKinds({ fresh: !placeKinds()[kind] });
        if (!kinds[kind]) {
          return toast(kind === 'wsl' ? (window.desktop.platform === 'win32' ? 'WSL is not installed on this computer (wsl --install sets it up).' : 'WSL distributions are on Windows only.') : 'Docker is not on this computer: install Docker Desktop (or the docker command line), then try again.', { timeout: 8000 });
        }
        setDialog({ type: 'server', conn: { protocol: kind } });
      },
      /**
       * Adds a server ({}), or edits one. `back`: the dialog to come back to when it closes;
       * `onSaved(conn, open)` instead of opening it in Folders (Save and open) or the toast.
       */
      editServer: (conn = {}, { back = null, onSaved = null } = {}) => setDialog({ type: 'server', conn, back, onSaved }),
      /** Servers from ~/.ssh/config. */
      importSshConfig: () => setDialog({ type: 'sshImport' }),
      /** Properties (and permissions) of a file or folder here or on a server. */
      showProperties: (path) => setDialog({ type: 'properties', path }),

      // ---- Mirrors: a server folder kept the same as one here ----
      newMirror: (draft) => setDialog({ type: 'mirror', draft }),
      editMirror: (m) => setDialog({ type: 'mirror', draft: m }),
      showMirrors: () => setDialog({ type: 'mirrors' }),
      reviewMirror: (id) => setDialog({ type: 'mirrorDeletes', id }),
      /** Syncs a mirror now (connecting), and says what it did. */
      async syncMirror(id, opts = {}) {
        try {
          const summary = await window.desktop.mirrors.sync(id, opts);
          const done = lastSyncText({ uploaded: summary.uploaded, downloaded: summary.downloaded, deletedLocal: summary.deletedLocal, deletedRemote: summary.deletedRemote, conflicts: summary.conflicts.length });
          if (summary.errors.length) toast(`Synced, but not everything: ${summary.errors[0]}${summary.errors.length > 1 ? ` (and ${summary.errors.length - 1} more)` : ''}`, { kind: 'error', timeout: 12000 });
          else if (summary.waiting.length) setDialog({ type: 'mirrorDeletes', id });
          else toast(done ? `Synced: ${done}.` : 'Synced: nothing to change.', { timeout: summary.conflicts.length ? 12000 : 4000 });
          if (summary.conflicts.length) toast(`${summary.conflicts[0].rel.split('/').pop()} changed on both sides: yours kept its name, the server’s is next to it as “${summary.conflicts[0].copy.split('/').pop()}”.`, { timeout: 15000 });
          window.dispatchEvent(new CustomEvent('folders:reload'));
        } catch (err) {
          toast(ipcMessage(err), { kind: 'error', timeout: 10000 });
        }
      },
      /**
       * Files copied in another app (Explorer, Finder) and pasted here (desktop): opened where
       * they are, as tabs (folders in the folders view; pictures are left to `onImage`).
       * True when they were taken.
       */
      openPastedFiles(files) {
        const disk = window.desktop?.disk;
        if (!disk?.openPasted) return false;
        const given = files.filter((f) => disk.pathOf(f) && !isImageName(f.name));
        if (!given.length) return false;
        disk
          .openPasted(given)
          .then((n) => !n && toast('Nothing to open: the files pasted are not on this computer any more.', { kind: 'error' }))
          .catch((err) => toast(ipcMessage(err), { kind: 'error' }));
        return true;
      },
      /** A path pasted into the text (desktop): it stays pasted, and opening it is offered. */
      offerPastedPath(path) {
        if (!window.desktop?.disk?.openTyped) return;
        toast(`You pasted a path. Open ${baseName(path)}?`, { action: { label: 'Open', run: () => actions.openTypedPath(path) }, timeout: 8000 });
      },
      /** A path pasted or typed: the file as a tab, a folder in the folders view (asked first when new here). */
      async openTypedPath(path) {
        try {
          // $n: a variable Tinta's terminals said ($n = 'D:\work'), before the environment's.
          const result = await window.desktop.disk.openTyped(path, { vars: terminalVariables().vars });
          if (result?.missing) toast(`Not found: ${path}`, { kind: 'error' });
        } catch (err) {
          toast(ipcMessage(err), { kind: 'error' });
        }
      },
      /** A folder here or on a server in the folders view (connecting to the server first). */
      async showFolder(path) {
        try {
          if (isRemotePath(path)) await window.desktop.remote.connect(remoteParts(path).id);
          actions.showInFolders(path);
        } catch (err) {
          toast(ipcMessage(err), { kind: 'error', timeout: 8000 });
        }
      },
      /** Opens a server (or a place) in the folders view. */
      async openServer(id, { beside = false } = {}) {
        try {
          const { root } = await window.desktop.remote.connect(id);
          actions.showInFolders(root, { beside });
        } catch (err) {
          actions.cannotConnect(id, err, () => actions.openServer(id, { beside }));
        }
      },
      /** A copy of a disk file as one of the editor's files (synced); the file on disk stays as it is. */
      async copyToFiles(path) {
        const tab = store.diskTab(path);
        try {
          const read = tab ?? (await window.desktop.disk.read(path));
          // A document: its text, as a text file.
          if (read.doc && !read.text) return toast('Its text is not read yet: open it first.');
          const name = read.doc ? `${read.name.replace(/\.[^.]+$/, '')}.txt` : read.name;
          actions.newFile({ name, text: read.text });
          toast(read.doc ? `Its text is now in your files as ${name}, and syncs. The document is not changed.` : `${name} is now also in your files, and syncs. The file on disk is not changed.`);
        } catch (err) {
          toast(ipcMessage(err), { kind: 'error' });
        }
      },
      /** A file in a folder of the folders view, opened as a tab on disk (the tab is activated when it is open already). */
      /** Returns null when it opened, otherwise the reason (shown unless `report` is false). */
      async openDiskPath(path, { report = true, line, column, length } = {}) {
        hostRef.current?.flushAll();
        try {
          if (!store.diskTab(path)) {
            store.openDiskFile(await window.desktop.disk.read(path));
            await window.desktop.disk.watch(path);
          } else store.open(diskKey(path));
          setView('editor');
          if (isNarrow()) setSidebar(false);
          // At a line (Find in a folder).
          if (line) setTimeout(() => hostRef.current?.reveal(line, column, length), 60);
          return null;
        } catch (err) {
          if (report) toast(`${path.split(/[\\/]/).pop()}: ${ipcMessage(err)}`, { kind: 'error' });
          return ipcMessage(err);
        }
      },
      /** Two files on disk side by side: the second opens in a tab, compared with the first. */
      compareDiskFiles(a, b) {
        actions.compareFiles({ key: diskKey(a) }, { key: diskKey(b) });
      },
      /** Open tabs follow files and folders renamed or moved in the folders view ([{ from, to }]). */
      followDiskMoves(moves) {
        hostRef.current?.flushAll();
        const marks = getSettings().docBookmarks;
        const moved = movedBookmarks(marks, moves);
        if (moved !== marks) saveSettings({ docBookmarks: moved });
        // Breakpoints too, where edits took them.
        actions.syncBreakpoints?.();
        if (Object.keys(getSettings().breakpoints ?? {}).length) saveSettings({ breakpoints: movedBreakpoints(getSettings().breakpoints, moves) });
        for (const tab of store.diskTabs()) {
          const to = moves.map((m) => remapPath(tab.path, m.from, m.to)).find(Boolean);
          if (!to || !store.renameDiskTab(tab.path, to)) continue;
          // A locked file open here stays open: its key goes with its tab (and what was typed, to where it is now).
          locks.rename(diskKey(tab.path), diskKey(to));
          // Its comments (kept on this device by path) go with it.
          moveComments(diskKey(tab.path), diskKey(to));
          // The tab's editor state is made again under its new path (its unsaved text is kept).
          hostRef.current?.drop(diskKey(tab.path));
          unwatchDisk(tab.path);
          window.desktop.disk.watch(to).catch(() => {});
        }
      },
      /** Files deleted in the folders view: their tabs close, unless they have unsaved edits (those stay, as not on disk). */
      closeDiskPaths(paths) {
        hostRef.current?.flushAll();
        for (const tab of store.diskTabs()) {
          if (!paths.some((p) => remapPath(tab.path, p, p) !== null)) continue;
          if (tab.dirty) store.diskPatch(tab.path, { missing: true });
          else actions.close(diskKey(tab.path), { discard: true });
        }
      },
      /** Images in a folder: their text is read, to keep next to them or elsewhere. */
      async readImageFiles(paths, dir) {
        try {
          const images = [];
          for (const path of paths) images.push({ blob: new Blob([await window.desktop.folders.readImage(path)]), name: path.split(/[\\/]/).pop() });
          if (images.length) setDialog({ type: 'ocr', images, saveTo: dir });
        } catch (err) {
          toast(ipcMessage(err), { kind: 'error' });
        }
      },
      /** Text kept as a new file in a folder (a free name), opened as a file on disk. */
      async saveTextInFolder(dir, name, text) {
        try {
          const file = await newTextFile(dir, name, { text, unique: true });
          await actions.openDiskPath(file);
          toast(`Saved as ${file.split(/[\\/]/).pop()}`);
        } catch (err) {
          toast(ipcMessage(err), { kind: 'error' });
        }
      },
      /** Picks a folder in the system dialog (starting at `defaultPath`) and shows it in the folders view. */
      /** Picks a folder in the system dialog and shows it (`beside`: next to the folders open in the tree). */
      async openFolder(defaultPath, { beside = false } = {}) {
        if (!window.desktop?.folders) return toast('Folders work in the desktop app.', { kind: 'error' });
        let picked;
        try {
          picked = await window.desktop.folders.pick(defaultPath);
        } catch (err) {
          toast(ipcMessage(err), { kind: 'error', timeout: 12000 });
          return null;
        }
        if (!picked) return null;
        actions.showInFolders(picked, { beside });
        return picked;
      },
      /** A folder in the folders view: in place of the one shown, or beside the others (`beside`). */
      showInFolders(path, { beside = false } = {}) {
        const patch = beside ? besideSettings(getSettings(), path) : inPlaceSettings(getSettings(), path);
        if (patch.already) toast(`${path === patch.already ? 'That folder is' : 'It is inside a folder that is'} open in the tree already.`);
        delete patch.already;
        saveSettings({ sidebarMode: 'folders', ...patch });
        setSidebar(true);
        showSectionInView(path);
      },
      /**
       * The folder of a file open on disk or a server in the folders view, beside the others
       * (or the folder shown that holds it), with the file picked in the tree. A folder on this
       * computer that was not picked yet is asked about first (a native dialog).
       */
      async showFolderOf(path) {
        if (!window.desktop?.folders) return;
        let dir;
        try {
          if (isRemotePath(path)) {
            const { id, path: inside } = remoteParts(path);
            const parent = inside.slice(0, inside.lastIndexOf('/'));
            dir = parent ? toRemoteUri(id, parent) : remoteRoot(id);
            await window.desktop.remote.connect(id);
          } else {
            const allowed = await window.desktop.folders.allowParent(path);
            if (!allowed?.dir) return;
            dir = allowed.dir;
          }
        } catch (err) {
          return toast(ipcMessage(err), { kind: 'error', timeout: 8000 });
        }
        const { already, ...patch } = besideSettings(getSettings(), dir);
        saveSettings({ sidebarMode: 'folders', ...patch });
        setSidebar(true);
        showSectionInView(dir);
        revealInFolders(path);
      },
      /**
       * `tinta …` typed in a terminal (electron/cliCommand.cjs): a folder shows in Folders as
       * Folders' list places one; a file opens (at `line`:`column`) and its folder shows with the
       * file picked: in the folder shown that holds it (a project open already stays as it is),
       * else placed like a folder (beside for another drive, else in place). A name not there yet
       * (`create`) opens as an empty tab that saving makes; `missing`: nor its folder. `folders`
       * false (a server's tinta command: the terminal there is where you are): Folders stays as it is.
       */
      async openFromCommand({ path, dir, folder, line, column, create, missing }, { folders = true } = {}) {
        if (missing) return toast(`Not found: ${path}`, { kind: 'error', timeout: 8000 });
        if (dir) return actions.showFolderPlaced(path);
        if (create) {
          const name = baseName(path);
          if (isLockedName(name)) return toast(`${name} is not there. A file locked with a password is made with File → New Locked File…`, { timeout: 8000 });
          if (!store.diskTab(path)) {
            store.openDiskFile({ path, name, text: '', breaks: 0, bom: false, encoding: 'utf-8', mtimeMs: 0, size: 0, truncated: false });
            store.diskPatch(path, { missing: true, fresh: true });
            window.desktop.disk.watch(path).catch(() => {});
          } else store.open(diskKey(path));
          setView('editor');
        } else if (await actions.openDiskPath(path, { line, column })) return;
        if (!folders) return;
        const s = getSettings();
        const holder = withCurrent(s.folderSections, s.folder).filter((p) => isWithin(path, p)).sort((a, b) => b.length - a.length)[0];
        actions.showFolderPlaced(holder ?? folder);
        if (!create) revealInFolders(path);
      },
      /**
       * Up from a folder shown (Folders, a comparison's side, a pane), past the folder picked, to its
       * drive's top (0.54): the folder above `dir` (or `to`, a crumb further up), or null. On this
       * computer the main process asks first when it was not picked (a native dialog: Go up, Allow
       * all of the drive, Cancel); on a server the whole server is reachable already.
       */
      async folderUp(dir, { to = null } = {}) {
        const target = to ?? upOf(dir);
        if (!target) return null;
        if (isRemotePath(dir)) return target;
        try {
          const r = await window.desktop.folders.allowUp(dir, to ? { to } : {});
          if (!r?.dir) return null;
          if (r.allowed) {
            await loadRoots();
            const short = (p) => (p.length > 42 ? `…${p.slice(-40)}` : p);
            toast(samePath(r.allowed, r.dir) ? `${baseName(r.dir) || r.dir} can be opened here now.` : `Everything in ${short(r.allowed)} can be opened here now.`, { timeout: 5000 });
          }
          return r.dir;
        } catch (err) {
          toast(ipcMessage(err), { kind: 'error' });
          return null;
        }
      },
      /**
       * A folder shown in Folders where Folders' list puts it (0.54, openPlacement): in place of the
       * current one on the same drive, server or place, beside the folders shown elsewhere, just
       * worked in when shown already. `how`: 'beside' or 'replace' say it.
       */
      showFolderPlaced(path, { how = 'auto' } = {}) {
        const s = getSettings();
        const shown = withCurrent(s.folderSections, s.folder);
        const place = how === 'auto' ? openPlacement(path, shown, s.folder) : how;
        saveSettings({ folderRecent: pushRecent(s.folderRecent, path) });
        if (place === 'focus') {
          const at = shown.find((p) => samePath(p, path)) ?? path;
          saveSettings({ sidebarMode: 'folders', folder: at, folderCollapsed: (s.folderCollapsed ?? []).filter((p) => p !== at) });
          setSidebar(true);
          showSectionInView(at);
          return place;
        }
        actions.showInFolders(path, { beside: place === 'beside' });
        return place;
      },
      /** The folders shown side by side: their order, and adding or closing some (a dialog). */
      sideBySide() {
        if (!window.desktop?.folders) return toast('Folders work in the desktop app.', { kind: 'error' });
        setDialog({ type: 'sideBySide' });
      },
      /** Shows `list` side by side in the folders view, `current` (else the current one, if still shown) worked in. */
      showSections(list, current) {
        const s = getSettings();
        const folder = current ?? (list.includes(s.folder) ? s.folder : list[0]);
        saveSettings({ sidebarMode: 'folders', folderSections: list, folder, folderCollapsed: (s.folderCollapsed ?? []).filter((p) => list.includes(p)) });
        setSidebar(true);
      },
      /** Ctrl+Shift+E: the folders view (a folder is picked first when there is none yet). */
      /** A command for what is picked in Folders (Extract…, Compress…): Folders shown first when it is not. */
      async inFolders(id) {
        if (!window.desktop?.folders?.archiveList) return toast('Archives work in the desktop app and the Android app.');
        if (runInFolders(id)) return;
        await actions.showFolders();
        toast(id === 'extract' ? 'Pick an archive in Folders, then run Extract… again (or right-click it).' : 'Pick files or folders in Folders, then run Compress… again (or right-click them).');
      },

      async showFolders() {
        if (!window.desktop?.folders) return;
        if (!(await window.desktop.folders.roots().catch(() => [])).length) return actions.openFolder();
        saveSettings({ sidebarMode: 'folders' });
        setSidebar(true);
      },

      // ---- Tabs to other apps (and Claude) ----

      /** A tab's name and text ({ name, text, path } with `path` for a file on disk), or null. */
      tabContent(key) {
        hostRef.current?.flushAll();
        const k = parseKey(key);
        if (k?.kind === 'file') {
          const f = store.get(k.id);
          // A locked note: its locked text, under the name a locked file has on disk.
          if (f && store.isLocked(k.id)) return { name: lockedName(f.name), text: store.lockedText(k.id), locked: true };
          return f && !store.isSealed(k.id) ? { name: f.name, text: store.text(k.id), encrypted: f.encrypted } : null;
        }
        if (k?.kind === 'disk') {
          const d = store.diskTab(k.path);
          if (d && lockedDisk(k.path)) return { name: d.name, text: d.text, path: d.missing || isRemotePath(d.path) || isContentPath(d.path) ? '' : d.path, dirty: d.dirty, locked: true };
          // A file on a server, or from another Android app, goes as a copy (its address is no path others can use).
          return d && { name: d.name, text: d.text, path: d.missing || isRemotePath(d.path) || isContentPath(d.path) ? '' : d.path, dirty: d.dirty };
        }
        const t = k && store.repoTab(k.path);
        return t && { name: t.name, text: t.text };
      },
      tabText: (key) => actions.tabContent(key)?.text ?? '',
      /**
       * What a tab dragged out of the window carries: a file on disk as itself
       * ({ path }), the others as a copy ({ name, text }). Encrypted files are
       * not written out (null: the tab only moves within the bar).
       */
      dragOutItem(key) {
        const c = actions.tabContent(key);
        if (!c || c.encrypted) return null;
        if (c.path) {
          if (c.dirty) toast('Not saved: the file on disk does not have your latest edits.', { timeout: 6000 });
          return { path: c.path };
        }
        // A copy: a file's own line endings (one on a server), else this computer's for its kind; a locked text as it is.
        return { name: c.name, text: c.text, ...(c.locked ? {} : { eol: copyEol(key, c) }) };
      },
      /** The line endings of a tab's copy dropped into a folder (`path`: where it goes), or null to leave it. */
      copyEolIn(key, path) {
        const c = actions.tabContent(key);
        return !c || c.locked ? null : copyEol(key, c, path);
      },
      /** The path of a file on disk for Claude Code, or the name and text of the others. */
      async copyForClaude(key) {
        const c = actions.tabContent(key);
        if (!c) return;
        if (c.locked) return toast('A file locked with a password is not copied for Claude: its text and name stay here.');
        try {
          await navigator.clipboard.writeText(claudeText(c));
          toast(c.path ? 'The path is on the clipboard: paste it into Claude' : `${c.name} is on the clipboard, name and text: paste it into Claude`);
        } catch (err) {
          toast(err.message, { kind: 'error' });
        }
      },
      /** A path on the clipboard; `claude`: quoted when needed, as a terminal takes it. A file on a server: user@host:/path. */
      async copyPath(path, { claude = false } = {}) {
        if (isRemotePath(path)) path = remoteAddress(path, server(remoteParts(path).id));
        await navigator.clipboard.writeText(claude ? claudeText({ path }) : path).catch(() => {});
        toast(claude ? 'The path is on the clipboard: paste it into Claude' : 'Path copied');
      },

      // ---- Text from images (OCR) ----

      /** Reads the text in images ([{ blob, name }]) on this device, to insert or keep. */
      readImages(images) {
        if (!images.length) return;
        hostRef.current?.flushAll();
        setDialog({ type: 'ocr', images });
      },
      /** Picks images (on a phone: the camera or the gallery). */
      imageToText() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.multiple = true;
        input.onchange = () => actions.readImages([...input.files].map((blob) => ({ blob, name: blob.name })));
        input.click();
      },
      /** Desktop: drag around part of the screen, then read its text. */
      async screenshotToText() {
        if (!window.desktop?.ocr) return actions.imageToText();
        try {
          const png = await window.desktop.ocr.snip();
          if (png) actions.readImages([{ blob: new Blob([png], { type: 'image/png' }), name: 'Screenshot' }]);
        } catch (err) {
          toast(err.message, { kind: 'error', timeout: 10000 });
        }
      },

      // ---- Quick capture and the clipboard history (desktop) ----

      openClipboardHistory() {
        if (!window.desktop?.clipboardHistory) return toast('The clipboard history works in the desktop app.', { kind: 'error' });
        setDialog({ type: 'clipboard' });
      },
      /** Notes from the quick capture window, waiting in the main process. */
      async takeCaptures() {
        const taken = (await window.desktop?.capture?.take().catch(() => [])) ?? [];
        for (const capture of taken) actions.saveCapture(capture);
      },
      /** A captured note: a new file (not opened, so what you are doing is not interrupted), or added to the Inbox. */
      saveCapture({ text, mode, at }) {
        const when = new Date(at || Date.now());
        if (mode === 'inbox') {
          hostRef.current?.flushAll();
          const inbox = findInbox(store.live());
          // Never into a locked Inbox: its text is not here to add to (a note of its own instead).
          if (inbox && !store.isSealed(inbox.id) && !store.isLocked(inbox.id)) {
            const next = appendToInbox(store.text(inbox.id), text, when);
            store.setText(inbox.id, next, { urgent: true });
            hostRef.current?.replaceText(fileKey(inbox.id), next);
            return toast(`Added to ${inbox.name}`, { action: { label: 'Open', run: () => actions.openFile(inbox.id) } });
          }
          if (!inbox) {
            const id = store.create({ name: INBOX_NAME, text: appendToInbox('', text, when), open: false });
            return toast(`Added to a new ${INBOX_NAME}`, { action: { label: 'Open', run: () => actions.openFile(id) } });
          }
          // An Inbox locked on this device, or with a password: kept as a note of its own instead.
        }
        const id = store.create({ text: `${text.replace(/\s+$/, '')}\n`, open: false });
        toast('Captured as a new note', { action: { label: 'Open', run: () => actions.openFile(id) } });
      },

      // ---- [[Links]] and the outline ----

      /** Opens the file a [[link]] names, or offers to create it. */
      openLink(target) {
        const file = resolveLink(target, store.live());
        if (file) return actions.openFile(file.id);
        const name = safeName(/\.[a-z0-9]{1,8}$/i.test(target) ? target : `${target}.md`);
        toast(`No file is called “${target}” yet.`, { action: { label: 'Create it', run: () => actions.newFile({ name, text: `# ${target}\n\n` }) } });
      },
      toggleOutline: () => setPanel((p) => (p === 'outline' ? null : 'outline')),

      // ---- Snippets ----

      /** The snippet picker; what is selected now fills {{selection}}. */
      openSnippets() {
        const host = hostRef.current;
        host?.flushAll();
        setDialog({ type: 'snippets', selection: host?.snapshot() ? host.selectionText() : '' });
      },
      /** Text at the cursor of the open file, or a new file when none is open. */
      insertText(text, cursor = text.length) {
        setView('editor');
        if (!hostRef.current?.insertAtCursor(text, cursor)) actions.newFile({ text });
      },
      /** The selection (or the file) as a new snippet. */
      saveSnippet() {
        const now = activeInfo();
        if (!now) return;
        const text = hostRef.current?.selectionText() || now.text;
        if (!text.trim()) return toast('Select the text to keep as a snippet first.');
        const name = uniqueName(snippetNameFrom(text), store.live().map((f) => f.name));
        actions.newFile({ name, text, project: now.project, snippet: true });
        toast('Saved as a snippet (Alt+I to use it). Write {{name}} where a value changes.', { timeout: 9000 });
      },
      toggleSnippet(id) {
        const file = store.get(id);
        if (!file) return;
        actions.patch(id, { snippet: !file.snippet });
        toast(file.snippet ? `“${file.name}” is a normal file again.` : `“${file.name}” is a snippet now: Alt+I inserts it.`);
      },

      // ---- Encryption ----

      /** Sets the passphrase for this data repo (the first device), or unlocks this one. */
      async setUpEncryption(passphrase) {
        const { client, branch } = await syncedClient();
        await setUpVault(client, branch, passphrase, getSettings().device || 'unknown device');
        toast('Encryption is ready. Choose Encrypt in a file’s menu to protect it.');
      },
      async unlockEncryption(passphrase) {
        await unlock(passphrase);
        // The files kept sealed here can be read now.
        for (const id of store.sealedIds()) {
          const text = await decodeFor(store.get(id), store.sealedText(id)).catch(() => null);
          if (text !== null && !isSealed(text)) store.unseal(id, text);
        }
      },
      /** Forgets the passphrase here and keeps only the ciphertext of encrypted files on this device. */
      async lockDevice() {
        hostRef.current?.flushAll();
        const encrypted = () => store.live().filter((f) => f.encrypted && !store.isSealed(f.id));
        if (encrypted().some((f) => f.dirty || f.pending)) await syncNow();
        if (encrypted().some((f) => f.dirty)) throw new Error('Some encrypted files have changes not synced yet. Sync, then lock.');
        for (const file of encrypted()) {
          const cipher = await encodeFor(file, store.text(file.id));
          hostRef.current?.drop(fileKey(file.id));
          store.seal(file.id, cipher);
        }
        await lock();
      },
      /** Turns encryption on or off for a file; its text is uploaded again at the next sync. */
      setEncrypted(id, on) {
        const file = store.get(id);
        if (!file) return;
        // A note locked with its own password is encrypted by it (the vault's passphrase has no part in it).
        if (store.isLocked(id)) return toast(`“${file.name}” is locked with its own password: it is stored encrypted already.`);
        const { exists, unlocked } = vaultState();
        if (!unlocked) {
          toast(exists ? 'Unlock encryption with your passphrase first.' : 'Set a passphrase first: Settings, Encryption.', { action: { label: 'Settings', run: () => setView('settings') } });
          return;
        }
        store.patch(id, { encrypted: on });
        store.markDirty(id);
        // Its comments would stay readable beside its encrypted text: they go.
        const hadComments = on && (file.comments ?? []).some((c) => !c.deleted);
        if (hadComments) dropComments(fileKey(id));
        toast(on ? `“${file.name}” is stored encrypted from the next sync${hadComments ? ', and its comments were deleted (they would have stayed readable)' : ''}. Earlier versions in your repo’s history stay readable.` : `“${file.name}” is stored as plain text from the next sync.`, { timeout: 9000 });
      },

      /** Brings a file back from the trash, with the text kept here or the one in the data repo. */
      async restoreDeleted(file) {
        let text = await store.trashText(file.id);
        if (text === null && file.sha) {
          try {
            const { client } = await syncedClient();
            text = await client.getBlobText(file.sha);
          } catch (err) {
            toast(err.message, { kind: 'error' });
            return false;
          }
        }
        if (typeof text !== 'string') {
          toast('The text of that file is not on this device or in the data repo.', { kind: 'error' });
          return false;
        }
        // Encrypted: readable when this device is unlocked, else it comes back locked.
        if (isSealed(text) && vaultState().unlocked) text = await openText(text).catch(() => text);
        store.restore({ file, text });
        setView('editor');
        toast(`Restored “${file.name}”`);
        return true;
      },

      // ---- History and comparing ----
      showHistory() {
        hostRef.current?.flushAll();
        setPanel('history');
      },
      async loadVersions({ id, path }) {
        const { client, branch } = await syncedClient();
        return fileVersions(client, { branch, id, path });
      },
      async compareVersion(target, version) {
        let loaded;
        try {
          loaded = await version.load();
        } catch (err) {
          toast(err.message, { kind: 'error' });
          return;
        }
        if (!loaded) return toast('The file was deleted in that version.');
        try {
          loaded = { ...loaded, text: await openText(loaded.text) };
        } catch (err) {
          return toast(err.message, { kind: 'error' });
        }
        const now = activeInfo();
        if (!now || now.key !== target.key) return;
        const text = loaded.text;
        const when = `${formatDateTime(version.date)}${version.who ? ` · ${version.who}` : ''}`;
        // A file locked with a password: its versions are not shown side by side (a locked one stays
        // locked; one from before it was locked is plain): it can come back as a file of its own.
        if (now.locked || isLockedText(text)) {
          const name = versionName(loaded.name || now.name, version.date);
          return toast(`That version${isLockedText(text) ? ' is locked: it opens with the password it had then' : ' is from before the file was locked'}. Open it as a file of its own to see it.`, {
            timeout: 10000,
            action: { label: 'Open as a new file', run: () => actions.newFile({ name, text, project: now.project, tags: now.tags }) },
          });
        }
        // On a phone the panel covers the comparison.
        if (matchMedia('(max-width: 860px)').matches) setPanel(null);
        setCompare({
          key: now.key,
          sha: version.sha,
          name: now.name,
          language: now.language,
          left: { label: when, text },
          right: { label: 'Now', text: now.text },
          actions: [
            { label: 'Restore this version', icon: 'rotate', primary: true, run: () => actions.restoreText(now.key, text, when) },
            { label: 'Copy', icon: 'copy', run: () => navigator.clipboard.writeText(text).then(() => toast('This version is on the clipboard')) },
            {
              label: 'Open as a new file',
              icon: 'filePlus',
              run: () => {
                setCompare(null);
                actions.newFile({ name: versionName(loaded.name || now.name, version.date), text, project: now.project, tags: now.tags, encrypted: Boolean(store.get(now.id)?.encrypted) });
              },
            },
          ],
        });
      },
      // ---- Comparisons in tabs of their own (c:<id>; ui/compareTab.js) ----
      /** Two files compared in a tab: sides { key } (a file) or { text, label, detail }. */
      compareFiles(left, right) {
        hostRef.current?.flushAll();
        const locked = [left, right].find((side) => side?.key && isPrivateKey(side.key) && (locks.isLocked(side.key) || parseKey(side.key)?.kind === 'disk'));
        if (locked) return toast(`${tabName(locked.key)} is locked with a password: it is not compared.`);
        store.openCompare({ mode: 'files', left, right });
        setView('editor');
      },
      /** Two folders compared in a tab; without `right`, a dialog asks for it. */
      compareFolders(left, right = null, { sync = null } = {}) {
        if (!window.desktop?.compare) return toast('Folders are compared in the desktop and Android apps.', { kind: 'error' });
        if (!right) return setDialog({ type: 'compareFolder', other: left, side: 'right', onPick: (p) => actions.compareFolders(left, p) });
        // `sync`: opened with the sync bar and that preset (a mirror's Sync…).
        store.openCompare({ mode: 'folders', left: { path: left }, right: { path: right }, show: 'diff', ...(sync ? { syncPreset: sync } : {}) });
        setView('editor');
      },
      /** Two folders side by side in a tab (two panes, like WinSCP); without `right`, a dialog asks for it. */
      twoPanes(left, right = null) {
        if (!window.desktop?.compare) return toast('Two panes are in the desktop and Android apps.', { kind: 'error' });
        if (!right) return setDialog({ type: 'compareFolder', other: left, side: 'right', panes: true, onPick: (p) => actions.twoPanes(left, p) });
        store.openCompare({ mode: 'panes', left: { path: left }, right: { path: right } });
        setView('editor');
      },
      /** Another folder on one side of a folder comparison or of two panes. */
      pickCompareFolder({ id, side }) {
        const c = store.compare(id);
        if (!c) return;
        const other = c[side === 'left' ? 'right' : 'left'].path;
        setDialog({ type: 'compareFolder', other, side, panes: c.mode === 'panes', onPick: (p) => store.updateCompare(id, { [side]: { path: p }, expanded: [] }) });
      },
      updateCompare: (id, patch, opts) => store.updateCompare(id, patch, opts),
      /** Unsaved edits in a files comparison: the tab's dot. */
      compareDirty(id, dirty) {
        if (Boolean(store.compare(id)?.dirty) !== dirty) store.updateCompare(id, { dirty });
      },
      compareScan: (left, right, opts) => window.desktop.compare.scan(left, right, opts),
      compareScanPart: window.desktop?.compare?.scanPart ? (root, rels, opts) => window.desktop.compare.scanPart(root, rels, opts) : null,
      compareSame: (left, right, rels) => window.desktop.compare.same(left, right, rels),
      async compareCopy(from, to, rels) {
        const r = await window.desktop.compare.copy(from, to, rels);
        // Between a mirror's two sides: kept in its history (the toast's Undo).
        if (r?.mirror) actions.mirrorCopied?.(r.mirror);
        window.dispatchEvent(new CustomEvent('folders:reload'));
        return r;
      },
      async compareRemove(root, rels) {
        const r = await window.desktop.compare.remove(root, rels);
        window.dispatchEvent(new CustomEvent('folders:reload'));
        return r;
      },
      /**
       * A side of a files comparison, read: { text, info, readOnly, savable, saveLabel }. A file
       * open in a tab gives its text there (unsaved edits too); a file on disk or a server not
       * open is read (its format kept in `info` for saving back).
       */
      async readCompareSide(side) {
        // A text taken once (the clipboard, a browsed file), or history (a commit's file: read-only).
        if (side.text != null) return { text: side.text, readOnly: Boolean(side.readOnly), savable: false };
        const k = parseKey(side.key);
        // A file locked with a password is never shown beside another one (its text would stay there when it locks again).
        if (locks.isLocked(side.key) || (k?.kind === 'disk' && lockedDisk(k.path))) throw new Error(`${tabName(side.key)} is locked with a password: it is not compared.`);
        if (k?.kind === 'file') {
          const f = store.get(k.id);
          if (!f || f.deleted) throw new Error('That file is not in my files any more.');
          if (store.isSealed(k.id)) throw new Error(`${f.name} is encrypted and locked on this device: unlock it first.`);
          return { text: hostRef.current?.stateOf(side.key)?.doc.toString() ?? store.text(k.id), readOnly: false, savable: true, saveLabel: 'in my files' };
        }
        if (k?.kind === 'repo') {
          let text = store.repoTab(k.path)?.text ?? store.docText(k.path);
          if (text == null) {
            const { client, branch } = await syncedClient();
            text = (await client.getFile(k.path, branch))?.text ?? '';
          }
          return { text, readOnly: false, savable: true, saveLabel: 'to the tracker' };
        }
        if (k?.kind === 'disk') {
          const tab = store.diskTab(k.path);
          if (tab && !tab.stale && !tab.doc) return { text: hostRef.current?.stateOf(side.key)?.doc.toString() ?? tab.text, readOnly: diskReadOnly(tab), savable: true, info: { open: true }, saveLabel: isRemotePath(k.path) ? 'to the server' : 'to disk' };
          const info = await window.desktop.disk.read(k.path);
          if (info.doc) throw new Error(`${k.path.split(/[\\/]/).pop()} is a document (shown as it looks), not text to compare.`);
          if (isLockedText(info.text)) throw new Error(`${k.path.split(/[\\/]/).pop()} is locked with a password: it is not compared.`);
          return { text: info.text, readOnly: Boolean(info.truncated), savable: !info.truncated, info, saveLabel: isRemotePath(k.path) ? 'to the server' : 'to disk' };
        }
        throw new Error('That file cannot be read here.');
      },
      /**
       * Saves a side's text where it came from: my files and tracker documents as an edit (open
       * tabs follow), a file on disk or a server written back (an open tab through its own save,
       * which refuses when the file changed meanwhile). Returns the side's new `info`, or null.
       */
      async saveCompareSide(side, text, info) {
        const k = parseKey(side.key);
        try {
          if (k?.kind === 'file') {
            store.setText(k.id, text, { urgent: true });
            hostRef.current?.replaceText(side.key, text);
            toast(`Saved ${store.get(k.id)?.name ?? 'the file'}.`);
            return info ?? {};
          }
          if (k?.kind === 'repo') {
            store.setRepoText(k.path, text, { urgent: true });
            hostRef.current?.replaceText(side.key, text);
            toast('Saved the tracker document.');
            return info ?? {};
          }
          if (k?.kind === 'disk') {
            const name = k.path.split(/[\\/]/).pop();
            if (store.diskTab(k.path)) {
              store.setDiskText(k.path, text, { urgent: true });
              hostRef.current?.replaceText(side.key, text);
              const done = await saveDiskTab(k.path);
              if (done === 'conflict') {
                toast(`${name} changed ${isRemotePath(k.path) ? 'on the server' : 'on disk'} meanwhile: your text is in its tab, not saved. Open it there to choose.`, { kind: 'error', timeout: 10000 });
                return null;
              }
              toast(`Saved ${name}.`);
              return { open: true };
            }
            const format = writeFormat(info, text, defaultEol(k.path, text).eol);
            const w = await window.desktop.disk.write(k.path, text, { ...format, expectedMtime: info?.mtimeMs, expectedSize: info?.size });
            if (w.conflict) {
              toast(`${name} changed ${isRemotePath(k.path) ? 'on the server' : 'on disk'} since it was read: read both again (⋯) and copy your changes over.`, { kind: 'error', timeout: 10000 });
              return null;
            }
            toast(`Saved ${name}.`);
            return { ...info, ...w };
          }
        } catch (err) {
          toast(ipcMessage(err), { kind: 'error' });
          return null;
        }
        return null;
      },
      /** The saved comparison a comparison is (by its id, or the same two places), or null. */
      savedCompareOf(record) {
        const list = getSettings().savedCompares ?? [];
        return (record && (list.find((x) => x.id === record.savedId) ?? list.find((x) => sameSides(x, record)))) || null;
      },
      canSaveCompare: (key) => canSave(store.compare(parseKey(key)?.id)),
      /** ☆: names a comparison to keep it (or renames or removes the saved one). */
      saveCompare(key) {
        const id = parseKey(key)?.id;
        if (!store.compare(id)) return;
        if (!canSave(store.compare(id)) && !actions.savedCompareOf(store.compare(id))) return toast('A comparison with text taken once (the clipboard, a file picked from this device) cannot be saved.');
        setDialog({ type: 'saveCompare', id });
      },
      /** A saved comparison opened again (its tab, when it is open already), read fresh. */
      openSavedCompare(saved) {
        const open = store.session.open.find((k) => k.startsWith('c:') && actions.savedCompareOf(store.compare(k.slice(2)))?.id === saved.id);
        if (open) store.open(open);
        else store.openCompare({ mode: saved.mode, left: saved.left, right: saved.right, show: saved.show ?? 'diff', all: Boolean(saved.all), savedId: saved.id, name: saved.name });
        setView('editor');
      },
      showSavedCompares() {
        if (!(getSettings().savedCompares ?? []).length) return toast('No saved comparisons yet: open one (a folder’s menu → Compare with another folder…, or Compare with…) and click its ☆.');
        setDialog({ type: 'savedCompares' });
      },
      /** A side of a comparison opened in its own tab. */
      openCompareSide(side) {
        const k = parseKey(side?.key);
        if (k?.kind === 'disk') return store.diskTab(k.path) ? store.open(side.key) : actions.openDiskPath(k.path);
        if (k?.kind === 'repo') return actions.openRepoFile(k.path);
        if (k?.kind === 'file') return actions.openFile(k.id);
      },
      compareWith() {
        if (!store.session.active) return;
        hostRef.current?.flushAll();
        setDialog({ type: 'compare' });
      },
      /**
       * The open file compared with `entry`: a picker row (`id` a tab key: my files, a
       * tracker document, a file on disk or a server, open or not) or a file picked with
       * Browse… ({ browsed: true, name, text, detail }).
       */
      async compareWithEntry(entry) {
        const now = activeInfo();
        if (!now) return;
        // The open file on the left, the other one on the right, in a comparison tab.
        actions.compareFiles({ key: now.key }, entry.browsed ? { text: entry.text, label: entry.name, detail: entry.detail ?? '' } : { key: entry.id });
      },
      /** Compare with… any file: the open dialog (desktop), else the browser's file picker. */
      async compareBrowse() {
        if (!store.session.active) return;
        if (window.desktop?.disk) {
          const [file] = await window.desktop.disk.open({ title: 'Compare with…', single: true });
          if (!file) return;
          if (file.error) return toast(`${file.name}: ${file.error}`, { kind: 'error' });
          return actions.compareWithEntry({ browsed: true, name: file.name, text: file.text, detail: placeOfPath(file.path) });
        }
        const input = document.createElement('input');
        input.type = 'file';
        input.onchange = async () => {
          const file = input.files?.[0];
          if (!file) return;
          try {
            actions.compareWithEntry({ browsed: true, name: file.name, text: (await file.text()).replace(/\r\n?/g, '\n'), detail: 'Picked from this device' });
          } catch (err) {
            toast(err.message, { kind: 'error' });
          }
        };
        input.click();
      },
      /** Puts `text` into a tab as your own edit (saved at once; Undo or Ctrl+Z takes it back). */
      restoreText(key, text, label, message = `Restored the version from ${label}`) {
        setCompare(null);
        if (store.session.active !== key) store.open(key);
        setTimeout(() => {
          if (!hostRef.current?.setTextAsEdit(key, text)) return;
          toast(message, { action: { label: 'Undo', run: () => hostRef.current?.run('undo') } });
        }, 0);
      },
      /** The clipboard compared with the open file; its text can replace the file's. */
      async compareWithClipboard() {
        const now = activeInfo();
        if (!now) return;
        let clip;
        try {
          clip = await navigator.clipboard.readText();
        } catch {
          return toast('The clipboard could not be read here. Allow it, or paste into a new file and use Compare with….', { kind: 'error' });
        }
        if (!clip) return toast('The clipboard has no text.');
        actions.compareFiles({ key: now.key }, { text: clip.replace(/\r\n?/g, '\n'), label: 'Clipboard', detail: 'Copied text' });
      },
      /** The checklist in the selection (or the file) as tracker tasks. */
      sendChecklist() {
        const now = activeInfo();
        if (now?.kind !== 'file') return;
        const sel = hostRef.current?.selectionInfo();
        const whole = !sel || sel.from === sel.to;
        const text = whole ? now.text : sel.text;
        const firstLine = whole ? 1 : now.text.slice(0, sel.from).split('\n').length;
        setDialog({ type: 'checklist', id: now.id, text, firstLine });
      },

      // Reads the active tab aloud from the cursor (or just the selection); again to pause or resume.
      readAloud() {
        if (getReaderState().status !== 'idle') return toggleReading();
        // A password vault is never read aloud (a speech server would get its passwords).
        if (isVaultText(locks.plainOf(store.session.active))) return toast('A password vault is not read aloud.');
        if (docReader) return docReader.listen();
        if (previewReader?.hidesText()) return previewReader.listen();
        const host = hostRef.current;
        host?.flushAll();
        const snap = host?.snapshot();
        if (!snap) return;
        const k = parseKey(snap.key);
        const file = k.kind === 'file' ? store.get(k.id) : null;
        const name = file?.name ?? (k.kind === 'disk' ? store.diskTab(k.path)?.name : store.repoTab(k.path)?.name) ?? '';
        const markdown = findLanguage(name, file?.language)?.name === 'Markdown';
        try {
          startReading({ key: snap.key, name, text: snap.text, markdown, from: snap.from, to: snap.to });
        } catch (err) {
          toast(err.message, { kind: 'error' });
        }
      },
      share() {
        hostRef.current?.flushAll();
        // A file locked with a password is not handed to other apps (copy the part you mean to share).
        const k = parseKey(store.session.active ?? '');
        if (k && (locks.isLocked(store.session.active) || (k.kind === 'disk' && lockedDisk(k.path)))) return toast('A file locked with a password is not shared: copy the part you want to share instead.');
        setDialog({ type: 'share' });
      },
      // Opens the local model panel and summarizes the active file.
      summarize() {
        setPanel('assistant');
        setTimeout(() => window.dispatchEvent(new CustomEvent('assistant', { detail: { action: 'summarize' } })), 50);
      },
      showSettings: () => setView('settings'),
      showEditor: () => setView('editor'),
      togglePanel: (name) => setPanel((p) => (p === name ? null : name)),
      setPanel,
      openDialog: setDialog,
      closeDialog: () => setDialog(null),
      toggleSidebar: () => setSidebar((s) => !s),
      setSidebar,
    };
    return actions;
  }, []);
}

// Suggestions as you type: "server|model" → whether its /completions works (fill in the middle).
const fillsMiddle = new Map();

// Parts that show the cursor follow it themselves (cursorState.js), so a key or a click draws only them.

/** The status bar, with the cursor's place when `showCursor`. */
function CursorStatusBar({ showCursor, ...props }) {
  const cursor = useCursor();
  return html`<${StatusBar} ...${props} cursor=${showCursor ? cursor : null} />`;
}

/** The outline, marking the entry the cursor is in. */
function CursorOutline(props) {
  const line = useCursor((c) => c?.line ?? null);
  return html`<${OutlinePanel} ...${props} cursorLine=${line ?? undefined} />`;
}

/** The model panel, saying what it is asked about: the selection, else the whole file. */
function AssistWithScope({ fileName, ...props }) {
  const selected = useCursor((c) => c?.selected ?? 0);
  const scope = selected ? `Selection · ${selected.toLocaleString()} character${selected === 1 ? '' : 's'}` : `Whole file · ${fileName}`;
  return html`<${AssistPanel} ...${props} scope=${scope} />`;
}

/** The folder a path is in: "/w/a.py" → "/w", "/a.py" → "/", "C:\\a.py" → "C:\\". */
function parentDir(p) {
  const at = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  if (at === -1) return p;
  const dir = p.slice(0, at);
  return !dir || /^[A-Za-z]:$/.test(dir) || /:\/\/[^/]*$/.test(dir) ? p.slice(0, at + 1) : dir;
}

export function App() {
  const [, rerender] = useReducer((x) => x + 1, 0);
  const [settings, setSettings] = useState(getSettings);
  const [sync, setSync] = useState(getSyncState);
  const [view, setView] = useState('editor');
  // A pairing link opened here (#/pair/…): pair this device with a computer (remoteAccess.js).
  const [pairLink, setPairLink] = useState(null);
  const [panel, setPanel] = useState(null);
  const [usagesOf, setUsagesOf] = useState(null); // { word }: the Usages panel
  // Problems as you type, per tab: key → { list, language } (only for the languages checked).
  const [problems, setProblems] = useState({});
  const [searchSeed, setSearchSeed] = useState(null); // what Find in files starts with
  const [dialog, setDialog] = useState(null);
  // A password from the generator on its way to a vault: { key (the vault's tab), password }.
  const [vaultIntent, setVaultIntent] = useState(null);
  const [sidebar, setSidebar] = useState(() => !isNarrow());
  // The cursor is not App state (cursorState.js): only its tab and its conflicts count here.
  const cursorKey = useCursor((c) => c?.key ?? null);
  const cursorConflicts = useCursor((c) => c?.conflicts ?? 0);
  // Touch screens: typing with the keyboard up (the edit bar instead of the status bar), and the
  // menu a tap on a line number opens ({ key, x, top, bottom }).
  const [editing, setEditing] = useState(false);
  // Touch screens (0.60): a terminal has the keys (its keys row takes the status bar's place), and
  // whether the keyboard is up (the row's Keyboard shows or hides it). No terminal panel shows
  // under a Terminals tab there (it took half a phone's screen for a second terminal).
  const [terminalFocus, setTerminalFocus] = useState(false);
  const keyboardUp = useRef(false);
  const coarse = useMedia('(pointer: coarse)') || isAndroidApp();
  // The terminal panel on the right of the file (setting terminalSide): only where the window is wide enough.
  const roomBeside = useMedia('(min-width: 900px)');
  const terminalBeside = settings.terminalSide === 'right' && roomBeside;
  // Comments (0.65): a change to a file's comments (here, from kv, a sync) draws them again.
  useEffect(() => {
    const offList = onComments(() => setCommentsTick((t) => t + 1));
    const offStore = store.subscribe((reason, detail) => {
      if (reason === 'remote' || (reason === 'local' && detail?.comments)) setCommentsTick((t) => t + 1);
    });
    return () => (offList(), offStore());
  }, []);
  // The floating file follows the theme and text size, and goes with the page.
  useEffect(() => refreshFloat({ dark: resolvedTheme(settings.theme) === 'dark' }), [settings.theme, settings.fontSize]);
  useEffect(() => {
    const away = () => closeFloat();
    addEventListener('pagehide', away);
    return () => removeEventListener('pagehide', away);
  }, []);
  const [lineMenu, setLineMenu] = useState(null);
  // The text's right-click menu: { key, x, y, onName, hasSelection, readOnly, language } (editor.js onTextMenu).
  const [textMenu, setTextMenu] = useState(null);
  // The open tab is in the lighter editor for very large files.
  const [big, setBig] = useState(false);
  const [preview, setPreview] = useState(() => new Set());
  // The preview in the editor's place (Full view) instead of next to the text.
  const [previewFull, setPreviewFull] = useState(false);
  // draw.io diagrams (drawio.js, ui/diagramView.js): the tabs shown as text instead of as diagrams,
  // and whether this build has the diagram editor (null: not known yet; never in the Android app).
  const [diagramText, setDiagramText] = useState(() => new Set());
  const [diagramsHere, setDiagramsHere] = useState(() => (isAndroidApp() ? false : null));
  useEffect(() => {
    if (diagramsHere === null) diagramEditor().then((v) => setDiagramsHere(Boolean(v)));
  }, []);
  // The system's theme changed: a diagram shown follows it (the editor's theme does through applySettings).
  const [, setSystemTheme] = useState(0);
  const areaEl = useRef(null);
  const splitDrag = useRef({ width: 1, start: 0, ratio: 0.5 });
  const [compare, setCompare] = useState(null);
  const hostRef = useRef(null);
  const editorEl = useRef(null);
  const lspRef = useRef(null); // language servers (lsp.js), desktop
  const [lspTick, setLspTick] = useState(0);
  // Settings per project (.tracker-editor.json, project.js): the main process's answers per folder.
  const [, setProjectTick] = useState(0);
  const projectFiles = useMemo(() => createProjects({
    bridge: window.desktop?.project,
    onChange: (info, before) => {
      setProjectTick((n) => n + 1);
      // Its languages changed (one off, another server): their servers start again.
      const ids = before ? changedLanguages(before.settings?.languages, info?.settings?.languages) : [];
      if (ids.length) lspRef.current?.languagesChanged(ids).then(() => attachLanguageServer(store.session.active));
    },
  }), []);
  const [refs, setRefs] = useState(null); // { word, list, server }: the References panel
  const [codeMenu, setCodeMenu] = useState(null); // { key, rows, at }: a language server's quick fixes
  const [gitMenu, setGitMenu] = useState(null); // { key, line, x, y }: a changed line's mark clicked
  // A comment's card by the text (ui/comments.js): { key, ids, draft: { from, to, quote }, at: { x, y }, asking, focus }.
  const [commentCard, setCommentCard] = useState(null);
  const [commentsTick, setCommentsTick] = useState(0);
  const [blameCard, setBlameCard] = useState(null); // a line's commit (ui/blame.js): { key, line, from, mode, rect, info, column, id }
  const [crumbMenu, setCrumbMenu] = useState(null); // a breadcrumb's menu: { id, at, label, items, owner }
  const [gitDir, setGitDir] = useState(null); // the folder whose repository the Git panel shows
  const [gitTick, setGitTick] = useState(0); // Git's state may have changed: the panel reads it again
  const [gitAssist, setGitAssist] = useState(null); // Git with the model: { dir, start, id }
  const [filesAssist, setFilesAssist] = useState(null); // the model makes and changes files: { target, start, id }
  const [testRun, setTestRun] = useState(null); // the last test run, for the Tests panel
  const debugRef = useRef(null); // the debugger (dap.js), desktop
  const [debugTick, setDebugTick] = useState(0); // it changed: the panel and the status bar draw again
  const [bpMenu, setBpMenu] = useState(null); // { key, line, x, y }: the breakpoint gutter right-clicked
  const actions = useActions({ hostRef, setView, setPanel, setDialog, setSidebar, setCompare, setUsagesOf, setSearchSeed });
  const editorOptions = (s) => ({
    ...s,
    dark: resolvedTheme(s.theme) === 'dark',
    inlineSuggest: Boolean(s.inlineSuggest && s.llm.enabled && s.llm.provider !== 'async'),
    nextEdits: Boolean(s.nextEdits && s.llm.enabled && s.llm.provider !== 'async'),
    // Breadcrumbs: on unless turned off (left as they are, the stylesheet hides them on phones).
    breadcrumbs: s.breadcrumbs !== false,
    breadcrumbsAuto: s.breadcrumbs !== true && s.breadcrumbs !== false,
    minimap: minimapShown(s.minimap, { desktop: isDesktopApp() }),
    // The desktop app has no menu of the system's in the text: the editor's own for a long press and Shift+right-click too.
    noSystemMenu: isDesktopApp(),
  });

  /**
   * Suggestions as you type (inlineSuggest.js asks): the model's /completions with the text
   * after the cursor (fill in the middle), or, for servers and models without it, a chat.
   * Never for encrypted files, nor files locked with a password.
   */
  actions.suggestText = async ({ prefix, suffix, language, name, signal, key }) => {
    const s = getSettings();
    const model = s.llm.completeModel || s.llm.chatModel;
    if (!s.inlineSuggest || !s.llm.enabled || s.llm.provider === 'async' || !model) return '';
    if (isPrivateKey(key)) return '';
    const client = llmClient(s);
    const where = `${s.llm.baseUrl}|${model}`;
    if (fillsMiddle.get(where) !== false) {
      try {
        const text = await client.complete({ model, prompt: prefix, suffix, maxTokens: 96, temperature: 0.1, signal });
        fillsMiddle.set(where, true);
        return text;
      } catch (err) {
        if (err?.name === 'AbortError' || ![400, 404, 405, 422, 501].includes(err?.status) || fillsMiddle.get(where)) throw err;
        fillsMiddle.set(where, false);
      }
    }
    return client.chat({ model, messages: completionMessages({ prefix, suffix, language, name }), purpose: 'complete', signal, temperature: 0.1 });
  };
  /**
   * Next-edit suggestions (nextEditView.js asks): the edits just made, the cursor and the file go to
   * the suggestions model (else the chat model); its answer, or '' when not asked. Never for
   * encrypted or locked files, nor services that answer later.
   */
  actions.nextEdits = async ({ key, signal, ...request }) => {
    const s = getSettings();
    const model = s.llm.completeModel || s.llm.chatModel;
    const k = parseKey(key);
    if (!s.nextEdits || !s.llm.enabled || s.llm.provider === 'async' || !model || !k || isPrivateKey(key)) return '';
    return llmClient(s).chat({ model, messages: nextEditMessages(request), purpose: 'complete', signal, temperature: 0 });
  };
  /**
   * What the tab's language server knows about the names in the model panel's text (the selection,
   * else around the cursor, or `context.at`): each one's type or signature (hover) and where it is
   * defined, within SYMBOLS_WAIT in all (symbolContext.js's block), or null: no server, the setting
   * off (`symbolContext`), an encrypted file, or nothing found.
   */
  actions.symbolsFor = async (context) => {
    const s = getSettings();
    const key = context?.key;
    const k = key ? parseKey(key) : null;
    const lsp = s.languageServers !== false ? lspRef.current : null;
    const state = key ? hostRef.current?.stateOf(key) : null;
    if (s.symbolContext === false || !k || !state || !lsp?.has(key) || isPrivateKey(key)) return null;
    const file = k.kind === 'file' ? store.get(k.id) : null;
    const name = context.name ?? file?.name ?? (k.kind === 'disk' ? store.diskTab(k.path) : store.repoTab(k.path))?.name ?? '';
    const selected = context.whole === false && context.to > context.from;
    const names = pickIdentifiers(state.doc.toString(), { from: selected ? context.from : 0, to: selected ? context.to : 0, at: context.at ?? state.selection.main.head, language: context.language ?? findLanguage(name, file?.language)?.name ?? '' });
    const end = Date.now() + SYMBOLS_WAIT;
    const root = lsp.rootOf(key);
    const rows = await Promise.all(
      names.map(async ({ name: word, pos }) => {
        const [hover, def] = await Promise.all(['hover', 'definition'].map((m) => lsp.requestWithin(key, `textDocument/${m}`, pos, { wait: end - Date.now(), capability: `${m}Provider` }).catch(() => null)));
        const place = locations(def)[0];
        const at = place && lsp.placeOf(key, place.uri);
        return { name: word, ...hoverParts(hover), where: at ? whereLabel(at.path ?? name, place.range.start.line + 1, root) : '' };
      }),
    );
    const block = symbolsBlock(rows, { server: lsp.serverName(key) });
    return block.count ? block : null;
  };

  // Re-render on store changes. Typing changes only the unsaved markers (and the file list's
  // times): a tab that becomes unsaved, or saved again by undoing, is drawn soon; otherwise the
  // window is drawn once typing pauses, not every 400 ms while it goes on (0.63.1).
  useEffect(() => {
    let soon = null;
    let paused = null;
    const dirtyNow = new Map();
    return store.subscribe((reason, detail) => {
      if (reason === 'text' || (reason === 'disk' && detail?.text)) {
        const key = detail?.id ? fileKey(detail.id) : detail?.path ? (reason === 'disk' ? diskKey(detail.path) : repoKey(detail.path)) : null;
        const dirty = Boolean(detail?.id ? store.get(detail.id)?.dirty : reason === 'disk' ? store.diskTab(detail.path)?.dirty : store.repoTab(detail?.path)?.dirty);
        const flipped = !key || dirtyNow.get(key) !== dirty;
        if (key) dirtyNow.set(key, dirty);
        clearTimeout(paused);
        paused = setTimeout(() => ((paused = null), rerender()), 1200);
        if (flipped && !soon) soon = setTimeout(() => ((soon = null), rerender()), 150);
        return;
      }
      if (reason === 'remote') {
        for (const id of detail.texts) hostRef.current?.replaceText(fileKey(id), store.text(id));
        for (const r of detail.repo) if (r.conflict) hostRef.current?.replaceText(repoKey(r.path), r.text);
      }
      if (reason === 'docs') for (const r of detail.refreshed) hostRef.current?.replaceText(repoKey(r.path), r.text);
      rerender();
    });
  }, []);
  useEffect(() => onSettings(setSettings), []);
  useEffect(() => onVault(rerender), []);
  // Files locked with a password: a tab opened or locked again shows so.
  useEffect(() => {
    window.addEventListener('locked:change', rerender);
    return () => window.removeEventListener('locked:change', rerender);
  }, []);
  // Reading aloud highlights the passage in the editor; problems become a message.
  useEffect(() => {
    setReaderHighlighter((key, range) => hostRef.current?.highlightReading(key, range));
    return onReaderState((s) => s.status === 'idle' && s.error && toast(s.error, { kind: 'error' }));
  }, []);
  useEffect(() => onSyncState(setSync), []);
  // Local mode, and the tracker moved the data on this device to GitHub: offer to follow it.
  useEffect(() => {
    movedTo().then(
      (to) =>
        to &&
        toast(`Your data moved to GitHub (${to.owner}/${to.repo}). Connect here too, with the same token, to keep working on it.`, {
          timeout: 30000,
          key: 'moved',
          action: {
            label: 'Connect',
            run: () => {
              saveSettings({ owner: to.owner, repo: to.repo, branch: to.branch ?? '' });
              actions.showSettings();
            },
          },
        }),
    );
  }, []);
  // Servers (desktop): their status shows on tabs; when one connects again, its tabs are looked at again.
  useEffect(() => {
    const offStatus = watchServers({
      onConnected: (id) => {
        recheckServerTabs(id);
        // Language servers that stopped with the connection start again.
        lspRef.current?.reconnected(id);
        // Git there is read again (its folders in Folders, its tabs' bars of changed lines).
        refreshAllGit();
        for (const key of [store.session.active, ...store.session.panes]) if (key?.startsWith(`d:remote://${id}/`)) lookUpGit(key);
      },
    });
    const offList = onServers(rerender);
    return () => (offStatus(), offList());
  }, []);
  // Tab views (desktop): the folders that make tab groups follow Folders (the picked folder
  // behind each one shown); a folder named like a project is offered to link to it, once.
  const sectionsKey = withCurrent(settings.folderSections, settings.folder).join('\n');
  useEffect(() => {
    if (!window.desktop?.folders) return;
    let live = true;
    loadRoots().then((changed) => {
      if (!live) return;
      rememberFolders();
      if (changed) rerender();
      const s = getSettings();
      const projects = projectList(store.live(), store.projects());
      for (const folder of sectionFolders(s)) {
        if (folder in (s.folderProjects ?? {})) continue;
        const project = suggestedProject(folder, projects);
        if (!project) continue;
        saveSettings({ folderProjects: { ...s.folderProjects, [folder]: '' } });
        toast(`Show the tabs of the folder “${baseName(folder)}” together with the project ${project.name} (its notes and tracker documents)?`, {
          timeout: 15000,
          action: { label: 'Link them', run: () => saveSettings({ folderProjects: { ...getSettings().folderProjects, [folder]: project.name } }) },
        });
        break;
      }
    });
    return () => {
      live = false;
    };
  }, [sectionsKey]);
  // Mirrors (desktop): their status; an automatic sync waiting on deletions says so once.
  useEffect(() => {
    const off = watchMirrorStatus();
    const seen = new Map();
    const offList = onMirrors((list) => {
      for (const m of list) {
        const key = `mirror-waiting:${m.id}`;
        if (m.state === 'waiting' && seen.get(m.id) !== 'waiting') toast(`${m.waiting.length} file${m.waiting.length === 1 ? ' was' : 's were'} deleted in ${m.local.split(/[\\/]/).pop()}: delete on the server too?`, { key, timeout: 60000, action: { label: 'Review', run: () => actions.reviewMirror(m.id) } });
        if (m.state !== 'waiting' && seen.get(m.id) === 'waiting') dismissToast(key);
        seen.set(m.id, m.state);
      }
      rerender();
    });
    return () => (off(), offList());
  }, []);
  // Mirrors by hand: the open file's note (the server's copy newer, or this one changed since the
  // upload), looked at when its tab shows, the window comes back, a server connects or the mirrors
  // are read (at most once a minute a tab; never connecting by itself).
  const activeTabKey = store.session.active;
  useEffect(() => {
    const k = parseKey(activeTabKey ?? '');
    if (k?.kind === 'disk') actions.mirrorCheckTab?.(k.path);
  }, [activeTabKey]);
  useEffect(() => {
    const look = () => {
      const k = parseKey(store.session.active ?? '');
      if (k?.kind === 'disk') actions.mirrorCheckTab?.(k.path);
    };
    window.addEventListener('focus', look);
    const offServers = onServers(look);
    const offMirrors = onMirrors(look);
    return () => (window.removeEventListener('focus', look), offServers(), offMirrors());
  }, []);
  // Transfers (desktop): to and from servers, in the background. A move that got there
  // takes its open tabs along.
  useEffect(() => {
    const off = watchTransfers();
    const offList = onTransfers((_jobs, job) => {
      if (job?.op === 'move' && job.state !== 'running' && job.result?.length) actions.followDiskMoves(job.result.map(({ from, to }) => ({ from, to })));
    });
    return () => (off(), offList());
  }, []);
  const [hostKey, setHostKey] = useState(null);
  useEffect(() => window.desktop?.remote?.onHostKey(setHostKey), []);
  // Questions while signing in (a password not saved, a one-time code), one at a time.
  const [prompts, setPrompts] = useState([]);
  useEffect(() => {
    const remote = window.desktop?.remote;
    if (!remote) return;
    const offAsk = remote.onPrompt((info) => setPrompts((list) => [...list, info]));
    const offGone = remote.onPromptGone?.(({ question }) => setPrompts((list) => list.filter((p) => p.question !== question)));
    return () => (offAsk(), offGone?.());
  }, []);
  const answerPrompt = (info, answer) => {
    window.desktop.remote.answerPrompt(info.question, answer);
    setPrompts((list) => list.filter((p) => p.question !== info.question));
  };
  // Files on servers set to save automatically: a moment after the last edit.
  useEffect(() => {
    const timers = new Map();
    const undecided = new Set();
    return store.subscribe((reason, detail) => {
      if (reason !== 'disk' || !detail?.text || !isRemotePath(detail.path) || !server(remoteParts(detail.path).id)?.autoSave) return;
      clearTimeout(timers.get(detail.path));
      timers.set(
        detail.path,
        setTimeout(async () => {
          const tab = store.diskTab(detail.path);
          if (!tab?.dirty || tab.conflict || tab.saving || tab.follow) return;
          hostRef.current?.flushAll();
          // Not reached: the tab says so, and the edits wait on this device.
          const result = await saveDiskTab(detail.path, { quiet: true }).catch(() => null);
          if (result === 'conflict') toast(`${tab.name} changed on the server, so it was not saved. Compare, reload, or keep yours.`, { kind: 'error', timeout: 10000 });
          // Saving would ask (mixed line endings, characters Windows-1252 cannot hold): Ctrl+S asks, once.
          if (result === 'undecided' && !undecided.has(detail.path)) {
            undecided.add(detail.path);
            toast(`${tab.name} is not saved automatically until you choose how: press Ctrl+S.`, { timeout: 10000 });
          }
        }, 1500),
      );
    });
  }, []);
  useEffect(
    () =>
      onSyncResult((result) => {
        for (const c of result.conflicts) {
          const message =
            c.reason === 'edited' ? `“${c.name}” was edited on two devices; the other version is kept as this copy.`
            : c.reason === 'deleted' ? `A file you were editing was deleted on another device; your edits are kept as “${c.name}”.`
            : `${c.path.split('/').pop()} changed elsewhere; your edits are kept as “${c.name}”.`;
          toast(message, { timeout: 12000, action: { label: 'Open', run: () => actions.openFile(c.id) } });
        }
      }),
    [],
  );

  // The editor. Layout effects (here and for switching tabs) run in the same
  // render, so keys typed right after opening a tab go to that tab.
  useLayoutEffect(() => {
    hostRef.current = createEditorHost(editorEl.current, {
      settings: editorOptions(getSettings()),
      onOpenLink: (target) => actions.openLink(target),
      // "file:line" Ctrl+clicked: from the file's folder when it has one.
      onOpenRef: (ref, key) => {
        const k = parseKey(key);
        const base = k?.kind === 'disk' ? parentDir(k.path) : '';
        actions.openRef(ref, base);
      },
      // Ctrl+click on a name in a program (the cursor is on it): its definition, as F12.
      onDefinition: () => actions.goToDefinition(),
      // The text right-clicked: its menu (codeMenu.js), for that pane.
      onTextMenu: (at) => setTextMenu(at),
      onSuggest: (request) => actions.suggestText(request),
      onNextEdit: (request) => actions.nextEdits(request),
      // A problem's tooltip: the model explains it, or fixes the file's problems.
      onProblemAction: (kind, key, problem) => (kind === 'quickfix' ? actions.quickFix({ key, from: problem.from, to: problem.to }) : kind === 'fix' ? actions.fixProblems(key) : actions.explainProblem(problem, key)),
      // An image pasted or dropped into the text: read its text.
      onImage: (file) => actions.readImages([{ blob: file, name: file.name || 'Pasted image' }]),
      onPasteFiles: (files) => actions.openPastedFiles(files),
      onPastePath: (path) => actions.offerPastedPath(path),
      onLineMenu: (at) => setLineMenu(at),
      onGitMark: (at) => setGitMenu(at),
      // The change peek's Revert and Stage.
      onGitChange: ({ key, action, line }) => (action === 'revert' ? actions.revertChangeAt(key, line) : actions.stageChangeAt(key, line)),
      // The inline blame or the blame column hovered, clicked or tapped: the commit's card.
      onBlame: (event) => actions.blameEvent(event),
      // The breadcrumbs over the text: where the file is, and a crumb's menu.
      crumbPlace: (key) => actions.crumbPlace(key),
      onCrumbMenu: (m) => actions.crumbMenu(m),
      onTestMark: ({ key, test, debug }) => (debug ? actions.debugTest({ key, test }) : actions.runTests({ scope: 'test', key, test })),
      // The breakpoint gutter: a click toggles, a right-click opens the menu; edits move them.
      onBreakpointClick: ({ key, line, x, y, menu }) => (menu ? setBpMenu({ key, line, x, y }) : actions.toggleBreakpoint(key, line)),
      onBreakpointsMoved: ({ key, list }) => actions.breakpointsMoved(key, list),
      // Comments (commentView.js): a line's mark clicked opens them; edits move them.
      onCommentMark: ({ key, ids, x, y }) => actions.openComments(key, ids, { x, y: y + 12 }),
      onCommentsMoved: (key) => actions.commentsMoved(key),
      linkTargets: () => store.live().map((f) => linkName(f.name)),
      // A tab's editor state is gone (closed, or made again under a new path): its server forgets it.
      onDrop: (key) => {
        lspRef.current?.forget(key);
        actions.flushBreakpointMoves(key);
        blameAsks.current.delete(key);
      },
      onChange(key, text, { urgent } = {}) {
        const k = parseKey(key);
        // A file locked with a password: sealed before it reaches the store (lockedTabs.js); one
        // not open here never takes a plain text (its lock is not undone by an editor's leftovers).
        if (locks.isOpen(key)) return void locks.write(key, text);
        if (locks.isLocked(key)) return;
        if (k?.kind === 'repo') return store.setRepoText(k.path, text, { urgent });
        if (k?.kind === 'disk') return store.setDiskText(k.path, text, { urgent });
        const file = store.get(k.id);
        if (!file) return;
        const before = store.text(k.id);
        store.setText(k.id, text, { urgent });
        // Pasted into a new tab: guess the language.
        if (!before.trim() && text.length > 20 && !file.language && !findLanguage(file.name)) {
          const guess = guessLanguage(text);
          if (guess) actions.patch(k.id, { language: guess });
        }
      },
      onCursor: reportCursor,
      onProblems(key, list, language, { server = false } = {}) {
        const checked = server || language === 'JSON' || SYNTAX_LANGUAGES.has(language) || list.some((p) => p.source === 'Git');
        setProblems((all) => {
          const was = all[key];
          if (!checked) return was ? (({ [key]: _gone, ...rest }) => rest)(all) : all;
          if (was && was.language === language && JSON.stringify(was.list) === JSON.stringify(list)) return all;
          return { ...all, [key]: { list, language } };
        });
      },
      onShortcut(name) {
        // Ctrl+S is handled by the window's key handler (saveOrSync), which sees it too.
        if (name === 'toggleWrap') actions.toggleWrap?.();
        if (name === 'format') actions.formatDocument?.();
        if (name === 'definition') actions.goToDefinition();
        if (name === 'usages') actions.findUsages();
        if (name === 'renameSymbol') actions.renameSymbol();
        if (name === 'quickFix') actions.quickFix();
        if (name === 'organizeImports') actions.organizeImports();
        return true;
      },
    });
    // Texts from elsewhere (synced, reloaded) reach a locked tab through its key (lockedTabs.js).
    editorHost = locks.guard(hostRef.current);
    // A conflict bar's Compare, merge view and model's merge (conflictView.js).
    hostRef.current.setConflictHandler(({ key, action, index }) => (action === 'compare' ? actions.compareConflict(key, index) : action === 'merge-view' ? actions.openMergeView(key, index) : actions.mergeConflictWithModel(key, index)));
    lspRef.current = createLanguageServers({
      host: hostRef.current,
      onChange: () => setLspTick((n) => n + 1),
      onMessage: (text, kind) => toast(text, { kind, timeout: 8000 }),
      openPath: (path) => actions.openDiskPath(path),
      // A synced file or tracker document (its tab key).
      openKey: (key) => actions.openFile(key.startsWith('f:') ? key.slice(2) : key),
      // Edits a server asks for (after a command): shown first when they reach files not open.
      // The answer to workspace/applyEdit: applied, and why not.
      applyEdit: (edit, { label, server, placeOf }) => actions.applyWorkspaceEdit(edit, { title: label || `Changes from ${server}`, userEvent: 'input.codeaction', placeOf }).then(({ applied, failureReason }) => (failureReason ? { applied, failureReason } : { applied })),
      onQuickFix: () => actions.quickFix(),
      // Settings → Language servers, per language: off, and which server.
      languages: () => languageOptions(getSettings().lspLanguages),
    });
  }, []);
  // The breadcrumbs read their place again when the folders in Folders, the servers, or the open
  // synced file's name or project change.
  const crumbSig = (() => {
    const k = parseKey(store.session.active);
    const f = k?.kind === 'file' ? store.get(k.id) : null;
    return `${(settings.folderSections ?? []).join('\n')}|${settings.folder ?? ''}|${f ? `${f.name}|${f.project ?? ''}` : ''}`;
  })();
  useEffect(() => hostRef.current?.refreshCrumbs?.(), [crumbSig]);
  useEffect(() => onServers(() => hostRef.current?.refreshCrumbs?.()), []);
  // Turned off in Settings: the tabs lose their servers (turned on again: when shown next).
  useEffect(() => {
    if (settings.languageServers === false) lspRef.current?.detachAll();
  }, [settings.languageServers]);
  // A language turned on or off, or another server chosen for it (Settings): its servers stop and
  // the tabs look again (the open one at once).
  const lspLanguagesWere = useRef(settings.lspLanguages);
  useEffect(() => {
    const changed = changedLanguages(lspLanguagesWere.current, settings.lspLanguages);
    lspLanguagesWere.current = settings.lspLanguages;
    if (!changed.length || !lspRef.current) return;
    lspRef.current.languagesChanged(changed).then(() => attachLanguageServer(store.session.active));
  }, [settings.lspLanguages]);
  // A server of your own added or removed (Settings): the tabs without one look again.
  useEffect(() => {
    const onChanged = () => lspRef.current?.refresh(getSettings().languageServers !== false ? store.session.active : null);
    window.addEventListener('lsp:servers-changed', onChanged);
    return () => window.removeEventListener('lsp:servers-changed', onChanged);
  }, []);
  useEffect(
    () => hostRef.current?.applySettings(editorOptions(settings)),
    [settings.theme, settings.wordWrap, settings.showWhitespace, settings.tabSize, settings.lineNumbers, settings.problems, settings.indentGuides, settings.bracketColors, settings.stickyScroll, settings.detectIndent, settings.indentChosen, settings.emmet, settings.linkedTags, settings.ctrlClickDefinition, settings.inlineSuggest, settings.nextEdits, settings.llm],
  );
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      hostRef.current?.applySettings(editorOptions(getSettings()));
      setSystemTheme((n) => n + 1);
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const activeKey = store.session.active;
  // The open tab's group (a project or a folder), for the status bar.
  const viewNow = tabViewState(settings);
  const activeGroup = activeKey && viewNow.groups.length > 1 ? (viewNow.groups.find((g) => g.id === viewNow.groupOfKey(activeKey) && (g.kind === 'project' || g.kind === 'folder')) ?? null) : null;
  // Tabs on disk and on servers, for Ctrl+P (their folders may not be open in Folders).
  const openDiskTabs = () =>
    store.session.open
      .filter((k) => k.startsWith('d:'))
      .map((key) => {
        const d = store.diskTab(key.slice(2));
        const g = viewNow.groups.find((x) => x.id === viewNow.groupOfKey(key));
        return d && { id: key, name: d.name, path: d.path, rel: d.name, kind: kindOfKey(key), where: g?.name ?? '', color: g?.color ?? '' };
      })
      .filter(Boolean);
  // Compare with…: the open tabs nearest the open one first, my files and tracker documents,
  // each with where it is and the color of its project or folder group.
  const compareSources = () => {
    const projects = projectList(store.live(), store.projects());
    const projectGroup = (name) => {
      const p = name && projects.find((x) => x.key === projectKey(name));
      return p ? { name: p.name, color: p.color } : null;
    };
    const tabGroup = (key) => {
      const g = viewNow.groups.find((x) => x.id === viewNow.groupOfKey(key));
      return g && (g.kind === 'project' || g.kind === 'folder') ? { name: g.name, color: g.color } : null;
    };
    const tabRow = ({ key, near }) => {
      const k = parseKey(key);
      const kind = kindOfKey(key);
      if (k.kind === 'file') {
        const f = store.get(k.id);
        return f && { id: key, name: f.name, kind, project: f.project, language: f.language, near, detail: placeOfKey(key), group: tabGroup(key) };
      }
      if (k.kind === 'disk') {
        const d = store.diskTab(k.path);
        return d && { id: key, name: d.name, kind, path: k.path, rel: relInFolders(k.path, settings), near, detail: placeOfPath(k.path), group: tabGroup(key) };
      }
      const doc = store.doc(k.path);
      const name = store.repoTab(k.path)?.name ?? doc?.name;
      return name && { id: key, name, kind, project: doc?.project ?? '', item: doc?.item.title, near, detail: placeOfKey(key), group: tabGroup(key) };
    };
    const nameOfKey = (key) => {
      const k = parseKey(key);
      return k?.kind === 'file' ? store.get(k.id)?.name : k?.kind === 'disk' ? store.diskTab(k.path)?.name : store.repoTab(k?.path)?.name;
    };
    const tabs = nearestTabs([...viewNow.keys, ...viewNow.guests], activeKey, nameOfKey, store.session.open).map(tabRow).filter(Boolean);
    const files = store
      .live()
      .filter((f) => fileKey(f.id) !== activeKey)
      .sort((a, b) => (b.modifiedAt > a.modifiedAt ? 1 : -1))
      .map((f) => ({ id: fileKey(f.id), name: f.name, kind: 'synced', project: f.project, language: f.language, modifiedAt: f.modifiedAt, detail: ['My files', f.project].filter(Boolean).join(' · '), group: projectGroup(f.project) }));
    const docRows = docs
      .filter((d) => repoKey(d.path) !== activeKey)
      .sort((a, b) => (b.modifiedAt > a.modifiedAt ? 1 : -1))
      .map((d) => ({ id: repoKey(d.path), name: d.name, kind: 'doc', project: d.project, item: d.item.title, modifiedAt: d.modifiedAt, detail: `Rumbo · ${d.item.title}`, group: projectGroup(d.project) }));
    const rootGroups = new Map();
    const groupOfRoot = (dir) => {
      if (!rootGroups.has(dir)) {
        const g = folderGroupOf(dir, settings);
        rootGroups.set(dir, g && (g.kind === 'project' || g.kind === 'folder') ? { name: g.name, color: g.color } : null);
      }
      return rootGroups.get(dir);
    };
    return { current: { name: activeName, detail: placeOfKey(activeKey) }, tabs, files, docs: docRows, groupOfRoot };
  };
  const active = parseKey(activeKey);
  const activeFile = active?.kind === 'file' ? store.get(active.id) : null;
  const activeRepo = active?.kind === 'repo' ? store.repoTab(active.path) : null;
  const activeDisk = active?.kind === 'disk' ? store.diskTab(active.path) : null;
  // A comparison in its tab (two files or two folders) takes the editor's place.
  const activeCompare = active?.kind === 'compare' ? store.compare(active.id) : null;
  const activeName = activeFile?.name ?? activeRepo?.name ?? activeDisk?.name ?? '';
  // A file locked with a password (locked.js): open here (its text in memory) or not (its lock
  // screen shows in the editor's place, as for an encrypted file not unlocked).
  const activeLocked = Boolean(activeKey && !activeCompare && locks.isLocked(activeKey));
  const lockOpen = activeLocked && locks.isOpen(activeKey);
  const lockShown = activeLocked && !lockOpen && view === 'editor' && !compare;
  // The name its text has inside ("notes.md.locked" → "notes.md"), for its language and preview.
  const shownName = activeLocked ? shownNameOf(activeName, locks.headerOf(activeKey)) : activeName;
  // The text of the open tab, whatever its kind (a locked one's while it is open here, else nothing).
  const activeText = () => (activeLocked ? (locks.plainOf(activeKey) ?? '') : activeFile ? store.text(activeFile.id) : ((activeRepo ?? activeDisk)?.text ?? ''));
  const languageName = activeKey && !activeCompare ? (findLanguage(shownName, activeFile?.language || (activeLocked ? locks.headerOf(activeKey)?.language : ''))?.name ?? PLAIN_TEXT) : '';
  const previewType = activeKey ? previewKind(shownName, languageName) : '';
  // An encrypted file this device cannot read yet shows a lock instead of the editor.
  const activeSealed = Boolean(activeFile && store.isSealed(activeFile.id));
  // Its text and its name never go to the model: no bubble, and the panel offers help with the editor only.
  const activeEncrypted = Boolean(activeFile?.encrypted) || isPrivateKey(activeKey);
  // What hides the editor's text: an encrypted file not unlocked, a locked one not open.
  const textGone = activeSealed || lockShown;
  // A password vault (passwords.js): a locked file open here whose text is a vault's shows as a
  // list of logins (ui/passwordVault.js) in the editor's place, never as text.
  const vaultShown = Boolean(lockOpen && view === 'editor' && !compare && isVaultText(locks.plainOf(activeKey)));
  // A draw.io diagram (name.drawio, .dio, .drawio.xml) shows as a diagram in the editor's place
  // (ui/diagramView.js) unless shown as text: never one locked with a password (as previews), the
  // tail of a huge file, nor where the build has no diagram editor or in the Android app.
  const diagramTab = Boolean(activeKey && !activeCompare && view === 'editor' && !compare && isDiagramName(activeName) && !activeLocked && !activeSealed && !activeDisk?.doc && !activeDisk?.truncated && !activeRepo?.doc);
  const diagramShown = diagramTab && diagramsHere !== false && !diagramText.has(activeKey);
  const showPreview = Boolean(previewType) && preview.has(activeKey) && !compare && !textGone && !diagramShown;
  // A document (PDF, e-book, Word…) shows as it looks, in the editor's place, unless "As text".
  const docShown = Boolean(((activeDisk?.doc && !activeDisk.asText) || activeRepo?.doc) && view === 'editor' && !compare);
  // A comparison belongs to its tab.
  useEffect(() => {
    if (compare && compare.key !== activeKey) setCompare(null);
  }, [activeKey]);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!activeKey || view !== 'editor' || (!activeFile && !activeRepo && !activeDisk) || activeSealed || docShown || diagramShown || vaultShown || (activeLocked && !lockOpen)) {
      host.hide();
      return;
    }
    host.show(activeKey, {
      text: activeText(),
      name: shownName,
      language: activeFile?.language || (activeLocked ? (locks.headerOf(activeKey)?.language ?? '') : ''),
    });
    // A followed file, or the tail of a huge one, is read-only.
    if (activeDisk) host.setReadOnly(activeKey, diskReadOnly(activeDisk));
    setBig(host.isBig(activeKey));
    // Code gets its language server (started when needed).
    attachLanguageServer(activeKey);
    if (!isNarrow()) host.focus();
  }, [activeKey, view, Boolean(activeFile || activeRepo || activeDisk), activeSealed, docShown, diagramShown, activeLocked, lockOpen]);
  // The comments of the tabs shown (the main pane's and the panes'), after they show; none on a file
  // locked or encrypted. The card's comment is the one marked.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    for (const key of [activeKey, ...host.panes].filter(Boolean)) {
      if (!keepsComments(key)) continue;
      host.setComments(key, actions.commentsAllowed(key) ? commentsOf(key) : [], commentCard?.key === key ? (commentCard.ids?.[0] ?? null) : null);
    }
  }, [activeKey, commentsTick, commentCard?.key, commentCard?.ids?.[0], store.session.panes.join('|'), lockOpen, view]);
  // A diagram shown as text where this build has no diagram editor (or in the Android app): said once.
  const diagramTold = useRef(false);
  useEffect(() => {
    if (!diagramTab || diagramsHere !== false || diagramTold.current) return;
    diagramTold.current = true;
    toast(
      isAndroidApp()
        ? 'draw.io diagrams open as text in the Android app: the diagram editor is in the desktop app and the web app.'
        : 'The diagram editor (draw.io) is not in this build, so the diagram shows as text. Builds made after npm run drawio have it.',
      { timeout: 10000 },
    );
  }, [diagramTab, diagramsHere]);

  /**
   * The language server of a tab shown: a disk tab's on this computer, or on its SSH server
   * (where it runs; its project is looked for up to the home folder there), or for a synced file
   * or tracker document alone (on this computer; never an encrypted one). Settings can leave the
   * last two out.
   */
  function attachLanguageServer(key) {
    const lsp = lspRef.current;
    const s = getSettings();
    if (!lsp || !key || s.languageServers === false || hostRef.current?.isBig(key)) return;
    const k = parseKey(key);
    // A file locked with a password: never to a server (one it had is let go).
    if (isPrivateKey(key) && k?.kind === 'disk') return lsp.detach(key);
    if (k?.kind === 'disk') {
      const disk = store.diskTab(k.path);
      if (!disk || disk.doc) return;
      if (!isRemotePath(disk.path)) return lsp.attach(key, disk.path);
      if (s.languageServersRemote === false || !hasShell(server(remoteParts(disk.path).id))) return;
      return lsp.attach(key, disk.path);
    }
    if (s.languageServersNotes === false) return;
    if (k?.kind === 'file') {
      const f = store.get(k.id);
      // Encrypted or locked text never goes to a server (one it had is let go).
      if (!f || isPrivateKey(key)) return lsp.detach(key);
      return lsp.attachNote(key, f.name);
    }
    if (k?.kind === 'repo') {
      const r = store.repoTab(k.path);
      if (r) return lsp.attachNote(key, r.name);
    }
  }
  // Renamed (another kind of file), encrypted, or a kind of file turned on or off in Settings.
  const lspPlaces = useRef(null);
  useEffect(() => {
    const now = `${settings.languageServersRemote !== false}/${settings.languageServersNotes !== false}`;
    if (lspPlaces.current && lspPlaces.current !== now) lspRef.current?.detachAll();
    lspPlaces.current = now;
    if (activeKey) attachLanguageServer(activeKey);
  }, [activeName, Boolean(activeFile?.encrypted), settings.languageServersRemote, settings.languageServersNotes]);

  // ---- Language servers (desktop): F12, Shift+F12 and F2 ask the file's server first ----
  // The editor's own ways (codeNav.js: the declarations it recognizes) when there is none.
  const ownWays = useRef(null);
  ownWays.current ??= { goToDefinition: actions.goToDefinition, findUsages: actions.findUsages, renameSymbol: actions.renameSymbol };
  const serverOf = (key) => (lspRef.current?.has(key) ? lspRef.current : null);
  /**
   * Places the server of tab `key` answered with ([{ uri, range }]) as { path, line, column,
   * length, text } (the line, when it can be read); a synced file's also carry its `id`.
   */
  actions.serverPlaces = async (locs, key) => {
    const texts = new Map();
    const textOf = async (path) => {
      if (!texts.has(path)) {
        let text = hostRef.current?.stateOf(diskKey(path))?.doc.toString() ?? store.diskTab(path)?.text ?? null;
        // Files not open are read (only those inside the folders you opened; 40 at most).
        if (text == null && texts.size < 40) text = await window.desktop.disk.read(path).then((r) => r.text, () => null);
        texts.set(path, text);
      }
      return texts.get(path);
    };
    const out = [];
    for (const l of locs.slice(0, 500)) {
      const place = lspRef.current?.placeOf(key, l.uri);
      if (!place) continue;
      const { start, end } = l.range;
      const at = { line: start.line + 1, column: start.character + 1, length: end.line === start.line ? end.character - start.character : 0 };
      if (!place.path) {
        // A synced file (open in its tab): shown by its name.
        const text = hostRef.current?.stateOf(place.key)?.doc.toString() ?? null;
        out.push({ ...at, id: place.key.startsWith('f:') ? place.key.slice(2) : place.key, path: tabName(place.key), text: text == null ? null : lineOf(text, start.line) });
        continue;
      }
      const text = await textOf(place.path);
      out.push({ ...at, path: place.path, text: text == null ? null : lineOf(text, start.line) });
    }
    return out;
  };
  actions.openPlace = (p) => (p.id ? actions.openFile(p.id, { line: p.line, column: p.column, length: p.length }) : actions.openDiskPath(p.path, { line: p.line, column: p.column, length: p.length }));
  // Whether a place a server answered is the name `w` (codeWord) itself.
  const atPlace = (p, w) => {
    const sameFile = p.id ? p.id === w.ctx.key || fileKey(p.id) === w.ctx.key : diskKey(p.path) === w.ctx.key;
    const before = w.ctx.text.slice(0, w.from);
    const column = w.from - before.lastIndexOf('\n');
    return sameFile && p.line === before.split('\n').length && column >= p.column && column <= p.column + Math.max(p.length, 1);
  };
  actions.goToDefinition = async () => {
    const w = actions.codeWord();
    if (!w) return;
    const lsp = serverOf(w.ctx.key);
    if (lsp) {
      try {
        const places = await actions.serverPlaces(lsp.locations(await lsp.request(w.ctx.key, 'textDocument/definition', w.from, {}, 'definitionProvider')), w.ctx.key);
        // Already on the declaration: where it is used instead (as IDEs do).
        if (places.length === 1 && atPlace(places[0], w)) return actions.findUsages();
        if (places.length === 1) return actions.openPlace(places[0]);
        if (places.length > 1) return setDialog({ type: 'declarations', word: w.word, places: places.map((p) => ({ ...p, text: p.text?.trim() ?? '' })) });
      } catch {
        // the server could not say: the editor's own way
      }
    }
    return ownWays.current.goToDefinition();
  };
  actions.findUsages = async () => {
    const w = actions.codeWord();
    if (!w) return;
    const lsp = serverOf(w.ctx.key);
    if (lsp) {
      try {
        const result = await lsp.request(w.ctx.key, 'textDocument/references', w.from, { context: { includeDeclaration: true } }, 'referencesProvider');
        const here = parseKey(w.ctx.key)?.path ?? tabName(w.ctx.key);
        // This file first, then the others by name; each by line.
        const list = (await actions.serverPlaces(lsp.locations(result), w.ctx.key)).sort((a, b) => (b.path === here) - (a.path === here) || a.path.localeCompare(b.path) || a.line - b.line || a.column - b.column);
        if (list.length) {
          setRefs({ word: w.word, list, server: lsp.statusOf(w.ctx.key)?.server ?? 'the language server' });
          return setPanel('references');
        }
      } catch {
        // the editor's own way
      }
    }
    return ownWays.current.findUsages();
  };
  actions.renameSymbol = async () => {
    const w = actions.codeWord();
    if (!w) return;
    const lsp = serverOf(w.ctx.key);
    const provider = lsp?.capability(w.ctx.key, 'renameProvider');
    if (!provider) return ownWays.current.renameSymbol();
    let word = w.word;
    // The server says first whether (and what) can be renamed here.
    if (provider.prepareProvider) {
      try {
        const r = await lsp.request(w.ctx.key, 'textDocument/prepareRename', w.from);
        if (!r) return toast(`“${w.word}” cannot be renamed here.`);
        if (r.placeholder) word = r.placeholder;
      } catch (err) {
        return toast(`“${w.word}” cannot be renamed: ${err?.message ?? err}`, { kind: 'error', timeout: 8000 });
      }
    }
    setDialog({ type: 'renameSymbol', word, key: w.ctx.key, pos: w.from });
  };
  /** F2 with a server: its rename, everywhere it finds the name (other files: shown first). */
  actions.renameWithServer = async ({ key, pos, word }, newName) => {
    let edit;
    try {
      edit = await lspRef.current?.request(key, 'textDocument/rename', pos, { newName }, 'renameProvider');
    } catch (err) {
      return toast(`Could not rename “${word}”: ${err?.message ?? err}`, { kind: 'error', timeout: 8000 });
    }
    if (!edit || !editPlan(edit).files.length) return toast(`The language server has nothing to rename for “${word}”.`);
    return actions.applyWorkspaceEdit(edit, { title: `Rename “${word}” to “${newName}”`, preview: 'always', userEvent: 'input.rename', placeOf: (uri) => lspRef.current?.placeOf(key, uri) });
  };

  /**
   * Makes the edits a language server asks for (a rename, a quick fix, workspace/applyEdit):
   * - a tab with an editor changes as an edit Ctrl+Z takes back; an open tab not shown yet gets
   *   the change in its text; neither is saved (like typing);
   * - files not open are written to disk, each only if it did not change since it was read;
   *   new files are made inside the folders you opened (renaming or deleting files: not done);
   * - `preview` 'always' shows the changes first when they reach other files, 'auto' when they
   *   reach files not open, 'never' does not;
   * - `placeOf(uri)` says where a file is ({ key, path }: on a server, or a synced file's tab).
   * Undo (in the message) takes it all back where nothing changed since. Returns
   * { applied, failureReason }, the answer to workspace/applyEdit.
   */
  actions.applyWorkspaceEdit = async (edit, { title = 'Changes', preview = 'auto', userEvent = 'input', placeOf = null, quiet = false, serverText = true } = {}) => {
    const plan = editPlan(edit);
    if (plan.unsupported.length) {
      toast(`${title}: this would ${plan.unsupported.join(' and ')} files, which the editor does not do. Nothing was changed.`, { kind: 'error', timeout: 9000 });
      return { applied: false, failureReason: `The editor does not ${plan.unsupported.join(' or ')} files.` };
    }
    if (!plan.files.length && !plan.creates.length) return { applied: true };
    const host = hostRef.current;
    const lsp = lspRef.current;
    host.flushAll();
    // Line breaks as the editor keeps them (files with \r\n are written back with theirs).
    const clean = (edits) => edits.map((e) => ({ ...e, newText: String(e.newText ?? '').replace(/\r\n?/g, '\n') }));
    const where = (uri) => {
      if (placeOf) return placeOf(uri);
      const path = uriPath(uri);
      return path ? { key: diskKey(path), path } : null;
    };
    const entries = [];
    for (const c of plan.creates) {
      const path = where(c.uri)?.path;
      if (path) entries.push({ path, kind: 'new', create: c, base: '', edits: [] });
    }
    for (const f of plan.files) {
      const place = where(f.uri);
      const path = place?.path;
      const edits = clean(f.edits);
      if (place && !path) {
        // A synced file: only while its tab is open (the server knows no other).
        const state = host.stateOf(place.key);
        const text = state?.doc.toString();
        const synced = serverText ? lsp?.syncedText(place.key) : null;
        entries.push(state ? { path: place.key, name: tabName(place.key), key: place.key, kind: 'tab', base: text, edits, ...(synced != null && synced !== text ? { error: 'changed since the server looked: try again' } : {}) } : { path: place.key, name: tabName(place.key), error: 'not open', edits });
        continue;
      }
      if (!path) {
        entries.push({ path: f.uri, error: 'not a file the editor can reach', edits });
        continue;
      }
      const made = entries.find((e) => e.kind === 'new' && e.path === path);
      if (made) {
        made.edits.push(...edits);
        continue;
      }
      const key = diskKey(path);
      const state = host.stateOf(key);
      if (state) {
        // An open tab: the edits are for the text the server had, which is the text now (just sent).
        const text = state.doc.toString();
        const synced = serverText ? lsp?.syncedText(key) : null;
        entries.push({ path, key, kind: 'tab', base: text, edits, ...(synced != null && synced !== text ? { error: 'changed since the server looked: try again' } : {}) });
        continue;
      }
      const tab = store.diskTab(path);
      if (tab && !tab.stale) {
        entries.push({ path, key, kind: 'stored', base: tab.text, edits });
        continue;
      }
      // Not open (or open but not read since the app started): on disk.
      try {
        const info = await window.desktop.disk.read(path);
        entries.push(info.truncated ? { path, error: 'too large', edits } : { path, kind: 'disk', base: info.text, info, edits });
      } catch (err) {
        entries.push({ path, error: ipcMessage(err), edits });
      }
    }
    for (const e of entries) {
      if (e.error) continue;
      e.next = applyTextEdits(e.base, e.edits);
      e.rows = changedLines(e.base, e.edits) ?? [];
      if (e.next === null) e.error = 'the change does not fit the file as it is now';
    }
    const elsewhere = entries.some((e) => e.kind === 'disk' || e.kind === 'new');
    const show = preview === 'always' ? entries.length > 1 || elsewhere : preview === 'auto' && elsewhere;
    let chosen = entries.filter((e) => !e.error);
    if (show) {
      const picked = await new Promise((resolve) => setDialog({ type: 'workspaceEdit', title, entries, onDone: resolve }));
      setDialog((d) => (d?.type === 'workspaceEdit' ? null : d));
      if (!picked) return { applied: false, failureReason: 'Cancelled.' };
      chosen = chosen.filter((e) => picked.includes(e.path));
    }
    const skipped = entries.filter((e) => e.error).map((e) => ({ path: e.path, reason: e.error }));
    const undo = [];
    const written = [];
    const made = [];
    let places = 0;
    for (const e of chosen) {
      try {
        if (e.kind === 'tab') {
          if (host.stateOf(e.key)?.doc.toString() !== e.base) throw new Error('it changed meanwhile');
          host.applyChanges(e.key, { changes: textChanges(e.base, e.edits), userEvent });
          undo.push({ kind: 'tab', key: e.key, before: e.base, after: e.next });
        } else if (e.kind === 'stored') {
          if (store.diskTab(e.path)?.text !== e.base) throw new Error('it changed meanwhile');
          store.setDiskText(e.path, e.next, { urgent: true });
          undo.push({ kind: 'stored', path: e.path, before: e.base, after: e.next });
        } else if (e.kind === 'new') {
          const dir = e.path.replace(/[\\/][^\\/]*$/, '');
          await newTextFile(dir, e.path.slice(dir.length + 1), { text: e.next });
          made.push(e.path);
          undo.push({ kind: 'new', path: e.path, text: e.next });
        } else {
          // A file with mixed line endings keeps each line's own.
          const format = writeFormat(e.info, e.next, defaultEol(e.path, e.next).eol);
          const w = await window.desktop.disk.write(e.path, e.next, { ...format, expectedMtime: e.info.mtimeMs });
          if (w.conflict) throw new Error('it changed on disk meanwhile');
          written.push(e.path);
          undo.push({ kind: 'disk', path: e.path, before: e.base, format: writeFormat(e.info, e.base), mtimeMs: w.mtimeMs });
        }
        places += e.edits.length;
      } catch (err) {
        skipped.push({ path: e.path, reason: ipcMessage(err) });
      }
    }
    if (written.length || made.length) lsp?.filesChanged(written, { created: made });
    const nameOf = (p) => (/^[fr]:/.test(p) ? tabName(p) : String(p).split(/[\\/]/).pop());
    const undoAll = async () => {
      const failed = [];
      const back = [];
      for (const u of [...undo].reverse()) {
        try {
          if (u.kind === 'tab') {
            if (!host.restoreText(u.key, u.after, u.before)) failed.push(u.key.slice(2));
          } else if (u.kind === 'stored') {
            if (store.diskTab(u.path)?.text === u.after) store.setDiskText(u.path, u.before, { urgent: true });
            else failed.push(u.path);
          } else if (u.kind === 'new') {
            const now = await window.desktop.disk.read(u.path);
            if (now.text === u.text) await window.desktop.folders.trash([u.path]);
            else failed.push(u.path);
          } else {
            const w = await window.desktop.disk.write(u.path, u.before, { ...u.format, expectedMtime: u.mtimeMs });
            if (w.conflict) failed.push(u.path);
            else back.push(u.path);
          }
        } catch {
          failed.push(u.path ?? u.key);
        }
      }
      if (back.length) lsp?.filesChanged(back);
      const why = failed.length ? `${failed.map(nameOf).join(', ')} changed since` : '';
      if (!quiet) toast(failed.length ? `Undone, except in ${failed.map(nameOf).join(', ')} (changed since).` : 'Undone.', { kind: failed.length ? 'error' : 'info', timeout: 8000 });
      return why;
    };
    const files = undo.length;
    // A quick fix in the open file speaks for itself; anything wider (or that failed) is told.
    if (!quiet && (files > 1 || written.length || made.length || skipped.length || preview === 'always')) {
      toast(
        `${title}: ${places} change${places === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}${written.length + made.length ? ` (${written.length + made.length} saved to disk)` : ''}.${skipped.length ? ` Not changed: ${skipped.map((x) => `${nameOf(x.path)} (${x.reason})`).join(', ')}.` : ''}`,
        { kind: skipped.length ? 'error' : 'info', timeout: 12000, ...(undo.length ? { action: { label: 'Undo', run: undoAll } } : {}) },
      );
    }
    const failureReason = skipped.map((x) => `${nameOf(x.path)}: ${x.reason}`).join('; ');
    const result = undo.length || !chosen.length ? { applied: true } : { applied: false, failureReason };
    // For callers that show the change themselves: how many files changed, why others did not,
    // and `undo` (takes it back where nothing changed since: '' when it did, else why not).
    return { ...result, done: undo.length, ...(skipped.length ? { skippedReason: failureReason } : {}), undo: undoAll };
  };

  // The catalog entry of the tab's language server (Format document's formatter per language).
  actions.lspEntryOf = (key) => lspRef.current?.entryOf(key) ?? null;
  /**
   * Format document with the tab's language server (the selection, or all): true when it did (or
   * found nothing to change); false when it has none that formats, or it failed.
   */
  actions.formatWithServer = async (key, part) => {
    const lsp = lspRef.current?.has(key) ? lspRef.current : null;
    if (!lsp?.capability(key, part ? 'documentRangeFormattingProvider' : 'documentFormattingProvider')) return false;
    const host = hostRef.current;
    const name = lsp.serverName(key);
    const state = host.stateOf(key);
    const before = state.doc.toString();
    const { tabs, size } = host.indentation(key);
    const options = { tabSize: size, insertSpaces: !tabs, ...(part ? {} : { trimTrailingWhitespace: true, insertFinalNewline: true, trimFinalNewlines: true }) };
    const at = (pos) => {
      const line = state.doc.lineAt(pos);
      return { line: line.number - 1, character: pos - line.from };
    };
    let edits;
    try {
      edits = part
        ? await lsp.requestFile(key, 'textDocument/rangeFormatting', { range: { start: at(part.from), end: at(part.to) }, options }, 'documentRangeFormattingProvider')
        : await lsp.requestFile(key, 'textDocument/formatting', { options }, 'documentFormattingProvider');
    } catch (err) {
      toast(`${name} could not format it: ${err?.message ?? err}`, { kind: 'error', timeout: 8000 });
      return false;
    }
    const changes = edits?.length ? textChanges(before, edits.map((e) => ({ ...e, newText: String(e.newText).replace(/\r\n?/g, '\n') }))) : [];
    if (changes === null) return false;
    if (host.stateOf(key)?.doc.toString() !== before) {
      toast('The text changed meanwhile; format it again.');
      return true;
    }
    if (changes.length) host.applyChanges(key, { changes, userEvent: 'input.format' });
    if (!changes.length || host.stateOf(key)?.doc.toString() === before) {
      toast(`Already formatted (${name})`);
      return true;
    }
    toast(`Formatted ${part ? 'the selection ' : ''}by ${name}`, { action: { label: 'Undo', run: () => hostRef.current?.run('undo') } });
    return true;
  };

  /**
   * Ctrl+. (or the 💡, or Quick fix… on a problem): the server's quick fixes and refactorings
   * for the selection or the cursor (or `at`: { key, from, to }), in a menu by the cursor.
   */
  actions.quickFix = async (at = null) => {
    const host = hostRef.current;
    const sel = host?.selectionInfo();
    const key = at?.key ?? sel?.key;
    const lsp = lspRef.current;
    if (!key || !lsp?.has(key)) return toast('Quick fixes come from a language server: open a code file from Folders (desktop app).', { timeout: 7000 });
    if (!lsp.capability(key, 'codeActionProvider')) return toast(`${lsp.serverName(key)} has no quick fixes.`);
    const from = at?.from ?? sel.from;
    const to = at?.to ?? sel.to;
    let result;
    try {
      result = await lsp.codeActions(key, from, to);
    } catch (err) {
      return toast(`No quick fixes: ${err?.message ?? err}`, { kind: 'error' });
    }
    const rows = codeActionRows(result);
    if (!rows.length) return toast('No quick fixes or refactorings here.');
    const r = host.coordsAt(key, from);
    setCodeMenu({ key, rows, at: r ? { x: r.left, y: r.bottom + 4 } : { x: innerWidth / 2 - 160, y: innerHeight / 3 } });
  };
  /** Carries out a code action (or a server command): its edit (resolved first if need be), then its command. */
  actions.runCodeAction = async (key, item) => {
    const lsp = lspRef.current;
    try {
      if (typeof item.command === 'string') return void (await lsp.executeCommand(key, item));
      const action = await lsp.resolveCodeAction(key, item);
      if (action.edit) {
        const done = await actions.applyWorkspaceEdit(action.edit, { title: action.title, userEvent: 'input.codeaction', placeOf: (uri) => lsp.placeOf(key, uri) });
        if (!done.applied) return;
      }
      if (action.command) await lsp.executeCommand(key, action.command);
    } catch (err) {
      toast(`${item.title}: ${err?.message ?? err}`, { kind: 'error', timeout: 8000 });
    }
  };
  /** Shift+Alt+O: the server sorts the file's imports and drops the unused ones. */
  actions.organizeImports = async ({ key } = {}) => {
    key = typeof key === 'string' ? key : store.session.active;
    const lsp = lspRef.current;
    if (!key || !lsp?.has(key)) return toast('Organize imports comes from a language server: open a code file from Folders (desktop app).', { timeout: 7000 });
    const state = hostRef.current.stateOf(key);
    let result = null;
    try {
      result = await lsp.codeActions(key, 0, state.doc.length, ['source.organizeImports']);
    } catch {
      // none
    }
    const row = codeActionRows(result).find((r) => r.kind.startsWith('source.organizeImports') && !r.disabled);
    if (!row) return toast(`${lsp.serverName(key)} has no imports to organize here.`);
    return actions.runCodeAction(key, row.item);
  };
  actions.setUpLanguageServer = (missing) => setDialog({ type: 'lspSetup', missing });
  actions.retryLanguageServer = () => lspRef.current?.retry(store.session.active);
  actions.showLanguageServers = () => setPanel((p) => (p === 'servers' ? null : 'servers'));
  actions.restartLanguageServer = async (id) => {
    await lspRef.current?.restart(id).catch((err) => toast(ipcMessage(err), { kind: 'error' }));
    setLspTick((n) => n + 1);
  };
  actions.stopLanguageServer = async (id) => {
    await lspRef.current?.stop(id).catch(() => {});
    setLspTick((n) => n + 1);
  };
  /** Opens a terminal (on this computer, or on the server `connId`) with `command` typed in, for the person to run. */
  actions.typeInTerminal = async (command, cwd = '', connId = 'local', { then = 'Then start the server from the status bar.' } = {}) => {
    if (!terminalsAvailable()) return toast('Terminals work in the desktop app.', { kind: 'error' });
    setTerminalShown(true);
    try {
      // `command` may be a function of the shell's kind (each its own quoting).
      await runInTerminal(connId, { cwd, line: command, label: 'Set up', enter: false });
      setTimeout(() => focusTerminal(), 100);
      toast(`The command is typed in the terminal: press Enter to run it. ${then}`, { timeout: 10000 });
    } catch (err) {
      toast(ipcMessage(err), { kind: 'error' });
    }
  };
  actions.copyText = (text) => navigator.clipboard.writeText(text).then(() => toast('Copied.'), () => toast('Could not copy.', { kind: 'error' }));

  actions.toggleWrap = () => saveSettings({ wordWrap: !getSettings().wordWrap });
  /** The text size on this device: a step larger (1) or smaller (-1), or the usual size (0). */
  actions.textSize = (step, { quiet = false } = {}) => {
    // A terminal in use (a Terminals tab open, or a terminal with the keys): its own size.
    if (terminalsAvailable() && (activeTerminalsTab() || document.activeElement?.closest?.('.terminal-screen'))) {
      const next = terminalTextSize(step);
      if (!quiet) toast(`Terminal text size: ${next} px${next === TERMINAL_FONT ? ' (the usual size)' : ''}`, { key: 'text-size', timeout: 1600 });
      return;
    }
    const now = clampFont(getSettings().fontSize);
    const next = step === 0 ? DEFAULT_FONT : stepFont(now, step);
    if (next !== now) saveSettings({ fontSize: next });
    if (!quiet) toast(`Text size: ${next} px${next === DEFAULT_FONT ? ' (the usual size)' : ''}`, { key: 'text-size', timeout: 1600 });
  };
  actions.toggleProblems = () => setPanel((p) => (p === 'problems' ? null : 'problems'));
  /** Ctrl+Shift+P: every command by name (as in VS Code). */
  actions.commandPalette = (query = '') => setDialog((d) => (d?.type === 'palette' ? null : { type: 'palette', query }));
  // ---- Indentation of the open tab ----
  const rememberIndent = (key, indent) => {
    const chosen = { ...getSettings().indentChosen };
    delete chosen[key];
    if (indent) chosen[key] = indent;
    // The last 300 picked are kept.
    saveSettings({ indentChosen: Object.fromEntries(Object.entries(chosen).slice(-300)) });
  };
  /** Tabs or spaces, or a width ({ tabs?, size? }) for the open tab; null: from its text again. */
  actions.setIndent = (patch) => {
    const key = store.session.active;
    const host = hostRef.current;
    if (!key || !host) return;
    if (patch === null) {
      rememberIndent(key, null);
      host.setIndentation(key, null);
      editorConfigs.current.delete(key);
      lookUpEditorConfig(key);
      return;
    }
    const now = host.indentation(key);
    const next = { tabs: patch.tabs ?? now.tabs, size: patch.size ?? now.size };
    rememberIndent(key, next);
    host.setIndentation(key, { ...next, source: 'chosen' });
  };
  /** Changes the open tab's indentation to tabs or spaces (an edit Ctrl+Z takes back). */
  actions.convertIndent = (toTabs) => {
    const key = store.session.active;
    const host = hostRef.current;
    if (!key || !host) return;
    const changed = host.convertIndentation(key, toTabs);
    rememberIndent(key, { tabs: toTabs, size: host.indentation(key).size });
    toast(changed ? `${changed.toLocaleString()} line${changed === 1 ? '' : 's'} now indented with ${toTabs ? 'tabs' : 'spaces'}` : `It is indented with ${toTabs ? 'tabs' : 'spaces'} already`);
  };
  // Files on disk and on servers: the indentation and line endings their .editorconfig gives them
  // (looked up once per file; given again to a tab opened anew).
  const editorConfigs = useRef(new Map()); // key → Promise of { indent: { tabs, size } | null, eol } or null
  const lookUpEditorConfig = (key) => {
    if (!key?.startsWith('d:') || !window.desktop?.disk?.editorConfig) return;
    if (!editorConfigs.current.has(key)) editorConfigs.current.set(key, window.desktop.disk.editorConfig(key.slice(2)).catch(() => null));
    editorConfigs.current.get(key).then((found) => {
      // Line endings: Save gives the file those (the status bar says so first); a file with no line
      // break yet simply has them.
      const path = key.slice(2);
      const tab = store.diskTab(path);
      const ecEol = found?.eol ?? undefined;
      if (tab && !tab.doc && tab.ecEol !== ecEol) store.diskPatch(path, { ecEol, ...(ecEol && tab.breaks === 0 && !tab.eolChosen ? { eol: ecEol, fileEol: ecEol } : {}) });
      const host = hostRef.current;
      const now = host?.indentation(key);
      const indent = found?.indent;
      if (!indent || !now || now.source === 'chosen' || now.source === 'editorconfig') return;
      host.setIndentation(key, { tabs: indent.tabs ?? now.tabs, size: indent.size ?? now.size, source: 'editorconfig' });
    });
  };
  // ---- Line endings of a file on disk (lineEndings.js): the status bar's menu converts them ----
  const [eolMenu, setEolMenu] = useState(null); // { path, at }
  /** The menu of the open disk tab's line endings, at `at` (else at the status bar's item, else under the file bar). */
  actions.lineEndingsMenu = (at = null) => {
    const k = parseKey(store.session.active);
    const tab = k?.kind === 'disk' ? store.diskTab(k.path) : null;
    if (!tab || tab.doc) return toast('Line endings are a file’s: open a file from Folders or the disk. My files and tracker documents keep their lines as they are.');
    if (diskReadOnly(tab) || actions.isLockedTab(store.session.active)) return toast(`${tab.name} cannot be changed here, so its line endings stay as they are.`);
    if (!at) {
      const el = [document.querySelector('.status-eol'), document.querySelector('.filebar [aria-label="More"]'), document.querySelector('.filebar')].find((e) => e && e.getBoundingClientRect().width > 0);
      const r = el?.getBoundingClientRect();
      at = !r ? { x: innerWidth / 2, y: innerHeight / 3 } : el.classList.contains('status-eol') ? { x: r.right, y: r.top - 4, right: true, above: true } : { x: r.right, y: r.bottom + 4, right: true };
    }
    setEolMenu({ path: k.path, at });
  };
  /**
   * Converts a disk tab's line endings (`to`: 'crlf', 'lf', 'cr', or 'keep' for a mixed file's lines
   * each keeping theirs): the tab is unsaved until saved, and the toast's Undo takes it back.
   */
  actions.setLineEndings = (path, to) => {
    const tab = store.diskTab(path);
    if (!tab || diskReadOnly(tab)) return;
    const before = { eol: tab.eol, eolChosen: tab.eolChosen, eolChoice: tab.eolChoice };
    const already = to !== 'keep' && to === fileEolOf(tab) && !tab.ecEol && !tab.eolChosen;
    store.setDiskEol(path, convertEndings(tab, to));
    if (already) return toast(`${tab.name} has ${EOL_NAMES[to]} line endings already.`);
    const now = store.diskTab(path);
    toast(to === 'keep' ? `${tab.name}: saving keeps each line’s own ending; new lines get ${EOL_NAMES[now.eol]}.` : `${tab.name}: ${EOL_NAMES[to]} line endings${now.dirty ? ' when saved (Ctrl+S)' : ''}.`, {
      timeout: 8000,
      action: { label: 'Undo', run: () => store.setDiskEol(path, before) },
    });
  };
  const eolItems = (path) => {
    const tab = store.diskTab(path);
    if (!tab) return [];
    const now = fileEolOf(tab);
    return [
      { heading: true, label: now === 'mixed' ? `Now mixed: ${mixedWords(tab.mixed)}` : `Now ${EOL_NAMES[now] ?? EOL_NAMES.lf}` },
      ...eolChoices(tab).map((c) => ({ label: c.label, hint: c.hint, checked: c.checked, run: () => actions.setLineEndings(path, c.id) })),
    ];
  };
  // Saving asks first when it must: a mixed file's endings nobody chose, characters a Windows-1252
  // file cannot hold (diskTabs.js saveQuestions). Each answer is a dialog; Cancel saves nothing.
  const askDialog = (d) => new Promise((resolve) => setDialog({ ...d, resolve }));
  useEffect(() => {
    setSaveQuestions(async (path, q) => {
      if (q.unencodable.length) {
        if (!(await askDialog({ type: 'encodingSave', path, chars: q.unencodable }))) return false;
        store.diskPatch(path, { encoding: 'utf-8' });
      }
      if (q.mixed) {
        const choice = await askDialog({ type: 'mixedSave', path });
        if (!choice) return false;
        store.setDiskEol(path, convertEndings(store.diskTab(path), choice));
      }
      return true;
    });
    return () => setSaveQuestions(null);
  }, []);
  useEffect(() => lookUpEditorConfig(activeKey), [activeKey]);
  // ---- Git: files in a repository, here, on SSH servers and in places (Docker, WSL) ----
  // The text at the last commit gives the editor its bar of changed lines; the branch goes
  // to the status bar. Asked when a tab shows and when the window comes back (a commit
  // made elsewhere); a server not connected now answers { offline } and what it said stays.
  const [gitHeads, setGitHeads] = useState({}); // key → { branch, root, tracked } or null
  /** Whether Git works for a path: on this computer, or on a server with a shell (SSH, Docker, WSL); not FTP. */
  // Where Git runs: here (the desktop app), on a server with a shell, in a place. The phone has no
  // git of its own: in the Android app only folders on SSH servers (0.48.1).
  const gitWorksAt = (p) => Boolean(p) && !isContentPath(p) && (isRemotePath(p) ? hasShell(server(remoteParts(p).id)) : !isAndroidApp());
  /** Where Git works, in words for messages. */
  const GIT_WHERE = isAndroidApp() ? 'on an SSH server (the phone has no Git of its own)' : 'on this computer, on an SSH server, or in a Docker container or WSL';
  /** Where a path's Git runs, for its messages: { kind: 'ssh'|'docker'|'wsl', name }, or null here. */
  const gitPlaceOf = (p) => {
    const conn = isRemotePath(p) ? server(remoteParts(p).id) : null;
    return conn ? { kind: conn.protocol === 'sftp' ? 'ssh' : conn.protocol, name: conn.name } : null;
  };
  const lookUpGit = (key) => {
    // A file locked with a password: no bar of changed lines, no blame (its text never goes to Git).
    if (key?.startsWith('d:') && lockedDisk(key.slice(2))) return void (hostRef.current?.setGitBase(key, null), hostRef.current?.setBlame(key, null));
    if (!key?.startsWith('d:') || !gitWorksAt(key.slice(2)) || !window.desktop?.git || store.diskTab(key.slice(2))?.doc) return;
    window.desktop.git.head(key.slice(2)).then(
      (head) => {
        if (head?.offline) return;
        hostRef.current?.setGitBase(key, head?.text ?? null);
        const next = head ? { branch: head.branch, root: head.root, tracked: head.text !== null } : null;
        setGitHeads((all) => (JSON.stringify(all[key]) === JSON.stringify(next) ? all : { ...all, [key]: next }));
        // HEAD may have moved (a commit, a switch): blame looks again (main says when nothing changed).
        if (head) lookUpBlame(key);
        else hostRef.current?.setBlame(key, null);
      },
      () => {},
    );
  };
  // ---- Blame (gitBlame.js in the editor, ui/blame.js): who changed each line, and when ----
  // A shown tab of a file here in a repository gets the blame of its text as it is in the editor
  // (unsaved lines are not committed yet), when the inline blame is on or the tab has the column.
  // Asked when Git is looked up (a tab shows, the window comes back, Git changed) and once typing
  // or a save settles; main answers { same } while neither the text nor HEAD changed.
  const blameAsks = useRef(new Map()); // key → { seq, busy, again, known: { hash, head }, data (the answer the editor has) }
  const blameWanted = (key) => getSettings().gitBlame !== 'off' || Boolean(hostRef.current?.hasBlameColumn(key));
  const lookUpBlame = (key) => {
    const bridge = window.desktop?.git;
    const host = hostRef.current;
    if (!bridge?.blame || !host || !key?.startsWith('d:') || !gitWorksAt(key.slice(2)) || lockedDisk(key.slice(2))) return;
    const tab = store.diskTab(key.slice(2));
    const state = host.stateOf(key);
    if (!tab || tab.doc || !state || host.isBig(key)) return;
    const asks = blameAsks.current;
    if (!blameWanted(key)) {
      asks.delete(key);
      if (host.blameOf(key)) host.setBlame(key, null);
      return;
    }
    const entry = asks.get(key) ?? { seq: 0, known: null, data: null };
    // One at a time a tab (a large history takes a while): asked once more when it answers.
    if (entry.busy) return void asks.set(key, { ...entry, again: true });
    const text = state.doc.toString();
    const seq = entry.seq + 1;
    const now = host.blameOf(key);
    asks.set(key, { ...entry, seq, busy: true, again: false });
    const done = (patch = {}) => {
      const at = asks.get(key);
      if (at?.seq !== seq) return;
      asks.set(key, { ...at, ...patch, busy: false, again: false });
      if (at.again) lookUpBlame(key);
    };
    // The text as the file would be written: a mixed file's lines with their own endings (else Git sees every other line changed).
    const mixedEols = fileEolOf(tab) === 'mixed' && typeof tab.eols === 'string' ? { eols: keepEols(tab.eolBase ?? text, tab.eols, text, tab.eol) } : {};
    bridge.blame(key.slice(2), text, { format: { eol: tab.eol, bom: tab.bom, encoding: tab.encoding, ...mixedEols }, known: now && entry.data ? entry.known : null }).then(
      (r) => {
        const at = asks.get(key);
        const h = hostRef.current;
        // The text changed meanwhile: its turn comes (typing settling asks again).
        if (!at || at.seq !== seq || !h || h.stateOf(key)?.doc.toString() !== text) return done();
        if (!r) {
          done({ known: null, data: null });
          return h.setBlame(key, null);
        }
        if (r.same) {
          // The text is back to what was blamed (an undo): the blame as it was, not as edits moved it.
          if (at.data && h.blameOf(key)?.mapped) h.setBlame(key, at.data);
          return done();
        }
        const data = r.tooBig ? { status: 'big', size: r.size, max: r.max } : r;
        done({ known: { hash: r.hash, head: r.head }, data });
        // A file too large is said once (the editor remembers it was).
        if (r.tooBig && h.blameOf(key)?.status === 'big') return;
        h.setBlame(key, data);
      },
      () => done(),
    );
  };
  // Typing settled, a save, a reload: the shown tab's blame is asked again a moment later.
  useEffect(() => {
    const timers = new Map();
    const off = store.subscribe((reason, detail) => {
      if (reason !== 'disk' || !detail?.path || !window.desktop?.git?.blame) return;
      const key = diskKey(detail.path);
      if (key !== store.session.active && !hostRef.current?.panes.includes(key)) return;
      clearTimeout(timers.get(key));
      timers.set(key, setTimeout(() => (timers.delete(key), lookUpBlame(key)), 400));
    });
    return () => {
      off();
      for (const t of timers.values()) clearTimeout(t);
    };
  }, []);
  // Another tab in front: a card about the one before goes.
  useEffect(() => setBlameCard(null), [activeKey]);
  // The inline blame turned on or off: the shown tabs get it, or lose it.
  const blameSetting = settings.gitBlame === 'off' ? 'off' : 'line';
  const blameSettingWas = useRef(blameSetting);
  useEffect(() => {
    if (blameSettingWas.current === blameSetting) return;
    blameSettingWas.current = blameSetting;
    for (const key of [store.session.active, ...(hostRef.current?.panes ?? [])]) if (key) lookUpBlame(key);
    if (blameSetting === 'off') setBlameCard(null);
  }, [blameSetting]);
  /** The blame column of a tab (the pane typed in last's by default): on or off. */
  actions.toggleBlameColumn = (key = null) => {
    const host = hostRef.current;
    const k = key ?? host?.codeContext()?.key ?? store.session.active;
    if (!window.desktop?.git?.blame) return toast('Blame works in the desktop app (and in the Android app on SSH servers), for files in a Git repository.');
    // Files on servers too (0.48.0 refused them here, while the line's blame worked there).
    if (!k?.startsWith('d:') || !gitWorksAt(k.slice(2)) || !gitHeads[k]) return toast(`Blame is for a file in a Git repository, ${GIT_WHERE}: open one first.`);
    if (host.isBig(k)) return toast('This file is too large for blame.');
    const on = !host.hasBlameColumn(k);
    host.setBlameColumn(k, on);
    if (on && !host.blameOf(k)) lookUpBlame(k);
    if (!on && getSettings().gitBlame === 'off') lookUpBlame(k);
    setBlameCard(null);
  };
  /** Blame at the end of the cursor's line (setting `gitBlame`): on or off. */
  actions.toggleInlineBlame = () => {
    const off = getSettings().gitBlame !== 'off';
    saveSettings({ gitBlame: off ? 'off' : 'line' });
    toast(off ? 'Blame on the cursor’s line is off (Blame the whole file still shows the column).' : 'Blame on the cursor’s line is on: rest the cursor on a line of a file in a Git repository; hover it for the commit.', { key: 'git-blame' });
  };
  // The card: a mouse resting on the inline blame or a column's block opens it (and leaving both
  // closes it); a click or a tap pins it until Escape, a press elsewhere or a scroll.
  const blameTimers = useRef({ open: 0, close: 0 });
  const blameShown = useRef(null);
  blameShown.current = blameCard;
  const openBlameCard = ({ key, line, from, rect, touch }, mode) => {
    const host = hostRef.current;
    const info = host?.blameAt(key, line);
    if (!info) return;
    // A file too large for blame: its card says so, and the note at the line has been said.
    if (info.status === 'big') host.blameOf(key).told = true;
    setBlameCard({ key, line, from, rect, touch: Boolean(touch), mode, info, column: host.hasBlameColumn(key), id: Date.now() });
  };
  actions.blameEvent = (event) => {
    const t = blameTimers.current;
    const shown = blameShown.current;
    clearTimeout(t.open);
    if (event.kind === 'leave') {
      if (shown?.mode === 'hover') t.close = setTimeout(() => setBlameCard((c) => (c?.mode === 'hover' ? null : c)), 300);
      return;
    }
    clearTimeout(t.close);
    if (event.kind === 'click') return openBlameCard(event, 'pin');
    // The same commit's card stays as it is.
    const hash = hostRef.current?.blameAt(event.key, event.line)?.hash;
    if (shown && shown.key === event.key && shown.info?.hash === hash) return;
    t.open = setTimeout(() => openBlameCard(event, 'hover'), shown ? 120 : 350);
  };
  const closeBlameCard = ({ focus = false } = {}) => {
    const key = blameShown.current?.key;
    clearTimeout(blameTimers.current.open);
    clearTimeout(blameTimers.current.close);
    setBlameCard(null);
    if (focus && key) hostRef.current?.focusKey(key);
  };
  // A commit's message and files, for its card (asked once per repository and commit).
  const commitDetails = useRef(new Map());
  actions.gitCommitDetails = (key, hash) => {
    const path = key?.slice(2);
    const root = gitHeads[key]?.root ?? parentDir(path ?? '');
    const id = `${root}\n${hash}`;
    if (!commitDetails.current.has(id)) {
      const asked = window.desktop.git.commit(path, hash).catch(() => null);
      commitDetails.current.set(id, asked);
      asked.then((d) => !d && commitDetails.current.delete(id));
    }
    return commitDetails.current.get(id);
  };
  /** A line's commit: this file before and after it, compared in a tab of their own (read-only). */
  actions.showBlameCommit = async (key, hash) => {
    const git = window.desktop?.git;
    const path = key?.slice(2);
    const commit = hostRef.current?.blameOf(key)?.commits?.get(hash);
    if (!git?.fileAt || !path || !commit || commit.uncommitted) return;
    const short = hash.slice(0, 8);
    const name = store.diskTab(path)?.name ?? baseName(path);
    toast(`Reading ${name} at ${short}…`, { key: 'blame-commit', timeout: 15000 });
    const prev = commit.previous;
    const [after, before] = await Promise.all([git.fileAt(path, hash, commit.filename || null).catch(() => null), prev ? git.fileAt(path, prev.hash, prev.filename).catch(() => null) : Promise.resolve(null)]);
    if (!after || after.text == null) return toast(`${name} could not be read at ${short}.`, { key: 'blame-commit', kind: 'error' });
    toast(`${name} before and after ${short}`, { key: 'blame-commit', timeout: 2500 });
    const when = commit.time ? new Date(commit.time * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '';
    const by = `${commit.author || commit.mail}${when ? `, ${when}` : ''}`;
    hostRef.current?.flushAll();
    store.openCompare({
      mode: 'files',
      name: `${name} @ ${short}`,
      left: { text: before?.text ?? '', label: prev ? `Before ${short}` : `Before ${short} (not there yet)`, detail: prev ? `${prev.hash.slice(0, 8)} · ${prev.filename}` : `${commit.filename || name} came with this commit`, readOnly: true },
      right: { text: after.text, label: `${short}: ${commit.summary}`.slice(0, 120), detail: `${by} · ${commit.filename || name}`, readOnly: true },
    });
    setView('editor');
  };
  // ---- Changes since the last commit, from the bar of changed lines (gitGutter.js) ----
  /** The tab and line commands act on: the pane typed in last's cursor. */
  const changeHere = () => {
    const ctx = hostRef.current?.codeContext();
    if (!ctx?.key) return null;
    return { key: ctx.key, line: hostRef.current.cursorLine(ctx.key) || 1 };
  };
  /** Puts the change at `line` back as it is at the last commit (one edit: Ctrl+Z brings it back). */
  actions.revertChangeAt = (key = null, line = null) => {
    const here = key ? { key, line: line ?? hostRef.current?.cursorLine(key) ?? 1 } : changeHere();
    if (!here || !here.key.startsWith('d:')) return toast('Revert works for files on this computer in a Git repository.');
    const host = hostRef.current;
    if (!host.gitChangeAt(here.key, here.line)) return toast(host.gitChanges(here.key) ? 'Nothing changed here since the last commit.' : 'This file is not in a Git repository (or is new).');
    const done = host.revertChange(here.key, here.line);
    if (!done) return toast('This file cannot be changed here.', { kind: 'error' });
    const what = { added: 'The added lines are gone', deleted: 'The removed lines are back', modified: 'The lines are back' }[done.kind];
    toast(`${what}, as at the last commit. Ctrl+Z brings yours back.`, { key: 'git-revert', action: { label: 'Undo', run: () => (hostRef.current?.focusKey(here.key), hostRef.current?.run('undo')) } });
  };
  /** The peek under the change at the cursor (or at `line`): the last commit's lines against the ones now. */
  actions.showChangeAt = (key = null, line = null) => {
    const here = key ? { key, line: line ?? hostRef.current?.cursorLine(key) ?? 1 } : changeHere();
    const host = hostRef.current;
    if (!here || !host?.gitChanges(here.key)) return toast('Changes since the last commit show for files on this computer in a Git repository.');
    if (host.changePeek(here.key) && !line && host.gitChangeAt(here.key, here.line)?.line === host.changePeek(here.key)) return host.changePeek(here.key, { close: true });
    if (!host.showChange(here.key, here.line)) toast('Nothing changed here since the last commit: Alt+F3 goes to the next change.');
  };
  /** The next (1) or previous (-1) change since the last commit in the pane typed in last. */
  actions.gotoChange = (dir) => {
    const host = hostRef.current;
    const here = changeHere();
    if (!here || !host.gitChanges(here.key)) return toast('Changes since the last commit show for files on this computer in a Git repository.');
    if (!host.gotoChange(dir, here.key)) toast('Nothing changed in this file since the last commit.', { key: 'git-goto' });
  };
  useEffect(() => lookUpGit(activeKey), [activeKey]);
  useEffect(() => {
    const onFocus = () => {
      lookUpGit(store.session.active);
      for (const key of store.session.panes) lookUpGit(key);
      setGitTick((n) => n + 1);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);
  /** The open file next to its text at the last commit (Git). */
  actions.compareWithHead = async (path = null) => {
    const key = path ? diskKey(path) : store.session.active;
    if (!key?.startsWith('d:') || !window.desktop?.git) return;
    if (!gitWorksAt(key.slice(2))) return toast(isAndroidApp() && !isRemotePath(key.slice(2)) ? `Git works ${GIT_WHERE}.` : 'Git needs a shell where the file is: an SSH server, a Docker container or WSL (not FTP).');
    if (path && store.session.active !== key && (await actions.openDiskPath(path))) return;
    const head = await window.desktop.git.head(key.slice(2)).catch(() => null);
    if (head?.offline) {
      const id = remoteParts(key.slice(2)).id;
      return toast(`${server(id)?.name ?? 'The server'} is not connected: connect again, then compare.`, { action: { label: 'Reconnect', run: () => actions.reconnectServer(id) } });
    }
    if (!head) return toast('This file is not in a Git repository.');
    if (head.text === null) return toast('This file is new: it is not in the last commit yet.');
    hostRef.current?.flushAll();
    const tab = store.diskTab(key.slice(2));
    if (!tab) return;
    setCompare({ key, name: tab.name, language: '', left: { label: `Last commit (${head.branch || 'Git'})`, text: head.text }, right: { label: `${tab.name} now`, text: tab.text }, actions: [] });
  };
  // ---- Breadcrumbs (breadcrumbs.js over each editor view; crumbs.js) ----
  /** A tab's place for its breadcrumbs: from the folder shown in Folders that holds it; My files › project; Tracker › item. */
  actions.crumbPlace = (key) => {
    const k = parseKey(key);
    if (k?.kind === 'file') {
      const f = store.get(k.id);
      return placeCrumbs({ key, file: f ? { name: f.name, project: f.project } : null });
    }
    if (k?.kind === 'repo') {
      const d = store.doc(k.path);
      return placeCrumbs({ key, doc: d ? { name: d.name, item: d.item } : { name: store.repoTab(k.path)?.name } });
    }
    const s = getSettings();
    const roots = window.desktop?.folders ? [...withCurrent(s.folderSections, s.folder), ...sectionFolders(s)] : [];
    return placeCrumbs({ key, roots, serverName: (id) => server(id)?.name ?? '', serverIcon: (id) => connIcon(server(id)) });
  };
  /**
   * A breadcrumb's menu: a symbol's (`items` made by the bar), else what is next to the crumb: a
   * folder's folders (they open further in the same menu) and files, the other files in the
   * file's folder, a project's synced files, an item's tracker documents.
   */
  actions.crumbMenu = async ({ key, crumb, at, owner, items, label }) => {
    const show = (list, title = label) => setCrumbMenu({ id: Date.now(), at, owner, label: title || 'Breadcrumbs', items: list.length ? list : [{ key: 'none', label: 'Nothing here', disabled: true, run: () => {} }] });
    if (items) return show(items);
    const k = parseKey(key);
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    if (k?.kind === 'file') {
      const files = store.live();
      const me = store.get(k.id);
      if (crumb.kind === 'files') {
        const projects = [...new Set(files.map((f) => f.project || ''))].sort((a, b) => (a ? (b ? a.localeCompare(b) : -1) : 1));
        return show(
          projects.map((p) => ({ key: `p:${p}`, label: p || 'No project', icon: 'folder', checked: p === (me?.project || ''), run: () => actions.crumbMenu({ key, crumb: { kind: 'project', label: p }, at, owner }) })),
          'My files',
        );
      }
      const project = crumb.kind === 'project' ? crumb.label : me?.project || '';
      return show(files.filter((f) => (f.project || '') === project).sort(byName).map((f) => ({ key: f.id, label: f.name, icon: 'file', checked: f.id === k.id, run: () => actions.openFile(f.id) })), project || 'No project');
    }
    if (k?.kind === 'repo') {
      const docs = store.docs();
      const me = docs.find((d) => d.path === k.path);
      if (crumb.kind === 'tracker') {
        const seen = new Map();
        for (const d of docs) if (!seen.has(d.item.id)) seen.set(d.item.id, d.item);
        return show(
          [...seen.values()].sort((a, b) => (a.title || '').localeCompare(b.title || '')).map((it) => ({ key: it.id, label: it.title || 'Untitled', icon: 'doc', checked: it.id === me?.item.id, run: () => actions.crumbMenu({ key, crumb: { kind: 'item', label: it.title, itemId: it.id }, at, owner }) })),
          'Rumbo',
        );
      }
      const itemId = crumb.kind === 'item' ? crumb.itemId : me?.item.id;
      return show(docs.filter((d) => d.item.id === itemId).sort(byName).map((d) => ({ key: d.path, label: d.name, icon: 'doc', checked: d.path === k.path, run: () => actions.openFile(`r:${d.path}`) })), crumb.kind === 'item' ? crumb.label : me?.item.title);
    }
    if (k?.kind !== 'disk' || !window.desktop?.folders) return;
    const dir = crumb.kind === 'file' ? parentPath(k.path) : crumb.path;
    if (!dir) return;
    const from = crumb.from ?? dir;
    let listing;
    try {
      listing = await window.desktop.folders.list(dir);
    } catch (err) {
      return show([{ key: 'error', label: ipcMessage(err), icon: 'alert', disabled: true, run: () => {} }, !isRemotePath(k.path) && { key: 'show', label: 'Show its folder in Folders', icon: 'folderOpen', run: () => actions.showFolderOf(k.path) }].filter(Boolean), baseName(dir));
    }
    const { rows, more } = listingRows(listing.entries ?? [], { hidden: Boolean(getSettings().showHidden), filesOnly: crumb.kind === 'file' });
    const up = dir !== from ? parentPath(dir) : '';
    show(
      [
        up && { key: '..', label: '..', icon: 'arrowUp', hint: baseName(up), run: () => actions.crumbMenu({ key, crumb: { kind: 'folder', path: up, label: baseName(up), from }, at, owner }) },
        ...rows.map((r) =>
          r.dir
            ? { key: r.path, label: r.name, icon: 'folder', run: () => actions.crumbMenu({ key, crumb: { kind: 'folder', path: r.path, label: r.name, from }, at, owner }) }
            : { key: r.path, label: r.name, icon: 'file', checked: r.path === k.path, run: () => (opensHere(r.name) ? actions.openDiskPath(r.path) : actions.openOutside(r.path)) },
        ),
        more > 0 && { key: 'more', label: `…and ${more} more: show the folder in Folders`, icon: 'folderOpen', run: () => actions.showInFolders(dir) },
      ].filter(Boolean),
      crumb.kind === 'file' ? `Next to ${baseName(k.path)}` : baseName(dir),
    );
  };

  // ---- Git that writes: the Git panel, the branch picker, a change staged from the gutter ----
  // Commands that change files on disk wait while a tab in the repository has unsaved edits.
  const WORKING_TREE_OPS = new Set(['pull', 'switch', 'stash', 'stash-apply', 'stash-pop', 'abort', 'discard', ...CHANGES_FILES]);
  const gitBridge = () => window.desktop?.git ?? null;
  const parentDir = (p) => p.replace(/[\\/][^\\/]*$/, '') || p;
  const insideRoot = (root, p) => {
    const n = (x) => x.replace(/\\/g, '/').replace(/\/+$/, '');
    const low = /^[a-z]:/i.test(root) ? (x) => x.toLowerCase() : (x) => x;
    return low(n(p)).startsWith(`${low(n(root))}/`);
  };
  /** The folder whose repository Git shows: the open file's (here, on an SSH server or in a place), else the one in Folders. */
  const gitFolderNow = () => {
    const key = store.session.active;
    if (key?.startsWith('d:') && gitWorksAt(key.slice(2))) return parentDir(key.slice(2));
    const f = getSettings().folder;
    return gitWorksAt(f) ? f : null;
  };
  const NO_GIT_FOLDER = `Open a file or a folder first (${GIT_WHERE}): the Git panel shows its repository.`;
  /** The Git panel (Ctrl+Shift+G): for `dir`'s repository, or the open file's / the folder's. */
  actions.toggleGit = (dir = null) => {
    if (!gitBridge()) return toast('Git works in the desktop app.');
    const at = dir ?? gitFolderNow();
    if (!at) return toast(NO_GIT_FOLDER);
    setGitDir(at);
    setPanel((p) => (p === 'git' && !dir ? null : 'git'));
  };
  /**
   * Runs a Git command (git.cjs `act`) for the repository `dir` is in: { ok, result } or
   * { ok: false, error } (gitError: Git's message in words, and its own last lines).
   */
  actions.gitRun = async (dir, action) => {
    const bridge = gitBridge();
    if (!bridge) return { ok: false, error: { kind: 'other', message: 'Git works in the desktop app.', detail: '' } };
    hostRef.current?.flushAll();
    if (WORKING_TREE_OPS.has(action.op)) {
      let status = await bridge.status(dir).catch(() => null);
      // A server not connected now: connected first, so its unsaved tabs are known before files change there.
      if (status?.offline) {
        await window.desktop.remote?.connect(remoteParts(dir).id).catch(() => {});
        status = await bridge.status(dir).catch(() => null);
      }
      const unsaved = status?.root ? store.session.open.filter((k) => k.startsWith('d:') && store.diskTab(k.slice(2))?.dirty && insideRoot(status.root, k.slice(2))).map((k) => store.diskTab(k.slice(2)).name) : [];
      if (unsaved.length) {
        const what = action.op === 'switch' ? 'Switching branches' : action.op.startsWith('stash') ? 'The stash' : action.op === 'pull' ? 'Pulling' : action.op === 'discard' ? 'Discarding changes' : `git ${action.op}`;
        return { ok: false, error: { kind: 'unsaved', message: `Save ${unsaved.slice(0, 3).join(', ')}${unsaved.length > 3 ? ` and ${unsaved.length - 3} more` : ''} first: ${what} changes files on disk.`, detail: '' } };
      }
    }
    const r = await bridge.act(dir, action).catch((err) => ({ ok: false, message: ipcMessage(err), stdout: '', stderr: '' }));
    actions.gitChanged();
    if (r.ok) return { ok: true, result: r.result };
    // The server or place went away (or could not be reached): said so, with Reconnect in the panel.
    if (r.offline) return { ok: false, error: { kind: 'offline', message: r.message || 'Not connected.', detail: '' } };
    return { ok: false, error: gitError(r.stderr, r.stdout || r.message, { place: gitPlaceOf(dir), windows: window.desktop?.platform === 'win32' }) };
  };
  /** Git's state may have changed (a command here, a commit elsewhere): Folders, the status bar, the bar of changed lines and the panel read it again. */
  actions.gitChanged = () => {
    refreshAllGit();
    lookUpGit(store.session.active);
    for (const key of hostRef.current?.panes ?? []) lookUpGit(key);
    setGitTick((n) => n + 1);
    // The history tabs read again (ui/gitHistory.js).
    window.dispatchEvent(new CustomEvent('git:changed'));
  };
  // ---- Git history (0.49; ui/gitHistory.js, gitHistory.js, gitGraph.js): a comparison tab of mode 'history' ----
  /**
   * A Git read for the history view (git.cjs act: history, commit-info, file-text, changed-since,
   * branches): { ok, result } or { ok: false, error } as gitRun gives, without reading Git again after.
   */
  actions.gitLook = async (dir, action) => {
    const bridge = gitBridge();
    if (!bridge) return { ok: false, error: { kind: 'other', message: 'Git works in the desktop app.', detail: '' } };
    const r = await bridge.act(dir, action).catch((err) => ({ ok: false, message: ipcMessage(err), stdout: '', stderr: '' }));
    if (r.ok) return { ok: true, result: r.result };
    if (r.offline) return { ok: false, error: { kind: 'offline', message: r.message || 'Not connected.', detail: '' } };
    return { ok: false, error: gitError(r.stderr, r.stdout || r.message, { place: gitPlaceOf(dir), windows: window.desktop?.platform === 'win32' }) };
  };
  /** Whether Git can run where `p` is (here, or on a connection with a shell): menus offer its history then. */
  actions.gitWorksAt = gitWorksAt;
  /** Two texts compared in a tab of their own with a name (a commit's file before and after it). */
  actions.openTextCompare = ({ name, left, right }) => {
    hostRef.current?.flushAll();
    store.openCompare({ mode: 'files', name, left, right });
    setView('editor');
  };
  /** The top folder of the repository `dir` is in, or null (a toast says why). */
  const historyRoot = async (dir) => {
    const bridge = gitBridge();
    if (!bridge) return (toast('Git works in the desktop app.'), null);
    if (!gitWorksAt(dir)) return (toast(isAndroidApp() && !isRemotePath(dir) ? `Git works ${GIT_WHERE}.` : 'Git needs a shell where the file is: an SSH server, a Docker container or WSL (not FTP).'), null);
    const status = await bridge.status(dir).catch((err) => ({ error: ipcMessage(err) }));
    if (status?.offline) {
      const id = remoteParts(dir).id;
      return (toast(`${server(id)?.name ?? 'The server'} is not connected: connect again, then open the history.`, { action: { label: 'Reconnect', run: () => actions.reconnectServer(id) } }), null);
    }
    if (status?.error) return (toast(status.error, { kind: 'error' }), null);
    if (!status?.root) return (toast('This folder is not in a Git repository.', { action: { label: 'Make it one…', run: () => actions.gitInit(dir) } }), null);
    return status.root;
  };
  /** Shows a history tab: the one open for the same repository and file or folder, else a new one. */
  const openHistory = (record) => {
    const same = (c) => c?.mode === 'history' && c.root === record.root && (c.file ?? null) === (record.file ?? null) && (c.folder || '') === (record.folder || '');
    const open = store.session.open.find((k) => k.startsWith('c:') && same(store.compare(k.slice(2))));
    hostRef.current?.flushAll();
    if (open) store.open(open);
    else store.openCompare({ ...record, name: historyName(record) });
    setView('editor');
  };
  /** The history of `dir`'s repository (else the open file's or the folder in Folders'); `folder`: only its commits. */
  actions.gitHistory = async (dir = null, { folder = null, ref = '' } = {}) => {
    const at = dir ?? gitFolderNow();
    if (!at) return toast(NO_GIT_FOLDER);
    const root = await historyRoot(at);
    if (!root) return;
    openHistory({ mode: 'history', root, ref, query: '', folder: (folder && relIn(root, folder)) || '' });
  };
  /** A file's history (the open disk tab's without `path`), followed through its renames. */
  actions.fileHistory = async (path = null) => {
    const active = store.session.active;
    const p = path ?? (active?.startsWith('d:') ? active.slice(2) : null);
    if (!p) return toast(`Open a file first (${GIT_WHERE}): its history comes from its Git repository.`);
    const root = await historyRoot(parentDir(p));
    if (!root) return;
    const rel = relIn(root, p);
    if (!rel) return toast('This file is not inside that Git repository.');
    openHistory({ mode: 'history', root, file: p, rel, ref: '', query: '' });
  };
  // ---- Dockerize (0.47; dockerize.js, ui/dockerize.js): a project here made to run in Docker ----
  /** The dialog for `dir`, else the open file's project (looked for from its folder up), else the folder in Folders. */
  actions.dockerize = (dir = null) => {
    if (!window.desktop?.docker) return toast('Dockerize works in the desktop app, for folders on this computer.');
    if (dir) return isRemotePath(dir) ? toast('Dockerize works for folders on this computer.') : setDialog({ type: 'dockerize', dir });
    const k = parseKey(store.session.active);
    if (k?.kind === 'disk' && !isRemotePath(k.path) && !isContentPath(k.path)) return setDialog({ type: 'dockerize', dir: parentDir(k.path), fromFile: true });
    const f = getSettings().folder;
    if (f && !isRemotePath(f)) return setDialog({ type: 'dockerize', dir: f });
    toast('Open a project’s folder from this computer in Folders first, or one of its files.');
  };
  /** Docker's commands for a project, typed and run in its own terminal (one per project). */
  const dockerTerminal = async (root, line, then) => {
    if (!terminalsAvailable()) return toast('Terminals work in the desktop app.', { kind: 'error' });
    setTerminalShown(true);
    try {
      await runInTerminal('local', { cwd: root, label: 'Docker', task: `docker:${root}`, line: (kind) => runLine({ command: line(kind), dir: root, kind }) });
      then?.();
    } catch (err) {
      toast(ipcMessage(err), { kind: 'error', timeout: 8000 });
    }
  };
  actions.dockerRun = (root, plan) =>
    dockerTerminal(root, () => plan.up, () =>
      plan.url
        ? toast(`Building and starting it: once the terminal says it started, it is at ${plan.url}.`, { timeout: 15000, action: { label: 'Open', run: () => window.open(plan.url, '_blank', 'noopener') } })
        : window.desktop?.remote?.places && toast('Building and starting it in the terminal. Once it has started, open the container for its files and a terminal inside it.', { timeout: 15000, action: { label: 'Open the container', run: () => actions.pickPlace('docker') } }));
  actions.dockerOffline = (root, plan) =>
    dockerTerminal(root, (kind) => offlineBuildLine(plan, kind), () => toast('Building the offline package: once the terminal says it is ready, copy the docker/offline folder to the server and run its install script.', { timeout: 15000 }));
  actions.dockerReview = (root, plan) => actions.assistFiles({ folder: root, question: reviewQuestion(plan) });
  /**
   * Making a folder a Git repository (git init; here, on an SSH server or in a place): `dir`, else the folder in
   * Folders, else the open file's folder. The dialog asks the first branch's name.
   */
  actions.gitInit = (dir = null) => {
    if (!gitBridge()?.init) return toast('Git works in the desktop app.');
    const f = getSettings().folder;
    const at = dir ?? (gitWorksAt(f) ? f : gitFolderNow());
    if (!at || !gitWorksAt(at)) return toast(`Open a folder in Folders first: ${GIT_WHERE}.`);
    setDialog({ type: 'gitInit', dir: at });
  };
  /** A folder just made a repository: Folders and the status bar read Git again, and its panel opens. */
  actions.gitMade = (dir, made) => {
    refreshGit([dir], { force: true });
    actions.gitChanged();
    actions.toggleGit(dir);
    toast(`${dir.split(/[\\/]/).filter(Boolean).pop() ?? dir} is a Git repository now${made?.branch ? ` (branch ${made.branch})` : ''}: stage and commit its files here.`);
  };
  /** The branch picker (the status bar's branch). */
  actions.chooseBranch = (dir = null) => {
    const at = dir ?? gitFolderNow();
    if (at && gitBridge()) setDialog({ type: 'branches', dir: at });
  };
  /**
   * Git with the model (Ctrl+K in the Git panel, command git-ask): about the repository `dir` is
   * in (else the open file's or the folder's); `start.question` is asked at once.
   */
  actions.gitAssist = (dir = null, start = null) => {
    if (!gitBridge()) return toast('Git with the model works in the desktop app.');
    const at = dir ?? gitDir ?? gitFolderNow();
    if (!at) return toast(NO_GIT_FOLDER);
    setAssist(false);
    setFilesAssist(null);
    setGitAssist({ dir: at, start, id: Date.now() });
  };
  /**
   * A commit message for what is staged in `dir`'s repository, written by the model from the
   * staged diff and the last subjects (their style); `onToken` gets it as it comes. Resolves to
   * the message, or null (nothing staged, no model: a toast says so).
   */
  actions.writeCommitMessage = async (dir, { onToken = () => {}, signal } = {}) => {
    const bridge = gitBridge();
    const { llm } = getSettings();
    if (!bridge) return null;
    if (!llm.enabled || !llm.chatModel || connectionOf(llm) === 'async') {
      toast('Connect a model that answers at once in Settings → Model to have it write commit messages.', { action: { label: 'Settings', run: () => actions.showSettings() } });
      return null;
    }
    const [diff, stat, log] = await Promise.all([bridge.act(dir, { op: 'diff', staged: true }), bridge.act(dir, { op: 'diff', staged: true, stat: true }), bridge.act(dir, { op: 'log', count: 15 })]);
    if (!diff?.ok || diff.result === '(no differences)') {
      toast('Stage some changes first: the message is written from what is staged.');
      return null;
    }
    const subjects = log?.ok ? String(log.result).split('\n').map((l) => l.replace(/^[*|\\/ ]*[0-9a-f]{4,40}\s+(\([^)]*\)\s+)?/, '').replace(/ · [^·]*$/, '').trim()).filter(Boolean) : [];
    let out = '';
    try {
      const reply = await llmClient().chat({ model: llm.chatModel, purpose: 'commit', messages: commitMessageMessages({ diff: diff.result, stat: stat?.ok ? stat.result : '', subjects }), signal, onToken: (t) => onToken(cleanCommitMessage((out += t))) });
      return cleanCommitMessage(reply || out);
    } catch (err) {
      if (err?.name !== 'AbortError') toast(`No message: ${err.message}`, { kind: 'error' });
      return null;
    }
  };
  /** Fetch, pull or push from a command, without the panel: a toast says how it went. */
  actions.gitQuick = async (op) => {
    const dir = gitFolderNow();
    if (!dir || !gitBridge()) return toast(NO_GIT_FOLDER);
    const doing = { fetch: 'Fetching', pull: 'Pulling', push: 'Pushing' }[op];
    toast(`${doing}…`, { key: 'git-quick', timeout: 60000 });
    const r = await actions.gitRun(dir, { op });
    const link = r.ok && op === 'push' ? mergeRequestLink(`${r.result?.stdout ?? ''}\n${r.result?.stderr ?? ''}`) : null;
    if (link) return toast(`Pushed. Open a ${link.label} for it?`, { key: 'git-quick', timeout: 20000, action: { label: `Open the ${link.label} page`, run: () => window.open(link.url, '_blank', 'noopener') } });
    if (r.ok) return toast({ fetch: 'Fetched', pull: 'Pulled', push: 'Pushed' }[op], { key: 'git-quick' });
    toast(r.error.message, { key: 'git-quick', kind: 'error', timeout: 12000, action: { label: 'Git panel', run: () => actions.toggleGit(dir) } });
  };
  /**
   * Stages the change of tab `key` at `line` (its mark in the bar of changed lines): that block
   * alone, as it is in the editor, goes into what the next commit takes.
   */
  actions.stageChangeAt = async (key, line) => {
    const bridge = gitBridge();
    if (!bridge || !key?.startsWith('d:') || !gitWorksAt(key.slice(2))) return;
    const path = key.slice(2);
    const text = hostRef.current?.stateOf(key)?.doc.toString();
    if (text == null) return;
    const index = await bridge.index(path).catch(() => null);
    if (!index) {
      // Not in Git yet: the whole file.
      const status = await bridge.status(parentDir(path)).catch(() => null);
      if (status?.offline) return toast(`${server(remoteParts(path).id)?.name ?? 'The server'} is not connected: connect again, then stage it.`, { kind: 'error' });
      if (!status?.root || !insideRoot(status.root, path)) return toast('This file is not in a Git repository.');
      const rel = path.slice(status.root.replace(/[\\/]+$/, '').length + 1).replace(/\\/g, '/');
      const r = await actions.gitRun(parentDir(path), { op: 'stage', paths: [rel] });
      return toast(r.ok ? `Staged ${store.diskTab(path)?.name ?? rel}, a new file` : r.error.message, { kind: r.ok ? 'info' : 'error' });
    }
    const next = stageBlock(index.text, text, line);
    if (next === null) return toast('That change is staged already.');
    try {
      await bridge.stageText(path, next);
    } catch (err) {
      return toast(`Not staged: ${ipcMessage(err)}`, { kind: 'error' });
    }
    actions.gitChanged();
    toast(`Staged the change at line ${line}${store.diskTab(path)?.dirty ? ', as it is here (the file is not saved yet)' : ''}`, { action: { label: 'Git panel', run: () => actions.toggleGit(parentDir(path)) } });
  };
  actions.togglePreview = () => {
    hostRef.current?.flushAll();
    // The panes beside the main one give way to the preview (they come back when it closes).
    if (preview.has(activeKey)) setPreviewFull(false);
    setPreview((p) => {
      const next = new Set(p);
      next.has(activeKey) ? next.delete(activeKey) : next.add(activeKey);
      return next;
    });
  };
  // ---- Panes side by side: the main one and up to three more (paneLayout.js; the store's `panes`) ----
  /** The main pane's preview closes, so the panes beside it show. */
  const leavePreview = () =>
    setPreview((p) => {
      if (!p.has(store.session.active)) return p;
      const next = new Set(p);
      next.delete(store.session.active);
      return next;
    });
  /** Why a tab cannot go into a pane beside the main one (null: it can). */
  const notForPane = (key) => {
    const k = parseKey(key);
    if (!k || k.kind === 'compare') return 'A comparison shows in the main pane only.';
    if (k.kind === 'file' && store.isSealed(k.id)) return 'Unlock the encrypted file first.';
    if (locks.isLocked(key) || (k.kind === 'disk' && lockedDisk(k.path))) return 'A file locked with a password shows in the main pane only.';
    if ((k.kind === 'disk' && store.diskTab(k.path)?.doc && !store.diskTab(k.path)?.asText) || (k.kind === 'repo' && store.repoTab(k.path)?.doc)) return 'A document shows in the main pane only.';
    if (isDiagramName(tabName(key)) && diagramsHere !== false && !diagramText.has(key)) return 'A diagram shows in the main pane only (As text puts its XML in a pane).';
    return null;
  };

  // ---- draw.io diagrams (drawio.js, ui/diagramView.js) ----
  /** A change made in a diagram: the tab's text, as typing makes it (the tab is unsaved until saved). */
  actions.diagramText = (key, xml) => {
    const k = parseKey(key);
    if (!k || typeof xml !== 'string' || locks.isLocked(key)) return;
    if (k.kind === 'disk') {
      const tab = store.diskTab(k.path);
      if (!tab || tab.doc || diskReadOnly(tab) || tab.text === xml) return;
      store.setDiskText(k.path, xml);
    } else if (k.kind === 'repo') {
      if (!store.repoTab(k.path) || store.repoTab(k.path).text === xml) return;
      store.setRepoText(k.path, xml);
    } else if (k.kind === 'file') {
      if (!store.get(k.id) || store.isSealed(k.id)) return;
      store.setText(k.id, xml);
    } else return;
    // The editor's state of the tab keeps up, so As text shows this (and edits there start from it).
    hostRef.current?.replaceText(key, xml);
  };
  /** A diagram tab shown as text (its XML in the editor; `line` to go to) or as a diagram again. */
  actions.diagramAsText = (key = store.session.active, on = !diagramText.has(key), line = 0) => {
    if (!key) return;
    hostRef.current?.flushAll();
    setDiagramText((was) => {
      const next = new Set(was);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
    if (on && line) setTimeout(() => hostRef.current?.reveal(line, 1, 0), 80);
  };
  /** A key draw.io passes on (drawio.js FRAME_COMMANDS): Ctrl+S saves (or syncs) as in the text, the rest by name. */
  actions.diagramCommand = (id) => {
    if (id === 'sync') return actions.saveOrSync();
    if (id) actions.command(id);
  };
  /**
   * The diagram exported next to its file ("network.drawio" → network.svg / network.png), with the
   * diagram inside (draw.io opens them again); asked first when one is there already.
   */
  actions.exportDiagram = async (kind) => {
    const key = store.session.active;
    const k = parseKey(key);
    const tab = k?.kind === 'disk' ? store.diskTab(k.path) : null;
    if (!tab || !EXPORTS[kind] || !window.desktop?.folders || isContentPath(tab.path)) return toast('Exporting works for diagrams in a folder, in the desktop app.');
    if (!diagramApi || diagramApi.key !== key) return toast('Show it as a diagram first: the picture is made from the diagram.');
    const dir = parentDir(tab.path);
    const name = exportName(tab.name, kind);
    const target = childOf(dir, name);
    let there = false;
    try {
      there = ((await window.desktop.folders.existing(dir, [name])) ?? []).length > 0;
    } catch {
      there = false;
    }
    if (there && !confirm(`${name} is in that folder already. Replace it with this diagram's picture?`)) return;
    try {
      const out = await diagramApi.export(kind);
      if (out.text !== undefined) {
        if (there) {
          const saved = await window.desktop.disk.write(target, out.text, { eol: 'lf', force: true });
          if (saved?.conflict) throw new Error(`${name} could not be replaced.`);
        } else await window.desktop.folders.newFile(dir, name, { text: out.text });
      } else await window.desktop.disk.writeBytes(target, out.bytes, { replace: there });
      // A tab of the picture shows the new one.
      actions.reloadCleanDiskTabs([target]);
      toast(`Exported ${name}`, { action: { label: 'Show it in Folders', run: () => actions.showFolderOf(target) } });
    } catch (err) {
      toast(`Not exported: ${ipcMessage(err)}`, { kind: 'error', timeout: 8000 });
    }
  };
  /**
   * A new diagram: named in Folders' working folder when Folders shows (its New menus do the same),
   * else a new file in My files (synced) holding an empty diagram.
   */
  actions.newDiagram = () => {
    if (runInFolders('drawio-new')) return;
    actions.newFile({ name: uniqueName('Diagram.drawio', store.live().map((f) => f.name)), text: blankDiagram() });
  };

  // ---- Files locked with a password (locked.js, lockedTabs.js, ui/locked.js) ----
  // A locked tab's key and text are in this page's memory only while it is open here; they go when
  // it locks again: Lock now, Alt+Shift+L (all of them), its tab left when it asks each time it is
  // come back to, `lockedIdleMinutes` without use, the app hidden (`lockedWhenHidden`), its tab closed.

  /** Locks an open locked tab again: what was typed is sealed and written, then its key and text go. */
  actions.lockNow = async (key = store.session.active, { quiet = false } = {}) => {
    if (!locks.isOpen(key)) return quiet || toast(locks.isLocked(key) ? 'It is locked.' : 'This file has no password.');
    await locks.lock(key);
    // Nothing of its text stays on screen: its problems, the cursor's place, a comparison, menus, reading aloud.
    setProblems((all) => (all[key] ? (({ [key]: _gone, ...rest }) => rest)(all) : all));
    reportCursor((c) => (c?.key === key ? null : c));
    setCompare((c) => (c?.key === key ? null : c));
    setTextMenu((m) => (m?.key === key ? null : m));
    setLineMenu((m) => (m?.key === key ? null : m));
    setGitMenu((m) => (m?.key === key ? null : m));
    if (store.session.active === key) setUsagesOf(null);
    if (getReaderState().key === key) stopReading();
    if (!quiet) toast(`${tabName(key)} is locked.`);
  };
  actions.lockAllNow = async () => {
    const keys = locks.openKeys();
    for (const key of keys) await actions.lockNow(key, { quiet: true });
    toast(keys.length ? `Locked ${keys.length === 1 ? tabName(keys[0]) : `${keys.length} files`}.` : 'No file locked with a password is open.');
  };
  /** The lock screen's password: the tab opens (or the error says why not). */
  actions.unlockTab = async (key, password, { relock } = {}) => {
    await locks.unlock(key, password);
    if (relock !== undefined && relock !== Boolean(locks.headerOf(key)?.relock)) await actions.setRelock(key, relock, { quiet: true });
  };
  /** Whether the open locked tab asks for its password each time it is come back to (written in the file). */
  actions.setRelock = async (key = store.session.active, on = !locks.headerOf(key)?.relock, { quiet = false } = {}) => {
    if (!locks.isOpen(key)) return toast('Open it with its password first.');
    const k = parseKey(key);
    // A file on disk with nothing else unsaved is saved with its new setting.
    const clean = k?.kind === 'disk' && !store.diskTab(k.path)?.dirty;
    await locks.rewrite(key, { relock: Boolean(on) });
    if (clean) await actions.saveDisk(k.path);
    if (!quiet) toast(on ? 'It asks for its password each time you come back to its tab.' : 'It asks for its password when it opens, and again after a while without use.');
  };
  /** Where a file can be locked in place: a synced note, or a text file in a folder on this computer (the Android app's too). */
  const lockableDisk = (path) => !isRemotePath(path) && !isContentPath(path) && Boolean(window.desktop?.folders);
  /** "Lock with a password…" for a tab (its key), or a file on this computer (`{ path }`, from Folders). */
  actions.lockFile = (target = store.session.active) => {
    const k = typeof target === 'string' ? parseKey(target) : null;
    const path = target?.path ?? (k?.kind === 'disk' ? k.path : null);
    const key = k ? target : path ? diskKey(path) : null;
    if (key && locks.isOpen(key)) return actions.lockNow(key);
    if ((key && locks.isLocked(key)) || (path && lockedDisk(path))) return toast('It is locked with a password already.');
    if (k?.kind === 'file') {
      const f = store.get(k.id);
      if (!f) return;
      if (store.isSealed(k.id)) return toast('Unlock the encrypted file first.');
      return setDialog({ type: 'lockFile', key, name: f.name, kind: 'note' });
    }
    if (!path) return toast('Notes in My files and files on this computer can be locked with a password.');
    if (!lockableDisk(path)) return toast('Files on servers are not locked in place: make a new locked file there and paste the text into it.', { timeout: 9000 });
    if (store.diskTab(path)?.doc) return toast('Documents (PDF, Word…) are not locked here.');
    setDialog({ type: 'lockFile', key: diskKey(path), path, name: baseName(path), kind: 'disk' });
  };
  /** Locks a file that is plain now (the dialog's password): a note in place; a file on disk as "<name>.locked", the plain one to the bin. */
  actions.lockExisting = async ({ key, path, password, relock }) => {
    hostRef.current?.flushAll();
    const k = parseKey(key);
    if (k?.kind === 'file') {
      const f = store.get(k.id);
      if (!f) throw new Error('That file is not in my files any more.');
      const plain = hostRef.current?.stateOf(key)?.doc.toString() ?? store.text(k.id);
      const made = await lockText(plain, password, { name: f.name, language: f.language, relock });
      // The lock replaces the vault's encryption (the text is encrypted already); the plain state,
      // with its undo history, goes: the tab opens again on the locked text, with this password.
      if (f.encrypted) store.patch(k.id, { encrypted: false });
      // Its comments would stay readable beside the locked text: they go.
      dropComments(key);
      hostRef.current?.drop(key, { save: false });
      store.setText(k.id, made.text, { urgent: true });
      locks.adopt(key, { key: made.key, header: made.header, plain, text: made.text });
      setDialog(null);
      return toast(`${f.name} is locked: it asks for its password every time it opens.`, { timeout: 8000, action: { label: 'Lock now', run: () => actions.lockNow(key) } });
    }
    const tab = store.diskTab(path);
    let plain = tab && !tab.stale ? (hostRef.current?.stateOf(diskKey(path))?.doc.toString() ?? tab.text) : null;
    // Its line endings go in the header, so taking the lock off gives them back.
    let eol = tab && !tab.stale ? (saveTarget(tab)?.eol ?? tab.eol) : null;
    if (plain == null) {
      const info = await window.desktop.disk.read(path);
      if (info.doc || info.truncated) throw new Error('Only text files are locked here.');
      plain = info.text;
      eol = info.breaks === 0 ? null : info.eol;
    }
    const name = baseName(path);
    const made = await lockText(plain, password, { name, relock, eol: tab?.breaks === 0 && !tab.eolChosen ? null : eol });
    dropComments(diskKey(path));
    // The locked file beside it (never over one that is there), then the plain one goes to the bin.
    const lockedPath = await window.desktop.folders.newFile(parentDir(path), lockedName(name), { text: made.text });
    try {
      await window.desktop.folders.trash([path]);
    } catch (err) {
      toast(`${name} is locked as ${baseName(lockedPath)}, but the plain file could not be moved to the bin: ${ipcMessage(err)}`, { kind: 'error', timeout: 12000 });
    }
    // Its tab closes (its edits are in the locked file); the locked one opens, with this password.
    if (tab) {
      hostRef.current?.drop(diskKey(path), { save: false });
      actions.close(diskKey(path), { discard: true });
    }
    locks.adopt(diskKey(lockedPath), { key: made.key, header: made.header, plain, text: made.text });
    await actions.openDiskPath(lockedPath);
    setDialog(null);
    toast(`${name} is locked as ${baseName(lockedPath)}${isAndroidApp() ? '; the plain file was deleted.' : `; the plain file is in ${binName()}.`}`, { timeout: 9000 });
  };
  /** New locked file: in a folder (`dir`), or in My files. */
  actions.newLockedFile = (dir = null) => setDialog({ type: 'newLocked', dir: typeof dir === 'string' ? dir : null });

  // ---- Passwords (0.64; passwords.js, ui/passwordVault.js, ui/passwords.js) ----

  /** Copies a password, a username or a code: off the clipboard after the setting's seconds, out of clipboard histories. */
  actions.copySecret = async (text, { what = 'Password' } = {}) => {
    if (!text) return;
    const seconds = getSettings().passwordClearSeconds ?? 30;
    try {
      await copySecret(text, seconds);
      toast(`${what} copied${seconds ? `: off the clipboard in ${seconds} s` : ''}.`, { key: 'secret-copy', timeout: 3000 });
    } catch (err) {
      toast(`Could not copy: ${err.message}`, { kind: 'error' });
    }
  };
  /** The vault tabs open here (unlocked), the active one first. */
  const openVaults = () => locks.openKeys().filter((k) => isVaultText(locks.plainOf(k))).sort((a, b) => Number(b === store.session.active) - Number(a === store.session.active));
  /** The notes and open files that are vaults by their name (locked or not open yet). */
  const vaultTabs = () => [
    ...store.live().filter((f) => /\.vault$/i.test(f.name) && store.isLocked(f.id)).map((f) => fileKey(f.id)),
    ...store.diskTabs().filter((t) => /\.vault\.locked$/i.test(t.name)).map((t) => diskKey(t.path)),
  ];
  /** Generate a password… (the dialog). */
  actions.passwordGenerator = () => setDialog({ type: 'passwordGen' });
  /** New password vault…: in a folder (`dir`), or in My files. */
  actions.newVault = (dir = null) => setDialog({ type: 'newLocked', dir: typeof dir === 'string' ? dir : null, vault: true });
  /** Open passwords: the vault open, else the one there is (its lock screen), else a new one. */
  actions.openPasswords = () => {
    const open = openVaults()[0];
    if (open) return actions.activate(open);
    const known = vaultTabs();
    if (known.length === 1) return actions.activate(known[0]);
    if (known.length > 1) return setDialog({ type: 'quickOpen', query: '.vault' });
    actions.newVault();
  };
  /** A vault's new text (its JSON): sealed into the locked file; a vault on disk is saved at once. */
  actions.saveVaultText = async (key, text) => {
    await locks.write(key, text);
    const k = parseKey(key);
    if (k?.kind === 'disk') await actions.saveDisk(k.path);
    rerender();
  };
  /** The open vault's text as it is now (an Undo after other changes builds on it). */
  actions.vaultText = (key = store.session.active) => locks.plainOf(key) ?? '';
  /** A password from the generator kept in a vault: a new entry in the vault open, else open or make one first. */
  actions.passwordToVault = (password) => {
    const key = openVaults()[0];
    setDialog(null);
    if (key) {
      actions.activate(key);
      setVaultIntent({ key, password, at: Date.now() });
      return;
    }
    toast(vaultTabs().length ? 'Open your vault with its master password first, then keep the password in it.' : 'Make a password vault first: New password vault…', {
      timeout: 8000,
      action: vaultTabs().length ? { label: 'Open it', run: actions.openPasswords } : { label: 'New vault…', run: () => actions.newVault() },
    });
  };
  /** Other locked files a vault could merge (a sync conflict's copy first: its name starts like this one's). */
  actions.vaultCandidates = (key = store.session.active) => {
    const base = tabName(key).replace(/\.vault(\.locked)?$/i, '').toLowerCase();
    const others = [
      ...store.live().filter((f) => store.isLocked(f.id) && fileKey(f.id) !== key).map((f) => ({ key: fileKey(f.id), name: f.name, where: placeOfKey(fileKey(f.id)) })),
      ...store.diskTabs().filter((t) => isLockedText(t.text) && diskKey(t.path) !== key).map((t) => ({ key: diskKey(t.path), name: t.name, where: placeOfKey(diskKey(t.path)) })),
    ];
    return others.sort((a, b) => Number(b.name.toLowerCase().startsWith(base)) - Number(a.name.toLowerCase().startsWith(base)) || a.name.localeCompare(b.name));
  };
  /** Merges another copy into the open vault: opened with its key (same password), else `password`; throws { code: 'needs-password' }. */
  actions.mergeVault = async (otherKey, password = null, key = store.session.active) => {
    const text = locks.storedText(otherKey);
    if (!text) throw new Error('That file is not locked any more.');
    let plain;
    try {
      plain = await locks.openOther(key, text, password);
    } catch (err) {
      if (err?.code === 'other-password' && !password) throw Object.assign(new Error('It has another password.'), { code: 'needs-password' });
      throw err;
    }
    const theirs = parseVault(plain);
    if (!theirs) throw new Error('That file is not a password vault.');
    const ours = parseVault(locks.plainOf(key));
    const { vault, added, changed } = mergeVaults(ours, theirs);
    await actions.saveVaultText(key, serializeVault(vault));
    return { added, changed };
  };
  /** Saves a text file the person names (export): the save dialog on the desktop and phone, a download in a browser. */
  actions.saveTextFile = async (name, text) => {
    if (window.desktop?.saveFile) {
      const saved = await window.desktop.saveFile(name, text, { eol: 'crlf' });
      if (saved) toast(`Saved to ${saved}. Delete it once it is imported where it goes.`, { timeout: 9000 });
    } else download(name, text);
  };
  actions.createLocked = async ({ dir, name, password, relock, vault = false }) => {
    const inner = innerName(name.trim());
    if (!inner) throw new Error('Give it a name.');
    // A password vault's text is its JSON from the start (passwords.js).
    const plain = vault ? serializeVault(emptyVault()) : '';
    const made = await lockText(plain, password, { name: inner, language: dir || vault ? '' : (findLanguage(inner)?.name ?? ''), relock });
    if (dir) {
      const path = await window.desktop.folders.newFile(dir, lockedName(inner), { text: made.text });
      locks.adopt(diskKey(path), { key: made.key, header: made.header, plain, text: made.text });
      await actions.openDiskPath(path);
    } else {
      const id = store.create({ name: safeName(inner), text: made.text });
      locks.adopt(fileKey(id), { key: made.key, header: made.header, plain, text: made.text });
      setView('editor');
    }
    setDialog(null);
    toast(vault ? 'Your password vault is ready: its master password opens it, every time.' : 'Locked: it asks for its password every time it opens.', { timeout: 6000 });
  };
  /** Change the password… of the open locked tab: the current password first. */
  actions.changeLockPassword = (key = store.session.active) => {
    if (!locks.isLocked(key)) return toast('This file has no password.');
    if (!locks.isOpen(key)) return toast('Open it with its password first.');
    setDialog({ type: 'lockPassword', key });
  };
  actions.rewriteLockPassword = async (key, { current, password }) => {
    await locks.check(key, current);
    const k = parseKey(key);
    const clean = k?.kind === 'disk' && !store.diskTab(k.path)?.dirty;
    await locks.rewrite(key, { password });
    if (clean) await actions.saveDisk(k.path);
    setDialog(null);
    toast(`${tabName(key)} has its new password${k?.kind === 'disk' && !clean ? ' (save it to keep it)' : ''}.`);
  };
  /** Remove the lock… of the open locked tab: its password, then the text is stored plain. */
  actions.removeLock = (key = store.session.active) => {
    if (!locks.isLocked(key)) return toast('This file has no password.');
    if (!locks.isOpen(key)) return toast('Open it with its password first.');
    const k = parseKey(key);
    if (k?.kind === 'disk' && !lockableDisk(k.path)) return toast('The lock of a file on a server is not taken off here: its plain text would be written there.');
    setDialog({ type: 'lockRemove', key });
  };
  actions.takeLockOff = async (key, { password }) => {
    await locks.check(key, password);
    const k = parseKey(key);
    if (k?.kind === 'file') {
      const plain = await locks.release(key);
      store.setText(k.id, plain, { urgent: true });
      setDialog(null);
      return toast(`${tabName(key)} is not locked any more: it is kept${isLocal() ? '' : ' and synced'} as plain text.`);
    }
    await locks.settled(key);
    const locked = baseName(k.path);
    const name = innerName(locked);
    const plain = locks.plainOf(key) ?? '';
    // The plain file beside it (never over one that is there), with the line endings it had when it
    // was locked (else its place's), then the locked one goes to the bin.
    const eol = locks.headerOf(key)?.eol;
    const plainName = name === locked ? `${name}.txt` : name;
    const plainPath = eol ? await window.desktop.folders.newFile(parentDir(k.path), plainName, { text: plain, eol }) : await newTextFile(parentDir(k.path), plainName, { text: plain });
    await locks.release(key);
    hostRef.current?.drop(key, { save: false });
    if (store.diskTab(k.path)) actions.close(key, { discard: true });
    await window.desktop.folders.trash([k.path]).catch((err) => toast(`The locked file could not be moved to the bin: ${ipcMessage(err)}`, { kind: 'error' }));
    await actions.openDiskPath(plainPath);
    setDialog(null);
    toast(`${baseName(plainPath)} is plain text again.`);
  };
  /** Whether a tab's file is locked with a password (open here or not). */
  actions.isLockedTab = (key) => locks.isLocked(key) || (parseKey(key ?? '')?.kind === 'disk' && lockedDisk(parseKey(key).path));
  /** The tab menu's and the file bar's items for a file that can have a password (none for others). */
  actions.lockItems = (key) => {
    const k = parseKey(key ?? '');
    if (!k || k.kind === 'repo' || k.kind === 'compare') return [];
    if (locks.isOpen(key)) {
      const relock = Boolean(locks.headerOf(key)?.relock);
      return [
        { label: 'Lock now', icon: 'lock', run: () => actions.lockNow(key) },
        { label: `Ask for the password each time I come back: ${relock ? 'on' : 'off'}`, icon: relock ? 'check' : 'clock', hint: relock ? 'Switching tabs locks it again' : 'It locks after a while without use', run: () => actions.setRelock(key, !relock) },
        { label: 'Change the password…', icon: 'lock', run: () => actions.changeLockPassword(key) },
        { label: 'Remove the lock…', icon: 'unlock', run: () => actions.removeLock(key) },
      ];
    }
    if (locks.isLocked(key) || (k.kind === 'disk' && lockedDisk(k.path))) return [];
    if (k.kind === 'file' && (store.isSealed(k.id) || !store.get(k.id))) return [];
    if (k.kind === 'disk' && (!lockableDisk(k.path) || store.diskTab(k.path)?.doc)) return [];
    return [{ label: 'Lock with a password…', icon: 'lock', run: () => actions.lockFile(key) }];
  };

  // When open locked tabs lock again: the tab (or pane) left, when it asks each time it is come back
  // to; after a while without use; when the app is hidden; a tab not open any more.
  const lockWas = useRef({ active: activeKey, cursor: null });
  useEffect(() => {
    const was = lockWas.current;
    const now = { active: activeKey, cursor: cursorKey };
    lockWas.current = now;
    const left = [];
    if (was.active && was.active !== now.active) left.push(was.active);
    // A pane beside it clicked or typed in: the main pane's tab was left too.
    if (was.cursor && now.cursor && was.cursor !== now.cursor) left.push(was.cursor);
    for (const l of left) for (const key of locks.due({ left: l })) actions.lockNow(key, { quiet: true });
    locks.touch(activeKey);
  }, [activeKey, cursorKey]);
  useEffect(() => {
    const touch = () => locks.touch(store.session.active);
    const tick = () => {
      for (const key of locks.openKeys()) if (!store.session.open.includes(key)) actions.lockNow(key, { quiet: true });
      for (const key of locks.due({ idleMinutes: idleMinutesOf(getSettings().lockedIdleMinutes) })) actions.lockNow(key, { quiet: true });
    };
    const lockAway = () => {
      if (getSettings().lockedWhenHidden === false) return;
      for (const key of locks.due({ hidden: true })) actions.lockNow(key, { quiet: true });
    };
    const hidden = () => document.visibilityState === 'hidden' && lockAway();
    // The desktop app says when its window really goes (minimized, hidden in the tray, the computer
    // locked or asleep): Chromium on Windows also calls a window covered by another one hidden.
    const offAway = window.desktop?.onWindowAway?.(lockAway);
    const timer = setInterval(tick, 15000);
    window.addEventListener('keydown', touch, true);
    window.addEventListener('pointerdown', touch, true);
    if (!offAway) document.addEventListener('visibilitychange', hidden);
    // Going away: what was typed into locked tabs is sealed and written first.
    const flushLocked = () => locks.settled().catch(() => {});
    window.addEventListener('editor:flush', flushLocked);
    // Copied from an open locked file: the desktop's clipboard history does not keep it.
    const copied = (e) => {
      if (locks.isOpen(store.session.active) && e.target?.closest?.('.editor-host')) window.desktop?.clipboardHistory?.skipNext?.().catch(() => {});
    };
    document.addEventListener('copy', copied, true);
    document.addEventListener('cut', copied, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener('keydown', touch, true);
      window.removeEventListener('pointerdown', touch, true);
      offAway?.();
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('editor:flush', flushLocked);
      document.removeEventListener('copy', copied, true);
      document.removeEventListener('cut', copied, true);
    };
  }, []);

  /**
   * Shows `key` in pane `target` (0: the main one; 1–3 beside it; 'new': one more, four at most).
   * A tab shown elsewhere swaps places with the target's.
   */
  actions.openInPane = (key, target = 'new') => {
    hostRef.current?.flushAll();
    if (target !== 0) {
      const why = notForPane(key);
      if (why) return toast(why);
      if (isNarrow()) return toast('Panes side by side need a wider window.');
      if (target === 'new' && store.session.panes.length >= MAX_EXTRA) return toast('Four panes at most: close one first (× on its head).');
    }
    if (!store.placeInPane(key, target)) return toast('Open another file first: the main pane needs one of its own.');
    if (target !== 0) leavePreview();
    setView('editor');
    const index = target === 'new' ? store.session.panes.indexOf(key) + 1 : target;
    setTimeout(() => hostRef.current?.focusPane(Math.max(0, index)), 30);
  };
  /** Ctrl+\: a new pane with the tab after the open one in the bar that no pane shows yet. */
  actions.split = () => {
    const { open, active, panes } = store.session;
    if (panes.length >= MAX_EXTRA) return toast('Four panes at most: close one first (× on its head).');
    const from = hostRef.current?.focusedPane ? panes[hostRef.current.focusedPane - 1] : active;
    const key = nextUnshown(open, from ?? active, [active, ...panes]);
    if (!key) return toast('Open another file to see it side by side.');
    actions.openInPane(key, 'new');
  };
  /** Ctrl+1–4: the cursor into that pane; one more than there are opens it (as Ctrl+\). */
  actions.focusPane = (n) => {
    setView('editor');
    const index = n - 1;
    if (index > store.session.panes.length) return;
    if (index === store.session.panes.length && index > 0) return actions.split();
    hostRef.current?.focusPane(index);
  };
  /** The tab of the pane typed in last moved to the next (+1) or previous (-1) pane, swapping with that pane's. */
  actions.movePane = (step) => {
    hostRef.current?.flushAll();
    const from = hostRef.current?.focusedPane ?? 0;
    const key = from === 0 ? store.session.active : store.session.panes[from - 1];
    if (!key) return;
    if (from === 0 && step > 0 && !store.session.panes.length) {
      const why = notForPane(key);
      if (why) return toast(why);
    }
    if (!store.moveInPanes(from, step)) return toast(step > 0 ? 'No pane to its right.' : 'No pane to its left.');
    leavePreview();
    const to = key === store.session.active ? 0 : store.session.panes.indexOf(key) + 1;
    setTimeout(() => hostRef.current?.focusPane(Math.max(0, to)), 30);
  };
  /** Closes pane `index` (1–3; its tab stays open), or the one typed in last. */
  actions.closePane = (index = null) => {
    hostRef.current?.flushAll();
    const at = index ?? hostRef.current?.focusedPane ?? 0;
    if (!at) return store.session.panes.length ? actions.closePane(store.session.panes.length) : toast('The main pane stays: close its tab instead.');
    store.closePane(at);
    setTimeout(() => hostRef.current?.focus(), 30);
  };
  /** Only the main pane again (the tabs stay open). */
  actions.closePanes = () => {
    hostRef.current?.flushAll();
    store.closePane(0);
  };

  // The model panel (the bubble, or Ctrl+K): about the selection, or the whole file. `assistStart`
  // opens it already asking (a problem, an error from the terminal: errorHelp.js).
  const [assist, setAssist] = useState(false);
  const [assistStart, setAssistStart] = useState(null);
  actions.askSelection = () => {
    if (assist) return setAssist(false);
    // With no file open, it answers questions about the editor.
    if (!activeKey) return actions.openAssist({ mode: 'help' });
    if (view !== 'editor') return toast('Open a file first.');
    setAssistStart(null);
    setAssist(true);
  };
  /** Copy, Cut and Paste from the edit bar and the line-number menu: the selection, or the cursor's line. */
  actions.editClip = async (kind) => {
    const host = hostRef.current;
    if (!host?.active) return;
    if (kind === 'paste') {
      if (!host.canEdit()) return;
      // The desktop app pastes for real into the text (files copied elsewhere open, as with Ctrl+V).
      if (window.desktop?.folders?.paste && document.activeElement?.closest?.('.cm-content')) return void window.desktop.folders.paste();
      let text;
      try {
        text = await navigator.clipboard.readText();
      } catch {
        const how = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'Long-press in the text and choose Paste' : `Press ${isMacKeys() ? 'Cmd' : 'Ctrl'}+V instead`;
        return toast(`The browser did not let the editor read the clipboard. ${how}.`, { kind: 'error', key: 'clip', timeout: 6000 });
      }
      if (!host.paste(text)) toast('There is no text on the clipboard.', { key: 'clip', timeout: 2500 });
      return;
    }
    const clip = host.clipText();
    if (!clip?.text) return;
    // From an open locked file: the desktop's clipboard history does not keep it.
    if (locks.isOpen(store.session.active)) await window.desktop?.clipboardHistory?.skipNext?.().catch(() => {});
    try {
      await navigator.clipboard.writeText(clip.text);
    } catch {
      return toast('The browser did not let the editor use the clipboard.', { kind: 'error', key: 'clip', timeout: 5000 });
    }
    if (kind === 'cut') host.cut();
    const lines = clip.text.split('\n').length - (clip.text.endsWith('\n') ? 1 : 0);
    toast(`${kind === 'cut' ? 'Cut' : 'Copied'}${lines > 1 ? ` ${lines} lines` : ''}`, { key: 'clip', timeout: 1500 });
  };
  /** The edit bar's Hide keyboard: the text lets go of the focus (the status bar comes back). */
  actions.hideKeyboard = () => document.activeElement?.blur?.();
  actions.openAssist = (start) => {
    setView('editor');
    setAssistStart({ ...start, id: Date.now() });
    setAssist(true);
  };

  // ---- Chats with the model (0.50; chats.js, chatStore.js, ui/chats.js): kept on this device ----
  /** The tab group a tab or a folder is in, as Chats filters by it: { id, name, color, folder, folders, project }. */
  const chatGroupOf = ({ key = null, path = null } = {}) => {
    try {
      const state = tabViewState();
      const id = key ? state.groupOfKey(key) : groupOf({ key: '', kind: isRemotePath(path) ? 'remote' : 'disk', path }, state.ctx);
      const g = state.groups.find((x) => x.id === id) ?? (id?.startsWith('f:') ? folderGroupOf(id.slice(2)) : null);
      return { id, name: g?.name ?? state.nameOf(id), color: g?.color ?? null, folder: g?.path ?? g?.folder ?? (id?.startsWith('f:') ? id.slice(2) : null), folders: g?.folders ?? [], project: g?.kind === 'project' ? g.name : '' };
    } catch {
      return null;
    }
  };
  /** What a chat about the tab `key` is linked to: the file, where it is, its folder, project and group (null for an encrypted file). */
  const chatLinkOf = (key) => {
    const k = parseKey(key ?? '');
    if (!k || k.kind === 'compare') return null;
    const file = k.kind === 'file' ? store.get(k.id) : null;
    if (isPrivateKey(key)) return null;
    const name = file?.name ?? (k.kind === 'disk' ? (store.diskTab(k.path)?.name ?? baseName(k.path)) : (store.repoTab(k.path)?.name ?? baseName(k.path)));
    const group = chatGroupOf({ key });
    const folder = k.kind === 'disk' ? (group?.folder && isWithin(k.path, group.folder) ? group.folder : parentDir(k.path)) : null;
    const project = file ? (file.project ?? '') : k.kind === 'repo' ? (store.doc(k.path)?.project ?? '') : (group?.project ?? '');
    return { key, name, where: kindOfKey(key), folder, project, group };
  };
  /** The model panel's chat link: its text's file, else (the editor's help, the terminal's output) the tab it was asked from. */
  actions.chatLink = (context, chatKey) => {
    if (context?.help) return { help: true, ...(chatLinkOf(chatKey) ?? {}) };
    if (context?.key) return chatLinkOf(context.key);
    return { ...(chatLinkOf(chatKey) ?? {}), key: null, name: context?.label ?? '' };
  };
  /** A chat about a folder (Files and Git with the model): its name, where it is and its group. */
  actions.chatLinkFolder = (folder, extra = {}) => (folder ? { key: null, name: baseName(folder) || folder, folder, where: isRemotePath(folder) ? 'remote' : 'disk', project: '', group: chatGroupOf({ path: folder }), ...extra } : null);
  /** What Chats calls "this file" and "this project": the tab (or folder) a panel is about, and its group. */
  actions.chatHere = (chatKey) => ({ key: chatKey, group: chatKey ? chatGroupOf({ key: chatKey }) : null });
  actions.chatHereFolder = (folder) => ({ key: null, group: folder ? chatGroupOf({ path: folder }) : null });
  /** Opens the tab a chat is about (true when it is open now). */
  const openChatKey = async (key) => {
    const k = parseKey(key ?? '');
    if (k?.kind === 'disk') return (await actions.openDiskPath(k.path, { report: false })) === null;
    if (k?.kind === 'file') {
      if (!store.get(k.id) || store.get(k.id).deleted) return false;
      actions.openFile(k.id);
      return true;
    }
    if (k?.kind === 'repo') {
      await actions.openFile(key);
      return store.session.active === key;
    }
    return false;
  };
  /** A chat from the list, in its own panel: the model panel on its file (opened first when it can be), Files or Git with the model, Ask about my files. */
  actions.openChat = async (row) => {
    if (!row) return;
    if (row.kind === 'files') return actions.assistFiles({ resume: row.id, folder: row.link?.key ? null : (row.link?.folder ?? null), key: row.link?.key ?? null });
    if (row.kind === 'git') return actions.gitAssist(row.link?.folder ?? null, { resume: row.id });
    if (row.kind === 'library') {
      setAssist(false);
      setAssistStart(null);
      setLibraryChat({ id: row.id, at: Date.now() });
      return setPanel('assistant');
    }
    const key = row.link?.help ? null : row.link?.key;
    if (key && key !== store.session.active && !(await openChatKey(key))) toast(`${row.link?.name || 'Its file'} is not open here, so its text cannot change; the chat goes on.`, { timeout: 6000 });
    actions.openAssist({ chatId: row.id });
  };
  /** The list of chats (command model-chats). */
  actions.showChats = () => actions.openAssist({ view: 'chats' });
  /**
   * The model makes and changes files (ui/filesAssist.js): in the folder of the tab `key` (else
   * the open one), in `folder` (from Folders), or in the folder shown in Folders; `question` is
   * asked at once.
   */
  actions.assistFiles = ({ key = null, folder = null, question = '', resume = null } = {}) => {
    let target = folder ? { folder } : { key: key ?? store.session.active ?? null };
    if (!target.folder && !target.key) {
      const shown = getSettings().folder;
      if (!shown || !window.desktop?.folders) return toast('Open a file, or a folder in Folders, first.');
      target = { folder: shown };
    }
    setAssist(false);
    setAssistStart(null);
    setGitAssist(null);
    setView('editor');
    setFilesAssist({ target, start: question ? { question } : resume ? { resume } : null, id: Date.now() });
  };
  // Never in a file locked with a password (its folder's other files are fine: open the folder instead).
  actions.filesWork = (target) =>
    target?.key && isPrivateKey(target.key) && parseKey(target.key)?.kind === 'disk' && (locks.isLocked(target.key) || lockedDisk(parseKey(target.key).path))
      ? { unavailable: 'The model never reads or changes files locked with a password: open their folder in Folders to work on the others.' }
      : createFilesWork({ ...target, host: () => hostRef.current, actions });
  /** A tab's whole text as the model panel's context (the file it is about); null for an encrypted file, which never goes to the model. */
  const wholeFile = (key) => {
    hostRef.current?.flushAll();
    const k = parseKey(key);
    const file = k?.kind === 'file' ? store.get(k.id) : null;
    if (isPrivateKey(key)) return toast(notSentWhy(key)), null;
    const tab = k?.kind === 'disk' ? store.diskTab(k.path) : k?.kind === 'repo' ? store.repoTab(k.path) : null;
    const text = file ? store.text(file.id) : (tab?.text ?? '');
    const name = file?.name ?? tab?.name ?? '';
    return { key, from: 0, to: text.length, text, whole: true, name, language: findLanguage(name, file?.language)?.name ?? '' };
  };
  /** The problems the editor found in a tab, fixed by the model (a version to compare and accept). */
  actions.fixProblems = (key = activeKey) => {
    const list = problems[key]?.list ?? [];
    if (!list.length) return toast('No problems found in this file.');
    const context = wholeFile(key);
    if (context) actions.openAssist({ action: fixProblemsAction(list), context });
  };
  actions.explainProblem = (problem, key = activeKey) => {
    const context = wholeFile(key);
    if (context) actions.openAssist({ action: explainProblemAction(problem), context: { ...context, ...(Number.isFinite(problem.from) ? { at: problem.from } : {}) } });
  };
  /**
   * The terminal's error (its selection, or the last output) explained by the model, with the
   * code around the places it names (files open here, or readable on disk).
   */
  actions.explainTerminalError = async (target = null) => {
    // The one named (a terminal's menu), else the one typed in last.
    const s = target?.term ? target : focusedTerminal();
    const output = terminalText(s);
    if (!output) return toast('Nothing in the terminal to ask about yet.');
    const base = s.connId === 'local' ? s.cwd : toRemoteUri(s.connId, s.cwd || '/');
    const seen = new Set();
    const snippets = [];
    let fixTarget = '';
    for (const ref of output.split('\n').flatMap((line) => findFileRefs(line))) {
      if (snippets.length >= 3) break;
      const target = isRemotePath(base) ? (ref.path.startsWith('/') ? toRemoteUri(remoteParts(base).id, ref.path) : resolveRef(ref.path, base)) : resolveRef(ref.path, base);
      if (!target || seen.has(target) || /node_modules|[\\/]internal[\\/]|^node:/.test(target)) continue;
      seen.add(target);
      hostRef.current?.flushAll();
      const text = store.diskTab(target)?.text ?? (await window.desktop?.disk?.read(target).then((r) => r.text, () => null));
      if (text == null) continue;
      snippets.push({ path: ref.path, line: ref.line, code: codeAround(text, ref.line) });
      fixTarget ||= target;
    }
    actions.openAssist({ action: EXPLAIN_ERROR, context: { label: 'The terminal’s output', name: 'terminal output', text: errorContextText(output, snippets), whole: false, errorText: output, fixTarget } });
  };
  /** Opens the file an error points to and proposes a fixed version (compare, accept). */
  actions.fixForError = async (path, errorText) => {
    if (await actions.openDiskPath(path)) return;
    const context = wholeFile(diskKey(path));
    if (context) setTimeout(() => actions.openAssist({ action: fixForErrorAction(errorText), context }), 120);
  };
  /**
   * The question in the Claude app (with the person's Claude subscription): copied, and opened in
   * a new chat with it filled in when it fits in a link. Encrypted files are never sent. `prompt`
   * is a question ready as it is (one about the editor, with the guide's passages).
   */
  actions.openInClaude = async ({ action, context, prompt: ready = '' }) => {
    const k = parseKey(context?.key ?? '');
    const file = k?.kind === 'file' ? store.get(k.id) : null;
    if (isPrivateKey(context?.key)) return toast(`${locks.isLocked(context.key) || lockedDisk(k?.path ?? '') ? 'Files locked with a password' : 'Encrypted files'} are not sent anywhere: copy the part you want to ask about instead.`);
    const prompt = ready || claudeAppPrompt({ action, context, editorFile: file?.name ?? '' });
    await navigator.clipboard.writeText(prompt).catch(() => {});
    window.open(claudeAppUrl(prompt), '_blank', 'noopener');
    toast('Opening Claude. The question is on the clipboard too: paste it if it is not there.', { timeout: 8000 });
  };
  const modelReady = Boolean(settings.llm.enabled && settings.llm.chatModel);

  // Dictation (voice notes): the tab being dictated into; switching tabs stops it.
  const [dictating, setDictating] = useState(null);
  useEffect(() => {
    if (dictating && dictating !== activeKey) setDictating(null);
  }, [activeKey]);
  actions.startDictation = () => {
    if (!dictationSupported()) return toast('Dictation works in a browser with a speech service: Chrome or Edge, or Safari, for example on your phone.', { kind: 'error' });
    hostRef.current?.flushAll();
    // Into the open tab when it can be edited, else a new note.
    const k = parseKey(store.session.active);
    const disk = k?.kind === 'disk' ? store.diskTab(k.path) : null;
    const editable = k && view === 'editor' && !(k.kind === 'file' && store.isSealed(k.id)) && !locks.isClosed(store.session.active) && !diskReadOnly(disk);
    setDictating(editable ? store.session.active : fileKey(actions.newFile({ focus: false })));
  };
  actions.voiceNote = () => setDictating(fileKey(actions.newFile({ focus: false })));
  actions.stopDictation = () => setDictating(null);
  /** A dictated phrase, at the cursor, fitted to the text before it. */
  actions.dictate = (phrase, lang) => {
    const host = hostRef.current;
    const text = host && joinDictated(host.textBeforeCursor(4), phrase, lang);
    if (text) host.insertAtCursor(text, text.length, { focus: false });
  };

  // Find in a folder (desktop): the folder searched, here or on a server.
  const [folderSearchDir, setFolderSearchDir] = useState(null);
  actions.findInFolder = (dir) => {
    setFolderSearchDir(dir);
    setPanel('folderSearch');
  };

  // Find by asking (0.40): a question in Ctrl+P (✦ Ask). The model plans the search (askFind.js),
  // the page measures the synced files, tracker documents and tracker items, the main process the
  // folders shown (askFolders.cjs), all ranked together; the model picks the best from snippets.
  // Encrypted files go by name only and never reach the model. The results: panel 'ask'.
  const [askRun, setAskRun] = useState(null);
  const askRef = useRef(null); // { id, controller }
  const [assistantFound, setAssistantFound] = useState(null); // { label, sources } for the model's panel
  const [libraryChat, setLibraryChat] = useState(null); // { id, at }: a kept chat of Ask about my files to open
  const askReady = () => {
    const { llm } = getSettings();
    return Boolean(llm.enabled && llm.chatModel && connectionOf(llm) !== 'async');
  };
  // ---- Git's conflicts (0.49; conflictActions.js): the editor's blocks, the model's merge, the merge view, Mark resolved ----
  Object.assign(
    actions,
    createCommentActions({
      host: () => hostRef.current,
      actions,
      toast,
      setCommentCard,
      setPanel,
      getSettings,
      llmClient,
      askReady,
      isPrivate: (key) => isPrivateKey(key) || Boolean(parseKey(key)?.kind === 'file' && store.isSealed(parseKey(key).id)),
      tabName,
      isMarkdown: (key) => /\.(md|markdown|mdx)$/i.test(tabName(key)) || (parseKey(key)?.kind === 'file' && /markdown/i.test(store.get(parseKey(key).id)?.language ?? '')),
    }),
  );
  /** A comment from the Comments panel: its words selected in the text, its card open. */
  actions.revealComment = (key, id) => {
    const placed = hostRef.current?.commentsOf(key).find((c) => c.id === id);
    if (!placed) return;
    if (store.session.active !== key && !store.session.panes.includes(key)) store.open(key);
    hostRef.current?.selectRanges([{ from: placed.from, to: placed.to }], 0, key);
    requestAnimationFrame(() => actions.openComments(key, [id]));
  };
  Object.assign(actions, createConflictActions({ host: () => hostRef.current, actions, toast, setCompare, setView, gitWorksAt, askReady, getSettings, llmClient, encryptedNotSent: ENCRYPTED_NOT_SENT }));
  // ---- Mirrors by hand (0.54; mirrorFlow.js): Upload, Download, Compare, Sync…, History, Undo ----
  Object.assign(actions, createMirrorActions({ actions, setDialog, flush: () => hostRef.current?.flushAll(), runInFolders }));
  // A path clicked in a terminal: opened where it is, its folder in Folders (terminalLinks.js).
  Object.assign(actions, createTerminalLinkActions({ actions }));
  // ---- The tinta command on SSH servers (0.57; serverCommand.js, electron/serverCli.cjs) ----
  const serverCommandRef = useRef(null);
  const serverCommand = (serverCommandRef.current ??= createServerCommand({ actions, store }));
  actions.focusText = () => setTimeout(() => hostRef.current?.focus(), 90);
  actions.openTab = (key) => store.open(key);
  actions.serverTerminals = (id) => serverCommand.terminalsOn(id);
  /** A line typed into a terminal on that server (the dialog's Type it in the terminal), which takes the keys. */
  actions.typeInServerTerminal = (s, text) => {
    if (!s) return;
    if (s.host !== PANEL) store.open(`c:${s.host}`);
    setActiveTerminal(s);
    typeInTerminal(s, text);
    setTimeout(() => focusTerminal(s), 80);
  };
  /** The dialog for a server's tinta command: `id`, else the server of the terminal, the open file or the folder in use (else it asks which). */
  actions.serverTinta = async (id = null) => {
    if (!window.desktop?.serverCli) return toast('The tinta command on servers works in the desktop app.');
    const active = store.session.active ?? '';
    const at = id ?? (await serverCommand.serverInContext({ diskPath: active.startsWith('d:') ? active.slice(2) : '', folder: getSettings().folder ?? '' }));
    setDialog({ type: 'serverTinta', id: at });
  };
  /** A terminal on an SSH server: its menus offer the tinta command there. */
  actions.serverTintaItems = (s) => {
    const id = window.desktop?.serverCli ? serverCommand.serverNow(s) : null;
    const conn = id && server(id);
    return conn ? [{ label: `The tinta command on ${connLabel(conn)}…`, icon: 'terminal', hint: 'tinta file there opens it here', run: () => actions.serverTinta(id) }] : [];
  };
  useEffect(() => {
    const cli = window.desktop?.serverCli;
    if (!cli) return undefined;
    // A server's tinta asks: its files open, and the command hears how it went.
    const offRequest = cli.onRequest(async (q) => {
      let result;
      try {
        result = await serverCommand.open(q);
      } catch (err) {
        result = { ok: false, message: ipcMessage(err) };
      }
      cli.answer(q.question, result).catch(() => {});
    });
    const offTerminals = onTerminals(() => serverCommand.watchTerminals());
    const offServers = onServers(() => serverCommand.watchTerminals());
    const offStore = store.subscribe((reason) => reason === 'session' && serverCommand.tabsChanged());
    serverCommand.watchTerminals();
    return () => (offRequest(), offTerminals(), offServers(), offStore());
  }, []);
  // A tab with conflict blocks shows: its bars learn what Git is doing; the last block gone offers Mark resolved.
  useEffect(() => {
    if (cursorKey && cursorConflicts > 0) actions.lookUpConflicts(cursorKey);
  }, [cursorKey, cursorConflicts > 0, settings.llm]);
  useEffect(() => {
    if (cursorKey) actions.conflictsCounted(cursorKey, cursorConflicts);
  }, [cursorKey, cursorConflicts]);
  actions.askFind = async (asked) => {
    const question = questionOf(asked);
    if (!question) return;
    if (!askReady()) return toast('Find by asking needs a model that answers at once: Settings → Model.', { kind: 'error', action: { label: 'Settings', run: () => actions.showSettings() } });
    askRef.current?.controller.abort();
    const id = `ask-${Date.now()}`;
    const controller = new AbortController();
    askRef.current = { id, controller };
    const { signal } = controller;
    const s = getSettings();
    const current = (patch) => askRef.current?.id === id && setAskRun((r) => (r?.id === id ? { ...r, ...patch } : r));
    setAskRun({ id, question, phase: 'planning', notes: [] });
    setPanel('ask');
    hostRef.current?.flushAll();
    // A note locked with a password counts as encrypted here: found by name only, its text never
    // read, its name never sent to the model.
    const files = store.live().map((f) => (store.isLocked(f.id) && !f.encrypted ? { ...f, encrypted: true } : f));
    const docs = store.docs();
    const items = store.trackerItems().filter((i) => !i.deleted);
    const roots = folderRoots(s);
    const picture = askPicture({ today: new Date().toISOString().slice(0, 10), files, docs, items, trackerProjects: store.projects(), folders: roots.map((r) => r.label) });
    const notes = [];
    const chat = (messages, purpose) => llmClient().chat({ model: s.llm.chatModel, messages, purpose, signal, temperature: 0.1 });
    let plan;
    try {
      plan = parseFindPlan(await chat(planMessages(question, picture), 'find-plan'), question, picture);
    } catch (err) {
      if (signal.aborted) return;
      notes.push(`The model could not plan the search (${ipcMessage(err)}): searched for the question's words.`);
      plan = plainPlan(question);
    }
    if (signal.aborted) return;
    current({ phase: 'searching', plan, notes: [...notes] });
    // Here: the synced files, the tracker's documents and items.
    const sources = [...syncedSources(files, (fid) => store.text(fid)), ...docSources(docs, (path) => store.docText(path)), ...itemSources(items)];
    const entries = [];
    let total = 0;
    for (const source of sources) {
      const e = measure(source, plan);
      if (!e) continue;
      total++;
      entries.push(e);
    }
    // The folders shown in Folders (desktop): read by the main process; only what matches comes back.
    let folders = null;
    const wantsFolders = roots.length && window.desktop?.ask && (plan.kinds.length ? plan.kinds.includes('disk') : plan.intent === 'find');
    if (wantsFolders) {
      try {
        const projects = Object.fromEntries(roots.map((r) => [r.dir, s.folderProjects?.[r.dir] || '']));
        const found = await window.desktop.ask.folders(id, roots.map((r) => r.dir), plan, { hidden: Boolean(s.showHidden), projects });
        const labelOf = new Map(roots.map((r) => [r.dir, r.label]));
        entries.push(...found.entries.map((e) => ({ ...e, place: diskPlace(e, labelOf.get(e.root) ?? '') })));
        total += found.total;
        folders = { scanned: found.scanned, roots: roots.length, truncated: found.truncated, stopped: found.stopped };
        if (found.truncated) notes.push('The folders have many files: only the first ones (breadth first) were read.');
      } catch (err) {
        if (signal.aborted) return;
        notes.push(`The folders could not be searched: ${ipcMessage(err)}`);
      }
    }
    if (signal.aborted) return;
    const candidates = rankMeasured(entries, plan, { total });
    let picked = null;
    if (wantsPick(plan, candidates)) {
      current({ phase: 'picking', notes: [...notes] });
      try {
        picked = parsePick(await chat(pickMessages(question, candidates, { namesOnly: Boolean(s.askNamesOnly) }), 'find-pick'), candidates);
        if (!picked) notes.push('The model’s pick could not be read: these are the best matches as the editor ranked them.');
      } catch (err) {
        if (signal.aborted) return;
        notes.push(`The model could not pick (${ipcMessage(err)}): these are the best matches as the editor ranked them.`);
      }
    }
    if (signal.aborted) return;
    const shown = findResults(candidates, picked, plan);
    // A listing of one project's files: Show only these is that project's own view.
    const listing = plan.intent === 'list' && plan.projects.length === 1 && !plan.kinds.some((k) => k !== 'synced' && k !== 'doc') ? { name: plan.projects[0] } : null;
    const searched = searchedWords({ files: files.length, docs: docs.length, items: items.length, folders });
    current({ phase: 'done', ...shown, listing, searched, notes: [...notes] });
  };
  actions.stopAskFind = () => {
    const run = askRef.current;
    if (!run) return;
    run.controller.abort();
    window.desktop?.ask?.stop(run.id).catch(() => {});
    setAskRun((r) => (r?.id === run.id && r.phase !== 'done' ? { ...r, phase: 'done', notes: [...(r.notes ?? []), 'Stopped.'] } : r));
  };
  /** Opens one result: a tab (at the line that matched), or a tracker item in the Tracker app. */
  actions.openFound = (r, line) => {
    if (r.kind === 'item') {
      const url = trackerItemUrl(getSettings().trackerUrl, r.itemId);
      if (window.desktop?.tracker?.openItem && !isAndroidApp()) return window.desktop.tracker.openItem(r.itemId, url).catch((err) => toast(ipcMessage(err), { kind: 'error' }));
      return window.open(url, '_blank', 'noopener');
    }
    const position = line ? { line } : {};
    if (r.id.startsWith('f:')) return actions.openFile(r.id.slice(2), position);
    if (r.id.startsWith('r:')) return actions.openFile(r.id, position);
    if (r.id.startsWith('d:')) return actions.openDiskPath(r.id.slice(2), position);
  };
  /** Opens the results as tabs (not tracker items), the first in front at its line; returns their keys. */
  actions.openFoundAll = async (list) => {
    const keys = [];
    for (const r of list) {
      const key = tabKeyOf(r);
      if (!key) continue;
      if (key.startsWith('f:') && store.get(key.slice(2))) store.open(key, { silent: true });
      else if (key.startsWith('r:')) await actions.openRepoFile(key.slice(2));
      else if (key.startsWith('d:') && (await actions.openDiskPath(key.slice(2), { report: false }))) continue;
      if (store.session.open.includes(key)) keys.push(key);
    }
    const first = list.find((r) => keys.includes(tabKeyOf(r)));
    if (first) await actions.openFound(first, first.lines?.[0]?.line);
    return keys;
  };
  /** The results as the only tabs the bar shows (its Found view); a project's own files: its view. */
  actions.showFoundTabs = async (run) => {
    const keys = await actions.openFoundAll((run.results ?? []).filter((r) => r.kind !== 'item'));
    if (run.listing) {
      const vs = tabViewState();
      const project = vs.groups.find((g) => g.kind === 'project' && g.name.toLowerCase() === run.listing.name.toLowerCase());
      if (project) return actions.setTabView([project.id]);
    }
    if (!keys.length) return toast('Nothing to show as tabs: tracker items open in the Rumbo app.');
    store.setFound({ label: run.label ?? foundLabel(run.question), keys });
    actions.setTabView([FOUND]);
  };
  /** The model's panel, answering from just these results (files read from disk when needed; never encrypted ones). */
  actions.askAboutFound = async (run) => {
    const list = (run.results ?? []).filter((r) => !r.encrypted).slice(0, 15);
    const sources = [];
    for (const r of list) {
      let text = '';
      if (r.id.startsWith('f:')) text = isPrivateKey(r.id) ? '' : store.text(r.id.slice(2));
      else if (r.id.startsWith('r:')) text = store.docText(r.id.slice(2)) ?? '';
      else if (r.id.startsWith('d:')) text = isPrivateKey(r.id) ? '' : (await window.desktop?.disk?.read(r.id.slice(2)).catch(() => null))?.text ?? '';
      if (isLockedText(text)) text = '';
      else if (r.kind === 'item') text = itemSources(store.trackerItems().filter((i) => i.id === r.itemId))[0]?.text ?? '';
      if (text) sources.push({ id: r.id, name: r.name, project: r.project ?? '', text: text.slice(0, 200_000) });
    }
    if (!sources.length) return toast('Nothing to read in these results.', { kind: 'error' });
    setAssistantFound({ label: foundLabel(run.question), sources, at: Date.now() });
    setPanel('assistant');
  };

  // Terminals (desktop): on this computer ('local') and on servers, in the panel under the
  // editor. Hiding it keeps the shells running.
  const [terminalShown, setTerminalShown] = useState(false);
  actions.openTerminal = async (connId, cwd = '', opts = {}) => {
    if (!terminalsAvailable()) return toast('Terminals work in the desktop app.', { kind: 'error' });
    const conn = server(connId);
    if (conn && !hasShell(conn)) return toast(`${conn.name} is an FTP server; terminals need SSH (SFTP).`, { kind: 'error' });
    // A Terminals tab's (opts.host: its id) shows in the tab, not in the panel.
    if ((opts.host ?? PANEL) === PANEL) setTerminalShown(true);
    try {
      return await openTerminal(connId, { cwd, ...opts });
    } catch (err) {
      toast(ipcMessage(err), { kind: 'error', timeout: 8000 });
      return null;
    }
  };
  /**
   * A terminal on this computer as administrator (command terminal-admin, the + menus): a new one
   * with the elevation typed into it (sudo -s, Windows' own sudo inline, gsudo), else on Windows an
   * elevated PowerShell window of its own (UAC). Nothing is elevated without the system asking.
   */
  actions.adminTerminal = async (dir = actions.localTerminalDir(), { host = PANEL } = {}) => {
    const t = window.desktop?.terminal;
    if (!t?.admin) return toast('A terminal as administrator works in the desktop app.');
    let info;
    try {
      info = await t.admin(getSettings().terminalShell ?? '');
    } catch (err) {
      return toast(ipcMessage(err), { kind: 'error' });
    }
    if (info.how === 'window') {
      const done = await t.adminWindow(dir || '').catch((err) => ({ error: ipcMessage(err) }));
      if (done.cancelled) return toast('Windows was not given permission, so no window opened.');
      if (done.error) return toast(done.error, { kind: 'error', timeout: 8000 });
      return toast('PowerShell as administrator opened in a window of its own. To have it here in Tinta, turn on sudo (Windows Settings → System → For developers → Enable sudo, Inline) or install gsudo.', { timeout: 14000 });
    }
    if (!info.how) return toast('Neither sudo nor doas is installed here, so a terminal cannot become an administrator’s.', { kind: 'error' });
    const s = await actions.openTerminal('local', dir, { host, shell: info.shell ?? null, name: 'Administrator' });
    if (!s || s.exited) return;
    // Typed once its shell's first prompt came (our integration says when), as you would.
    if (s.integrated && !s.prompted) await nextEnd(s, 8000);
    else await new Promise((r) => setTimeout(r, 300));
    typeInTerminal(s, `${info.line}\r`);
  };
  // ---- A Linux terminal: Alpine on the phone (electron/phoneLinux.cjs), WSL on Windows ----
  const megabytes = (n) => Math.max(1, Math.round(n / 1048576));
  /** The phone's Linux installed (asked first: what it downloads and takes), then a terminal of it. */
  actions.installLinux = async (id = 'alpine') => {
    const L = window.desktop?.linux;
    if (!L) return toast('Linux on the phone comes with the Android app.');
    const status = await L.status().catch(() => null);
    if (!status?.available) return toast('This build of the app has no PRoot, so it cannot run Linux.', { kind: 'error' });
    if (status.installed) return actions.linuxTerminal();
    if (status.busy) return toast('Linux is being installed already.');
    const offer = status.offered.find((d) => d.id === id) ?? status.offered[0];
    if (!offer) return toast('No Linux system is offered for this phone’s processor.', { kind: 'error' });
    const ask = `Install ${offer.label} ${offer.version}?\n\nIt downloads ${megabytes(offer.download)} MB from alpinelinux.org (checked before it is used) and takes about ${megabytes(offer.download * 2.4)} MB in the app; more as you add programs with apk (Python with pip: about 60 MB).`;
    if (!confirm(ask)) return;
    const words = { download: `Downloading ${offer.label}`, unpack: `Unpacking ${offer.label}`, prepare: `Preparing ${offer.label}` };
    const show = (p) => {
      const pct = p.total ? ` ${Math.min(100, Math.floor((p.done / p.total) * 100))}%` : '';
      toast(`${words[p.phase] ?? 'Installing'}…${pct}`, { key: 'linux-install', timeout: 120000, action: { label: 'Stop', run: () => L.stop() } });
    };
    const off = L.onProgress(show);
    show({ phase: 'download', done: 0, total: 0 });
    try {
      const info = await L.install(offer.id);
      dismissToast('linux-install');
      toast(`${info.label} ${info.version} is ready: add programs with apk (apk add python3 py3-pip).`, { timeout: 10000 });
      window.dispatchEvent(new CustomEvent('linux:changed'));
      await actions.linuxTerminal();
    } catch (err) {
      dismissToast('linux-install');
      const message = ipcMessage(err);
      toast(/Stopped/.test(message) ? 'Linux was not installed (stopped).' : `Linux was not installed: ${message}`, { kind: /Stopped/.test(message) ? 'info' : 'error', timeout: 10000 });
    } finally {
      off?.();
    }
  };
  /** Removes the phone's Linux and all that was added to it (asked first). */
  actions.removeLinux = async () => {
    const L = window.desktop?.linux;
    const status = await L?.status().catch(() => null);
    if (!status?.installed) return;
    if (!confirm(`Remove ${status.installed.label} and everything installed in it (${megabytes(status.installed.size)} MB)? Its terminals end, and files kept in its own folders (/root) go too. Your phone's files (/sdcard) stay.`)) return;
    try {
      await L.remove();
      toast(`${status.installed.label} was removed.`);
      window.dispatchEvent(new CustomEvent('linux:changed'));
    } catch (err) {
      toast(ipcMessage(err), { kind: 'error' });
    }
  };
  /**
   * A Linux terminal (command linux-terminal): the phone's Alpine (installed first when it is not);
   * on Windows a WSL distribution's (WSL installed first when there is none); on Linux this computer's
   * own; on macOS, the ways there are.
   */
  actions.linuxTerminal = async () => {
    const dir = actions.localTerminalDir();
    if (window.desktop?.linux) {
      const status = await window.desktop.linux.status().catch(() => null);
      if (!status?.installed) return actions.installLinux();
      return actions.openTerminal('local', dir, { shell: 'linux' });
    }
    if (!terminalsAvailable()) return toast('Terminals work in the desktop and Android apps.');
    const platform = window.desktop?.platform;
    if (platform === 'linux') return actions.openTerminal('local', dir);
    if (platform === 'darwin') {
      return toast('macOS runs Python, pip and most Linux tools itself (with Homebrew for more). For a whole Linux system: Docker Desktop or OrbStack, then File → Open a Docker container.', { timeout: 14000 });
    }
    const shells = await localShells();
    const wsl = shells.find((sh) => sh.kind === 'wsl');
    if (wsl) return actions.openTerminal('local', dir, { shell: wsl.id });
    toast('WSL (Linux on Windows) is not installed. Install it now? It takes a few minutes, Windows asks for permission, and it may want a restart.', {
      timeout: 20000,
      action: {
        label: 'Install WSL',
        run: async () => {
          const s = await actions.openTerminal('local', dir, { shell: shells.find((sh) => sh.id === 'pwsh' || sh.id === 'powershell')?.id ?? null, name: 'Install WSL' });
          if (!s || s.exited) return;
          if (s.integrated && !s.prompted) await nextEnd(s, 8000);
          typeInTerminal(s, 'wsl --install -d Debian\r');
        },
      },
    });
  };
  /** Where a terminal on this computer starts: the open file's folder, else the one shown in Folders. */
  actions.localTerminalDir = () => {
    const k = parseKey(store.session.active);
    if (k?.kind === 'disk' && !isRemotePath(k.path) && !isContentPath(k.path)) return parentDir(k.path);
    const folder = getSettings().sidebarMode === 'folders' ? getSettings().folder : '';
    return folder && !isRemotePath(folder) ? folder : '';
  };
  /** Ctrl+`: shows or hides the terminal; the first time, one where you are (a server's, or this computer's). */
  actions.toggleTerminal = () => {
    if (!terminalsAvailable()) return;
    if (terminalShown) {
      setTerminalShown(false);
      focusMain();
      return;
    }
    if (!terminals().length) {
      const folder = getSettings().sidebarMode === 'folders' ? getSettings().folder : '';
      const k = parseKey(store.session.active);
      const near = k?.kind === 'disk' ? (isRemotePath(k.path) ? parentDir(k.path) : '') : isRemotePath(folder) ? folder : '';
      if (near && hasShell(server(remoteParts(near).id))) return actions.openTerminal(remoteParts(near).id, remoteParts(near).path);
      return actions.openTerminal('local', actions.localTerminalDir());
    }
    setTerminalShown(true);
    requestAnimationFrame(() => focusTerminal(activeTerminal()));
  };
  /**
   * The status bar's Terminal: one in the open file's folder (on its server for a file there),
   * the one open there already when there is one; for other files, where Ctrl+` opens one.
   */
  actions.terminalForFile = () => {
    if (!terminalsAvailable()) return;
    const k = parseKey(store.session.active);
    const dir = k?.kind === 'disk' && !isContentPath(k.path) ? parentDir(k.path) : actions.localTerminalDir();
    const connId = isRemotePath(dir) ? remoteParts(dir).id : 'local';
    const cwd = isRemotePath(dir) ? remoteParts(dir).path : dir;
    const there = terminals().find((s) => !s.exited && !s.runner && s.connId === connId && terminalFolder(s) === cwd);
    if (!there) return actions.openTerminal(connId, cwd);
    setActiveTerminal(there);
    setTerminalShown(true);
    requestAnimationFrame(() => focusTerminal(there));
  };
  /**
   * Send to the terminal (0.65; Mod+Shift+Enter, the text menu, the floating file's ▶): `text`, else
   * the selection, else the cursor's line (terminalSend.js: a Markdown block from its fence line, a
   * line's one `code` span), typed into the terminal typed in last (else the panel's, else a new
   * one where the file is) and run. With a line, the cursor goes on to the next one, so pressing
   * again runs the next command. The text keeps the focus.
   */
  actions.sendToTerminal = async ({ text = null, key = null } = {}) => {
    if (!terminalsAvailable()) return toast('Sending to a terminal works in the desktop app and the Android app.');
    const host = hostRef.current;
    let send = text;
    let tabKey = key;
    if (send == null) {
      const ctx = host?.codeContext(key);
      if (!ctx) return toast('Open a file first: its line goes to the terminal.');
      tabKey = ctx.key;
      const picked = host.selectionText();
      if (picked.trim() && ctx.selection) send = commandText(picked);
      else {
        const markdown = /markdown/i.test(ctx.language || '') || /\.(md|markdown|mdx)$/i.test(store.session.active ?? '');
        const at = sendAt(ctx.text, ctx.pos, { markdown });
        send = at.text;
        if (at.next != null) host.placeCursor(at.next, ctx.key);
      }
    } else send = commandText(send);
    if (!send) return toast('Nothing to send on this line: the cursor went on to the next one.', { timeout: 2500 });
    let s = focusedTerminal();
    if (!s || s.exited || s.closed) s = terminals().find((x) => !x.exited && !x.closed) ?? null;
    if (!s) {
      const k = parseKey(tabKey ?? store.session.active);
      const dir = k?.kind === 'disk' && !isContentPath(k.path) ? parentDir(k.path) : actions.localTerminalDir();
      const connId = isRemotePath(dir) ? remoteParts(dir).id : 'local';
      s = await actions.openTerminal(connId, isRemotePath(dir) ? remoteParts(dir).path : dir);
      if (!s || s.exited) return;
    }
    if (s.host === PANEL) {
      setTerminalShown(true);
      setActiveTerminal(s);
    }
    typeTerminalText(s, send, { enter: true });
    if (!terminalOnScreen(s)) toast(`Sent to ${terminalLabel(s)}.`, { timeout: 2000 });
    if (tabKey && text == null) requestAnimationFrame(() => (host?.focusKey(tabKey) ? null : host?.focus()));
  };
  /**
   * Float this file (0.65, ui/floatFile.js): a small window on top of the others, read only and
   * following the file, with Copy and Run on each line: to copy commands from while typing them in
   * a terminal (Tinta's or another app's). Not for a file locked with a password (its text would stay
   * there when it locks), an encrypted one this device cannot read, documents or diagrams.
   */
  actions.floatFile = async (key = store.session.active) => {
    if (!floatAvailable()) return toast(isAndroidApp() ? 'A floating file is in the desktop app.' : 'A floating window needs the desktop app, or Chrome or Edge on a computer.', { timeout: 6000 });
    const k = parseKey(key);
    if (!k || !['file', 'repo', 'disk'].includes(k.kind)) return toast('Open a file first: it is the one that floats.');
    if (locks.isLocked(key) || isLockedName(tabName(key)) || (k.kind === 'disk' && lockedDisk(k.path))) return toast('A file locked with a password does not float: its text would stay in that window after it locks.');
    if (k.kind === 'file' && store.isSealed(k.id)) return toast('Unlock the file first (it is encrypted).');
    if ((k.kind === 'disk' && store.diskTab(k.path)?.doc) || (k.kind === 'repo' && store.repoTab(k.path)?.doc)) return toast('Documents show as they look in Tinta; a floating file is for text.');
    hostRef.current?.flushAll();
    const read = () => {
      const kept = hostRef.current?.stateOf(key)?.doc;
      if (k.kind === 'file') {
        const f = store.get(k.id);
        return !f || f.deleted ? null : (kept ?? store.text(k.id));
      }
      if (k.kind === 'disk') {
        const tab = store.diskTab(k.path);
        return tab ? (kept ?? tab.text ?? '') : null;
      }
      const tab = store.repoTab(k.path);
      return tab ? (kept ?? tab.text ?? store.docText(k.path) ?? '') : null;
    };
    const first = read();
    if (first == null) return toast('That file is not open any more.');
    const name = tabName(key);
    const language = k.kind === 'file' ? (store.get(k.id)?.language ?? '') : '';
    const ok = await floatFile({
      key,
      name,
      language,
      text: String(first),
      markdown: /\.(md|markdown|mdx)$/i.test(name) || /markdown/i.test(language),
      dark: resolvedTheme(getSettings().theme) === 'dark',
      watch: (fn) => {
        let last = first;
        const check = () => {
          if (locks.isLocked(key)) return void (closeFloat(key));
          const now = read();
          if (now === last) return;
          last = now;
          fn(now == null ? null : String(now));
        };
        const offText = hostRef.current?.watchText(key, check);
        const offStore = store.subscribe(check);
        return () => (offText?.(), offStore?.());
      },
      onSend: terminalsAvailable() ? (text) => actions.sendToTerminal({ text }) : null,
      onShow: () => actions.activate(key),
      options: getSettings().floatFile ?? {},
      onOptions: (patch) => saveSettings({ floatFile: { ...(getSettings().floatFile ?? {}), ...patch } }),
    });
    if (!ok) toast('The floating window did not open. Try again from the tab’s menu.', { kind: 'error' });
  };
  /** The terminal panel on the right of the file, or under it again (setting terminalSide); shown either way. */
  actions.terminalSide = (side = getSettings().terminalSide === 'right' ? null : 'right') => {
    if (!terminalsAvailable()) return;
    saveSettings({ terminalSide: side });
    if (side === 'right' && !matchMedia('(min-width: 900px)').matches) toast('The terminal goes on the right once the window is wider (900 pixels); until then it stays under the file.', { timeout: 6000 });
    if (!terminalShown) actions.toggleTerminal();
  };
  /**
   * Two terminals side by side, or one again: the one in use and the next; with only one,
   * a second one in the same place on the right.
   */
  actions.splitTerminal = async () => {
    if (!terminalsAvailable()) return;
    // In a Terminals tab: its own two side by side.
    const host = activeTerminalsTab() ?? PANEL;
    const inPanel = host === PANEL;
    if (splitTerminals(host)) return (unsplitTerminals(null, host), inPanel && setTerminalShown(true));
    const list = terminals(host);
    if (!list.length) return inPanel ? actions.toggleTerminal() : actions.openTerminalsTab();
    if (matchMedia('(max-width: 640px)').matches) return toast('Two terminals side by side need a wider window.');
    if (inPanel) setTerminalShown(true);
    const s = activeTerminal(host);
    if (list.length > 1) return showTerminalOn(s, 'left');
    const other = await actions.openTerminal(s.connId, terminalFolder(s), { host, ...(s.connId === 'local' && s.profile ? { shell: s.profile } : {}) });
    if (other) showTerminalOn(other, 'right');
  };
  /** Rename the terminal in use (its tab shows a field): the Terminals tab's when one is open, else the panel's. */
  actions.renameTerminal = () => {
    if (!terminalsAvailable()) return;
    const host = activeTerminalsTab() ?? PANEL;
    if (!terminals(host).length) return toast('No terminal is open: Ctrl+` opens one.');
    if (host === PANEL) setTerminalShown(true);
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('terminal:rename', { detail: { host } })));
  };
  // Terminals to open again (terminalSessions.js): the last session (the terminals open when
  // the app last went away: setting `terminalLast`, read as it started) and the recent ones
  // (`terminalRecent`). The app shows how many run (the status bar) and re-renders when that changes.
  const previousTerminals = useMemo(() => cleanEntries(getSettings().terminalLast, MAX_SESSION), []);
  // The terminals open since the panel last had none (session key → where it is now): closed one
  // by one, they are all still the last session; a new start after none begins again.
  const stretch = useRef({ empty: true, map: new Map() });
  const [terminalCount, setTerminalCount] = useState(0);
  const [shellNames, setShellNames] = useState({}); // this computer's shells: id → label
  useEffect(() => {
    if (!terminalsAvailable()) return undefined;
    localShells().then((list) => setShellNames(Object.fromEntries((list ?? []).map((x) => [x.id, x.label]))));
    const placed = new Map(); // session key → where it was recorded in the recent list
    let timer = null;
    const record = () => {
      const entries = [];
      const drop = [];
      for (const t of allTerminals()) {
        const e = entryOf(t);
        if (!e) continue;
        const was = placed.get(t.key);
        if (was && JSON.stringify(was) === JSON.stringify(e)) continue;
        entries.push(e);
        if (was) drop.push(was);
        placed.set(t.key, e);
      }
      if (entries.length) saveSettings({ terminalRecent: withRecent(getSettings().terminalRecent, entries, { drop }) });
    };
    const off = onTerminals(() => {
      const list = terminals();
      const st = stretch.current;
      if (list.length && st.empty) st.map.clear();
      st.empty = !list.length;
      for (const t of list) {
        const e = entryOf(t);
        if (e) st.map.set(t.key, e);
      }
      // Moved to a Terminals tab: that tab keeps it, not the panel's last session.
      for (const t of allTerminals()) if (t.host !== PANEL) st.map.delete(t.key);
      setTerminalCount(list.length);
      clearTimeout(timer);
      timer = setTimeout(record, 1500);
    });
    // Going away (hidden, closed, reloaded, a newer tab): the terminals open now are the last session.
    const remember = () => {
      const last = lastStretch();
      if (last.length) saveSettings({ terminalLast: last });
    };
    window.addEventListener('editor:flush', remember);
    // Terminals tabs: their output and records kept too (and those of tabs closed long ago let go).
    const keepTabs = () => saveTerminalsTabs().catch(() => {});
    window.addEventListener('editor:flush', keepTabs);
    pruneTerminalOutputs().catch(() => {});
    return () => {
      off();
      clearTimeout(timer);
      window.removeEventListener('editor:flush', remember);
      window.removeEventListener('editor:flush', keepTabs);
    };
  }, []);
  // Open now: those; none: all that were open before they were closed (this run's).
  const lastStretch = () => (terminals().length ? sessionOf(terminals()) : cleanEntries([...stretch.current.map.values()], MAX_SESSION));
  const terminalPlace = (connId) => connId === 'local' || hasShell(server(connId));
  const terminalNames = { serverName: (id) => server(id)?.name ?? '', shellLabel: (id) => shellNames[id] ?? id };
  /**
   * What the terminal can open again: { running (how many are open), last (the last session's
   * terminals not open now: this run's when all were closed, else the one before the app
   * started), lastText, recent (the recent ones not open now nor in `last`), label(entry) }.
   */
  actions.terminalChoices = () => {
    const open = terminals();
    const closedNow = open.length ? [] : lastStretch();
    const lastSet = closedNow.length ? closedNow : previousTerminals;
    // Open anywhere (the panel, a Terminals tab): not offered again.
    const anywhere = allTerminals();
    const last = notOpen(lastSet, anywhere, terminalPlace);
    const recent = notOpen(getSettings().terminalRecent, [...anywhere, ...last], terminalPlace).slice(0, 6);
    return { running: open.length, last, lastText: last.length ? sessionSummary(last, terminalNames) : '', recent, label: (e) => entryLabel(e, terminalNames) };
  };
  /** Opens terminals again where they were (their shell and name too), the first one in use. */
  actions.reopenTerminals = async (entries) => {
    if (!terminalsAvailable() || !entries?.length) return;
    setTerminalShown(true);
    let first = null;
    for (const e of entries) {
      const s = await actions.openTerminal(e.connId, e.cwd, { ...(e.shell ? { shell: e.shell } : {}), ...(e.keep ? { keep: e.keep } : {}) });
      if (s && e.name) renameTerminal(s, e.name);
      first ??= s;
    }
    if (first) {
      setActiveTerminal(first);
      requestAnimationFrame(() => focusTerminal(first));
    }
  };
  /** The command "Reopen the last terminal session". */
  actions.reopenLastTerminals = () => {
    if (!terminalsAvailable()) return toast('Terminals work in the desktop app.', { kind: 'error' });
    const { last } = actions.terminalChoices();
    if (!last.length) return toast(terminals().length ? 'The last session’s terminals are open already.' : 'No terminal session to reopen yet: Ctrl+` opens one.');
    return actions.reopenTerminals(last);
  };
  /** Shows the terminal panel with what runs in it (none: one where you are, as Ctrl+`). */
  actions.showTerminals = () => {
    if (!terminalsAvailable()) return;
    if (!terminals().length) return actions.toggleTerminal();
    setTerminalShown(true);
    requestAnimationFrame(() => focusTerminal(activeTerminal()));
  };
  /** A folder: a terminal there in the editor (on a server, or this computer). */
  actions.terminalHere = (dir) => (isRemotePath(dir) ? actions.openTerminal(remoteParts(dir).id, remoteParts(dir).path) : actions.openTerminal('local', dir));
  /** A folder on this computer in the system's own terminal app. */
  actions.systemTerminalHere = (dir) => window.desktop?.folders?.terminal(dir).catch((err) => toast(ipcMessage(err), { kind: 'error' }));

  /** The keys back to what the main pane shows: a Terminals tab's terminal in use, else the text. */
  const focusMain = () => {
    const tab = activeTerminalsTab();
    if (tab) focusTerminal(activeTerminal(tab));
    else hostRef.current?.focus();
  };
  // ---- Terminals tabs (0.54; terminalsTabs.js, ui/terminalsTab.js): terminals full size in a tab
  // of their own (a comparison tab of mode 'terminals'), each a session brought back as it was ----
  /** The Terminals tab open now (its id), else null. */
  const activeTerminalsTab = () => {
    const k = parseKey(store.session.active);
    return k?.kind === 'compare' && isTerminalsRecord(store.compare(k.id)) ? k.id : null;
  };
  // The Terminals tab shown last (Ctrl+Shift+` goes back to it).
  const lastTerminalsTab = useRef(null);
  if (activeTerminalsTab()) lastTerminalsTab.current = activeTerminalsTab();
  /** Where a new terminal opens when none is named: the open server file's server, else this computer's folder. */
  const terminalWhere = () => {
    const folder = getSettings().sidebarMode === 'folders' ? getSettings().folder : '';
    const k = parseKey(store.session.active);
    const near = k?.kind === 'disk' ? (isRemotePath(k.path) ? parentDir(k.path) : '') : isRemotePath(folder) ? folder : '';
    if (near && hasShell(server(remoteParts(near).id))) return { connId: remoteParts(near).id, cwd: remoteParts(near).path };
    return { connId: 'local', cwd: actions.localTerminalDir() };
  };
  /**
   * A new Terminals tab: with `move` (a terminal), that one taken there with its shell running;
   * else one terminal where you are (`where`: { connId, cwd, shell }). Returns its id.
   */
  actions.openTerminalsTab = async ({ move = null, where = null, name = '' } = {}) => {
    if (!terminalsAvailable()) return toast('Terminals work in the desktop and Android apps.', { kind: 'error' });
    const taken = openTerminalsTabs().map((t) => t.record.name);
    const key = store.openCompare({ mode: 'terminals', name: name || terminalsTabName(taken), terminals: [], layout: null, runAgain: false });
    const id = parseKey(key).id;
    await startTerminalsTab(id, await restoreOpts());
    if (move) moveTerminalTo(move, id);
    else {
      const w = where ?? terminalWhere();
      await actions.openTerminal(w.connId, w.cwd, { host: id, ...(w.shell ? { shell: w.shell } : {}) });
    }
    return id;
  };
  /**
   * Ctrl+Shift+`: in a Terminals tab, one more terminal there (where the one in use is); else the
   * Terminals tab shown last (one open), else a new one.
   */
  actions.terminalsTab = () => {
    if (!terminalsAvailable()) return toast('Terminals work in the desktop and Android apps.', { kind: 'error' });
    const here = activeTerminalsTab();
    if (here) {
      const s = activeTerminal(here);
      return actions.openTerminal(s?.connId ?? 'local', s ? terminalFolder(s) : actions.localTerminalDir(), { host: here, ...(s?.connId === 'local' && s.profile ? { shell: s.profile } : {}) });
    }
    const open = openTerminalsTabs();
    const back = open.find((t) => t.id === lastTerminalsTab.current) ?? open.at(-1);
    if (back) return store.open(`c:${back.id}`);
    return actions.openTerminalsTab();
  };
  // The servers set up here, read before a tab's terminals come back (as the app starts they may
  // not be yet): a server's terminal is let go only when the list says it is gone, never because
  // the list could not be read.
  const serversRead = useRef(null);
  const readServers = () => (serversRead.current ??= window.desktop?.remote ? refreshServers().then(() => true, () => false) : Promise.resolve(true));
  const restoreOpts = async () => {
    const known = await readServers();
    return { open: actions.openTerminal, hasPlace: (connId) => connId === 'local' || !known || terminalPlace(connId) };
  };
  const toldGone = useRef(new Set());
  /** A Terminals tab's terminals started (it shows for the first time in this run): as its record says. */
  actions.startTerminalsTab = async (id) =>
    startTerminalsTab(id, {
      ...(terminalsTabStarted(id) ? { open: actions.openTerminal } : await restoreOpts()),
      note: (output) => {
        const day = (t) => new Date(t).toDateString();
        const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const kept = output.at && day(output.at) !== day(Date.now()) ? ` · from ${new Date(output.at).toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time(output.at)}` : '';
        return `— Restored ${time(Date.now())}${kept} —`;
      },
    }).then((plan) => {
      if (plan?.gone?.length && !toldGone.current.has(id) && toldGone.current.add(id)) toast(`${plan.gone.length === 1 ? 'A terminal was' : `${plan.gone.length} terminals were`} not opened again: ${plan.gone.length === 1 ? 'its server is' : 'their servers are'} not set up here any more.`, { timeout: 8000 });
      return plan;
    });
  actions.terminalsTabStarted = terminalsTabStarted;
  /** Settings: keeping Terminals tabs' output turned off, so what was kept goes. */
  actions.dropTerminalOutputs = () => dropTerminalOutputs().catch(() => {});
  /** "Run it again": the login a terminal brought back was running, typed into it. */
  actions.runTerminalOffer = (s) => {
    runOffer(s);
    focusTerminal(s);
  };
  /**
   * "Save as a server connection…" for a login typed into a shell (ssh user@host -p port): a host
   * of ~/.ssh/config is set up from there (its keys and jump host too), else the server dialog
   * starts with what the line says. Once saved, its terminal can open in the same tab (kept in tmux there).
   */
  actions.saveLoginAsServer = async (s, offer, { then = null } = {}) => {
    const draft = serverDraftOf(offer);
    if (!draft) return toast('That line does not say a server to connect to.');
    const host = s?.host ?? PANEL;
    // `then`: what waited for it (a path clicked in that login's output opens there).
    const opened = (conn) =>
      then ? then(conn) : toast(`${conn.name} is one of your servers now: its files in Folders, its terminals kept on it (tmux).`, {
        timeout: 12000,
        action: { label: 'Open its terminal here', run: () => actions.openTerminal(conn.id, '', { host }) },
      });
    if (window.desktop?.remote?.sshConfig && !isAndroidApp()) {
      const config = await window.desktop.remote.sshConfig().catch(() => null);
      const alias = config?.hosts?.find((h) => h.alias === offer.host && (!offer.user || offer.user === h.user) && (!offer.port || offer.port === h.port));
      if (alias && confirm(`${offer.host} is a host of your SSH config (${alias.user ? `${alias.user}@` : ''}${alias.host}:${alias.port}). Set it up from there, with its keys${alias.proxyJump ? ' and its jump host' : ''}?`)) {
        try {
          await window.desktop.remote.importSsh([alias.alias]);
          await refreshServers();
          const conn = servers().find((c) => c.protocol === 'sftp' && c.host.toLowerCase() === alias.host.toLowerCase() && c.port === alias.port && c.user === alias.user);
          return conn ? opened(conn) : toast(`${alias.alias} is set up: open it from Folders.`);
        } catch (err) {
          return toast(ipcMessage(err), { kind: 'error' });
        }
      }
    }
    if (draft.jumpNote) toast(`It went through ${draft.jumpNote}: set that one up as a server too, then pick it as this one’s jump host.`, { timeout: 10000 });
    const { jumpNote, ...conn } = draft;
    actions.editServer(conn, { onSaved: (saved) => opened(saved) });
  };
  /** The sessions saved by name (settings terminalSessions). */
  actions.savedTerminalSessions = () => cleanSavedSessions(getSettings().terminalSessions);
  actions.terminalSessionText = (saved) => sessionSummary(saved.terminals, terminalNames);
  actions.terminalEntryLabel = (entry) => entryLabel(entry, terminalNames);
  /** A saved session opened: a Terminals tab with its terminals (where they were, logins offered again). */
  actions.openSavedTerminalSession = (savedId) => {
    if (!terminalsAvailable()) return toast('Terminals work in the desktop and Android apps.', { kind: 'error' });
    const saved = actions.savedTerminalSessions().find((x) => x.id === savedId);
    if (!saved) return toast('That saved session is gone.');
    const record = recordOfSaved(saved, { newId: () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` });
    store.openCompare(record);
  };
  /**
   * A terminal on a server over SSH (the + menus, the keys row's Server…, the phone's shell that
   * has no ssh): `login` (sshCommand.js) a server named already, saved as a connection (or the
   * one saved for it), else a new connection's dialog; its terminal opens in `host`.
   */
  actions.connectTerminalServer = (s = null, login = null, { host = s?.host ?? activeTerminalsTab() ?? PANEL } = {}) => {
    const open = (conn) => actions.openTerminal(conn.id, '', { host });
    if (login) {
      const port = login.port ?? 22;
      const saved = servers().find((c) => c.protocol === 'sftp' && c.host?.toLowerCase() === login.host.toLowerCase() && (c.port ?? 22) === port && (!login.user || c.user === login.user));
      return saved ? open(saved) : actions.saveLoginAsServer(s, login, { then: open });
    }
    actions.editServer({}, { onSaved: open });
  };
  /** The keys row's Keyboard: the phone's keyboard down, or up for the terminal. */
  actions.terminalKeyboard = (s) => {
    const field = s?.el?.querySelector('textarea');
    if (!field) return;
    if (keyboardUp.current && document.activeElement === field) return field.blur();
    field.blur();
    setTimeout(() => field.focus(), 0);
  };
  /** Saved terminal commands (the keys row's Commands): the dialog, `text` to start a new one with. */
  actions.terminalCommands = ({ text = '' } = {}) => setDialog({ type: 'terminalCommands', text });
  actions.saveTerminalSession = (id = activeTerminalsTab()) => (id ? setDialog({ type: 'saveTerminalSession', id }) : toast('Open a Terminals tab first (Ctrl+Shift+`): its terminals are what is saved.'));
  actions.showSavedTerminalSessions = () => setDialog({ type: 'terminalSessions' });
  /** All of a Terminals tab's terminals into the panel, their shells running. */
  actions.moveTerminalsToPanel = (id) => {
    for (const t of terminals(id)) moveTerminalTo(t, PANEL);
    setTerminalShown(true);
  };
  /** Where a terminal can go, its shell running: a new Terminals tab, one open, the panel. */
  actions.terminalMoveItems = (s) => {
    const others = openTerminalsTabs().filter((t) => t.id !== s.host);
    return [
      { separator: true },
      s.host !== PANEL && { label: 'Move to the panel', icon: 'arrowDown', hint: 'Its shell keeps running', run: () => (moveTerminalTo(s, PANEL), setTerminalShown(true)) },
      { label: s.host === PANEL ? 'Move to a Terminals tab' : 'Move to a new Terminals tab', icon: 'terminal', hint: 'Its shell keeps running', run: () => actions.openTerminalsTab({ move: s }) },
      ...others.map((t) => ({ key: `to-${t.id}`, label: `Move to “${t.record.name || 'Terminals'}”`, icon: 'arrowRight', run: () => (terminalsTabStarted(t.id) ? moveTerminalTo(s, t.id) : actions.startTerminalsTab(t.id).then(() => moveTerminalTo(s, t.id)), store.open(`c:${t.id}`)) })),
    ];
  };
  /** The command "Move the terminal": the one typed in last, to a Terminals tab (or back to the panel). */
  actions.moveTerminal = () => {
    const s = focusedTerminal();
    if (!s) return toast('No terminal is open: Ctrl+` opens one.');
    if (s.host === PANEL) return actions.openTerminalsTab({ move: s });
    moveTerminalTo(s, PANEL);
    setTerminalShown(true);
  };
  /** The status bar's Terminal, right-clicked: Terminals tabs, saved sessions, the last session. */
  actions.terminalMenu = (at) => {
    const { last, lastText } = actions.terminalChoices();
    setTerminalMenu({
      at,
      items: [
        { label: 'Open a Terminals tab', icon: 'terminal', hint: 'Full size; it comes back as it was (Ctrl+Shift+`)', run: () => actions.openTerminalsTab() },
        ...openTerminalsTabs().map((t) => ({ key: `tab-${t.id}`, label: `Show “${t.record.name || 'Terminals'}”`, icon: 'arrowRight', run: () => store.open(`c:${t.id}`) })),
        { separator: true },
        ...savedSessionItems(actions),
        { label: 'Saved sessions…', icon: 'list', run: () => actions.showSavedTerminalSessions() },
        { separator: true },
        { label: terminalShown ? 'Hide the terminal panel' : 'The terminal panel', icon: 'terminal', hint: 'Ctrl+`', run: () => actions.toggleTerminal() },
        last.length > 0 && { label: 'Reopen the last session', icon: 'history', hint: lastText, run: () => actions.reopenTerminals(last) },
      ],
    });
  };
  const [terminalMenu, setTerminalMenu] = useState(null); // { at, items }
  useEffect(() => {
    // The app's keys that pass a terminal's shell by: switching tabs, the Terminals tab's key, the palette.
    const passing = new Set(['terminals-tab', 'next-tab', 'prev-tab', 'command-palette', 'text-larger', 'text-smaller', 'text-reset']);
    setKeyHandler((e) => {
      const id = commandOfEvent(e, { accept: (x) => passing.has(x) });
      if (!id) return false;
      actions.command(id);
      return true;
    });
  }, []);

  /**
   * "file:line" clicked in a terminal or Ctrl+clicked in the text: opens the file there.
   * `base` is the folder relative paths start from (a remote:// one on servers).
   */
  actions.openRef = async (ref, base = '') => {
    let target = null;
    if (isRemotePath(base)) {
      const { id, path } = remoteParts(base);
      target = ref.path.startsWith('/') ? toRemoteUri(id, ref.path) : resolveRef(ref.path, toRemoteUri(id, path));
    } else target = resolveRef(ref.path, base);
    if (!target) return toast(`Where is ${ref.path}? Open it from Folders, or give the full path.`);
    await actions.openDiskPath(target, { line: ref.line, column: ref.column });
  };
  useEffect(() => {
    setToggleHandler(() => actions.toggleTerminal());
    // From the folder the shell says it is in now (after a cd), else the one it opened in.
    setRefHandler((ref, s) => actions.openRef(ref, s.connId === 'local' ? terminalFolder(s) : toRemoteUri(s.connId, terminalFolder(s) || '/')));
    // Paths (and "file:line") clicked: where they are, on a server or here, their folder in Folders.
    setPathHandler((found, s, ctx) => actions.openTerminalPath(found, s, ctx));
  }, []);

  /**
   * F5: runs the open file in a terminal, in its folder (on this computer, or on its server
   * over SSH), saved first. The command comes from its type (runFile.js), or Settings.
   */
  actions.runFile = async ({ key, admin = false } = {}) => {
    if (!terminalsAvailable()) return toast('Running files works in the desktop app.', { kind: 'error' });
    const k = parseKey(typeof key === 'string' ? key : store.session.active);
    if (k?.kind !== 'disk') return toast('Run works on files in a folder, on this computer or on a server: open one from Folders (or save this one there).');
    if (lockedDisk(k.path)) return toast('A file locked with a password is not run: what is on disk is its ciphertext.');
    const remote = isRemotePath(k.path);
    const conn = remote ? server(remoteParts(k.path).id) : null;
    if (remote && !hasShell(conn)) return toast(`${conn?.name ?? 'That server'} has no terminal: running files needs SSH (SFTP).`, { kind: 'error' });
    const path = remote ? remoteParts(k.path).path : k.path;
    const file = { path, dir: parentDir(path), name: path.split(/[\\/]/).pop() };
    const web = remote ? null : webRun(k.path, file.name);
    if (web?.opens) return actions.openInBrowser(web.page);
    const platform = remote ? 'linux' : (window.desktop.platform ?? 'linux');
    // The project's settings (.tracker-editor.json): its command for this type over Settings', its variables.
    const { info: project, left } = await projectFiles.forRun(k.path, { ext: typeOf(file.name) });
    const custom = withProjectRun(parseRunCommands(getSettings().runCommands), project);
    // Quoted for the shell the terminal runs (PowerShell, cmd, Git Bash, WSL…), known once it does.
    const commandFor = (kind) => runCommandFor(file, { platform, kind, custom });
    if (!commandFor(platform === 'win32' ? 'powershell' : 'posix')) return left.includes('run') ? projectLeftOut(project, left) : toast(`No run command for ${file.name}. Add one for its type in Settings → Editor → Run commands.`);
    // As administrator: the command after sudo (gsudo, doas), in a terminal of its own; asked for here.
    let prefix = '';
    if (admin) {
      if (remote && (conn?.system === 'windows' || ['docker', 'wsl'].includes(conn?.protocol))) return toast('Running as administrator on that server is not offered: open a terminal there and use its own way.');
      const info = remote ? { how: 'sudo' } : await window.desktop?.terminal?.admin?.(getSettings().terminalShell ?? '').catch(() => null);
      prefix = { 'sudo-windows': 'sudo', gsudo: 'gsudo', sudo: 'sudo', doas: 'doas' }[info?.how] ?? '';
      if (!prefix) {
        return toast(
          info?.how === 'window'
            ? 'To run it as administrator in Tinta, turn on sudo (Windows Settings → System → For developers → Enable sudo, Inline) or install gsudo. Or open a terminal as administrator (+ in the terminal).'
            : 'Neither sudo nor doas is installed here.',
          { timeout: 12000 },
        );
      }
    }
    hostRef.current?.flushAll(); // what was typed a moment ago counts
    if (store.diskTab(k.path)?.dirty && (await actions.saveDisk(k.path)) !== 'saved') return;
    setTerminalShown(true);
    const commandAs = (kind) => {
      const command = commandFor(kind) ?? commandFor(platform === 'win32' ? 'powershell' : 'posix');
      return prefix ? `${prefix} ${command}` : command;
    };
    try {
      await runInTerminal(remote ? conn.id : 'local', { cwd: file.dir, ...(admin ? { task: 'admin', label: 'Administrator' } : {}), line: (kind) => runLine({ command: commandAs(kind), dir: file.dir, kind, env: project?.settings.env }) });
      projectLeftOut(project, left);
    } catch (err) {
      toast(ipcMessage(err), { kind: 'error', timeout: 8000 });
    }
  };
  /** A run that left out what a project's settings not trusted would have changed: said once per file as it is. */
  const toldLeftOut = useRef(new Set());
  const projectLeftOut = (project, left) => {
    const said = `${project?.path}|${left.join()}`;
    if (!left?.length || toldLeftOut.current.has(said)) return;
    toldLeftOut.current.add(said);
    const what = [left.includes('run') && 'its run command', left.includes('task') && 'its task', left.includes('env') && 'its variables'].filter(Boolean).join(' and ');
    toast(`This project’s settings are not trusted, so ${what} ${left.length > 1 ? 'were' : 'was'} left out.`, { timeout: 9000, action: { label: 'Trust…', run: () => actions.trustProject(project.path) } });
  };
  useEffect(() => retheme(), [settings.theme]);
  useEffect(() => applyTerminalFont(), [settings.terminalFontSize]);

  // ---- HTML projects: Run opens the page in the browser, served on 127.0.0.1 (previewServer.cjs) ----
  const webPages = useRef(new Map()); // path → { page, at }: the index.html a stylesheet or script belongs to
  const [, setWebTick] = useState(0);
  /** The page of a stylesheet or a script (null while asked, or none): asked again after 30 s. */
  const pageOfFile = (path) => {
    const known = webPages.current.get(path);
    if (known && Date.now() - known.at < 30000) return known.page;
    webPages.current.set(path, { page: known?.page ?? null, at: Date.now() });
    window.desktop.preview.page(path).then(
      (page) => page !== (known?.page ?? null) && (webPages.current.set(path, { page, at: Date.now() }), setWebTick((t) => t + 1)),
      () => {},
    );
    return known?.page ?? null;
  };
  /** What Run opens in the browser for a file here: a page itself, or the page of a stylesheet (▶) or a script (▾); null: none. */
  const webRun = (path, name) => {
    if (/\.x?html?$/i.test(name)) return { kind: 'html', page: path, opens: true };
    const kind = !window.desktop?.preview ? null : /\.css$/i.test(name) ? 'css' : /\.m?js$/i.test(name) ? 'js' : null;
    const page = kind && pageOfFile(path);
    return page ? { kind, page, opens: kind === 'css' } : null;
  };
  /** Run for a page: saved, then served from this computer and opened in the browser, which reloads it as files change. */
  actions.openInBrowser = async (page = parseKey(store.session.active)?.path) => {
    const k = parseKey(store.session.active);
    hostRef.current?.flushAll();
    if (k?.kind === 'disk' && store.diskTab(k.path)?.dirty && (await actions.saveDisk(k.path)) !== 'saved') return;
    if (!window.desktop?.preview) return actions.openAsFile(page);
    try {
      await window.desktop.preview.open(page);
    } catch (err) {
      toast(ipcMessage(err), { kind: 'error' });
    }
  };
  /** The page as a file (file://) with its own program, as before 0.46: scripts that fetch files may not work there. */
  actions.openAsFile = (page = parseKey(store.session.active)?.path) => window.desktop.folders.openExternal(page).catch((err) => toast(ipcMessage(err), { kind: 'error' }));
  /**
   * The HTML preview's Run scripts for a tab: { on, serve, why, toggle } (`serve`: { path } for a
   * file here, served from its folder; { key } for the rest, as one page); hidden in the Android app.
   */
  actions.previewRun = (key) => {
    if (isAndroidApp()) return null;
    const k = parseKey(key);
    // An encrypted or locked file's text never goes to the preview server (the main process).
    const encrypted = isPrivateKey(key);
    const serve = !window.desktop?.preview || encrypted ? null : k?.kind === 'disk' && !isRemotePath(k.path) ? { path: k.path } : { key };
    const chosen = getSettings().previewScripts ?? [];
    return {
      on: Boolean(serve) && chosen.includes(key),
      serve,
      why: window.desktop?.preview ? `${locks.isLocked(key) ? 'A file locked with a password' : 'An encrypted file'} does not run its scripts here.` : 'Scripts run in the desktop app, which serves the page from your computer. Here they stay off.',
      // Remembered per file (the last 300).
      toggle: () => saveSettings({ previewScripts: chosen.includes(key) ? chosen.filter((x) => x !== key) : [...chosen, key].slice(-300) }),
    };
  };
  /** The command: Run scripts on or off for the open HTML file (its preview opens). */
  actions.previewScripts = () => {
    const run = previewType === 'html' ? actions.previewRun(activeKey) : null;
    if (!run?.serve) return toast(run ? run.why : 'Run scripts is for HTML files: open one first.');
    if (!showPreview) actions.togglePreview();
    run.toggle();
  };

  // ---- Running tests: Ctrl+F5 the test at the cursor, Ctrl+Shift+F5 the file's, ▶ next to a test ----
  const testsBridge = () => (terminalsAvailable() && window.desktop?.terminal?.testProject ? window.desktop.terminal : null);
  const testDirs = useRef(new Map()); // path → { dirs, at }: the project's files, read again after 30 s
  const testStatesBy = useRef(new Map()); // tab key → Map(test name → state): how each test last went
  const lastTestRun = useRef(null); // what Run again runs
  /** The tab's test file: its framework, where it runs, its tests; null when it is not one. */
  const testContext = async (key, { fresh = false } = {}) => {
    const k = parseKey(key);
    const bridge = testsBridge();
    if (!bridge || k?.kind !== 'disk' || isContentPath(k.path) || store.diskTab(k.path)?.doc || lockedDisk(k.path)) return null;
    const name = k.path.split(/[\\/]/).pop();
    if (!testLanguage(name)) return null;
    const text = hostRef.current?.stateOf(key)?.doc.toString() ?? store.diskTab(k.path)?.text ?? '';
    if (!looksLikeTestFile(name, text)) return null;
    const remote = isRemotePath(k.path);
    if (remote && !hasShell(server(remoteParts(k.path).id))) return null;
    let known = testDirs.current.get(k.path);
    if (fresh || !known || Date.now() - known.at > 30_000) {
      known = { dirs: await bridge.testProject(k.path).catch(() => []), at: Date.now() };
      testDirs.current.set(k.path, known);
    }
    const setup = detectFramework({ name, text, dirs: known.dirs, prefer: (await projectFiles.get(k.path))?.settings.tests });
    if (!setup) return null;
    const plain = (p) => (remote && isRemotePath(p) ? remoteParts(p).path : p);
    return { key, path: k.path, name, remote, connId: remote ? remoteParts(k.path).id : 'local', file: plain(k.path), setup: { ...setup, root: plain(setup.root) }, tests: testsInFile(text, setup.framework) };
  };
  /** The marks next to a test file's line numbers: each test's last state, and the failures given. */
  const showTestMarks = (ctx, failures = [], running = []) => {
    const byName = testStatesBy.current.get(ctx.key) ?? new Map();
    const states = new Map(ctx.tests.filter((t) => byName.has(t.name)).map((t) => [t.line, byName.get(t.name)]));
    for (const t of running) states.set(t.line, 'running');
    hostRef.current?.setTestInfo(ctx.key, ctx.tests.length ? { tests: ctx.tests, states, failures } : null);
  };
  /** The marks again (a test file opened or saved): tests added or moved; failures stay where the edits took them. */
  actions.refreshTests = async (key = store.session.active) => {
    const ctx = await testContext(key).catch(() => null);
    if (!ctx) return hostRef.current?.setTestInfo(key, null);
    showTestMarks(ctx, hostRef.current?.testFailures(key) ?? []);
  };
  useEffect(() => {
    if (activeKey && !hostRef.current?.hasTests(activeKey)) setTimeout(() => actions.refreshTests(activeKey), 0);
  }, [activeKey]);
  /**
   * Runs tests in the "Tests" terminal: `scope` 'cursor' (the test or suite at the cursor, else
   * the file's), 'file', 'test' (a mark's `test`), 'name' (a result's, from the panel) or 'again'.
   * Then reads what came of it (the framework's report, else its output), marks each test,
   * puts the failures at their lines and fills the Tests panel.
   */
  actions.runTests = async ({ scope = 'cursor', key = null, test = null, name = null, chain = null } = {}) => {
    const bridge = testsBridge();
    if (!bridge) return toast('Running tests works in the desktop app.', { kind: 'error' });
    if (scope === 'again') {
      if (!lastTestRun.current) return toast('No tests have run yet: Ctrl+F5 runs the test at the cursor, Ctrl+Shift+F5 the whole file.');
      return actions.runTests(lastTestRun.current);
    }
    if (testRun?.status === 'running') return toast('Tests are running: wait for them to end (or stop them in the Tests terminal).');
    key = key ?? store.session.active;
    const ctx = await testContext(key, { fresh: true });
    if (!ctx) {
      const k = parseKey(key);
      if (k?.kind !== 'disk' || isContentPath(k.path)) return toast('Tests run for files in a folder, on this computer or on an SSH server: open the test file from Folders.');
      return toast(`${k.path.split(/[\\/]/).pop()} does not look like a test file (x.test.js, test_x.py, x_test.go, lib.rs with #[test], XTest.php, XTests.cs…).`);
    }
    const bare = (n) => String(n ?? '').replace(/\[.*\]$/, '').replace(/ with data set .*$/, '').replace(/\(.*\)$/, '').split(' > ').pop();
    let target = null;
    if (scope === 'test' && test) target = ctx.tests.find((t) => t.line === test.line && t.title === test.title) ?? ctx.tests.find((t) => t.title === test.title && t.kind === test.kind) ?? null;
    else if (scope === 'name') target = ctx.tests.find((t) => t.kind === 'test' && t.title === bare(name) && (!chain?.length || t.chain.join(' ') === chain.join(' '))) ?? ctx.tests.find((t) => t.kind === 'test' && t.title === bare(name)) ?? null;
    else if (scope === 'cursor') {
      const state = hostRef.current?.stateOf(key);
      const line = state ? state.doc.lineAt(state.selection.main.head).number : 0;
      target = testAt(ctx.tests, line);
      if (!target) toast(`No test at the cursor: running all of ${ctx.name}’s tests.`, { timeout: 3000 });
    }
    if ((scope === 'test' || scope === 'name') && !target) return toast('That test is not in the file any more.');
    hostRef.current?.flushAll();
    if (store.diskTab(ctx.path)?.dirty && (await actions.saveDisk(ctx.path)) !== 'saved') return;
    lastTestRun.current = target ? { scope: 'test', key, test: { line: target.line, title: target.title, kind: target.kind } } : { scope: 'file', key };
    const fw = ctx.setup.framework;
    const ext = reportExt(fw);
    const prep = ext ? await bridge.testPrepare(ctx.path, ext).catch(() => null) : null;
    const platform = ctx.remote ? 'linux' : (window.desktop.platform ?? 'linux');
    const { info: project, left } = await projectFiles.forRun(ctx.path);
    projectLeftOut(project, left);
    // The line for the terminal's shell (known once it runs): its names quoted for it, WSL's paths its own.
    const command = (kind) => {
      const wsl = kind === 'wsl';
      const c = testCommand(ctx.setup, { file: ctx.file, target, report: prep ? (wsl ? wslPath(prep.report) : prep.report) : '', windows: platform === 'win32' && !wsl, tests: ctx.tests });
      const word = (a) => (/^[\w.:@/+=,-]+$/.test(a) ? a : quoteFor(wsl ? 'posix' : kind, a));
      return { line: runLine({ command: [c.program, ...c.args.map(word)].join(' '), dir: c.cwd, kind, env: project?.settings.env }), report: c.report, cwd: c.cwd };
    };
    const first = command(platform === 'win32' ? 'powershell' : 'posix');
    const ran = target ? (target.kind === 'suite' ? ctx.tests.filter((t) => t.line >= target.line && t.end <= target.end) : [target]) : ctx.tests;
    const label = target ? `${target.kind === 'suite' ? 'Suite: ' : ''}${target.name}` : `${ctx.name}: all its tests`;
    showTestMarks(ctx, [], ran);
    setTestRun({ key, path: ctx.path, framework: fw, label, status: 'running', results: null });
    setTerminalShown(true);
    let end = null;
    try {
      const { done } = await runAndWait(ctx.connId, { cwd: first.cwd, line: (kind) => command(kind).line, label: 'Tests', task: 'tests' });
      // The keys stay with the file (the terminal shows the run; Ctrl+F5 again works from the text).
      setTimeout(() => store.session.active === key && hostRef.current?.focus(), 120);
      end = await done;
    } catch (err) {
      setTestRun((r) => ({ ...r, status: 'done', results: { tests: [], passed: 0, failed: 0, skipped: 0 }, error: ipcMessage(err) }));
      return actions.refreshTests(key);
    }
    if (!end) {
      setTestRun((r) => ({ ...r, status: 'stopped' }));
      return showTestMarks(ctx, hostRef.current?.testFailures(key) ?? []);
    }
    let results = null;
    const report = prep ? await bridge.testReport(prep.id).catch(() => null) : null;
    if (report && first.report) {
      try {
        results = parseReport(first.report, report);
      } catch {
        // a report cut short: what it printed instead
      }
    }
    if (!results?.tests.length) results = parseOutput(fw, end.output);
    // The file as it is now (it may have changed while the tests ran).
    const now = (await testContext(key)) ?? ctx;
    placeFailures(results, { file: now.file, root: now.setup.root, tests: now.tests });
    // Only what ran changes (frameworks report the tests a filter left out as skipped); a suite
    // follows its tests.
    const byName = new Map(testStatesBy.current.get(key) ?? []);
    const ranNames = new Set(ran.filter((t) => t.kind === 'test').map((t) => t.name));
    const fresh = testStates(now.tests, results);
    for (const t of now.tests) {
      if (t.kind !== 'test' || !ranNames.has(t.name)) continue;
      if (fresh.has(t.line)) byName.set(t.name, fresh.get(t.line));
      else byName.delete(t.name);
    }
    for (const suite of now.tests.filter((t) => t.kind === 'suite')) {
      const inside = now.tests.filter((t) => t.kind === 'test' && t.line > suite.line && t.end <= suite.end).map((t) => byName.get(t.name)).filter(Boolean);
      if (inside.length) byName.set(suite.name, inside.includes('failed') ? 'failed' : inside.includes('passed') ? 'passed' : 'skipped');
      else byName.delete(suite.name);
    }
    testStatesBy.current.set(key, byName);
    const failures = results.tests
      .filter((t) => t.status === 'failed' && t.at)
      .map((t) => ({ line: t.at.line, column: t.at.column, message: `${[...(t.chain ?? []), t.name].join(' › ')} failed: ${firstMessageLine(t.message)}`, source: FRAMEWORKS[fw].label }));
    showTestMarks(now, failures);
    setTestRun({ key, path: ctx.path, framework: fw, label, status: 'done', results, code: end.code, output: results.tests.length ? '' : String(end.output).slice(-4000) });
    if (results.failed) setPanel('tests');
    toast(results.tests.length ? `${results.failed ? '✗' : '✓'} ${summaryText(results)}` : 'No test results: see the Tests terminal', { kind: results.failed || !results.tests.length ? 'error' : 'info', timeout: 6000, action: { label: 'Tests', run: () => setPanel('tests') } });
  };
  /** A failure's place in its test file. */
  actions.openTestPlace = (run, at) => actions.openDiskPath(run.path, { line: at.line, column: at.column ?? 1 });
  /** The model explains a failed test (the file open at the failure, the message with it). */
  actions.explainTestFailure = async (run, t) => {
    if (store.session.active !== run.key) await actions.openDiskPath(run.path, { line: t.at.line, column: t.at.column ?? 1 });
    actions.explainProblem({ line: t.at.line, column: t.at.column ?? 1, message: `The test "${[...(t.chain ?? []), t.name].join(' › ')}" failed: ${String(t.message ?? '').slice(0, 3000)}` }, run.key);
  };
  // ---- Debugging (Alt+F5 the file, Ctrl+Alt+F5 the test at the cursor, F9 a breakpoint) ----
  // The debugger (dap.js) speaks to the adapters the main process runs (dap.cjs); breakpoints
  // live in the settings by path and, while a tab is open, in its gutter (debugGutter.js),
  // which moves them with edits: the gutter's list is the one that counts then.
  const debugAvailable = () => Boolean(window.desktop?.dap) && isDesktopApp();
  const lastDebug = useRef(null); // { key, test }: what Restart and "It is installed" debug again
  const pausedAt = useRef(null); // { key, line }: the paused line shown
  const movedTimers = useRef(new Map()); // key → timer: breakpoints moved by edits, saved a moment later
  const breakpointShown = useRef(new Map()); // key → what the gutter was given last (marks and their verified state)
  /** Can this tab's file be debugged (a Python, JavaScript or TypeScript file on this computer)? */
  const debuggableKey = (key) => {
    const k = parseKey(key);
    return debugAvailable() && k?.kind === 'disk' && !isRemotePath(k.path) && !isContentPath(k.path) && !store.diskTab(k.path)?.doc && Boolean(debugAdapterFor(k.path));
  };
  const savedBreakpoints = (path) => cleanBreakpoints(getSettings().breakpoints)[path] ?? [];
  /** A tab's breakpoints now: its gutter's (moved by edits) when it has one, else the settings'. */
  const breakpointsNow = (key) => hostRef.current?.breakpointsOf(key) ?? savedBreakpoints(parseKey(key).path);
  /** The gutter shows `list` (with what the adapters said of each, while a run goes on). */
  const showBreakpoints = (key, list) => {
    const states = debugRef.current?.breakpointStates(parseKey(key).path);
    const marks = list.map((b) => (states?.has(b.line) ? { ...b, verified: states.get(b.line).verified } : b));
    const sig = JSON.stringify(marks);
    if (breakpointShown.current.get(key) === sig && hostRef.current?.breakpointsOf(key)) return;
    breakpointShown.current.set(key, sig);
    hostRef.current?.setBreakpoints(key, marks);
  };
  /** A tab shown: its gutter (or none, for files that cannot be debugged) and the paused line. */
  actions.applyBreakpoints = (key) => {
    if (!key || !hostRef.current) return;
    if (!debuggableKey(key)) {
      breakpointShown.current.delete(key);
      return hostRef.current.setBreakpoints(key, null);
    }
    showBreakpoints(key, breakpointsNow(key));
    if (pausedAt.current?.key === key) hostRef.current.setPausedLine(key, pausedAt.current.line);
  };
  /** The open tabs' breakpoints (where edits took them) into the settings. */
  actions.syncBreakpoints = () => {
    let all = getSettings().breakpoints ?? {};
    let changed = false;
    for (const key of store.session.open ?? []) {
      const list = parseKey(key)?.kind === 'disk' ? hostRef.current?.breakpointsOf(key) : null;
      if (!list) continue;
      clearTimeout(movedTimers.current.get(key));
      movedTimers.current.delete(key);
      const path = parseKey(key).path;
      if (JSON.stringify(cleanBreakpoints(all)[path] ?? []) === JSON.stringify(list)) continue;
      all = withBreakpoints(all, path, list);
      changed = true;
    }
    if (changed) saveSettings({ breakpoints: all });
  };
  /** Edits moved a tab's breakpoints: kept in the settings a moment later. */
  actions.breakpointsMoved = (key, list) => {
    const k = parseKey(key);
    if (k?.kind !== 'disk') return;
    clearTimeout(movedTimers.current.get(key));
    movedTimers.current.set(
      key,
      setTimeout(() => {
        movedTimers.current.delete(key);
        saveSettings({ breakpoints: withBreakpoints(getSettings().breakpoints, k.path, list) });
      }, 400),
    );
  };
  /** A tab's editor state goes (closed, renamed): its breakpoints' last places are kept now. */
  actions.flushBreakpointMoves = (key) => {
    breakpointShown.current.delete(key);
    const list = hostRef.current?.breakpointsOf(key);
    if (!movedTimers.current.has(key) || !list) return;
    clearTimeout(movedTimers.current.get(key));
    movedTimers.current.delete(key);
    saveSettings({ breakpoints: withBreakpoints(getSettings().breakpoints, parseKey(key).path, list) });
  };
  /** A file's breakpoints changed by hand: the settings, its gutter if open, the run if one goes on. */
  const changeBreakpoints = (path, fn) => {
    const key = diskKey(path);
    const live = hostRef.current?.breakpointsOf(key);
    const list = fn(live ?? savedBreakpoints(path));
    clearTimeout(movedTimers.current.get(key));
    movedTimers.current.delete(key);
    saveSettings({ breakpoints: withBreakpoints(getSettings().breakpoints, path, list) });
    if (live) showBreakpoints(key, list);
    debugRef.current?.setBreakpoints(path);
  };
  /** F9: a breakpoint on the cursor's line (or `line`), or the one there removed. */
  actions.toggleBreakpoint = (key = store.session.active, line = null) => {
    if (!debuggableKey(key)) return toast(debugAvailable() ? 'Breakpoints go in Python, JavaScript and TypeScript files opened from Folders (on this computer).' : 'Debugging works in the desktop app.');
    const at = line ?? hostRef.current?.cursorLine(key);
    if (at) changeBreakpoints(parseKey(key).path, (list) => toggleBreakpoint(list, at));
  };
  actions.setBreakpoint = (path, line, patch) => changeBreakpoints(path, (list) => updateBreakpoint(list, line, patch));
  actions.removeBreakpoint = (path, line) => changeBreakpoints(path, (list) => list.filter((b) => b.line !== line));
  /** A breakpoint's condition, hit count or log message, asked for in a dialog. */
  actions.editBreakpoint = (path, line, field) => setDialog({ type: 'breakpoint', field, path, line, value: breakpointsNow(diskKey(path)).find((b) => b.line === line)?.[field] ?? '' });
  /** Every breakpoint removed (each file's sent again to a run). */
  actions.removeAllBreakpoints = () => {
    actions.syncBreakpoints();
    const paths = Object.keys(cleanBreakpoints(getSettings().breakpoints));
    if (!paths.length) return toast('There are no breakpoints.');
    saveSettings({ breakpoints: {} });
    for (const path of paths) {
      if (hostRef.current?.breakpointsOf(diskKey(path))) showBreakpoints(diskKey(path), []);
      debugRef.current?.setBreakpoints(path);
    }
    toast(`${paths.length === 1 ? 'The breakpoints of 1 file were' : `The breakpoints of ${paths.length} files were`} removed.`);
  };
  /** All breakpoints off (or, when all are off, on). */
  actions.toggleAllBreakpoints = () => {
    actions.syncBreakpoints();
    const all = cleanBreakpoints(getSettings().breakpoints);
    const next = setAllEnabled(all, allOff(all));
    saveSettings({ breakpoints: next });
    for (const path of Object.keys(next)) {
      if (hostRef.current?.breakpointsOf(diskKey(path))) showBreakpoints(diskKey(path), next[path]);
      debugRef.current?.setBreakpoints(path);
    }
  };
  actions.setDebugExceptions = (patch) => {
    saveSettings({ debugExceptions: { uncaught: true, all: false, ...getSettings().debugExceptions, ...patch } });
    debugRef.current?.setExceptions();
  };
  actions.addWatch = (expression) => {
    saveSettings({ debugWatches: cleanWatches([...(getSettings().debugWatches ?? []), expression]) });
    debugRef.current?.refreshWatches();
  };
  actions.removeWatch = (expression) => {
    saveSettings({ debugWatches: cleanWatches((getSettings().debugWatches ?? []).filter((w) => w !== expression)) });
    debugRef.current?.refreshWatches();
  };
  const clearPaused = () => {
    const at = pausedAt.current;
    pausedAt.current = null;
    if (at) hostRef.current?.setPausedLine(at.key, 0);
  };

  // The debugger, its events: a stop shows its place (the file opened at the line, marked), a
  // run going on or ending takes the mark away.
  useEffect(() => {
    if (!debugAvailable()) return;
    const dbg = createDebugger({
      bridge: window.desktop.dap,
      breakpoints: () => cleanBreakpoints(getSettings().breakpoints),
      exceptions: () => ({ uncaught: true, all: false, ...getSettings().debugExceptions }),
      watches: () => cleanWatches(getSettings().debugWatches),
      onChange: () => setDebugTick((n) => n + 1),
      onStop: ({ place, picked }) => actions.debugStopped(place, { picked }),
      onRun: () => clearPaused(),
      onEnd: () => clearPaused(),
    });
    debugRef.current = dbg;
    return () => {
      dbg.stop();
      dbg.dispose();
    };
  }, []);
  /** A run stopped (or a frame was picked in the call stack): its file at the line, the line marked. */
  actions.debugStopped = async (place, { picked = false } = {}) => {
    clearPaused();
    setPanel('debug');
    if (!place) return;
    const key = diskKey(place.path);
    if (store.session.active !== key || !picked) {
      const failed = await actions.openDiskPath(place.path, { report: false, line: place.line, column: place.column });
      if (failed) return toast(`Paused in ${baseName(place.path)}, line ${place.line} (not opened here: ${failed})`, { key: 'debug-place', timeout: 6000 });
    } else hostRef.current?.reveal(place.line, place.column, 0);
    if (!debugRef.current?.paused()) return;
    pausedAt.current = { key, line: place.line };
    actions.applyBreakpoints(key);
    hostRef.current?.setPausedLine(key, place.line);
  };
  /**
   * Alt+F5: debugs the open file (a disk tab: Python through debugpy, JavaScript and TypeScript
   * through js-debug), saved first; `test` ({ framework, target }) debugs a test instead.
   */
  actions.debugFile = async ({ key = null, test = null } = {}) => {
    if (!debugAvailable()) return toast('Debugging works in the desktop app.', { kind: 'error' });
    key = key ?? store.session.active;
    const k = parseKey(key);
    if (k?.kind !== 'disk' || isRemotePath(k.path) || isContentPath(k.path)) return toast('Debugging works for files on this computer: open a Python, JavaScript or TypeScript file from Folders.');
    if (lockedDisk(k.path)) return toast('A file locked with a password is not debugged.');
    if (!debugAdapterFor(k.path)) return toast(`${baseName(k.path)} cannot be debugged: Python, JavaScript and TypeScript files can (.py, .js, .mjs, .cjs, .ts, .mts, .cts).`);
    hostRef.current?.flushAll();
    if (store.diskTab(k.path)?.dirty && (await actions.saveDisk(k.path)) !== 'saved') return;
    actions.syncBreakpoints();
    lastDebug.current = { key, test };
    setPanel('debug');
    const res = await debugRef.current.start(k.path, { test });
    if (res?.missing) return setDialog({ type: 'debugSetup', missing: res.missing });
    if (res?.none) return toast(res.none);
    if (res?.error) return toast(res.error, { kind: 'error', timeout: 10000 });
  };
  /** Debugs again what was debugged last (Restart, and "It is installed" after setting one up). */
  actions.debugRetry = () => (lastDebug.current ? actions.debugFile(lastDebug.current) : actions.debugFile());
  actions.debugRestart = () => actions.debugRetry();
  /** Ctrl+Alt+F5: the test at the cursor (or `test`, a ▶ right-clicked), under the debugger. */
  actions.debugTest = async ({ key = null, test = null } = {}) => {
    if (!debugAvailable()) return toast('Debugging works in the desktop app.', { kind: 'error' });
    key = key ?? store.session.active;
    const ctx = await testContext(key, { fresh: true });
    if (!ctx) {
      const k = parseKey(key);
      if (k?.kind !== 'disk' || isContentPath(k.path)) return toast('Tests are debugged for files on this computer: open the test file from Folders.');
      return toast(`${baseName(k.path)} does not look like a test file (test_x.py, x.test.js…).`);
    }
    if (ctx.remote) return toast('Debugging works for files on this computer, not on servers.');
    const fw = ctx.setup.framework;
    if (!(fw in DEBUG_FRAMEWORKS)) return toast(`Tests run with ${FRAMEWORKS[fw]?.label ?? fw} cannot be debugged here: pytest, unittest, node:test, Vitest and Jest tests can.`);
    let target = null;
    if (test) target = ctx.tests.find((t) => t.line === test.line && t.title === test.title) ?? ctx.tests.find((t) => t.title === test.title && t.kind === test.kind) ?? null;
    else target = testAt(ctx.tests, hostRef.current?.cursorLine(key) ?? 0);
    if (!target && !test) toast(`No test at the cursor: debugging all of ${ctx.name}’s tests.`, { timeout: 3000 });
    return actions.debugFile({ key, test: { framework: fw, target: target && { title: target.title, kind: target.kind, cls: target.cls ?? '', chain: target.chain ?? [] } } });
  };
  /**
   * What the file bar's Run group offers for the open tab (the desktop app; a file in a folder
   * here or on an SSH server): { runs, debugs, tests, debug } or null when none of it fits.
   */
  const runInfo = (key = store.session.active) => {
    const k = parseKey(key);
    const disk = k?.kind === 'disk' ? store.diskTab(k.path) : null;
    // A file locked with a password is neither run nor tested (what is on disk is its ciphertext).
    if ((!isDesktopApp() && !isRemoteMode()) || !disk || disk.doc || isContentPath(k.path) || !terminalsAvailable() || lockedDisk(k.path)) return null;
    const remote = isRemotePath(k.path);
    if (remote && !hasShell(server(remoteParts(k.path).id))) return null;
    const name = baseName(k.path);
    const platform = remote ? 'linux' : (window.desktop.platform ?? 'linux');
    const web = remote ? null : webRun(k.path, name);
    const project = projectFiles.now(k.path);
    const runs = Boolean(web?.opens) || Boolean(runCommandFor({ path: k.path, dir: parentDir(k.path), name }, { platform, kind: platform === 'win32' ? 'powershell' : 'posix', custom: withProjectRun(parseRunCommands(getSettings().runCommands), project) })) || (!project?.declined && heldFor(project, { ext: typeOf(name) }).includes('run'));
    const debugs = !remote && debugAvailable() && Boolean(debugAdapterFor(k.path));
    const tests = looksLikeTestFile(name) || Boolean(hostRef.current?.hasTests(key));
    if (!runs && !debugs && !tests && !web) return null;
    const live = debugRef.current?.active() ? debugRef.current.run : null;
    return { runs, debugs, tests, web, debug: live && { status: live.status }, docker: !remote && Boolean(window.desktop?.docker) };
  };
  actions.debugContinue = () => debugRef.current?.continue();
  actions.debugPause = () => debugRef.current?.pause();
  actions.debugStepOver = () => debugRef.current?.stepOver();
  actions.debugStepInto = () => debugRef.current?.stepInto();
  actions.debugStepOut = () => debugRef.current?.stepOut();
  actions.debugStop = () => debugRef.current?.stop();
  actions.toggleDebugPanel = () => setPanel((p) => (p === 'debug' ? null : 'debug'));
  // The gutter of the tabs shown, and the marks' verified state while a run goes on.
  useEffect(() => {
    if (activeKey) actions.applyBreakpoints(activeKey);
    for (const key of store.session.panes) actions.applyBreakpoints(key);
  }, [activeKey, store.session.panes.join('\n'), debugTick, settings.breakpoints]);
  /** The breakpoint menu (the gutter right-clicked): change, add, turn off, remove. */
  const breakpointMenu = ({ key, line }) => {
    const path = parseKey(key).path;
    const bp = breakpointsNow(key).find((b) => b.line === line);
    const edit = (field) => () => actions.editBreakpoint(path, line, field);
    const items = bp
      ? [
          { key: 'condition', label: bp.condition ? 'Change the condition…' : 'Add a condition…', icon: 'edit', hint: bp.condition || 'Stop only when an expression is true', run: edit('condition') },
          { key: 'hit', label: bp.hitCondition ? 'Change the hit count…' : 'Stop only on a hit count…', icon: 'clock', hint: bp.hitCondition || '3, or >= 3', run: edit('hitCondition') },
          { key: 'log', label: bp.logMessage ? 'Change the log message…' : 'Log a message instead…', icon: 'chat', hint: bp.logMessage || 'A log point: it writes, the program goes on', run: edit('logMessage') },
          { key: 'onoff', label: bp.enabled === false ? 'Turn it on' : 'Turn it off', icon: bp.enabled === false ? 'play' : 'pause', run: () => actions.setBreakpoint(path, line, { enabled: bp.enabled === false }) },
          { key: 'remove', label: 'Remove it', icon: 'x', hint: 'F9, or a click', run: () => actions.removeBreakpoint(path, line) },
        ]
      : [
          { key: 'add', label: 'Add a breakpoint', icon: 'bug', hint: 'F9, or a click', run: () => actions.toggleBreakpoint(key, line) },
          { key: 'cond', label: 'Add a conditional breakpoint…', icon: 'edit', run: edit('condition') },
          { key: 'log', label: 'Add a log point…', icon: 'chat', run: edit('logMessage') },
        ];
    return [
      ...items,
      { separator: true },
      { key: 'debug', label: debugRef.current?.active() ? 'Debug this file again' : 'Debug this file', icon: 'bug', hint: 'Alt+F5', run: () => actions.debugFile({ key }) },
      { key: 'panel', label: 'The Debug panel', icon: 'panelRight', run: () => setPanel('debug') },
      { key: 'all', label: 'Remove all breakpoints', icon: 'trash', danger: true, run: () => actions.removeAllBreakpoints() },
    ];
  };
  // ---- The text's right-click menu (0.45): what IDEs offer there, for the kind of file ----
  const TEXT_MENU_ICONS = { definition: 'arrowRight', references: 'search', rename: 'edit', symbol: 'list', 'quick-fix': 'bulb', format: 'code', cut: 'scissors', copy: 'copy', paste: 'clipboard', find: 'search', breakpoint: 'bug', 'run-file': 'play', 'debug-file': 'bug', 'test-at-cursor': 'check', 'debug-test': 'bug', 'git-revert': 'undo', 'git-stage': 'plus', ask: 'sparkle', files: 'filePlus' };
  Object.assign(TEXT_MENU_ICONS, { 'conflict-current': 'arrowUp', 'conflict-incoming': 'arrowDown', 'conflict-both': 'check', 'conflict-compare': 'compare', 'conflict-merge': 'columns', 'conflict-model': 'sparkle' });
  /**
   * The items of the menu for `at` (editor.js onTextMenu): codeMenu.js's for the tab's language,
   * what its language server does, the Run group's choices and the model; each with the keys in
   * effect, and run in the pane that was right-clicked.
   */
  const textMenuItems = (at) => {
    const { key } = at;
    const k = parseKey(key);
    const lsp = settings.languageServers !== false && lspRef.current?.has(key) ? lspRef.current : null;
    const fixes = lsp?.capability(key, 'codeActionProvider');
    const kinds = Array.isArray(fixes?.codeActionKinds) ? fixes.codeActionKinds : [];
    const run = runInfo(key);
    const file = k?.kind === 'file' ? store.get(k.id) : null;
    // In a change since the last commit (a file here in a Git repository): revert or stage it.
    const line = hostRef.current?.cursorLine(key) || 1;
    const gitChange = k?.kind === 'disk' && Boolean(window.desktop?.git) && Boolean(hostRef.current?.gitChangeAt(key, line));
    // In a Git conflict block (any text with markers): its ways out first.
    const conflict = actions.conflictMenuInfo(key);
    const items = codeMenuItems({
      ...at,
      gitChange,
      conflict,
      server: { attached: Boolean(fixes), organizeImports: kinds.some((x) => x === 'source' || x.startsWith('source.organizeImports')) },
      runs: Boolean(run?.runs),
      debugs: Boolean(run?.debugs),
      tests: Boolean(run?.tests),
      // Encrypted and locked files: no Ask the model (the panel would offer help with the editor only).
      model: !isPrivateKey(key),
      // The model changes files in a tab's folder, or a note's project (not tracker documents, never encrypted notes).
      files: askReady() && !isPrivateKey(key) && ((k?.kind === 'disk' && !isContentPath(k.path) && !store.diskTab(k.path)?.doc) || Boolean(file && !file.encrypted)),
      comments: actions.commentsAllowed(key) ? { can: true, here: (hostRef.current?.commentsAtCursor(key) ?? []).length > 0, any: actions.commentCount(key) > 0 } : null,
      terminal: terminalsAvailable(),
    });
    const RUN = {
      definition: () => actions.goToDefinition(),
      references: () => actions.findUsages(),
      rename: () => actions.renameSymbol(),
      symbol: () => actions.gotoSymbol(),
      'quick-fix': () => actions.quickFix(),
      organize: () => actions.organizeImports({ key }),
      format: () => actions.formatDocument({ key }),
      cut: () => actions.editClip('cut'),
      copy: () => actions.editClip('copy'),
      paste: () => actions.editClip('paste'),
      'select-all': () => hostRef.current?.run('selectAll'),
      find: () => hostRef.current?.run('find'),
      comment: () => hostRef.current?.run('toggleComment'),
      breakpoint: () => actions.toggleBreakpoint(key),
      'run-file': () => actions.runFile({ key }),
      'debug-file': () => actions.debugFile({ key }),
      'test-at-cursor': () => actions.runTests({ scope: 'cursor', key }),
      'debug-test': () => actions.debugTest({ key }),
      'git-revert': () => actions.revertChangeAt(key, line),
      'git-stage': () => actions.stageChangeAt(key, line),
      'conflict-current': () => actions.resolveConflictHere('ours', { key }),
      'conflict-incoming': () => actions.resolveConflictHere('theirs', { key }),
      'conflict-both': () => actions.resolveConflictHere('both', { key }),
      'conflict-compare': () => actions.compareConflict(key),
      'conflict-merge': () => actions.openMergeView(key),
      'conflict-model': () => actions.mergeConflictWithModel(key),
      ask: () => actions.openAssist({}),
      files: () => actions.assistFiles({ key }),
      'comment-add': () => actions.addComment(key),
      'copy-comments': () => actions.copySelectionWithComments(key),
      'terminal-send': () => actions.sendToTerminal({ key }),
    };
    const keysOf = (id) => {
      const command = COMMAND_LIST.find((c) => c.id === id);
      return command ? shownKeys(command) : '';
    };
    return items.map((item) => {
      if (item.separator) return item;
      const hint = EDIT_KEYS[item.id] ? formatCombo(EDIT_KEYS[item.id], { mac: isMacKeys() }) : keysOf(item.command);
      const run = () => {
        // In the pane that was right-clicked (the menu took the focus).
        hostRef.current?.focusKey(key);
        RUN[item.id]?.();
      };
      return { key: item.id, label: item.label, icon: TEXT_MENU_ICONS[item.id], disabled: item.disabled, hint: hint || undefined, run };
    });
  };
  // ---- Tasks (Ctrl+Shift+B): what the projects around name for themselves, run in terminals ----
  /** Where to look: the open file's folder, then the folders shown in Folders (on servers only SSH ones). */
  const taskDirs = () => {
    const k = parseKey(store.session.active);
    const s = getSettings();
    const dirs = [k?.kind === 'disk' && !isContentPath(k.path) ? parentDir(k.path) : '', ...(s.folderSections?.length ? s.folderSections : [s.folder])].filter(Boolean);
    return [...new Set(dirs)].filter((d) => !isRemotePath(d) || hasShell(server(remoteParts(d).id)));
  };
  actions.showTasks = () => {
    if (!terminalsAvailable()) return toast('Tasks run in terminals, in the desktop app.');
    const dirs = taskDirs();
    if (!dirs.length) return toast('Open a file or a folder of a project first: its tasks come from its package.json, Makefile, pyproject.toml or composer.json.');
    setDialog({ type: 'tasks', dirs });
  };
  /** Runs a task in a terminal of its own (reused when it is run again), in its project's folder. */
  actions.runTask = async (group, task) => {
    const remote = isRemotePath(group.dir);
    const connId = remote ? remoteParts(group.dir).id : 'local';
    // The project's variables; a task of its settings as the file says now, and only once it is trusted.
    const own = group.kind === 'project';
    const { info: project, left } = await projectFiles.forRun(group.dir, { folder: true, task: own ? task.name : '' });
    const now = own ? project?.settings.tasks.find((t) => t.name === task.name) : null;
    if (own && !now) return toast(left.length ? `“${task.name}” did not run: this project’s settings are not trusted.` : `“${task.name}” is not in the project’s settings any more.`, left.length ? { timeout: 9000, action: { label: 'Trust…', run: () => actions.trustProject(project.path) } } : {});
    if (now) task = { ...task, command: { line: now.command }, cwd: now.cwd };
    const at = task.cwd || group.dir;
    const dir = remote ? remoteParts(at).path : at;
    if (!own) projectLeftOut(project, left);
    setTerminalShown(true);
    try {
      await runInTerminal(connId, { cwd: dir, label: task.name, task: `${group.dir}/${group.file}:${task.name}`, line: (kind) => taskLine(task, dir, { kind, quote: quoteFor, line: runLine, env: project?.settings.env }) });
    } catch (err) {
      toast(ipcMessage(err), { kind: 'error', timeout: 8000 });
    }
  };

  // ---- Settings per project (.tracker-editor.json) ----
  /** What is known of the project around a path (no asking): the main process's last answer, or null. */
  actions.projectNow = (path) => projectFiles.now(path);
  /** The project around the open tab (or `key`'s): asked now (Settings' note). */
  actions.projectInfo = (key = store.session.active) => {
    const k = parseKey(key);
    return k?.kind === 'disk' && !isContentPath(k.path) ? projectFiles.get(k.path, { fresh: true }) : Promise.resolve(null);
  };
  /** A project file was saved: every folder asks again (its text, so its trust, changed). */
  actions.projectSaved = () => {
    projectFiles.stale();
    const k = parseKey(store.session.active);
    if (k?.kind === 'disk' && !isContentPath(k.path)) projectFiles.get(k.path, { fresh: true });
  };
  /** Trust a project's settings: the main process asks in its own dialog, showing what it would run. */
  actions.trustProject = async (path) => {
    try {
      const { trusted, nothing } = await projectFiles.trust(path);
      actions.projectSaved();
      if (nothing) toast('Nothing in these settings needs trust: they count already.');
      else if (trusted) toast('Trusted: this project’s run commands, tasks and variables count now.');
      return trusted;
    } catch (err) {
      toast(ipcMessage(err), { kind: 'error', timeout: 8000 });
    }
  };
  actions.untrustProject = async (path) => {
    try {
      await projectFiles.untrust(path);
      actions.projectSaved();
      toast('Not trusted any more: this project’s run commands, tasks and variables are left out.');
    } catch (err) {
      toast(ipcMessage(err), { kind: 'error', timeout: 8000 });
    }
  };
  /** Command project-settings: the nearest .tracker-editor.json above the open file, or a new one where its project starts. */
  actions.projectSettings = async () => {
    if (!window.desktop?.project) return toast('Settings per project work in the desktop app.');
    const k = parseKey(store.session.active);
    if (k?.kind !== 'disk' || isContentPath(k.path)) return toast(`Open a file of the project first (from Folders): its settings go in a ${PROJECT_FILE} at the project’s top.`);
    const info = await projectFiles.get(k.path, { fresh: true });
    if (!info) return toast('Its folder could not be read here: open it from Folders.', { kind: 'error' });
    if (info.path) return actions.openDiskPath(info.path);
    try {
      const file = await newTextFile(info.root, PROJECT_FILE, { text: PROJECT_TEMPLATE });
      projectFiles.stale();
      await projectFiles.get(file, { fresh: true });
      await actions.openDiskPath(file);
      toast(`Made ${PROJECT_FILE} in ${baseName(info.root)}: take out the // before what you need.`, { timeout: 8000 });
    } catch (err) {
      toast(`${ipcMessage(err)} (Open the project’s folder in Folders to make one there.)`, { kind: 'error', timeout: 9000 });
    }
  };
  // The open file's project: known for the Run group and the status bar.
  useEffect(() => {
    const k = parseKey(activeKey);
    if (k?.kind === 'disk' && !isContentPath(k.path)) projectFiles.get(k.path);
  }, [activeKey]);

  // Filtering lines (Alt+L): the tabs whose filter bar is open.
  const [filterKeys, setFilterKeys] = useState(() => new Set());
  actions.toggleFilter = () => {
    if (!activeKey) return;
    const open = filterKeys.has(activeKey);
    if (open) hostRef.current?.setLineFilter(activeKey, null);
    setFilterKeys((keys) => {
      const next = new Set(keys);
      open ? next.delete(activeKey) : next.add(activeKey);
      return next;
    });
  };
  actions.setLineFilter = (key, filter) => hostRef.current?.setLineFilter(key, filter) ?? { shown: 0, total: 0 };
  actions.lineFilter = (key) => hostRef.current?.lineFilter(key) ?? { filter: null, shown: 0, total: 0 };
  actions.shownLines = (key) => hostRef.current?.shownLines(key) ?? '';

  // Macros (Ctrl+Shift+R records, Alt+Shift+P plays). The last one is kept on this device.
  const [recording, setRecording] = useState(false);
  const MACRO_KEY = 'tracker-editor:macro';
  const savedMacro = () => {
    try {
      return JSON.parse(localStorage.getItem(MACRO_KEY) ?? 'null');
    } catch {
      return null;
    }
  };
  actions.toggleRecording = () => {
    const host = hostRef.current;
    if (!host) return;
    if (host.recording) {
      const steps = host.stopRecording();
      setRecording(false);
      if (!steps.length) return toast('Nothing was recorded.');
      try {
        localStorage.setItem(MACRO_KEY, JSON.stringify(steps));
      } catch {
        // kept for this session only
      }
      toast(`Macro recorded (${steps.length} step${steps.length === 1 ? '' : 's'}). Alt+Shift+P plays it.`);
      return;
    }
    if (!activeKey) return toast('Open a file first.');
    host.startRecording();
    setRecording(true);
  };
  actions.playMacro = (times = 1) => {
    const steps = savedMacro();
    if (!steps?.length) return toast('Record a macro first: Ctrl+Shift+R, do the edit, Ctrl+Shift+R again.');
    const runs = hostRef.current?.playMacro(steps, times) ?? 0;
    if (times !== 1) toast(`Ran the macro ${runs.toLocaleString()} time${runs === 1 ? '' : 's'}.`);
  };
  actions.runMacro = () => {
    const steps = savedMacro();
    if (!steps?.length) return actions.playMacro();
    setDialog({ type: 'macro', steps: steps.length });
  };

  // Typing into another window (desktop app): the selection, or the whole file.
  const [typingJob, setTypingJob] = useState(null);
  useEffect(() => window.desktop?.typing?.onProgress((typed) => setTypingJob((job) => job && { ...job, typed })), []);
  // `text` types that text (a snippet, a clipboard entry); otherwise the selection, or the file.
  actions.typeOut = async ({ whole = false, text: given = null, what = '' } = {}) => {
    const typer = window.desktop?.typing;
    if (!typer) return toast('Typing into other windows works in the desktop app.', { kind: 'error' });
    if (typingJob) return;
    const host = hostRef.current;
    host?.flushAll();
    const snap = given === null ? host?.snapshot() : null;
    if (given === null && !snap) return toast('Open a file first.');
    const selected = given !== null || whole ? '' : host.selectionText();
    const options = getSettings().typing;
    const text = prepareTyping(given ?? (selected || snap.text));
    if (!text) return toast('Nothing to type: the file is empty.');
    const delay = typingDelay(options.speed);
    const wait = options.countdown * 1000;
    setTypingJob({ total: text.length, at: Date.now() + wait, delay, typed: 0, what: what || (selected ? 'selection' : 'file') });
    try {
      const { typed, stopped } = await typer.start(text, { delay, wait, minimize: options.minimize, unicode: options.unicode, lineStart: options.autoIndent });
      const done = `${typed.toLocaleString()} character${typed === 1 ? '' : 's'}`;
      if (!stopped) toast(`Typed ${done}.`);
      else if (stopped === 'self') toast(`Nothing typed: Tinta still had the focus. Start again, then click into the other window within ${options.countdown} seconds.`, { timeout: 9000 });
      else if (stopped === 'focus') toast(`Stopped after ${done}: another window got the focus.`, { timeout: 9000 });
      else if (stopped === 'escape') toast(`Stopped after ${done} (Escape).`);
      else toast(typed ? `Stopped after ${done}.` : 'Typing cancelled.');
    } catch (err) {
      toast(err.message, { kind: 'error', timeout: 12000 });
    } finally {
      setTypingJob(null);
    }
  };

  // The panes beside the main one (up to three; paneLayout.js), after the main one's effect so a
  // tab moving between them hands over its state. They give way to a preview, a history
  // comparison, Settings and a narrow window (kept in the session, back when there is room);
  // a pane narrower than MIN_PANE_PX waits until the window widens.
  const paneEls = useRef([]);
  const paneDrag = useRef(null);
  const [areaWidth, setAreaWidth] = useState(0);
  const [paneDrop, setPaneDrop] = useState(null); // where a tab dragged over the editor would go: 0, 1–3 or 'new'
  const [tabOver, setTabOver] = useState(false); // a tab is being dragged over the editor
  const tabOverTimer = useRef(null);
  // The main pane's width, for what covers it alone (a document, a comparison, its frame) while panes show beside it.
  useEffect(() => {
    const el = editorEl.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const watcher = new ResizeObserver(() => areaEl.current?.style.setProperty('--main-pane-w', `${el.offsetWidth}px`));
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  useEffect(() => {
    const el = areaEl.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const watcher = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width / 20) * 20;
      setAreaWidth((was) => (was === width ? was : width));
    });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  const paneTab = (key) => {
    const k = parseKey(key);
    const file = k?.kind === 'file' ? store.get(k.id) : null;
    const tab = k?.kind === 'repo' ? store.repoTab(k.path) : k?.kind === 'disk' ? store.diskTab(k.path) : null;
    if (!(file || tab) || (file && store.isSealed(file.id)) || (tab?.doc && !tab.asText)) return null;
    const unsaved = file ? !isLocal(settings) && Boolean(file.dirty || file.pending) : Boolean(tab.dirty);
    return { key, k, file, tab, name: file?.name ?? tab.name, language: file?.language ?? '', unsaved, text: () => (file ? store.text(file.id) : tab.text) };
  };
  const panesOn = view === 'editor' && !compare && !showPreview && !isNarrow();
  const shownPanes = panesOn ? store.session.panes.map(paneTab).filter(Boolean).slice(0, panesThatFit(areaWidth) - 1) : [];
  const paneKeys = shownPanes.map((p) => p.key).join('\n');
  const paneShares = paneSizes(settings.paneSizes, shownPanes.length + 1, settings.splitRatio);
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.setPanes(shownPanes.map((p, i) => ({ key: p.key, el: paneEls.current[i], text: p.text(), name: p.name, language: p.language })));
    for (const p of shownPanes) if (p.k.kind === 'disk') host.setReadOnly(p.key, diskReadOnly(p.tab));
  }, [paneKeys, activeKey]);
  // A tab shown in a pane gets what the main pane's gets: its language server, Git's bar of changed lines, its .editorconfig.
  useEffect(() => {
    for (const p of shownPanes) {
      attachLanguageServer(p.key);
      lookUpGit(p.key);
      lookUpEditorConfig(p.key);
    }
  }, [paneKeys]);

  // Notes captured while the window was closed or loading.
  useEffect(() => {
    actions.takeCaptures();
  }, []);

  // Files on disk: changes made elsewhere come in; followed files grow.
  useEffect(
    () =>
      watchDiskTabs({
        onReplace: (key, text) => hostRef.current?.replaceText(key, text),
        onAppend: (key, text) => hostRef.current?.appendText(key, text, { follow: true }),
      }),
    [],
  );

  // Another tab is taking over: hand it the text still waiting in the editor.
  useEffect(() => {
    const onFlush = () => hostRef.current?.flushAll();
    window.addEventListener('editor:flush', onFlush);
    return () => window.removeEventListener('editor:flush', onFlush);
  }, []);

  // Links: #/file/<id> opens a file, #/repo/<path> a file from the data repo.
  useEffect(() => {
    const take = () => {
      const route = parseRoute(location.hash);
      if (route.kind === 'none') {
        if (location.hash === '#/settings') setView('settings');
        // A computer's pairing link (its QR code): pair this device with it.
        if (location.hash.startsWith('#/pair/')) {
          const pairing = readPairingLink(location.hash);
          history.replaceState(null, '', location.pathname + location.search);
          if (isDesktopApp()) toast('That is a link for pairing a phone: open it on the phone.', { kind: 'error' });
          else if (!pairing) toast('That pairing link is not complete: copy it again from the computer.', { kind: 'error' });
          else setPairLink(pairing);
        }
        // The home screen shortcuts of the installed app.
        if (location.hash === '#/new' || location.hash === '#/voice') {
          const voice = location.hash === '#/voice';
          history.replaceState(null, '', location.pathname + location.search);
          if (voice && dictationSupported()) actions.voiceNote();
          else actions.newFile();
        }
        return;
      }
      history.replaceState(null, '', location.pathname + location.search);
      if (route.kind === 'file') {
        if (store.get(route.id)) actions.openFile(route.id);
        else syncNow().then(() => actions.openFile(route.id));
      } else if (route.kind === 'link') actions.openLink(route.name);
      else actions.openRepoFile(route.path);
    };
    take();
    window.addEventListener('hashchange', take);
    return () => window.removeEventListener('hashchange', take);
  }, []);

  // Using this computer from a phone: this window holds the relay's socket (remoteRelay.js).
  useEffect(() => {
    if (window.desktop?.remoteHost) startRelay();
    if (missingComputer) toast('This device is not paired with that computer: pair it from the computer’s Settings → Use this computer from your phone.', { kind: 'error', timeout: 12000 });
  }, []);

  // New notes are named and filed from what is in them, once per tab, with Undo:
  // an untitled tab ("new 3") gets a name (by the local model when it is on,
  // else from a heading on the first line), and the model also picks one of
  // your projects and a few tags for a file created here that has none.
  useEffect(() => {
    const timers = new Map();
    const done = new Set();
    const created = new Set();
    const nameIt = async (id) => {
      const file = store.get(id);
      const settings = getSettings();
      // An encrypted or locked file's text never goes to the model (a heading names it below only without one).
      if (!file || done.has(id) || isPrivateKey(fileKey(id))) return;
      const model = settings.llm.enabled && settings.llm.chatModel;
      const wantName = settings.autoName && isUntitled(file.name);
      const wantFiling = Boolean(model && settings.autoFile && created.has(id) && !file.project && !file.tags.length);
      if (!wantName && !wantFiling) return;
      const text = store.text(id);
      if (text.trim().length < MIN_NAMING_TEXT) return;
      let suggestion = { name: '', project: '', tags: [] };
      if (model) {
        done.add(id);
        const ext = findLanguage('', file.language)?.extensions?.[0] ?? '';
        suggestion = (await askFiling(text, { ext, name: wantName }).catch(() => null)) ?? suggestion;
        // A model that does not answer in JSON can still name it.
        if (wantName && !suggestion.name) suggestion.name = await llmClient().chat({ model: settings.llm.chatModel, messages: namingMessages(text, ext), purpose: 'name', signal: AbortSignal.timeout?.(60000), temperature: 0.2 }).then((r) => cleanModelName(r, ext || 'txt'), () => '');
      }
      if (wantName) suggestion.name ||= nameFromHeading(text);
      // Only what is still empty, in case you set it meanwhile.
      const now = store.get(id);
      if (!now) return;
      const patch = {};
      if (wantName && suggestion.name && isUntitled(now.name)) patch.name = uniqueName(suggestion.name, store.live().filter((f) => f.id !== id).map((f) => f.name));
      if (wantFiling && suggestion.project && !now.project) patch.project = suggestion.project;
      if (wantFiling && suggestion.tags.length && !now.tags.length) patch.tags = suggestion.tags;
      if (!Object.keys(patch).length) return;
      done.add(id);
      const before = Object.fromEntries(Object.keys(patch).map((k) => [k, now[k]]));
      actions.patch(id, patch);
      const filed = filedAs({ project: patch.project ?? '', tags: patch.tags ?? [] });
      const message = patch.name ? `Named “${patch.name}” from its content${filed ? ` · filed under ${filed}` : ''}` : `Filed under ${filed}`;
      toast(message, { timeout: 8000, action: { label: 'Undo', run: () => actions.patch(id, before) } });
    };
    const later = (id, ms) => {
      clearTimeout(timers.get(id));
      timers.set(id, setTimeout(() => nameIt(id), ms));
    };
    return store.subscribe((reason, detail) => {
      if (reason === 'text' && detail?.id) later(detail.id, detail.urgent ? 1200 : 4000);
      if (reason === 'local' && detail?.created) {
        created.add(detail.created);
        later(detail.created, 1200);
      }
    });
  }, []);

  // Shared from other apps (Android's Share menu) or opened with the installed app.
  useEffect(() => {
    const takeInbox = async () => {
      if (location.hash === '#/inbox') history.replaceState(null, '', location.pathname + location.search);
      for (const shared of await takeShared().catch(() => [])) await actions.importShared(shared);
    };
    takeInbox();
    const onHash = () => location.hash === '#/inbox' && takeInbox();
    window.addEventListener('hashchange', onHash);
    // The Android app: shared while it runs.
    const offShared = window.desktop?.shared?.onShared?.(takeInbox);
    onLaunchFiles((files) => actions.importFiles(files));
    // Desktop: files and folders opened with the app ("Open with", "Edit with Tinta",
    // the command line): files as tabs on disk, folders in the folders view.
    const takeLaunched = async () => {
      for (const item of (await window.desktop?.disk?.takeLaunched?.().catch(() => [])) ?? []) {
        // `tinta …` in a terminal: files with their folder in Folders, at a line, or new.
        if (item.cli) await actions.openFromCommand(item);
        // A folder from another drive opens beside the folders shown, one on the same drive in place (openPlacement).
        else if (item.dir) actions.showFolderPlaced(item.path);
        else await actions.openDiskPath(item.path);
      }
    };
    takeLaunched();
    const offLaunched = window.desktop?.disk?.onLaunched?.(takeLaunched);
    return () => {
      window.removeEventListener('hashchange', onHash);
      offLaunched?.();
      offShared?.();
    };
  }, []);

  // The text size from the pointer: Ctrl+wheel over the text (a touchpad's pinch comes as one
  // too), and two fingers pinching on a touch screen (the page itself does not zoom there).
  useEffect(() => {
    const area = areaEl.current;
    if (!area) return;
    let turned = 0;
    const onWheel = (e) => {
      if (!e.ctrlKey || !e.target.closest?.('.cm-editor, .doc-html')) return;
      e.preventDefault();
      turned += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      if (Math.abs(turned) < 50) return;
      actions.textSize(turned < 0 ? 1 : -1);
      turned = 0;
    };
    let pinch = null;
    const apart = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onStart = (e) => {
      if (e.touches.length === 2 && e.target.closest?.('.cm-editor, .doc-html')) pinch = { apart: apart(e.touches), from: clampFont(getSettings().fontSize), size: null };
      else if (e.touches.length > 2) pinch = null;
    };
    const onMove = (e) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const size = pinchFont(pinch.from, pinch.apart, apart(e.touches));
      if (size === (pinch.size ?? pinch.from)) return;
      pinch.size = size;
      // Shown at once; kept when the fingers lift.
      document.documentElement.style.setProperty('--editor-font-size', `${size}px`);
    };
    const onEnd = (e) => {
      if (!pinch || e.touches.length >= 2) return;
      const { size, from } = pinch;
      pinch = null;
      if (size && size !== from) {
        saveSettings({ fontSize: size });
        toast(`Text size: ${size} px`, { key: 'text-size', timeout: 1600 });
      }
    };
    area.addEventListener('wheel', onWheel, { passive: false });
    area.addEventListener('touchstart', onStart, { passive: true });
    area.addEventListener('touchmove', onMove, { passive: false });
    area.addEventListener('touchend', onEnd);
    area.addEventListener('touchcancel', onEnd);
    return () => {
      area.removeEventListener('wheel', onWheel);
      area.removeEventListener('touchstart', onStart);
      area.removeEventListener('touchmove', onMove);
      area.removeEventListener('touchend', onEnd);
      area.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  // A terminal with the keys, and the keyboard up or down (touch screens: the terminal keys row).
  useEffect(() => {
    const vv = window.visualViewport;
    const size = () => (vv ? { width: vv.width * vv.scale, height: vv.height * vv.scale } : { width: innerWidth, height: innerHeight });
    let keyboard = keyboardState(null, size());
    const onFocus = () => setTimeout(() => setTerminalFocus(Boolean(document.activeElement?.closest?.('.terminal-screen'))), 0);
    const onResize = () => {
      keyboard = keyboardState(keyboard, size());
      keyboardUp.current = keyboard.open;
    };
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onFocus);
    vv?.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onFocus);
      vv?.removeEventListener('resize', onResize);
    };
  }, []);

  // Touch screens: while the text has the focus, the edit bar takes the status bar's place
  // (setting `editBar`). Closing the keyboard (the phone's Back) leaves the focus in the text, so
  // the visible page growing back says it went down: the status bar returns until it is up again.
  useEffect(() => {
    if (settings.editBar === false) return void setEditing(false);
    const touch = matchMedia('(pointer: coarse)');
    const vv = window.visualViewport;
    const size = () => (vv ? { width: vv.width * vv.scale, height: vv.height * vv.scale } : { width: innerWidth, height: innerHeight });
    let keyboard = keyboardState(null, size());
    let down = false; // the keyboard went down while the text kept the focus
    const typing = () => Boolean(document.activeElement?.closest?.('.editor-area .cm-content'));
    const update = () => setEditing(touch.matches && typing() && !down);
    const onFocus = () => {
      down = false;
      setTimeout(update, 0);
    };
    const onResize = () => {
      const was = keyboard.open;
      keyboard = keyboardState(keyboard, size());
      if (was && !keyboard.open) down = true;
      if (keyboard.open) down = false;
      update();
    };
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onFocus);
    vv?.addEventListener('resize', onResize);
    touch.addEventListener('change', update);
    update();
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onFocus);
      vv?.removeEventListener('resize', onResize);
      touch.removeEventListener('change', update);
    };
  }, [settings.editBar]);
  // The line-number menu and the text's menu belong to the tab they were opened in.
  useEffect(() => {
    setLineMenu(null);
    setTextMenu(null);
  }, [store.session.active, view]);

  // Desktop: a paste outside any text (no tab open, the tab bar…) opens files copied in another
  // app, or a path; the editor and the folders view take their own pastes first.
  useEffect(() => {
    if (!window.desktop?.disk?.openPasted) return;
    const onPaste = (e) => {
      if (e.defaultPrevented || e.target?.closest?.('input, textarea, select, [contenteditable], .cm-editor, .terminal-panel')) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length && actions.openPastedFiles(files)) return e.preventDefault();
      const path = pastedPath(e.clipboardData?.getData('text/plain'));
      if (!path) return;
      e.preventDefault();
      actions.openTypedPath(path);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  // Keyboard shortcuts: the keys in effect (keys.js: commands.js's own, a preset's, the person's
  // changes) run their command through actions.command. The editor's own commands are CodeMirror's
  // (editor.js builds its keymap from the same keys); the terminal, the folders view, two panes and
  // dialogs keep the keys they handle (they stop them before this). In the desktop app the menu
  // registers some of the keys itself (main.cjs, from the same keys), so those never get here.
  useEffect(() => {
    // Commands whose keys do something only where the thing exists (elsewhere the key does nothing, as before).
    const usable = {
      'type-out': () => Boolean(window.desktop?.typing),
      'clipboard-history': () => Boolean(window.desktop?.clipboardHistory),
      'breakpoint-toggle': () => Boolean(window.desktop?.dap),
      'debug-file': () => Boolean(window.desktop?.dap),
      'debug-test': () => Boolean(window.desktop?.dap),
      'git-next-change': () => Boolean(window.desktop?.git),
      'git-prev-change': () => Boolean(window.desktop?.git),
    };
    const accept = (id) => !EDITOR_COMMANDS.has(id) && (usable[id]?.() ?? true);
    const onKey = (e) => {
      const id = commandOfEvent(e, { debugging: Boolean(debugRef.current?.active()), accept });
      if (!id) return;
      // A key a person gave a command that types text (none can be set so) never leaves a field.
      if (typesText(combosOf(e, keyContext())[0] ?? '') && e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      // Ctrl+S saves a file on disk, else syncs what was just typed (the menu's Sync Now syncs).
      if (id === 'sync') return actions.saveOrSync();
      actions.command(id);
    };
    window.addEventListener('keydown', onKey);
    const stopKeys = startKeys();
    return () => {
      window.removeEventListener('keydown', onKey);
      stopKeys();
    };
  }, []);

  // Commands by name: the desktop menu's, and Help's (commands.js), so both run the same.
  actions.command = (command) => {
    const run = {
      new: () => actions.newFile(),
      'open-disk': () => actions.openFromDisk(),
      'save-copy': () => actions.saveCopy(),
      'save-admin': () => actions.saveAsAdmin(),
      'drawio-new': () => actions.newDiagram(),
      'drawio-text': () =>
        !isDiagramName(tabName(store.session.active ?? ''))
          ? toast('Open a draw.io diagram (.drawio) first.')
          : diagramsHere === false
            ? toast(isAndroidApp() ? 'draw.io diagrams open as text in the Android app.' : 'The diagram editor (draw.io) is not in this build: diagrams show as text.')
            : actions.diagramAsText(),
      'drawio-export-svg': () => actions.exportDiagram('svg'),
      'drawio-export-png': () => actions.exportDiagram('png'),
      'line-endings': () => actions.lineEndingsMenu(),
      'locked-new': () => actions.newLockedFile(),
      'password-generate': () => actions.passwordGenerator(),
      'passwords-new': () => actions.newVault(),
      'passwords-open': () => actions.openPasswords(),
      'locked-lock': () => actions.lockFile(),
      'locked-lock-all': () => actions.lockAllNow(),
      'locked-relock': () => actions.setRelock(),
      'locked-password': () => actions.changeLockPassword(),
      'locked-remove': () => actions.removeLock(),
      'close-tab': () => store.session.active && actions.close(store.session.active),
      'reopen-tab': () => actions.reopenClosed(),
      'next-tab': () => actions.cycleTab(1),
      'prev-tab': () => actions.cycleTab(-1),
      'quick-open': () => setDialog({ type: 'quickOpen' }),
      'reveal-tab': () => window.dispatchEvent(new CustomEvent('tabs:reveal')),
      'tab-list': () => window.dispatchEvent(new CustomEvent('tabs:list')),
      'tab-view': () => actions.tabViews(),
      'tab-group-next': () => actions.stepTabView(1),
      'tab-group-prev': () => actions.stepTabView(-1),
      'tab-view-all': () => actions.setTabView(null),
      'tab-view-only': () => actions.onlyActiveGroup(),
      'tab-move-group': () => actions.moveActiveToGroup(),
      trash: () => setDialog({ type: 'trash' }),
      split: () => actions.split(),
      'pane-1': () => actions.focusPane(1),
      'pane-2': () => actions.focusPane(2),
      'pane-3': () => actions.focusPane(3),
      'pane-4': () => actions.focusPane(4),
      'pane-move-next': () => actions.movePane(1),
      'pane-move-prev': () => actions.movePane(-1),
      'pane-close': () => actions.closePane(),
      'panes-close': () => actions.closePanes(),
      'type-out': () => actions.typeOut(),
      'disk-open': () => actions.openDiskFiles(),
      'folder-open': () => actions.openFolder(),
      'folder-beside': () => actions.sideBySide(),
      'server-add': () => actions.editServer(),
      'servers-ssh': () => actions.importSshConfig(),
      'docker-open': () => actions.pickPlace('docker'),
      'wsl-open': () => actions.pickPlace('wsl'),
      terminal: () => actions.toggleTerminal(),
      'terminal-split': () => actions.splitTerminal(),
      'terminal-send': () => actions.sendToTerminal(),
      'terminal-side': () => actions.terminalSide(),
      'float-file': () => actions.floatFile(),
      'comment-add': () => actions.addComment(),
      'comments-panel': () => setPanel(panel === 'comments' ? null : 'comments'),
      'comments-review': () => actions.reviewWithComments(),
      'copy-with-comments': () => actions.copySelectionWithComments(),
      'terminal-admin': () => actions.adminTerminal(),
      'linux-terminal': () => actions.linuxTerminal(),
      'terminals-tab': () => actions.terminalsTab(),
      'terminals-tab-new': () => actions.openTerminalsTab(),
      'terminal-sessions': () => actions.showSavedTerminalSessions(),
      'terminal-commands': () => actions.terminalCommands(),
      'terminal-server': () => actions.connectTerminalServer(),
      'terminal-session-save': () => actions.saveTerminalSession(),
      'terminal-move': () => actions.moveTerminal(),
      'terminal-rename': () => actions.renameTerminal(),
      'terminal-reopen': () => actions.reopenLastTerminals(),
      'run-file': () => actions.runFile(),
      'run-file-admin': () => actions.runFile({ admin: true }),
      'test-at-cursor': () => actions.runTests({ scope: 'cursor' }),
      'test-file': () => actions.runTests({ scope: 'file' }),
      'test-again': () => actions.runTests({ scope: 'again' }),
      'tests-panel': () => setPanel((p) => (p === 'tests' ? null : 'tests')),
      'debug-file': () => actions.debugFile(),
      'debug-test': () => actions.debugTest(),
      'breakpoint-toggle': () => actions.toggleBreakpoint(),
      'debug-continue': () => actions.debugContinue(),
      'debug-pause': () => actions.debugPause(),
      'debug-step-over': () => actions.debugStepOver(),
      'debug-step-into': () => actions.debugStepInto(),
      'debug-step-out': () => actions.debugStepOut(),
      'debug-restart': () => actions.debugRestart(),
      'debug-stop': () => actions.debugStop(),
      'debug-panel': () => actions.toggleDebugPanel(),
      'breakpoints-remove-all': () => actions.removeAllBreakpoints(),
      'breakpoints-toggle-all': () => actions.toggleAllBreakpoints(),
      'explain-error': () => actions.explainTerminalError(),
      'fix-problems': () => actions.fixProblems(),
      'open-in-claude': () => {
        const context = actions.assistContext();
        if (context) actions.openInClaude({ action: { prompt: 'Help me with this.' }, context });
      },
      folders: () => actions.showFolders(),
      'clipboard-history': () => actions.openClipboardHistory(),
      captures: () => actions.takeCaptures(),
      'screenshot-ocr': () => actions.screenshotToText(),
      'image-ocr': () => actions.imageToText(),
      snippets: () => actions.openSnippets(),
      'ask-selection': () => actions.askSelection(),
      outline: () => actions.toggleOutline(),
      'filter-lines': () => actions.toggleFilter(),
      'macro-record': () => actions.toggleRecording(),
      'macro-play': () => actions.playMacro(),
      'macro-run': () => actions.runMacro(),
      find: () => actions.run('find'),
      replace: () => actions.run('replace'),
      'goto-line': () => actions.run('gotoLine'),
      'find-in-files': () => setPanel('search'),
      'ask-find': () => (askReady() ? setDialog({ type: 'quickOpen', query: '? ' }) : toast('Find by asking needs a model that answers at once: Settings → Model.', { kind: 'error', action: { label: 'Settings', run: () => actions.showSettings() } })),
      'ask-results': () => (askRun ? setPanel((p) => (p === 'ask' ? null : 'ask')) : actions.command('ask-find')),
      'goto-definition': () => actions.goToDefinition(),
      'find-usages': () => actions.findUsages(),
      'rename-symbol': () => actions.renameSymbol(),
      'quick-fix': () => actions.quickFix(),
      'organize-imports': () => actions.organizeImports(),
      'language-servers': () => actions.showLanguageServers(),
      'goto-symbol': () => actions.gotoSymbol(),
      'goto-symbol-all': () => actions.gotoSymbolAll(),
      'command-palette': () => actions.commandPalette(),
      'git-compare': () => actions.compareWithHead(),
      'git-history': () => actions.gitHistory(),
      'git-file-history': () => actions.fileHistory(),
      'git-panel': () => actions.toggleGit(),
      'git-init': () => actions.gitInit(),
      'server-tinta': () => actions.serverTinta(),
      dockerize: () => actions.dockerize(),
      'archive-extract': () => actions.inFolders('extract'),
      'mirror-upload': () => actions.mirrorCommand('upload'),
      'mirror-download': () => actions.mirrorCommand('download'),
      'mirror-compare': () => actions.mirrorCommand('compare'),
      'mirror-sync': () => actions.mirrorCommand('sync'),
      'mirror-history': () => actions.mirrorHistory(),
      'archive-compress': () => actions.inFolders('compress'),
      tasks: () => actions.showTasks(),
      'project-settings': () => actions.projectSettings(),
      'git-branch': () => actions.chooseBranch(),
      'git-fetch': () => actions.gitQuick('fetch'),
      'git-pull': () => actions.gitQuick('pull'),
      'git-push': () => actions.gitQuick('push'),
      'git-ask': () => actions.gitAssist(),
      'assist-files': () => actions.assistFiles(),
      'git-stage-change': () => {
        const ctx = hostRef.current?.codeContext();
        if (ctx?.key) actions.stageChangeAt(ctx.key, hostRef.current.cursorLine(ctx.key) || 1);
      },
      'git-revert-change': () => actions.revertChangeAt(),
      'git-show-change': () => actions.showChangeAt(),
      'git-next-change': () => actions.gotoChange(1),
      'git-prev-change': () => actions.gotoChange(-1),
      'conflict-next': () => actions.nextConflict(1),
      'conflict-prev': () => actions.nextConflict(-1),
      'conflict-accept-current': () => actions.resolveConflictHere('ours'),
      'conflict-accept-incoming': () => actions.resolveConflictHere('theirs'),
      'conflict-accept-both': () => actions.resolveConflictHere('both'),
      'conflict-compare': () => actions.compareConflict(),
      'conflict-merge-view': () => actions.openMergeView(),
      'conflict-merge-model': () => actions.mergeConflictWithModel(),
      'git-blame-file': () => actions.toggleBlameColumn(),
      'git-blame-toggle': () => actions.toggleInlineBlame(),
      problems: () => actions.toggleProblems(),
      'indent-spaces': () => actions.setIndent({ tabs: false }),
      'indent-tabs': () => actions.setIndent({ tabs: true }),
      'indent-to-spaces': () => actions.convertIndent(false),
      'indent-to-tabs': () => actions.convertIndent(true),
      'indent-detect': () => actions.setIndent(null),
      'indent-guides': () => saveSettings({ indentGuides: getSettings().indentGuides === false }),
      'bracket-colors': () => saveSettings({ bracketColors: getSettings().bracketColors === false }),
      'sticky-scroll': () => saveSettings({ stickyScroll: getSettings().stickyScroll === false }),
      // Turned on: back to as usual where that shows them (then phones still leave them out).
      'breadcrumbs-toggle': () => saveSettings({ breadcrumbs: crumbsShown(getSettings()) ? false : PHONE_QUERY() ? true : null }),
      'breadcrumbs-focus': () => hostRef.current?.focusCrumbs() || toast(getSettings().breadcrumbs === false ? 'The breadcrumbs are off: turn them on in View → Breadcrumbs or Settings → Editor.' : 'Open a file first: the breadcrumbs show where you are in it.'),
      'minimap-toggle': () => saveSettings({ minimap: minimapShown(getSettings().minimap, { desktop: isDesktopApp() }) ? false : isDesktopApp() ? null : true }),
      'next-edits-toggle': () => {
        const s = getSettings();
        saveSettings({ nextEdits: !s.nextEdits });
        toast(s.nextEdits ? 'Next-edit suggestions are off.' : s.llm.enabled && s.llm.provider !== 'async' ? 'Next-edit suggestions are on: edit, pause, then Tab goes to the next edit and Tab makes it.' : 'Next-edit suggestions are on, but they need a model that answers at once (Settings → Model).', { key: 'next-edits' });
      },
      assistant: () => setPanel((p) => (p === 'assistant' ? null : 'assistant')),
      sync: () => {
        hostRef.current?.flushAll();
        syncNow();
      },
      settings: () => setView('settings'),
      'keys-settings': () => {
        setView('settings');
        setTimeout(() => document.getElementById('keys')?.scrollIntoView({ block: 'start' }), 60);
      },
      'tinta-command': () => {
        setView('settings');
        setTimeout(() => document.getElementById('tinta-command')?.scrollIntoView({ block: 'start' }), 60);
      },
      'toggle-sidebar': () => setSidebar((s) => !s),
      'toggle-wrap': () => actions.toggleWrap(),
      'text-larger': () => actions.textSize(1),
      'text-smaller': () => actions.textSize(-1),
      'text-reset': () => actions.textSize(0),
      'read-aloud': () => actions.readAloud(),
      flush: async () => {
        hostRef.current?.flushAll();
        // The Terminals tabs' records first (saveTerminalsTabs brings them up to date at once), then
        // the store writes them: the other way round, a terminal closed just before quitting came back.
        const terminalsSaved = saveTerminalsTabs().catch(() => {});
        await Promise.all([flush(), chats.flush().catch(() => {}), terminalsSaved]);
        if (store.pendingCount()) await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 5000))]);
        window.desktop.closeReady?.();
      },
      format: () => actions.formatDocument(),
      preview: () => actions.togglePreview(),
      'preview-scripts': () => actions.previewScripts(),
      help: () => setDialog((d) => (d?.type === 'help' ? null : { type: 'help' })),
      'help-guide': () => setDialog({ type: 'help', tab: 'guide' }),
      'help-ask': () => actions.openAssist({ mode: 'help' }),
      'model-chats': () => actions.showChats(),
      'compare-with': () => actions.compareWith(),
      'compare-clipboard': () => actions.compareWithClipboard(),
      'compare-folders': () => (getSettings().folder ? actions.compareFolders(getSettings().folder) : toast('Open a folder in Folders first (Ctrl+Shift+E), then compare it with another one.')),
      'two-panes': () => (getSettings().folder ? actions.twoPanes(getSettings().folder) : toast('Open a folder in Folders first (Ctrl+Shift+E), then open it in two panes with another one.')),
      'compare-saved': () => actions.showSavedCompares(),
    };
    if (run[command]) return run[command]();
    // Editing commands (editor.js COMMANDS): upper case, sort lines, duplicate line…
    actions.run(command);
  };

  // Desktop menu commands.
  useEffect(() => {
    if (!window.desktop?.onCommand) return;
    return window.desktop.onCommand(async (command) => {
      if (command.startsWith('route:')) {
        location.hash = command.slice(6);
        return;
      }
      actions.command(command);
    });
  }, []);

  // Drop files onto the window to add them.
  useEffect(() => {
    const over = (e) => e.dataTransfer?.types?.includes('Files') && e.preventDefault();
    const drop = (e) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      // A tab dragged out and dropped back here is not added again; files from the folders view open.
      if (isOwnDrop(e.dataTransfer)) {
        const paths = draggedTab() ? [] : draggedPaths();
        dropped();
        for (const path of paths.filter((p) => opensHere(p))) actions.openDiskPath(path, { report: paths.length === 1 });
        return;
      }
      actions.importFiles([...e.dataTransfer.files]);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);

  const projects = projectList(store.live(), store.projects());
  const projectsByKey = new Map(projects.map((p) => [p.key, p]));
  const scoped = store.live().filter((f) => matchesScope(f, settings.projectScope, projectsByKey));
  const docs = store.docs();
  const scopedDocs = docs.filter((d) => matchesScope(d, settings.projectScope, projectsByKey));
  const narrow = isNarrow();

  // Android's Back: what is open on top closes first; with nothing open, the app goes to the
  // background (as Home). Escape closes most things (menus, dialogs, the find bar); the rest here.
  const backState = useRef({});
  backState.current = { view, dialog, panel, assist, compare, previewFull, sidebar, terminalShown, lineMenu };
  useEffect(
    () =>
      window.desktop?.android?.onBack(() => {
        const focus = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
        const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        focus.dispatchEvent(esc);
        if (esc.defaultPrevented) return true;
        const s = backState.current;
        if (s.lineMenu) setLineMenu(null);
        else if (s.dialog) setDialog(null);
        else if (s.assist) setAssist(false);
        else if (s.compare) setCompare(null);
        else if (s.panel) setPanel(null);
        else if (s.view !== 'editor') setView('editor');
        else if (s.previewFull) setPreviewFull(false);
        else if (s.terminalShown) setTerminalShown(false);
        else if (s.sidebar && isNarrow()) setSidebar(false);
        else return false;
        return true;
      }),
    [],
  );

  // ---- The panes beside the main one: their handles, heads, and tabs dropped onto them ----
  // The handle after pane `i` (0: the main one): it and the next share their width (setting paneSizes, per number of panes).
  const paneHandle = (i) => html`<${Splitter} key=${`pane-handle-${i}`} className="pane-resize" label=${`Resize panes ${i + 1} and ${i + 2}`}
    onStart=${() => {
      const els = [editorEl.current, ...paneEls.current.slice(0, shownPanes.length).map((el) => el?.parentElement)];
      paneDrag.current = { width: Math.max(1, (areaEl.current?.clientWidth ?? 1) - shownPanes.length * 6), start: [...paneShares], shares: [...paneShares], els };
    }}
    onMove=${(delta) => {
      const d = paneDrag.current;
      d.shares = dragSizes(d.start, i, delta / d.width);
      d.els.forEach((el, j) => el?.style.setProperty('flex', `${d.shares[j]} 1 0px`));
    }}
    onEnd=${() => saveSettings({ paneSizes: withSizes(getSettings().paneSizes, paneShares.length, paneDrag.current.shares) })}
    onReset=${() => saveSettings({ paneSizes: withSizes(getSettings().paneSizes, paneShares.length, evenSizes(paneShares.length)) })} />`;
  // A tab dragged over the editor (from the tab bar; on the desktop, a file drag of our own): which pane it would go to.
  const tabDragged = (e) => Boolean(e.dataTransfer?.types?.includes('text/x-tab') || draggedTab());
  const overArea = (e) => {
    if (!tabDragged(e) || isNarrow() || view !== 'editor' || compare) return;
    setTabOver(true);
    clearTimeout(tabOverTimer.current);
    tabOverTimer.current = setTimeout(() => (setTabOver(false), setPaneDrop(null)), 250);
  };
  const paneDropProps = (target) => ({
    onDragOver: (e) => {
      if (!tabDragged(e) || isNarrow()) return;
      e.preventDefault();
      if (paneDrop !== target) setPaneDrop(target);
    },
    onDrop: (e) => {
      const key = e.dataTransfer.getData('text/x-tab') || (isOwnDrop(e.dataTransfer) && draggedTab());
      setPaneDrop(null);
      setTabOver(false);
      if (!key) return;
      e.preventDefault();
      e.stopPropagation();
      dropped();
      actions.openInPane(key, target);
    },
  });
  const paneView = (p, i) => {
    const kind = kindOfKey(p.key) ?? 'synced';
    return html`<div key=${`pane-${i}`} class="side-pane kind-${kind} ${settings.whereFrame ? 'framed' : ''} ${paneDrop === i + 1 ? 'drop-here' : ''}" style=${{ flex: `${paneShares[i + 1]} 1 0px` }}
        role="region" aria-label=${`Pane ${i + 2}: ${p.name}`} ...${paneDropProps(i + 1)}>
      <div class="side-head" onMouseDown=${(e) => !e.target.closest('button') && setTimeout(() => hostRef.current?.focusPane(i + 1), 0)}>
        <span class="side-no" title=${`Pane ${i + 2}: Ctrl+${i + 2} puts the cursor here`}>${i + 2}</span>
        <${Icon} name=${KINDS[kind]?.icon ?? 'file'} size=${14} class="side-kind" />
        <span class="side-name" title=${p.k.kind === 'disk' ? p.tab.path : p.name}>${p.name}</span>
        ${p.unsaved && html`<span class="tab-dot" title=${p.file ? 'Not synced yet' : 'Not saved'} />`}
        <span class="spacer" />
        <button type="button" class="icon-btn sm" aria-label=${`Show ${p.name} in the main pane`} title="Swap with the main pane" onClick=${() => actions.openInPane(p.key, 0)}><${Icon} name="rotate" size=${15} /></button>
        <button type="button" class="icon-btn sm" aria-label=${`Close pane ${i + 2}`} title="Close this pane (its tab stays open)" onClick=${() => actions.closePane(i + 1)}><${Icon} name="x" size=${15} /></button>
      </div>
      <div class="side-host" ref=${(el) => (paneEls.current[i] = el)} />
    </div>`;
  };

  // The editor view stays mounted (CodeMirror lives in it) and is only hidden while Settings is open.
  // The handle between the text and the preview: the editor's share of the width.
  const splitHandle = (label) => html`<${Splitter} className="pane-resize" label=${label}
    onStart=${() => {
      const area = areaEl.current;
      splitDrag.current = { width: area.clientWidth || 1, start: area.querySelector(':scope > .editor-host').offsetWidth, ratio: settings.splitRatio };
    }}
    onMove=${(delta) => {
      const { width, start } = splitDrag.current;
      splitDrag.current.ratio = Math.max(0.15, Math.min(0.85, (start + delta) / width));
      areaEl.current.style.setProperty('--split', `${(splitDrag.current.ratio * 100).toFixed(2)}%`);
    }}
    onEnd=${() => saveSettings({ splitRatio: Math.round(splitDrag.current.ratio * 1000) / 1000 })}
    onReset=${() => saveSettings({ splitRatio: 0.5 })} />`;

  // Touch screens: a terminal in use (a Terminals tab open, or one with the keys) gets the keys row
  // in the status bar's place (setting terminalKeys).
  const keysHost =
    terminalsAvailable() && coarse && settings.terminalKeys !== false && (terminalFocus || activeTerminalsTab())
      ? (terminalOfElement(document.activeElement)?.host ?? activeTerminalsTab() ?? PANEL)
      : null;
  const keysShown = keysHost && terminals(keysHost).length > 0 && !(keysHost === PANEL && !terminalShown) ? keysHost : null;
  return html`<div class="app ${sidebar ? 'with-sidebar' : ''} ${panel ? 'with-panel' : ''} view-${view}" style=${settings.sidebarWidth ? { '--sidebar': `${settings.sidebarWidth}px` } : {}}>
    <header class="topbar">
      <button type="button" class="icon-btn" aria-label="Files" title="Files (Ctrl+B)" aria-pressed=${sidebar} onClick=${() => setSidebar(!sidebar)}><${Icon} name="sidebar" /></button>
      <span class="brand"><span class="brand-mark"><${Icon} name="code" size=${16} /></span><span class="brand-name">Tinta</span></span>
      <button type="button" class="quick-open-btn" onClick=${() => setDialog({ type: 'quickOpen' })}>
        <${Icon} name="search" size=${16} /><span>Open a file…</span><kbd>Ctrl P</kbd>
      </button>
      <span class="spacer" />
      <button type="button" class="icon-btn" aria-label="New file" title="New file (Alt+N)" onClick=${() => actions.newFile()}><${Icon} name="plus" /></button>
      ${dictationSupported() && html`<button type="button" class="icon-btn ${dictating ? 'on' : ''}" aria-label="Voice note" title=${dictating ? 'Stop dictating' : 'Dictate: into this file, or a new note'} aria-pressed=${Boolean(dictating)}
        onClick=${() => (dictating ? actions.stopDictation() : actions.startDictation())}><${Icon} name="mic" /></button>`}
      <button type="button" class="icon-btn" aria-label="Find in files" title="Find in files (Ctrl+Shift+F)" aria-pressed=${panel === 'search'} onClick=${() => actions.togglePanel('search')}><${Icon} name="search" /></button>
      ${settings.llm.enabled && html`<button type="button" class="icon-btn" aria-label="Assistant" title="The model (Ctrl+Shift+A)" aria-pressed=${panel === 'assistant'} onClick=${() => actions.togglePanel('assistant')}><${Icon} name="sparkle" /></button>`}
      <${SyncBadge} sync=${sync} compact=${narrow} />
      <button type="button" class="icon-btn help-btn" aria-label="Help" title="Help: commands, shortcuts and the guide (F1)" onClick=${() => actions.command('help')}><${Icon} name="help" /></button>
      <button type="button" class="icon-btn" aria-label="Settings" title="Settings" aria-pressed=${view === 'settings'} onClick=${() => setView(view === 'settings' ? 'editor' : 'settings')}><${Icon} name="settings" /></button>
    </header>

    ${sidebar && html`<${Sidebar} files=${scoped} docs=${scopedDocs} allFiles=${store.live()} projects=${projects} settings=${settings} activeKey=${activeKey} openKeys=${store.session.open} actions=${actions} />`}
    ${sidebar && narrow && html`<div class="scrim" onClick=${() => setSidebar(false)} />`}

    <main class="main">
      ${view === 'settings' && html`<${SettingsView} settings=${settings} sync=${sync} actions=${actions} />`}
      <div class="editor-view" hidden=${view === 'settings'}>
        <${TabBar} session=${store.session} projects=${projects} settings=${settings} actions=${actions} />
        ${activeKey && !activeCompare && html`<${FileBar} file=${activeFile} repo=${activeRepo} disk=${activeDisk} sealed=${activeSealed} locked=${activeLocked ? { open: lockOpen } : null} vault=${vaultShown} projects=${projects} language=${languageName} sync=${sync}
          canPreview=${Boolean(previewType) && !diagramShown} preview=${showPreview} settings=${settings} run=${diagramShown ? null : runInfo()} actions=${actions}
          diagram=${diagramTab ? { shown: diagramShown, editor: diagramsHere !== false, exports: diagramsHere !== false && Boolean(activeDisk && window.desktop?.folders && !isContentPath(activeDisk.path)) } : null} />`}
        ${activeKey && filterKeys.has(activeKey) && !compare && !textGone &&
        html`<${FilterBar} key=${activeKey} tabKey=${activeKey} actions=${actions} onClose=${actions.toggleFilter} />`}
        ${dictating && dictating === activeKey && html`<${DictationBar} lang=${settings.dictationLang} onPhrase=${actions.dictate} onStop=${actions.stopDictation} />`}
        ${typingJob && html`<${TypeOutPanel} job=${typingJob} onStop=${() => window.desktop?.typing?.stop()} />`}
        <div class="editor-row">
        <div class="editor-area ${showPreview ? 'split' : ''} ${showPreview && previewFull ? 'preview-full' : ''} ${shownPanes.length ? 'panes-split' : ''} ${compare ? 'comparing' : ''} ${settings.whereFrame && activeKey ? 'framed' : ''}"
          data-kind=${kindOfKey(activeKey) ?? undefined} ref=${areaEl} style=${{ '--split': `${((settings.splitRatio || 0.5) * 100).toFixed(2)}%` }} onDragOver=${overArea}>
          <div class="editor-host ${paneDrop === 0 ? 'drop-here' : ''}" ref=${editorEl} style=${shownPanes.length ? { flex: `${paneShares[0]} 1 0px` } : undefined} ...${shownPanes.length || tabOver ? paneDropProps(0) : {}} />
          ${assist && !gitAssist && !filesAssist && ((activeKey && !activeCompare) || assistStart) && view === 'editor' && !compare && !textGone && html`<${AssistWithScope} key=${`${activeKey}:${assistStart?.id ?? 0}`} fileName=${activeName} start=${assistStart} hasFile=${Boolean(activeKey) && !activeEncrypted} chatKey=${activeKey && !activeEncrypted && !activeCompare ? activeKey : null} actions=${actions} onClose=${() => (setAssist(false), setAssistStart(null), hostRef.current?.focus())} />`}
          ${gitAssist && view === 'editor' && html`<${GitAssist} key=${gitAssist.id} dir=${gitAssist.dir} start=${gitAssist.start} actions=${actions} onClose=${() => (setGitAssist(null), hostRef.current?.focus())} />`}
          ${filesAssist && !gitAssist && view === 'editor' && html`<${FilesAssist} key=${filesAssist.id} target=${filesAssist.target} start=${filesAssist.start} actions=${actions} onClose=${() => (setFilesAssist(null), hostRef.current?.focus())} />`}
          ${!assist && !gitAssist && !filesAssist && modelReady && settings.assistBubble && activeKey && !activeCompare && !compare && !textGone && !activeEncrypted && !docShown && !diagramShown && !typingJob && html`<${AssistBubble} onOpen=${() => setAssist(true)} />`}
          ${shownPanes.flatMap((p, i) => [paneHandle(i), paneView(p, i)])}
          ${tabOver && panesOn && store.session.panes.length < MAX_EXTRA &&
          html`<div class="pane-drop-new ${paneDrop === 'new' ? 'on' : ''}" ...${paneDropProps('new')}><${Icon} name="columns" size=${16} /><span>New pane</span></div>`}
          ${compare && html`<${CompareView} key=${compare.sha ?? compare.left.label} compare=${compare} settings=${settings} onClose=${() => setCompare(null)} />`}
          ${showPreview && !previewFull && splitHandle('Resize the preview')}
          ${showPreview && html`<${Preview} key=${activeKey} kind=${previewType} name=${activeName} text=${activeText()}
            run=${previewType === 'html' ? actions.previewRun(activeKey) : null} onBrowser=${activeDisk && !isRemotePath(activeDisk.path) ? () => actions.openInBrowser(activeDisk.path) : undefined}
            full=${previewFull} onFull=${isNarrow() ? undefined : () => setPreviewFull(!previewFull)} onClose=${actions.togglePreview}
            readKey=${`preview:${activeKey}`} textHidden=${previewFull || isNarrow()} onReader=${(r) => (previewReader = r)}
            onToggle=${(next) => {
              // A locked file's text goes through its editor (sealed before it is stored).
              if (activeLocked) return void hostRef.current?.setTextAsEdit(activeKey, next);
              if (activeFile) store.setText(activeFile.id, next);
              else if (activeDisk) store.setDiskText(activeDisk.path, next, { urgent: true });
              else store.setRepoText(activeRepo.path, next);
              hostRef.current?.replaceText(activeKey, next);
            }}
            onGoTo=${(line, column) => {
              actions.togglePreview();
              setTimeout(() => hostRef.current?.reveal(line, column, 1), 60);
            }} />`}
          ${activeSealed && html`<${LockedFile} file=${activeFile} actions=${actions} />`}
          ${vaultShown &&
          html`<${VaultView} key=${activeKey} name=${activeName} text=${locks.plainOf(activeKey)} genOptions=${settings.passwordGen} onGenOptions=${(o) => saveSettings({ passwordGen: o })}
            actions=${actions} onSave=${(text) => actions.saveVaultText(activeKey, text)} intent=${vaultIntent?.key === activeKey ? vaultIntent : null} onIntentTaken=${() => setVaultIntent(null)} />`}
          ${lockShown &&
          html`<${LockScreen} key=${activeKey} name=${activeFile ? activeName : innerName(activeName)} where=${placeOfKey(activeKey)} relock=${Boolean(locks.headerOf(activeKey)?.relock)}
            onUnlock=${(password, opts) => actions.unlockTab(activeKey, password, opts)} onClose=${() => actions.close(activeKey)} />`}
          ${activeCompare && view === 'editor' && !isTerminalsRecord(activeCompare) && html`<${CompareTab} key=${activeKey} id=${active.id} record=${activeCompare} settings=${settings} actions=${actions} />`}
          ${activeCompare && view === 'editor' && isTerminalsRecord(activeCompare) && html`<${TerminalsTab} key=${activeKey} id=${active.id} record=${activeCompare} settings=${settings} actions=${actions} />`}
          ${docShown &&
          activeRepo?.doc &&
          html`<${DocumentView} key=${activeKey} name=${activeRepo.name} kind=${activeRepo.doc} load=${() => repoBytes(activeRepo.path)}
            bookmarkKey=${activeKey} readKey=${activeKey} onReader=${(r) => (docReader = r)} />`}
          ${docShown &&
          activeDisk?.doc &&
          html`<${DocumentView} key=${`${activeKey}:${activeDisk.mtimeMs}:${activeDisk.reloads ?? 0}`} name=${activeDisk.name} kind=${activeDisk.doc} version=${activeDisk.mtimeMs}
            load=${() => window.desktop.disk.readBytes(activeDisk.path)} onText=${(text) => actions.documentText(activeDisk.path, text)}
            onOpenOutside=${() => actions.openOutside(activeDisk.path)} bookmarkKey=${activeDisk.path} readKey=${activeKey} onReader=${(r) => (docReader = r)} />`}
          ${diagramShown &&
          html`<${DiagramView} key=${activeKey} name=${activeName} text=${activeText()} readOnly=${Boolean(activeDisk && diskReadOnly(activeDisk))}
            dark=${resolvedTheme(settings.theme) === 'dark'} lang=${diagramLang(settings.diagramLanguage, navigator.language)}
            onText=${(xml) => actions.diagramText(activeKey, xml)} onCommand=${actions.diagramCommand} onAsText=${(line) => actions.diagramAsText(activeKey, true, line)}
            onReady=${(api) => (diagramApi = api && { ...api, key: activeKey })} />`}
          ${!activeKey && html`<${Welcome} actions=${actions} desktop=${diskAvailable()} hasFiles=${store.live().length + docs.length > 0} configured=${isLocal(settings) || isSyncConfigured(settings)} />`}
        </div>
        ${terminalShown && terminalBeside && html`<${TerminalPanel} side="right" settings=${settings} actions=${actions} onHide=${() => (setTerminalShown(false), focusMain())} />`}
        </div>
        ${terminalShown && !terminalBeside && !(coarse && activeTerminalsTab()) && html`<${TerminalPanel} settings=${settings} actions=${actions} onHide=${() => (setTerminalShown(false), focusMain())} />`}
        <${ReadAloudBar} />
        ${keysShown
          ? html`<${TerminalKeys} host=${keysShown} actions=${actions} />`
          : editing && activeKey && !textGone && !compare && !activeCompare && hostRef.current
          ? html`<${EditBar} host=${hostRef.current} actions=${actions} save=${activeDisk ? 'Save' : isLocal(settings) ? null : 'Sync'} />`
          : html`<${CursorStatusBar} recording=${recording} big=${big && Boolean(activeKey) && !docShown && !diagramShown} showCursor=${Boolean(activeKey && !docShown && !diagramShown && !vaultShown && !activeCompare && !lockShown)} language=${vaultShown ? '' : languageName} diagram=${diagramShown} vault=${vaultShown} file=${activeFile} repo=${activeRepo} disk=${activeDisk} settings=${settings} sync=${sync} actions=${actions} group=${activeGroup}
          terminalsTab=${activeTerminalsTab() ? { size: terminalFontSize(), usual: TERMINAL_FONT, min: MIN_TERMINAL_FONT, max: MAX_TERMINAL_FONT } : null} terminals=${terminalsAvailable() ? { count: terminalCount, shown: terminalShown } : null}
          comments=${activeKey && !activeCompare && !textGone ? { count: actions.commentCount(activeKey), open: panel === 'comments' } : null}
          problems=${settings.problems !== false && activeKey ? problems[activeKey] : null} problemsOpen=${panel === 'problems'}
          lsp=${activeKey && settings.languageServers !== false ? lspRef.current?.statusOf(activeKey) : null} lspOpen=${panel === 'servers'}
          git=${activeKey && gitHeads[activeKey] ? { ...gitHeads[activeKey], changes: hostRef.current?.gitChanges(activeKey)?.changes ?? null } : null}
          debug=${debugRef.current?.active() ? { status: debugRef.current.run.status, text: debugStatus(debugRef.current.run), label: debugRef.current.run.label, tick: debugTick } : null} debugOpen=${panel === 'debug'}
          project=${activeDisk && !activeDisk.doc ? projectFiles.now(activeDisk.path) : null} />`}
      </div>
    </main>
    ${lineMenu && hostRef.current && html`<${LineMenu} key=${`${lineMenu.key}:${lineMenu.top}:${lineMenu.x}`} at=${lineMenu} host=${hostRef.current} actions=${actions} onClose=${() => setLineMenu(null)} />`}

    ${panel === 'folderSearch' && folderSearchDir && window.desktop?.folders && html`<${FolderSearchPanel} key=${folderSearchDir} dir=${folderSearchDir} actions=${actions} onClose=${() => setPanel(null)} />`}
    ${panel === 'servers' && lspRef.current && html`<${LanguageServersPanel} lsp=${lspRef.current} tick=${lspTick} actions=${actions} onClose=${() => setPanel(null)} />`}
    ${panel === 'references' && refs && html`<${ReferencesPanel} refs=${refs} actions=${actions} onClose=${() => setPanel(null)} />`}
    ${panel === 'usages' && usagesOf && activeKey && !textGone && html`<${UsagesPanel} word=${usagesOf.word} name=${activeName} fileKey=${activeKey} text=${activeText()} actions=${actions} onClose=${() => setPanel(null)} />`}
    ${panel === 'tests' && html`<${TestsPanel} run=${testRun} actions=${actions} onClose=${() => setPanel(null)} />`}
    ${panel === 'debug' && debugRef.current && html`<${DebugPanel} dbg=${debugRef.current} tick=${debugTick} settings=${settings} actions=${actions} onClose=${() => setPanel(null)} />`}
    ${panel === 'comments' && activeKey && !activeCompare &&
    html`<${CommentsPanel} key=${activeKey} name=${activeName} fileKey=${activeKey} comments=${actions.commentsShown(activeKey)} actions=${actions} canAsk=${askReady()}
      why=${actions.commentsWhy(activeKey)} onClose=${() => setPanel(null)} />`}
    ${commentCard &&
    html`<${CommentCard} key=${`${commentCard.key}:${commentCard.ids?.join(',') ?? 'new'}`} card=${commentCard} comments=${actions.commentsShown(commentCard.key)} actions=${actions} canAsk=${askReady()}
      onClose=${(back) => (setCommentCard(null), back && hostRef.current?.focusKey(commentCard.key))} />`}
    ${panel === 'problems' && activeKey && !textGone && html`<${ProblemsPanel} name=${activeName} fileKey=${activeKey} problems=${settings.problems !== false ? problems[activeKey] : null} actions=${actions} onClose=${() => setPanel(null)} />`}
    ${panel === 'search' && html`<${SearchPanel} key=${searchSeed?.at ?? 0} seed=${searchSeed} files=${scoped} docs=${scopedDocs} allFiles=${store.live()} allDocs=${docs} openKeys=${store.session.open} settings=${settings} actions=${actions} onClose=${() => setPanel(null)} />`}
    ${panel === 'history' && activeKey && (activeFile || activeRepo) && html`<${HistoryPanel} key=${activeKey} selected=${compare?.sha}
      target=${{ key: activeKey, kind: activeFile ? 'file' : 'repo', id: activeFile?.id, path: activeRepo?.path, name: activeName, dirty: activeFile?.dirty || activeRepo?.dirty }}
      actions=${actions} onClose=${() => setPanel(null)} />`}
    ${panel === 'outline' && activeKey && (activeFile || activeRepo || activeDisk) && !textGone &&
    html`<${CursorOutline} name=${activeName} text=${activeText()} language=${languageName} fileId=${activeFile?.id}
      actions=${actions} onClose=${() => setPanel(null)} />`}
    ${panel === 'assistant' && html`<${AssistantPanel} key=${`${assistantFound?.at ?? 0}:${libraryChat?.at ?? 0}`} files=${scoped} docs=${scopedDocs} activeFile=${activeFile} activeRepo=${activeRepo} asked=${assistantFound} resume=${libraryChat?.id ?? null} settings=${settings} actions=${actions} onClose=${() => (setPanel(null), setLibraryChat(null))} />`}
    ${panel === 'ask' && html`<${AskPanel} key=${askRun?.id} run=${askRun} actions=${actions} onClose=${() => (actions.stopAskFind(), setPanel(null))} />`}

    ${dialog?.type === 'quickOpen' &&
    html`<${QuickOpen} files=${store.live()} docs=${docs} openTabs=${openDiskTabs()} actions=${actions} initial=${dialog.query ?? ''} symbols=${() => (activeKey ? (hostRef.current?.codeContext()?.symbols ?? []) : [])}
      onAsk=${askReady() ? (q) => actions.askFind(q) : null}
      roots=${folderRoots(settings)} hidden=${Boolean(settings.showHidden)} projects=${projects} plainIcons=${settings.fileIcons === false}
      onSymbol=${(entry) => actions.revealSymbol(entry)} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'gitInit' && html`<${GitInitDialog} dir=${dialog.dir} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'serverTinta' && html`<${ServerTintaDialog} id=${dialog.id} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'dockerize' && html`<${DockerizeDialog} dir=${dialog.dir} fromFile=${Boolean(dialog.fromFile)} canAsk=${askReady()} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'compareFolder' && html`<${CompareFolderDialog} other=${dialog.other} side=${dialog.side} panes=${dialog.panes} openServer=${dialog.openServer} onPick=${dialog.onPick} actions=${actions} onClose=${() => setDialog(null)}
      onNewServer=${() => actions.editServer({}, { back: { ...dialog, openServer: '' }, onSaved: (conn) => setDialog({ ...dialog, openServer: conn.id }) })} />`}
    ${dialog?.type === 'saveCompare' && html`<${SaveCompareDialog} id=${dialog.id} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'terminalCommands' && html`<${TerminalCommandsDialog} text=${dialog.text} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'saveTerminalSession' && html`<${SaveTerminalSessionDialog} id=${dialog.id} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'terminalSessions' && html`<${SavedTerminalSessionsDialog} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${terminalMenu && html`<${Menu} at=${terminalMenu.at} label="Terminals" items=${terminalMenu.items} onClose=${() => setTerminalMenu(null)} />`}
    ${dialog?.type === 'savedCompares' && html`<${SavedComparesDialog} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'compare' && activeKey &&
    html`<${ComparePicker} ...${compareSources()} roots=${folderRoots(settings)} hidden=${Boolean(settings.showHidden)} detailOf=${placeOfPath} plainIcons=${settings.fileIcons === false}
      onPick=${(entry) => actions.compareWithEntry(entry)} onBrowse=${() => actions.compareBrowse()} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'palette' && html`<${CommandPalette} initial=${dialog.query ?? ''} onRun=${(c) => setTimeout(() => actions.command(c.id), 0)} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'symbols' && html`<${SymbolSearch} files=${store.live()} roots=${folderRoots(settings)} servers=${settings.languageServers !== false ? lspRef.current : null} initial=${dialog.query ?? ''} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'workspaceEdit' && html`<${WorkspaceEditDialog} title=${dialog.title} entries=${dialog.entries} rel=${(p) => relInFolders(p, settings)} onDone=${dialog.onDone} />`}
    ${dialog?.type === 'tasks' &&
    html`<${TasksDialog} dirs=${dialog.dirs} place=${(d) => (isRemotePath(d) ? (server(remoteParts(d).id)?.name ?? 'Server') : KINDS.disk.label)} onRun=${(g, t) => actions.runTask(g, t)} onTrust=${(path) => actions.trustProject(path)} onClose=${() => setDialog(null)} />`}
    ${panel === 'git' && gitDir && html`<${GitPanel} key=${gitDir} dir=${gitDir} tick=${gitTick} actions=${actions} onClose=${() => setPanel(null)} />`}
    ${dialog?.type === 'branches' && html`<${BranchDialog} dir=${dialog.dir} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${gitMenu &&
    html`<${Menu} label="This change" at=${{ x: gitMenu.x, y: gitMenu.y }} onClose=${() => setGitMenu(null)}
      items=${[
        { key: 'stage', label: 'Stage this change', icon: 'plus', hint: 'Only this block goes into the next commit', run: () => actions.stageChangeAt(gitMenu.key, gitMenu.line) },
        !hostRef.current?.stateOf(gitMenu.key)?.readOnly && { key: 'revert', label: 'Revert this change', icon: 'undo', hint: 'Back to the last commit’s lines; Ctrl+Z brings yours back', run: () => actions.revertChangeAt(gitMenu.key, gitMenu.line) },
        { key: 'show', label: 'Show the change', icon: 'eye', hint: 'The last commit’s lines under it', run: () => actions.showChangeAt(gitMenu.key, gitMenu.line) },
        { separator: true },
        { key: 'compare', label: 'Compare with the last commit', icon: 'compare', run: () => actions.compareWithHead(gitMenu.key.slice(2)) },
        { key: 'panel', label: 'The Git panel', icon: 'branch', hint: 'Ctrl+Shift+G', run: () => actions.toggleGit(parentDir(gitMenu.key.slice(2))) },
      ]} />`}
    ${blameCard && html`<${BlameCard} key=${blameCard.id} card=${blameCard} actions=${actions}
      onEnter=${() => clearTimeout(blameTimers.current.close)}
      onLeave=${() => actions.blameEvent({ kind: 'leave' })}
      onClose=${closeBlameCard} />`}
    ${crumbMenu &&
    html`<${Menu} key=${crumbMenu.id} className="crumb-menu" label=${crumbMenu.label} at=${crumbMenu.at} filter=${crumbMenu.items.length > 12} items=${crumbMenu.items} owner=${{ current: crumbMenu.owner }}
      onClose=${() => {
        const owner = crumbMenu.owner;
        setCrumbMenu(null);
        // Closed without a choice: back to the crumb it came from (the keyboard goes on from there).
        requestAnimationFrame(() => (document.activeElement === document.body || !document.activeElement) && owner?.isConnected && owner.focus());
      }} />`}
    ${bpMenu && html`<${Menu} label="Breakpoint" at=${{ x: bpMenu.x, y: bpMenu.y }} onClose=${() => setBpMenu(null)} items=${breakpointMenu(bpMenu)} />`}
    ${eolMenu && store.diskTab(eolMenu.path) && html`<${Menu} label="Line endings" className="eol-menu" at=${eolMenu.at} onClose=${() => setEolMenu(null)} items=${eolItems(eolMenu.path)} />`}
    ${textMenu && hostRef.current?.stateOf(textMenu.key) &&
    html`<${Menu} key=${`${textMenu.key}:${textMenu.x}:${textMenu.y}`} className="text-menu" label="Text actions" at=${{ x: textMenu.x, y: textMenu.y }} items=${textMenuItems(textMenu)}
      onClose=${() => {
        const { key } = textMenu;
        setTextMenu(null);
        hostRef.current?.focusKey(key);
      }} />`}
    ${codeMenu &&
    html`<${Menu} className="code-actions" label="Quick fixes and refactorings" at=${codeMenu.at} onClose=${() => (setCodeMenu(null), hostRef.current?.focus())}
      items=${codeMenu.rows.flatMap((r, i) => [
        ...(i === 0 || codeMenu.rows[i - 1].group !== r.group ? [{ heading: true, label: r.group, key: `h-${r.group}` }] : []),
        { key: `a${i}`, label: r.title, icon: r.preferred ? 'bulb' : undefined, disabled: Boolean(r.disabled), hint: r.disabled || undefined, run: () => actions.runCodeAction(codeMenu.key, r.item) },
      ])} />`}
    ${dialog?.type === 'folderGroup' && html`<${FolderGroupDialog} path=${dialog.path} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'sideBySide' && html`<${SideBySideDialog} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'lspSetup' && html`<${SetupServerDialog} missing=${dialog.missing} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'debugSetup' && html`<${SetupDebuggerDialog} missing=${dialog.missing} platform=${window.desktop?.platform ?? ''} actions=${{ ...actions, typeInTerminal: (command, cwd, connId) => actions.typeInTerminal(command, cwd, connId, { then: 'Then debug again (Alt+F5).' }) }} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'breakpoint' && html`<${BreakpointDialog} field=${dialog.field} path=${dialog.path} line=${dialog.line} value=${dialog.value} onClose=${() => (setDialog(null), hostRef.current?.focus())} onSave=${(value) => (setDialog(null), actions.setBreakpoint(dialog.path, dialog.line, { [dialog.field]: value }), hostRef.current?.focus())} />`}
    ${dialog?.type === 'renameSymbol' && html`<${RenameSymbolDialog} word=${dialog.word} onClose=${() => (setDialog(null), hostRef.current?.focus())} onRename=${(name) => (setDialog(null), actions.renameWithServer(dialog, name), hostRef.current?.focus())} />`}
    ${dialog?.type === 'declarations' && html`<${DeclarationPicker} word=${dialog.word} places=${dialog.places} roots=${folderRoots(settings)} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'ocr' && html`<${OcrDialog} images=${dialog.images} saveTo=${dialog.saveTo} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'server' && html`<${ServerDialog} conn=${dialog.conn} actions=${actions} onSaved=${dialog.onSaved} onClose=${() => setDialog(dialog.back ?? null)} />`}
    ${dialog?.type === 'sshImport' && html`<${SshImportDialog} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'mirror' && html`<${MirrorDialog} draft=${dialog.draft} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'mirrors' && html`<${MirrorsDialog} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'mirrorDeletes' && mirrorById(dialog.id) && html`<${MirrorDeletesDialog} mirror=${mirrorById(dialog.id)} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'mirrorTransfer' && mirrorById(dialog.mirrorId) && html`<${TransferDialog} mirror=${mirrorById(dialog.mirrorId)} check=${dialog.check} direction=${dialog.direction} ticked=${dialog.ticked ?? null} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'mirrorHistory' && html`<${MirrorHistoryDialog} id=${dialog.id ?? null} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'properties' && html`<${PropertiesDialog} key=${dialog.path} path=${dialog.path} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${hostKey && html`<${HostKeyDialog} info=${hostKey} onAnswer=${(ok) => (window.desktop.remote.answerHostKey(hostKey.question, ok), setHostKey(null))} />`}
    ${prompts[0] && !hostKey && html`<${PromptDialog} key=${prompts[0].question} info=${prompts[0]} onAnswer=${(answer) => answerPrompt(prompts[0], answer)} />`}
    ${dialog?.type === 'clipboard' && html`<${ClipboardHistory} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'macro' && html`<${MacroDialog} steps=${dialog.steps} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'trash' && html`<${TrashDialog} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'help' && html`<${HelpDialog} tab=${dialog.tab} query=${dialog.query} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'checklist' && store.get(dialog.id) && html`<${ChecklistDialog} file=${store.get(dialog.id)} text=${dialog.text} firstLine=${dialog.firstLine} projects=${projects} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'snippets' && html`<${SnippetPicker} selection=${dialog.selection} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'file' && store.get(dialog.id) && html`<${FileDialog} file=${store.get(dialog.id)} projects=${projects} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'share' && activeKey && html`<${ShareDialog} name=${activeName} text=${activeText()}
      comments=${actions.commentCount(activeKey) ? { count: actions.commentCount(activeKey), textWith: (mode) => actions.textWithComments(activeKey, mode) } : null}
      link=${activeFile ? fileLink(settings.appUrl, activeFile.id) : activeRepo ? `${settings.appUrl.replace(/\/?$/, '/')}#/repo/${activeRepo.path.split('/').map(encodeURIComponent).join('/')}` : ''}
      actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'send' && store.get(dialog.id) && html`<${SendDialog} file=${store.get(dialog.id)} projects=${projects} settings=${settings} actions=${actions} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'closeDisk' && store.diskTab(parseKey(dialog.key).path) &&
    html`<${CloseDiskDialog} tab=${store.diskTab(parseKey(dialog.key).path)} onClose=${() => setDialog(null)}
      onDiscard=${() => (setDialog(null), actions.close(dialog.key, { discard: true }))}
      onSave=${async () => {
        setDialog(null);
        if ((await actions.saveDisk(parseKey(dialog.key).path)) === 'saved') actions.close(dialog.key, { discard: true });
      }} />`}
    ${dialog?.type === 'newLocked' &&
    html`<${NewLockedDialog} where=${dialog.dir ? 'folder' : 'notes'} place=${dialog.dir ? placeOfPath(`${dialog.dir}/x`) : ''} vault=${Boolean(dialog.vault)} onCreate=${(o) => actions.createLocked({ ...o, dir: dialog.dir, vault: Boolean(dialog.vault) })} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'passwordGen' &&
    html`<${PasswordGeneratorDialog} options=${settings.passwordGen} onOptions=${(o) => saveSettings({ passwordGen: o })} vaultOpen=${openVaults().length > 0}
      canInsert=${Boolean(activeKey && !activeCompare && !textGone && !vaultShown && !docShown && !diagramShown)}
      insertWhy=${!activeKey || activeCompare || textGone || vaultShown ? 'Open a text file first' : isPrivateKey(activeKey) ? 'At the cursor (this file is private: locked or encrypted)' : 'At the cursor. This file is not encrypted: a vault keeps passwords safer'}
      onCopy=${(p) => actions.copySecret(p)} onInsert=${(p) => (setDialog(null), hostRef.current?.insertAtCursor(p, p.length), hostRef.current?.focus())} onKeep=${actions.passwordToVault} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'lockFile' &&
    html`<${LockFileDialog} name=${dialog.name} kind=${dialog.kind} binName=${binName()} forGood=${isAndroidApp()} onLock=${(o) => actions.lockExisting({ ...o, key: dialog.key, path: dialog.path })} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'lockPassword' &&
    html`<${ChangePasswordDialog} name=${tabName(dialog.key)} onChange=${(o) => actions.rewriteLockPassword(dialog.key, o)} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'lockRemove' &&
    html`<${RemoveLockDialog} name=${tabName(dialog.key)} onRemove=${(o) => actions.takeLockOff(dialog.key, o)} onClose=${() => setDialog(null)}
      what=${parseKey(dialog.key)?.kind === 'file'
        ? `Its text is kept${isLocal() ? '' : ' and synced'} as plain text from now on.`
        : `Its text is written as plain text to ${innerName(tabName(dialog.key))}, beside it, and the locked file goes to ${isAndroidApp() ? 'nowhere: it is deleted' : binName()}.`} />`}
    ${dialog?.type === 'mixedSave' && store.diskTab(dialog.path) &&
    html`<${MixedSaveDialog} tab=${store.diskTab(dialog.path)} onChoose=${(choice) => (setDialog(null), dialog.resolve(choice))} onClose=${() => (setDialog(null), dialog.resolve(null))} />`}
    ${dialog?.type === 'encodingSave' && store.diskTab(dialog.path) &&
    html`<${EncodingSaveDialog} tab=${store.diskTab(dialog.path)} chars=${dialog.chars} onSave=${() => (setDialog(null), dialog.resolve(true))} onClose=${() => (setDialog(null), dialog.resolve(false))} />`}
    ${dialog?.type === 'convertEol' &&
    html`<${ConvertEolDialog} paths=${dialog.paths} initial=${dialog.eol} hidden=${Boolean(settings.showHidden)} skip=${store.diskTabs().filter((t) => t.dirty).map((t) => t.path)}
      onDone=${(paths) => actions.reloadCleanDiskTabs(paths)} onClose=${() => setDialog(null)} />`}
    ${dialog?.type === 'reloadDisk' && store.diskTab(dialog.path) &&
    html`<${ReloadDiskDialog} tab=${store.diskTab(dialog.path)} onClose=${() => setDialog(null)} onReload=${() => (setDialog(null), actions.reloadDisk(dialog.path))} />`}
    ${diskAvailable() && html`<${TransfersCard} onShow=${actions.showFolder} />`}
    ${pairLink && html`<${PairWith} pairing=${pairLink} onClose=${() => setPairLink(null)} />`}
    <${RemoteAsks} />
    <${RemoteNotice} />
    <${Toasts} />
  </div>`;
}

function Welcome({ actions, hasFiles, configured, desktop }) {
  return html`<div class="welcome">
    <div class="welcome-card">
      <h1>No file open</h1>
      <p class="muted">${isLocal() ? (isAndroidApp() ? 'Every tab is saved on this device as you type.' : 'Every tab is saved on this computer as you type, next to your tracker.') : 'Every tab is saved on this device as you type and synced to your GitHub data repo, so you can read it on your phone and other computers.'}</p>
      <div class="welcome-actions">
        <button type="button" class="btn primary" onClick=${() => actions.newFile()}><${Icon} name="plus" size=${16} />New file</button>
        ${hasFiles && html`<button type="button" class="btn" onClick=${() => actions.openDialog({ type: 'quickOpen' })}><${Icon} name="search" size=${16} />Open a file</button>`}
        <button type="button" class="btn" onClick=${() => actions.openFromDisk()}><${Icon} name="upload" size=${16} />Import files</button>
        ${desktop && html`<button type="button" class="btn" title="Edit a file where it is (a log, a config file); it is not synced" onClick=${() => actions.openDiskFiles()}><${Icon} name="disk" size=${16} />Open from disk</button>`}
        ${window.desktop?.folders && html`<button type="button" class="btn" title="Browse a folder and open its files where they are; they are not synced (Ctrl+Shift+E)" onClick=${() => actions.showFolders()}><${Icon} name="folderOpen" size=${16} />Open a folder</button>`}
        ${terminalsAvailable() && !actions.terminalChoices().running && html`<button type="button" class="btn" title="A terminal on this computer, in the folder shown in Folders (Ctrl+\`)" onClick=${() => actions.showTerminals()}><${Icon} name="terminal" size=${16} />Open a terminal</button>`}
        ${terminalsAvailable() && html`<button type="button" class="btn" title="Terminals full size in a tab of their own, brought back as they were when the app starts again (Ctrl+Shift+\`)" onClick=${() => actions.openTerminalsTab()}><${Icon} name="columns" size=${16} />Terminals tab</button>`}
      </div>
      ${terminalsAvailable() && html`<${TerminalAgain} actions=${actions} showRunning title="Terminals" />`}
      ${!configured && html`<p class="notice"><${Icon} name="cloudOff" size=${16} /><span>Not syncing yet. <button type="button" class="btn link" onClick=${actions.showSettings}>Set up sync</button> with the same repo and token as the tracker (or paste its setup code).</span></p>`}
      <dl class="shortcuts">
        <div><dt><kbd>Alt</kbd> <kbd>N</kbd></dt><dd>New file</dd></div>
        <div><dt><kbd>Ctrl</kbd> <kbd>P</kbd></dt><dd>Open a file by name</dd></div>
        <div><dt><kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>F</kbd></dt><dd>Find in all files</dd></div>
        <div><dt><kbd>Ctrl</kbd> <kbd>F</kbd> / <kbd>H</kbd></dt><dd>Find / replace in this file</dd></div>
        <div><dt><kbd>Ctrl</kbd> <kbd>S</kbd></dt><dd>Sync now (saves a file opened from disk)</dd></div>
      </dl>
    </div>
  </div>`;
}
