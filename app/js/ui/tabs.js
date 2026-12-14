import { RemoteStatus } from './remoteAccess.js';
import { html, useEffect, useLayoutEffect, useRef, useState } from '../../vendor/preact-htm.js';
import { languageNames, PLAIN_TEXT } from '../editor.js';
import { formatBytes, timeAgo } from '../format.js';
import { getSettings, isLocal, isSyncConfigured, saveSettings } from '../settings.js';
import { fileKey, parseKey, store } from '../store.js';
import { syncNow } from '../syncManager.js';
import { projectKey } from '../tracker-model.js';
import { dismissToast, ProjectChip } from './components.js';
import { Icon } from './icons.js';
import { serverLabel, whereLabel } from '../lspTools.js';
import { dictationSupported } from './dictation.js';
import { canDragOut, draggedTab, dropped, isOwnDrop, onDragOutEnd, startDragOut } from '../dragOut.js';
import { Menu, MenuButton, submenu } from './menu.js';
import { connDetail, connIcon, connLabel, contentPlace, hasShell, isContentPath, isPlace, isRemotePath, kindHint, KINDS, kindOfKey, protocolName, remoteAddress, remoteParts, whereState } from '../where.js';
import { diskReadOnly } from '../diskTabs.js';
import { documentLabel } from '../docTypes.js';
import { exportName } from '../drawio.js';
import { readsAloud } from '../docSpeech.js';
import { server, serverStatus } from '../servers.js';
import { mirrorOf } from '../mirrors.js';
import { floatAvailable } from './floatFile.js';
import { MirrorNote, mirrorState } from './mirrors.js';
import { indentLabel } from '../indent.js';
import { problemsSummary } from './problems.js';
import { tabViewState } from '../tabViews.js';
import { TabViewMenu } from './tabViews.js';
import { terminalsAvailable } from '../terminals.js';
import { clampFont, DEFAULT_FONT, MAX_FONT, MIN_FONT } from '../textSize.js';
import { compareName, compareTitle } from '../compares.js';
import { COMMAND_LIST } from '../commands.js';
import { shownKeys } from '../keys.js';
import { canScrollTowards, edgeScrollSpeed } from '../tabStrip.js';
import { fileTypeOf } from '../fileTypes.js';
import { FileIcon } from './fileIcon.js';
import { projectStatus } from '../project.js';
import { isLockedName, isLockedText } from '../locked.js';
import { EOL_NAMES, eolStatus, fileEolOf } from '../lineEndings.js';

/** The server of a file on one ({ conn, status }), or null. */
const serverOf = (path) => {
  const { id } = remoteParts(path);
  return { conn: server(id), status: serverStatus(id) };
};

function tabInfo(key) {
  const k = parseKey(key);
  if (k?.kind === 'compare') {
    const c = store.compare(k.id);
    return c && { kind: 'compare', icon: c.mode === 'panes' ? 'panes' : c.mode === 'history' ? 'history' : c.mode === 'terminals' ? 'terminal' : null, name: compareName(c), project: '', unsynced: Boolean(c.dirty), dotTitle: 'Not saved', title: compareTitle(c) };
  }
  const kind = kindOfKey(key);
  if (k?.kind === 'file') {
    const f = store.get(k.id);
    // In local mode there is nothing to wait for: no dot.
    // A lock on encrypted notes and on notes locked with a password (locked.js).
    const locked = f && store.isLocked(f.id);
    return f && { kind, name: f.name, language: f.language ?? '', project: f.project, encrypted: f.encrypted || locked, snippet: f.snippet, unsynced: !isLocal() && (f.dirty || f.pending), dotTitle: 'Not synced yet', title: `${isLocal() ? 'My files' : 'My files (synced)'}: ${[f.project, f.name].filter(Boolean).join(' / ')}${locked ? ' · locked with a password' : f.encrypted ? ' · encrypted' : ''}` };
  }
  if (k?.kind === 'disk') {
    const d = store.diskTab(k.path);
    if (!d) return null;
    if (kind === 'remote') {
      const { conn } = serverOf(d.path);
      // A Docker container's or a WSL distribution's: its own icon, and said so.
      const there = isPlace(conn) ? 'there' : 'to the server';
      return { kind, icon: isPlace(conn) ? connIcon(conn) : undefined, name: d.name, project: '', unsynced: d.dirty, follow: d.follow, offline: d.offline, dotTitle: `Not saved ${there}`, title: `On ${conn ? connLabel(conn) : 'a server'}: ${remoteAddress(d.path, conn)}${d.dirty ? ` · not saved ${there}` : ''}` };
    }
    const locked = isLockedName(d.path) || isLockedText(d.text);
    return { kind, name: d.name, project: '', encrypted: locked, unsynced: d.dirty, follow: d.follow, dotTitle: 'Not saved', title: `On ${KINDS.disk.label.toLowerCase()}: ${d.path}${locked ? ' · locked with a password' : ''}${d.dirty ? ' · not saved' : ''}` };
  }
  const t = k && store.repoTab(k.path);
  return t && { kind, name: t.name, project: store.doc(k.path)?.project ?? '', unsynced: !isLocal() && t.dirty, dotTitle: 'Not synced yet', title: `Rumbo document: ${t.path}` };
}

/**
 * Where the open file lives and how it stands, colored by kind: "My files ·
 * Synced", "This computer · Not saved", "db1 · Saved on the server"…
 */
export function WhereChip({ kind, label, state, title, icon = KINDS[kind].icon, onClick }) {
  const tip = [title ?? kindHint(kind, isLocal()), state.detail].filter(Boolean).join('\n');
  return html`<button type="button" class="where-chip kind-${kind} tone-${state.tone}" title=${tip} onClick=${onClick} aria-label=${`${label}: ${state.text}`}>
    <${Icon} name=${icon} size=${14} /><span class="where-label">${label}</span><span class="where-state">${state.text}</span>
  </button>`;
}

// Terminals for a file on disk, a server or a place: in its folder, here, over SSH (not FTP) or in the container.
const parentOfPath = (p) => p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))) || p;
const canTerminal = (p) => terminalsAvailable() && !isContentPath(p) && (!isRemotePath(p) || hasShell(server(remoteParts(p).id)));
// What a file on a server or in a place is, for the bars: "web-1 (Docker)" and its icon.
const placeHint = (conn) => (isPlace(conn) ? `A file in ${connLabel(conn)}, saved back there: not synced.` : KINDS.remote.hint);
// A file with a folder of its own (not one another Android app gave, content://).
const inFolders = (p) => Boolean(window.desktop?.folders) && !isContentPath(p);
const syncInfo = (sync) => ({ configured: isSyncConfigured(), phase: sync?.phase, local: isLocal() });

// The tabs of the bar by group, in the groups' order (vs: tabViewState).
const barGroups = (keys, vs) =>
  vs.groups.map((g) => ({ ...g, keys: keys.filter((k) => vs.groupOfKey(k) === g.id) })).filter((g) => g.keys.length);

const narrowScreen = () => matchMedia('(max-width: 860px)').matches;
// A finger rather than a mouse: tabs get a ⋯ button and a long press for their menu.
const touchScreen = () => matchMedia('(pointer: coarse)').matches;
const LONG_PRESS_MS = 500;

/**
 * How many tabs are cut off at each edge of the scrolled strip, and whether to hint at
 * that edge ({ left, right, moreLeft, moreRight }): for a hidden tab, or more than the
 * width of the + button out of sight. `activeSide` is the edge the open tab is past
 * (less than half of it shows), or null.
 */
export function hiddenTabs(view, tabs, active = null) {
  const out = { left: 0, right: 0, activeSide: null };
  for (const t of tabs) {
    if (t.left < view.left - 1) out.left++;
    else if (t.right > view.right + 1) out.right++;
  }
  out.moreLeft = out.left > 0 || view.scrollLeft > 40;
  out.moreRight = out.right > 0 || view.scrollWidth - view.scrollLeft - view.width > 40;
  if (active) {
    const shown = Math.min(active.right, view.right) - Math.max(active.left, view.left);
    if (shown < (active.right - active.left) / 2) out.activeSide = active.left < view.left ? 'left' : 'right';
  }
  return out;
}

/** The tabs past the strip's edges, from the page: see hiddenTabs. */
function measureTabs(el) {
  const box = el.getBoundingClientRect();
  const tabs = [...el.querySelectorAll('.tab')].map((t) => t.getBoundingClientRect());
  const active = el.querySelector('.tab.active')?.getBoundingClientRect() ?? null;
  return hiddenTabs({ left: box.left, right: box.right, width: el.clientWidth, scrollLeft: el.scrollLeft, scrollWidth: el.scrollWidth }, tabs, active);
}

