package main

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/gdamore/tcell/v2"
)

type harness struct {
	t *testing.T
	e *Editor
	s tcell.SimulationScreen
}

func newHarness(t *testing.T, w, h int) *harness {
	s := tcell.NewSimulationScreen("UTF-8")
	if err := s.Init(); err != nil {
		t.Fatal(err)
	}
	s.SetSize(w, h)
	t.Cleanup(s.Fini)
	return &harness{t: t, e: NewEditor(s), s: s}
}

func (h *harness) open(path string) *harness {
	h.t.Helper()
	if err := h.e.Open(path, 0, 0); err != nil {
		h.t.Fatal(err)
	}
	h.e.draw()
	return h
}

func (h *harness) key(k tcell.Key, mods ...tcell.ModMask) *harness {
	m := tcell.ModNone
	for _, x := range mods {
		m |= x
	}
	h.e.handle(tcell.NewEventKey(k, 0, m))
	h.e.draw()
	return h
}

func (h *harness) ctrl(r rune) *harness {
	h.e.handle(tcell.NewEventKey(tcell.KeyRune, r, tcell.ModCtrl))
	h.e.draw()
	return h
}

func (h *harness) alt(r rune) *harness {
	h.e.handle(tcell.NewEventKey(tcell.KeyRune, r, tcell.ModAlt))
	h.e.draw()
	return h
}

func (h *harness) typ(s string) *harness {
	for _, r := range s {
		if r == '\n' {
			h.e.handle(tcell.NewEventKey(tcell.KeyEnter, 0, tcell.ModNone))
		} else {
			h.e.handle(tcell.NewEventKey(tcell.KeyRune, r, tcell.ModNone))
		}
	}
	h.e.draw()
	return h
}

func (h *harness) screen() []string {
	cells, w, ht := h.s.GetContents()
	rows := make([]string, ht)
	for y := 0; y < ht; y++ {
		var sb strings.Builder
		for x := 0; x < w; x++ {
			c := cells[y*w+x]
			if len(c.Runes) == 0 {
				sb.WriteByte(' ')
			} else {
				sb.WriteString(string(c.Runes))
			}
		}
		rows[y] = strings.TrimRight(sb.String(), " ")
	}
	return rows
}

func (h *harness) sees(want string) {
	h.t.Helper()
	all := strings.Join(h.screen(), "\n")
	if !strings.Contains(all, want) {
		h.t.Fatalf("the screen has no %q:\n%s", want, all)
	}
}

