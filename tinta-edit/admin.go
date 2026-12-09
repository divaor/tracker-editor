package main

// Saving a file this user may not write, as administrator. Unix: sudo (or doas), its password
// asked in the terminal while the screen is suspended; the text goes on stdin to a fixed sh script
// that writes the file in place (cat > "$1": its owner, mode and hard links stay). Windows: UAC,
// on the computer's own desktop only (over SSH nothing can ask), through PowerShell's
// Start-Process -Verb RunAs as Tinta's desktop app does (electron/elevate.cjs): the paths reach
// the elevated script as base64 literals, never as its text.

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"unicode/utf16"
)

// How this tinta-edit becomes an administrator: How is "sudo", "doas", "uac" or "" (with Why).
type adminWay struct {
	How     string
	Program string
	Why     string
}

var (
	lookPath    = exec.LookPath
	goos        = runtime.GOOS
	getenv      = os.Getenv
	errDeclined = errors.New("no permission was given")
)

func findAdminWay() adminWay {
	if goos == "windows" {
		if getenv("SSH_CONNECTION") != "" || getenv("SSH_CLIENT") != "" {
			return adminWay{Why: "over SSH, Windows cannot ask for permission: start tinta-edit as administrator"}
		}
		root := getenv("SystemRoot")
		if root == "" {
			root = `C:\Windows`
		}
		return adminWay{How: "uac", Program: root + `\System32\WindowsPowerShell\v1.0\powershell.exe`}
	}
	for _, name := range []string{"sudo", "doas"} {
		if p, err := lookPath(name); err == nil {
			return adminWay{How: name, Program: p}
		}
	}
	return adminWay{Why: "neither sudo nor doas is installed"}
}

// The label of the choice: "As administrator (sudo)".
func (w adminWay) label() string {
	if w.How == "uac" {
		return "As administrator (Windows asks)"
	}
	return "As administrator (" + w.How + ")"
}

const unixAdminScript = `cat > "$1"`

// writeAsAdmin writes data into path through the way found. tty: where sudo's own words go
// (the terminal, the screen suspended); Windows needs none.
func writeAsAdmin(w adminWay, path string, data []byte, tty io.Writer) error {
	if w.How == "uac" {
		return writeWithUAC(w.Program, path, data)
	}
	cmd := exec.Command(w.Program, "--", "/bin/sh", "-c", unixAdminScript, "sh", path)
	cmd.Stdin = bytes.NewReader(data)
	var stderr bytes.Buffer
	if tty != nil {
		cmd.Stdout = tty
		cmd.Stderr = io.MultiWriter(tty, &stderr)
	} else {
		cmd.Stderr = &stderr
	}
	if err := cmd.Run(); err != nil {
		if line := lastLine(stderr.String()); line != "" {
			return fmt.Errorf("%s", line)
		}
		return err
	}
	return nil
}

func lastLine(s string) string {
	lines := strings.Split(strings.TrimSpace(strings.ReplaceAll(s, "\r", "")), "\n")
	return strings.TrimSpace(lines[len(lines)-1])
}

// PowerShell's -EncodedCommand: UTF-16LE in base64.
func encodedCommand(script string) string {
	u := utf16.Encode([]rune(script))
	b := make([]byte, 2*len(u))
	for i, v := range u {
		b[2*i], b[2*i+1] = byte(v), byte(v>>8)
	}
	return base64.StdEncoding.EncodeToString(b)
}

func b64(s string) string { return base64.StdEncoding.EncodeToString([]byte(s)) }

// The elevated half: the temporary file copied into the file in place, "ok" or the error into out.
func uacElevatedScript(source, target, out string) string {
	return strings.Join([]string{
		"$ErrorActionPreference = 'Stop'",
		"function V($b) { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b)) }",
		"$src = V '" + b64(source) + "'",
		"$dst = V '" + b64(target) + "'",
		"$out = V '" + b64(out) + "'",
		"try {",
		"  $bytes = [IO.File]::ReadAllBytes($src)",
		"  $f = [IO.File]::Open($dst, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::Write, [IO.FileShare]::Read)",
		"  try { $f.SetLength(0); $f.Write($bytes, 0, $bytes.Length) } finally { $f.Close() }",
		"  [IO.File]::WriteAllText($out, 'ok')",
		"} catch {",
		"  [IO.File]::WriteAllText($out, 'error' + [char]10 + $_.Exception.Message)",
		"  exit 1",
		"}",
	}, "\n")
}

// The half that asks (UAC), the elevated one from the environment; 1223: the person said no.
const uacLauncher = `$ErrorActionPreference = 'Stop'
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
try {
  $p = Start-Process -FilePath $ps -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $env:TINTA_ELEVATED)
  exit $p.ExitCode
} catch {
  $e = $_.Exception
  while ($e) { if ($e.NativeErrorCode -eq 1223) { exit 1223 }; $e = $e.InnerException }
  if ($_.Exception.Message -match 'cancel') { exit 1223 }
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 2
}`

// runUAC runs the launcher (a variable, so tests stand in for PowerShell): its exit code and stderr.
var runUAC = func(program, elevated string) (int, string) {
	cmd := exec.Command(program, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodedCommand(uacLauncher))
	cmd.Env = append(os.Environ(), "TINTA_ELEVATED="+elevated)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	err := cmd.Run()
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		return exit.ExitCode(), stderr.String()
	}
	if err != nil {
		return -1, err.Error()
	}
	return 0, stderr.String()
}

func writeWithUAC(program, path string, data []byte) error {
	if strings.ContainsAny(path, "\x00\r\n") {
		return errors.New("that path cannot be used")
	}
	dir, err := os.MkdirTemp("", "tinta-admin-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	source := filepath.Join(dir, "text")
	out := filepath.Join(dir, "result.txt")
	if err := os.WriteFile(source, data, 0o600); err != nil {
		return err
	}
	code, stderr := runUAC(program, encodedCommand(uacElevatedScript(source, path, out)))
	if code == 1223 {
		return errDeclined
	}
	result, _ := os.ReadFile(out)
	switch {
	case code == 0 && strings.HasPrefix(string(result), "ok"):
		return nil
	case strings.HasPrefix(string(result), "error"):
		return errors.New(strings.TrimSpace(strings.TrimPrefix(string(result), "error")))
	case lastLine(stderr) != "":
		return errors.New(lastLine(stderr))
	}
	return fmt.Errorf("it could not be saved (%d)", code)
}

// SaveAsAdmin is Save through writeAsAdmin: the same check that the file did not change since it
// was read (unless force), then the system's question.
func (b *Buffer) SaveAsAdmin(w adminWay, force bool, tty io.Writer) error {
	data, err := Encode(b.Lines, b.Enc)
	if err != nil {
		return err
	}
	if !b.IsNew && !force {
		if st, err := os.Stat(b.Path); err == nil && (!st.ModTime().Equal(b.ModTime) || st.Size() != b.Size) {
			return errChanged
		}
	}
	if err := writeAsAdmin(w, b.Path, data, tty); err != nil {
		return err
	}
	if st, err := os.Stat(b.Path); err == nil {
		b.ModTime, b.Size = st.ModTime(), st.Size()
	}
	b.IsNew, b.NoWrite, b.AsAdmin, b.formatChanged = false, false, true, false
	b.savedAt = len(b.undo)
	b.Seal()
	return nil
}