export function TabBar({ session, projects, settings, actions }) {
  const strip = useRef(null);
  const [dragging, setDragging] = useState(null);
  const [menu, setMenu] = useState(null); // { key, at }
  const [edges, setEdges] = useState({ left: 0, right: 0, moreLeft: false, moreRight: false, activeSide: null });
  const [list, setList] = useState(null); // the menu of all the open tabs: { at }
  const listButton = useRef(null);
  const [views, setViews] = useState(null); // the view switcher: { at, moving? }
  const viewButton = useRef(null);
  const press = useRef(null); // a finger held on a tab: { timer, x, y, fired }
  const touch = touchScreen();
  useEffect(() => {
    const el = strip.current;
    const tab = el?.querySelector('.tab.active');
    if (!tab) return;
    // The last tab: all the way, so the + after it shows too.
    if (tab === [...el.querySelectorAll('.tab')].at(-1)) el.scrollLeft = el.scrollWidth;
    else tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [session.active, session.open.length, session.pinned?.length]);
  useEffect(() => onDragOutEnd(() => setDragging(null)), []);
  // A tab dragged near an end of the strip scrolls it that way (tabStrip.js), while drag events
  // keep coming (they come about every 50 ms, even with the pointer still).
  const edgeDrag = useRef({ speed: 0, at: 0, frame: 0 });
  const tabDragged = (e) => Boolean(dragging || draggedTab() || [...(e.dataTransfer?.types ?? [])].includes('text/x-tab'));
  const stopEdgeScroll = () => {
    cancelAnimationFrame(edgeDrag.current.frame);
    edgeDrag.current = { speed: 0, at: 0, frame: 0 };
  };
  useEffect(() => stopEdgeScroll, []);
  useEffect(() => {
    if (!dragging) stopEdgeScroll();
  }, [dragging]);
  const edgeScroll = (e) => {
    const el = strip.current;
    if (!el || !tabDragged(e)) return;
    const d = edgeDrag.current;
    d.speed = edgeScrollSpeed(e.clientX, el.getBoundingClientRect());
    d.at = performance.now();
    if (!d.speed || d.frame) return;
    const step = () => {
      const now = edgeDrag.current;
      const box = strip.current;
      if (!box || !now.speed || performance.now() - now.at > 250 || !canScrollTowards(now.speed, box)) return void (now.frame = 0);
      box.scrollLeft += now.speed;
      now.frame = requestAnimationFrame(step);
    };
    d.frame = requestAnimationFrame(step);
  };
  /** A tab dropped on the strip after the tabs (or on +): it goes to the end. */
  const dropAtEnd = (e) => {
    if (e.target.closest('.tab')) return;
    const from = e.dataTransfer.getData('text/x-tab') || (isOwnDrop(e.dataTransfer) && draggedTab());
    if (!from || !session.open.includes(from)) return;
    e.preventDefault();
    e.stopPropagation();
    store.move(from, session.open.length - 1);
    dropped();
    setDragging(null);
  };
  // The hints at the edges follow scrolling, resizing and tabs coming and going.
  const measure = () => {
    const el = strip.current;
    if (!el) return;
    const next = measureTabs(el);
    setEdges((prev) => (Object.keys(next).every((k) => prev[k] === next[k]) ? prev : next));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const el = strip.current;
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    // A mouse wheel scrolls the tabs sideways (a touchpad's sideways swipe already does).
    const onWheel = (e) => {
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
    };
    const resize = new ResizeObserver(later);
    resize.observe(el);
    el.addEventListener('scroll', later, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      el.removeEventListener('scroll', later);
      el.removeEventListener('wheel', onWheel);
    };
  }, []);
  const scrollBy = (dir) => strip.current?.scrollBy({ left: dir * Math.max(120, strip.current.clientWidth * 0.7), behavior: 'smooth' });
  /** Brings the open tab back into view (it may have been scrolled away). */
  const reveal = () => strip.current?.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  const openList = () => {
    const r = (listButton.current ?? strip.current)?.getBoundingClientRect();
    if (r) setList({ at: { x: r.right, y: r.bottom + 4, right: true } });
  };
  // The switcher under its button (or the bar's left end when it is hidden); `moving`: a tab to move to a group.
  const openViews = (moving = null) => {
    const r = (viewButton.current ?? strip.current)?.getBoundingClientRect();
    if (r) setViews({ at: { x: r.left, y: r.bottom + 4 }, moving });
  };
  // From Help and the View menu (actions.command): 'tabs:reveal', 'tabs:list', 'tabs:views', 'tabs:move'.
  useEffect(() => {
    const onReveal = () => reveal();
    const onList = () => openList();
    const onViews = () => openViews();
    const onMove = (e) => e.detail?.key && openViews({ key: e.detail.key, name: tabInfo(e.detail.key)?.name ?? '' });
    const events = [['tabs:reveal', onReveal], ['tabs:list', onList], ['tabs:views', onViews], ['tabs:move', onMove]];
    for (const [name, fn] of events) window.addEventListener(name, fn);
    return () => events.forEach(([name, fn]) => window.removeEventListener(name, fn));
  }, []);
  const openMenu = (key, at) => setMenu({ key, at });
  const endPress = () => {
    clearTimeout(press.current?.timer);
    if (press.current && !press.current.fired) press.current = null;
  };
  // What the view shows: its groups' tabs (the pinned ones too, unless turned off) and the
  // open tab from another group, as a guest.
  const vs = tabViewState(settings);
  const pinned = (session.pinned ?? []).filter((k) => vs.keys.includes(k));
  const unpinned = vs.keys.filter((k) => !pinned.includes(k));
  const inBar = [...vs.keys, ...vs.guests];
  const groups = settings.groupTabs ? barGroups(unpinned, vs) : [{ id: null, keys: unpinned }];
  const showHeaders = settings.groupTabs && (groups.length > 1 || groups.some((g) => g.kind === 'project' || g.kind === 'folder'));
  const groupById = new Map(vs.groups.map((g) => [g.id, g]));
  // A line in the group's color under each tab: always, or when two or more colored groups show.
  const colorMode = settings.tabColors ?? 'auto';
  const colored = new Set(inBar.map(vs.groupOfKey).filter((id) => groupById.get(id)?.color));
  const showColors = colorMode === 'always' ? colored.size > 0 : colorMode === 'auto' && colored.size >= 2;
  const showSwitcher = vs.groups.length > 1 || Boolean(vs.view);

  // Panes side by side (up to four): open the tab in a new one, move it to another, close its pane.
  const paneItems = (key) => {
    const panes = session.panes ?? [];
    const own = key === session.active ? 0 : panes.indexOf(key) + 1;
    const places = [0, ...panes.map((_, i) => i + 1)].filter((n) => n !== own);
    return [
      own > 0
        ? { label: 'Close its pane', icon: 'columns', hint: 'The tab stays open', run: () => actions.closePane(own) }
        : { label: 'Open in a new pane', icon: 'columns', disabled: panes.length >= 3 || session.open.length < 2, hint: panes.length >= 3 ? 'Four panes at most' : 'Beside the others', run: () => actions.openInPane(key, 'new') },
      ...(panes.length ? places.map((n) => ({ label: n === 0 ? 'Move to the main pane' : `Move to pane ${n + 1}`, icon: 'arrowRight', run: () => actions.openInPane(key, n) })) : []),
    ];
  };

  const menuItems = (key) => {
    const isPinned = session.pinned.includes(key);
    const at = inBar.indexOf(key);
    const group = groupById.get(vs.groupOfKey(key));
    const guest = vs.guests.includes(key);
    const only = vs.view?.length === 1 ? vs.view[0] : null;
    // Closing works on the tabs the bar shows; pinned ones stay.
    const closable = (keys) => keys.filter((k) => !session.pinned.includes(k));
    const others = closable(inBar.filter((k) => k !== key));
    const right = closable(inBar.slice(at + 1));
    const isCompare = parseKey(key)?.kind === 'compare';
    // A file locked with a password: Lock now and its options (or Lock with a password… for a plain one).
    const lockItems = isCompare ? [] : (actions.lockItems?.(key) ?? []);
    const locked = !isCompare && Boolean(actions.isLockedTab?.(key));
    const k = parseKey(key);
    const disk = k?.kind === 'disk' ? k.path : null;
    // 0.59: the few things used most, the rest in submenus (Panes, Compare, the mirror, More, Tab groups).
    return [
      { label: isPinned ? 'Unpin' : 'Pin', icon: 'pin', run: () => store.pin(key, !isPinned) },
      ...lockItems,
      isCompare && store.compare(k.id)?.mode !== 'terminals' && { label: 'Save this comparison…', icon: 'star', disabled: !actions.canSaveCompare(key), run: () => actions.saveCompare(key) },
      isCompare && store.compare(k.id)?.mode === 'terminals' && { label: 'Save this session as…', icon: 'star', hint: 'Its terminals, folders, names and layout', run: () => actions.saveTerminalSession(k.id) },
      !isCompare && !narrowScreen() && submenu('Panes', 'columns', paneItems(key)),
      !isCompare && !locked && floatAvailable() && { label: 'Float on top of other windows', icon: 'pin', hint: 'Read only, with Copy and Run on each line: to copy commands into a terminal', run: () => actions.floatFile(key) },
      !isCompare && !disk && { label: 'History', icon: 'history', run: () => (actions.showInMain(key), actions.showHistory()) },
      disk && actions.gitWorksAt?.(disk) && { label: 'History (Git)', icon: 'history', hint: 'Its commits, through its renames', run: () => actions.fileHistory(disk) },
      !isCompare &&
        !locked &&
        submenu('Compare', 'compare', [
          { label: 'Compare with…', icon: 'columns', run: () => (actions.showInMain(key), actions.compareWith()) },
          { label: 'Compare with clipboard', icon: 'copy', run: () => (actions.showInMain(key), actions.compareWithClipboard()) },
        ]),
      // Inside a mirror: Upload, Download, Compare with the server's copy, Sync…, History.
      disk && !locked && actions.mirrorMenu?.([disk]),
      { separator: true },
      disk && !isContentPath(disk) && { label: 'Copy path', icon: 'copy', run: () => actions.copyPath(disk) },
      disk && inFolders(disk) && { label: 'Show its folder in Folders', icon: 'folderOpen', run: () => actions.showFolderOf(disk) },
      disk && canTerminal(disk) && { label: 'Open a terminal in its folder', icon: 'terminal', run: () => actions.terminalHere(parentOfPath(disk)) },
      submenu('More', 'more', [
        !isCompare && !locked && { label: 'Copy for Claude', icon: 'claude', run: () => actions.copyForClaude(key) },
        disk && !isRemotePath(disk) && window.desktop?.disk?.show && { label: 'Show in the file explorer', icon: 'external', run: () => actions.showOnDisk(disk) },
        disk && isContentPath(disk) && window.desktop?.android && { label: 'Open with another app…', icon: 'external', run: () => actions.openWithApp(disk) },
      ]),
      { separator: true },
      { label: 'Close', icon: 'x', run: () => actions.close(key) },
      { label: 'Close others', disabled: !others.length, run: () => actions.closeMany(others) },
      { label: 'Close tabs to the right', disabled: !right.length, run: () => actions.closeMany(right) },
      group && vs.groups.length > 1 && { label: `Close the ${group.name} tabs`, run: () => actions.closeMany(closable(group.keys)) },
      { label: vs.view ? 'Close all shown' : 'Close all', disabled: !closable(inBar).length, run: () => actions.closeMany(closable(inBar)) },
      { separator: true },
      submenu(
        'Tab groups',
        'tag',
        [
          group && only !== group.id && { label: `Only the ${group.name} tabs`, icon: 'eye', run: () => actions.setTabView([group.id]) },
          guest && group && { label: `Also show ${group.name}`, run: () => actions.setTabView([...vs.view, group.id]) },
          guest && only && only !== 'pinned' && { label: `Move it to ${vs.nameOf(only)}`, run: () => actions.moveToGroup(key, only) },
          vs.view && { label: 'All tabs', icon: 'list', run: () => actions.setTabView(null) },
          { label: 'Move to group…', run: () => openViews({ key, name: tabInfo(key)?.name ?? '' }) },
          { label: 'Group headers in the tab bar', checked: settings.groupTabs, run: () => saveSettings({ groupTabs: !getSettings().groupTabs }) },
        ],
        { keep: true },
      ),
    ];
  };

  const tab = (key) => {
    const info = tabInfo(key);
    if (!info) return null;
    const isActive = key === session.active;
    // Shown in a pane beside the main one: its number there (2–4).
    const paneNo = (session.panes ?? []).indexOf(key) + 2;
    const isSide = paneNo > 1;
    const isPinned = session.pinned.includes(key);
    const isGuest = vs.guests.includes(key);
    const group = groupById.get(vs.groupOfKey(key));
    const gc = showColors ? group?.color : null;
    const groupLine = group && (vs.groups.length > 1 || isGuest) ? `\n${isGuest ? `From ${group.name}: not in this view` : group.name}` : '';
    // A file's type before its name (as in Folders and My files; setting fileIcons): where it lives
    // is the tab's top line. Comparisons, terminals and history keep their own icons, and a file
    // being followed shows that.
    const typeIcon = info.kind !== 'compare' && !info.follow && settings.fileIcons !== false;
    return html`<div key=${key} role="tab" aria-selected=${isActive} tabindex=${isActive ? 0 : -1}
        class="tab kind-${info.kind} ${isActive ? 'active' : ''} ${isSide ? 'side' : ''} ${isPinned ? 'pinned' : ''} ${info.unsynced ? 'unsynced' : ''} ${info.offline ? 'offline' : ''} ${dragging === key ? 'dragging' : ''} ${isGuest ? 'guest' : ''} ${gc ? 'grouped' : ''}"
        style=${gc ? { '--gc': gc } : undefined}
        title=${`${isSide ? `${info.title} · in pane ${paneNo}` : info.title}${groupLine}${touch ? '' : `\n${isPinned ? 'Double-click to unpin' : 'Double-click to pin'} · middle-click to close`}`}
        draggable=${!touch}
        onDragStart=${(e) => {
          setDragging(key);
          // Desktop: a real file drag, so the tab can go to other apps too (dragOut.js).
          const item = canDragOut() && actions.dragOutItem(key);
          if (item) {
            e.preventDefault();
            startDragOut(key, item);
            return;
          }
          e.dataTransfer.effectAllowed = 'copyMove';
          e.dataTransfer.setData('text/x-tab', key);
          // Dropped in another app (a chat box, another window), it is the text.
          const text = actions.tabText(key);
          if (text && text.length <= 1024 * 1024) e.dataTransfer.setData('text/plain', text);
        }}
        onDragEnd=${() => setDragging(null)}
        onDragOver=${(e) => dragging && e.preventDefault()}
        onDrop=${(e) => {
          const from = e.dataTransfer.getData('text/x-tab') || (isOwnDrop(e.dataTransfer) && draggedTab());
          if (from) {
            e.preventDefault();
            e.stopPropagation();
            store.move(from, session.open.indexOf(key));
            dropped();
            setDragging(null);
          }
        }}
        onClick=${() => {
          // The click that ends a long press only opened the menu.
          if (press.current?.fired) return void (press.current = null);
          actions.activate(key);
        }}
        onDblClick=${(e) => {
          if (e.target.closest('button')) return;
          e.stopPropagation();
          store.pin(key, !isPinned);
          actions.toast(isPinned ? `Unpinned “${info.name}”` : `Pinned “${info.name}”: it stays first and is kept when you close others. Double-click it again to unpin.`, { timeout: isPinned ? 2500 : 5000 });
        }}
        onMouseDown=${(e) => e.button === 1 && e.preventDefault()}
        onAuxClick=${(e) => e.button === 1 && (e.preventDefault(), actions.close(key))}
        onPointerDown=${(e) => {
          clearTimeout(press.current?.timer);
          press.current = null;
          if (e.pointerType !== 'touch') return;
          const at = { x: e.clientX, y: e.clientY };
          press.current = {
            ...at,
            fired: false,
            timer: setTimeout(() => {
              press.current.fired = true;
              navigator.vibrate?.(12);
              openMenu(key, at);
            }, LONG_PRESS_MS),
          };
        }}
        onPointerMove=${(e) => press.current && !press.current.fired && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10 && endPress()}
        onPointerUp=${endPress}
        onPointerCancel=${endPress}
        onContextMenu=${(e) => {
          e.preventDefault();
          openMenu(key, { x: e.clientX, y: e.clientY });
        }}
        onKeyDown=${(e) => (e.key === 'Enter' || e.key === ' ') && actions.activate(key)}>
      ${isPinned && html`<${Icon} name="pin" size=${12} class="tab-pin" />`}
      ${isSide && html`<span class="tab-pane-no" aria-label=${`In pane ${paneNo}`}>${paneNo}</span>`}
      ${typeIcon
        ? html`<span class="tab-kind tab-type"><${FileIcon} name=${info.name} language=${info.language ?? ''} size=${14} /></span>`
        : html`<${Icon} name=${info.follow ? 'follow' : (info.icon ?? KINDS[info.kind].icon)} size=${13} class="tab-kind" />`}
      ${info.encrypted && !(typeIcon && fileTypeOf(info.name).id === 'locked') && html`<${Icon} name="lock" size=${12} class="tab-lock" />`}
      ${info.snippet && html`<${Icon} name="snippet" size=${12} class="tab-lock" />`}
      <span class="tab-name">${info.name}</span>
      <span class="tab-dot" title=${info.dotTitle} />
      ${touch &&
      isActive &&
      html`<button type="button" class="tab-close tab-menu" aria-label=${`More for ${info.name}`} aria-haspopup="menu" tabindex="-1"
        onClick=${(e) => {
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          openMenu(key, { x: r.right, y: r.bottom + 4, right: true });
        }}><${Icon} name="more" size=${15} /></button>`}
      <button type="button" class="tab-close" aria-label=${`Close ${info.name}`} tabindex="-1"
        onClick=${(e) => {
          e.stopPropagation();
          actions.close(key);
        }}><${Icon} name="x" size=${13} /></button>
    </div>`;
  };

  // At an edge with tabs past it: how many, and a click scrolls that way; when the open tab
  // is one of them, the hint stands out and a click brings it back.
  const hint = (side) => {
    const count = edges[side];
    const more = side === 'left' ? edges.moreLeft : edges.moreRight;
    if (!more) return null;
    const hasActive = edges.activeSide === side;
    const label = hasActive
      ? `Your open tab is to the ${side}: show it`
      : count
        ? `${count} more ${count === 1 ? 'tab' : 'tabs'} to the ${side}`
        : `More to the ${side}`;
    return html`<button type="button" class="tab-hint ${side} ${hasActive ? 'has-active' : ''}" aria-label=${label} title=${`${label} (or scroll with the mouse wheel)`} tabindex="-1"
      onClick=${() => (hasActive ? reveal() : scrollBy(side === 'left' ? -1 : 1))}>
      ${side === 'left' && html`<${Icon} name="chevronRight" size=${14} class="flip" />`}${hasActive && html`<span class="tab-hint-active" aria-hidden="true">open tab</span>`}${count > 0 && html`<span class="tab-hint-count">${count}</span>`}${side === 'right' && html`<${Icon} name="chevronRight" size=${14} />`}
    </button>`;
  };
  // Every open tab in a list, the open one checked; with tabs out of sight.
  const listItem = (key) => {
    const info = tabInfo(key);
    const hidden = !inBar.includes(key);
    return info && { key, label: info.name, icon: session.pinned.includes(key) ? 'pin' : (info.icon ?? KINDS[info.kind].icon), hint: hidden ? 'not in this view' : KINDS[info.kind].label, checked: key === session.active, run: () => actions.activate(key) };
  };
  // Every open tab, by group when there are several (the view's groups first).
  const listItems = () => {
    const shownFirst = [...vs.groups].sort((a, b) => Number(!vs.view || vs.view.includes(b.id)) - Number(!vs.view || vs.view.includes(a.id)));
    // Saved comparisons (☆), to open again.
    const saved = settings.savedCompares ?? [];
    return [
      { label: 'Show the open tab', icon: 'eye', disabled: !session.active, run: reveal },
      { separator: true },
      ...(vs.groups.length > 1 ? shownFirst.flatMap((g) => [{ heading: true, key: `h:${g.id}`, label: g.name, color: g.color }, ...g.keys.map(listItem)]) : session.open.map(listItem)),
      ...(saved.length
        ? [
            { heading: true, key: 'h:saved-compares', label: 'Saved comparisons' },
            ...saved.slice(0, 12).map((c) => ({ key: `s:${c.id}`, label: c.name, icon: c.mode === 'panes' ? 'panes' : 'compare', hint: c.mode === 'panes' ? 'two panes' : c.mode === 'folders' ? 'folders' : 'files', run: () => actions.openSavedCompare(c) })),
            { key: 's:manage', label: saved.length > 12 ? `All ${saved.length}, rename, remove…` : 'Rename or remove…', icon: 'star', run: actions.showSavedCompares },
          ]
        : []),
    ];
  };
  const overflowing = edges.moreLeft || edges.moreRight;

  const single = vs.view?.length === 1 ? groupById.get(vs.view[0]) : null;
  return html`<div class="tabbar-wrap">
    ${showSwitcher &&
    html`<button type="button" class="tab-view-btn ${vs.view ? 'on' : 'all'}" aria-label=${`Which tabs show: ${vs.label}`} ref=${viewButton} aria-haspopup="dialog" aria-expanded=${Boolean(views && !views.moving)}
      title=${`Which tabs show: ${vs.label} (Alt+V)${vs.view ? ` · ${session.open.length - inBar.length} more open in other groups` : ''}`}
      onClick=${() => (views ? setViews(null) : openViews())}>
      ${single?.color ? html`<span class="view-dot" style=${{ '--gc': single.color }} />` : html`<${Icon} name=${vs.view ? 'eye' : 'list'} size=${14} />`}
      <span class="tab-view-label">${vs.label}</span><${Icon} name="chevronDown" size=${13} />
    </button>`}
    <div class="tabbar-strip" onDragOver=${edgeScroll} onDrop=${stopEdgeScroll}
      onDragLeave=${(e) => !e.currentTarget.contains(e.relatedTarget) && stopEdgeScroll()}>${hint('left')}<div class="tabbar" role="tablist" aria-label="Open files" ref=${strip}
      onDblClick=${(e) => e.target === e.currentTarget && actions.newFile()}
      onDragOver=${(e) => tabDragged(e) && !e.target.closest('.tab') && e.preventDefault()}
      onDrop=${dropAtEnd}>
    ${pinned.map(tab)}
    ${groups.map((g) => {
      const collapsed = showHeaders && session.collapsed?.includes(g.id);
      const shown = collapsed ? g.keys.filter((k) => k === session.active || (session.panes ?? []).includes(k)) : g.keys;
      return html`
        ${showHeaders &&
        html`<button type="button" key=${`group:${g.id}`} class="tab-group ${collapsed ? 'collapsed' : ''}" style=${g.color ? { '--pc': g.color } : undefined}
          aria-expanded=${!collapsed} title=${collapsed ? `Show the ${g.name} tabs` : `Fold the ${g.name} tabs`}
          onClick=${() => store.toggleGroup(g.id)}>
          ${g.color ? html`<span class="project-dot" />` : ''}<span>${g.name}</span>${collapsed && html`<span class="count">${g.keys.length}</span>`}
        </button>`}
        ${shown.map(tab)}`;
    })}
    ${vs.guests.map(tab)}
    ${vs.view && !inBar.length && html`<span class="tab-empty">No tabs open in ${vs.label}. <button type="button" class="link-btn" onClick=${() => actions.setTabView(null)}>All tabs</button></span>`}
    <button type="button" class="tab-new" aria-label="New file" title="New file (Alt+N)" onClick=${() => actions.newFile()}><${Icon} name="plus" size=${16} /></button>
    ${menu && session.open.includes(menu.key) && html`<${Menu} items=${menuItems(menu.key)} at=${menu.at} label="Tab" onClose=${() => setMenu(null)} />`}
  </div>${hint('right')}</div>
    ${(overflowing || (settings.savedCompares ?? []).length > 0) &&
    html`<button type="button" class="tab-list-btn ${edges.activeSide ? 'has-active' : ''}" ref=${listButton} aria-label="All open tabs" title=${`All open tabs (${session.open.length})${edges.activeSide ? ' · your open tab is out of sight' : ''}${(settings.savedCompares ?? []).length ? ' · saved comparisons' : ''}`}
      aria-haspopup="menu" aria-expanded=${Boolean(list)} onClick=${() => (list ? setList(null) : openList())}>
      <${Icon} name="chevronDown" size=${15} /><span class="tab-list-count">${session.open.length}</span>
    </button>`}
    ${list && html`<${Menu} items=${listItems()} at=${list.at} label="Open tabs" owner=${listButton} onClose=${() => setList(null)} />`}
    ${views && html`<${TabViewMenu} state=${vs} at=${views.at} moving=${views.moving} owner=${viewButton} actions=${actions} onClose=${() => setViews(null)} />`}
  </div>`;
}