func writeTemp(t *testing.T, name, text string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func disk(t *testing.T, p string) string {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestTypeAndSaveKeepsCRLF(t *testing.T) {
	p := writeTemp(t, "notes.txt", "first\r\nsecond\r\n")
	h := newHarness(t, 80, 20).open(p)
	h.sees("notes.txt")
	h.sees("1 first")
	h.sees("CRLF")
	h.key(tcell.KeyDown).key(tcell.KeyEnd).typ("!\nthird")
	h.key(tcell.KeyCtrlS)
	if got := disk(t, p); got != "first\r\nsecond!\r\nthird\r\n" {
		t.Fatalf("saved %q", got)
	}
	h.sees("Saved")
	if h.e.buf().Modified() {
		t.Fatal("still modified after saving")
	}
}

func TestQuitAsksAboutUnsavedChanges(t *testing.T) {
	p := writeTemp(t, "a.txt", "x\n")
	h := newHarness(t, 80, 20).open(p)
	h.typ("y").key(tcell.KeyCtrlQ)
	if h.e.quit || h.e.choice == nil {
		t.Fatal("quit without asking")
	}
	h.sees("Save the changes to a.txt?")
	h.key(tcell.KeyEscape)
	if h.e.quit {
		t.Fatal("Esc quit")
	}
	h.key(tcell.KeyCtrlQ).typ("y")
	if !h.e.quit || disk(t, p) != "yx\n" {
		t.Fatalf("quit %v, disk %q", h.e.quit, disk(t, p))
	}
	h2 := newHarness(t, 80, 20).open(p)
	h2.typ("z").key(tcell.KeyCtrlQ).typ("n")
	if !h2.e.quit || disk(t, p) != "yx\n" {
		t.Fatal("don't save")
	}
}

func TestNewFileIsMadeOnSave(t *testing.T) {
	p := filepath.Join(t.TempDir(), "run.sh")
	h := newHarness(t, 80, 20).open(p)
	if !h.e.buf().IsNew {
		t.Fatal("new")
	}
	h.typ("echo hi\n").key(tcell.KeyCtrlS)
	if got := disk(t, p); got != "echo hi\n" {
		t.Fatalf("%q", got)
	}
	// Batch files want CRLF wherever they are made.
	pb := filepath.Join(t.TempDir(), "x.cmd")
	hb := newHarness(t, 80, 20).open(pb)
	hb.typ("@echo off\necho hi").key(tcell.KeyCtrlS)
	if got := disk(t, pb); got != "@echo off\r\necho hi" {
		t.Fatalf("%q", got)
	}
}

func TestSaveRefusesAFileChangedOnDisk(t *testing.T) {
	p := writeTemp(t, "c.txt", "one\n")
	h := newHarness(t, 80, 20).open(p)
	h.typ("X")
	time.Sleep(20 * time.Millisecond)
	os.WriteFile(p, []byte("changed elsewhere\n"), 0o644)
	os.Chtimes(p, time.Now().Add(time.Hour), time.Now().Add(time.Hour))
	h.key(tcell.KeyCtrlS)
	h.sees("changed on disk")
	if disk(t, p) != "changed elsewhere\n" {
		t.Fatal("written over")
	}
	h.typ("o")
	if disk(t, p) != "Xone\n" {
		t.Fatalf("overwrite: %q", disk(t, p))
	}
}

func TestWindows1252SavesOrAsksForUTF8(t *testing.T) {
	p := writeTemp(t, "w.txt", "caf\xe9\r\n")
	h := newHarness(t, 80, 20).open(p)
	h.sees("Windows-1252")
	h.key(tcell.KeyEnd).typ(" ok").key(tcell.KeyCtrlS)
	if disk(t, p) != "caf\xe9 ok\r\n" {
		t.Fatalf("%q", disk(t, p))
	}
	h.typ(" 中").key(tcell.KeyCtrlS)
	h.sees("Save as UTF-8?")
	h.typ("y")
	if disk(t, p) != "café ok 中\r\n" {
		t.Fatalf("%q", disk(t, p))
	}
}

func TestInPlaceKeepsTheFileItself(t *testing.T) {
	p := writeTemp(t, "keep.txt", "a\n")
	os.Chmod(p, 0o640)
	link := filepath.Join(filepath.Dir(p), "hard.txt")
	if err := os.Link(p, link); err != nil {
		t.Skip("no hard links here")
	}
	h := newHarness(t, 80, 20).open(p)
	h.typ("b").key(tcell.KeyCtrlS)
	if disk(t, link) != "ba\n" {
		t.Fatalf("the hard link has %q", disk(t, link))
	}
	if st, _ := os.Stat(p); runtime.GOOS != "windows" && st.Mode().Perm() != 0o640 {
		t.Fatalf("mode %v", st.Mode().Perm())
	}
	entries, _ := os.ReadDir(filepath.Dir(p))
	for _, en := range entries {
		if strings.Contains(en.Name(), ".part-") {
			t.Fatalf("left %s", en.Name())
		}
	}
}

func TestFindAndReplace(t *testing.T) {
	p := writeTemp(t, "f.txt", "one two\nTwo three\ntwo\n")
	h := newHarness(t, 80, 20).open(p)
	h.key(tcell.KeyCtrlF).typ("two")
	h.sees("1 of 3")
	b := h.e.buf()
	if from, to, _ := b.Selection(); from != (Pos{0, 4}) || to != (Pos{0, 7}) {
		t.Fatalf("selected %v-%v", from, to)
	}
	h.key(tcell.KeyDown)
	if from, _, _ := b.Selection(); from != (Pos{1, 0}) {
		t.Fatalf("next %v", from)
	}
	h.key(tcell.KeyEnter)
	if h.e.prompt != nil {
		t.Fatal("prompt open")
	}
	h.key(tcell.KeyF3)
	if from, _, _ := b.Selection(); from != (Pos{2, 0}) {
		t.Fatalf("F3 %v", from)
	}
	// Replace: one, then all.
	h.key(tcell.KeyHome, tcell.ModCtrl)
	h.key(tcell.KeyCtrlR).key(tcell.KeyEnter).typ("2").key(tcell.KeyEnter)
	h.sees("Replace this one?")
	h.typ("n")
	h.sees("Replace this one?")
	h.typ("a")
	if got := b.Text(); got != "one two\n2 three\n2\n" {
		t.Fatalf("%q", got)
	}
	b.Undo()
	if got := b.Text(); got != "one two\nTwo three\ntwo\n" {
		t.Fatalf("all in one step: %q", got)
	}
	// Regular expressions with groups, this case only.
	h.key(tcell.KeyCtrlR).alt('r').alt('c')
	h.key(tcell.KeyCtrlU).typ(`(t)wo`).key(tcell.KeyEnter).typ("$1WO").key(tcell.KeyEnter).typ("a")
	if got := b.Text(); got != "one tWO\nTwo three\ntWO\n" {
		t.Fatalf("%q", got)
	}
}

func TestPasteIsOneStepWithoutAutoIndent(t *testing.T) {
	p := writeTemp(t, "p.go", "func f() {\n}\n")
	h := newHarness(t, 80, 20).open(p)
	h.key(tcell.KeyEnd)
	h.e.handle(tcell.NewEventPaste(true))
	for _, r := range "\n\tx := 1\n\ty := 2" {
		if r == '\n' {
			h.e.handle(tcell.NewEventKey(tcell.KeyEnter, 0, 0))
		} else if r == '\t' {
			h.e.handle(tcell.NewEventKey(tcell.KeyTab, 0, 0))
		} else {
			h.e.handle(tcell.NewEventKey(tcell.KeyRune, r, 0))
		}
	}
	h.e.handle(tcell.NewEventPaste(false))
	b := h.e.buf()
	if got := b.Text(); got != "func f() {\n\tx := 1\n\ty := 2\n}\n" {
		t.Fatalf("%q", got)
	}
	b.Undo()
	if b.Text() != "func f() {\n}\n" {
		t.Fatalf("undo %q", b.Text())
	}
}

func TestEnterIndentsAndOpensBlocks(t *testing.T) {
	p := writeTemp(t, "i.js", "    if (x) {}\n")
	h := newHarness(t, 80, 20).open(p)
	h.key(tcell.KeyEnd).key(tcell.KeyLeft).typ("\nok();")
	b := h.e.buf()
	if got := b.Text(); got != "    if (x) {\n        ok();\n    }\n" {
		t.Fatalf("%q", got)
	}
}

func TestCopyCutPasteLines(t *testing.T) {
	p := writeTemp(t, "l.txt", "a\nb\nc\n")
	h := newHarness(t, 80, 20).open(p)
	b := h.e.buf()
	h.key(tcell.KeyCtrlK) // cut "a"
	if b.Text() != "b\nc\n" {
		t.Fatalf("%q", b.Text())
	}
	h.key(tcell.KeyDown).key(tcell.KeyCtrlV) // above "c"
	if b.Text() != "b\na\nc\n" {
		t.Fatalf("%q", b.Text())
	}
	h.key(tcell.KeyCtrlD)
	if b.Text() != "b\na\nc\nc\n" {
		t.Fatalf("duplicate %q", b.Text())
	}
	h.key(tcell.KeyUp, tcell.ModAlt).key(tcell.KeyUp, tcell.ModAlt)
	if b.Text() != "b\nc\na\nc\n" || b.Cur.Line != 1 {
		t.Fatalf("move up %q", b.Text())
	}
}

func TestCommentAndIndent(t *testing.T) {
	p := writeTemp(t, "c.py", "def f():\n    a = 1\n    b = 2\n")
	h := newHarness(t, 80, 20).open(p)
	b := h.e.buf()
	h.key(tcell.KeyDown).key(tcell.KeyDown, tcell.ModShift).key(tcell.KeyEnd, tcell.ModShift)
	h.key(tcell.KeyCtrlUnderscore)
	if b.Text() != "def f():\n    # a = 1\n    # b = 2\n" {
		t.Fatalf("%q", b.Text())
	}
	h.alt('c')
	if b.Text() != "def f():\n    a = 1\n    b = 2\n" {
		t.Fatalf("%q", b.Text())
	}
	h.key(tcell.KeyTab)
	if b.Text() != "def f():\n        a = 1\n        b = 2\n" {
		t.Fatalf("indent %q", b.Text())
	}
	h.key(tcell.KeyBacktab)
	if b.Text() != "def f():\n    a = 1\n    b = 2\n" {
		t.Fatalf("outdent %q", b.Text())
	}
}

func TestLineEndingsCommand(t *testing.T) {
	p := writeTemp(t, "m.txt", "a\r\nb\nc")
	h := newHarness(t, 80, 20).open(p)
	h.sees("Mixed")
	h.key(tcell.KeyCtrlP).typ("lf")
	h.sees("Line endings: LF")
	h.key(tcell.KeyEnter).key(tcell.KeyCtrlS)
	if disk(t, p) != "a\nb\nc" {
		t.Fatalf("%q", disk(t, p))
	}
}

func TestGoToAndArguments(t *testing.T) {
	var text strings.Builder
	for i := 1; i <= 200; i++ {
		text.WriteString("line\n")
	}
	p := writeTemp(t, "long.txt", text.String())
	h := newHarness(t, 80, 20).open(p)
	h.key(tcell.KeyCtrlG).typ("150:3").key(tcell.KeyEnter)
	if b := h.e.buf(); b.Cur != (Pos{149, 2}) {
		t.Fatalf("at %v", b.Cur)
	}
	h.sees("150 line")
	if got, l, c := splitLineSuffix(p + ":12:3"); got != p || l != 12 || c != 3 {
		t.Fatalf("%s %d %d", got, l, c)
	}
	ts, ro, _, _, err := parseArgs([]string{"-r", "+7", "x.txt", "y.txt:4"})
	if err != nil || !ro || ts[0].line != 7 || ts[1].path != "y.txt" || ts[1].line != 4 {
		t.Fatalf("%+v %v %v", ts, ro, err)
	}
}

func TestWrapAndMouse(t *testing.T) {
	long := strings.Repeat("word ", 30)
	p := writeTemp(t, "w.txt", long+"\nnext\n")
	h := newHarness(t, 40, 12).open(p)
	h.alt('z')
	rows := h.screen()
	if !strings.Contains(rows[2], "word") || strings.Contains(rows[1], "next") {
		t.Fatalf("not wrapped:\n%s", strings.Join(rows, "\n"))
	}
	// Down goes a row within the wrapped line.
	h.key(tcell.KeyDown)
	if b := h.e.buf(); b.Cur.Line != 0 || b.Cur.Col == 0 {
		t.Fatalf("down in a wrapped line: %v", b.Cur)
	}
	// A click on "next".
	for y, r := range h.screen() {
		if i := strings.Index(r, "next"); i >= 0 {
			h.e.handle(tcell.NewEventMouse(i+2, y, tcell.Button1, 0))
			h.e.handle(tcell.NewEventMouse(i+2, y, tcell.ButtonNone, 0))
		}
	}
	if b := h.e.buf(); b.Cur != (Pos{1, 2}) {
		t.Fatalf("click at %v", b.Cur)
	}
}

func TestTabsAndClose(t *testing.T) {
	a := writeTemp(t, "a.txt", "A\n")
	b := writeTemp(t, "b.txt", "B\n")
	h := newHarness(t, 80, 20).open(a).open(b)
	h.sees("a.txt")
	h.sees("b.txt")
	if h.e.cur != 1 {
		t.Fatal("b shown")
	}
	h.alt(',')
	if h.e.cur != 0 {
		t.Fatal("previous")
	}
	h.key(tcell.KeyCtrlW)
	if len(h.e.bufs) != 1 || h.e.buf().Name() != "b.txt" {
		t.Fatal("closed a")
	}
	h.key(tcell.KeyCtrlW)
	if !h.e.quit {
		t.Fatal("closing the last file quits")
	}
}

func TestRecoveryKeepsUnsavedText(t *testing.T) {
	p := writeTemp(t, "r.txt", "x\n")
	h := newHarness(t, 80, 20).open(p)
	h.typ("unsaved ")
	kept := recoverBuffers(h.e.bufs)
	if len(kept) != 1 || kept[0] != p+".tinta-save" || disk(t, kept[0]) != "unsaved x\n" {
		t.Fatalf("%v", kept)
	}
}

func TestReadOnlyAndBinary(t *testing.T) {
	p := writeTemp(t, "bin.dat", "a\x00b")
	h := newHarness(t, 80, 20)
	if err := h.e.Open(p, 0, 0); err != errBinary {
		t.Fatalf("binary: %v", err)
	}
	q := writeTemp(t, "ro.txt", "text\n")
	h.e.viewOnly = true
	h.open(q).typ("x")
	if disk(t, q) != "text\n" || h.e.buf().Text() != "text\n" {
		t.Fatal("changed a read-only file")
	}
	h.sees("read-only")
}

func TestHelpAndPaletteDraw(t *testing.T) {
	h := newHarness(t, 80, 24)
	h.e.NewUntitled(nil)
	h.key(tcell.KeyF1)
	h.sees("tinta-edit — Tinta's editor for the terminal")
	h.key(tcell.KeyEscape).key(tcell.KeyCtrlP).typ("wrap")
	h.sees("Wrap long lines")
	h.key(tcell.KeyEnter)
	if !h.e.wrap {
		t.Fatal("wrap from the palette")
	}
}
