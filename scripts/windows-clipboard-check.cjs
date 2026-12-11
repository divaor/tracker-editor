// Windows, in Electron (Release's Windows build runs it: npx electron scripts/windows-clipboard-check.cjs):
// a password copied as electron/secretClip.cjs writes it. Windows itself (System.Windows.Forms in
// PowerShell, another process) must see the text and the formats CanIncludeInClipboardHistory and
// CanUploadToCloudClipboard as a DWORD 0, and ExcludeClipboardContentFromMonitorProcessing, by
// those names. Exits 1 when something is not as it should be.
const { app, clipboard, ClipboardItem } = require('electron');
const { execFileSync } = require('node:child_process');
const { writeSecret } = require('../electron/secretClip.cjs');

const SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
$d = [System.Windows.Forms.Clipboard]::GetDataObject()
$out = @{ formats = @($d.GetFormats()); text = [System.Windows.Forms.Clipboard]::GetText() }
foreach ($n in 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard') {
  $v = $d.GetData($n)
  if ($v -is [System.IO.MemoryStream]) { $out[$n] = @($v.ToArray()) } elseif ($v -ne $null) { $out[$n] = @([byte[]]$v) }
}
$out | ConvertTo-Json -Compress -Depth 3
`;

async function check() {
  if (process.platform !== 'win32') throw new Error('Windows only');
  const text = `tinta-check-${Date.now()}`;
  const wrote = await writeSecret(clipboard, ClipboardItem, text);
  if (!wrote) throw new Error('Electron refused the formats: only the text was written');
  const seen = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', SCRIPT], { encoding: 'utf8' }));
  const problems = [];
  if (seen.text !== text) problems.push(`the text read back is ${JSON.stringify(seen.text)}`);
  for (const name of ['ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard']) {
    if (!seen.formats.includes(name)) problems.push(`no ${name} among ${seen.formats.join(', ')}`);
  }
  for (const name of ['CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard']) {
    const bytes = seen[name] ?? [];
    if (bytes.length < 4 || bytes.slice(0, 4).some((b) => b !== 0)) problems.push(`${name} is ${JSON.stringify(bytes)}, not a DWORD 0`);
  }
  await clipboard.writeText('');
  if (problems.length) throw new Error(problems.join('; '));
  console.log(`Clipboard: OK (${seen.formats.join(', ')})`);
}

app.whenReady().then(
  () => check().then(() => app.exit(0), (err) => (console.error(`Clipboard check failed: ${err.message}`), app.exit(1))),
);