/** Project, tags and actions for the file in the active tab. */
// "1.2 MB"
const formatSize = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

// A command's keys as they are now (Settings → Keys may have changed them), for titles and menus.
const keysOfCommand = (id) => {
  const command = COMMAND_LIST.find((c) => c.id === id);
  return command ? shownKeys(command) : '';
};
const titled = (label, id) => {
  const keys = keysOfCommand(id);
  return keys ? `${label} (${keys})` : label;
};

/**
 * Run, debug and what goes with them, for the open file: one group in the file bar. ▶ runs the
 * file (a test file: its tests), the bug debugs it (a test file: the test at the cursor), ▾ has
 * the rest (the test at the cursor, the file's tests, again, the project's tasks, the panels).
 * While a debug run goes on, its controls take the group's place. `run`: { runs, debugs, tests,
 * web: { kind: 'html'|'css'|'js', page, opens } | null, debug: { status } | null } (app.js `runInfo`).
 */
export function RunGroup({ run, actions }) {
  const { runs, debugs, tests, debug, web } = run;
  // HTML projects: a page opens in the browser, served from this computer (it reloads as files
  // change); a stylesheet opens its page; a script runs as before, its page in ▾.
  const pageName = web && (web.page.split(/[\\/]/).pop() || 'the page');
  const opensPage = web?.opens && web.kind !== 'html';
  const btn = (label, icon, id, onClick, { cls = '', text = '', disabled = false } = {}) =>
    html`<button type="button" class=${`run-btn ${cls}`} aria-label=${label} title=${titled(label, id)} disabled=${disabled} onMouseDown=${(e) => e.preventDefault()} onClick=${onClick}>
      <${Icon} name=${icon} size=${15} />${text && html`<span class="label">${text}</span>`}
    </button>`;
  if (debug && debug.status !== 'ended') {
    const paused = debug.status === 'paused';
    return html`<div class="run-group debugging" role="toolbar" aria-label="Debugging">
      ${paused ? btn('Continue', 'play', 'debug-continue', actions.debugContinue, { cls: 'go' }) : btn('Pause', 'pause', 'debug-pause', actions.debugPause, { disabled: debug.status !== 'running' })}
      ${btn('Step over', 'stepOver', 'debug-step-over', actions.debugStepOver, { disabled: !paused })}
      ${btn('Step into', 'stepInto', 'debug-step-into', actions.debugStepInto, { disabled: !paused })}
      ${btn('Step out', 'stepOut', 'debug-step-out', actions.debugStepOut, { disabled: !paused })}
      ${btn('Restart', 'rotate', 'debug-restart', actions.debugRestart)}
      ${btn('Stop', 'stop', 'debug-stop', actions.debugStop, { cls: 'stop' })}
    </div>`;
  }
  const items = () => [
    web?.kind === 'html' && { label: 'Open in the browser', icon: 'external', hint: keysOfCommand('run-file'), run: () => actions.openInBrowser(web.page) },
    web?.kind === 'html' && { label: 'Open as a file (file://)', icon: 'file', hint: 'No server', run: () => actions.openAsFile(web.page) },
    web && web.kind !== 'html' && { label: `Open ${pageName} in the browser`, icon: 'external', hint: opensPage ? keysOfCommand('run-file') : '', run: () => actions.openInBrowser(web.page) },
    web && (runs || debugs || tests) && !web.opens && { separator: true },
    runs && !web?.opens && { label: 'Run this file', icon: 'play', hint: keysOfCommand('run-file'), run: actions.runFile },
    runs && !web?.opens && window.desktop?.terminal?.admin && { label: 'Run it as administrator', icon: 'shield', hint: 'sudo (macOS, Linux, Windows’ own sudo inline) or gsudo', run: () => actions.runFile({ admin: true }) },
    debugs && { label: 'Debug this file', icon: 'bug', hint: keysOfCommand('debug-file'), run: () => actions.debugFile() },
    tests && (runs || debugs) && { separator: true },
    tests && { label: 'Run the test at the cursor', icon: 'play', hint: keysOfCommand('test-at-cursor'), run: () => actions.runTests({ scope: 'cursor' }) },
    tests && { label: 'Run this file’s tests', icon: 'checklist', hint: keysOfCommand('test-file'), run: () => actions.runTests({ scope: 'file' }) },
    tests && { label: 'Run the tests again', icon: 'rotate', hint: keysOfCommand('test-again'), run: () => actions.runTests({ scope: 'again' }) },
    tests && debugs && { label: 'Debug the test at the cursor', icon: 'bug', hint: keysOfCommand('debug-test'), run: () => actions.debugTest() },
    { separator: true },
    { label: 'The project’s tasks…', icon: 'list', hint: keysOfCommand('tasks') || 'npm scripts, make targets…', run: actions.showTasks },
    run.docker && { label: 'Dockerize this project…', icon: 'container', hint: 'Run it anywhere, offline too', run: () => actions.dockerize() },
    tests && { label: 'The Tests panel', icon: 'panelRight', run: () => actions.command('tests-panel') },
    debugs && { label: 'The Debug panel', icon: 'panelRight', run: actions.toggleDebugPanel },
    runs && !web?.opens && { label: 'How files of this type run…', icon: 'settings', hint: 'Settings → Editor → Run commands', run: actions.showSettings },
    actions.projectSettings && { label: 'This project’s settings…', icon: 'settings', hint: '.tracker-editor.json: run commands, tasks, variables', run: actions.projectSettings },
  ];
  return html`<div class="run-group" role="group" aria-label="Run and debug">
    ${tests
      ? btn('Run this file’s tests', 'play', 'test-file', () => actions.runTests({ scope: 'file' }), { cls: 'go', text: 'Run' })
      : web?.opens
        ? btn(opensPage ? `Open ${pageName} in the browser` : 'Open in the browser', 'play', 'run-file', () => actions.openInBrowser(web.page), { cls: 'go', text: 'Run' })
        : runs && btn('Run this file', 'play', 'run-file', actions.runFile, { cls: 'go', text: 'Run' })}
    ${debugs && (tests ? btn('Debug the test at the cursor', 'bug', 'debug-test', () => actions.debugTest()) : btn('Debug this file', 'bug', 'debug-file', () => actions.debugFile()))}
    <${MenuButton} label="More to run: tests, tasks, the panels" icon="chevronDown" className="run-btn run-more" items=${items} />
  </div>`;
}

