# Tinta guide

Tinta was called Tracker Editor until version 0.53, and Rumbo, the app it works with, was Tracker. Only the names changed: your files, links and settings are the same.

Tinta is a Notepad++-style editor for the notes, snippets, logs and code you paste somewhere and want to find again. Keep dozens of files open in tabs. Everything is saved the moment you paste or type, on this computer with the tracker, or, once you turn on sync, in the same private GitHub data repo as the tracker, so your files are on your computers and your phone.

Version 0.56.0 · Download: https://github.com/divaor/tracker-editor/releases/latest · Web app: https://divaor.github.io/tracker-editor/

---

## 1. Get it and connect it

### Desktop (work PC, home PC)

Download from **https://github.com/divaor/tracker-editor/releases/latest**:

| System | File |
| --- | --- |
| Windows | `Tinta Setup 0.39.0.exe` (installer) or `Tinta-0.39.0-portable.exe` (no install, no admin rights) |
| macOS | `Tinta-0.39.0-arm64.dmg` |
| Linux | `Tinta-0.39.0.AppImage` |

The builds are not code-signed, so the first launch warns you. On Windows, choose *More info → Run anyway*. On macOS, right-click the app → *Open*. Installing the desktop app also registers `tracker-editor://` links, so the tracker's **Open in editor** opens files straight in it.

**Tinta as your editor (Windows).** The installed app adds itself to Explorer: right-click a text or code file → **Open with → Tinta** (it never becomes their default program unless you choose that), **Edit with Tinta** on any file, and **Open in Tinta** on folders (Windows 11: under **Show more options**). The file opens as a tab edited in place; a folder opens in Folders. Turn it on or off in **Settings → Desktop → Tinta in Explorer** (the portable app starts with it off). To make it the default for a type: right-click a file → **Open with → Choose another app → Tinta → Always**. On macOS it is in Finder's **Open With** for text and code files; a file given on the command line (`"Tinta.exe" notes.txt`) opens too.

### The tinta command: open files from a terminal (desktop)

Like VS Code's `code`: in any terminal (cmd, PowerShell, Git Bash, WSL, Terminal, bash, zsh…), `tinta` opens things in Tinta, starting it when it is not running and bringing it to the front.

| Type | What happens |
| --- | --- |
| `tinta notes.txt` | The file opens as a tab edited in place, and its folder shows in **Folders** with the file picked. A folder shown already that holds it stays as it is (your project stays open); otherwise its folder is placed as Folders' list places one: beside the others for another drive, else in place of the current one. Several names open several files. |
| `tinta .` or `tinta some/folder` | The folder shows in Folders. |
| `tinta notes.txt:12` or `tinta notes.txt:12:5` | It opens at line 12 (column 5), when no file has that whole name. |
| `tinta new-name.md` | A name that is not there, in a folder that is, opens as an empty tab marked **New file**: **Save** makes it there (nothing is made until then). A name whose folder is not there says **Not found**. |
| `tinta` | Brings Tinta to the front. |

Relative names are read from the folder you typed them in. A file or folder given to `tinta` can be opened and changed in Tinta from then on, as with one you pick in the open dialog (you typed it yourself).

**Install it**: **Settings → Desktop → The tinta command** (or the command *The tinta command* in Ctrl+Shift+P), which also says where it stands and has **Remove**.

- **Windows**: the installed app puts it in by itself (the portable app from the button): two small scripts in Tinta's own folder (`%APPDATA%\Tracker Editor\bin`: `tinta.cmd` for cmd and PowerShell, `tinta` for Git Bash and WSL), and that folder on your Path (only yours; nothing else in your Path changes). Terminals opened from then on find it; ones open already need opening again, Tinta's own find it at once. Uninstalling Tinta takes it out of your Path.
- **macOS**: a link `tinta` in `~/.local/bin` when your shell's PATH has that folder, else in `/usr/local/bin`, which asks for an administrator's password.
- **Linux**: a link `tinta` in `~/.local/bin`. If that folder is not on your PATH yet (Settings says so), log out and in again, or add `export PATH="$HOME/.local/bin:$PATH"` to `~/.profile`.

The scripts name this copy of Tinta. When it moves (a portable exe or an AppImage put somewhere else), Tinta writes them again when it starts; when another copy that is still there wrote them, Settings says so, with **Use this copy**. A `tinta` that is not Tinta's is left alone.

