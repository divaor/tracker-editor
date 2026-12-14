// Which app the page runs in: the desktop app (Electron: `window.desktop` from its preload),
// the Android app (`window.desktop` from androidApp.js, platform 'android'), a browser, or a
// page using a computer from here (remote mode: `window.desktop` from remoteApp.js, the
// computer's platform, with `remoteComputer`).
// Features check for the part of `window.desktop` they use; these are for what is about the
// app as a whole (desktop keys and menus, background sync, what Settings explains).
export const isAndroidApp = () => globalThis.window?.desktop?.platform === 'android';
/** Using a computer from this device (remoteApp.js): `window.desktop` is that computer's, over the network. */
export const isRemoteMode = () => Boolean(globalThis.window?.desktop?.remoteComputer);
export const isDesktopApp = () => Boolean(globalThis.window?.desktop) && !isAndroidApp() && !isRemoteMode();