// A group of menu items with a separator before it (none when empty).

/** The bar of a file on disk (or on a server) edited in place: saving, reloading, following it as it grows. */
function DiskBar({ disk, buttons, moreItems, locked = false, diagram = false, actions }) {
  const { path, dirty, follow, conflict, missing, truncated, offline } = disk;
  const remote = isRemotePath(path);
  const srv = remote ? serverOf(path) : null;
  const readOnly = diskReadOnly(disk);
  const state = whereState({ kind: remote ? 'remote' : 'disk', disk, server: srv && { ...srv.status, place: isPlace(srv.conn) ? srv.conn.protocol : '' } });
  const location = remote ? remoteParts(path).path : path;
  // A file another Android app gave: where it is in words (its address is no path).
  const content = isContentPath(path);
  const folder = content ? contentPlace(path) : location.slice(0, location.length - disk.name.length - 1) || location;
  const where = remote ? `${placeHint(srv.conn)}\n${connDetail(srv.conn)} · ${remoteAddress(path, srv.conn)}` : `${KINDS.disk.hint}\n${content ? folder : path}`;
  const now = fileEolOf(disk);
  const encoding = `${now === 'mixed' ? 'Mixed' : (EOL_NAMES[now] ?? EOL_NAMES.lf)} line endings · ${disk.encoding === 'latin1' ? 'Windows-1252' : 'UTF-8'}${disk.bom ? ' with BOM' : ''}`;
  const elsewhere = !remote ? 'on disk' : srv?.conn?.protocol === 'docker' ? 'in the container' : srv?.conn?.protocol === 'wsl' ? 'in WSL' : 'on the server';
  // In a mirrored folder: also kept on the other side.
  const mirrored = mirrorOf(path);
  return html`<div class="filebar-stack">
    <div class="filebar">
      <${WhereChip} kind=${remote ? 'remote' : 'disk'} label=${remote ? connLabel(srv.conn) : KINDS.disk.label} icon=${remote ? connIcon(srv.conn) : KINDS.disk.icon} state=${state} title=${where} onClick=${() => actions.showOnDisk(path)} />
      ${mirrored &&
      html`<button type="button" class="mirror-badge" onClick=${() => actions.syncMirror(mirrored.mirror.id)}
        title=${`Mirrored: kept the same as ${mirrored.side === 'local' ? `${server(mirrored.mirror.conn)?.name ?? 'the server'}: ${mirrored.mirror.remote}` : mirrored.mirror.local}. ${mirrorState(mirrored.mirror).text}. Click to sync now.`}>
        <span aria-hidden="true">⇄</span><span class="label">${mirrored.side === 'local' ? (server(mirrored.mirror.conn)?.name ?? 'Server') : KINDS.disk.label}</span>
      </button>`}
      <span class="filebar-note" title=${`${remote ? remoteAddress(path, srv.conn) : content ? folder : path}\n${encoding}`}><span class="filebar-title">${disk.name}</span><span class="muted small filebar-path">${folder}</span></span>
      <span class="spacer" />
      ${buttons}
      ${disk.doc &&
      html`<button type="button" class="btn ghost sm ${disk.asText ? 'on' : ''}" aria-pressed=${Boolean(disk.asText)}
        title=${disk.asText ? 'Show it as it looks again' : 'Its text in the editor: to select, search (Ctrl+F) and copy'} onClick=${() => actions.documentAsText(path, !disk.asText)}>
        <${Icon} name=${disk.asText ? 'eye' : 'file'} size=${15} /><span class="label">${disk.asText ? 'As it looks' : 'As text'}</span>
      </button>`}
      ${!disk.doc && !locked && !diagram &&
      html`<button type="button" class="btn ghost sm ${follow ? 'on' : ''}" aria-pressed=${follow} disabled=${missing}
        title=${follow ? 'Stop following (the file becomes editable)' : 'Follow the file as it grows, like tail -f (read-only meanwhile)'} onClick=${() => actions.followDisk(path, !follow)}>
        <${Icon} name="follow" size=${15} /><span class="label">Follow</span>
      </button>`}
      <button type="button" class="btn ghost sm" disabled=${missing} title=${`Read the file ${elsewhere} again`} onClick=${() => (dirty ? actions.openDialog({ type: 'reloadDisk', path }) : actions.reloadDisk(path))}>
        <${Icon} name="rotate" size=${15} /><span class="label">Reload</span>
      </button>
      ${!readOnly &&
      html`<button type="button" class="btn ${dirty || missing ? 'primary' : 'ghost'} sm" title=${remote ? 'Save to the server (Ctrl+S)' : 'Save to disk (Ctrl+S)'} disabled=${disk.saving} onClick=${() => actions.saveDisk(path)}>
        <${Icon} name="save" size=${15} /><span class="label">Save</span>
      </button>`}
      <${MenuButton} label="More" items=${moreItems} />
    </div>
    ${remote && offline &&
    html`<div class="filebar-notice warn" role="alert">
      <${Icon} name="cloudOff" size=${15} /><span>${srv.conn ? connLabel(srv.conn) : 'The server'} cannot be reached${srv.status.error ? `: ${srv.status.error.replace(/\.+$/, '')}` : ''}.${dirty ? ' Your edits are kept on this device; Save sends them when it is back.' : ''}</span>
      <span class="spacer" />
      <button type="button" class="btn sm" onClick=${() => actions.reconnectServer(remoteParts(path).id)}>Reconnect</button>
    </div>`}
    ${conflict &&
    html`<div class="filebar-notice warn" role="alert">
      <${Icon} name="alert" size=${15} /><span>The file changed ${elsewhere} while you were editing it here.</span>
      <span class="spacer" />
      <button type="button" class="btn ghost sm" onClick=${() => actions.compareDisk(path)}>Compare</button>
      <button type="button" class="btn ghost sm" onClick=${() => actions.reloadDisk(path)}>Reload (lose my edits)</button>
      <button type="button" class="btn sm" onClick=${() => actions.saveDisk(path, { force: true })}>Keep mine and save over it</button>
    </div>`}
    ${!locked && !disk.doc && html`<${MirrorNote} path=${path} actions=${actions} />`}
    ${missing &&
    (disk.fresh && !disk.mtimeMs
      ? html`<div class="filebar-notice" role="status"><${Icon} name="disk" size=${15} /><span>A new file (from the tinta command): Save makes it there.</span></div>`
      : html`<div class="filebar-notice warn" role="status"><${Icon} name="alert" size=${15} /><span>The file is not ${elsewhere} any more (moved, renamed or deleted). Save puts it back.</span></div>`)}
    ${truncated &&
    html`<div class="filebar-notice" role="status"><${Icon} name="disk" size=${15} /><span>A ${formatSize(disk.size)} file: showing its last part, read-only. Follow shows new lines as they are written.</span></div>`}
    ${disk.readOnly && !truncated && !disk.doc &&
    html`<div class="filebar-notice" role="status"><${Icon} name="lock" size=${15} /><span>Read-only: the app this file came from does not let it be saved here. ⋯ → Copy into my files keeps an editable copy.</span></div>`}
  </div>`;
}

