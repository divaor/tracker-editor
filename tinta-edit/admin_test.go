package main

import (
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
	"unicode/utf16"
)

// A refusal for the next normal saves (the tests may run as root, whom nothing refuses).
func refuseWrites(t *testing.T) {
	t.Helper()
	old := saveFile
	saveFile = func(path string, data []byte) error {
		return &os.PathError{Op: "open", Path: path, Err: os.ErrPermission}
	}
	t.Cleanup(func() { saveFile = old })
}

// A stand-in sudo: drops "--" and runs the rest as this user, stdin passed on.
func fakeSudo(t *testing.T) string {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("sh scripts")
	}
	p := filepath.Join(t.TempDir(), "sudo")
	if err := os.WriteFile(p, []byte("#!/bin/sh\n[ \"$1\" = \"--\" ] && shift\nexec \"$@\"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	old := lookPath
	lookPath = func(name string) (string, error) {
		if name == "sudo" {
			return p, nil
		}
		return "", errors.New("not found")
	}
	t.Cleanup(func() { lookPath = old })
	return p
}

func TestSaveAsAdministratorWithSudo(t *testing.T) {
	fakeSudo(t)
	refuseWrites(t)
	p := writeTemp(t, "it's \"hosts\" $(touch nope)", "127.0.0.1 localhost\r\n")
	link := p + ".link"
	if err := os.Link(p, link); err != nil {
		t.Fatal(err)
	}
	before, _ := os.Stat(p)
	h := newHarness(t, 220, 20).open(p)
	h.typ("# ")
	h.ctrl('s')
	h.sees("You may not write")
	h.sees("As administrator (sudo)")
	h.typ("a")
	if got := disk(t, p); got != "# 127.0.0.1 localhost\r\n" {
		t.Fatalf("file holds %q", got)
	}
	if disk(t, link) != disk(t, p) {
		t.Fatal("written in place: the hard link sees it")
	}
	after, _ := os.Stat(p)
	if !os.SameFile(before, after) {
		t.Fatal("a new file took its place")
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(p), "nope")); err == nil {
		t.Fatal("something in the name ran")
	}
	h.sees("Saved")
	h.sees("as administrator")
	if !h.e.buf().AsAdmin || h.e.buf().Modified() {
		t.Fatal("saved, and so next time")
	}
	// The next save goes the same way without asking.
	h.typ("x")
	h.ctrl('s')
	if got := disk(t, p); got != "# x127.0.0.1 localhost\r\n" {
		t.Fatalf("second save: %q", got)
	}

}

func TestSaveAsAdministratorRefusedOrChanged(t *testing.T) {
	sudo := fakeSudo(t)
	refuseWrites(t)
	// sudo saying no: its words come back.
	if err := os.WriteFile(sudo, []byte("#!/bin/sh\necho 'sudo: 3 incorrect password attempts' >&2\nexit 1\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	p := writeTemp(t, "f.txt", "a\n")
	h := newHarness(t, 220, 20).open(p)
	h.typ("b").ctrl('s').typ("a")
	h.sees("incorrect password")
	if disk(t, p) != "a\n" {
		t.Fatal("not written")
	}
	// Changed on disk meanwhile: asked first, as a normal save.
	os.WriteFile(sudo, []byte("#!/bin/sh\n[ \"$1\" = \"--\" ] && shift\nexec \"$@\"\n"), 0o755)
	os.WriteFile(p, []byte("other text\n"), 0o644)
	h.ctrl('s')
	h.sees("changed on disk")
	h.typ("o")
	h.sees("You may not write")
	h.typ("a")
	if disk(t, p) != "ba\n" {
		t.Fatalf("overwritten: %q", disk(t, p))
	}
}

func TestNoWayToBecomeAdministrator(t *testing.T) {
	old := lookPath
	lookPath = func(string) (string, error) { return "", errors.New("none") }
	t.Cleanup(func() { lookPath = old })
	if runtime.GOOS == "windows" {
		t.Skip("Windows always has UAC")
	}
	refuseWrites(t)
	p := writeTemp(t, "f.txt", "a\n")
	h := newHarness(t, 220, 20).open(p)
	h.typ("b").ctrl('s')
	h.sees("neither sudo nor doas")
	h.sees("Save as")
}

func TestWindowsWayOverSSH(t *testing.T) {
	oldOS, oldEnv := goos, getenv
	t.Cleanup(func() { goos, getenv = oldOS, oldEnv })
	goos = "windows"
	getenv = func(k string) string {
		if k == "SSH_CONNECTION" {
			return "10.0.0.1 5000 10.0.0.2 22"
		}
		return ""
	}
	if w := findAdminWay(); w.How != "" || !strings.Contains(w.Why, "over SSH") {
		t.Fatalf("%+v", w)
	}
	getenv = func(k string) string {
		if k == "SystemRoot" {
			return `D:\Win`
		}
		return ""
	}
	if w := findAdminWay(); w.How != "uac" || w.Program != `D:\Win\System32\WindowsPowerShell\v1.0\powershell.exe` {
		t.Fatalf("%+v", w)
	}
}

func psDecode(t *testing.T, b64s string) string {
	t.Helper()
	raw, err := base64.StdEncoding.DecodeString(b64s)
	if err != nil {
		t.Fatal(err)
	}
	u := make([]uint16, len(raw)/2)
	for i := range u {
		u[i] = uint16(raw[2*i]) | uint16(raw[2*i+1])<<8
	}
	return string(utf16.Decode(u))
}

var literal = regexp.MustCompile(`V '([A-Za-z0-9+/=]*)'`)

func TestUACPathsOnlyAsBase64(t *testing.T) {
	old := runUAC
	t.Cleanup(func() { runUAC = old })
	target := filepath.Join(t.TempDir(), "hosts'; Remove-Item C:\\ -Recurse; '")
	var script string
	runUAC = func(program, elevated string) (int, string) {
		script = psDecode(t, elevated)
		var vals []string
		for _, m := range literal.FindAllStringSubmatch(script, -1) {
			v, _ := base64.StdEncoding.DecodeString(m[1])
			vals = append(vals, string(v))
		}
		data, _ := os.ReadFile(vals[0])
		os.WriteFile(vals[1], data, 0o644)
		os.WriteFile(vals[2], []byte("ok"), 0o644)
		return 0, ""
	}
	if err := writeWithUAC("powershell.exe", target, []byte("new")); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(script, "Remove-Item") {
		t.Fatal("the path is in the script as text")
	}
	if got, _ := os.ReadFile(target); string(got) != "new" {
		t.Fatalf("%q", got)
	}
	runUAC = func(string, string) (int, string) { return 1223, "" }
	if err := writeWithUAC("powershell.exe", target, []byte("x")); err != errDeclined {
		t.Fatalf("declined: %v", err)
	}
	runUAC = func(_ string, elevated string) (int, string) {
		out, _ := base64.StdEncoding.DecodeString(literal.FindAllStringSubmatch(psDecode(t, elevated), -1)[2][1])
		os.WriteFile(string(out), []byte("error\nThe file is in use."), 0o644)
		return 1, ""
	}
	if err := writeWithUAC("powershell.exe", target, []byte("x")); err == nil || err.Error() != "The file is in use." {
		t.Fatalf("failed: %v", err)
	}
	if err := writeWithUAC("powershell.exe", "a\nb", []byte("x")); err == nil {
		t.Fatal("a line break in a path")
	}
	if psDecode(t, encodedCommand(uacLauncher)) != uacLauncher {
		t.Fatal("encodedCommand round trip")
	}
}
