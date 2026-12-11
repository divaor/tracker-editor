// A password put on the clipboard (0.64; main.cjs clip:secret): written with the formats that keep
// it out of clipboard histories. Windows: ExcludeClipboardContentFromMonitorProcessing (its being
// there says "do not watch"), CanIncludeInClipboardHistory and CanUploadToCloudClipboard as a DWORD
// 0 (Win+V's history and the cloud clipboard leave it out); macOS: org.nspasteboard.ConcealedType
// (managers that follow nspasteboard.org); Linux: x-kde-passwordManagerHint "secret" (KDE's
// Klipper and others). clipHistory.cjs reads the same marks for Tinta's own history.

const rawFormat = (format) => `electron application/osclipboard;format="${format}"`;
const DWORD_ZERO = () => new Blob([new Uint8Array(4)]);

/** The formats of a secret `text` on `platform`: { format: string | Blob }. */
function secretFormats(text, platform = process.platform) {
  const formats = { 'text/plain': text };
  if (platform === 'win32') {
    formats[rawFormat('ExcludeClipboardContentFromMonitorProcessing')] = DWORD_ZERO();
    formats[rawFormat('CanIncludeInClipboardHistory')] = DWORD_ZERO();
    formats[rawFormat('CanUploadToCloudClipboard')] = DWORD_ZERO();
  } else if (platform === 'darwin') formats[rawFormat('org.nspasteboard.ConcealedType')] = new Blob(['']);
  else formats[rawFormat('x-kde-passwordManagerHint')] = new Blob(['secret']);
  return formats;
}

/** Writes `text` as a secret (`Item`: Electron's ClipboardItem); plain text when the formats are refused. */
async function writeSecret(clipboard, Item, text, platform = process.platform) {
  try {
    await clipboard.write([new Item(secretFormats(text, platform))]);
    return true;
  } catch {
    await clipboard.writeText(text);
    return false;
  }
}

module.exports = { rawFormat, secretFormats, writeSecret };
