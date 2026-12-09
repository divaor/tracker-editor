package main

import (
	"strings"
	"unicode"

	"github.com/gdamore/tcell/v2"
)

// A line typed at the bottom (find, go to, open, save as).
type Prompt struct {
	Label    string
	Text     []rune
	Cur      int
	Hint     string
	Note     string
	OnDone   func(string)
	OnChange func(string)
	OnCancel func()
	OnKey    func(*tcell.EventKey) bool
	Complete func(string) (string, string)
}

func (p *Prompt) insert(s string) {
	r := []rune(s)
	p.Text = append(p.Text[:p.Cur], append(r, p.Text[p.Cur:]...)...)
	p.Cur += len(r)
	if p.OnChange != nil {
		p.OnChange(string(p.Text))
	}
}

func (p *Prompt) key(e *Editor, ev *tcell.EventKey) {
	if p.OnKey != nil && p.OnKey(ev) {
		return
	}
	changed := false
	switch ev.Key() {
	case tcell.KeyEscape, tcell.KeyCtrlC, tcell.KeyCtrlQ:
		e.prompt = nil
		if p.OnCancel != nil {
			p.OnCancel()
		}
		return
	case tcell.KeyEnter:
		e.prompt = nil
		if p.OnDone != nil {
			p.OnDone(string(p.Text))
		}
		return
	case tcell.KeyTab:
		if p.Complete != nil {
			t, note := p.Complete(string(p.Text))
			p.Text, p.Note = []rune(t), note
			p.Cur = len(p.Text)
		}
	case tcell.KeyRune:
		if ev.Modifiers()&tcell.ModAlt == 0 {
			p.insert(string(ev.Rune()))
		}
		return
	case tcell.KeyBackspace, tcell.KeyBackspace2:
		if p.Cur > 0 {
			p.Text = append(p.Text[:p.Cur-1], p.Text[p.Cur:]...)
			p.Cur--
			changed = true
		}
	case tcell.KeyDelete:
		if p.Cur < len(p.Text) {
			p.Text = append(p.Text[:p.Cur], p.Text[p.Cur+1:]...)
			changed = true
		}
	case tcell.KeyLeft:
		p.Cur = max(p.Cur-1, 0)
	case tcell.KeyRight:
		p.Cur = min(p.Cur+1, len(p.Text))
	case tcell.KeyHome, tcell.KeyCtrlA:
		p.Cur = 0
	case tcell.KeyEnd, tcell.KeyCtrlE:
		p.Cur = len(p.Text)
	case tcell.KeyCtrlU:
		p.Text, p.Cur, changed = p.Text[p.Cur:], 0, true
	case tcell.KeyCtrlK:
		p.Text, changed = p.Text[:p.Cur], true
	case tcell.KeyCtrlV:
		if e.clip != "" {
			p.insert(strings.TrimRight(strings.ReplaceAll(e.clip, "\n", " "), " "))
		}
		return
	}
	if changed && p.OnChange != nil {
		p.OnChange(string(p.Text))
	}
}

// A question with a few answers, each a key.
type Option struct {
	Key   rune
	Label string
	Run   func()
}

type Choice struct {
	Question   string
	Options    []Option
	EnterFirst bool // Enter takes the first option
	OnCancel   func()
}

func (c *Choice) key(e *Editor, ev *tcell.EventKey) {
	switch ev.Key() {
	case tcell.KeyEscape, tcell.KeyCtrlC, tcell.KeyCtrlQ:
		e.choice = nil
		if c.OnCancel != nil {
			c.OnCancel()
		}
		return
	case tcell.KeyEnter:
		if c.EnterFirst && len(c.Options) > 0 {
			e.choice = nil
			c.Options[0].Run()
		}
		return
	case tcell.KeyRune:
		r := unicode.ToLower(ev.Rune())
		for _, o := range c.Options {
			if o.Key == r {
				e.choice = nil
				o.Run()
				return
			}
		}
		if r == 'c' {
			e.choice = nil
			if c.OnCancel != nil {
				c.OnCancel()
			}
		}
	}
}

// ---- The command palette (Ctrl+P) ----

type Palette struct {
	filter []rune
	sel    int
	items  []command
}

func newPalette() *Palette {
	p := &Palette{}
	p.refilter()
	return p
}

func (p *Palette) insert(s string) {
	p.filter = append(p.filter, []rune(strings.ReplaceAll(s, "\n", " "))...)
	p.refilter()
}

func (p *Palette) refilter() {
	words := strings.Fields(strings.ToLower(string(p.filter)))
	p.items = p.items[:0]
	for _, c := range commands {
		text := strings.ToLower(c.label + " " + c.keys + " " + c.id)
		ok := true
		for _, w := range words {
			if !strings.Contains(text, w) {
				ok = false
				break
			}
		}
		if ok {
			p.items = append(p.items, c)
		}
	}
	p.sel = 0
}

func (p *Palette) key(e *Editor, ev *tcell.EventKey) {
	switch ev.Key() {
	case tcell.KeyEscape, tcell.KeyCtrlC, tcell.KeyCtrlP, tcell.KeyCtrlQ:
		e.palette = nil
	case tcell.KeyEnter:
		e.palette = nil
		if p.sel < len(p.items) {
			e.run(p.items[p.sel].id)
		}
	case tcell.KeyUp:
		p.sel = max(p.sel-1, 0)
	case tcell.KeyDown, tcell.KeyTab:
		p.sel = min(p.sel+1, max(len(p.items)-1, 0))
	case tcell.KeyPgUp:
		p.sel = max(p.sel-8, 0)
	case tcell.KeyPgDn:
		p.sel = min(p.sel+8, max(len(p.items)-1, 0))
	case tcell.KeyBackspace, tcell.KeyBackspace2:
		if len(p.filter) > 0 {
			p.filter = p.filter[:len(p.filter)-1]
			p.refilter()
		}
	case tcell.KeyRune:
		p.filter = append(p.filter, ev.Rune())
		p.refilter()
	}
}