/**
 * The bar over the text. `locked`: a file locked with a password ({ open }): while it is not open
 * here only what needs no text; open, a Lock button and its options, and nothing that sends its
 * text or name elsewhere (the model, Claude, other apps, comparisons).
 */
export function FileBar({ file, repo, disk, sealed, locked = null, vault = false, projects, canPreview, preview, settings, sync, run = null, diagram = null, actions }) {
  const previewButton =
    canPreview &&
    html`<button type="button" class="btn ghost sm ${preview ? 'on' : ''}" aria-pressed=${preview} title="Show a reading view next to the text" onClick=${actions.togglePreview}><${Icon} name="eye" size=${15} /><span class="label">Preview</span></button>`;
  const listenButton = html`<button type="button" class="btn ghost sm" title="Read aloud from the cursor, or the selection (Alt+R)" onClick=${actions.readAloud}><${Icon} name="volume" size=${15} /><span class="label">Listen</span></button>`;
  const shareButton = html`<button type="button" class="btn ghost sm" title="Share: WhatsApp, Teams, email, copy…" onClick=${actions.share}><${Icon} name="share" size=${15} /><span class="label">Share</span></button>`;
  // A draw.io diagram (app.js diagramTab: { shown, editor, exports }): shown as a diagram (draw.io in
  // the editor's place) or as text; exported as a picture next to its file.
  const diagramButton =
    diagram?.editor &&
    html`<button type="button" class="btn ghost sm ${diagram.shown ? '' : 'on'}" aria-pressed=${!diagram.shown}
      title=${diagram.shown ? 'Its XML in the editor: to search, copy or change it by hand' : 'Show it as a diagram again (draw.io)'} onClick=${() => actions.diagramAsText()}>
      <${Icon} name=${diagram.shown ? 'file' : 'diagram'} size=${15} /><span class="label">${diagram.shown ? 'As text' : 'As diagram'}</span>
    </button>`;
  const diagramItems = () => {
    if (!diagram) return [];
    const exportItem = (kind, label) =>
      diagram.exports && {
        label,
        icon: 'image',
        hint: diagram.shown ? `${exportName(disk.name, kind)} next to it, the diagram inside` : 'Show it as a diagram first',
        disabled: !diagram.shown,
        run: () => actions.exportDiagram(kind),
      };
    const items = [
      diagram.editor && { label: diagram.shown ? 'Show as text' : 'Show as a diagram', icon: diagram.shown ? 'file' : 'diagram', run: () => actions.diagramAsText() },
      exportItem('svg', 'Export as SVG'),
      exportItem('png', 'Export as PNG'),
    ].filter(Boolean);
    return items.length ? [...items, { separator: true }] : [];
  };
  // What edits text: not for a diagram shown as one, nor a password vault (ui/passwordVault.js).
  const texty = !diagram?.shown && !vault;
  const docItems = () => [
    { label: 'Open with its program', icon: 'external', run: () => actions.openOutside(disk.path) },
    inFolders(disk.path) && { label: 'Show its folder in Folders', icon: 'folderOpen', run: () => actions.showFolderOf(disk.path) },
    !isRemotePath(disk.path) && window.desktop?.disk?.show && { label: 'Show in the file explorer', icon: 'external', run: () => actions.showOnDisk(disk.path) },
    !isContentPath(disk.path) && { label: 'Copy path', icon: 'copy', run: () => actions.copyPath(disk.path) },
    { label: 'Copy its text into my files', icon: 'filePlus', disabled: !disk.text, hint: disk.text ? undefined : 'Once its text is read', run: () => actions.copyToFiles(disk.path) },
    inFolders(disk.path) && { label: 'Properties', icon: 'info', run: () => actions.showProperties(disk.path) },
    canTerminal(disk.path) && { label: 'Open a terminal in its folder', icon: 'terminal', run: () => actions.terminalHere(parentOfPath(disk.path)) },
    { separator: true },
    { label: disk && !isRemotePath(disk.path) && !isContentPath(disk.path) ? 'Copy for Claude (the path)' : 'Copy for Claude (name and text)', icon: 'claude', run: () => actions.copyForClaude(store.session.active) },
    settings.llm.enabled && disk.asText && { label: 'Ask the model… (Ctrl+K)', icon: 'sparkle', run: actions.askSelection },
  ];
  const lockButton =
    locked?.open &&
    html`<button type="button" class="btn ghost sm" title=${`Lock it now: its password opens it again (all of them: ${shownKeys('locked-lock-all') || 'Alt+Shift+L'})`} onClick=${() => actions.lockNow()}><${Icon} name="lock" size=${15} /><span class="label">Lock</span></button>`;
  const lockItems = () => {
    const items = actions.lockItems?.(store.session.active) ?? [];
    return items.length ? [...items, { separator: true }] : [];
  };
  // A locked file not open here: what needs none of its text.
  const lockedItems = () => [
    disk && inFolders(disk.path) && { label: 'Show its folder in Folders', icon: 'folderOpen', run: () => actions.showFolderOf(disk.path) },
    disk && !isRemotePath(disk.path) && window.desktop?.disk?.show && { label: 'Show in the file explorer', icon: 'external', run: () => actions.showOnDisk(disk.path) },
    disk && !isContentPath(disk.path) && { label: 'Copy path', icon: 'copy', run: () => actions.copyPath(disk.path) },
    disk && inFolders(disk.path) && { label: 'Properties', icon: 'info', run: () => actions.showProperties(disk.path) },
    file && { label: 'Details…', icon: 'tag', run: () => actions.openDialog({ type: 'file', id: file.id }) },
    file && { label: 'History', icon: 'history', run: actions.showHistory },
    file && { separator: true },
    file && { label: 'Move to trash', icon: 'trash', danger: true, run: () => actions.remove(file.id) },
  ];
  // 0.59: where the file is and what it is first, then the editing tools in submenus.
  const moreItems = (id) => [
    ...(locked ? lockItems() : []),
    ...diagramItems(),
    disk && inFolders(disk.path) && { label: 'Show its folder in Folders', icon: 'folderOpen', run: () => actions.showFolderOf(disk.path) },
    disk && !isContentPath(disk.path) && { label: 'Copy path', icon: 'copy', run: () => actions.copyPath(disk.path) },
    disk && canTerminal(disk.path) && { label: 'Open a terminal in its folder', icon: 'terminal', run: () => actions.terminalHere(parentOfPath(disk.path)) },
    texty && !locked && floatAvailable() && { label: 'Float on top of other windows', icon: 'pin', hint: 'Read only, with Copy and Run on each line: to copy commands into a terminal', run: () => actions.floatFile() },
    texty && !locked && actions.commentsAllowed?.(store.session.active) && {
      label: actions.commentCount(store.session.active) ? `Comments (${actions.commentCount(store.session.active)})` : 'Comments',
      icon: 'chat',
      hint: 'Notes on its text, yours or the model’s; kept with the file, never in it',
      run: () => actions.command('comments-panel'),
    },
    disk && inFolders(disk.path) && { label: 'Properties', icon: 'info', run: () => actions.showProperties(disk.path) },
    disk && !locked && actions.mirrorMenu?.([disk.path]),
    disk && !locked && !diskReadOnly(disk) && { label: 'Line endings…', icon: 'eol', hint: `${eolStatus(disk).text}: Windows (CRLF) or Unix (LF)`, run: () => actions.lineEndingsMenu() },
    disk && !diskReadOnly(disk) && !isRemotePath(disk.path) && !isContentPath(disk.path) && window.desktop?.disk?.writeElevated && {
      label: 'Save as administrator',
      icon: 'shield',
      hint: disk.asAdmin ? 'Saved so already: Ctrl+S does it' : 'A file you may not write: the system asks for permission',
      run: () => actions.saveAsAdmin(disk.path),
    },
    { separator: true },
    id && { label: 'Details…', icon: 'tag', run: () => actions.openDialog({ type: 'file', id }) },
    !disk && { label: 'History', icon: 'history', run: actions.showHistory },
    disk && actions.gitWorksAt?.(disk.path) && { label: 'History (Git)', icon: 'history', hint: 'Its commits, through its renames', run: () => actions.fileHistory(disk.path) },
    !locked &&
      submenu('Compare', 'compare', [
        { label: 'Compare with…', icon: 'columns', run: actions.compareWith },
        { label: 'Compare with clipboard', icon: 'copy', run: actions.compareWithClipboard },
      ]),
    texty && !disk?.follow && { label: 'Format document (Shift+Alt+F)', icon: 'code', run: () => actions.formatDocument() },
    texty && settings.llm.enabled && !locked && { label: 'Ask the model… (Ctrl+K)', icon: 'sparkle', run: actions.askSelection },
    { separator: true },
    texty &&
      submenu('Text tools', 'edit', [
        { label: 'Case, sort, duplicates, trim…', icon: 'edit', run: () => actions.openDialog({ type: 'help', query: 'Edit and text' }) },
        { label: 'Outline and links (Ctrl+Shift+O)', icon: 'list', run: actions.toggleOutline },
        { label: 'Filter lines (Alt+L)', icon: 'search', run: actions.toggleFilter },
        { separator: true },
        { label: 'Insert snippet…', icon: 'snippet', run: actions.openSnippets },
        id && { label: 'Save as snippet', icon: 'snippet', run: actions.saveSnippet },
        id && { label: store.get(id)?.snippet ? 'Not a snippet' : 'Use as a snippet', icon: 'snippet', run: () => actions.toggleSnippet(id) },
      ], { keep: true }),
    !texty && id && { label: store.get(id)?.snippet ? 'Not a snippet' : 'Use as a snippet', icon: 'snippet', run: () => actions.toggleSnippet(id) },
    texty &&
      submenu('Macro', 'play', [
        { label: 'Record or stop a macro (Ctrl+Shift+R)', icon: 'play', run: actions.toggleRecording },
        { label: 'Run the macro…', icon: 'skipForward', run: actions.runMacro },
      ]),
    texty &&
      submenu('Text from', 'scan', [
        { label: 'Text from an image…', icon: 'scan', run: actions.imageToText },
        window.desktop?.ocr && { label: 'Text from a screenshot…', icon: 'scan', run: actions.screenshotToText },
        dictationSupported() && !disk?.follow && { label: 'Dictate', icon: 'mic', run: actions.startDictation },
      ]),
    submenu('Copy and send', 'share', [
      disk && { label: isLocal() ? 'Copy into my files' : 'Copy into my files (synced)', icon: 'filePlus', run: () => actions.copyToFiles(disk.path) },
      !locked && { label: disk && !isRemotePath(disk.path) && !isContentPath(disk.path) ? 'Copy for Claude (the path)' : 'Copy for Claude (name and text)', icon: 'claude', run: () => actions.copyForClaude(store.session.active) },
      !locked && actions.commentCount?.(store.session.active) > 0 && { label: 'Copy for Claude with its comments', icon: 'claude', hint: 'The comments listed by line, with what each is on', run: () => actions.copyForClaudeWithComments(store.session.active) },
      !locked && actions.commentCount?.(store.session.active) > 0 && { label: 'Copy with its comments', icon: 'copy', hint: 'The text, then its comments listed', run: () => actions.copyWithComments(store.session.active, 'end') },
      texty && window.desktop?.typing && { label: 'Type into another window', icon: 'keyboard', run: () => actions.typeOut() },
      texty && id && { label: 'Send checklist to tracker…', icon: 'checklist', run: actions.sendChecklist },
      disk && !isRemotePath(disk.path) && window.desktop?.disk?.show && { label: 'Show in the file explorer', icon: 'external', run: () => actions.showOnDisk(disk.path) },
      disk && isContentPath(disk.path) && window.desktop?.android && { label: 'Open with another app…', icon: 'external', run: () => actions.openWithApp(disk.path) },
    ]),
    id &&
      submenu('Protect and file', 'lock', [
        settings.llm.enabled && !locked && !store.get(id)?.encrypted && { label: 'Suggest project and tags', icon: 'sparkle', run: actions.suggestFiling },
        // A locked note is encrypted by its own password (not the vault's passphrase).
        !locked && { label: store.get(id)?.encrypted ? 'Stop encrypting' : 'Encrypt', icon: store.get(id)?.encrypted ? 'unlock' : 'lock', run: () => actions.setEncrypted(id, !store.get(id)?.encrypted) },
        !locked && actions.lockItems && { label: 'Lock with a password…', icon: 'lock', hint: 'Its own password, asked every time it opens', run: () => actions.lockFile(fileKey(id)) },
      ]),
    id && { separator: true },
    id && { label: 'Move to trash', icon: 'trash', danger: true, run: () => actions.remove(id) },
  ];
  if (disk?.doc) return html`<${DiskBar} disk=${disk} buttons=${[(disk.asText || readsAloud(disk.doc)) && listenButton, shareButton]} moreItems=${docItems} actions=${actions} />`;
  if (disk && locked && !locked.open) return html`<${DiskBar} disk=${disk} locked buttons=${[]} moreItems=${lockedItems} actions=${actions} />`;
  // A password vault (ui/passwordVault.js) is never previewed or read aloud.
  if (disk && locked) return html`<${DiskBar} disk=${disk} locked buttons=${[lockButton, !vault && previewButton, !vault && listenButton]} moreItems=${() => moreItems()} actions=${actions} />`;
  if (disk && diagram?.shown) return html`<${DiskBar} disk=${disk} diagram buttons=${[diagramButton, shareButton]} moreItems=${() => moreItems()} actions=${actions} />`;
  if (disk) return html`<${DiskBar} disk=${disk} buttons=${[run && html`<${RunGroup} run=${run} actions=${actions} />`, diagramButton, previewButton, listenButton, shareButton]} moreItems=${() => moreItems()} actions=${actions} />`;
  if (repo) {
    // A tracker document: its item's title and project; the path is in the tooltip.
    const doc = store.doc(repo.path);
    const project = doc?.project && projects.find((p) => p.key === projectKey(doc.project));
    return html`<div class="filebar">
      <${WhereChip} kind="doc" label="Rumbo" state=${whereState({ kind: 'doc', repo, sync: { local: isLocal() } })} title=${`${kindHint('doc', isLocal())}\n${repo.path}`} />
      <span class="filebar-note" title=${`From the tracker: ${repo.path}`}><span class="filebar-title">${doc?.item.title || repo.name}</span></span>
      ${doc?.project && html`<${ProjectChip} project=${project} name=${doc.project} />`}
      <span class="spacer" />
      ${diagramButton}
      ${texty && previewButton}
      ${texty && listenButton}
      ${shareButton}
      <${MenuButton} label="More" items=${() => moreItems()} />
    </div>`;
  }
  if (!file) return null;
  const project = projects.find((p) => p.key === projectKey(file.project));
  const synced = html`<${WhereChip} kind="synced" label="My files" state=${whereState({ kind: 'synced', file, sync: syncInfo(sync) })}
    onClick=${() => (isLocal() ? undefined : isSyncConfigured() ? syncNow() : (location.hash = '#/settings'))} />`;
  if (sealed) {
    return html`<div class="filebar">
      ${synced}
      ${file.project && html`<${ProjectChip} project=${project} name=${file.project} />`}
      <span class="filebar-note"><${Icon} name="lock" size=${14} />Encrypted · locked on this device</span>
      <span class="spacer" />
      <${MenuButton} label="More" items=${() => [{ label: 'Move to trash', icon: 'trash', danger: true, run: () => actions.remove(file.id) }]} />
    </div>`;
  }
  if (locked && !locked.open) {
    return html`<div class="filebar">
      ${synced}
      ${file.project && html`<${ProjectChip} project=${project} name=${file.project} />`}
      <span class="filebar-note"><${Icon} name="lock" size=${14} />Locked with a password</span>
      <span class="spacer" />
      <${MenuButton} label="More" items=${lockedItems} />
    </div>`;
  }
  if (locked) {
    return html`<div class="filebar">
      ${synced}
      ${file.project
        ? html`<${ProjectChip} project=${project} name=${file.project} onClick=${() => actions.openDialog({ type: 'file', id: file.id })} />`
        : html`<button type="button" class="btn ghost sm add-project" onClick=${() => actions.openDialog({ type: 'file', id: file.id })}><${Icon} name="folder" size=${14} />Add project</button>`}
      <span class="filebar-note"><${Icon} name=${vault ? 'key' : 'unlock'} size=${14} />${vault ? 'Password vault · open' : 'Locked with a password · open'}</span>
      <span class="spacer" />
      ${lockButton}
      ${!vault && previewButton}
      ${!vault && listenButton}
      <${MenuButton} label="More" items=${() => moreItems(file.id)} />
    </div>`;
  }
  const linked = store.trackerItems().filter((i) => !i.deleted && i.url?.includes(`#/file/${encodeURIComponent(file.id)}`));
  return html`<div class="filebar">
    ${synced}
    ${file.project
      ? html`<${ProjectChip} project=${project} name=${file.project} onClick=${() => actions.openDialog({ type: 'file', id: file.id })} />`
      : html`<button type="button" class="btn ghost sm add-project" onClick=${() => actions.openDialog({ type: 'file', id: file.id })}><${Icon} name="folder" size=${14} />Add project</button>`}
    <span class="filebar-tags">
      ${file.tags.map((t) => html`<span class="tag" key=${t}>#${t}</span>`)}
      <button type="button" class="btn ghost sm" title="Name, project, tags and language" onClick=${() => actions.openDialog({ type: 'file', id: file.id })}><${Icon} name="tag" size=${14} />${file.tags.length ? 'Edit' : 'Tags'}</button>
    </span>
    <span class="spacer" />
    ${diagramButton}
    ${texty && previewButton}
    ${texty && listenButton}
    ${shareButton}
    ${settings.llm.enabled && texty && html`<button type="button" class="btn ghost sm" title="Summarize with the model" onClick=${actions.summarize}><${Icon} name="sparkle" size=${15} /><span class="label">Summarize</span></button>`}
    <button type="button" class="btn ghost sm" title=${linked.length ? `On the tracker: ${linked.map((i) => i.title).join(', ')}` : 'Add to the tracker as a task, idea or doc to read'}
      onClick=${() => actions.openDialog({ type: 'send', id: file.id })}>
      <${Icon} name="send" size=${15} /><span class="label">${linked.length ? 'In Rumbo' : 'Send to Rumbo'}</span>
    </button>
    <${MenuButton} label="More" items=${() => moreItems(file.id)} />
  </div>`;
}

export function SyncBadge({ sync, compact = false }) {
  // Local mode: the data stays here, nothing to show.
  if (isLocal()) return null;
  const configured = isSyncConfigured();
  let icon = 'cloud';
  let label;
  let cls = 'ok';
  if (sync.phase === 'disabled' || !configured) {
    icon = 'cloudOff';
    label = 'Sync off';
    cls = 'muted';
  } else if (sync.phase === 'syncing') {
    icon = 'sync';
    label = 'Syncing…';
    cls = 'busy';
  } else if (sync.phase === 'error') {
    icon = 'alert';
    label = 'Sync error';
    cls = 'error';
  } else if (sync.phase === 'offline') {
    icon = 'cloudOff';
    label = 'Offline';
    cls = 'warn';
  } else if (sync.pending) {
    icon = 'sync';
    label = `${sync.pending} unsynced`;
    cls = 'pending';
  } else {
    label = `Synced ${timeAgo(sync.lastSyncAt)}`;
  }
  const title = sync.error ?? (configured ? 'Sync now (Ctrl+S)' : 'Set up sync in Settings');
  return html`<button type="button" class="sync-badge ${cls} ${compact ? 'compact' : ''}" title=${title} aria-label=${label}
    onClick=${() => (configured ? syncNow() : (location.hash = '#/settings'))}>
    <${Icon} name=${icon} size=${16} />${!compact && html`<span>${label}</span>`}
  </button>`;
}

const INDENT_SOURCES = {
  detected: 'From the text',
  editorconfig: 'From .editorconfig',
  chosen: 'Picked for this file',
  default: 'The default (Settings → Editor)',
};

// The status bar's "Spaces: 4" / "Tab size: 4": tabs or spaces, the width, converting.
// The text size on this device: Aa opens − 14 px + and the usual size, open while you step.
// In a Terminals tab (`terminal`: { usual, min, max }) the terminals' own size.
function TextSizeButton({ size, actions, terminal = null }) {
  const usual = terminal?.usual ?? DEFAULT_FONT;
  const min = terminal?.min ?? MIN_FONT;
  const max = terminal?.max ?? MAX_FONT;
  const what = terminal ? 'Terminal text size' : 'Text size';
  const [at, setAt] = useState(null);
  const button = useRef(null);
  const box = useRef(null);
  useEffect(() => {
    if (!at) return;
    const onDown = (e) => !box.current?.contains(e.target) && !button.current?.contains(e.target) && setAt(null);
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setAt(null);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [at]);
  const step = (n) => actions.textSize(n, { quiet: true });
  return html`<button type="button" ref=${button} class="status-item status-btn-text status-text-size" aria-haspopup="dialog" aria-expanded=${Boolean(at)}
      aria-label=${`${what}: ${size} px`} title=${`${what}: ${size} px. Ctrl+= and Ctrl+- (or ${terminal ? 'a pinch on the terminal' : 'Ctrl+wheel, or pinch on a phone'}) change it, Ctrl+0 the usual size.`}
      onClick=${(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        // The size's own message would cover the popup.
        dismissToast('text-size');
        setAt(at ? null : { right: Math.max(8, innerWidth - r.right), bottom: innerHeight - r.top + 4 });
      }}>
      <span class="aa" aria-hidden="true">A<small>A</small></span><span class="hide-narrow">${size}</span>
    </button>
    ${at &&
    html`<div class="text-size-pop" ref=${box} role="dialog" aria-label=${what} style=${{ right: `${at.right}px`, bottom: `${at.bottom}px` }}>
      <button type="button" class="text-size-step" aria-label="Smaller text" title="Smaller (Ctrl+-)" disabled=${size <= min} onClick=${() => step(-1)}><span class="aa small" aria-hidden="true">A</span>−</button>
      <span class="text-size-value" aria-live="polite">${terminal ? 'Terminal ' : ''}${size} px</span>
      <button type="button" class="text-size-step" aria-label="Larger text" title="Larger (Ctrl+=)" disabled=${size >= max} onClick=${() => step(1)}><span class="aa" aria-hidden="true">A</span>+</button>
      <button type="button" class="btn ghost sm text-size-reset" title="Ctrl+0" disabled=${size === usual} onClick=${() => step(0)}>Usual size (${usual})</button>
    </div>`}`;
}

function IndentButton({ indent, actions }) {
  const [at, setAt] = useState(null);
  const button = useRef(null);
  const items = () => [
    { label: 'Indent with spaces', run: () => actions.setIndent({ tabs: false }), checked: !indent.tabs },
    { label: 'Indent with tabs', run: () => actions.setIndent({ tabs: true }), checked: indent.tabs },
    { separator: true },
    ...[2, 4, 8].map((n) => ({ label: `${n} ${indent.tabs ? 'columns per tab' : 'spaces'}`, key: `w${n}`, run: () => actions.setIndent({ size: n }), checked: indent.size === n })),
    { separator: true },
    { label: 'Convert the indentation to spaces', icon: 'replace', run: () => actions.convertIndent(false) },
    { label: 'Convert the indentation to tabs', icon: 'replace', run: () => actions.convertIndent(true) },
    { label: 'From the text again', icon: 'rotate', hint: INDENT_SOURCES[indent.source], run: () => actions.setIndent(null) },
  ];
  return html`<button type="button" ref=${button} class="status-item status-btn-text status-indent hide-narrow" aria-haspopup="menu" aria-expanded=${Boolean(at)}
      title=${`Indentation: ${INDENT_SOURCES[indent.source] ?? ''}. Click to change it or convert the file.`}
      onClick=${(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setAt(at ? null : { x: r.right, y: r.top - 4, right: true, above: true });
      }}>${indentLabel(indent)}</button>
    ${at && html`<${Menu} items=${items()} at=${at} label="Indentation" owner=${button} onClose=${() => setAt(null)} />`}`;
}

/**
 * A file's encoding and line endings: "UTF-8 · CRLF", "Windows-1252 · LF → CRLF · .editorconfig",
 * "Mixed" (a warning, also in narrow windows). A click: the menu that converts them (not for files
 * that cannot be saved here, nor locked ones: their text is the locked one).
 */
function EolButton({ disk, actions }) {
  const s = eolStatus(disk);
  const enc = `${disk.encoding === 'latin1' ? 'Windows-1252' : 'UTF-8'}${disk.bom ? ' BOM' : ''}`;
  const fixed = diskReadOnly(disk) || actions.isLockedTab?.(store.session.active);
  const encTitle = disk.encoding === 'latin1' ? 'Windows-1252 (Windows Western), kept when saving' : `UTF-8${disk.bom ? ' with a BOM' : ''}, kept when saving`;
  if (fixed) return html`<span class="status-item status-eol hide-narrow" title=${`${encTitle}\n${s.title.replace(/ Click to.*$/, '')}`}>${enc} · ${s.text}</span>`;
  return html`<button type="button" class=${`status-item status-btn-text status-eol ${s.tone === 'warn' ? 'tone-warn' : 'hide-narrow'}`} aria-haspopup="menu"
    title=${`${encTitle}\n${s.title}`}
    onClick=${(e) => {
      const r = e.currentTarget.getBoundingClientRect();
      actions.lineEndingsMenu({ x: r.right, y: r.top - 4, right: true, above: true });
    }}>
    ${s.tone === 'warn' && html`<${Icon} name="alert" size=${13} />`}<span class="status-eol-enc">${enc} · </span><span>${s.text}</span>
  </button>`;
}

// "5 lines changed" from the editor's Git changes.
const changedLines = (changes) => (changes ?? []).reduce((n, c) => n + (c.kind === 'deleted' ? 1 : c.to - c.from + 1), 0);

/**
 * The open file's language server: its state (click: the Language servers panel), or Set up…
 * when none is installed, or Start when it stopped.
 */
function ServerStatus({ lsp, open, actions }) {
  if (lsp.pending) return html`<span class="status-item status-lsp muted" title="Looking for a language server">Language server…</span>`;
  if (lsp.missing)
    return html`<button type="button" class="status-item status-btn-text status-lsp state-missing" title=${`No ${lsp.missing.language} language server ${whereLabel(lsp.missing.where)}: what to install`} onClick=${() => actions.setUpLanguageServer(lsp.missing)}>
      <${Icon} name="code" size=${13} /><span>Set up ${lsp.missing.language}…</span>
    </button>`;
  if (lsp.stopped)
    return html`<button type="button" class="status-item status-btn-text status-lsp state-stopped" title=${`${lsp.stopped} Click to start it again.`} onClick=${() => actions.retryLanguageServer()}>
      <${Icon} name="code" size=${13} /><span>${lsp.server ?? "Language server"} stopped · Start</span>
    </button>`;
  return html`<button type="button" class=${`status-item status-btn-text status-lsp state-${lsp.state}`} aria-pressed=${Boolean(open)} title=${`${lsp.server} (${whereLabel(lsp.where)}): ${lsp.state === 'running' ? 'checks this file and answers F12, Shift+F12, F2, completion and hover' : lsp.message || lsp.state}. Click for the Language servers panel.`} onClick=${() => actions.showLanguageServers()}>
    <span class="server-dot state-${lsp.state}" aria-hidden="true" /><span>${serverLabel(lsp)}</span>
  </button>`;
}

export function StatusBar({ recording, big, cursor, language, file, repo, disk, settings, actions, problems, problemsOpen, git, lsp, lspOpen, group, debug, debugOpen, project, terminals, diagram = false, vault = false, terminalsTab = null, comments = null }) {
  const setLanguage = (value) => file && actions.patch(file.id, { language: value === 'auto' ? '' : value });
  let state = '';
  const kind = file ? 'synced' : repo ? 'doc' : disk ? (isRemotePath(disk.path) ? 'remote' : 'disk') : null;
  const srv = kind === 'remote' ? serverOf(disk.path) : null;
  if (file && isLocal()) state = `Saved · edited ${timeAgo(file.modifiedAt)}`;
  else if (file) state = file.dirty ? 'Saved on this device · not synced yet' : file.sha ? `Synced · edited ${timeAgo(file.modifiedAt)}${file.modifiedBy ? ` on ${file.modifiedBy}` : ''}` : 'Saved on this device';
  if (repo) state = repo.dirty && !isLocal() ? 'Edited · goes to the tracker on the next sync' : 'Rumbo file';
  if (kind === 'disk') state = disk.dirty ? 'Not saved to disk · Ctrl+S saves' : disk.follow ? 'Following the file as it grows' : isLocal() ? `File on ${KINDS.disk.label.toLowerCase()}, edited where it is` : `File on ${KINDS.disk.label.toLowerCase()} · not synced`;
  if (kind === 'remote') state = `${protocolName(srv.conn?.protocol)} · ${remoteAddress(disk.path, srv.conn)}${disk.dirty ? (isPlace(srv.conn) ? ' · not saved there' : ' · not saved to the server') : ''}`;
  if (disk?.doc) state = `${documentLabel(disk.name)} · ${disk.asText ? 'its text, read-only' : 'shown as it looks, read-only'}`;
  const label = { synced: 'My files', doc: 'Rumbo', disk: KINDS.disk.label, remote: srv?.conn ? connLabel(srv.conn) : 'Server' }[kind];
  const connection = srv && { connected: 'Connected', connecting: 'Connecting…', error: `Not connected: ${srv.status.error}`, disconnected: srv.status.error ? `Not connected: ${srv.status.error}` : 'Not connected' }[srv.status.state];
  const projectNow = projectStatus(project);
  return html`<footer class="statusbar">
    <${RemoteStatus} />
    ${kind &&
    html`<span class="status-where kind-${kind}" title=${connection ? `${srv?.conn ? placeHint(srv.conn) : KINDS[kind].hint}\n${connection}` : kindHint(kind, isLocal())}>
      <${Icon} name=${srv?.conn ? connIcon(srv.conn) : KINDS[kind].icon} size=${13} /><span>${label}</span>${srv && html`<span class="conn-dot state-${srv.status.state}" aria-label=${connection} />`}
    </span>`}
    ${group &&
    html`<button type="button" class="status-item status-btn-text status-group" style=${group.color ? { '--gc': group.color } : undefined}
      title=${`Its tab group: ${group.name}${group.kind === 'folder' ? ` (${group.path})` : ''}. Click to show only its tabs.`} onClick=${() => actions.setTabView([group.id])}>
      <span class="view-dot" /><span>${group.name}</span>
    </button>`}
    <span class="status-item status-state hide-narrow" title=${file ? `${formatBytes(store.text(file.id).length)}` : ''}>${state}</span>
    ${recording && html`<button type="button" class="status-item status-btn-text status-recording" title="Recording a macro: Ctrl+Shift+R stops" onClick=${actions.toggleRecording}>● Recording macro</button>`}
    ${big && html`<span class="status-item status-big" title="A very large file: highlighting, wrapping and completion are off to keep it fast">Large file</span>`}
    ${comments?.count > 0 &&
    html`<button type="button" class="status-item status-btn-text status-comments" aria-pressed=${Boolean(comments.open)} title=${`${comments.count} open comment${comments.count === 1 ? '' : 's'} on this file (Ctrl+Alt+M adds one)`} onClick=${() => actions.command('comments-panel')}>
      <${Icon} name="chat" size=${13} /><span>${comments.count}</span>
    </button>`}
    ${problems &&
    html`<button type="button" class="status-item status-btn-text status-problems ${problems.list.some((p) => p.severity === 'error') ? 'has-errors' : problems.list.length ? 'has-warnings' : ''}"
      aria-pressed=${Boolean(problemsOpen)} title=${`${problemsSummary(problems.list)} (Ctrl+Shift+M; F8 goes to the next)`} onClick=${actions.toggleProblems}>
      <${Icon} name="xCircle" size=${13} /><span>${problems.list.filter((p) => p.severity === 'error').length}</span>
      <${Icon} name="alert" size=${13} /><span>${problems.list.filter((p) => p.severity !== 'error').length}</span>
    </button>`}
    ${cursor?.conflicts > 0 &&
    html`<button type="button" class="status-item status-btn-text status-conflicts"
      title=${`${cursor.conflicts} Git conflict${cursor.conflicts === 1 ? '' : 's'} in this file: keep the current change, the incoming one or both, from the bar above each. Click to go to the next${keysOfCommand('conflict-next') ? ` (${keysOfCommand('conflict-next')})` : ''}.`}
      onClick=${() => actions.nextConflict(1)}>
      <${Icon} name="branch" size=${13} /><span>${cursor.conflicts} conflict${cursor.conflicts === 1 ? '' : 's'}</span>
    </button>`}
    ${debug &&
    html`<button type="button" class=${`status-item status-btn-text status-debug state-${debug.status}`} aria-pressed=${Boolean(debugOpen)} title=${`Debugging ${debug.label}: ${debug.text}. F5 continues, F10 steps over, F11 into, Shift+F5 stops. Click for the Debug panel.`} onClick=${() => actions.toggleDebugPanel()}>
      <${Icon} name="bug" size=${13} /><span>${debug.text}</span>
    </button>`}
    ${lsp && html`<${ServerStatus} lsp=${lsp} open=${lspOpen} actions=${actions} />`}
    ${git &&
    html`<button type="button" class="status-item status-btn-text status-git hide-narrow"
      title=${`Git: branch ${git.branch}${git.tracked ? '' : ' · this file is new, not committed yet'}. Click to switch branches or make one; Ctrl+Shift+G for the Git panel.`}
      onClick=${() => actions.chooseBranch()}>
      <${Icon} name="branch" size=${13} /><span>${git.branch}</span>
    </button>
    ${git.tracked && git.changes && changedLines(git.changes) > 0 &&
    html`<button type="button" class="status-item status-btn-text status-git-changes hide-narrow"
      title=${`${changedLines(git.changes)} line${changedLines(git.changes) === 1 ? '' : 's'} changed since the last commit. Click to compare.`} onClick=${() => actions.compareWithHead()}>
      <span class="git-count">±${changedLines(git.changes)}</span>
    </button>`}`}
    ${projectNow &&
    html`<button type="button" class=${`status-item status-btn-text status-project hide-narrow tone-${projectNow.tone}`} onClick=${() => actions.projectSettings()}
      title=${`This project’s settings: ${project.path.replace(/^remote:\/\/[^/]+/, '')}\n${projectNow.text}\nClick to open them.`}>
      <${Icon} name="settings" size=${13} /><span>Project</span>
    </button>`}
    <span class="spacer" />
    ${cursor?.scope && html`<button type="button" class="status-item status-btn-text status-scope hide-narrow" title=${`In ${cursor.scope} · Ctrl+P then @ goes to another`} onClick=${() => actions.gotoSymbol()}>
      <${Icon} name="code" size=${13} /><span>${cursor.scope}</span>
    </button>`}
    ${cursor && html`<span class="status-item">Ln ${cursor.line}, Col ${cursor.column}${cursor.selected ? ` (${cursor.selected} selected)` : ''}${cursor.cursors > 1 ? ` · ${cursor.cursors} cursors` : ''}</span>`}
    ${cursor && html`<span class="status-item hide-narrow">${cursor.lines} lines</span>`}
    ${diagram && html`<span class="status-item" title="Shown as a diagram (draw.io); As text shows its XML">draw.io diagram</span>`}
    ${vault && html`<span class="status-item">Password vault</span>`}
    ${file &&
    !diagram &&
    !vault &&
    html`<label class="status-item status-select" title="Language (highlighting)">
      <select value=${file.language || 'auto'} onChange=${(e) => setLanguage(e.currentTarget.value)} aria-label="Language">
        <option value="auto">${file.language ? 'Auto (by name)' : `${language} (auto)`}</option>
        ${languageNames().map((name) => html`<option key=${name} value=${name}>${name}</option>`)}
      </select>
    </label>`}
    ${(repo || disk) && !diagram && !vault && html`<span class="status-item">${disk?.doc ? documentLabel(disk.name) : language || PLAIN_TEXT}</span>`}
    ${cursor?.indent && html`<${IndentButton} indent=${cursor.indent} actions=${actions} />`}
    <${TextSizeButton} size=${terminalsTab ? terminalsTab.size : clampFont(settings.fontSize)} terminal=${terminalsTab} actions=${actions} />
    ${!terminalsTab &&
    html`<button type="button" class="status-item status-btn-text ${settings.wordWrap ? 'on' : ''}" title="Word wrap (Alt+Z)" aria-pressed=${settings.wordWrap} onClick=${() => saveSettings({ wordWrap: !getSettings().wordWrap })}>
      <${Icon} name="wrap" size=${14} /><span class="hide-narrow">Wrap</span>
    </button>`}
    ${terminalsAvailable() && (terminals?.count && !terminals.shown
      ? html`<button type="button" class="status-item status-btn-text status-terminal hidden-running"
          title=${`${terminals.count} terminal${terminals.count === 1 ? '' : 's'} running, hidden: show ${terminals.count === 1 ? 'it' : 'them'} (Ctrl+\`)`}
          aria-label=${`Show the terminal: ${terminals.count} running`} onClick=${actions.showTerminals}
          onContextMenu=${(e) => (e.preventDefault(), actions.terminalMenu({ x: e.clientX, y: e.clientY, above: true }))}>
          <${Icon} name="terminal" size=${14} /><span class="hide-narrow">Terminal</span><span class="status-terminal-count">${terminals.count}</span>
        </button>`
      : html`<button type="button" class="status-item status-btn-text status-terminal"
          title=${`${disk ? `Open a terminal in this file’s folder${kind === 'remote' ? ' on the server' : ''} (Ctrl+\` shows or hides the terminal)` : 'Open a terminal (Ctrl+` shows or hides it)'}\nRight-click: Terminals tabs, saved sessions`}
          aria-label=${disk ? 'Open a terminal in this file’s folder' : 'Open a terminal'} onClick=${actions.terminalForFile}
          onContextMenu=${(e) => (e.preventDefault(), actions.terminalMenu({ x: e.clientX, y: e.clientY, above: true }))}>
          <${Icon} name="terminal" size=${14} /><span class="hide-narrow">Terminal</span>
        </button>`)}
    ${disk && !disk.doc && html`<${EolButton} disk=${disk} actions=${actions} />`}
  </footer>`;
}
