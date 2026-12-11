// Copying a password (0.64; passwords.js): the desktop app writes it from the main process with the
// formats that keep it out of clipboard histories and takes it off after `seconds` (preload
// clipboardHistory.copySecret); the Android app marks it sensitive (plugin copySecret); a browser
// writes it and, when the time is up, takes it off if it can tell the clipboard still holds it
// (or, unable to read it, while this page has the focus).

let webSecret = null; // { text, timer }

async function webClearNow() {
  const s = webSecret;
  webSecret = null;
  if (!s) return false;
  clearTimeout(s.timer);
  try {
    if ((await navigator.clipboard.readText()) !== s.text) return false;
  } catch {
    if (!document.hasFocus()) return false;
  }
  try {
    await navigator.clipboard.writeText('');
    return true;
  } catch {
    return false;
  }
}

/** Puts `text` on the clipboard as a secret, taken off after `seconds` (0: left there). */
export async function copySecret(text, seconds = 30) {
  if (!text) return;
  const d = globalThis.window?.desktop;
  if (d?.clipboardHistory?.copySecret) return void (await d.clipboardHistory.copySecret(text, seconds));
  if (d?.android?.copySecret) return void (await d.android.copySecret(text, seconds));
  await navigator.clipboard.writeText(text);
  clearTimeout(webSecret?.timer);
  webSecret = { text, timer: seconds > 0 ? setTimeout(webClearNow, seconds * 1000) : null };
}

/** Takes a copied secret off the clipboard now, if it is still there (a vault locked). */
export async function clearSecret() {
  const d = globalThis.window?.desktop;
  try {
    if (d?.clipboardHistory?.clearSecret) return await d.clipboardHistory.clearSecret();
    if (d?.android?.clearSecret) return await d.android.clearSecret();
  } catch {
    return false;
  }
  return webClearNow();
}