// ---- Help (F1) ----

type helpView struct{ top int }

func newHelp() *helpView { return &helpView{} }

var helpText = []string{
	"tinta-edit — Tinta's editor for the terminal",
	"",
	"FILES",
	"  Ctrl+S          Save (a file changed on disk since it was read: you are asked)",
	"                  A file you may not write (/etc/hosts…): Ctrl+S offers to save it",
	"                  as administrator: sudo or doas ask for your password here; Windows",
	"                  asks for permission (UAC) on its own desktop, not over SSH.",
	"  Ctrl+O          Open a file (Tab completes the name)",
	"  Ctrl+N          New file          Ctrl+W   Close this file",
	"  Ctrl+Q          Quit (asks about unsaved changes)",
	"  Alt+, Alt+.     Previous / next file (also Ctrl+PgUp/PgDn, Alt+Left/Right, Alt+1…9)",
	"",
	"EDITING",
	"  Ctrl+Z Ctrl+Y   Undo, redo (also Alt+U, Alt+E)",
	"  Ctrl+C Ctrl+X   Copy, cut: the selection, or the whole line with nothing selected",
	"  Ctrl+V          Paste what was copied here (Ctrl+U too). Text from your computer:",
	"                  the terminal's own paste (Ctrl+Shift+V, right-click…)",
	"  Ctrl+K          Cut the line",
	"  Ctrl+D          Duplicate the line or the selection",
	"  Alt+Up/Down     Move the line (or the lines selected)",
	"  Tab, Shift+Tab  Indent, outdent (the lines selected)",
	"  Ctrl+/ Alt+C    Comment or uncomment the line(s)",
	"  Ctrl+T          Trim spaces at line ends (the selection, else the file)",
	"  Ctrl+Backspace  Delete the word before (Alt+Backspace too); Ctrl+Delete the one after",
	"",
	"SELECTING AND MOVING",
	"  Shift+arrows    Select; Ctrl+arrows go by words; Home goes to the text, then the edge",
	"  Ctrl+A          Select all        Ctrl+L   Select the line (again: the next one too)",
	"  Ctrl+Home/End   The file's start, end      Ctrl+Up/Down  Scroll",
	"  Mouse           Click, drag, double-click a word, triple-click a line, wheel.",
	"                  Alt+M gives the mouse back to the terminal (to select its text).",
	"",
	"FINDING",
	"  Ctrl+F          Find as you type: Enter goes there, ↑ ↓ F3 step, Esc stops",
	"                  Alt+C any case or this case, Alt+R regular expression",
	"  F3, Shift+F3    Next, previous match",
	"  Ctrl+R          Replace: each match asks Yes / No / All",
	"  Ctrl+G          Go to line (120, or 120:5)",
	"",
	"MORE",
	"  Ctrl+P          Every command: wrap, line numbers, line endings (LF, CRLF), encoding",
	"                  (UTF-8, Windows-1252), tabs or spaces, sort, upper and lower case…",
	"  Alt+Z           Wrap long lines    Alt+N  Line numbers",
	"  F1              This help",
	"",
	"FILES AS THEY ARE",
	"  Each line keeps its own ending: a file with CRLF stays CRLF, a mixed one stays mixed",
	"  except for the lines you add (they take the commonest). UTF-8 (with or without a BOM),",
	"  UTF-16 and Windows-1252 are read and written back the same.",
	"  A file is written in place (its owner, permissions and links stay), after the new",
	"  text was written whole beside it. If the connection drops, unsaved text is kept",
	"  beside the file as name.tinta-save.",
	"",
	"FROM THE COMMAND LINE",
	"  tinta-edit file.txt             tinta-edit file.txt:120:5      tinta-edit +120 file.txt",
	"  tinta-edit a.txt b.txt          tinta-edit -r file (read only) command | tinta-edit -",
	"  As $EDITOR (git commit, crontab -e): export EDITOR=tinta-edit",
	"",
	"Esc, q or F1 closes this.",
}

func (h *helpView) key(e *Editor, ev *tcell.EventKey) {
	_, rows := e.s.Size()
	page := max(rows-2, 1)
	switch ev.Key() {
	case tcell.KeyEscape, tcell.KeyF1, tcell.KeyEnter, tcell.KeyCtrlQ, tcell.KeyCtrlC:
		e.help = nil
	case tcell.KeyRune:
		if ev.Rune() == 'q' || ev.Rune() == 'Q' {
			e.help = nil
		} else if ev.Rune() == ' ' {
			h.top += page
		}
	case tcell.KeyUp:
		h.top--
	case tcell.KeyDown:
		h.top++
	case tcell.KeyPgUp:
		h.top -= page
	case tcell.KeyPgDn:
		h.top += page
	case tcell.KeyHome:
		h.top = 0
	case tcell.KeyEnd:
		h.top = len(helpText)
	}
	h.top = min(max(h.top, 0), max(len(helpText)-page, 0))
}