On a server you reach over SSH, a `tinta` there opens its files here too: see [The tinta command on a server](#the-tinta-command-on-a-server-ssh).

The tinta command brings **tinta-edit** along: an editor that works inside the terminal itself (below).

### tinta-edit: an editor in the terminal

`tinta-edit notes.txt` edits the file right in the terminal, without a window: over SSH, in a server's console, as `EDITOR` for `git commit` and `crontab -e`, wherever nano would do. It reads and writes files the way Tinta does: each line keeps its own ending (CRLF stays CRLF; a mixed file stays mixed except for the lines you add), UTF-8 with or without a BOM, UTF-16 and Windows-1252 come back as they were, and a file is written in place (its owner, permissions and links stay) after the new text was written whole beside it. If the connection drops, what was not saved is kept beside the file as `notes.txt.tinta-save`.

| Keys | |
| --- | --- |
| Ctrl+S, Ctrl+Q | Save; quit (it asks about unsaved changes) |
| Ctrl+F, F3, Ctrl+R | Find as you type (Alt+C any case or this case, Alt+R regular expression); next match; replace, asking Yes / No / All the rest |
| Ctrl+G | Go to line (`120`, or `120:5`) |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut (the whole line when nothing is selected), paste. Text from your computer: the terminal's own paste. |
| Ctrl+K, Ctrl+D, Alt+Up/Down | Cut the line, duplicate it, move it |
| Tab, Shift+Tab, Ctrl+/ | Indent, outdent, comment the lines |
| Ctrl+O, Ctrl+W, Alt+, Alt+. | Open another file (Tab completes), close one, go between them |
| Ctrl+P | Every command: wrap long lines (Alt+Z), line numbers, line endings LF or CRLF, encoding, tabs or spaces, sort, upper and lower case… |
| F1 | All the keys |

**A file you may not write** (`/etc/hosts`, a system file): tinta-edit says so when it opens it, and you can still edit it. `Ctrl+S` then offers **As administrator**: on Linux and macOS `sudo` (or `doas`) asks for your password in the terminal and writes the file in place (its owner, permissions and links stay); after that, `Ctrl+S` goes straight there. On Windows, Windows asks for permission (UAC) on its own desktop; over SSH nothing can ask, so start tinta-edit as administrator there.

The mouse works (click, drag, double-click a word, the wheel); **Alt+M** gives it back to the terminal, to select its text the terminal's way (most terminals also do that with Shift+drag). `tinta-edit app.log:120:5` and `tinta-edit +120 app.log` open at a line; `some-command | tinta-edit -` edits what a command printed; `tinta-edit -r file` only shows it.

**Where it is**: installing the tinta command (above) puts `tinta-edit` beside `tinta`, on your PATH the same way. **Setting the tinta command up on a server** puts the build for that server's system there too. It is also a download of its own on each release (`tinta-edit-<version>-linux-amd64`, `-windows-amd64.exe`, `-darwin-arm64`…, with their SHA-256 sums): one file, nothing to install; copy it anywhere and run it (on Linux and macOS, `chmod +x` it first). Builds: Windows, macOS and Linux on x64 and ARM, 32-bit ARM Linux (Raspberry Pi) and FreeBSD.

### Android: the app

The editor as an Android app, with what a web page cannot do: **Open with** from other apps, **Folders** on the phone, **servers** and **terminals**. For Android 7 and later on 64-bit phones (nearly all from the last ten years).

1. Install **Obtainium** (from https://github.com/ImranR98/Obtainium/releases or F-Droid). It installs apps from their GitHub releases and keeps them up to date.
2. In Obtainium: **Add app**, paste `https://github.com/divaor/tracker-editor`, **Add**, then **Install** (the newest `Tinta-….apk`). The first time, Android asks to let Obtainium install apps: allow it.
3. Obtainium tells you when there is a new version and installs it over the old one; your files and settings stay. (Or download the `.apk` from the releases page and open it; then updates are by hand.)

What the app adds:
- **Open with**: in Files, a file manager, Gmail or Drive, open a text or code file with **Tinta**: it opens as a tab edited where it is, and **Save** writes it back (a file the other app only lets you read says **Read-only**). The tab's ⋯ → **Open with another app** hands it on. PDFs, e-books, Word, OpenDocument, RTF, spreadsheets and presentations open too, shown as they look (see [Documents](#documents-pdfs-e-books-word-and-more)).
- **Share** text, links or files to **Tinta**: they become new files. Select text in any app → ⋮ → **Tinta**: a new note with it. Long-press the app's icon for **New note** and **Voice note**.
- **Folders** (the sidebar's **Folders**): folders on the phone and its memory card, as on a computer (see [Folders](#folders-a-file-explorer)). **Open a folder…** asks the first time for **All files access** (Android's permission for file managers: allow it for Tinta, then come back and tap it again; the editor only opens the folders you pick). Then choose **Phone storage**, **Documents**, **Download**, the memory card, or **Another folder…**. **Tap** a folder or a file to open it; a **long press** gives its menu, where **Select** lets you tap others to pick them too (**Done** when finished). **Delete** is for good here: Android has no Trash for these files.
- **Compare two folders** and **two panes** (a folder's long-press menu): on the phone, on a server or one of each, laid out for a phone, and **Sideways** turns the app to landscape for them (see [Comparisons on a phone](#comparisons-on-a-phone)).
- **Servers**: SFTP, FTP and FTPS, their terminals, find in a folder, transfers and mirrors, as on a computer (see 11). Saved passwords are encrypted with a key kept in the phone's secure hardware.
- **A terminal on the phone**: the status bar's **Terminal** opens Android's own shell in the open file's folder, with its basic commands (`ls`, `cat`, `grep`, `cp`, `mv`…). See [Terminals on a phone](#terminals-on-a-phone-touch-screens) for the keys row, scrolling and text size.
- **SSH on the phone**: Android has no `ssh` command, but Tinta connects over SSH itself. In a terminal, **+** → **Connect to a new server…** (or one of your servers), or the keys row's **⋯** → **Server…**: fill in the address, your user name and a password or a key file, and the server's terminal opens (its files show in Folders too, over SFTP). Typing `ssh user@host` in the phone's shell says it has no ssh, and offers **Connect** to that server.
- **Git on SSH servers**: a folder there in a Git repository gets its branch in Folders, the **Git panel** (stage, commit, branches, stash, pull and push), blame and the bar of changed lines, with the server's own `git` (see [Git on a server](#git-on-a-server)). The phone has no Git of its own, so folders on the phone get none.
- **A model on your computer** (Ollama, LM Studio) answers the phone over your network, without CORS settings: see [Option A](#option-a-a-model-on-this-computer-ollama-lm-studio).
- **Back** closes what is open (a dialog, a panel, the sidebar), then leaves the app.
- **Something not working?** Long-press the app's icon → **Send a log** (it works even when the app is stuck), or **Settings** → **Send a log** at the bottom. It opens the share sheet with a text file: send it by email, WhatsApp, Drive… It says what the app did and what Android recorded about its crashes and freezes; it has file paths and server names, never passwords or the text of your files.

The app keeps its own data, apart from the web app in the phone's browser: to have your files in it, sync with GitHub there too (**Settings → Where your data is**).

### Phone: the web app (iPhone, or without installing the app)

1. Open https://divaor.github.io/tracker-editor/ on the phone.
2. Install it: Android ⋮ → **Install app**; iPhone Share → **Add to Home Screen**.
3. To send text or files from other apps to the editor (Android), use their **Share** button and pick **Tinta**. If it isn't listed, remove the app from the home screen and install it again.

### Use your computer from your phone (desktop + phone)

Tinta on your phone (the Android app, or the web app in the phone's browser) can open your computer's Tinta: its folders and files, terminals that run there, Git, finding in folders, comparing. It works from anywhere, as long as Tinta is open on the computer (in the tray is enough).

**On the computer:** Settings → **Use this computer from your phone** → **Allow phones I pair to use this computer**. Then pick a way for the phone to reach it:

- **Through Tailscale** (recommended): install Tailscale on the computer and on the phone, signed in to the same account. In Settings, **Set it up** asks Tailscale to give this computer's address to your devices only (it runs `tailscale serve`). HTTPS certificates must be on in your tailnet (Tailscale's admin console → DNS).
- **Through your relay**, for networks where Tailscale cannot run: a small Worker on your own Cloudflare account passes the messages and cannot read them. Deploy it once with the **Deploy Tinta relay** workflow (repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, the same as Rumbo's connector), paste its address (`https://tinta-relay.<you>.workers.dev`) and **Claim it**: the first Tinta to claim a relay owns it. Another computer of yours can use the same relay with the key Settings shows.

**Pair the phone:** **Pair a phone…** shows a QR code. Scan it with the phone's camera: Tinta's web app opens; tap **Pair**, then **Allow** in the question the computer shows. The code works once, for ten minutes. In the Android app, paste the link instead: Settings → **Use a computer from here** → *Or paste a pairing link*.

**Use it:** on the phone, Settings → **Use a computer from here** → **Open**. The page becomes that computer's: the status bar shows its name (green when connected, "through the relay" when it goes that way), Folders shows its folders, the terminal's **+** opens a shell there, and files open and save there. Questions the computer would ask in a dialog (going up past a folder, trusting a project, picking a folder) are asked on the phone, with a folder browser of the computer. Your notes in My files sync as usual. Tap the computer's name in the status bar to go **back to this device**.

**Terminals are shared:** a terminal opened from the phone keeps running on the computer when the phone goes away, and the computer's window can join it (terminal **+** → *Running here: join it*), and the other way round: both see the output and can type, and the terminal takes the size of whoever typed last. Closing a joined terminal's tab leaves it running for the other.

**What stays on the computer:** its secrets and tokens, its model settings, its clipboard, typing into other windows, saving as administrator and its own server connections are not reachable from the phone. A file "opened with its program" comes to the phone as a download.

**Security:** each phone gets its own key when you allow it; everything between them is encrypted end to end (AES-256-GCM, new keys for each connection), whichever way it goes. Remove a phone in the computer's Settings and it is disconnected at once. A paired phone can do on the computer what this window can, including running commands: pair only your own devices, and check that your workplace allows remote access to a work computer.

### Your data: on this computer, or synced with GitHub

**A new install keeps everything on this computer**, with nothing about syncing shown. On the desktop that is a data folder, `Documents/Tracker data`, which **Rumbo** on the same computer shares: its projects and tags are yours, its documents open here, and **Send to Rumbo** lands there at once. In the browser it is the browser's storage, shared with the tracker opened in the same browser. **Settings → Where your data is** says where (on the desktop, **Show the folder**; copying it is a backup). History is kept there too, for 180 days.

**To sync across your devices** (phone, other computers, the Claude connector): **Settings → Where your data is → Sync across your devices with GitHub…**:

1. In the **tracker**, open **Settings → Sync with GitHub → Copy setup code** (with the token), or create a token (see the tracker's guide).
2. Paste it into **Setup code**, press **Apply**, name the device (e.g. *Work PC*) and press **Copy my data to GitHub and sync**.

Everything on this computer is copied to the repo first, so nothing is lost; a repo that already has data from other devices is merged (the newest edit of each item wins; files from both stay). The tracker on this computer then offers to follow. The editor uses the tracker's repo, token and projects; its own files go to `editor/` in that repo. **Stop syncing with GitHub and keep everything on this computer…** goes back (the repo keeps its copy).

While it syncs by itself (every minute, a moment after you type, and when you come back to the window), a round with nothing new costs one small request: the editor downloads the tracker's data again only when it changed, and your typing is never held up by it. **My files** shows the first 150 files and documents and more as you scroll down, so a long list stays quick.

On an iPhone, apps added to the home screen each keep their own storage: the editor and the tracker work together there in Safari, or through GitHub.

---

## 2. The basics

- **New file**: `Alt+N` (desktop: `Ctrl+N`), the **+** at the end of the tabs, or double-click the empty tab bar. Untitled files are `new 1`, `new 2`… like Notepad++.
- **Saved at once**: pasted text and new tabs are written to disk immediately; typing a quarter of a second after the last key. A crash or a power cut keeps your work, and your tabs come back exactly as you left them.
- **Synced**: a few seconds after you stop typing, every few minutes, when you come back online, and with `Ctrl+S`. The badge at the top shows *Synced*, *Syncing…*, *N unsynced* or *Offline*. A dot on a tab means it has changes not synced yet.
- **Two devices edited the same file?** Nothing is lost: the version synced second is kept, and the other becomes a copy named after its device.
- **Where each file lives**: at a glance, by color. Every tab has a colored top line, the file bar starts with a chip, the status bar starts with a colored box, and the editor has a thin frame in the same color:

  | Color | Where | The chip says |
  | --- | --- | --- |
  | Green | **My files**: synced to your data repo | Synced · Not synced yet · Not synced · offline |
  | Blue | **Rumbo**: a document attached to a tracker item | Synced · Not synced yet |
  | Amber | **This computer**: a file edited where it is, not synced | Saved · Not saved · Changed on disk · Following |
  | Pink | **A server** (SFTP, FTP): saved back to the server, not synced | Saved on the server · Not saved to the server · Saving… · Changed on the server · Not connected |

  Hover the chip for more. Turn the frame off in **Settings → Editor**. Undo your edits back to what the file holds and it says **Saved** again (nothing to save).
- **What kind of file**: in the **tabs**, **My files** and **Folders** each file has an icon in the color of its kind, so you see it without reading the extension: letters for code (**JS**, **PY**, **C#**…), braces for JSON, `#` for CSS, `</>` for HTML, a table for CSV, a picture, a box for archives, a key for keys and `.env` files… Untitled files take theirs from their language. Hover an icon for the kind. A tab's top line still says where its file lives (its color), and comparisons, terminals and history keep their own icons. Turn them off in **Settings → Editor → File type icons**.
- **Names from the content**: an untitled tab you paste or write into gets a name that says what it is: from the model when one is connected (e.g. `Deploy runbook.md`), otherwise from a heading on its first line. The message has **Undo**.

### Finding things

- `Ctrl+P` **Open a file**: type part of a name or project (fuzzy). Enter on a name that doesn't exist creates it. In the desktop app it also finds the files in the folders open in **Folders** (on this computer and on connected servers), by name or by path (`lib/util`); they show the folder they are in and open in place. A whole path works too, with its variables (`%USERPROFILE%\.tinta`, `$HOME/src`, `~/notes`, and `$n\out.txt` with a variable a terminal set; `Tab` completes a folder: see *Type a path with its variables* in section 10). With nothing typed it lists your open tabs, then the files changed last; as you type, the matches come under **My files**, **Rumbo documents** and **In your folders** (the section with the best match first), each row with where the file is, its project and when it changed, the letters you typed marked. `↑` `↓` move (the list follows), `Page Up` / `Page Down` a page at a time, `Ctrl+Home` / `Ctrl+End` (or `Home` / `End` with nothing typed) the first and the last. The line at the bottom lists what else it does: `>` commands, `@` this file's functions and sections, `#` any file's, `?` ask (with a model on); click one to switch.
- **Find by asking** (with a model on): type a question in `Ctrl+P`, or start with `?`. See [Find by asking](#find-by-asking) below.
- `Ctrl+Shift+F` **Find in files**: in all files, the filtered ones or the open tabs, with case, whole word and regex options. Tick the files found and press **Open N selected**, or **Open all**: each opens at its first match, the first one in front. The ↗ button opens one file; the list button folds the results to file names. On a phone the panel closes so you see the file.
- `Ctrl+F` **Find in this file**: a bar over the text. **Aa** (match case), **ab** (whole word) and **.\*** (regular expression) are toggles inside the field; next to it, how many matches there are and which one you are on ("3 of 12"). **As you type** it goes to the first match from where you were (around the end if there is none after it) and shows it in the middle of the screen, with the keys still in the field. `Enter` / `Shift+Enter` (or ↓ / ↑) go to the next / previous one, brought to the middle too unless it already shows near there; the third button selects them all (`Alt+Enter`), × or `Escape` closes it.
- `Ctrl+H` **Replace** (macOS: `Cmd+Alt+F`), or the chevron at the left of the bar: a second line with the replacement. **Replace** changes the next match in one click (`Enter` in the field), **Replace all** every one (`Ctrl+Enter`). The line stays open next time until you close it with the chevron.
- `Ctrl+G`: go to a line.
- **The sidebar** (`Ctrl+B`): every file, newest first, or by name or project. Filter by text or by a tag. **All / Work / Personal / Projects** at the top limits the list to some projects, as in the tracker.

### Find by asking

When you don't remember a file's name or where you left it, ask in your own words: press `Ctrl+P` and type the question, for example *the file where I copied a docker command*, *notes about the coal forest layer*, *the SQL I wrote for the gateway last month*, *show me the files of Deep Time*, *my notes with no name*, or *search my encrypted files*. A question shows **✦ Ask: …** at the top of the list (`Enter` asks); anything after a `?` is asked too. Plain words keep finding names as before. The command **Find by asking** (`Ctrl+Shift+P`) opens `Ctrl+P` ready for a question.

- **How it works**: the model works out what to look for (words, other words with the same meaning, the shape of a command, a project, a time), the editor searches your files, the tracker's documents and items, and (desktop) the text files in the folders open in Folders, here and on connected servers, and the model picks the best ones, each with a line on why.
- **The results** open in a panel: the file's name, where it is, why it fits and the line that matched. Click one to open it at that line. **Open all**, **Show only these** (the tab bar shows just these tabs, as a view called **Found: …**; **All tabs** in `Alt+V` brings the others back), **Ask about these** (the model's panel answers from just these files) and the ones that matched but were not picked, under **more**.
- **Rumbo items** show too, marked **Rumbo**: clicking one opens it in the Rumbo app (when it is installed on this computer), else in the tracker's web app.
- **Encrypted files** (passwords, keys) are found by their name only, on this device, and shown apart: their contents never go to the model, nor their names. Ask for them (*search my encrypted files*, *password files*) and **Open all as a group** opens them together as the **Found** view.
- **What goes to the model**: your question, the names of your projects, tags and folders, and the matching lines of the best candidates (never whole files). A model on your computer keeps it all there. **Settings → Editor → Find by asking: send the model only names** sends no lines at all. It needs a model that answers at once, not a service that answers later.

### Projects and tags

- The tracker's projects and tags. In the file bar, **Add project** or **Tags**, or open **⋯ → Details…** for the name, project, tags and language.
- New projects created here appear in the tracker.
- With the model on, a new note gets one of your projects and a few tags by itself (see 6).

### Your layout

- **Text size**: smaller to fit more on a small screen, larger to read easily. On a phone, **pinch** the text with two fingers (the page itself stays as it is). On a computer, `Ctrl+=` / `Ctrl+-` (Mac `Cmd`), or `Ctrl` and the mouse wheel over the text; `Ctrl+0` goes back to the usual 14 px. Or tap **Aa** in the status bar for **A−** / **A+** and **Usual size**. Each device keeps its own size (also in **Settings → Editor → Text size**). The desktop's **View** menu has them too; zooming the whole window (menus and lists too) is there as well, without keys. On a phone the line numbers take less room too (smaller numbers, problems as a thin colored bar next to them); turning off **Settings → Editor → Line numbers and folding** hides the numbers altogether.
- **The sidebar's width**: drag its right edge, for example to see long names in folders. Double-click the edge to go back to the default width.
- **Text and preview**: drag the line between them to give either side more room; double-click it for half and half. Panes side by side: drag the line between two; double-click for even widths.
- **Clearing a filter**: the × at the end of a search or filter field empties it (`Escape` too in the sidebar's filters).

### Editing tools

- **Format document** (`Shift+Alt+F`, ⋯ menu, or **Edit → Format Document**): tidies the file, or only the selection (for example the JSON inside a log line). **JSON** on one line becomes one value per line (numbers and text exactly as written, comments kept); also **XML**, **SQL** (by dialect: pick PostgreSQL, MySQL, MS SQL… in the status bar), **JavaScript**, **TypeScript**, **CSS/SCSS/Less**, **HTML**, **Vue**, **Markdown**, **YAML** and **GraphQL**. It uses the file's name or the language picked in the status bar; text with no name is formatted when it looks like JSON or XML. A file with a language server that formats (Go, C, Rust…) uses the server's (see Language servers). Something it cannot read says what and where; `Ctrl+Z` takes a format back.
- **Line numbers**: click one (on a phone, tap it) to select that line and open a small menu by it: **Copy**, **Cut**, **Paste** and **Select all**, and under **⋯** **Duplicate**, **Comment**, **Delete** and **Ask** (the model, about those lines). `Shift+click` selects from the selection up to that line; a right-click (a long press on a phone) opens the menu for what is selected. On a phone the keyboard stays down, so it does not cover the text. `Ctrl+L` selects the line too; again, the next one as well.
- **The edit bar (phones and tablets)**: while you type, a bar takes the status bar's place right above the keyboard, with the keys a phone keyboard lacks: **Tab**, **Ctrl** (the next key or letter comes with it: Ctrl, then `a` selects all, `z` undoes, `/` comments, `f` finds, `s` saves; Ctrl, then → jumps a word), **Select** (the arrows select, as with Shift), the **arrows** (hold one to keep going), **Undo** and **Redo**. **{ }** switches to a row of symbols (brackets and quotes close as when typed; swipe it sideways for more), and the keyboard icon goes back. **⋯** shows the tools: Copy, Cut and Paste (with nothing selected, the whole line), Select all, Select line, Find, Save (a file on disk; Sync for files synced with GitHub), Comment, Duplicate, Delete line, Line up / down, Outdent / Indent, Line start / end, Go to line, Esc, Ask (the model) and **Hide keyboard**. When the keyboard goes down (the phone's Back), the status bar comes back. Turn it off in **Settings → Editor → Edit bar while typing on a touch screen**.
- **Comments** (`Ctrl+Alt+M`, Mac `Cmd+Option+M`; or right-click → **Add a comment**): select some words (or put the cursor on a line) and write a note about them, as in a shared document. The words get a yellow underline and a mark beside the line; click the mark to read the comment, **reply**, **Resolve** it (it folds away, kept) or delete it (with Undo). They are kept **with the file, never in its text**: a note in My files keeps them in its record and they sync with it (two devices' comments and replies are both kept); a file on disk, on a server or a tracker document keeps them on this device. A comment stays on its words as you type, and is found again by its words when the file changed elsewhere (a reload, another program, another device); one whose words are gone says so. **The model** answers in a comment (**Ask the model** in its card: the lines around it and the thread go to it), and **Review** in the Comments panel has it read the file and leave its own comments on exact words. The **Comments panel** (the status bar's count, ⋯ → **Comments**, or `Ctrl+Shift+P` → Comments) lists them, open and resolved. **Copying or sharing with them** (or not): the panel's copy button (the file with its comments **listed at the end**, with their lines and words; **in the text** as the language's own comments above their lines, `#` for a script, `//` for code, `<!-- -->` for Markdown and HTML; **only the comments**; **for Claude**, a file here by its path with the comments listed), **Copy with the comments** in the right-click menu (the selection and the comments on it), and **Share** asks whether to leave them out, list them at the end or put them in the text. Files locked with a password or encrypted have no comments (they would sit readable beside them): encrypting or locking a file deletes its comments, and says so. **Claude comments too**: through Rumbo's connector (in claude.ai or Claude Code), Claude reads a note's comments with its text and can add its own on exact words, answer yours or resolve one; they show here as **Claude**'s after the next sync. Only notes in My files (synced): files on disk keep their comments on this device.
- **Text tools** (⋯ → **Text tools**, **Edit → Text**, or Help): UPPER and lower case, sort lines, remove duplicate lines, trim trailing spaces, duplicate or delete a line, comment lines.
- **Indentation**: each file keeps its own, tabs or spaces and how many: from its text, or from an `.editorconfig` next to a file on disk or on a server. The status bar shows it (**Spaces: 2**, **Tab size: 4**); click it to indent with tabs or spaces, pick the width, **convert** the whole file, or go back to what the text uses. What you pick is remembered for the file. Files that say nothing use **Settings → Editor → Indentation**.
- **Edit several lines at once**: `Shift+Alt+↓` (or `↑`) puts a cursor on each line as you go (as in Notepad++; `Ctrl+Shift+Alt+arrows` as in VS Code; on a Mac `Cmd+Shift+Option+arrows`); `Shift+Alt+→` / `←` widen or narrow the column, so you select a rectangle. Type, paste or delete and every line changes. Shorter lines get their cursor at the end. `Ctrl+Alt+↑` / `↓` (Mac `Cmd+Option+↑` / `↓`) add one cursor above or below. With the mouse: `Alt+drag` draws the rectangle, `Ctrl+click` (Mac `Cmd+click`) adds a cursor (in code, on a name, `Ctrl+click` goes to its definition instead, and `Ctrl+Alt+click`, Mac `Cmd+Option+click`, adds the cursor: see [Code tools](#code-tools)). `Escape` goes back to one cursor.
- Multiple cursors, `Ctrl+D` select the next occurrence, `Ctrl+/` comment lines, bracket matching, `Alt+Z` word wrap, visible whitespace. Syntax highlighting for 140+ languages, from the file name, from pasted text, or picked in the status bar.
- **HTML, XML and JSX**: type an **Emmet** abbreviation and press `Tab`: `ul>li*3` makes a list of three items, `div.card#main` a div with that class and id, `a[href=#]{Home}` a link with its text, `table>tr*2>td*3` a table, `!` (in an empty HTML file) a whole page; `>` goes inside, `+` next to it, `^` back up, `$` numbers the copies. Words that aren't tag names are left alone, and `Tab` indents as usual. **Tags close themselves** when you type the `>` of an opening tag (or `</`), and **renaming a tag renames its other end** (`<div>` … `</div>` → `<section>` … `</section>`; one `Ctrl+Z` takes both back). Both can be turned off in **Settings → Editor**.
- **Help** (`F1`, or the **?** at the top): every command with its shortcut, searchable (type "sort" or "Ctrl+K"); click one, or press `Enter`, to run it. **Print** gives a one-page cheat sheet. The **Guide** tab is this guide. With a model, the ✦ panel answers questions about the editor from this guide (see [Help with the editor](#help-with-the-editor-ask-how-to-do-something)).
- **Run a command by name** (`Ctrl+Shift+P`, or `Ctrl+P` then `>`), as in VS Code: type part of it ("wrap", "fold", "problems") and press `Enter`.

### Code tools

Not a full IDE, but enough to find your way in a code file (**Edit → Code** on the desktop):

- **Fold and unfold**: click the arrow next to a line number, or `Ctrl+Shift+[` / `Ctrl+Shift+]`. `Alt+0` folds everything (open a class and its methods are still folded), `Alt+Shift+0` unfolds everything. `Alt+1` folds the outer blocks (classes, top-level functions), `Alt+2` the ones one level in (the methods of a class), `Alt+3` two levels in. Code folds by its braces or blocks; YAML by its keys; plain text and languages without their own folding by indentation.
- **Go to the declaration** (`F12`): of the name at the cursor: the function, class, variable, parameter, import, key or table it names. Several with the same name (a `data` in each function)? It goes to the nearest one above. On the declaration itself, `F12` shows its usages. Not declared in this file? It looks in your other files and, in the desktop app, in the folders open in **Folders** (here and on connected servers): one place opens, several are listed to pick from. An attribute reached through an object (`self.total`, `this.items`, `$this->name`, `@count`) goes to where the object gets it (`self.total = 0` in `__init__`, `this.items = []` in the constructor), not to a parameter or variable of the same name.
- **`Ctrl+click` a name** (Mac `Cmd+click`) to go to its declaration, as with `F12`: functions, methods, attributes, variables, classes (with a language server, the place it names; on the declaration itself, its usages). Hold `Ctrl` and move the pointer: the name under it is underlined, as a link. Keywords, strings and comments are not names. `[[links]]` and `file:line` places still open as before, and `Ctrl+Alt+click` (Mac `Cmd+Option+click`) adds a cursor there instead. In code only (not plain text, Markdown, JSON or YAML, where `Ctrl+click` adds cursors as before); turn it off in **Settings → Editor**.
- **Right-click in the text** for a menu like an IDE's (with a mouse, or the keyboard's menu key or `Shift+F10` at the cursor; a long press on a phone keeps the phone's own menu). In code: **Go to definition**, **Find all references**, **Rename symbol**, **Go to symbol in file…**, then with a language server **Quick fix…** and **Organize imports**, **Format document** (or **Format selection**), **Cut**, **Copy**, **Paste**, **Select all**, **Toggle line comment**, **Toggle breakpoint**, then **Run this file**, **Debug this file** and the test at the cursor when the file bar's ▶ group offers them, in a change since the last commit (a file in a Git repository, any kind) **Revert this change** and **Stage this change**, and the model: **Ask the model about this…** (or about the selection) and **Change files with the model…**. JSON, YAML, XML and other data get formatting, the edit items and comments; plain text and Markdown only the edit items, **Find in this file…** and the model. A right-click outside the selection moves the cursor there first (so the menu is about that spot); inside the selection, it stays. Each item shows its keys as they are now (**Settings → Keys**); in a pane, it acts on that pane. In the browser, `Shift+right-click` gives the browser's own menu instead.
- **Go to a function, class or section in any file** (`Ctrl+T` in the desktop app, or `Ctrl+P` then `#`): type part of its name; it looks in your files and in every code file of the folders open in Folders.
- **Usages** (`Shift+F12`): every line that uses the name, the declarations marked; click one to go there. **Edit all together** selects them all; **Find in all files** looks in your other files.
- **Rename in this file** (`F2`): every use of the name gets a cursor; type the new name, `Escape` goes back to one cursor.
- **Go to a function or section**: `Ctrl+P`, then type `@` and part of its name. The outline (`Ctrl+Shift+O`) lists them too.
- **Where you are**: the status bar names the class and function the cursor is in (`Store › save`), or the YAML key or Markdown section; click it to go to another.
- The name under the cursor is highlighted wherever else it appears. `Ctrl+Shift+\` jumps to the matching bracket.
- **Run it** (`F5`, desktop) in a terminal in its folder, and click the `file:line` an error prints to go there (see [A terminal, and running a file](#a-terminal-and-running-a-file)). **Suggestions as you type** from the model: see [6](#suggestions-as-you-type).
- **Problems as you type**: mistakes are underlined, with a mark next to the line; hover one to read it. In JSON (comments are fine in `tsconfig.json`, `.jsonc` and other files that allow them), YAML (also a key written twice in the same place, tabs in the indentation, a quote left open), XML, HTML, CSS, and code: JavaScript, TypeScript, Python, Go, Java, PHP, C, C++, Rust. The status bar counts errors and warnings (on a phone the count shows once there is one); click it (or `Ctrl+Shift+M`) for the **Problems** list, click one to go there. `F8` goes to the next one, `Shift+F8` to the one before. With a model connected, it can explain them or fix them for you: see [Help with errors](#help-with-errors).
- **Easier to read**: thin **guides** at each indentation level, **brackets colored** by how deep they are (strings and comments aside), and **sticky scroll**: when you scroll inside a long function, the lines that start it (and its class) stay at the top; click one to go there. Each can be turned off in **Settings → Editor** (or the **View** menu).
- **Breadcrumbs**: a slim bar over the text says where you are: the folder open in **Folders** that holds the file and the folders inside it (on a server: the server's name, then the path; your own files: **My files** › the project; tracker documents: **Rumbo** › the item), the file, then the class, function or section around the cursor (`site › src › store.js › Store › save`). Click one for what is next to it: a folder lists its folders (they open further in the same list, `..` goes back) and files, the file the other files in its folder, a function the others beside it (the one you are in ticked); the last one lists what is inside it too. Pick one to open it or go there. With the cursor outside every function, `…` lists the file's outline. From the keyboard: `Ctrl+Shift+.`, then `←` / `→` to move, `Enter` or `↓` to open, `Esc` to go back to the text. Long lists have a filter at the top. Each pane of the split view has its own. On by default, but not on phones; **View → Breadcrumbs** or **Settings → Editor** turns them on or off.
- **Minimap**: the file at a glance beside the scrollbar, colored like the text, with the part on screen as a box. Click somewhere to bring that part to the middle, drag the box to scroll, or turn the wheel over it. Its right edge marks the whole file's problems (red, amber), the lines changed since the last commit (green, blue, red) and, while the find bar is open, what it finds. On by default in the desktop app (not in the browser or on phones), and never in a pane narrower than about 500 pixels; **View → Minimap** or **Settings → Editor** turns it on or off.

### Language servers (desktop): code that knows its types

For code files, the editor uses a **language server**, the same kind of program VS Code uses, when one is installed: for files opened from **Folders** on this computer, for files on an **SSH server** (the server runs there), and for **your own files and tracker documents**:

| Files | Server | Install it with |
| --- | --- | --- |
| TypeScript, JavaScript | TypeScript 7 (its own), or typescript-language-server | `npm install -g typescript` |
| Python | Pyright (or basedpyright) | `npm install -g pyright` or `pip install pyright` |
| Go | gopls | `go install golang.org/x/tools/gopls@latest` |
| Rust | rust-analyzer | `rustup component add rust-analyzer` |
| C, C++ | clangd | `winget install LLVM.LLVM`, `brew install llvm`, `sudo apt install clangd` |
| JSON, CSS/SCSS/Less, HTML | vscode-langservers-extracted | `npm install -g vscode-langservers-extracted` |
| YAML | yaml-language-server | `npm install -g yaml-language-server` |
| Bash | bash-language-server (problems from ShellCheck) | `npm install -g bash-language-server` |
| Java | Eclipse JDT (jdtls); needs Java 25 and Python 3 | `brew install jdtls`, `scoop install jdtls`, or download it |
| C# | csharp-ls; needs the .NET SDK | `dotnet tool install --global csharp-ls` |

The status bar names it (**TypeScript 7.0.2 · ready**, **gopls · ready**, **Pyright · Indexing 40%**). Then:

- **Problems** are underlined as you type, with the server's own message, and the **Problems** list says where each one comes from (`ts`, `Pyright`, `compiler`…).
- **Completion** lists members, with their types and docs (`Math.` shows `abs`, `floor`…).
- **Hover** a name for its type and documentation.
- **Typing `(`** shows the parameters, the current one in bold; `Ctrl+Shift+Space` shows them again, `Escape` hides them.
- **Quick fixes** (`Ctrl+.`): on a line with a problem, a 💡 shows at its end; click it, or press `Ctrl+.` anywhere, for what the server offers: add a missing import, fix a problem, extract a function… A problem's tooltip has **Quick fix…** too. **Organize imports** (`Shift+Alt+O`) sorts them and drops the unused ones.
- **`F12`** goes to the declaration in any file of the project, **`Shift+F12`** lists the uses across files (click one to go there), and **`F2`** renames the name everywhere it is used: a dialog asks for the new name.
- **Changes to other files** (a rename, a quick fix that moves code to a new file) are **shown first**: each file with its changed lines, ticked to take part. **Apply** changes the open files as an edit `Ctrl+Z` takes back (not saved yet), and **saves** the files that are not open, each only if it did not change since it was read; new files are made inside the folder you opened. **Undo**, in the message afterwards, takes it all back.
- **Format document** (`Shift+Alt+F`) uses the server's formatter (gofmt for Go, clangd's for C…) when it has one; **Settings → Language servers** can put Prettier and the editor's own first, for every language or for one (below). When the one chosen cannot format a file, the other does.
- **`Ctrl+T`** also lists the servers' symbols for the projects they run for (classes, functions…, with their kind).
- **JSON** files are checked against their schema: `package.json`, `tsconfig.json`, `.eslintrc`, `appsettings.json` and other well-known files, or any file with a `"$schema"`. **YAML**: GitHub Actions workflows, Compose files and many others by their schema; Kubernetes files in `k8s/`, `kubernetes/` or `manifests/` folders, or named `*.k8s.yaml`; a first line `# yaml-language-server: $schema=<url>` picks one for any file.
- A file with no server, or a name the server does not know, works as before.

**Setting one up.** When a file has none, the status bar says **Set up Go…** (or the language): it shows the command to install one, and **Type it in a terminal** opens a terminal with the command typed in, for you to press Enter. Nothing is downloaded or run behind your back. Then **It is installed: start it**. A project with its own copy in `node_modules` uses that one.

**Servers of your own** (Settings → **Language servers** → **Add a server…**): for another language (Lua, Ruby, PHP, Kotlin…), give a name, the file extensions, the program (its name, found on PATH, or its full path) and its arguments (most want `--stdio`). Before it is kept, the app shows the exact program it found and asks you to allow it; it runs only that one. **Change** and **Remove** are next to it.

- Each server runs for a **project folder** (the nearest folder with a `package.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`…, never above the folder you opened in Folders); JSON, CSS, HTML, YAML and Bash run for the whole folder you opened. At most six run at once, and one stops 10 minutes after its last file is closed.
- **Several projects at once**: when files of two projects are open (two folders side by side in Folders, or two projects in one folder), servers that can take several folders (Pyright, gopls, rust-analyzer, jdtls, and JSON, CSS, HTML, YAML and Bash) run once for all of them, so `Ctrl+T` and renames reach across them; each project is added as you open one of its files and let go when its last one closes. Servers that cannot (TypeScript 7, clangd, csharp-ls), or projects that need a different copy (a project's own TypeScript in `node_modules`), get one each.
- **Large projects**: the text goes to the server a little later for large files (up to 1.5 seconds after you stop typing), problems are asked for a couple of files at a time (the one in front first), and a question the editor no longer needs (problems for an older text, a `Ctrl+T` search you typed past, an answer that took too long) is cancelled on the server, so it does not keep working on it.
- Click the server in the status bar for the **Language servers** panel: what runs for which folders, **Restart**, **Stop**, and **Show its messages** for when something goes wrong. A server that keeps crashing stops after three times; the status bar then offers **Start**.
- Turn them off in **Settings → Language servers**, all at once or **each language** (open **Each language: on or off, its server, its formatter**): untick a language and its files get no server (they keep the editor's own problems and `F12`); a server of your own for the same files, turned off, lets the built-in one take them again. For TypeScript, pick **TypeScript 7 (tsc --lsp)** or **typescript-language-server**, and for Python **Pyright** or **basedpyright** (the other is used when the one picked is not installed). **Format** says which formatter goes first for that language. Changes apply to the open files at once.

**Files on an SSH server.** A code file opened from a server (SFTP) gets the server's own language server, running **there**: it sees the project as it is on the server, with its packages, so problems, completion, `F12` and renames are the real ones. The editor looks for it in the server's login PATH, the usual install folders (`~/.local/bin`, `~/.npm-global/bin`, `~/go/bin`, `~/.cargo/bin`, `~/.dotnet/tools`…) and the project's `node_modules`. The project folder is the nearest one with its markers, up to your home folder there. When none is installed, **Set up…** types the install command into a terminal **on that server**. Only the servers in the table run there (never one of your own), nothing is installed by itself, and the status bar says where: **Pyright on Box · ready**. If the connection drops, the server stops; it starts again when the connection is back. FTP and Windows servers have none. Turn it off with **Also for files on SSH servers** in Settings.

**Your own files and tracker documents.** A synced file or a tracker document with a code name (`script.py`, `query.ts`) gets a server on this computer too, for that one file: problems, completion, hover, and `F2` within the file. There is no project around it, so imports of your other files are not known. Encrypted files never go to a server. Turn it off with **Also for my files and tracker documents**.

**Java and C#** take a while the first time: they read the whole project (Maven or Gradle for Java, the `.sln` or `.csproj` for C#) before problems show. jdtls keeps what it learns in a cache folder of its own, not in your project.

---

### Git: stage, commit, branches, stash, pull and push (desktop)

For folders in a Git repository, on this computer, on an **SSH (SFTP) server**, or in a **Docker container** or a **WSL distribution**, with the `git` program installed there: on a server or in a place, Git runs there, with its own `git` (see [Git on a server](#git-on-a-server)). **`Ctrl+Shift+G`** opens the **Git panel** for the repository of the open file (or of the folder in Folders):

- **From Folders**: click the **branch** next to a folder's name for that folder's Git panel. With one folder shown, the branch (or **Git**, when the folder is not in a repository) is a button next to its name; with several side by side, each one's branch is on its header. Right-click a folder (or its header) → **Git panel**.
- **A new repository**: in a folder that is not in one, the Git panel offers **Make it a Git repository…** (also right-click a folder in Folders, or **Make a folder a Git repository** in the command palette, `Ctrl+Shift+P`). Name the first branch (your Git's usual name, else **main**) and Git starts keeping the folder's history: nothing changes in its files and nothing is committed yet, so stage and commit them in the panel next. A folder inside another repository says so first, since a second repository for the same files is rarely what you want.

- **The branch** and what is to push and pull (**↑1 ↓2**). Click it to **switch branches**: your branches (what each has to push and pull, and those whose remote branch is gone), the ones **on the remote only** (switching to one makes a branch here that follows it), and **New branch from main…**, which makes one from where you are and switches to it (your changes come along). The branch in the status bar opens the same list.
- **Fetch** (see what is new on the remote, changing nothing here), **Pull** and **Push**, with Git's progress as it goes. Pull only moves forward: when your branch and the remote both have new commits, it says so and offers **Pull, merging** or **Pull, rebasing mine on top**. A push the remote refuses (it has commits you lack) offers **Pull first**. The first push of a new branch sends it to the remote and follows it from then on; when the site (GitHub, GitLab, Bitbucket, Azure DevOps) says where to open a merge request (pull request) for it, a toast offers **Open the merge request page**.
- **Commit**: write the message and press **Commit** (or `Ctrl+Enter`). **Amend the last commit** puts the staged changes into the last commit instead, with its message to change (empty keeps it).
- **Staged** and **Changes**: the files the next commit takes, and those changed since. **+** stages a file, **↶** unstages it; **Stage all** and **Unstage all** take them all. Click a file to open it; ⇄ compares it with the last commit.
- **Several files at once**: tick their boxes (**Shift**+click ticks the ones between, **Ctrl**+click a name ticks it without opening it, `Ctrl+A` in the list ticks them all, the box in the section's head ticks or clears them all, `Esc` clears them). A bar shows what to do with them: **Stage** / **Unstage**, **Stash…** (only those files: name it, and Pop brings them back), **Discard…** (asks first: their changes not staged go back to what is staged or committed, and new files not in Git yet are deleted for good; staged changes stay), the eye (**ignore** new files) and **⋯** for the rest. Right-click a file for the same menu (a file not ticked: that file alone):
  - **Ignore in .gitignore (shared)**: the file, its folder, or every file of its kind (`*.log`) goes into the repository's `.gitignore`, committed with the project, so it is left out for everyone.
  - **Ignore on this computer only**: the same, in `.git/info/exclude`, which Git reads but never commits or shares (as JetBrains' local ignore). Git ignores only files it does not follow yet (new ones).
  - **Keep my changes out, on this computer only** (files Git follows, such as a config with your own settings): Git acts as if they were not changed (skip-worktree), so they stay out of commits and stashes. A pull that changes one of them stops until you follow it again.
  - **Stop tracking (keep the file)**, or **Stop tracking and add to .gitignore**: Git no longer follows it from the next commit (a deletion for everyone), the file stays on your disk.
  - **Copy their paths**, **Open**, **Compare with the last commit**. Most of these have **Undo** in the message that follows.
- **Kept out on this computer**: what only this computer leaves out, never shared: the patterns of `.git/info/exclude` (**Stop ignoring**) and the files whose changes you keep out (**Follow again**).
- **One change at a time**: click a change's mark in the bar next to the line numbers → **Stage this change**: only that block goes into the next commit, as it is in the editor (the rest of the file stays as a change). **Edit → Code → Stage the Change at the Cursor** does it from the keyboard. The same menu reverts the change or shows it (see *Git in the text* below).
- **Stash**: **Stash changes…** puts your changes aside (new files too, unless unticked) and brings the files back to the last commit; each stash shows with its note: **Pop** brings it back and drops it, **Apply** brings it back and keeps it, **Drop** throws it away.
- **A merge or rebase halfway** (files in conflict): the panel says so and lists the files still in conflict under **Conflicts**, each with its ways out (see [Git: merge conflicts](#git-merge-conflicts)). Once none is left, **Finish the merge** makes the merge commit (**Continue the rebase**, the cherry-pick or the revert takes its next step); **Abort the merge** goes back to before it started.
- In **Folders**, right-click changed files → **Stage (Git)** or **Unstage (Git)**.
- Commands that change your files (pull, switching branches, the stash, discarding) wait while a file of the repository has edits not saved: save it first.
- Signing in to the remote is Git's own: a credential helper (Git Credential Manager on Windows, the keychain on macOS) or an SSH key with its agent; on a server, the server's own (its key, its agent, its credential helper). The editor never asks for a password in a terminal; when Git cannot sign in, it says so, naming where Git ran. Your Git settings count: the ssh named in `core.sshCommand` (or the `GIT_SSH_COMMAND` variable) is the one the editor's Fetch, Pull and Push use, with `-o BatchMode=yes` added so it never waits on a question.
- FTP and FTPS servers have no Git (no shell there to run it). In the Android app, Git works in folders on SSH servers (the phone has no Git of its own).

### Git in the text: blame, and each change since the last commit (desktop)

For a file in a Git repository, on this computer, on an SSH server, or in a Docker container or WSL distribution:

- **Blame on the cursor's line**: rest the cursor on a line and, at its end, muted, it says who changed that line last and when: "Bruno Díaz, 3 days ago · Fix the parser" (**You** when the commit's mail is the one you commit with in that repository). A line you changed and have not committed (saved or not) says **Not committed yet**. It shows only while the cursor rests, never while you type, and only where it fits beside the code: a long line goes without, so it never covers code. Turn it off (or on) in **Settings → Editor → Git blame**, or with **Blame on the cursor's line** in the command palette (`Ctrl+Shift+P`).
- **The commit's card**: point at the blame (tap it on a touch screen) for who (their mail when you point at the name), when (how long ago and the date), the commit's short hash with **Copy** (it copies the whole hash), the message whole, and the files the commit changed. **Show this commit** opens this file before and after that commit side by side, in a tab of its own (read-only; it follows the file through a rename). **Blame the whole file** shows the column below.
- **Blame the whole file**: a column before the line numbers with each block's date and author, newer commits tinted stronger (as in JetBrains' Annotate); point at a block for its card. It follows your edits (a line you change is not committed yet) and reads blame again once you stop typing. **Blame the Whole File** in the command palette or **Edit → Code** turns it on or off for the file; it works with the blame on the line turned off too.
- Files over 2 MB get no blame: the cursor's line says so once (its card says why), never as an error.
- **Each change since the last commit**: click a change's mark in the bar next to the line numbers → **Stage this change**, **Revert this change** (its lines go back to what the last commit has: changed lines get theirs back, lines removed come back, lines added go) or **Show the change**. Reverting is one edit of the text: `Ctrl+Z` brings yours back, and nothing is staged or saved by it. Right-click in a changed block for **Revert this change** and **Stage this change** too.
- **Show the change** opens a peek under the change: the last commit's lines (−) against yours (+), with **Revert**, **Stage**, **↑** / **↓** for the previous and next change, and **×** (or `Esc`) to close it.
- **`Alt+F3`** / **`Shift+Alt+F3`** go to the next / previous change in the file (the peek follows when it is open). **Revert the Change at the Cursor**, **Show the Change at the Cursor** and **Stage the Change at the Cursor** are in **Edit → Code** and the command palette, with no keys of their own (give them some in **Settings → Keys**). All of it works in whichever pane you are typing in.

### Git: merge conflicts

When a merge, a rebase, a cherry-pick, a revert or a stash brought back finds the same lines changed both ways, Git stops and writes both versions into the file, between markers:

```
<<<<<<< HEAD
the lines on your branch (the current change)
=======
the lines from the other branch (the incoming change)
>>>>>>> feature
```

- **In the text**: each block's lines are tinted (the current change green, the incoming one blue, and what both changed from grey when Git writes it too: `git config merge.conflictStyle diff3`), and a bar above it offers **Accept current**, **Accept incoming**, **Accept both** (the current lines first), **Compare** (the two side by side, with the same buttons), **Merge view** and **✦ Merge**. Each accept is one edit: `Ctrl+Z` brings the block back. Nothing is saved or staged by it.
- **Which side is which**: the marker lines say it ("Current change · HEAD · your branch", "Incoming change · feature · the branch merged in"). **During a rebase the sides swap**: the current change is the branch you are rebasing onto, and the incoming one is your own commit being put on top; the bar says so (point at its title).
- **`Alt+]`** / **`Alt+[`** go to the next / previous block, and the status bar counts them (**2 conflicts**: click it for the next one). The blocks are warnings among the problems (`F8`, the Problems panel, the marks beside the scrollbar); while they are there, the syntax errors the markers themselves cause are left out. Right-click in a block for the same ways out. **Accept the current change of the conflict at the cursor** (incoming, both), **Compare the two sides…**, **Merge view…** and **Merge the conflict at the cursor with the model** are in the command palette, with no keys of their own (give them some in **Settings → Keys**).
- **✦ Merge** (with a model that answers at once, Settings → Model): the model gets the two sides, what both changed from, the lines around the block and the file's name, and proposes the merged lines. Compare them with the block, then **Accept** (one edit: `Ctrl+Z` takes it back) or **Copy**. Never for an encrypted file: neither its text nor its name go to the model.
- **The merge view** (**Merge view** on a bar, right-click → **Open the merge view**, or the Git panel): a tab with three columns: the **Current** side as Git keeps it, the **Result** (the file: you edit it, with the same bars) and the **Incoming** side. Each side marks the lines it changed, and outlines the lines of the block you are in as you go from block to block (**↑** / **↓** in its bar). **Ancestor** adds what both sides changed from. **⋯** takes the current or the incoming side for every block at once. **Save** writes the file (its encoding and line endings kept); **Mark resolved** saves it, stages it and closes the tab. On a phone one column at a time: the tabs under the bar switch them.
- **When the last block in a file is gone**, a toast offers **Save and mark resolved**.
- **The Git panel** lists the files still in conflict and what happened to each (changed on both sides, added on both, deleted on one side): **Use current** or **Use incoming** takes that side for the whole file and marks it resolved; a file one side deleted offers **Keep the file** or **Delete it**; **Merge view** opens it there; **Mark resolved** stages the file as it is (it asks first while conflict blocks are still in it, and saves unsaved edits first). Once none is left, **Finish the merge** makes the merge commit with Git's message (**Continue the rebase**, the cherry-pick or the revert goes on); **Abort** goes back to before it started.
- Files on an SSH server, in a container or in WSL work the same way (Git runs there). A text with markers that is not in Git (a note, a file sent to you) gets the bars and the model's merge too, without the merge view.

### Git: history and the commit graph (desktop)

The commits of a repository (on this computer, on an SSH server, or in a Docker container or WSL distribution), newest first, with the graph of their branches and merges:

- **Open it**: the **History** button at the top of the Git panel, **History** in a folder's menu in Folders (the folder's own commits when it is not the repository's top), **History: the commits of every branch** in the branch list (the status bar's branch), or **History (Git)** in the command palette (`Ctrl+Shift+P`) and **Edit → Code**. It opens in a tab of its own; one tab per repository (opening it again brings that tab back).
- **A file's history**: **History (Git)** in a file tab's menu (right-click the tab) or the file bar's **⋯**, **History of this file (Git)** when you right-click a file in Folders, or **History of This File** in the command palette. Its commits follow it through renames: an older commit shows the name it had then.
- **Each row**: the graph (each branch in its color, a merge drawn hollow, the commit you are on ringed), the branches and tags on that commit as chips (**main ⇅ origin** when your branch and its remote one are on the same commit), the message's first line, who, when and the short hash. Click a chip for that branch's or tag's history alone.
- **The commit picked** shows below: its whole message, who and when (and who committed it, when that differs), its hash with **Copy**, its parents (click one to go to it), and the files it changed. Click a file to open it **before and after the commit**, side by side in a tab of its own (read-only); the clock beside a file is that file's history, the page icon opens it as it is now. **Against the files now** lists instead what differs between that commit and your files, and a file opens as it was then next to your file now (editable).
- **Which commits**: the branch button above shows **All branches** (with tags and remote branches), **Current branch**, or one branch you pick. Search words of the messages (all of them, any case); `author:ann` (or `@ann`) finds an author's commits, `author:"Ann Lee"` a name with a space. A folder or file in **Folder or file** shows only the commits that changed it. Long histories read 200 commits at a time as you scroll.
- **The commit's menu** (right-click a row, its **⋯**, or the buttons under the details): **Copy hash**, **Create a branch here…** (tick **Switch to it now** to check it out), **Switch to a new branch here…**, **Tag it…** (a message makes an annotated tag), **Cherry-pick onto main…** (not for merges: pick their commits), **Revert it…** (a new commit that undoes it; a merge is undone on its first parent's side), **Reset main to here** keeping the changes staged, keeping them unstaged, or throwing them away. Each one that changes the repository asks first and says what will happen; cherry-pick, revert and the resets make a backup first, so their toast's **Undo** puts everything back (the same backups as with the model). A cherry-pick or revert that clashes with your changes stops halfway: the toast's **Git panel** shows what to finish.
- **Keys**: `↑` `↓` `Page Up` `Page Down` `Home` `End` move through the commits, `Ctrl+C` copies the picked commit's hash, the context menu key (or `Shift+F10`) opens its menu, and in a file's history `Enter` opens the file before and after the commit.
- The list reads again after Git commands here and when you come back to the window, keeping the commit picked. On a phone (the Android app, folders on SSH servers) each row has two lines and the details sit below.

### Git with the model: ask, and have it done (desktop)

Git can be confusing, and a wrong command can seem to lose work. With a model connected (Settings → Model: one on this computer or an AI provider with your API key), the model helps with the repository and can do the steps for you:

- **Open it**: ✦ at the top of the Git panel, **Ask the model about Git** in the command palette (`Ctrl+Shift+P`) or **Edit → Code**. A failed Git command in the panel offers **Ask the model**, and a merge or rebase stopped halfway offers **Help me finish**.
- **Ask anything**: "what state is my repository in?", "why can't I push?", "undo my last commit", "move my last two commits to a new branch", "bring my branch up to date with main", "squash my last three commits", "which files should not be in Git?", "I lost my changes after a reset: get them back". It sees the repository: the branch, what changed and what is staged, the branches and recent commits on all of them, the stash, the remotes (their addresses without passwords), the reflog, and when needed it reads commits, diffs and files.
- **Steps**: what it proposes shows as cards with the exact git command. Steps that are easy to undo **run by themselves**: staging, stashing, fetching, switching or making a branch, adding lines to `.gitignore`. Steps that change history or your files **wait for Run**: commit, pull, push, merge, revert, cherry-pick, bringing back a stash. Those that rewrite history or throw work away are **red** and say what will be lost: rebase, reset, amending, deleting a branch, throwing changes away, force pushing (only ever with `--force-with-lease`, so it never overwrites commits you have not seen). **Skip** leaves a step out and **Stop** runs none of the rest; steps stop at the first that fails, and the model sees what happened and explains or fixes it.
- **Undo**: before every step that waits for Run, the editor takes a **backup**: the commit you are on, your changes not committed, and where every branch was. **Undo** on the step brings all of it back (a deleted branch too); the undo is itself backed up. The model can use the backups too ("go back to before the rebase"). A push cannot be undone from here.
- **Help me do it** or **Only explain, I'll do it** (above the question box): with **Only explain**, nothing runs: the model says what to click in the Git panel, step by step, and gives the same as git commands for a terminal; its steps show as a list for you. Saying "just tell me how" in the question does the same.
- **Merge requests**: the model can open the site's page for a merge request (pull request) of your branch into another (GitHub, GitLab, Bitbucket, Azure DevOps), after pushing it. A new branch made from a remote one (from `origin/dev`) does not follow it, so its first push makes a branch of its own name, never a push to dev.
- **Commit messages**: ✦ next to **Commit** writes the message from what is staged, in the style of the repository's recent commits; edit it, then commit.
- **On a server or in a place**, it knows the repository is there: every step runs there, with that machine's Git and its sign-ins.
- It cannot run an interactive rebase, change Git's settings, sign in for you or delete files Git does not track; for those it gives the commands to type in a terminal and says what they do.

Common things to ask:

| You want | Ask, for example | What it does |
| --- | --- | --- |
| Work started on main (or master) moved to a new branch, main left as it was | "I made changes on main by mistake: move them to a new branch feature/login and leave main as it was" | Not committed yet: makes the branch (your changes come along). Already committed: makes the branch where you are, then moves main back to the remote's main (**Run**); nothing is lost, and Undo puts main back |
| The same, onto an existing branch (dev) | "Move my commits from main to dev" | Copies the commits onto dev (cherry-pick), then moves main back |
| Your work pushed for review | "Push my work to a new feature branch and open a merge request into dev" | Makes the branch, commits, pushes it, opens the site's merge request page |
| Instructions only | "How do I open a merge request into dev? Just tell me the steps, I'll do them myself" | Numbered steps in the Git panel, and the same as commands |
| A new feature from the latest dev | "Start a branch feature/x from the latest dev" | Fetches, makes the branch from the remote's dev |
| Your branch up to date | "Bring my branch up to date with dev" | Fetches, then merges dev in (or rebases, on a branch only you use) |
| The last commit undone | "Undo my last commit but keep the changes" | Not pushed: takes it back, changes staged. Pushed: a new commit that reverses it |
| A better last commit | "Fix my last commit's message" / "I forgot a file in the last commit" | Amends it (not pushed), or says why a new commit is better |
| Fewer commits | "Squash my last 3 commits into one" | Takes them back and makes one commit |
| Pull or push refused | "Pull says my local changes would be overwritten" / "Push was rejected" | Stash, pull, bring the changes back; or pull first, then push |
| Conflicts | "Help me with these conflicts" | Says which files and what the markers mean; after you fix them, stages and continues |
| Lost work | "I did a reset and lost my commits" / "I deleted a branch" | Finds them in the reflog or the backups and brings them back |
| Files that should not be in Git | "Stop tracking node_modules and .env" | Adds them to .gitignore and takes them out of Git, keeping them on disk |
| A password committed | "I committed my API key" | Takes the commit back if not pushed; if pushed, says to change the key first and how history can be cleaned |
| On no branch | "It says detached HEAD" | Explains, and keeps your commits on a new branch |
| A merge undone | "Undo the merge I just did" | Not pushed: back to before it. Pushed: a commit that reverses it |

## 3. Tabs, pinning, groups and the split view

### Tab views: one project at a time, or several

Every tab belongs to a **group**, worked out from where its file lives:

| The tab | Its group |
| --- | --- |
| A file in a folder you opened in **Folders** (desktop) | That folder, e.g. **tracker-editor** (the folder you picked, even while you browse inside it; on a server, the server) |
| A folder **linked to a project** | The project: its folder's files, its notes and its tracker documents together |
| One of your files with a project | That project |
| One of your files with no project | **Notes**: quick notes, `new 3`, snippets |
| A tracker document | Its item's project, else Notes |
| Any other file on this computer or a server | **Other files** |

The **switcher at the left end of the tab bar** (it appears once there are two groups) says which tabs show: **All tabs** (on a phone just its ☰ icon), **● Tinta**, **Notes + 2**… Click it, or press `Alt+V`:

- **Click a name** to show only that group. **Tick its box** to add it to the ones showing (two projects, Notes and Other files…). Type to find a group and press `Enter`.
- `Ctrl+Alt+PageDown` / `Ctrl+Alt+PageUp` go to the next or previous group, and `Ctrl+Alt+Home` shows all tabs again.
- Also: right-click a tab → **Only the … tabs** / **All tabs**; in Folders, a folder's header menu → **Only its tabs**; the group's name in the status bar shows only its tabs.
- **Nothing is closed.** Hidden tabs keep their edits; `Ctrl+P` and the **▾** list find them (the ▾ list by group). Each view remembers the tab you were on.
- A file opened from another group (with `Ctrl+P`, from Folders, a link) shows as a **guest**, dashed, until you go to another tab; right-click it to add its group to the view or move it into the one showing.
- In a view, `Ctrl+Tab`, **Close others** and **Close all** work on the tabs showing; a **new file** is filed under the view's project.
- **Pinned tabs show in every view** (turn it off in the switcher or Settings → Editor).
- **Move a tab to another group**: right-click → **Move to group…** (for example a log while you work on a project).
- **Colors**: each project has its color (as in the tracker) and each folder one of its own, which Folders uses on the folder's header. When tabs of two or more show, a line in their color runs under each tab (the top line still tells where the file lives). Change it in the switcher: *When 2+ groups show*, *Always* or *Off*.
- **Link a folder to a project**: when a folder's name matches a project (`tracker-editor` and *Tinta*), the editor offers it once. Any time: a folder's header menu in Folders → **Its tabs: link to a project, color…** (also in the switcher's **⋯** next to a folder).
- The switcher's **Group headers in the tab bar** gathers each group's tabs behind a header that folds them.

### The tab menu


**Right-click a tab** for its menu (on a phone: the **⋯** on the open tab, or a long press on any tab):

| Item | What it does |
| --- | --- |
| Pin / Unpin | Pinned tabs go first, have no close button and stay when you close others. |
| Open in a new pane / Move to pane N | Shows the tab in a pane of its own beside the others (up to four, wide screens), or in one that is there; on a pane's tab, **Close its pane**. |
| History, Compare with… | See section 5. |
| Save this comparison… | On a comparison tab: keep it, to open it again later (see [Saved comparisons](#saved-comparisons)). |
| Copy for Claude | A file on disk: its path, which Claude Code reads where it is. Other files: the name and the text in a code block, to paste into a chat. |
| Copy path, Show its folder in Folders, Show in the file explorer, Open a terminal in its folder | Files on disk and on servers (desktop). **Show its folder in Folders** puts the file's folder in the Folders view next to the others (or opens the folders down to it in one shown already) with the file picked; a folder you have not opened here before is asked about first. A server file's path is `user@host:/path`. |
| Close, Close others, Close tabs to the right, Close the *Project* tabs, Close all | Pinned tabs are kept, except by Close. In a view, they work on the tabs showing. |
| Only the *…* tabs, All tabs, Move to group… | Tab views, above. |
| Group headers in the tab bar | One header per group in the tab bar; click a header to fold its tabs. |

- `Ctrl+W` closes a tab (desktop), and so does a **middle-click** on it; `Ctrl+Shift+T` reopens the last closed one, `Ctrl+Tab` goes to the next one. **Double-click a tab to pin it** (again to unpin). Drag tabs to reorder them; with more tabs than fit, hold a tab near either end of the bar and it scrolls that way (faster nearer the edge), and drop it after the last tab (or on **+**) to put it last.
- **Many tabs open**: scroll the tab bar with the mouse wheel (or swipe sideways on a touchpad or a phone). At its ends, an arrow with a number says how many tabs are past it; click it to scroll that way.
- **Lost the open tab?** When it is scrolled out of sight, the arrow on its side says **open tab**: click it and the tab comes back into view. The **▾** at the end of the tab bar lists every open tab (the open one checked), and your saved comparisons under them; pick one to go to it. Both are in Help (`F1`) and the **View** menu too.
- **Drag a tab out of the window** (desktop) to give it to another app as a file. The app decides what to do with it:
  - **Desktop or a folder**: a copy (a synced file is copied under its tab name). The original is never moved.
  - **A terminal with Claude Code**: its path is typed in (for a synced file, the path of a copy), so Claude reads it.
  - **The Claude app**: attached to the message.
  - A drop can't make Explorer open the folder where a file lives: use **Show in the file explorer** instead.
  - Encrypted files are never written out; their tabs only move within the bar. Copies of synced files go to a temporary folder and are removed after a week.
  - In the web app, a dragged tab carries its text: drop it into a chat box to paste it.
- **Split view** (`Ctrl+\`, or *View → Panes*): up to four panes side by side (wide screens), each file editable in its own:
  - **A new pane**: `Ctrl+\` opens the tab after the open one in a pane of its own; again for a third and a fourth. Or right-click a tab → **Open in a new pane**, or drag a tab onto the right edge of the editor (**New pane** shows there).
  - **Moving tabs**: drag a tab onto a pane, right-click it → **Move to pane N** (or **the main pane**), or `Ctrl+Alt+→` / `Ctrl+Alt+←` to send the tab of the pane you are in one pane along. A tab moving into a pane swaps places with the one there; it keeps its undo history.
  - **Which pane**: the one you click or type in; commands, reading aloud and the model work there. `Ctrl+1` … `Ctrl+4` put the cursor in pane 1 (the main one) … 4; `Ctrl+2` with no pane 2 opens one. Clicking a pane's tab in the tab bar goes to its pane. Tabs shown in a pane carry its number in the tab bar.
  - **Each pane's head**: its number, the file's name in the color of where it lives, ↻ to swap it with the main pane, × to close the pane (the tab stays open). **View → Panes → Only the Main Pane** closes them all.
  - **Widths**: drag the line between two panes; double-click it to make them all even. Each number of panes keeps its own widths.
  - The panes give way to a preview, a comparison from History and a narrow window (a phone shows the main pane only); they come back afterwards. Comparisons and documents show in the main pane only.
- Group headers, pinned tabs in every view and the tab colors are also in **Settings → Editor**.

---

## 4. The file bar

Above the text, for the open file:

- **Where it lives** (the colored chip at the start): my files, tracker, this computer or a server, and how it stands (see 2). Click it to sync now, or for a file on disk or a server, to show its folder.
- **Preview**: a reading view next to the text (instead of it on phones). Markdown with clickable checklists, HTML in a sandbox (its scripts off: **Run scripts** in the preview's bar turns them on in the desktop app, see [HTML projects](#html-projects-desktop)), JSON and XML as foldable trees (with where a syntax error is), SVG as a picture that zooms (below), CSV/TSV as a table; a click on a picture in Markdown shows it large, zooming too (`Escape` closes it). Its bar has **Listen** (Markdown: reads the preview from its top, or what you selected in it, highlighting the sentence being read and scrolling along; again to pause), **Full view** (only the preview, in the editor's place; again to go back), **Full screen** (only the preview, with the player at the bottom; `Escape`, Back or the button again leave it) and × to close it. While the preview hides the text (Full view, full screen, or on a phone), `Alt+R` and the file bar's **Listen** read the preview too. Drag the line between the text and the preview to resize them.
- **Zooming into a picture** (an SVG's preview; pictures and SVGs in Folders' preview and large view; a Markdown preview's picture): it fits at first (a small one stays at its own size). `Ctrl+wheel` (Mac `Cmd+wheel`) or a touchpad's pinch zooms where the pointer is; on a touch screen, two fingers. A zoomed picture scrolls with the wheel and drags with the mouse (with a finger on a phone). A double-click (a double tap) goes from **Fit** to 100% at that spot (200% when 100% is about the fitted size), and back. The bar at its bottom right (when the pointer is over it; always on a phone): **−**, the size (click it to fit), **+**, **Fit**, **1:1**. Click the picture, then `+` / `-` zoom, `0` fits, `1` is 100% and the arrows scroll. An SVG is drawn sharp at every size, up to 3200%, so small text in a diagram reads; pictures made of pixels go up to 1600% and show their pixels square from 200%. As you type an SVG, the zoom and the place stay (a much bigger or smaller drawing fits again), and while its text has a mistake the last picture that worked stays, with a note.
- **Listen** (`Alt+R`): reads the file from the cursor, or the selection, highlighting the passage. Pause, skip, speed and voice in the bar that appears. The voice list shows each voice by name with what it is (accent, female or male, the model such as Kokoro or Piper, and whether it needs internet), the text's language first; type to find one. The Android app speaks with the phone's own voices and makes the next sentences ready while one plays, so slower, more natural voices read without stopping between sentences. Another engine you install (**VoxSherpa**, with Kokoro and Piper voices that work offline) can be chosen under **Engine** at the top of the voice list, without changing the phone's settings. For human-sounding voices on any device, connect a speech server in **Settings → Read aloud** (Kokoro on your computer, or OpenAI).
- **Share**: WhatsApp, Teams, email, Quick Share or any app on the phone, as text or as a file; on a computer email, WhatsApp, Teams, copy the text, copy a link that opens the file in the editor, or save a copy.
- **Summarize** (with the model on).
- **Send to Rumbo**: makes the file a task, idea or doc on the tracker, linked to it. *In Rumbo* shows when it already is.
- **⋯ More**: Details…, Outline and links, Filter lines, macros, History, Compare with…, Compare with clipboard, Text from an image…, Text from a screenshot… (desktop), Dictate (phone), Send checklist to tracker, Type into another window (desktop), Copy for Claude, Ask the model (`Ctrl+K`), Insert snippet / Save as snippet / Use as a snippet, Suggest project and tags (model on), Encrypt / Stop encrypting, Lock with a password… (see [Files with a password](#files-with-a-password)), Move to trash. Files opened from disk or from a server have their own bar: see 10 and 11.

---

## 5. History, compare and trash

### History

**⋯ → History** lists every synced version of the file (or tracker document): when, and on which device or by Claude. Choose one to **compare** it with the text now: side by side on a computer, one text with the changes marked on a phone (see [How a comparison looks](#how-a-comparison-looks)). Use the arrows to jump between differences. Then:

- **Restore this version**: puts it in the editor as your own edit, synced like any other. **Undo** (or `Ctrl+Z`) takes it back.
- **Copy**: the old version to the clipboard.
- **Open as a new file**: e.g. `plan (2026-10-21 14.03).md`.

History comes from your data repo, so it needs sync set up and shows only versions that were synced.

### Compare two files

**⋯ → Compare with…** (also the tab menu, or **Compare with another file…** in `Ctrl+Shift+P`) and pick the other file. The list is in sections:

- **Open tabs** first, the tabs right next to this one at the top (marked **next to it**): put the two files side by side in the tab bar and the other one is the first row, so `Enter` compares them. Then the tabs further away, and the ones the tab bar's view hides.
- **In your folders** (desktop), as you type: files in the folders open in Folders, like `Ctrl+P`.
- **My files** and **Rumbo documents**, the latest first.

Each row shows the whole name, the folder it is in under it in grey (for a file on disk, the full path; for my files, the project), and the color of its project or folder, as in the tab bar. Type to narrow every section down (part of the name, a folder, a project); `↑` `↓` and `Enter`. Nothing there? **Browse…** picks any file (on a computer, also when nothing matches: `Enter`).

The two files open **in a tab of their own** (indigo, with the compare icon, named "left ↔ right"): this file on the left, the other on the right, side by side with the changes marked (see [How a comparison looks](#how-a-comparison-looks)). Both sides can be edited, as in any tab. Their headers say where each file is.

- **Go through the differences**: `Alt+↓` / `Alt+↑` (or the arrows in the bar) go to the next / previous one; the bar counts them (**5 differences**, **2 of 5 differences** while the cursor is in one).
- **Copy a change across**: on the ends of each change's ribbon between the sides, **»** copies it to the right and **«** to the left (lines only on one side: they go from the other). `Alt+→` / `Alt+←` copy the change at the cursor; so do **Copy →** and **← Copy** in the bar. `Ctrl+Z` in that side takes it back.
- **Copy a whole file across**: **⋯** → **Copy the whole left side to the right** (or the right to the left). ⋯ also has **Swap the sides**, **Read both again** and **Open *name* in a tab**.
- **Save** above a side writes it where it came from: one of my files or a tracker document as an edit (its tab, if open, follows; `Ctrl+Z` there takes it back), a file on disk or on a server back to it. When the file changed meanwhile, saving is refused: **Read both again** and copy your changes over. A side with unsaved changes puts a dot on the tab, and closing the tab asks first.
- **Compare with clipboard** (⋯) works the same way, the clipboard on the right. That side has **Copy** instead of Save. To use the clipboard text: ⋯ → **Copy the whole right side to the left**, then **Save**.
- Close the tab like any other (`Ctrl+W`): you are back in the file you compared. `Ctrl+Shift+T` reopens it.

History, a fix from the model and **Compare** in "changed on disk" still open over the file, with their own buttons (**Restore this version**, **Accept**, **Keep mine and save**).

### How a comparison looks

Every comparison of two texts (two files, History, a fix from the model, Git's last commit, a file picked in a folder comparison) shows them the way JetBrains' diff viewer does:

- **Only what changed is marked.** The lines are compared first (a block of lines added near the top is just that block, however long the files), then, inside lines changed on both sides, the words: in `$limit = 5000` → `$limit = 500` only `5000` and `500` are marked. Lines too unlike to compare word by word are marked whole, without a patchwork of stray matches.
- **Colors**: changed lines are blue, lines only on the right green, lines only on the left grey; the words that changed are a stronger blue with rounded corners. Where one side has none of a block's lines, a thin line marks where they would be. A bar in the gutter, next to the line numbers, has the same color.
- **Ribbons**: in the strip between the sides, each change's lines on the left are joined to its lines on the right by a band of its color, curving where the two sides are not level. **»** and **«** on its ends copy it across.
- **Scrolling**: each side scrolls on its own and the other follows, so the lines in the middle of the screen sit level (near the top, both start at their first line). Both sides can scroll past their end, so the shorter one keeps up.
- **Unchanged lines fold away** (**N unchanged lines**, three kept around each change); click one to show those lines.

The bar's choices are kept for every comparison (History, a fix from the model and Git's last commit have them in the **eye** menu of their bar):

- **Do not ignore** ▾ (whitespace): every space counts; **Trim whitespace**: not the spaces at the start and end of lines (re-indented or trailing spaces are no difference); **Ignore whitespace**: no space counts.
- **Highlight words** ▾: **Highlight words** (the usual), **Highlight characters** (`color` → `colour` marks just the `u`), **Highlight lines** (whole lines, no words), **Do not highlight** (only the gutter bars and the ribbons).
- The fold button: **Collapse unchanged lines** on or off.
- The layout button (not on a phone): **side by side** or **as one text** (the unified view phones use, below).

### Compare two folders (desktop, Android app)

Right-click a folder in Folders (long-press it in the Android app; or empty space in it, or a header when several are shown) → **Compare with another folder…**, then pick the other one in a tree, in blocks, each with its color and a light background of its own, so you always see which folder holds which:

- **Next to *it*** (first, when it is inside a folder): the folders beside it, such as another copy of the project.
- **Each folder shown in Folders**, in the color its header has there. The ones you have open come open, and the one holding the folder you compare opens down to it (marked *the other side*).
- **Folders you picked before**, then **each server**: opening a server connects and lists its start folder.

Open a folder with its ▸ (or → and ←) to go deeper. **Filter the folders shown** narrows what is listed so far by name (`*` and `?` work too). The chips above (★ favorites, 🕑 recent folders, each with a dot in its folder's color) open the tree down to theirs. The line at the bottom says where the folder you picked is (*site › src › lib*); **Compare**, a double-click or `Enter` takes it. Below the tree: **Browse this computer…** (the system's folder dialog), **Connect to a new server…** (once saved, you are back here with it open) and **A path on a server…** (type it; its folders are suggested as you go).

With two folders shown side by side, the menu offers **Compare with *the other one*** at once; with two folders selected, **Compare the two folders**. Also ⋯ → **Compare this folder with another…** and `Ctrl+Shift+P` → **Compare two folders…**. A folder on this computer and one on a server compare like any two.

The comparison opens in a tab: the first folder on the left, the other on the right, in one tree that lines them up file by file (size and date on each side), with a mark between them: **≠** different, **◧** only on the left, **◨** only on the right, **=** the same. A folder takes the mark of what is inside it.

- **What shows**: the list in the bar: **Differences** (the start), **Everything**, **Only on the left**, **Only on the right**. The counts next to it add up the differences. `.git`, `node_modules` and the like are left out unless ⋯ → **Include .git, node_modules…**; hidden files follow ⋯ → **Show hidden files**.
- **Same size, another date**: those files are compared byte for byte in the background, so a copy with a new date shows as the same. Meanwhile they wait behind one **Checking… files with the same size and another date** row (with a spinner) instead of showing as differences for a moment. What was found is kept while their size and date stay, so reading both folders again (after a copy, a save, ⟳) checks only the files that changed since.
- **Pick a file** (click, or `↑` `↓`): it shows compared below the tree, with everything above (go through the changes, copy them across, save either side). A file on one side only shows its text, with **Copy to the right** (or left). Drag the line between the tree and the file to share the space. Double-click (or `Enter`) opens the two files in a comparison tab of their own. Edited below and not saved? Picking another file asks first.
- **Next difference**: `Alt+↓` / `Alt+↑` (or the arrows in the bar), opening the folders on the way.
- **Copy across**: select files or folders (`Ctrl`+click, `Shift`+click, `Ctrl+A`), then **Copy →** or **← Copy**. A folder goes with what is different or missing inside it. Before replacing anything, it says how many; the old ones go to the Recycle Bin (on a server, and in the Android app, they are deleted). Copies to and from a server run in the background (see Transfers). When a copy is done, only what it touched is read again on the side it went to (**Reading what changed…**), not both whole folders, and what it copied counts as the same there (no byte-for-byte check of a fresh copy on a server); ⟳ reads both whole folders again.
- **Sync**: **Sync…** in the bar puts a choice between the two sides of every difference: **←** (the right one goes to the left), **–** (skip: leave it as it is) or **→** (the left one goes to the right). For something on one side only, the arrow copies it to the other side and **✕** deletes it where it is (deletions show struck through in red). A folder on both sides gets the choice for everything that differs inside it (dashed when its insides go both ways). Pick several rows (`Ctrl`+click, `Shift`+click) and a click on one row's choice sets them all; the keys `Alt+→`, `Alt+←`, `Alt+-` (skip) and `Alt+Delete` (delete what is on one side only) do the same for the rows picked. On a phone held upright each row has one button with its choice; tap it for the others.
  - The menu at the start of the sync bar fills in every choice at once: **Newer replaces older** (the start: each different file goes from the newer side to the older one, what is on one side only is copied to the other; files with the same date, and a folder against a file, are skipped), **Everything to the right** / **to the left** (copies only: nothing is deleted), **Make the right exactly like the left** (or the left like the right: what is only on that side is deleted too), **Skip all**. Change any row after it. Files not checked yet are skipped until they are.
  - The bar says what it will do (**→ 12 (3 replace) · ← 4 · ✕ 2 · 5 skipped**). **Apply…** lists what is copied each way, what that replaces and what is deleted, and asks first: replaced and deleted files go to the Recycle Bin (on a server, and in the Android app, they are gone for good). Then both folders are read again. **Cancel** leaves syncing and forgets the choices. ⋯ → **Make the right like the left…** (or the left like the right) starts syncing with that filled in.
- **Change a side**: the pencil in a folder's header picks another folder for that side; ↑ next to it shows the folder above it on that side (past the folder you picked too, asked first when it was never picked: see *Going up* in Folders). ⋯ → **Swap the sides**, **Open both folders in Folders**; ⟳ reads both again.
- **Two panes** (the button next to ☆): the same two folders as two file lists, to browse them and move files around (below); **Compare these folders** there comes back.

### Two panes: two folders side by side (desktop, Android app)

Two folders in a tab, each a file list you browse on its own, like WinSCP or Total Commander: your project here and its copy on the server, two projects, a folder and a backup. Files go from one to the other with a key.

Open it from Folders: right-click a folder (long-press it in the Android app) → **Open in two panes…** and pick the other one in the same tree as for comparing (see [Compare two folders](#compare-two-folders-desktop-android-app)), then **Use this folder**. With two folders shown side by side in Folders, a header's menu offers **Two panes with *the other one***; with two folders selected, **Open the two in two panes**. Also Folders' ⋯ → **Two panes…** and `Ctrl+Shift+P` → **Two panes: two folders side by side…**. The tab is named after both (`site | site`), and its name follows as you go into folders.

Each side has its header (in the color of where it is: amber this computer, pink a server, with its connection dot), the path to click back up, and **Name**, **Size** and **Modified** columns that sort. `..` at the top goes up, past the folder you picked in Folders too, up to the top of its drive (on a server, up to `/`): a folder you never picked is asked about first, as in Folders (see *Going up* there). The path above the list is the whole path. The side in use is the stronger one; `Tab` goes to the other.

| To | Do |
| --- | --- |
| Move around | `↑` `↓`, `Home`, `End`, `PageUp` `PageDown`; `Enter` or a double-click opens a folder (or `→`), `Backspace` (or `←`, or `..`) goes up. Typing the start of a name goes to it. |
| Pick | Click; `Ctrl`+click to add; `Shift`+click (or `Shift`+arrows) for a range; `Insert` marks the one at the cursor and goes down; `Ctrl+A` all; `Escape` none. |
| Copy to the other side | `F5`, or **Copy →** in the bar (the arrow points where it goes). What is picked on the side in use goes into the folder shown on the other one. |
| Move to the other side | `F6`, or **Move →**. Open tabs of moved files follow them. |
| Drag | Drop on the other list (or on a folder in either list, or a part of a path): within this computer or one server it moves, between this computer and a server (or two servers, or two drives) it copies; hold `Ctrl` to copy, `Shift` to move. Files dropped from your file explorer are copied in. |
| Already there | The same question as in Folders: **Replace** (the old ones to the Recycle Bin; on a server deleted), **Keep both** ("name (2)"), **Skip**, or **Merge** for a folder that is there already (what it holds goes into that one; files with the same name as you choose). |
| New folder, rename, delete | `F7` (or `Ctrl+Shift+N`), `F2`, `F8` (or `Del`, after asking). Right-click empty space for **New file**. |
| Open | A text file opens in its tab (edited where it is); pictures show large (`Space`); documents open as they look; other files with their program. |
| The same folder on both sides | Right-click a folder → **Open it on the right too** (or the left); ⋯ → **The left folder on the right too**. |
| Compare | Right-click a file or folder with the same name on the other side → **Compare with the one on the right**. **Compare these folders** in the bar turns the tab into their comparison (above), and its **Two panes** button turns it back. |
| Change a side | The pencil in its header: another folder, here or on a server. ⋯ → **Swap the sides**. |

- Copies and moves on this computer have **Undo** in their message. To and from servers they go on in the background (the **Transfers** card), and both sides are read again when they end.
- Both lists follow changes made elsewhere (on a server, every few seconds while connected); ⟳ reads both again.
- **☆** saves the tab like a comparison (the folders shown when you save it), to open again from the ▾ tab list, `Ctrl+Shift+P` or Folders' ⋯.

### Comparisons on a phone

Held upright, a phone has room for one side, so comparisons change their layout (in a narrow window too):

- **Two files**: one text with the changes marked: the left side's lines in red, above the right side's in green, the words that changed stronger. The text you edit is the right side. By each change, **→** puts the left side's lines there (the right becomes like the left) and **←** takes the change into the left side. **Save** above either side, as before. Turn the phone and the two sides show next to each other again; what you typed stays.
- **Two folders**: one tree, each name once, with each side's size and date under it (◧ the left, ◨ the right, "not here" where it is missing). The bar takes two lines, and the folders' headers are one under the other. Pick a file and it shows compared below, as one text.
- **Two panes**: one pane at a time. The switch above them (◧ and ◨, with the folders' names) shows the other one; **Copy →** and **Move →** send what is picked to the side not shown. **New folder**, **Rename**, **Delete** and **Read both folders again** are in **⋯**.
- **Sideways** (the bar of a folder comparison or two panes, on a phone held upright): turns the app to landscape while that tab shows, so the two folders fit side by side. **Upright** lets the phone turn again. It is remembered: the next comparison turns by itself until you press **Upright**. Leaving the tab gives the phone back its own way (going from a comparison to its two panes keeps it sideways). In a phone's browser it goes full screen first (browsers only turn there); where it cannot (an iPhone), it says to turn the phone yourself, with the screen's rotation unlocked.

### Saved comparisons

A comparison you come back to (your project here and on the server, two copies of a site) can be kept: click **☆** at the start of its bar, give it a name (it is the tab's name too) and **Save**. Open it again from:

- the **▾** at the end of the tab bar: **Saved comparisons**, below the open tabs (**Rename or remove…** under them);
- `Ctrl+Shift+P` → **Open a saved comparison…**;
- Folders' **⋯** → **Saved comparisons…**.

It reads both sides fresh each time, with what it showed and whether it included `.git` and the like (two panes open at the folders saved). The filled ☆ means it is saved; click it to rename it or **Remove** it (the folders and files stay). A comparison with the clipboard, or a file picked with Browse…, cannot be saved (that text was taken once).

### Trash

**Move to trash** (⋯ menu, or Details → Delete) removes a file from every device, with **Undo** in the message. The **trash button** at the bottom of the sidebar lists deleted files for 180 days, with when and where they were deleted. **Restore** brings one back where it was: from this device's copy, or from the data repo. Also in *File → Trash…* on desktop.

---

## 6. The model

The model is optional. Connect one in **Settings → Model**, in one of three ways: [on this computer](#option-a-a-model-on-this-computer-ollama-lm-studio) (free, nothing leaves it), [an AI provider with your API key](#option-b-an-ai-provider-with-your-api-key-claude-openai-gemini) (Claude, OpenAI, Gemini…; works on the phone too) or [a service that answers later](#option-c-a-model-service-that-answers-later). With a [Claude subscription](#your-claude-subscription) you can also ask in the Claude app.

### The ✦ bubble: help with the text

With a model connected, a round ✦ button sits at the bottom right of the editor (or press `Ctrl+K`). It works on **the selection**, or **the whole file** when nothing is selected; the chip at the top says which.

- **Understand**: Explain, Summarize, Action items.
- **Edit**: Fix mistakes, Rewrite clearly, Shorten, Expand, **Change the tone…**, **Advanced replace…** (say what to change: "every date to YYYY-MM-DD", "rename userId to customerId outside strings", "prices +10%").
- **Format and convert**: Tidy / format, **Make it Markdown** (a plain text file becomes headings, lists and tables), **Convert to…** JSON, YAML, CSV, a Markdown table, XML, HTML, a bullet list or SQL INSERTs.
- **Code and queries**: **Check the syntax** (problems by line, then the corrected version), Find problems, **Explain an error** (a pasted message, stack trace or console output), Add comments, Optimize, **Rewrite in…** another language or SQL dialect (Python, PowerShell, T-SQL, PostgreSQL…), **Write a regex…**.
- **Translate**: To English, To Spanish, To another language….
- **What the language server knows**: when the file has a [language server](#language-servers-desktop-code-that-knows-its-types) (desktop), the question also takes the types, signatures and definitions of up to 12 names in the selection (or around the cursor), looked up in 2 seconds at most. The panel says so under your question (**Using 7 symbols from the language server**; click it for the list). Turn it off in **Settings → Model → Questions take what the language server knows**. Never for encrypted files. **Change files** takes them too with its first question.
- **Or ask anything**: type in the box at the bottom. **Answer** replies in the panel; **Change the text** applies it ("make this a table", "sort by date"); **Change files** makes or changes files and folders (see [The model makes and changes files](#the-model-makes-and-changes-files)). After an answer you can **ask a follow-up**.

What comes back:
- **A new version of the text** opens as a comparison: **Accept** replaces the selection (Undo takes it back), **As a new file** keeps it separately with the right extension (`.json`, `.md`, `.ps1`…), or **Copy**.
- **An answer** can be copied, **inserted below** the text, **saved as a note**, or, when it has a code block (like a corrected query), used with **Use the code**.
- **Ask in the Claude app**: the same question in Claude instead (see [Your Claude subscription](#your-claude-subscription)).

Turn the bubble off in **Settings → Model**; `Ctrl+K` still works.

### Chats with the model: kept, by file and project

Every chat with the model is kept on this device as you ask: in the ✦ panel, **Files with the model**, **Git with the model** and **Ask about my files**. Closing a panel loses nothing.

- **Back where you left it**: open the ✦ panel on a file again and its last chat is there, to read or to go on with a follow-up. Files with the model takes up its chat for the same folder, Git with the model for the same repository.
- **New chat** (+ at the top of the panel) starts afresh; the chat before stays in the list. A question that is not a follow-up (an action button, a problem to explain) starts a new chat too.
- **Chats** (the clock at the top of a panel, or **Chats with the model** in the command palette) lists them: **This file**, **This project** (the file's [tab group](#tab-views-one-project-at-a-time-or-several): its project, or the folder it is in), **All** and **Saved**, newest first, with what each is about, when, and how the last answer began. Type to find one by its words. Click one to open it: a chat about another file opens that file first; a Files or Git chat opens in its own panel.
- **☆ Save** keeps a chat for good. The newest 500 chats stay; past that the oldest go, but never a saved one.
- **Rename** (the pencil) gives a chat your own name; **Delete** (the bin) removes it, with **Undo** in the message.
- **A chat from earlier** says so at its top (when it began, what about). Its follow-ups go on from what the model saw then; **Insert below** and **Use the code** work while its file is the one open. In Files and Git with the model, what was done shows as it ended: Git's **Undo** still works (its backups are in the repository), a file change's does not.
- **Long chats**: a follow-up sends the first answer and the latest ones that fit what the model can take (less for a model on this computer), and says that some were left out.
- **Only here**: chats stay on this device and are never synced. Encrypted files never go to the model, so they are never in a chat. **Settings → Model → Chats with the model** says how many are kept and deletes them all (or the ones not saved).

### The model makes and changes files

In the ✦ panel, **Change files** (next to Answer and Change the text) hands what you ask to **Files with the model**, which creates and changes files and folders, not only the text open: "add tests for this file", "split this into modules", "make a README for this folder", or a whole new project ("make a small Express app here"). For a folder: in **Folders**, right-click a folder (or its header, or the empty space in it) → **Ask the model about this folder…**. Or **Ask the model to make or change files…** in the command palette (`Ctrl+Shift+P`).

- **Where it works**: the folder of the file open (the folder shown in Folders that holds it, else the file's own folder), or the folder you asked about, on this computer or on a server; for a synced note, its project in My files (notes only, no folders). Everything stays inside that folder, and the editor writes only in folders you opened.
- **It looks first**: the model sees the list of files and the file open, and reads or searches the others it needs; each look shows as a card with what it found.
- **Each change shows first**: a new file with its text, an edit as the lines it takes out (red) and puts in (green), a rename (from → to), a delete (in red). **Apply** makes it, **Skip** leaves it out, **Stop** ends there, and **Apply all** makes the rest of the block (a delete still asks). What happened goes back to the model, which goes on or explains.
- **Undo** on a card takes that change back (a deleted text file comes back with its text; a deleted folder only from the Recycle Bin, and on a server or the phone not at all).
- **Commands**: when a project needs installing ("npm install"), the model types the command in a terminal in that folder and you press **Enter** to run it. Nothing runs by itself.
- **Files open in tabs**: an edit to a file open in a tab goes into the tab and is saved; if the tab has edits of yours not saved yet, the change goes into the tab only, for you to save.
- **Only explain, I'll do it**: the model says what to do instead; its changes show as a list and nothing is changed.
- **Never**: secrets (`.env`, keys, certificates, credentials) are never read or written; encrypted files are never read or changed; tracker documents are read-only. It needs a model that answers at once (not a service that answers later).

### Help with the editor: ask how to do something

The ✦ panel also answers questions about the editor itself, from this guide (every feature, setting and fix, Troubleshooting included) and the list of commands with their keys on your computer. Its first section, **Help with the editor**:

- **How do I…?**: say what you want to do ("compare two files", "edit a file on a server", "fold every function").
- **Keys for…**: the keys (or the menu) for a command.
- **Something isn't working…**: say what happens; the Troubleshooting part of the guide comes first.
- **What can I do with this file?**: what the editor has for the kind of file open (preview, formatting, checks, code tools…).

Or type the question in the box: **About the editor** asks about the editor, and in **Answer** a question like "how do I split the view?" goes to the guide by itself (**Ask about the text instead** asks about your text after all). With no file open, `Ctrl+K` (or **Ask the model how to do something in the editor** in Help or the command palette) opens the panel on these questions alone. Follow-ups work as usual, and the answer says the menu, button or keys to use.

- **What is sent**: with an AI provider or a service, the whole guide goes with the question (about 20,000 tokens; Claude keeps it cached for a few minutes, so follow-ups cost much less); a model on this computer gets the parts of the guide that fit the question. None of your text is sent, only the open file's name and language.
- **Without a model**: type the question and press **Find in the guide** for the passages that answer it, **Ask in the Claude app** (the question goes with those passages), or **Open the guide**.

### Help with errors

- **Problems the editor finds** (the underlines, see [Code tools](#code-tools)): hover one and choose **Explain** (what is wrong and how to fix it, with the corrected lines) or **Fix with the model**. The **Problems** list (`Ctrl+Shift+M`) has a ✦ next to each problem and **Fix with the model** at the top for all of them. A fix opens as a comparison, changing only what the problems need: **Accept** puts it in (`Ctrl+Z` takes it back).
- **Errors in the terminal** (desktop): when a program fails, press ✦ (**Ask about the error**) in the terminal's bar, or right-click → **Ask the model about the error**. It sends the selection, or the last output, with the lines of code the error points to (files in your folders). The answer says what went wrong and why; **Fix app.js** (the file the error names) opens it with a fixed version to compare and accept. Then `F5` to run it again.
- **An error from somewhere else** (a log, a CI run, a message someone sent): paste it into a file, select it, `Ctrl+K` → **Explain an error**.

### The assistant

Open the assistant with the ✦ button in the top bar or `Ctrl+Shift+A`:

- **Ask**: questions about this file, the filtered files or all files, answered with links to the passages used.
- **Find by meaning**: passages close in meaning to what you type (needs an embedding model).
- **Summarize**: a summary of the open file or the selection.

With the model on, **new notes are named and filed**: one call names an untitled note and picks one of your existing projects (never a new one) and up to three tags, reusing the tags you already use. Only empty fields are filled, once per new file, and the message has **Undo**. Turn it off in **Settings → Editor → File new notes under a project, with tags**. **⋯ → Suggest project and tags** does it on demand for any file.

### Suggestions as you type

Turn on **Settings → Editor → Suggest the rest as you type**: a moment after you stop typing at the end of a line, the model's guess appears in grey after the cursor. `Tab` takes it, `Ctrl+→` takes one word, `Escape` (or typing something else) drops it; typing what it says keeps the rest. A bracket or quote closed for you after the cursor is taken care of: the suggestion replaces it.

- It works best with a small code model that **fills in the middle** (it also reads what comes after the cursor): in Ollama for example `ollama pull qwen2.5-coder:1.5b`, then pick it in **Settings → Model → Model for suggestions**. Other models are asked like a chat, which is slower.
- It needs a model that answers at once (options A and B below), not a service that answers later. Encrypted files are never sent. With an AI provider, every suggestion is a paid request: pick a fast, cheap model for it (for Claude, `claude-haiku-5-5`).

### Next-edit suggestions

Turn on **Settings → Editor → Suggest the next edit** (or **Next-edit suggestions from the model** in the command palette, `Ctrl+Shift+P`): a moment after you edit and pause, the model may propose the next change that follows from it, anywhere in the file: the same rename at the other uses, a parameter you added passed at the call sites, the matching change in the next block like it.

- **Near the cursor** it shows in place: what goes is struck through in red, what comes is in green. `Tab` makes the change.
- **Farther away**, its line is marked (**✦ count → total**) and a hint at the end of your line says **Tab ↓ to the next edit** (↑ when it is above). The first `Tab` goes there and shows it in place; a second `Tab` makes it.
- One change is one step: `Ctrl+Z` takes it back. An answer can hold up to three edits; after one is made the next shows, and after the last the model is asked again.
- `Escape` drops it. Typing on goes on as usual, and the suggestion goes away (it no longer fits the text).
- It sends the last few edits you made (as small before-and-after lines), the cursor and the file (a long file as the lines around the cursor) to the **Model for suggestions** (else the chat model). The grey text comes first: while it is on its way or showing, no next edit is asked for or shown.
- It needs a model that answers at once (not a service that answers later); encrypted files are never sent; not in very large files. With an AI provider each pause after an edit is a paid request.

### Option A: a model on this computer (Ollama, LM Studio)

1. Install Ollama (ollama.com) and start it.
2. `ollama pull llama3.2` (chat) and `ollama pull nomic-embed-text` (find by meaning).
3. **Settings → Model → This computer → Ollama → Test and list models**, pick both, **Save and turn on**.

Nothing leaves your computer. The desktop app needs no extra setup; in a browser, Ollama must allow the site (`OLLAMA_ORIGINS=https://divaor.github.io`). **The Android app** reaches a model on a computer on the same network by its address (`http://192.168.1.20:11434/v1`), without CORS settings; Ollama must listen on the network for that (`OLLAMA_HOST=0.0.0.0`; LM Studio: **Serve on Local Network**). The web app on a phone cannot reach it: use option B there.

### Option B: an AI provider with your API key (Claude, OpenAI, Gemini…)

Works everywhere, the phone included, without installing anything. **Settings → Model → AI provider**:

1. Pick the provider: **Claude (Anthropic)**, **OpenAI**, **Google Gemini**, **OpenRouter** (many models with one key), **Mistral**, **Groq**, or **Another one** (any OpenAI-compatible address).
2. **Get a key** opens the provider's page for API keys; paste it in **API key**.
3. **Test and list models**, pick the chat model (and optionally the ones for images and suggestions), **Save and turn on**.

- The key stays on the device: in the keychain on desktop, in the browser's storage on the web and the phone. It is never synced, never in the settings, never in the data repo. Set it up once on each device.
- You pay the provider per use, on their own terms. Their prices and limits apply, and the text you ask about goes to them.
- **Claude** goes through Anthropic's official SDK. Finding by meaning needs an embedding model, which Claude, OpenRouter and Groq do not offer: keyword search stays, or use OpenAI, Gemini or Mistral (or option A) for it.

### Your Claude subscription

A Claude Pro or Max subscription cannot be connected to the editor: Anthropic allows signing in with it only in its own apps (Claude, Claude Code). The Claude API (option B) is billed separately, per use, with a key from the Claude Console. To use your subscription instead:

- **Ask in the Claude app**: in the ✦ panel (also without a model connected), after an answer, or in Help (`F1`). It opens a new chat in Claude with the question and the text filled in, and copies them too: if the question is too long for a link, or the app opens instead of the browser, paste it. On the phone it opens Claude in the browser, or in the Claude app when the phone sends claude.ai links there.
- **With the Rumbo connector in Claude**: Claude can read your editor files and save a fixed version back (the question names the file). Say "fix it and save it to my editor": the fix comes back with the next sync.
- Encrypted files are never handed over.

### Option C: a model service that answers later

For services where a request gives back a task id and the answer comes later, from a status call or a webhook. **Settings → Model → Answers later**:

1. **Connection profile (JSON)**: describes the service; **Start from the example** shows the shape. The profile says:
   - `submit`: the address, method and body that send a question, and `taskId`, where the task id is in the answer (e.g. `data.0.id`).
   - `status`: the address and body that ask how it's going; `state`, `answer`, `error` (and optional `sources`) are where those are in its answer; `done` / `failed` the states that end it. With `rev`, the service can hold the call open until the task changes; otherwise the app asks every `interval` seconds.
   - Placeholders: `{{prompt}}`, `{{model}}`, `{{task_id}}`, `{{rev}}`, `{{webhook_url}}`, `{{date}}`, `{{purpose}}` (ask, summarize, name, file, test), `{{app}}`. A value that is just a placeholder keeps its type and is left out when empty.
   - Optional: `auth` (the API key's header and prefix), `headers`, `ok` (a field that must be true in every answer), `errorMessage`, `timeout` (seconds) and `webhook`.
2. **Model or agent name**: fills `{{model}}`.
3. **API key**: kept in the computer's keychain, never in the profile or the settings.
4. **Send a test question**, then **Save and turn on**.
5. Optional, desktop: **Receive answers by webhook**. Choose a port and the address the service can reach this computer at (it fills `{{webhook_url}}`), and set the **webhook secret**. Events must then carry the HMAC-SHA256 of their body in the header the profile's `webhook.signatureHeader` names; anything else is refused. The app keeps checking the status now and then anyway, since deliveries can be lost.

Requests go through the desktop app's main process with your system's certificates and proxy, so services on the company network work (option B's providers too). Find by meaning needs an embedding model, so it stays with options A or B.

---

## 7. Encrypted files

For files whose text should not be readable in the GitHub repo:

1. **Settings → Encryption → Set the passphrase** (twice). It is the same on every device. **Nothing can recover encrypted files if you forget it**: write it down somewhere safe.
2. In a file's **⋯ → Encrypt**. From the next sync its text is stored in the repo as AES-GCM ciphertext. The name, project and tags are not encrypted, and earlier versions in the repo's history stay as they were.
3. On your other devices, open the file (it shows a lock with a passphrase field) or go to **Settings → Encryption**, and unlock once.

- Encrypted files show a 🔒 on their tab and in the sidebar. History and the trash decrypt them on an unlocked device.
- An unlocked device keeps their text so they work offline. **Lock this device** keeps only the ciphertext there until you unlock again (it syncs first).
- The Claude connector lists encrypted files but cannot read or change them.
- **The model never gets them**: not their text, not their names. On an encrypted file there is no ✦ bubble, `Ctrl+K` offers help with the editor only, and asking about your files, summaries, suggestions, naming and filing new notes all leave encrypted files out.
- **Stop encrypting** stores the text in the clear again from the next sync.

### Files with a password

A file can have a password of its own, asked for **every time it opens**. It is kept encrypted wherever it lives: a file on this computer is written to disk encrypted, and a note in My files is stored on this device and synced encrypted. This is apart from the passphrase above: each locked file has its own password, and nothing is unlocked once per device.

- **Make one**: in Folders, a folder's menu → **New locked file…** (on disk it is `name.locked`, for example `notes.md.locked`, so the name inside still gives its colors); for My files, **File → New Locked File…**, the 🔒 next to **New** in the sidebar, or the command **New file locked with a password** (`Ctrl+Shift+P`). Give it a name and a password twice; the bar under the password says how hard it is to guess (longer is better: four or five words you will remember).
- **Lock a file you have**: its tab's menu, the file bar's ⋯, or (Folders) its menu → **Lock with a password…**. A file on this computer is written again encrypted as `name.locked` beside it, and the plain one goes to the Recycle Bin or Trash: **empty it** to remove the plain text for good (in the Android app it is deleted at once). Files on servers are not locked in place (the plain one would stay there): make a new locked file there and paste the text into it. A note in My files is locked in place; earlier versions in the history stay as they were (plain).
- **Opening it** shows its lock in the editor's place: type the password and press **Open**. A wrong password says so. The text then shows as usual: edit, search in it (`Ctrl+F`), preview it, save it (`Ctrl+S` for a file on disk). Every save encrypts it again.
- **It locks again**:
  - **Lock now**: the **Lock** button in the file bar; **Lock all files locked with a password now** is `Alt+Shift+L` (also in the File menu).
  - **Ask for the password each time I come back to this tab**: a box in the lock screen, and an item in the file's menu. With it on, switching to another tab (or pane) locks it. It is kept in the file, so it holds on every device.
  - **After a while without use**: 10 minutes by default; **Settings → Files with a password → Lock again** (1 minute to an hour, or never).
  - **When the app goes away**: on by default, in the same place. In the desktop app: the window minimized or hidden in the tray, the computer locked or asleep (another window in front of it does not count). In a browser or on a phone: another tab or app in front, the window minimized, the phone locked.
  - Closing its tab, or the app.
- **Change the password…** and **Remove the lock…** are in its menu while it is open; both ask for the password first. Removing the lock writes the text plain again (a file on disk as `name` beside it, the locked one to the Recycle Bin).
- **A forgotten password cannot be recovered**: nobody, not even this app, can open the file without it. Write it down somewhere safe.

**What it protects against**: someone who gets the file itself (a copy of the disk, a backup, the synced data repo, a lost laptop that was off) cannot read it without the password: it is AES-256-GCM with a key made from the password (PBKDF2-SHA256, 600,000 rounds), and a file changed by hand does not open. While a file is locked, the app keeps only its encrypted text: nothing plain on disk, in the app's storage or in the sync.

**What it does not protect against**: someone at your computer while the file is open (lock it, or let it lock itself); a program on your computer that reads what you type or what is in memory (a keylogger); a weak password, which can be guessed; the file's name, which is not hidden; the plain file you locked, until you empty the bin; and what you copy out of it, paste elsewhere or share yourself. The desktop's clipboard history does not keep what you copy from a locked file.

**It stays in the editor**: like encrypted files, a locked file never goes to the model (not its text; for a note, not its name either), nor to a language server, Git's blame and bar of changed lines, Find in a folder, Find by asking, Copy for Claude, comparisons or the Claude app. It is not run, tested or debugged. Its key is kept only in the app's memory while it is open (never stored) and goes when it locks again.

### Passwords: a vault and a generator

A **password vault** keeps your logins, cards, recovery codes and secret notes in one file locked with its own **master password**. It is a file with a password (above), so it is encrypted wherever it lives, synced only encrypted, locks itself again, and **never goes to the model**, a speech server or anything else. Instead of text, it shows as a list.

- **Make one**: **File → New Password Vault…**, the command **New password vault** (`Ctrl+Shift+P`), or **Settings → Passwords**: it is `Passwords.vault` in My files (synced, encrypted). To keep it in a folder instead (desktop, Android app), a folder's menu in Folders → **New password vault…**: it is `Passwords.vault.locked` there, saved at each change. Choose a long master password you will remember (four or five words: the generator's **Words** make one) and write it down somewhere safe at first: **a forgotten master password cannot be recovered**.
- **Open it**: the command **Passwords** opens your vault (its lock screen asks for the master password), or makes one when there is none. By default it asks again each time you come back to its tab.
- **Entries**: **New**, then a title, username, password (**Generate** makes one there; its old one goes under **Earlier passwords**, the last 10), websites, a **one-time code** secret, notes, other fields (PINs, card numbers, recovery codes: mark them **Secret** to hide them), tags and a star for favorites. Search by any word (title, username, site, tag, notes).
- **Copy**: each value has a copy button; in the list, the two buttons copy the username and the password, a double-click copies the password, and `Ctrl+C` / `Ctrl+B` copy the password / username of the entry picked (as in KeePass). A copied password **leaves the clipboard by itself** after 30 seconds (**Settings → Passwords**), only if the clipboard still holds it, and at once when the vault locks. It is marked so that clipboard histories skip it: Windows' Win+V history and its cloud clipboard, macOS managers that follow the “concealed” mark, KDE's Klipper, and Tinta's own clipboard history; on Android it is marked sensitive, so the keyboard's clipboard does not show it.
- **Show it big** (the ↔ button): the password in large characters, numbered, with capitals, small letters, digits and symbols in different colors, to type it on a TV, a phone or another computer.
- **One-time codes (two-step sign-in)**: when a site shows a QR code to set up an authenticator app, ask it for the key (“can't scan it?”) and paste it, or paste the `otpauth://` address. The entry then shows the 6-digit code with how long it lasts, as an authenticator app does. Keeping the codes in the same vault as the password is convenient; for your most important accounts (email, bank) an authenticator app on your phone keeps the two apart.
- **Health**: the chips above the list count **Weak** passwords (easy to guess), **Reused** ones (one password on several sites: if one leaks, the others open), **Old** ones (not changed in a year) and **Breached** ones; a click lists them, and each entry says what is wrong. **⋯ → Check against known breaches…** looks each password up in Have I Been Pwned's list of leaked passwords without sending it: only the first 5 of the 40 characters of its SHA-1 hash go out, and the match is found here.
- **Deleted** entries stay 30 days (the Deleted chip: **Restore** or **Delete for good**); the toast's **Undo** brings one back at once.
- **Import** (⋯ → Import from CSV…): export your passwords from Chrome, Edge, Firefox, Safari, Bitwarden, KeePass, LastPass or 1Password as CSV and pick the file; entries the vault has already are left out. Then **delete the CSV file** and empty the bin: it holds every password in plain text. **Export to CSV…** makes such a file to move to another manager (plain text: warned first). To keep a backup, copy the vault itself: it stays locked.
- **Two devices saving at the same time**: sync keeps the other version as a copy. Open your vault and use **⋯ → Merge another copy…**: entry by entry the newer one stays, and a password only the other copy had is kept under Earlier passwords; then move the copy to the trash.
- **Change the master password…** and **Lock now** are in its ⋯ (and the 🔒 button).

**Generate a password** (the command, **File → Generate a Password…**, a vault's ⋯, or **Generate** in an entry): **Characters** (length 4 to 128; small letters, capitals, digits, symbols: all, a simple set nearly every site takes, or your own list of the ones a site allows; **More rules**: avoid look-alikes such as I l 1 O 0, at least one of each kind, start with a letter, no character twice in a row, characters never to use), **Words** (3 to 12 words from the EFF's list of 7,776 easy words, a separator, capitals, a number, a symbol: easy to type and to remember, for the passwords you type by hand) or **PIN** (never 1111 or 1234). It says how strong the result is and how long guessing it would take at ten billion tries a second. **Copy** (it leaves the clipboard as above), **Insert** (at the cursor of the open file: a file that is not encrypted keeps it as plain text) or **Keep in a vault** (a new entry in your open vault). Every character comes from the system's secure random source, each one as likely as any other.

**Good habits**: one different password per site (let the generator make them, the vault remember them); a long master password you can type; turn on two-step sign-in where sites offer it; check the Health chips now and then.

---

## 8. Typing into another window (desktop)

For remote desktops (RDP), VM consoles and other windows that don't take pasted text:

1. **Select** the text to type, or select nothing to type the **whole file**.
2. Press **`Alt+T`** (or *Edit → Type into Another Window*, or **⋯ → Type into another window**).
3. Within the countdown (**5 seconds**), **click into the window** where it should be typed. A bar under the file bar shows the countdown, then the progress.

It types real key presses into whichever window has the focus when the countdown ends:

- It **never types into the editor itself**: if the editor still has the focus, nothing is typed.
- It **stops** when another window takes the focus, when you **hold Escape** (Windows), or with **Stop**.
- Line breaks become Enter, tabs become Tab.

**Settings → Typing into other windows**:

| Setting | When to change it |
| --- | --- |
| Time to switch windows | 3, 5 or 10 seconds. |
| Speed | Fast, Normal, or **Slow, for laggy connections** if characters go missing. |
| The other editor indents new lines by itself | Turn it on when the window you type into indents new lines on its own (VS Code, Visual Studio, SSMS, Notepad++, most editors over a remote desktop): after each line break, whatever indentation it added is cleared and the text's own is typed, so YAML, Python and code keep exactly their indentation. Without it, such editors pile up the indentation. |
| Minimize Tinta while it types | The window behind it (often the remote desktop) gets the focus. |
| Send characters instead of key presses (Windows) | If symbols come out wrong because your keyboard layout differs from the remote one. |

- **Windows**: works as is.
- **macOS**: the first time, allow Tinta in **System Settings → Privacy & Security → Accessibility**.
- **Linux**: needs `xdotool` (X11) or `wtype` (Wayland).
- If the other editor also **closes brackets and quotes** by itself (`(` becomes `()`), you may get doubles: turn that off there while typing, or type into a plain editor (Notepad) and copy from there.

---

## 9. Snippets, outline, macros and checklists

- **Snippets** (`Alt+I`): mark a file as a snippet (⋯ → **Use as a snippet**), or select text and choose **Save as snippet**. Write `{{name}}` where a value changes (`{{name:default}}` for a default), plus `{{date}}`, `{{time}}`, `{{clipboard}}`, `{{selection}}` and `{{cursor}}`. `Alt+I` finds a snippet by name, asks for its fields, then **Insert**, **Copy** or **Type into another window**.
- **Outline and links** (`Ctrl+Shift+O`): the headings of a Markdown file, or the classes, functions and tables of code; click one to jump there. Write `[[another note]]` to link notes: `Ctrl+click` opens it (or offers to create it), typing `[[` suggests names, and the panel lists this file's links and the files that link to it.
- **Macros**: `Ctrl+Shift+R` starts recording your typing and shortcuts, `Ctrl+Shift+R` again stops. `Alt+Shift+P` plays it from the cursor; **⋯ → Run the macro…** runs it N times or to the end of the file.
- **Compare with clipboard** (⋯): what you copied against the file, in a comparison tab (see [Compare two files](#compare-two-files)).
- **Send checklist to tracker** (⋯): the open `- [ ]` items of the selection or the file become tracker tasks linking back to the line; dates like `(due 2026-10-30)` become due dates, and items already sent start unticked.

## 10. Logs, files on disk and folders (desktop, Android app)

- **File → Open File (Edit in Place)** (`Ctrl+O`): edit a file where it is (a config file, a script, a log). It is not synced. `Ctrl+S` saves it back with its line endings (CRLF/LF), BOM and encoding, shown in the status bar (see *Line endings and encodings* below).
- **Save as administrator** (desktop): a file you may not write (`C:\Windows\System32\drivers\etc\hosts`, `/etc/…`) still opens and can be edited. `Ctrl+S` says *You do not have permission to save it* with **Save as administrator**; then the system asks: on Windows its permission window (UAC, for Windows PowerShell, which writes it), on macOS an administrator's password, on Linux polkit's password window (`pkexec`). The file is written in place (its owner, permissions and links stay), only if it did not change since it was read. The file bar says **Saved as administrator**, and the next `Ctrl+S` goes straight to the system's question (until the app restarts). Also ⋯ → **Save as administrator**, or **Save as administrator** in `Ctrl+Shift+P`. A file marked read-only (Windows' Read-only box) is said so instead: clear it in its Properties. Files on servers are saved as the user you connect as.
- **Changed elsewhere**: with no unsaved edits it reloads by itself. With edits, a yellow notice offers **Compare**, **Reload (lose my edits)** or **Keep mine and save over it**. Saving never silently overwrites another program's change.
- **Follow** (like `tail -f`): new lines appear as they are written and the view stays at the end; the tab is read-only meanwhile. A rotated log is read again.
- **Huge files** (over 20 MB) open by their last 5 MB, read-only.
- **Filter lines** (`Alt+L`): show only the lines that match, or hide them; with match case and regex (`ERROR|WARN`). **Copy** or **New file** with the lines shown. Files over 3 MB or 60,000 lines open in a lighter mode (no highlighting or wrapping) that stays fast.
- **Paste a file to open it**: copy a file in Explorer or Finder (`Ctrl+C`) and paste it here (`Ctrl+V`, in a file or anywhere in the window): it opens where it is, as a tab of its own (a guest in a view of one group), not as a copy. Pictures are read as text instead (see 13). A folder pasted opens in Folders.
- **Paste a path**: paste `C:\folder\file.txt` (Explorer's **Copy as path** too, with its quotes) or `/home/me/file.txt` into a file and it is pasted as text, with **Open** in the message to open that file. Or paste it into `Ctrl+P` and press `Enter`. Outside a file (no tab open), pasting a path opens it at once. A file or folder not opened here before is asked about first, in a window of your system.
- **Type a path with its variables** in `Ctrl+P`: `%USERPROFILE%\.tinta\settings`, `%APPDATA%\Code`, `$env:LOCALAPPDATA\Programs` (PowerShell's way), `$HOME/src`, `${XDG_CONFIG_HOME}/tinta` or `~/notes`, with `/` or `\`. The first row says where it goes; a name in any case and without `_` works (`%User_profile%` is `%USERPROFILE%`). Only variables that hold a folder are used (the usual ones, or one of yours that names a folder on this computer): anything else, such as a password in a variable, is never shown; it says **No folder variable %X%** instead, with the nearest one (*did you mean %USERPROFILE%?*). When the folder it is in is one Tinta opens already, its files and folders are listed under it as you type: `Tab` goes into a folder (keeping how you wrote it: `$HOME/pr` → `$HOME/projects/`), `Enter` opens a file or shows a folder in Folders (in place or beside, as in Folders' ⋯ list). A folder Tinta does not open yet is asked about first, then listed. A variable set in one of Tinta's terminals works too, before the system's: after `$n = 'D:\work\reports'` there, `$n\out.txt` (see [A terminal, and running a file](#a-terminal-and-running-a-file)).
- ⋯ → **Show its folder in Folders**, **Show in the file explorer**, **Copy path**, **Copy into my files** (a synced copy). Closing a tab with unsaved edits asks first.

### Line endings and encodings

Windows ends lines with CRLF, Linux and macOS with LF (very old Macs with CR alone). A file you open keeps its own when saved; the status bar shows them with the encoding (`UTF-8 · CRLF`).

- **New files follow the system of where they are**: in Folders (**New file**), files the model makes, a project's `.tracker-editor.json`, **Save a copy**, a tab dragged out or dropped on a folder, a file whose lock is taken off. On Windows CRLF; on Linux, macOS and phones LF; on a server, its own (a Windows server: CRLF; it says so when it connects); Docker containers and WSL are Linux. **Settings → Editor → Line endings of new files** can make them all CRLF or all LF instead.
- **By kind, whatever the setting**: `.bat`, `.cmd` (and `.btm`) are always CRLF (Windows' cmd misreads them otherwise); shell scripts (`.sh`, `.bash`, `.zsh`, `.ksh`, `.fish`, and any file starting with `#!`) always LF (with CRLF they fail on Linux: "bad interpreter: ^M").
- **An `.editorconfig`'s `end_of_line`** (lf, crlf, cr) wins over all of that for the files it covers. A file that has other endings says so in the status bar (`LF → CRLF · .editorconfig`), and saving it converts them.
- **A file with no line break yet** (empty, or one line) gets the endings of its place, so the lines you add are right.
- **Convert one file**: click the line endings in the status bar (or ⋯ → **Line endings…**, or **Line endings** in `Ctrl+Shift+P`) and pick **Windows (CRLF)** or **Unix (LF)** (**Classic Mac (CR)** for a file that has it). The tab is unsaved until you save it; **Undo** in the message takes it back.
- **Mixed line endings** (some lines CRLF, others LF): the status bar says **Mixed** (its tooltip has the counts). Nothing is changed silently: the first save asks whether to **keep each line's own** (lines you did not change keep theirs; new and changed lines get the most common), or make them all **Windows (CRLF)** or all **Unix (LF)**. Files saved automatically on a server wait for `Ctrl+S` to ask.
- **Convert many files** (Folders, desktop and the Android app; here, on servers and in containers): right-click files or folders → **Line endings → Windows (CRLF)…** or **→ Unix (LF)…**. It first counts the text files inside (not `.git`, `node_modules` and such; links not followed; pictures, archives and large files left out): how many would change, how many are right already. **Convert** writes each one (its encoding and BOM kept) only if it did not change since it was read; **Stop** stops it; **Undo** in the message puts them back. Files open with unsaved edits are left out; open ones without edits read again.
- **Encodings**: a file that is not UTF-8 is read as **Windows-1252** (Windows' Western one: `€ “ ” – é`), and saved back byte for byte. If you type a character it cannot hold (an emoji, Greek, Polish ł), saving asks to save the file as UTF-8 instead; Cancel saves nothing.

### A terminal, and running a file

- `` Ctrl+` `` (or **View → Terminal**) opens a terminal in a panel under the editor: on this computer (your usual shell: PowerShell on Windows, zsh or bash on Mac and Linux) in the folder of the open file or the one shown in Folders, or on the server when the open file is on one. **Terminal** at the right of the status bar opens one in the open file's folder (or brings back the one already there). Right-click a folder → **Open a terminal here**, or a file → **Open a terminal in its folder** (in Folders, or on a tab); **+** in the panel opens more (this computer or a server). See [Terminal on a server](#terminal-on-a-server) for the keys.
- **Which shell**: **+** lists the shells on this computer: **PowerShell 7**, **Windows PowerShell**, **Command Prompt**, **Git Bash** and each **WSL** distribution on Windows; your own shell, **zsh**, **Bash** and **fish** on Mac and Linux. **Settings → Editor → Shell for new terminals** picks the one new terminals start with (`F5` and the tasks run in it too). When several are listed, a terminal's tab is named by its shell (**zsh · src**).
- **A terminal as administrator**: **+** → **As administrator** (or **New terminal as administrator** in `Ctrl+Shift+P`). On Mac and Linux it opens a terminal and types `sudo -s` (your password is asked there). On Windows, with Windows' own **sudo** turned on in its **Inline** mode (Windows 11 24H2 and later: Settings → System → For developers → Enable sudo) or with **gsudo** installed, it opens PowerShell (or the Command Prompt, when that is your shell) in Tinta and types `sudo powershell` or `gsudo`; Windows asks for permission and the terminal goes on as administrator. With neither, Windows asks for permission and PowerShell opens as administrator in a window of its own, in the same folder. The tab is named **Administrator**.
- **The terminal follows your `cd`**: after each command the shell tells the editor which folder it is in, so its tab shows that folder and `file:line` links start from there. Bash, zsh, fish, PowerShell and the Command Prompt do this by themselves here (your own `.bashrc`, `.zshrc`, `config.fish` or PowerShell profile still run first); a shell inside WSL, or on a server, does it only when its own setup says the folder (some Linux setups do).
- **Tasks** (`Ctrl+Shift+B`, or **Tasks** in the terminal's bar): what the project names for itself, from the open file's folder up to the folder you opened (and the folders in Folders): **npm scripts** in `package.json` (run with pnpm, yarn or bun when their lock file is there), **Makefile** targets (with their `##` comments), **pyproject.toml** scripts (taskipy's and PDM's, Poetry's, and `[project.scripts]` through uv, Poetry or PDM when their lock file is there) and **Composer** scripts. Click one (or type to find it and press `Enter`): it runs in a terminal of its own, named after it, in its project's folder; running it again types it there again. On an SSH server, its projects' tasks run there.
- **Run this file** (`F5`, or **View → Run This File**): saves it, then runs it in a terminal of its own (**Run · …**), in the file's folder: `python3` for `.py` (`python` on Windows), `node` for `.js`, `bash` for `.sh`, PowerShell for `.ps1`, `go run`, `ruby`, `php`, `npx tsx` for `.ts` and more; `.html` opens in your browser, served from this computer (see [HTML projects](#html-projects-desktop)). On a server it runs there, over SSH. Change or add commands in **Settings → Editor → Run commands**, one per line: `py: uv run {file}` (`{file}` the file, `{dir}` its folder, `{name}` its name; `js:` with nothing after turns a type off). **Run it as administrator** (the Run group's **▾**, or `Ctrl+Shift+P`) runs the same command after `sudo` (Windows: its own inline sudo or `gsudo`; Mac and Linux: `sudo`, or `doas`), in a terminal of its own named **Administrator**, which asks for permission or your password first. A project's variables are not passed through `sudo`.
- **The Run group** in the file bar (desktop, a file in a folder here or on an SSH server): **▶ Run** runs the file, the bug debugs it, and **▾** has the rest: the test at the cursor, the file's tests, running them again, debugging a test, **The project's tasks…**, the Tests and Debug panels, and how files of this type run (Settings). In a test file, **▶** runs its tests and the bug debugs the test at the cursor. For an HTML page, **▶ Run** opens it in your browser (**▾**: **Open as a file (file://)**); for a stylesheet with an `index.html` in its folder or above, it opens that page; a script's **▾** adds **Open index.html in the browser**. While a debug run goes on, the group holds the debugger's controls (**Continue** or **Pause**, **Step over**, **Into**, **Out**, **Restart**, **Stop**). Each button's tip shows its keys as they are now (also when changed in Settings → Keys). Files that cannot be run, debugged or tested have no group. When the file bar is narrow (a panel open beside it), its buttons show their icons alone.
- **`file:line` opens the file there**: in a terminal, the places programs print (`src/app.js:12:5`, `File "main.py", line 7`, `Foo.cs:line 42`, `a.ts(12,5)`) are links; click one. In the text (a log, a pasted stack trace), `Ctrl+click` one. Relative paths start from the folder the terminal is in now (after a `cd`), or the file's. A file outside the folders you opened in Folders is asked about first, as a path in a terminal is (below).
- **Paths in a terminal open with `Ctrl+click`** (Mac `Cmd+click`; a tap on a phone): `D:\work\reports\out.txt`, `\\nas\share\x`, `/var/log/app.log`, `~/notes.md`, a path in quotes with spaces (`"D:\my work\out file.txt"`), one that starts with a variable the terminal set (`"$n\out.txt"`, below) or the system's (`%USERPROFILE%\x`, `$HOME/x`), and names that look like files (`out.txt`, `src/app.js`, from the folder the terminal is in). The pointer over one underlines it and says **Ctrl+click to open** (a plain click is a click into the terminal, so a prompt's folder never opens by itself). A file opens in a tab, a folder shows in Folders, and **its folder shows in Folders too**, beside the folders shown, with the file picked (a folder shown already, or one holding it, is just revealed: nothing is replaced). Where it is:
  - in a terminal on a server (SSH, a container, WSL), on that server (connected first, as you clicked);
  - in a terminal on this computer that is running `ssh` (or `mosh`), what that login prints is the server's: `/…` and `~/…` open on the server you saved in Tinta that the login reaches (its host, user and port, or the host's entry in `~/.ssh/config`). None saved: the message offers **Save as a server connection…**, and once saved it opens there. Windows paths it prints stay this computer's, and after the login ends, paths are this computer's again;
  - otherwise on this computer. One Tinta does not open yet is asked about first, in a window naming it and its folder (*Open out.txt and its folder D:\work\reports\2026-11 in Tinta?*); **Open it** lets Tinta open the files in that folder, as with a folder you pick. A path that is not there says **Not found** when you click it.
  Turn off **Settings → Editor → A path clicked in a terminal shows its folder in Folders** to open only the file.
- **Variables the terminal set are known**: after `$n = 'D:\work\reports\2026-11'` in PowerShell (or `n=/srv/reports` in bash or zsh, `set n /srv/reports` in fish), `$n\out.txt` in a terminal is a link, and `Ctrl+P` understands `$n\out.txt` too: its first row says **$n · from the terminal “PowerShell · reports” → D:\work\reports\2026-11\out.txt**, `Tab` completes inside it and **did you mean** names the terminal's variables. Only variables a command line sets whose value is one path (`Join-Path` and `Get-Item` results too) are said, never anything else (a token, a password); Bash 4.4 or later, zsh, fish and PowerShell (with PSReadLine, as usual) say them, the Command Prompt cannot. The terminal typed in last comes first, then the others. A terminal in a **Terminals tab** remembers them when it comes back (its new shell does not have them: `Ctrl+P` says *(remembered)*).
- **When it fails**, ✦ in the terminal's bar asks the model about the error, and offers to fix the file it points to: see [Help with errors](#help-with-errors).
- **The file and the command line side by side**: the terminal's **⋯** → **Put it on the right of the file** (or **Terminal on the right of the file** in `Ctrl+Shift+P`) moves the panel beside the text; drag its left edge for its width (double-click: back to 40%), **⋯** → **Put it under the file** takes it back. On windows narrower than 900 pixels it stays under the file.
- **Send the line to the terminal** (`Ctrl+Shift+Enter`, Mac `Cmd+Shift+Enter`, or right-click → **Run this line in the terminal**): the selection, else the line the cursor is on, is typed into the terminal you typed in last and run, and the cursor goes on to the next line, so pressing it again runs the next command (runbooks and notes of commands). A prompt written before a command (`$ npm test`) is left out. In Markdown, on the fence line of a code block (` ```bash `) it runs the whole block, and on a line like ``Then `pip install x` `` only what is between the backquotes. With no terminal open, one opens in the file's folder.
- **A file floating on top** (tab menu or ⋯ → **Float on top of other windows**, or **Float this file** in `Ctrl+Shift+P`; the desktop app, and Chrome or Edge on a computer): the file in a small window that stays above every other window (Tinta's, another app's terminal, a remote desktop), to read and copy from while you type elsewhere. It follows the file as you edit it in Tinta and cannot be typed in. The line under the pointer has **Copy** (the line, a Markdown block on its fence line, or a line's `code`, without a `$` prompt; or the selection when it is on it) and **Run** (in Tinta's terminal); `Ctrl+F` finds, `Ctrl+C` with nothing selected copies the line. Its bar: smaller and larger text, wrapping, **the pin** (off: an ordinary window), and **Show it in Tinta** to edit it. It opens where you left it, at the size you left it; floating another file shows it in the same window. Files locked with a password do not float.

### HTML projects (desktop)

- **Run** (`F5`, or **▶ Run** in the file bar) on an `.html` file saves it and opens it in your browser from a small server on this computer (`http://127.0.0.1:…`), so the page loads as from a web server: its scripts and modules, `fetch()` of the files next to it, styles, pictures, fonts and links to the site's other pages. The page reloads by itself when a file it loaded changes (saved here or by another program), and as you type while its preview runs its scripts. **▾ → Open as a file (file://)** opens it the old way, with its own program (no server: scripts that fetch files may not work there).
- **A stylesheet**: when an `index.html` is in its folder or above (in the same project), **▶ Run** opens that page. **A script** runs with Node as before; **▾ → Open index.html in the browser** opens its page.
- **Run scripts** in the preview's bar (HTML): the preview loads the page the same way, its scripts on, in a frame of its own. What you type shows a moment later, without saving; another file of the site changing (a stylesheet, a script, data) loads it again. **Reload** loads it again by hand, **In the browser** opens it there. It is off at first and remembered for each file (also in the command palette: **Run the HTML preview's scripts**). Notes, tracker documents and files on servers run their scripts as one page (the files next to them do not load). Links to other sites open in your browser; the frame stays on the page.
- **What is served**: only files you could open in the editor (inside a folder you picked, or a file you opened), from the page's site: the nearest folder above it with `.git` or `package.json`, else the highest one with an `index.html`, never above the folder you picked. Hidden files (`.env`, `.git`) and folder listings are never served, and the server answers only this computer, at addresses with a secret part made each time the app starts. A file opened on its own (not inside a picked folder) is served without the files next to it: open its folder in Folders for those. A page with its scripts on runs as it would in a browser, apart from the editor: it cannot reach the editor or your other files.
- **Elsewhere**: the web app shows **Run scripts** greyed out (it needs the desktop app, which serves the page); the Android app does not have it yet.

### Running tests (desktop)

Open a test file from Folders (on this computer, or on an SSH server: it runs there) and:

- **The test at the cursor**: `Ctrl+F5` runs the test the cursor is in (or the suite, `describe` or class, when it is on its line); outside any test, the whole file.
- **The whole file**: `Ctrl+Shift+F5`.
- **▶ next to the line numbers**: each test and suite has one; click it to run that one (right-click it to debug it: see [Debugging](#debugging-desktop)). After a run it shows **✓** passed, **✗** failed or **–** skipped, and keeps that until the test runs again.
- **Failures at their lines**: the line where it failed (the assertion, found in the stack trace) is underlined like a problem, with the message; `F8` goes to it, and the Problems list has it (with a language server's own problems).
- **The Tests panel** opens when something failed (or **View → Tests Panel**): what ran, how many failed, passed and were skipped, each failure with its message, **line N** to go there, **Run it** (that test again) and **Explain** (the model explains the failure and how to fix it). **Run again** (↻, or **Run the Tests Again**) repeats the last run.
- **Which framework**: worked out from the file and the project above it: **Jest**, **Vitest**, **Mocha** or **node:test** for JavaScript and TypeScript (run with `npx`, or `pnpm exec`, `yarn`, `bunx` by the lock file), **pytest** (or **unittest** when the file uses only that; through `uv run`, `poetry run` or `pdm run` by the lock file), **go test**, **cargo test**, **PHPUnit** or **Pest** (`vendor/bin`), and **dotnet test** for C# (xUnit, NUnit, MSTest).
- The tests run in a terminal of their own (**Tests**), so you see everything they print; the editor reads the results from a report the framework writes (JUnit XML, Jest's JSON, TAP, .NET's TRX) or, for Mocha, unittest, Go and Rust, from what they print. Nothing is installed: the framework must already be in the project (`npm install`, `pip install pytest`, `composer install`…); if it is not, the panel says no results came back and the terminal shows why.

### Debugging (desktop)

Stop a program on a line and look inside it: **Python** (through **debugpy**) and **JavaScript and TypeScript** (through **js-debug**, VS Code's JavaScript debugger), for files you opened from Folders on this computer.

- **Breakpoints**: `F9` puts one on the cursor's line (again: removes it), or click left of a line number. A red dot marks it; it moves with its line as you edit, and stays from one run to the next (and when you close the file or the editor). **Right-click** the dot (or the empty space there) for its menu:
  - **Add a condition…**: stop only when an expression is true (`count > 3`).
  - **Stop only on a hit count…**: `3` (the third time), `>= 3`, `% 2`.
  - **Log a message instead…**: a *log point* (a diamond): it writes the message to the debug console and the program goes on; `{expressions}` in braces are filled in (`count is {count}`).
  - **Turn it off** (grey) and on again, **Remove it**, **Remove all breakpoints**.
- **Debug this file**: `Alt+F5` (or **View → Debug → Debug This File**). It saves the file, runs it under the debugger in its folder, and stops at the first breakpoint it reaches. The line it stopped on is marked (a yellow band and ➜), in its file, opened if it was not.
- **Debug the test at the cursor**: `Ctrl+Alt+F5`, or right-click the **▶** next to a test (see [Running tests](#running-tests-desktop)): **pytest** and **unittest** for Python, **node:test**, **Vitest** and **Jest** for JavaScript and TypeScript (outside any test: the whole file's tests). It runs from the project's folder, with the framework the project has.
- **While it runs** (the keys work wherever you are, except in the terminal):

  | Keys | |
  | --- | --- |
  | `F5` | Continue (to the next breakpoint, or the end) |
  | `F10` | Step over: the next line |
  | `F11` | Step into: into the function called on this line (while debugging, `F11` is not full screen: **View → Toggle Full Screen** still is) |
  | `Shift+F11` | Step out: back to the line that called this function |
  | `Shift+F5` | Stop (the program ends) |

  When nothing is being debugged, `F5` runs the file as before.
- **The Debug panel** (it opens when a run starts, or **View → Debug → Debug Panel**; the **Debug** item in the status bar while a run goes on): Continue or Pause, the steps, **Restart** and **Stop** at the top, then:
  - **Call stack**: each thread and where it is, the innermost call first. Click a frame to see its variables (and its line, in its file).
  - **Variables**: the frame's local variables are open; click ▸ to look into a list, an object or the globals (loaded as you open them; what you opened stays open at the next stop).
  - **Watch**: expressions you want to see at every stop (type one and press `Enter`; × removes it). They are kept for the next runs.
  - **Breakpoints**: every file's, with their conditions; untick to turn one off, click to go there, × removes it, **All off** / **Remove all**. **Stop on uncaught exceptions** (on unless you untick it: it stops where the program would have crashed, the error in the panel) and **Stop on every exception** (caught ones too).
  - **Debug console**: what the program writes (errors in red), and a field to evaluate an expression in the frame shown (`items[0]`, `len(names)`, `user.name`); `↑` / `↓` bring back the earlier ones.
- **Setting it up**: the first time, if the debugger is not installed, a dialog says what to install and types the command into a terminal for you to run (nothing is downloaded behind your back):
  - **Python**: debugpy, installed into the project's Python (its `.venv` or `venv` next to the file or above it, up to the folder you opened; else `python3` / `python`): `python -m pip install debugpy`. If pip refuses (an “externally managed” Python, as on Ubuntu and Debian), make a virtual environment in the project first: `python3 -m venv .venv`, then `.venv/bin/python -m pip install debugpy`.
  - **JavaScript and TypeScript**: js-debug's server, downloaded from its GitHub release into the editor's own folder (`debuggers` next to its settings) with `curl` and `tar` (Windows 10 and later have both). The programs run on your own **Node.js** (nodejs.org). TypeScript files run through the project's **tsx** when it has one, else Node's own (Node 23.6 or later runs `.ts` files as they are).
- Programs run in the debug console, not in a terminal: what they print shows there; a program that waits for typed input cannot get it there (run it with `F5` in a terminal instead).

### Settings per project (desktop)

A `.tracker-editor.json` file in a project's folder gives that project's files settings of their own, kept with the project (commit it, and the project brings them wherever it is opened in Tinta).

- **Open it, or make one**: the command **This project's settings** (`Ctrl+Shift+P`), **This project's settings…** in the Run group's **▾**, or **Settings → Editor → This project**. It opens the nearest one above the open file, or makes one where the project starts (its Git repository's top, else the folder with its `package.json`, `pyproject.toml`…) with every setting written out and commented: take out the `//` before what you need. It is JSON with comments and trailing commas.
- **Which one counts**: the nearest from the open file's folder up to the folder you opened in Folders (or a Git repository's top, or 6 folders up). One in a folder inside the project counts for that folder's files instead; the two are not merged. On an SSH server, the project's own file there.
- **What it can say**:

  ```jsonc
  {
    "run": { ".py": "python -m app", ".js": "node --inspect {file}" },
    "tasks": [{ "name": "serve", "command": "npm run dev", "cwd": "web" }],
    "env": { "DEBUG": "1" },
    "languages": { "python": { "server": "basedpyright" }, "yaml": { "off": true } },
    "formatter": "builtin",
    "tests": "vitest"
  }
  ```

  - `run`: what `F5` runs for each type, over **Settings → Editor → Run commands** (`{file}`, `{name}` and `{dir}` as there; `""` turns a type off). The Run group's **▶** follows it.
  - `tasks`: added to **Tasks** (`Ctrl+Shift+B`) under **This project's settings**: a name, the command as you would type it, and a folder inside the project to run it in (`cwd`, optional).
  - `env`: variables set in the terminal before what `F5`, the tests and the tasks run there (`export` in bash and zsh, `$env:` in PowerShell, `set` in the Command Prompt), where you see them; they stay set in that terminal. Values are taken as written: no `$VARIABLES` inside.
  - `languages`: by language server (`typescript`, `python`, `go`, `rust`, `c`, `java`, `csharp`, `json`, `css`, `html`, `yaml`, `bash`): `"off": true`, `"server"` (TypeScript's `tsc` or `tls`, Python's `pyright` or `basedpyright`) and `"formatter"`. It can turn a server off or pick one of the two; it never names a program, and never turns on one you turned off in Settings.
  - `formatter`: `"server"` (the language server first) or `"builtin"` (Prettier and the editor's own), for **Format document**.
  - `tests`: the test framework when the one found is not right: `vitest`, `jest`, `mocha`, `node`, `pytest`, `unittest`, `phpunit` or `pest`.
  - Anything else is left out, and so is a value that does not check out; **Settings → Editor → This project** lists what and why.
- **Trust**: run commands, tasks and variables change what runs, so they count only once you trust the file. The first time you run something they would change (`F5`, a task, the tests), a dialog names the project's folder and shows each command and variable: **Allow it** or **Don't allow**. The answer is kept for the file as it is: when it changes (saved here, or by a `git pull`), you are asked again. Until you allow it they are left out (a message says so, with **Trust…**), and the rest of its settings still count. **Trust…** in **Settings → Editor → This project** or in the Tasks list asks again; **Stop trusting** takes it back. Nothing in the file runs by itself: only what you run.
- **Project** (⚙) in the status bar shows when the open file's project has one, marked while it waits for your trust; click it to open the file.

### Dockerize a project (desktop)

Make a project run in **Docker**, the easiest way to install it on another computer or a server: right-click a project's folder in Folders (or its header, or the empty space in it) → **Dockerize this project…**; or the Run group's **▾** → **Dockerize this project…**; or the command **Dockerize this project** (the open file's project, else the folder in Folders). Folders offers it where the folder has a project's own file: `package.json`, `requirements.txt` or `pyproject.toml`, `composer.json`, a `.csproj`, `go.mod`, `pom.xml` or `build.gradle`, `Cargo.toml`, `index.html`.

- **What kind of project** it is, worked out from its files and said at the top: **Node.js** (an Express, Fastify, Next.js, Nuxt, NestJS… server, or a Vite, React, Angular, Vue… front end built and then served by nginx; npm, pnpm, Yarn or Bun by the lock file; the version from `.nvmrc`, `engines` or Volta, else the current long-term one), **Python** (FastAPI, Flask, Django, Streamlit…, installed with uv, Poetry, pipenv or pip; gunicorn or uvicorn added when the project lacks them), **PHP** (Composer, Laravel and Symfony, served by Apache), **.NET** (ASP.NET Core and other apps), **Go**, **Java** (Maven or Gradle, Spring Boot), **Rust**, or a **static website** (nginx). A kind it does not know is said so; with a model, the model can write the files instead.
- **Docker here**: whether Docker is installed and running, and why not (Docker Desktop not started, your user not allowed to use it). The files are written either way: start Docker, then **Check again**.
- **The details**, which you can change: the image's name, the language's version, the port on this computer and the one the app listens on (found in the code, or the usual one; empty for a program that serves nothing), the start command, the folder a front end's build writes to. Folders like `data/` and `uploads/` are kept in **volumes** (what the app writes there survives updates; untick one to leave it out), and with a `.env.example` the container reads your `.env` when it starts (`.env` never goes into the image).
- **Where the files go**: the project's folder (the usual place), or a `docker` folder.
- **The files**, each with its state (**new**, **the same as yours**, **yours differs**); click one to see its text, or how yours differs, line by line. A file that is there already is **kept** unless you choose **Replace** for it.
  - `Dockerfile`: how the image is built, in stages (the build, then a small image with only what runs), from images pinned to a version, and run as an unprivileged user.
  - `docker-compose.yml`: one service, with its port, `restart: unless-stopped` (it starts again after a restart), and volumes and `.env` only when needed.
  - `.dockerignore`: what stays out of the image (`.git`, `node_modules`, `.env`, caches).
  - `DOCKER.md`: installing Docker on Windows, Mac and Linux, starting the app, the everyday commands (logs, stop, update), what Docker needs turned on, and what to do when something goes wrong. **Check these** lists what to look at in your project (a server listening on `localhost` only, a database file in the top folder…).
- **Make it installable offline too**, for a server without internet: `docker/offline/` gets a `compose.yml` that runs the image without building anything, `install.sh` (Linux, Mac), `install.ps1` (Windows) and a `README.txt`. **Built for**: most servers (amd64, the usual), ARM servers (arm64: a Raspberry Pi, AWS Graviton), or this computer's kind of processor.
- **Create** writes them. Then:
  - **Run it now** types `docker compose up -d --build` into a terminal of its own and runs it; open the address it gives (`http://localhost:3000`). The first build downloads what it needs and takes a few minutes. Once it runs, **File → Open a Docker Container…** opens its files and a terminal inside it ([Docker containers and WSL distributions](#docker-containers-and-wsl-distributions-desktop)).
  - **Build the offline package** builds the image and saves it into `docker/offline` (`name.tar.gz`, or `name.tar` from PowerShell). Copy that whole folder to the server and run `sh install.sh` there (Windows: `powershell -ExecutionPolicy Bypass -File install.ps1`): it loads the image and starts it.
  - **Open DOCKER.md**, and **Review with the model** (with a model set up: it checks the files against the project, and each fix waits for your Apply).
- Nothing runs behind your back: the commands are typed into a terminal, where you see them. Dockerize works for folders on this computer (not on servers, not in the Android app).

### Terminal tabs: names, order, two side by side (desktop)

Each terminal is a tab in the panel. With a few open (a server, this computer, a build running), these keep them apart:

- **Rename**: double-click a tab (or right-click it → **Rename…**, or the command **Rename the terminal** for the one in use). Type the name and press `Enter`; `Escape` keeps the old one. An empty name goes back to the usual one (**This computer · folder**, or the server's name). Hover a renamed tab to see where it is.
- **Reorder**: drag a tab along the others; a line shows where it goes. Right-click → **Move left** / **Move right** does the same.
- **Two side by side**: drag a tab onto the left or right half of the panel (the two halves light up while you hold it there), or right-click it → **Show on the left** / **Show on the right**, or the panel's **Two side by side** button (the one in use and the next one), or the command **Two terminals side by side**, which with only one terminal opens a second one in the same place. Each side has its name on top, and its tab a ◧ or ◨.
  - Click into a side to type there; that one is in use (its name is underlined). Clicking a tab that is not showing puts it on the side in use.
  - Drag the line between them to give one side more room (double-click it: halves again). The width is remembered.
  - Drag a side's name onto the other side to swap them, or onto the tabs to show that one alone. **Show only this one** (⛶ on a side's name), the panel's **One terminal again** button and the command do the same.
  - Closing a terminal on a side puts the next one there; with no other left, the panel shows one again.
- Phones and narrow windows show one terminal at a time.

### Terminals on a phone (touch screens)

Terminals in the Android app and on touch screens work like a terminal app made for a phone:

- **Scroll with a finger**: drag up or down to go through the output. A quick flick keeps scrolling and slows down. In a program that uses the whole screen (`less`, `man`, `vim`), the finger sends the arrows; in one that uses the mouse (`htop`, tmux), the wheel.
- **Text size**: spread or pinch two fingers on the terminal. It also has its own **Aa** in a Terminals tab's status bar, **Ctrl+=** / **Ctrl+-** / **Ctrl+0** in a terminal on a computer, and **Settings → Editor → Terminal text size**. It is the terminals' size, apart from the editor's.
- **Select and copy**: press and hold on a word to select it, and keep the finger down to select more. The keys row then shows **Copy**, **Paste**, **Select all**, **Save as a command** and **Done**.
- **The keys row** takes the status bar's place while a terminal is in use (a Terminals tab, or a terminal with the keyboard): **Esc**, **Tab**, **Ctrl** and **Alt** (tap one, then a key or a letter on the keyboard: **Ctrl**, then **c** stops a program), the arrows (hold one to repeat it), **^C**, **Home**, **End**, **PgUp**, **PgDn**, **^D** and **^Z**. The left button switches to symbols a phone's keyboard hides (`` | / \ - _ ~ ` $ & * > < ; : `` and more). **⋯** has **Paste**, **Copy**, **Select all**, **Commands**, **Clear**, **F1–F12**, **A−** / **A+**, **Keyboard** (shows or hides it) and **Server…**.
- **Saved commands**: **⋯** → **Commands** types a command you saved, with **Enter** after it if you ticked that. **Save a command…** there (or **Saved terminal commands…** in the command palette, or Settings → Editor) keeps a name, the command (several lines too) and whether Enter goes after it. They are kept on this device.
- **One terminal at a time**: on a phone, the terminal panel does not show under a Terminals tab. Use the tab's own **+** for another terminal.
- Turn the keys row off in **Settings → Editor → Keys row for terminals on touch screens**.

### Linux in a terminal: Python, pip, git… (the Android app, Windows)

The phone's own shell has few programs. **Linux** gives the Android app a Linux system of its own, Alpine Linux, with its package manager `apk` to add what you need, as Acode and Termux do:

- **Install it**: the terminal's **+** → **Linux (Alpine)…**, **Linux terminal** in the command palette, or **Settings → Editor → Linux on this phone**. It downloads about 4 MB from alpinelinux.org, checked against the copy Tinta expects before anything is used, and takes about 9 MB in the app. Then a Linux terminal opens.
- **Add programs** with `apk`: `apk add python3 py3-pip git` (Python with pip is about 60 MB more), `apk add nodejs npm`, `apk search <word>` finds more. Install Python packages in a venv: `python3 -m venv ~/hf && . ~/hf/bin/activate && pip install huggingface_hub`, then `hf download <model>` (or `python -c "from huggingface_hub import snapshot_download; snapshot_download('…')"`).
- **Your phone's files** are in `/sdcard` (and `/storage`), as in Folders; a Linux terminal opened from a folder there starts in it. Linux's own files (`/root`, what `apk` installs) stay in the app.
- **New Linux terminals**: once installed, **Alpine Linux** is one of the shells in the terminal's **+**; **Settings → Editor → Shell for new terminals** can make it the usual one.
- **What it is**: Alpine's programs run through PRoot, which shows them their own system and a root user without the phone's root: nothing outside the app changes, and `root` there cannot do more than the app can. Programs that need the kernel's own features (Docker, mounting disks, low ports below 1024) do not work. Alpine uses musl rather than glibc: most pip packages have wheels for it, a few large ones (PyTorch) do not.
- **Remove it**: **Settings → Editor → Linux on this phone → Remove…** takes it and everything installed in it away (your phone's files stay).

**On a computer**: **Linux terminal** in the command palette opens a WSL distribution's terminal on Windows (and offers to install WSL, `wsl --install -d Debian`, when there is none; Windows asks for permission and may want a restart), and this computer's own terminal on Linux. macOS runs Python, pip and most Linux tools itself (with Homebrew for more); for a whole Linux system there, use Docker Desktop or OrbStack and **File → Open a Docker container**.

### Bringing terminals back: hidden, closed, after a restart (desktop and the Android app)

Hiding the panel (`` Ctrl+` `` or ⌄) never ends a shell, and terminals you close or lose to a restart can be opened again where they were:

- **Hidden**: while terminals run with the panel hidden, the status bar's **Terminal** shows how many (**Terminal 2**); click it to bring them back as they were. With no file open, the welcome screen says so too: **Show the terminal (2 running)**. Without any running, the status bar's **Terminal** opens one in the open file's folder, and the welcome screen has **Open a terminal**.
- **The last session**: the terminals open when the app last closed (or reloaded), or the ones you just closed, each in the folder it was in last (after a `cd` too), with its shell and its name. **Reopen the last session** opens them all again: on the welcome screen when no file is open, in the empty terminal panel, in the panel's **+** menu, and the command **Reopen the last terminal session**. Ones open already are not opened twice.
- **Recent**: the terminals you opened lately (on this computer, on servers, in containers) are listed under **Recent** in those same places; a click opens that one again. A server connects as it does for its files.
- Terminals made for running a file, tests or a task are not kept. This list is kept on this device only.
- **On SSH servers, the terminal itself keeps running** when the server has `tmux`: each terminal of your own runs in a tmux session there (its tab says **Kept on the server (tmux)** when you hover it). If the connection drops, the terminal says so; press `Enter` to take it up again, its output and what was running in it included. After a restart, **Reopen the last session** (or **Recent**) takes up the same one. **×** on its tab ends it on the server too; closing the app or hiding the panel does not. Scroll its history with the mouse wheel (`Shift`+drag selects text). Without tmux on the server, it is the usual shell. Settings → Editor → **Keep terminals on SSH servers running (tmux)** turns it off. Sessions you never reopen stay on the server until you end them there (`tmux ls`, `tmux kill-session -t te-…`).

### Terminals tabs: full-size terminals that come back as they were (desktop and the Android app)

A **Terminals tab** is a tab of its own in the tab bar holding one or more terminals, full size, apart from the file that is open: the servers you are signed in to, a build, a log. It works like the panel (tabs to rename, reorder and show [two side by side](#terminal-tabs-names-order-two-side-by-side-desktop)), and it is a **session**: when the app starts again (or the window reloads), every Terminals tab still open comes back as it was.

- **Open one**: `` Ctrl+Shift+` `` (in a Terminals tab: one more terminal there, where the one in use is; elsewhere: the Terminals tab you used last, or a new one), the panel's **+** or **⋯** → **Open a Terminals tab**, the welcome screen's **Terminals tab**, a right-click on the status bar's **Terminal**, **View → Terminals Tab**, or the command **New Terminals tab**. Several can be open; each has a name (its tab's), shown at the start of its strip: double-click it, or **⋯ → Rename the session…**.
- **Move a terminal** between the panel and a Terminals tab without stopping it: right-click its tab → **Move to a Terminals tab** / **Move to “name”** / **Move to the panel**, drag its tab from one strip onto the other, or the command **Move the terminal to a Terminals tab (or back to the panel)**. **⋯ → Move them all to the panel** empties a Terminals tab.
- **Keys** go to the shell, as in the panel; `Ctrl+Tab` / `Ctrl+Shift+Tab` (the next and previous tab), `` Ctrl+Shift+` ``, `` Ctrl+` `` (the panel, under the Terminals tab) and the command palette still work from a terminal.
- **What comes back**: each terminal where it was (this computer with its shell, a server, a Docker container or a WSL distribution), in the folder it was in last (after a `cd` too), with its name, its place in the strip and the split. On this computer the shell starts again with its **last output above it** (up to 1,000 lines, colors too) and a line **— Restored 14:32 —**; on SSH servers kept in tmux (above) it is the **same** terminal, still running, and tmux draws it. Settings → Editor → **Keep what Terminals tabs show** turns keeping the output off (and forgets what was kept). The output stays on this device only, never synced.
- **Logins you typed** (`ssh ana@192.0.2.181`, `ssh -p 2222 web-1`, `mosh`, `et`, `telnet`): a terminal that was running one when the app went away comes back with a bar **Was running ssh ana@192.0.2.181**: **Run it again** types it into the new shell (the server asks your password again: passwords are never kept, only the line you typed). **⋯ → Run those again by itself when this tab opens** does it for every such terminal of that tab. Only those logins are ever run by themselves; a command run there (`ssh web-1 tmux attach`) is offered, never run by itself, and nothing else is offered at all. This works with bash (4.4 or later: not the bash 3.2 that comes with macOS, whose usual shell is zsh), zsh, fish and PowerShell (with PSReadLine) on this computer; cmd cannot say what it runs.
- **Save as a server connection…** on that bar makes the login one of your servers (its host, user and port filled in; a host of `~/.ssh/config` is set up from there, with its key and jump host): its files show in Folders, and its terminals are kept in tmux there, so they come back still running.
- **Saved sessions**: **⋯ → Save this session as…** (or ☆ **Save…**, or the tab's right-click) keeps the tab's terminals by name: their places, folders, shells, names, layout and logins, not their output. Open one again from the **+** menus, the panel's **⋯**, the welcome screen (**Saved sessions**), a right-click on the status bar's **Terminal**, or the command **Open a saved terminal session**: it opens a Terminals tab with those terminals (logins offered again, or run by themselves when it was saved so). **Saved sessions…** renames and removes them.
- **Closing** a Terminals tab ends its terminals (it asks first while some run; on servers their tmux sessions end too). `Ctrl+Shift+T` opens it again as after a restart. Closing a terminal's own tab (×) ends that one.
- Phones and narrow windows show one terminal at a time; the strip scrolls sideways.

### Folders: a file explorer

The sidebar has two views on the desktop: **My files** (synced) and **Folders** (on this computer). **View → Folders** (`Ctrl+Shift+E`) shows it; **File → Open Folder…** or the welcome screen's **Open a folder** adds one. Pick a folder in the system dialog (the buttons start it in Documents, Desktop or Downloads). The editor can only reach what is inside the folders you picked.

| To | Do |
| --- | --- |
| Select | Click; `Ctrl`+click to add; `Shift`+click for a range; `Ctrl+A` for all; arrow keys (`Shift` to extend); or type the start of a name. The bottom line counts what is selected. |
| Open | Double-click or `Enter`. A folder opens in the view (`Backspace`, `Alt+↑` or ↑ goes up; click any part of the path at the top to jump there). A text file opens **in place** like `Ctrl+O` (not synced, `Ctrl+S` saves, Follow works). **Pictures show large here** (as with `Space`; `Enter` there opens them with their program). **Documents** (PDFs, e-books, Word, OpenDocument, RTF, spreadsheets, presentations) **open in a tab, shown as they look** (see [Documents](#documents-pdfs-e-books-word-and-more)). To open pictures and documents with their program straight away, choose that in **Settings → Desktop → Folders**. Other formats open **with their own program**. |
| Make | **New file**, **New folder** (`Ctrl+Shift+N`): type the name in the list, `Enter`. |
| Rename | `F2`, type, `Enter` (`Escape` cancels). |
| Copy, move | `Ctrl+C` / `Ctrl+X`, then pick the folder it goes into and `Ctrl+V` (with one folder picked, what you paste goes **into it**; with a file picked, into that file's folder; **Paste into this folder** on a folder does the same). **Duplicate** makes "name - Copy". Or drag onto a folder or onto part of the path at the top: moves, with `Ctrl` copies; the folder under the pointer says **Move into it** or **Copy into it** (on Windows and Linux the pointer itself may show a +: it still moves). Dropped on a file inside an opened folder, it goes into that folder (the folder is outlined). |
| Already there | When a name is already in the folder it goes to, you are asked once for all of them: **Replace** (the old ones go to the Recycle Bin; on a server they are deleted, and a folder there is never replaced: both are kept), **Keep both** (the new ones get " (2)"), **Skip**, and for a folder that is there already **Merge** (the main answer then): what the folder coming in holds goes into the one there, folder by folder, so only the files that are new are added and everything else there stays. **Files with the same name inside** says what happens to those: **Replace them** (the old ones to the Recycle Bin; on a server deleted), **Keep the ones there**, or **Keep both**. Merging works here, on servers and between them (copied in the background, see Transfers); a merged move takes the folders it emptied away. Each name says whether it is the same as the one coming in, and a different text file shows its changed lines. |
| Long lists | While you drag, bands at the top and bottom of the list say **Scroll up** / **Scroll down**: hold the pointer there and the list scrolls, faster nearer the edge. Hold a drag over a closed folder for a moment and it opens in place, so you can drop deeper. |
| With your file explorer | Files you copy (`Ctrl+C`) or cut (`Ctrl+X`) here can be pasted in Explorer, Finder or your Linux file manager (cut moves them there). Copy files in Explorer or Finder, then `Ctrl+V` here: they are copied in. Drop files from another app: copied in. Drop a tab on a folder: a copy of it is saved there. Text copied anywhere and pasted becomes a new file (name it first). |
| Delete | `Del` or the bin button: after asking, to the Recycle Bin (macOS: the Trash), where you can restore it. |
| Undo | Rename, move, copy and paste show **Undo** in their message. |
| Going up | Up (`Backspace`, `Alt+↑`, the ↑ button, a header's **Up one folder**, or a part of the path at the top) goes past the folder you picked, up to the top of its drive (`C:\`, a network share, the phone's storage; `/` on a Mac or Linux, where a folder in your home folder's path starts at `~`). The parts of the path above what you picked are dotted. A folder you never picked is asked about first, in a window of your system: **Go up** (it is picked from then on), **Allow all of F:\\** (the whole drive, or your home folder, so going up there never asks again) or **Cancel**. On a server you can always go up to `/`. |
| Your folders (⋯) | **⋯** next to the folder's name lists everything you can open, under a field to find one by typing (`Enter` opens the first that fits, `↓` `↑` go through all of them): **Shown now** (the folders in the tree), **Favorites**, **This computer** (the folders you picked, by drive: C:, E:, F:… each in its own color, or your home folder and others on a Mac or Linux; folders inside others are under them, and a folder that holds several, such as *_worktrees*, is one line over them), **Servers and places** (each with its kind, address and connection dot, and the folders you used there), **Recent** and **Saved comparisons** (folder comparisons and two panes, by both sides' names), then the rest of the menu. Each folder has the color of its header in the tree and of its tabs. **Where it opens**: a folder on the same drive (or server) as the one you work in takes its place; one on another drive, a server or a container opens **beside** the folders shown, so you can open several next to each other; one shown already is just worked in. The row says which when you point at it. `Ctrl`+click (or the ⫼ on the row, `Ctrl+Enter`) always opens it beside, `Shift`+click (`Shift+Enter`) always in place. Wherever it opens, **the list scrolls to it**: its header comes to the top with its files under it, it is the folder you work in, and the keys are in it (`↓` goes to its first file), however many folders are shown above it. The same happens for a favorite, a recent folder, a folder path typed in `Ctrl+P` and **Show its folder in Folders**. ☆ makes it a favorite; × (or `Del`) forgets a folder you picked (nothing is deleted: it is no longer opened here until you pick it again), takes a recent one off the list, or closes a shown one. |
| Side by side | Several folders at once, each a root of the tree. The **⫼** button in the folder's bar (also ⋯ → **Folders side by side…**, **File → Folders Side by Side…**) has two parts. **1 Shown side by side**: the folders shown, in order, each edged in its color: drag them (or ↑ ↓) into the order you want, the bent arrow shows the folder above one instead, × takes one out. **2 Add a folder**: the same lists as ⋯ (with a field to find one): favorites, this computer by drive, recent folders, and each server or place as a card with its address and state, its start folder (it connects first: *Connects when added*), the folders used there and its own **Path on this server…** field (its folders are suggested as you type; `~` and `$HOME` are its home folder), and **Pick a folder…**. Each row is one button with its ＋ at the right; the ones shown already say **Added**. Click several to add them all at once; **Show** puts them in the tree. Right-clicking a folder offers **Open beside** too. **Drag a header** above or below another to change the order in the tree. Each one has a header in the color of where it is (amber: this computer, pink: a server, with its connection dot) that stays at the top while you scroll through it; the one you are working in is stronger, and the path above and the toolbar are its own. Click a header's arrow to **collapse** it to one line, click the header to open it and work there; right-click it for **Show only this one** (the others collapse), **Expand all**, **Collapse all**, **Up one folder**, **New file here**, **Paste here**, **Move up/down** and **Close here**. The × on a header closes it in the view (nothing is deleted). Drag, cut, copy and paste between them as between any folders (to and from servers in the background). The filter looks in all of them. They are remembered, collapsed or not. |
| Tree | The chevron next to a folder opens it in place, with what is inside under it (`→` opens, `←` closes or goes to the folder above). Select, copy and move across the folders you opened. **New file**, **Paste**, **Duplicate**, **Compress** and **Text from the image** work in the folder of what you picked: an opened folder that is picked, or the folder something picked is in, not the top of the tree. |
| Filter | The field under the path: what matches shows as you type, here and **in the folders inside, closed ones too** (on servers as well), under its folders opened for it; the line under the field says how many were found inside. `*.yml` or `test?.js` work as patterns. `.git` and `node_modules` are skipped; hidden files only when shown. |
| Details | The columns button (right of the toolbar): **Name**, **Size** and **Modified** in columns (**Permissions** on servers when shown). Click a header to sort by it, click again to turn the order around. Folders stay first. |
| Favorites | ☆ in the folder's bar adds it to the favorites (or right-click a folder → **Add to favorites**, or ☆ in the ⋯ list); they show under its name, one click away, and open in place or beside as in the ⋯ list (`Ctrl`+click: beside, `Shift`+click: in place). Drop files on one to move them there. Right-click one to remove it. |
| Recent | 🕘 in the folder's bar: the folders you visited last (in place or beside, as in the ⋯ list). |
| Preview | The eye button: the file you pick shows under the list: pictures, documents (PDFs, e-books, Word…), Markdown, HTML, CSV and JSON as they look, the start of any other text file; other formats say what they are, with **Open with its program**. Drag the top edge of the preview to make it taller. On a phone, while the preview shows, a tap on a file shows it there; tap it again to open it (folders open with one tap). For a picture, the scan button in the preview's bar reads its text (**Text from the image**). Pictures and SVGs zoom here: `Ctrl+wheel`, a double-click, or the bar at their bottom right (see **Zooming into a picture** in 4). |
| View large | `Space` (or right-click → **View it large**, or ⛶ in the preview): the file over the whole window (the whole screen on a phone), like Quick Look. `←` / `→` go through the folder's files, `Enter` opens it (a document in its tab, a picture with its program), `Space` or `Escape` closes it. A picture (or an SVG) zooms: `+` / `-`, `0` fits, `1` is 100%, `Ctrl+wheel` or a pinch where you point, a double-click, drag to move around. For a picture, the scan button reads its text (**Text from the image**). |
| Already there | When names you paste, drop or move are already in that folder, it asks once for all of them: **Replace** (the old ones go to the Recycle Bin; on a server they are deleted), **Keep both** (the new ones get " (2)") or **Skip** (those are left out). **Cancel** does nothing. Each name says whether the one there holds **the same** as the one coming in, byte for byte, or is **different** (with both sizes). When they are all the same, **Skip** is the first button: replacing would change nothing. For a text file that differs, **Show the differences** shows the lines that differ: − the one there, + the one coming in, with a few lines around each change. A single file that differs shows them at once. **Compare in a tab** opens the two side by side, to copy changes across or edit either one; nothing is copied or moved, so paste again when you are done. Moving something into the folder it is already in says so. |
| Menus | Right-click a file, a folder, a header or the empty space. What you use most is at the top: open, cut, copy, paste, rename, delete, new. The rest is grouped: **New ▸**, **Archive ▸**, **Compare ▸**, **Git ▸**, **Terminal ▸**, **Tools ▸** (line endings, Dockerize…), **More ▸**, and on a header **Folders shown ▸** and **Its tabs ▸**. A group opens beside its row when you point at it, click it, or press `→` / `Enter`; `←` or `Escape` closes it. On a phone or a narrow window it opens in the menu's place, with **Back**. The same goes for a tab's menu (right-click a tab) and the file bar's **⋯** (**Text tools ▸**, **Macro ▸**, **Text from ▸**, **Copy and send ▸**, **Protect and file ▸**). In a long menu with a filter field, typing finds items inside the groups too. |
| Compare | Select two text files, right-click → **Compare the two**: side by side in a comparison tab. Two folders: right-click one → **Compare with another folder…** (see [Compare two folders](#compare-two-folders-desktop-android-app)). |
| Two panes | Right-click a folder → **Open in two panes…**: it and another folder (here or on a server) as two lists in a tab, to copy (`F5`) and move (`F6`) files between them (see [Two panes](#two-panes-two-folders-side-by-side-desktop)). |
| Archives | Right-click an archive (zip, 7z, rar, tar, tar.gz…) → **Extract here**, **Extract to “name/”** or **Extract…**; right-click files and folders → **Compress to name.zip** or **Compress…** (zip, 7z, tar…, with a password, volumes, folders left out). `Space` or the preview shows what one holds without extracting it. See [Archives](#archives-zip-7z-rar-tar-and-more-desktop-android-app). On this computer (and the phone) only, not on servers. |
| Pictures | Right-click → **Text from the image…** reads the text on this computer; **Save as photo.txt here** keeps it next to the picture (or insert it, copy it, or make a synced file). |
| Find text | `Ctrl+Shift+F` in the list (or 🔍, or right-click a folder → **Find in this folder…**): type, `Enter`. It looks in the folder and the folders inside it; **Files** narrows it (`*.log, !debug*`), **Hidden** includes dot files. Click a line to open the file there. **Stop** stops a long one. `.git`, `node_modules`, non-text and very large files are skipped. |
| Replace in files | In Find in this folder, the arrow at the left of the field shows **Replace with**: each line found shows what it becomes (old struck out, new in green). Untick the files to leave alone, then **Replace in N files** (or `Enter`). With `.*` (a regular expression), `$1` puts back a group and `\n` a new line. The message has **Undo** (it puts back only files nobody changed since). Files open with unsaved edits are left out; open tabs show the new text. On servers too. |
| Git | In a folder that is a Git repository (on this computer, on an SSH server, in a Docker container or WSL), the branch shows next to the folder's name, and files show what changed since the last commit: **M** changed, **U** new, **A** added, **R** renamed, **C** in conflict; folders with changes inside have a dot. Hover the branch for how many files changed and what is to push or pull; click it for the folder's Git panel. A folder that is not in a repository: right-click → **Make it a Git repository…**. Right-click a changed file → **Compare with the last commit**, **Stage (Git)** or **Unstage (Git)**. It uses the `git` program installed where the folder is (on a server: the server's); the Git panel (`Ctrl+Shift+G`) commits, pulls, pushes, switches branches and stashes (see *Git* under Code tools). |
| Properties | `Alt+Enter` or right-click → **Properties**: where it is, size (**Count what is inside** for a folder), dates, owner, permissions. On Mac/Linux tick Read/Write/Run for Owner/Group/Others or type `644`, **Save permissions**; for a folder, **Also for everything inside**. On Windows: **Read-only**. |
| Terminal | Right-click a folder → **Open a terminal here** (a file: **Open a terminal in its folder**), near the top of the menu: a terminal in the panel under the editor, in that folder. **Open in the system’s terminal** opens your system's own (Windows Terminal or PowerShell, Terminal, …) there instead. |

- **Files in a Git repository**: lines changed since the last commit have a bar next to their number (green added, blue changed, a red mark where lines were removed), and the status bar shows the branch and how many lines changed (**main** **±3**): click the branch to switch branches or make one, and **±3** to compare with the last commit (also **Edit → Code → Compare with the Last Commit**). Click a line's mark to stage that change alone.
- **Open tabs follow**: rename or move a file (or its folder) and its tab follows, unsaved edits included. Deleting a file closes its tab, unless it has unsaved edits.
- **Programs are never started**: `.exe`, `.bat`, `.ps1`, `.lnk` and other programs, scripts and shortcuts don't open with a double-click (scripts open as text). Use **Show in the file explorer** for those.
- **Right-click** a file for **Open with its program**, **Copy path**, **Copy for Claude** (the paths, quoted as a terminal takes them), **Copy into my files** (a synced copy; the file on disk stays as it is) and **Show in the file explorer**. Right-click empty space for New, Paste, the order and hidden files.
- **⋯** next to the folder's name: your folders, servers and saved comparisons (see *Your folders* above), then add another folder, sort by name, date modified, size or type, show hidden files, or **Forget** the folder.
- **Remembered**: the width of the sidebar, list or details, the order, the favorites and recent folders, and whether the preview shows and how tall it is.
- The list follows changes made in other apps. The folders, where you were, the order and the open files are remembered.

### Archives: zip, 7z, rar, tar and more (desktop, Android app)

Folders opens, extracts and makes archives itself (7-Zip, built in): nothing to install. Folders on this computer (and the phone's) only, not on servers.

| To | Do |
| --- | --- |
| See what one holds | Pick it with the preview on (the eye button), or `Space` (right-click → **Show what’s inside**): its files and folders with their size, packed size and date, a 🔒 on encrypted ones, and a filter. Nothing is extracted. A 7z whose names are hidden asks for its password first. A file with another name (or none) that is an archive inside shows as one too. |
| Extract here | Right-click → **Extract here**: what it holds goes into its own folder. Names already there are asked about once, as when copying: **Replace** (the old ones go to the Recycle Bin; on a phone they are deleted), **Keep both** (" (2)") or **Skip**. |
| Extract to a folder | **Extract to “name/”**: a new folder beside it, named after the archive ("name (2)" when taken). Several archives picked: **Extract the N archives, each into its own folder**. |
| Extract… | Choose **Here** or **In a new folder** (and its name); it says how many files it holds and how big they are, and asks for the password when it has one (**It has a password…** shows the field anyway). Also in the command palette: **Extract the archive picked in Folders…**. |
| Passwords | An encrypted zip (AES or the old ZipCrypto), 7z (names hidden too) or rar asks for its password in a dialog; the eye shows what you typed. A wrong one says so and asks again. The password is used for that archive only: never saved, never written to a log. |
| Compress quickly | Right-click → **Compress to name.zip** (several: **Compress N items to a zip**, `Archive.zip`): a zip next to them, at the normal level. |
| Compress… | Right-click → **Compress…** (or the command palette's **Compress what is picked in Folders…**): **Name**; **Format**: zip (opens everywhere), 7z (smaller), tar, tar.gz, tar.xz, tar.bz2; **Level**: Store (none: fastest), Fastest, Normal, Maximum, Ultra (smallest, slowest); **Password** (zip and 7z: AES-256; a zip's password can have only plain letters, digits and the usual symbols, no accents: choose 7z for any password; with 7z, **Hide the file names too**; tar formats have no password); **Split into volumes** (100 MB, 700 MB, 4 GB, or your size: name.7z.001, .002…); **Leave out of the folders**: node_modules (and .venv), .git, build outputs (dist, build, target, out, .next, __pycache__…), system junk (.DS_Store, Thumbs.db, desktop.ini, __MACOSX, `._` files). What you picked yourself is never left out. Files already compressed (photos, videos, zips) are stored as they are where that is smaller. The new archive is picked when it is done (unless you picked something else meanwhile). |
| Progress, Stop | A message shows how far it is, with **Stop**: stopped, nothing is left behind (no half archive, no half-extracted files). **Undo** in the message when it is done removes what was made. |
| Volumes | Keep all the parts (`.001`, `.002`…) in one folder and extract the first one. |

Formats it **extracts**: zip (and jar, apk, war, xpi), 7z, rar (4 and 5), tar, tar.gz / tgz, tar.bz2 / tbz2, tar.xz / txz, gz, bz2, xz, zst, lzma, cab, iso, cpio, rpm, deb, wim, arj, lzh, and volumes of any of them (`.001`). It **makes** zip, 7z, tar, tar.gz, tar.xz and tar.bz2 (not rar: no free program can).

**Safe by design**: nothing ever lands outside the folder you extract to. Names that try (`../x`, `/etc/x`, `C:\x`, names with backslashes, names Windows cannot have on Windows) are left out; links in an archive are not made (they could point anywhere): the message says how many were left out. Everything is first extracted into a hidden folder next to it (`.name.part-…`), checked, then moved into place; if anything goes wrong (or you press Stop) that folder is removed. An archive that would expand to far more than its size (more than 200 times, at least 1 GB, at most 16 GB) or holds more than 100,000 files is refused (zip bombs). Links in folders you compress are left out too.

### Documents: PDFs, e-books, Word and more

PDFs, e-books (EPUB, FictionBook), Word and OpenDocument text (`.docx`, `.odt`), RTF, spreadsheets (`.xlsx`, `.ods`) and presentations (`.pptx`, `.odp`) open in a tab of their own, **shown as they look** and read-only: from Folders (a double-click, `Enter`, or a tap on a phone), from **Open with** in other apps on Android, with `Ctrl+O`, or on a server.

- **Full screen**: the ⛶ button in the document's bar shows only the document (on a phone the status and navigation bars hide too); `Escape`, Back or the button again leave it.
- **Listen** (`Alt+R`, or **Listen** in its bar): reads the document aloud from the top of the screen (from a PDF's page you are on), or only the paragraphs you selected. The sentence being read is highlighted in its paragraph and kept in view (a PDF: its page). Not for spreadsheets. In full screen the player shows at the bottom.
- **Bookmark**: the bookmark button keeps your place (a PDF's page; in an e-book, Word file or sheet, the paragraph at the top of the screen). The document then **opens there every time**, on any screen size, until you clear it: tap the filled bookmark for **Go to the bookmark**, **Move the bookmark here** or **Clear the bookmark**. One bookmark per file, kept on this device; it follows the file when you rename or move it in Folders.
- **PDFs**: the pages are drawn as you scroll. **−** and **+** zoom (so do `Ctrl`+wheel and two fingers on a touch screen), **Fit** fits the width, **3 / 20** is the page you are on and **Contents** lists its bookmarks. Select text on a page to copy it. A PDF with a password asks for it.
- **E-books** read as one page, chapter after chapter, in the editor's text size (`Ctrl+=` and `Ctrl+-`, **Aa** in the status bar, or a pinch). **Contents** goes to a chapter, and the links inside the book work. Books with DRM cannot be opened: only the app they were bought for can.
- **Word, OpenDocument and RTF**: headings, bold, italic, lists, tables (merged cells too), pictures, links and footnotes. Their fonts and page layout are left to the editor's look. **Contents** lists the headings.
- **Spreadsheets**: each sheet as a table with its column letters and row numbers (the first 2,000 rows and 80 columns). **Contents** goes to a sheet. Values show as they were saved; a formula saved without its value shows the formula.
- **Presentations**: each slide with its title, text, tables and pictures, then its speaker notes.
- **As text** (in the file bar) puts its text in the editor: select it, search it (`Ctrl+F`), copy it, read it aloud. **As it looks** goes back. Its text is also what Find in files, **Copy for Claude** and the model use.
- **Its program** (or ⋯ → **Open with its program**) opens it in the app made for it, for what this view leaves out. ⋯ → **Copy its text into my files** keeps its text as a note.
- Changed elsewhere, it is shown again; **Reload** reads it again. Nothing here changes the file.
- Not shown here: old `.doc`, `.xls` and `.ppt` files and Pages, Numbers and Keynote files (they open with their program). Pictures in Windows-only formats (EMF, WMF) show as **[picture]**.

### draw.io diagrams (desktop, web app)

Diagrams made with draw.io (diagrams.net) — files named `.drawio`, `.dio` or `.drawio.xml` — open **as diagrams**, in draw.io's own editor inside the tab: from Folders (a double-click or `Enter`), `Ctrl+O`, quick open, a server's folder, or **My files** and Rumbo documents with those names. Draw, move, connect, restyle and add shapes as in draw.io: the shape libraries on the left (**+ More Shapes** adds AWS, Azure, Google Cloud, Cisco, Kubernetes, network and many more; the search box finds shapes), the style panel on the right.

- **Saving**: every change makes the tab unsaved (its dot), as typing does; `Ctrl+S` (also with the diagram focused) or **Save** writes the `.drawio` file, in place, with its line endings. Closing the tab asks first. `Ctrl+Z` / `Ctrl+Y` undo and redo inside the diagram. `Ctrl+P` opens Tinta's quick open from the diagram too.
- **As text** (in the file bar) shows its XML in the editor: search it, copy it, change it by hand. **As diagram** shows it again with your changes. The file is plain XML (never compressed), so Git shows what changed.
- **New draw.io diagram…** in Folders' menus (a folder's, the empty space's, a section head's) names a new `.drawio` there (`.drawio` is added for you) and opens it. The command palette's **New draw.io diagram** does the same in the folder you are in, or makes one in My files when Folders is not shown.
- **Export as SVG** and **Export as PNG** (⋯ in the file bar, for files in a folder, desktop) write `name.svg` / `name.png` next to the `.drawio`, light, with the diagram inside (draw.io opens them again); one that is there already is replaced only after you say so.
- **Folders' preview** shows a diagram as it looks (read-only).
- Changed elsewhere (a script, Git, another computer) while saved here, it is read again and shown. A file that is not a diagram, or whose XML is broken, says so (with the line) and **Show it as text** opens its text.
- **Language**: draw.io's menus follow the system (English, Spanish or Portuguese); **Settings → Editor → Language of the diagram editor** picks one.
- **Private and offline**: the diagram editor is part of the app (draw.io's own code, Apache-2.0), runs in a sealed frame that cannot see your other files, settings or keys, and **never goes online**: no cloud storage, sign-ins, plugins, AI or export servers, and pictures in a diagram that point to the web are **not loaded** (they show a placeholder; paste the picture into the diagram instead). Links in a diagram open in your browser.
- Not here: files locked with a password (they open as text), the end of a huge file shown in part, `.drawio.svg` / `.drawio.png` files (they are pictures), draw.io's templates and math (LaTeX) typesetting, and the Android app (diagrams open there as text). A build made without the diagram editor shows diagrams as text and says so.

## 11. Files on servers (desktop, Android app)

Edit files on your servers as if they were here: **SFTP** (over SSH), **FTPS** (FTP over TLS) or **FTP** (not encrypted; only where nothing else is available). Docker containers and WSL distributions open the same way: see [Docker containers and WSL distributions](#docker-containers-and-wsl-distributions-desktop).

1. **File → Connect to a Server…** (or **Connect to a server…** in the Folders view). Fill in the server, port, user name and how to sign in: **Password**, **Key file** (choose it; type its passphrase if it has one) or **SSH agent**. Give it a short name: it shows on tabs. Optionally a folder to start in.
2. **Test** tries it. The first time, SFTP shows the server's **key fingerprint**: compare it with the one the server shows (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` there, or ask its administrator), then **Trust and connect**.
3. **Save and open**: the server opens in Folders, in your home folder.

Working there:
- Everything in the Folders view works on a server: open, new file and folder, rename (`F2`), cut/copy/paste, duplicate, drag onto folders, and drop or paste files from your computer to upload them. **Delete** is for good on a server (no Recycle Bin), so it asks first. Copy and paste also work between your computer and a server, both ways.
- **Uploads and downloads go on in the background**: the **Transfers** card (bottom left) shows each one with a progress bar, how much, how fast and which file; keep working meanwhile (on FTP too: transfers use a connection of their own). **Stop** stops one: what got there stays, the file it was on is removed there. Make the card smaller with its arrow; finished ones go by themselves, **Show** opens where they went. A move to or from a server takes its open tabs along.
- A server file opens in a **pink tab**. The file bar shows the server's name and **Saved on the server** or **Not saved to the server**; the status bar shows `SFTP · user@host:/path` and a dot (filled: connected).
- **Ctrl+S** saves it to the server. Or turn on **Save to the server automatically** in the server's settings (⋯ next to its name → Edit), and it saves a moment after you stop typing.
- **Changed on the server?** Tabs you haven't edited update by themselves. With your edits, you get **Compare**, **Reload** or **Keep mine and save over it**. **Follow** shows lines added to a log on the server.
- **The server hung up?** FTP servers close a connection left idle for a few minutes (and networks drop them): the next thing you do (open a folder, Refresh, open or save a file) connects again by itself.
- **Server unreachable?** Your edits stay on this device, even if you close the app; the tab says **Not connected · not saved**. **Reconnect** (in the file bar) and then **Ctrl+S**.
- Pictures show large here and documents open in a tab, as on this computer; other files (and pictures and documents with **Open with its program**) open with their program from a downloaded copy (changes made there are not sent back). Pictures can also have their text read (see 13).
- Your password and key passphrase are kept in this computer's keychain and never shown again; the editor only uses key files you choose (or the ones your SSH config names).
- ⋯ next to the server's name: switch between folders and servers, edit or disconnect the server, add another, **Show permissions** (`rw-r--r--` next to each file), **Mirrors…**.
- **Find in this folder**, **Properties** (with permissions you can change) and the rest of the Folders view work on servers too.

### Signing in

- **No saved password?** Leave it blank: it is asked when you connect, with **Remember on this computer** if you want it kept. A wrong one is asked again.
- **A code (two-step sign-in)**: when the server asks for a verification code (after your key or your password), a window shows its question; type the code, **Sign in**. Codes are never kept.
- **A key with a passphrase you didn't save**: the passphrase is asked.
- **A jump host / bastion**: in the server's settings, **Reach it through** → another SFTP server set up here. It connects first and opens the way (like `ssh -J`).
- **From your SSH config**: ⋯ → **Servers from your SSH config…** (or **File → Servers from the SSH Config…**). Tick the hosts in `~/.ssh/config` to set up; keys (`IdentityFile`) and jump hosts (`ProxyJump`) come along, and ones you have already are reused. Their passwords are asked the first time.
- Take your time with a key fingerprint or a code: the connection waits.

### Terminal on a server

`` Ctrl+` `` (or **View → Terminal**, or right-click a folder on an SFTP server → **Open a terminal here**, or ⋯ in a server file's bar → **Open a terminal in its folder**): a shell on the server opens in a panel under the editor, in that folder, signed in like its files. (Terminals on this computer work the same way: see [A terminal, and running a file](#a-terminal-and-running-a-file).)

- **+** opens another (one tab each); drag the panel's top edge to make it taller. Tabs can be renamed, reordered and shown two side by side: see [Terminal tabs](#terminal-tabs-names-order-two-side-by-side-desktop).
- Its colors follow the app's theme. In light mode each of the shell's colors is a darker shade, so green and yellow text (prompts, `ls`, test results) stays readable on white.
- Keys go to the shell: `Ctrl+C` stops a command (copies if text is selected), `Ctrl+V` pastes; `Ctrl+Shift+C` / `Ctrl+Shift+V` also copy and paste. **Right-click** works as in Windows Terminal and the Windows console: with text selected it copies it, otherwise it pastes. `Shift+right-click` shows the terminal's menu (Copy, Paste, Clear, Rename…). This is the default on Windows; on a Mac and Linux a right-click shows the menu. Change it in **Settings → Editor → Right-click in a terminal**. A program that uses the mouse itself (vim, htop) gets the right-click, and the menu shows; tmux in a terminal Tinta keeps on a server does not take it.
- `` Ctrl+` `` again (or ⌄) hides the panel; the shells keep running. When one ends (`exit`), `Enter` starts it again. **×** on a tab closes that shell.
- FTP servers have no terminal.

### The tinta command on a server (SSH)

On a server you reach over SSH (Linux, macOS, the BSDs, Windows), `tinta notes.txt` typed in a terminal **there** opens the server's file **here**, in a tab saved over the same connection: edit it with everything Tinta has instead of nano or vi, without a desktop on the server. Like VS Code's `code` in its remote terminals.

**Set it up** once per server: a server's ⋯ in Folders (or its header) → **The tinta command on this server…**, a terminal on it → right-click → **The tinta command on …**, **Settings → Desktop → On a server…**, or *The tinta command on a server* in Ctrl+Shift+P. **Set it up there** writes a small script into `~/.tinta` on the server, with [tinta-edit](#tinta-edit-an-editor-in-the-terminal) for the server's system beside it (about 3 MB; sent again only when Tinta has a newer one), and puts `~/.tinta/bin` on your PATH there:
- **Linux, macOS, BSD**: a small `tinta` in `~/.local/bin` or `~/bin` when your login shell's PATH has one of them (it works at once), else a line that reads `~/.tinta/env` in your shell's start file (`~/.bashrc` and `~/.profile` for bash, `~/.zshenv`, fish's `conf.d`, `~/.cshrc`). New terminals there have it; in one open already, run the line the dialog shows (`. ~/.tinta/env`), or **Type it in the terminal**.
- **Windows** (OpenSSH, Server 2016 and later): `tinta.cmd` and a PowerShell script in `%USERPROFILE%\.tinta`, and `%USERPROFILE%\.tinta\bin` added to your user Path. New connections have it; in one open already, the dialog gives the line for PowerShell (`$env:Path += ";$HOME\.tinta\bin"`) and for cmd.

The dialog says whether a new terminal there finds it and which tinta-edit is there, offers **Update it** when this Tinta has a newer one of either, and **Remove…** takes all of it off (the scripts, tinta-edit, `~/.tinta`, the line or the Path entry it added).

| Type on the server | What happens here |
| --- | --- |
| `tinta notes.txt` | It opens as a tab, and the text has the keys. Close the tab (Ctrl+W) and the terminal you typed in has them again. |
| `tinta app.conf:42` | At line 42 (`:42:5` at column 5). |
| `tinta new.md` | A new file, made on the server when you **Save** it. |
| `tinta .` | The folder shows in Folders. |
| `tinta -w file` | It waits until you close the tab: for `git commit`, `crontab -e` or anything that runs an editor (`git config --global core.editor "tinta -w"`, or `EDITOR="tinta -w"`). Ctrl+C stops waiting. |
| `tinta -t file` | It edits the file right there in the terminal, with tinta-edit (so does `tinta-edit file`). |

It works while Tinta is open on your computer and connected to that server: in Tinta's own terminals on it; after `ssh server` typed in a Tinta terminal, when the login matches a saved server connection (Tinta connects by itself when it can sign in without asking: the host key known, and a key, the agent or a saved password); and in any other terminal (Windows Terminal, PuTTY) while Tinta is connected to it, with Folders or a tab on it. **When Tinta is not there**, `tinta file` edits it right in the terminal with tinta-edit: at once when Tinta has not looked at the server for a few minutes (it marks `~/.tinta/requests/.watching` while connected), else after 5 seconds without an answer. Without tinta-edit there, the command says Tinta did not answer after 10 seconds. It opens files on that same server only, as the user you connect with: `sudo` or another user's terminal is not seen.

### Git on a server

A folder in a Git repository on an SFTP server (Linux or macOS), or in a Docker container or WSL distribution, gets the same Git as one on this computer: its branch and changed files in Folders, the bar of changed lines and **Compare with the last commit** for its files, **Stage this change**, the status bar's branch, the **Git panel** (stage, commit, fetch, pull, push, branches, stash), **Make it a Git repository…** and **Git with the model**.

- **It is the server's Git**: the commands run there, over the same connection as the files, with the `git` installed there and its settings. Fetch, pull and push sign in to the remote as Git does in a terminal there: an SSH key on the server (in its agent, or without a passphrase, with the remote's host already known there) or a credential helper set up there. Nothing is asked here; when that fails, the message says the server's Git could not sign in.
- **Git not installed there?** The Git panel says so and shows the command that installs it (`sudo apt-get install -y git`, `sudo dnf install -y git`, `apk add git`…, by what the server has); **Type it in its terminal** types it into a terminal there for you to check and run with `Enter`. Then **Read again** (⟳).
- **The connection went away?** A command that was running says so at once (it may or may not have finished there); the panel offers **Connect**. Folders keeps the branch and changes it last read, and reads them again when the server is back. Git does not connect to a server by itself just to read its status: only when you open its folder or run a command.
- It reads the status when the folder is read (after a command, when you save there, when the window comes back), never in a loop.
- Not on FTP or FTPS servers (no shell there), nor on Windows servers.
- **In the Android app** too, for folders on SSH servers: the same Git panel, branches, blame (on the cursor's line, and **Blame the whole file** from the command palette or Help), the bar of changed lines with **Stage**, **Revert** and **Show the change**, and **Git with the model**. Open the folder in **Folders** and tap its branch, or press `Ctrl+Shift+G` with a keyboard.

### Mirrors: a server folder on this computer

For when you want the server's files in a folder here (to use other tools on them) and kept the same.

1. On a server in Folders, right-click a folder → **Keep on this computer (mirror)…**.
2. **Choose…** the folder here (or make one), pick the **Direction** (**Both ways**, **Server → here**, **Here → server**), what to **Leave out**, and **Keep them the same automatically**.
3. **Save and sync now**. The files come down; from then on, changes go across.

- **Automatically**: while the server is connected, every minute, and a few seconds after you change something here.
- Inside a mirrored folder, a bar shows it (**Mirrored here as site**, **Mirror of Test box /var/www/site**) with when it last synced and a **Sync now** button. Files from it have a ⇄ badge in the file bar (click: sync now). ⋯ → **Mirrors…** lists them all.
- **Deleted on the server** → here it goes to the Recycle Bin.
- **Deleted here** → you're asked first (**Review**): **Delete on the server** or **Bring them back here**. Until then they stay on the server.
- **Changed on both sides** → yours keeps its name and the server's is kept next to it as `name (server copy 2026-10-22 15.04).ext`, on both sides.
- If one side suddenly looks empty (a drive not plugged in, a wrong folder), nothing is changed and the bar says so.

### Mirrors by hand: upload, download and compare (like an IDE's deployment)

For a project folder here that goes to a folder on a server (SFTP, FTP or FTPS) when **you** say so: edit here, upload what changed, download what someone changed there, compare before you do.

1. In Folders, right-click a folder here (or its header, or the empty space under its files) → **Mirror on a server…**.
2. Pick the **Server**, and its folder: type it, or **Browse…** its folders (click one to open it, **Use this folder**). **When**: **By hand** (the usual for this) or **Sync by itself**. Optionally **Upload when I save a file here**.
3. **Save**. Nothing is copied yet.

Then, on anything inside it, here or in the server's folder (several picked too):

- **Upload to <server>** / **Download from <server>** (on the server's side: **Download to this computer** / **Upload from this computer**): in the right-click menu (near the top), the bar over the folder in Folders (↑ ↓), a mirrored file's tab menu and its file bar's ⋯. Folders go with everything inside them (what **Leave out** names stays out). Only files that differ are copied; files only on the other side are left alone (never deleted).
- **Each one is checked first.** Nothing at risk (newer here, or only here): it goes at once, and the toast says what went, with **Undo** and **History**. Something at risk: a dialog says so first ("3 differ: 1 newer here, 1 only here, 1 newer on web-1"), with each file, its date and size on both sides (the newer one in bold) and **Compare**. Files at risk are **not ticked**: a file the other side changed since the two were last the same, one changed on both sides, one newer there, or one you cannot tell apart. Tick what should go, then **Upload N** / **Download N**. **Ask before every upload and download** (in that dialog or in **Mirrors…**) asks every time.
- **Compare with <server>**: a file beside the server's copy (editable, ← and → copy changes), or a folder with the server's folder.
- **Sync with <server>…**: the two folders compared in a tab with the sync bar open (newer replaces older): change any row's way, then **Apply…**. What it copies is kept in the history too (**Undo** in its toast).
- **Undo** puts back what a transfer replaced, and removes what it made new (here to the Recycle Bin; on a server for good, so it asks first). A file changed again since is left as it is, and said. **Upload and download history…** (the menus, the bar's ⋯, **Mirrors…**) lists the last 200 (30 days): each one's files, **Undo**, and **Compare with the old one** (the version it replaced, beside the file now). Old versions are kept up to 1 GB in all; one over 100 MB is not kept (the dialog says Undo cannot bring it back).
- **A mirrored file's tab** shows a note when the server's copy differs ("web-1's copy is newer (14:05, 3.2 KB; here 13:50)", or "Changed here since the last upload to web-1") with **Compare**, **Download** or **Upload**, and ✕ (hidden until either copy changes). It looks when the tab opens, after you save and when the window comes back, at most once a minute, and only while the server is connected (it never connects by itself).
- **Upload when I save a file here**: `Ctrl+S` uploads the file too, unless the server's copy changed since they were last the same (or was never the same as this one: a file not uploaded or downloaded yet that differs there): then it is not uploaded, and the toast offers **Compare**, **Upload anyway** and **Download**. A file the same on both sides when its tab opened counts as the same.
- Commands (palette, or keys of your own in **Settings → Keys**): **Upload to the mirror's server**, **Download from the mirror's server**, **Compare with the mirror's server**, **Sync with the mirror's server…**, **Upload and download history**: for the open file, else what is picked in Folders.
- A mirror that syncs by itself works the same way by hand too; uploads and downloads keep its record of the last time the two were the same, so its next sync sees them in step.

### Docker containers and WSL distributions (desktop)

A running **Docker container** (the `web` service of a project started with `docker compose up -d`, say) or, on Windows, a **WSL distribution** (Ubuntu, Debian…) opens like a server: its files in Folders and in tabs, and a terminal inside it.

1. **File → Open a Docker Container…** (or **Open a WSL Distribution…**; both also in the Folders view's ⋯ and the command palette, `Ctrl+Shift+P`).
2. Pick it from the list: running containers first, with their image, compose project, state and ports; a stopped one has **Start**, and one set up already has **Open**. Optionally the **user** to work as (blank: the container's own, often root; in WSL your default user), the **folder to start in** (blank: the container's working folder, or your home folder in WSL) and a **name**.
3. **Test** tries it; **Save and open** opens it in Folders, named like **web-1 (Docker)** or **Ubuntu (WSL)**, with its own icon (a box, a penguin).

What works there, as on a server:
- **Folders**: open, new file and folder, rename, cut, copy and paste, drag, **Delete** (for good: no Recycle Bin there, so it asks first), **Properties** with permissions, **Find in this folder**, the filter that looks inside.
- **Tabs** save back into the container (`Ctrl+S`, or **Save automatically** in its settings), refused when the file changed there meanwhile (**Compare**, **Reload** or **Keep mine**). A file saved keeps its owner, permissions and links: it is written in place once all of it got there, never cut off halfway.
- **Copies** between it and this computer or a server go on in the background (the **Transfers** card); **Compare two folders** and **Two panes** work across them.
- The **terminal** (`` Ctrl+` ``, **Open a terminal here** on one of its folders) is a shell inside, in that folder; **F5**, **tests** and **tasks** run there, and `file:line` in their output opens the file in the container.
- **Language servers** installed inside (Pyright, typescript-language-server, gopls…) run there, as on an SSH server; **Set up…** types the install command into its terminal.

Good to know:
- **The container stopped?** Its tabs say **Not connected** and the reason shows (Folders, the status bar); your edits stay here. Start it again (**Start it** in the message, or `docker compose start`), then **Reconnect** or open it again.
- The editor uses the `docker` command you would (it must be installed and running: Docker Desktop, or Docker's engine on Linux), and only for `docker exec` into the container you picked, and `docker start` when you ask. It runs no image, mounts nothing and installs nothing in the container. An image without a shell (`sh`), like distroless or scratch, cannot be opened.
- **Copy path** gives `web-1:/app/x.js` (the form `docker cp` takes), and in WSL `\\wsl.localhost\Ubuntu\home\you\x.js`, which Windows programs open.
- **Git** works there with the container's or the distribution's own `git`, as on a server (see [Git on a server](#git-on-a-server)): the branch and changes in Folders, the Git panel, the bar of changed lines. In an Alpine container without git, the Git panel offers `apk add git`, typed into its terminal. **Debugging** works on folders on this computer only.
- Not in the Android app.

## 12. Quick capture, clipboard history and screenshots (desktop)

Turn them on in **Settings → Desktop**.

- **Keep running in the tray when the window is closed**: closing hides the window; quit from the tray icon. Needed for the shortcuts to work with the window closed.
- **Quick capture** (default `Ctrl+Alt+N`, anywhere): a small window to jot something down. `Ctrl+Enter` saves it as a **new note** (without switching what you're doing) or **adds it to Inbox.md** under the date and time; the choice is remembered, and `Ctrl+Shift+Enter` uses the other one. **Paste clipboard** adds what you copied. `Escape` closes it and keeps the draft. To change the shortcut, click the field and press the keys; it says if another app already uses them.
- **Text from a screenshot** (optional shortcut, default `Ctrl+Alt+O`, or **Edit → Text from a Screenshot**, or the tray): the editor steps aside, the screen dims, you drag around the text, and it is read (see 13). `Escape` or a right-click cancels.
- **Clipboard history** (`Ctrl+Shift+V`): everything you copy in any app, newest first, up to 20–200 entries. Type to search; `Enter` inserts the chosen one at the cursor; or **Copy**, **New file**, **Type into another window**. **Pin** keeps an entry when the list is full or cleared. It stays on this computer, encrypted with its keychain, skips passwords copied from password managers, and turning it off deletes it.

## 13. Text from images and voice notes

- **Text from an image**: paste an image into a file (`Ctrl+V` with a screenshot on the clipboard, e.g. after Win+Shift+S), drop one on the window, use **⋯ → Text from an image…** (on a phone: take a photo or pick one), right-click a picture in the Folders view, or **Share → Tinta** from the gallery. The text is read **on the device**, in English and Spanish; the image is not sent anywhere. **With a model that reads images** (e.g. `llama3.2-vision`, `qwen2.5vl`, `gemma3`: **Settings → Model → Model for images**), the dialog's **Read by** can switch to it: often better for photos, handwriting and tables (kept as Markdown tables). The image then goes to your model server (a local one keeps it on your computer); the choice is remembered. Fix anything misread in the box, then **Insert at the cursor**, **New file** or **Copy** (from the Folders view also **Save as name.txt here**). The first time downloads about 9 MB from the editor's own site; after that it works offline (the Android app has it built in). It is a text-recognition tool (Tesseract), not a model: it needs no model, account or connection. Choosing one language (English or Spanish) can read better.
- **Voice notes** (phone, and Chrome/Edge/Safari on a computer): the 🎤 button at the top dictates into the open file at the cursor, or a new note when none is open. What it hears shows in a bar; phrases go in with spaces and capitals. Say "new line" / "new paragraph" ("nueva línea", "nuevo párrafo", "punto y aparte"). **Stop** ends it. On Android, long-press the app's icon for **Voice note** to start one directly. Pick the language in **Settings → Voice notes**. It uses the browser's speech service (Google's on Android), so it needs a connection; the desktop app doesn't have it.

---

## 14. With the tracker and Claude

- **The tracker's documents** (proposals, artifacts and other text attachments) are listed with your files under their item's name, downloaded on each sync so you can read and search them offline. Edits you make are saved back to the tracker; if Claude sent a new version meanwhile, yours is kept as a copy.
- **Pictures, PDFs and other files attached in the tracker** are not downloaded here (they would be no use as text). In the tracker, a PDF, Word, Excel, PowerPoint or OpenDocument file's **Open in editor** shows it here as it looks, in a tab of its own (read-only, as documents are); pictures stay in the tracker.
- In the tracker, items show **Open in editor** and text attachments **Edit in editor**.
- **Send to Rumbo** turns a file into a task, idea or doc linked to it.
- **Claude** (through the tracker's connector) can list, search, read and save your editor files: "save this as a note in my editor", "what's in my deploy notes?". It can't read or change encrypted files.
- **Asking Claude with your subscription**: **Ask in the Claude app** in the ✦ panel opens Claude with the question ready; with the connector, Claude can save its fix back to the file. See [Your Claude subscription](#your-claude-subscription).
- **Giving a file to Claude yourself**: drag its tab (or files from the Folders view) into Claude Code's terminal (it gets the path) or the Claude app (it gets the file), or right-click → **Copy for Claude** and paste: the path of a file on disk, or the name and text of the others.

---

## 15. Keyboard shortcuts

These are the editor's own keys. Any of them can be changed, and VS Code's or Notepad++'s used instead (see *Your keys* below); the command palette (`Ctrl+Shift+P`) and Help (`F1`) always show the keys you have.

| Keys | Action |
| --- | --- |
| `Alt+N` (desktop `Ctrl+N`) | New file |
| `Alt+Shift+L` | Lock all files locked with a password now (their password opens each again) |
| `Ctrl+P` | Open a file by name; type a question (or `?` first) to find by asking |
| `Alt+V` | Which tabs show: a project, a folder, Notes, Other files, several, or all |
| `Ctrl+Alt+PageDown` / `Ctrl+Alt+PageUp` / `Ctrl+Alt+Home` | The next / previous group of tabs / all tabs |
| `Ctrl+Shift+F` | Find in files |
| `Ctrl+O` | Open a file from disk to edit in place (desktop) |
| `Ctrl+Shift+E` | Folders on this computer and on servers (desktop) |
| In a picture (a preview, the large view) | `Ctrl+wheel` or a pinch zoom where you point, a double-click goes between Fit and 100%; once clicked: `+` / `-` zoom, `0` fit, `1` 100%, the arrows scroll |
| In the folders view | `Enter` open, `Backspace` up, `→` / `←` open / close a folder in place, `Space` view large, `F2` rename, `Del` delete, `Ctrl+C` / `Ctrl+X` / `Ctrl+V`, `Ctrl+A`, `Ctrl+Shift+N` new folder, `F5` refresh, `Alt+Enter` properties, `Ctrl+Shift+F` find in this folder |
| `` Ctrl+` `` | Terminal (this computer or a server): show or hide (desktop) |
| `F5` | Run this file in the terminal (desktop) |
| `Ctrl+F5` / `Ctrl+Shift+F5` | Run the test at the cursor / this file's tests (desktop) |
| `F9` | Put a breakpoint on this line, or remove it (desktop; right-click the dot to change it) |
| `Alt+F5` / `Ctrl+Alt+F5` | Debug this file / the test at the cursor (desktop) |
| While debugging | `F5` continue, `F10` step over, `F11` step into, `Shift+F11` step out, `Shift+F5` stop |
| `Tab` / `Ctrl+→` / `Escape` | With a grey suggestion: take it / take a word / drop it |
| `Ctrl+click` on `file:line` | Open that file at that line (in a terminal, a plain click) |
| In the terminal | `Ctrl+Shift+C` / `Ctrl+Shift+V` copy / paste; `Ctrl+C` copies a selection, `Ctrl+V` pastes; right-click copies a selection, else pastes (Windows; **Settings → Editor**), `Shift+right-click` the menu |
| Terminal tabs | Double-click: rename; drag along the tabs: reorder; drag onto the left or right half: two side by side; a side's name back onto the tabs: one again |
| `F1` | Help: every command and shortcut (and this guide) |
| `Ctrl+Shift+P` (or `Ctrl+P`, then `>`) | Run a command by name |
| `Tab` in HTML, XML, JSX | Expand an Emmet abbreviation (`ul>li*3`, `div.card`, `!`) |
| `Shift+Alt+F` | Format document (or the selection) |
| `Ctrl+L` | Select the line (again: the next one too); or click its number for Copy, Cut, Paste, Select all |
| `Ctrl+F` / `Ctrl+H` | Find / replace in this file (`Enter` next, `Shift+Enter` previous, `Alt+Enter` select all; in the replace field `Enter` replaces, `Ctrl+Enter` replaces all) |
| `Ctrl+G` | Go to line |
| In a comparison | `Alt+↓` / `Alt+↑` the next / previous difference, `Alt+→` / `Alt+←` copy the change at the cursor to the right / left. Two folders in **Sync…**: `Alt+→` / `Alt+←` send the picked rows to the right / left, `Alt+-` skips them, `Alt+Delete` deletes them on their side |
| In two panes | `F5` copy / `F6` move to the other side, `F7` new folder, `F2` rename, `F8` delete, `Tab` the other side, `Enter` open, `Backspace` up, `Insert` mark |
| `Ctrl+Shift+M` / `F8` / `Shift+F8` | Problems in this file / the next one / the one before |
| `Alt+F3` / `Shift+Alt+F3` | The next / previous change since the last commit (Git, desktop; click a change's mark to revert, stage or show it) |
| `F12` / `Shift+F12` / `F2` | In code: go to the declaration / its usages / rename it (with a language server: across the project) |
| `Ctrl+click` a name | In code: go to its declaration (`Ctrl+Alt+click` adds a cursor) |
| Right-click in the text (or `Shift+F10`) | The text's menu: definition, references, rename, format, cut, copy, paste, comment, run, revert or stage a change (Git), the model |
| `Ctrl+.` | Quick fixes and refactorings here (language server) |
| `Shift+Alt+O` | Organize imports (language server) |
| `Ctrl+Shift+Space` | With a language server: the parameters of the call at the cursor |
| `Ctrl+P`, then `@` | Go to a function, class or section of this file |
| `Ctrl+T` (or `Ctrl+P`, then `#`) | Go to a function, class or section in any file (desktop: also the folders open in Folders) |
| `Alt+0` / `Alt+Shift+0` | Fold everything / unfold everything (`Alt+1`, `Alt+2`, `Alt+3`: fold one level) |
| `Ctrl+Shift+[` / `Ctrl+Shift+]` | Fold / unfold the block here |
| `Shift+Alt+↑ ↓ ← →` (or `Ctrl+Shift+Alt+arrows`) | Select a column: a cursor on each line, then as wide as you go |
| `Ctrl+Alt+↑` / `Ctrl+Alt+↓` | Add a cursor above / below |
| `Ctrl+D` | Select the next occurrence |
| `Ctrl+/` | Comment lines |
| `Alt+Z` | Word wrap |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Larger / smaller text / the usual size (also `Ctrl`+wheel, a pinch on a phone, **Aa** in the status bar) |
| `Alt+R` | Read aloud, pause or resume |
| `Alt+T` | Type the selection or file into another window (desktop) |
| `Ctrl+K` | The ✦ model panel: about the selection or the file (no file open: how to do something in the editor) |
| `Alt+I` | Insert a snippet |
| `Alt+L` | Filter lines |
| `Ctrl+Shift+O` | Outline and links |
| `Ctrl+Shift+.` | Go to the breadcrumbs (`←` / `→`, `Enter`, `Esc`) |
| `Ctrl+Shift+R` / `Alt+Shift+P` | Record a macro / play it |
| `Ctrl+Shift+V` | Clipboard history (desktop) |
| `Ctrl+Alt+N` / `Ctrl+Alt+O` | Quick capture / text from a screenshot, anywhere (desktop, when turned on) |
| `Ctrl+\` | Split view: the next tab in a new pane (up to four) |
| `Ctrl+1` … `Ctrl+4` | Go to pane 1 (the main one) … 4 |
| `Ctrl+Alt+→` / `Ctrl+Alt+←` | Move the tab to the next / previous pane |
| `Ctrl+B` | Show or hide the file list |
| `Ctrl+Shift+A` | The model |
| `Ctrl+S` | Sync now (with what you just typed), or save a file opened from disk or a server |
| `Ctrl+W` / `Ctrl+Shift+T` | Close tab / reopen it (desktop) |
| Middle-click / double-click a tab | Close it / pin or unpin it |
| Mouse wheel over the tabs | Scroll through them |
| `Ctrl+Tab` | Next tab |

### Your keys

Settings → **Keys** (also **Help → Keys…** on the desktop, or **Keys** in the command palette) lists every command with its keys:

- **Change**, then press the keys you want: they take the place of the command's keys. **+** adds another key to it, and the × on a key takes that one away. **Escape** stops without changing anything; **Backspace** leaves the command with no key.
- A key another command has: it says whose it is, and **Take it over** moves it (that command keeps its other keys).
- **Start from**: this editor's keys, **VS Code**'s or **Notepad++**'s. VS Code's: `F1` and `Ctrl+Shift+P` the command palette, `Ctrl+Shift+O` go to a function or section, `F5` debug and `Ctrl+F5` run, `Ctrl+Shift+V` the preview, `Ctrl+Shift+H` replace in files, `Ctrl+PageDown` / `Ctrl+PageUp` the next and previous tab, `Alt+F5` / `Shift+Alt+F5` (and `Alt+F3` / `Shift+Alt+F3`) the next and previous change since the last commit, and on a Mac `Ctrl+G` go to line and `Ctrl+Shift+G` Git. Notepad++'s: `Ctrl+D` duplicate the line, `Ctrl+F3` select the next occurrence, `Ctrl+Q` comment, `Ctrl+Shift+U` / `Ctrl+U` upper and lower case, `Ctrl+B` the matching bracket, `Ctrl+Shift+P` play the macro, `Ctrl+Alt+S` save a copy, `Ctrl+Alt+F` / `Ctrl+Alt+Shift+F` fold and unfold. Chords (VS Code's `Ctrl+K Ctrl+0`) are not there, nor keys this editor keeps for its column selection or for keys that work in place. Your own changes stay on top of the one you pick: **Reset** on a command brings back that one's key, **Reset all** all of them.
- A key needs `Ctrl`, `Alt` or `Cmd` (or is one of `F1`–`F12`), so typing is never taken; keys the system or the browser keep (copy, paste, `Cmd+Q` on a Mac, `Ctrl+W` in a browser) are refused. Keys that work in place (in the folders view, two panes, the terminal, a comparison) show as they are.
- The new keys work everywhere the old ones did: in the text, in the window, in the desktop menus (which show them) and in macros; the old ones stop. **Export** saves them as a file; **Import…** takes such a file on another computer.

---

## 16. Troubleshooting

- **"Open in another tab"**: the editor runs in one browser tab at a time; it moved to the newest one. **Use it here** brings it back.
- **A file went back to its first line after a terminal, Settings or another view**: fixed in 0.65 (hiding the editor made the browser report its scroll as 0, and that was kept as the file's place); a file now comes back where you left it.
- **Dragging a file or folder onto a folder in Folders did nothing (Windows, Linux)**: fixed in 0.66.1. The app's own drag allows only *copy* there, and Folders asked for *move*, so the system refused the drop (holding `Ctrl` worked). It moves now; the folder under the pointer says **Move into it**.
- **Folders cut and pasted "into" a folder stayed where they were**: before 0.66.1, `Ctrl+V` with a closed folder picked pasted next to it, not into it. It goes into the folder picked now.
- **Copying a folder over one with that name replaced it whole, or made "name (2)" on a server**: use **Merge** in **Already there** (0.66.1): only what is new is added, the rest stays.
- **A file shows a lock**: it is encrypted and this device isn't unlocked. Enter the passphrase.
- **History says to set up sync**: versions come from the data repo; connect it in Settings.
- **Typing put nothing in the other window**: the editor still had the focus. Start again and click into the other window before the countdown ends.
- **Typing drops or changes characters**: choose *Slow*, or on Windows *Send characters instead of key presses*.
- **The model service test fails with 403**: check the API key and that it has access to the knowledge base or agent named in *Model or agent name*.
- **Windows: Tinta's taskbar icon is blank, or hovering it says "Tracker Editor"**: the app was pinned while it was still Tracker Editor; since 0.53 its program is `Tinta.exe`, and an update cannot change a pin, so the pin kept naming the old program, which is gone, and Tinta's window shows under it. Since 0.60.2 Tinta points such pins (and shortcuts) at itself when it starts; the icon comes back then, or after you sign in again. To give the pin the new name too, right-click it → **Unpin from taskbar**, then right-click Tinta's running icon → **Pin to taskbar**.
- **Android says "already installed" but doesn't open**: remove it from the home screen and install again from the web address.
- **Obtainium says the app cannot be updated ("signatures do not match")**: an APK built elsewhere (or a test build) is installed. Uninstall Tinta and install it again from Obtainium (sync with GitHub first, or your files on the phone go with it).
- **Android app: Open a folder does nothing**: it needs **All files access**. Allow it in Android's settings (Apps → Tinta → Permissions, or the screen it opened), come back and tap **Open a folder…** again.
- **Git in the editor says "Permission denied (publickey)" but `ssh -T` works in PowerShell (Windows)**: Git for Windows uses its own ssh, which does not see Windows' ssh-agent where your key is loaded. Tell Git to use Windows' ssh: `git config --global core.sshCommand C:/Windows/System32/OpenSSH/ssh.exe`, then Pull again. Before 0.52 the editor's Fetch, Pull and Push did not follow that setting (they always ran Git's own ssh): update, or set a user environment variable `GIT_SSH_COMMAND` = `C:/Windows/System32/OpenSSH/ssh.exe -o BatchMode=yes` and open the editor again.
- **`tinta` on a server edits in the terminal instead of opening in Tinta** (tinta-edit): Tinta was not connected to that server, or did not answer within 5 seconds. Quit tinta-edit (Ctrl+Q), connect Tinta to the server (a terminal, Folders or a tab on it) and run `tinta` again. `tinta -t file` asks for the terminal on purpose.
- **tinta-edit shows odd characters or no colors**: it uses the terminal's own 16 colors and needs `TERM` set (`xterm-256color` in most terminals). On Windows it needs Windows 10 / Server 2016 or later. Lines drawn as `^[` are control characters in the file, shown, not hidden.
- **`tinta` on a server says "Tinta did not answer"**: Tinta must be open on your computer and connected to that server (a terminal, Folders or a tab on it). After `ssh` in a Tinta terminal it connects by itself only when it can sign in without asking: connect it once from Folders (to trust its host key, or save its password). As `root` through `sudo`, the request goes to root's home, which Tinta (connected as you) does not look at: run `tinta` as yourself.
- **`tinta` on a server: "command not found"**: in a terminal opened before it was set up, run the line its dialog shows (`. ~/.tinta/env`, or on Windows `$env:Path += ";$HOME\.tinta\bin"`), or open a new terminal. If a new one still does not find it, open the dialog again: it says what a new terminal there finds.
- **Git or another editor says a file "was CRLF" or "needs converting"**: it was made with other line endings than the rest. Click the line endings in the status bar to convert it, or right-click its folder in Folders → **Line endings**. To have new files made one way everywhere, set **Settings → Editor → Line endings of new files**, or put `end_of_line = crlf` (or `lf`) in the project's `.editorconfig`.
- **A .drawio file opens as XML, with "The diagram editor (draw.io) is not in this build"**: the app was built without it (it is fetched when the app is built: `npm run drawio`). Official builds have it; **As text** still edits the XML.
- **A picture in a draw.io diagram shows a placeholder**: it points to the web, and diagrams here never go online. Put the picture itself in the diagram instead: copy it and paste it into the diagram (or drop its file there).
- **Android app: nothing responds, or it closes by itself**: long-press its icon → **Send a log** and send it to whoever helps you with it.
- **Android app: "The app's file access did not start"**: Folders, servers and terminals need it; the rest of the editor works without it. **Send a log** (the message's reason is in it too).
- **Android app: "The app's access to files and servers stopped"**: Android ended its file access while the app was in the background. Do it again: it starts again. Terminals on the phone and on servers end with it.
- **Android app: the terminal opens blank, with only the cursor**: before 0.28.1 the shell's prompt could be lost on fast phones. Update the app; in an older one, press `Enter` and the prompt shows. "Starting the shell…" while it waits means the app's file access is starting (the first time after opening the app).
- **Android app: no Compare with another folder… or Two panes in a folder's menu**: they came to the app in 0.33.0: update it.
- **Sideways does nothing, or says to turn the phone**: in a browser it needs full screen, which some (an iPhone's) do not give a page. Turn the phone yourself (unlock the screen's rotation in the quick settings); the layout follows. In the Android app, Sideways works even with rotation locked.
- **Android app: a file opened with Tinta is Read-only**: the app that gave it allows reading only (Gmail attachments, many file managers' "Open with"). Save a copy with ⋯ → **Download**, or open it from Folders instead.
- **Android app: Extract fails with "EBADF: bad file descriptor, close"**: before 0.34.2 the app could not extract zip files (its Node.js lacked a checksum the extraction used, and the message hid that). Update the app.
- **An archive says "it is damaged, or made in a way this cannot open"**: the file is cut short (a download that did not finish), a part of a split archive is missing (keep `.001`, `.002`… together and open the first), or it uses a method 7-Zip cannot read. **"A zip’s password can have only letters…"**: other programs read accented passwords in a zip differently, so a zip takes plain ones; choose 7z for any password.
- **A PDF or document from the tracker opens as text (`%PDF-1.4` …)**: versions before 0.34 opened every tracker attachment as text. Update the app. From 0.34.1 a tab like that left by an older version opens as the document, and the file in your data is never written over.
- **A document shows a message instead of its pages**: "protected (DRM)": only the app it was bought for opens it. "damaged or is not what its name says": the file is broken, or a different format with that name (an old `.doc` renamed `.docx`, say). Either way **Its program** tries the app made for it.
- **A document looks plainer than in Word or LibreOffice**: this view shows its text, structure and pictures, not its fonts, colors or page layout. **Its program** shows all of it.
- **Dockerize: Run it now and Build the offline package are greyed out**: Docker is not running (or not installed). Start Docker Desktop (Linux: `sudo systemctl start docker`), then **Check again**. The files were written anyway, and DOCKER.md says how to install Docker.
- **The menu bar appears (Windows, Linux)**: it shows when `Alt` is pressed and let go on its own, as in other Windows programs; press `Alt` again to hide it. Holding `Alt` for `Alt+drag` or a shortcut does not show it.
- **"The file changed on disk since you opened it"**: another program saved it. Use **Compare**, then reload or keep yours.
- **No Docker in Connect to a server, or "Docker is not running on this computer"**: start Docker Desktop (or Docker's engine: `sudo systemctl start docker` on Linux), then **Look again** in the list. The editor looks for `docker` on PATH, your login shell's PATH and where Docker Desktop, OrbStack, Rancher Desktop and Colima put it.
- **A container is not in the list**: the list is what `docker ps -a` shows for Docker's current context. Containers of another context (or `DOCKER_HOST`) show when Docker's own command line shows them.
- **"has no shell (sh), so its files cannot be reached"**: the image has no shell (distroless, scratch). Open a container of the same project that has one, or a `-debug` variant of the image.
- **New files made in a container belong to root**: set **Run as user** in its settings (`node`, `www-data`, `1000`…) to the user that owns the project there. (Files saved there keep their owner.)
- **The capture shortcut "is used by another app"**: click the field and press another combination.
- **The screenshot is black (macOS)**: allow Tinta under System Settings → Privacy & Security → Screen Recording, then restart it.
- **Paste in the edit bar or the line-number menu says the browser did not let it read the clipboard**: allow the clipboard for the site when the browser asks, or long-press in the text and choose **Paste**.
- **Dictation says to allow the microphone**: allow it for the site or app in the browser's settings. "Needs a connection": the speech service is online.
- **"This browser cannot read aloud" in the Android app**: versions before 0.27.0 had no voices there: update it. If it now says the phone has no text-to-speech engine, install **Speech Services by Google** from the Play Store (or choose another engine in Android's settings → Text-to-speech output). No voice in your language: add it in the engine's settings.
- **Full screen covers the status bar and its buttons can't be reached (Android app)**: fixed in 0.27.0; update it.
- **The voices in the list all look the same ("English (en)")**: versions before 0.28.0 showed only their language; update it. Now each shows its name and what it is.
- **A voice pauses before each sentence**: on-device AI voices (Kokoro in VoxSherpa) take a moment per sentence; from 0.28.0 the app prepares the next ones while one plays. If it still pauses, the phone makes speech slower than it plays: choose a Piper voice, or Kokoro on your computer as a speech server.
- **The speech server on my computer doesn't answer the phone**: in the Android app, use the computer's address on your network (`http://192.168.1.20:8880/v1`, not `localhost`, which is the phone), both on the same Wi-Fi, and the computer on. The web app in a phone's browser can only use a server with an https address.
- **Text from an image reads badly**: crop to the text, choose one language, or use a sharper photo.
- **Text from an image says it could not start**: close the dialog and try again; if it keeps saying so, restart the app (on Android, long-press its icon → **Send a log** if it still fails). Versions before 0.26.0 of the Android app stayed on "Starting…": update it.
- **No ✦ bubble**: connect a model in Settings → Model and check *Model button at the bottom right*.
- **The model's help answer says the guide does not cover it**: ask with other words (the names the editor uses: *split view*, *fold*, *server*), or open Help (`F1`) → **Guide** and search it.
- **"Claude did not accept the API key"**: copy it again from the Claude Console (it starts with `sk-ant-`), paste it in Settings → Model → AI provider and **Test and list models**. "Too many requests… or its spending limit": wait a minute, or raise the limit in the Console.
- **Can I sign in with my Claude Pro or Max subscription?** No: Anthropic allows it only in its own apps. Use **Ask in the Claude app**, or an API key (paid separately). See [Your Claude subscription](#your-claude-subscription).
- **Ask in the Claude app opened an empty chat**: the question was too long for a link; it is on the clipboard, paste it.
- **Pasting a file copied in Explorer or Finder pastes nothing (web app)**: the browser can't open files where they are. Use the desktop app, or drop the file on the window to add a copy to my files.
- **`Ctrl+=` zooms the whole window, or does nothing**: it changes the text's size in the editor (an older desktop version zoomed the window). In a browser, click into the text first. To zoom the whole window: **View → Zoom the Whole Window In**.
- **Compare with… doesn't list a file on disk**: type part of its name (files in the folders open in Folders show as you type), or use **Browse…**.
- **Two files show as different in a folder comparison, but the comparison below finds no changes**: their sizes differ in what you don't see, usually line endings (Windows' CRLF against LF) or a byte order mark. Copy one across to make them the same.
- **"More than 50,000 files and folders"** when comparing folders: compare a folder further down, or leave out `.git`, `node_modules` and the like (⋯ → **Include .git, node_modules…** unticked).
- **A folder comparison doesn't show a copy you made to a server yet**: copies to and from servers run in the background; the tree reads both sides again when they end (⟳ reads them now). The same goes for two panes.
- **F5 in two panes did nothing, or ran a file**: the keys go to the list in use; click a file in one of the two lists first. (Elsewhere, `F5` runs the open file.)
- **A folder says "That file was not opened here"**: it is a link to a place outside the folder you picked, or the folder was forgotten. Open that place with **Open another folder…**.
- **Dragging a tab out does nothing**: encrypted files are never written out (their tabs only move within the bar); use **Copy for Claude** or copy the text instead.
- **"A program or a script; the editor does not start those"**: open it from your file explorer (**Show in the file explorer**).
- **"A folder you picked cannot be changed here"**: the folders you picked are renamed, moved or deleted in your file explorer, then picked again.
- **A server says "did not accept the user name and password"**: check them in the server's settings (⋯ → Edit); a blank password field keeps the saved one.
- **"The server's key changed"**: if the server was not reinstalled, don't connect and ask its administrator. If it was, **Trust the new key** (or Edit → forget its key).
- **FTPS: "certificate is not trusted"**: for a server with its own certificate, turn on **Allow self-signed certificates** in its settings.
- **A pink tab says "Not connected"**: the server can't be reached; your edits are kept here. **Reconnect** when it's back.
- **"The server only accepts publickey"** (or another way): edit the server and choose a key file or the SSH agent.
- **"No SSH agent is running"**: on Windows start the *OpenSSH Authentication Agent* service (and `ssh-add` your key), or sign in with a key file.
- **"Box could not reach …"**: the jump host is connected but can't reach the server behind it; check that server's host and port as seen from the jump host.
- **`Ctrl+W` doesn't close the tab**: the terminal has the keys (it's the shell's "delete word"). Click into the editor first.
- **Typing goes to the other terminal** (two side by side): the keys go to the side in use, the one with its name underlined. Click into the side you want.
- **`Ctrl+P` says "No folder variable $n" for a variable set in a terminal**: only Tinta's own terminals on this computer say their variables, after the line that sets them runs, and only when the value is one path that is there (or whose folder is). The Command Prompt cannot, nor macOS's own Bash 3.2 (use zsh, its usual shell), nor a shell on a server; in PowerShell the line must come through PSReadLine (it does unless you removed it). A variable set before the terminal was opened is not known: set it again.
- **A Windows server over SSH runs lines together, prints a line again at each key, or breaks progress bars** (Windows Server 2016, 2012 R2): Windows before ConPTY keeps the size the terminal had when you connected, whatever it becomes after. Tinta recognizes it from what the server says first (Windows PowerShell's "Copyright (C) 2016", or cmd's version), however long signing in takes, and keeps that terminal at that size until you sign out, with a note saying so; to use the whole width, sign in again with the terminal as wide as you want it. A server that says nothing of the kind (PowerShell 7 as its shell, or a banner left out) is recognized by what it does once the terminal has changed size: the line printed again on a new row at each key, or its rows running together. The terminal then goes back to the size it began with, and the note shows. You can also keep it by hand: Shift+right-click the terminal → **Keep this size (old Windows servers)**. **Fit anyway** or **Fit the terminal again** lets go.
- **A path in a terminal does not open with a click**: hold `Ctrl` (Mac `Cmd`) as you click; a plain click only puts you in the terminal. `file:line` places open with a plain click, as before.
- **F5 says "No run command for …"**: add one for that type in **Settings → Editor → Run commands** (`rs: cargo run`). "Run works on files in a folder": open the file from Folders (a synced file has no folder to run in).
- **`python3` (or `node`…) is not found when running a file**: the terminal uses your usual shell and its PATH; install the program, or put its full path in **Run commands**.
- **The status bar says "Set up TypeScript…" but it is installed**: the editor looks on the PATH of your login shell and in the project's `node_modules`. For TypeScript it needs version 7 or later (`tsc --version`), or `typescript-language-server` with an older one. Install it for everyone (`npm install -g typescript`), then **It is installed: start it**.
- **A language server says nothing, or stopped**: click it in the status bar → **Show its messages**; **Restart** starts it again. For Python, open the project's folder (the one with `pyproject.toml`) so Pyright reads its settings there (`[tool.pyright]`, or a `pyrightconfig.json`, which also says which virtual environment to use).
- **"Set up Python…" for a file on a server, but it is installed there**: the editor looks on the server's login PATH and the usual folders (`~/.local/bin`, `~/.npm-global/bin`…). Check with `command -v pyright-langserver` in the server's terminal; a program in a folder of its own needs that folder on the PATH your `~/.profile` (or `~/.bashrc`) sets.
- **"The connection to Box closed. Restart … once it is connected again"**: the server's connection dropped; it starts by itself when the connection is back, or click **Restart** then.
- **Java says nothing, or "requires Java 25"**: current jdtls versions need Java 25 (`java -version`; `JAVA_HOME` wins over `java` on PATH). The first look at a big project takes a minute or two.
- **C#: "csharp-ls" will not install**: the newest csharp-ls wants the newest .NET SDK. With .NET 8, install an older one: `dotnet tool install --global csharp-ls --version 0.16.0`. Problems show once it has loaded the solution.
- **No grey suggestions**: turn on **Settings → Editor → Suggest the rest as you type**, connect a model in Settings → Model (a local one; a service that answers later can't), and type at the end of a line. Slow ones: pick a small code model as **Model for suggestions**.
- **No next-edit suggestions**: turn on **Settings → Editor → Suggest the next edit** and connect a model that answers at once. Edit something (a rename) and pause; nothing shows when nothing follows from the edit, while grey text is showing, or in encrypted and very large files. Small models often answer badly: a larger **Model for suggestions** does better here.
- **The panel does not say "Using … symbols from the language server"**: the file needs a running language server (the status bar shows it), and the names need to be known to it; it waits 2 seconds at most, so a server still loading the project adds nothing.
- **A mirror says the folder is empty or missing**: one side looks wiped out (a drive not plugged in, a server folder moved), so nothing was changed. Fix it, or remove the mirror and set it up again.
- **A mirror waits with "deleted here: delete on the server too?"**: click **Review** and choose.
- **An upload or download left a file "changed … since it was checked"**: someone changed it while you were deciding. Upload or download it again: it is checked afresh.
- **Undo left a file "changed since"**: it was changed again after the transfer, so Undo did not write over it. **Upload and download history…** → **Compare with the old one** shows the version it replaced.
- **The phone cannot reach the computer** (Use a computer from here): Tinta must be open on the computer with **Use this computer from your phone** on. Through Tailscale, the phone must be signed in to Tailscale (its VPN on) and Settings on the computer must say *Your devices reach this computer at …*; Chrome may ask once to let the page reach devices on your network: allow it. Through the relay, Settings must say *Connected to the relay*; a network that blocks it shows why there. The status bar's name turns green once connected; tap it to try again or go back to this device.
- **"Does not know this device any more"**: the computer removed this phone, or it was paired again elsewhere. Pair again from the computer's Settings.

---

## 17. Where your data lives

- On this computer only (the default): the same files as below, in the data folder (`Documents/Tracker data`) or the browser's storage, kept as versions (not readable files); old versions go after 180 days.
- `editor/index.json` in your data repo lists the files (name, project, tags, language, who changed them when).
- `editor/files/<id>/<name>` holds each file's text, readable on github.com, except encrypted files, which start with `TRACKER-EDITOR-ENCRYPTED v1`.
- `editor/vault.json` holds the encryption salt and a check value, never the passphrase.
- Each device also keeps a full copy in the app's storage, so everything works offline.
- Settings, the GitHub token, the model's API keys (one per provider) and webhook secret stay on each device (the keychain on desktop; in the Android app encrypted with a key kept in the phone's secure hardware, and left out of Android's backups).
- Files opened from disk, from the Folders view or from a server stay where they are and are never synced. Mirrors (which folders, not your files) are listed in the app's folder on this computer, with what each side looked like at the last sync. Servers you set up (not their passwords) are listed in the app's own folder on this computer; passwords and key passphrases are in its keychain. The clipboard history stays on the computer, encrypted. Images for text recognition never leave the device, unless you choose your model to read them.
