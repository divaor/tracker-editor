package main

// A buffer: a file's lines, its cursor and selection, and its history. Every change is one
// replace(from, to, fragment): a fragment is lines whose endings travel with them, so undoing
// a change puts back exactly the endings it took (a mixed file stays as it was).

import (
	"path/filepath"
	"time"
	"unicode"
)

type Pos struct{ Line, Col int }

func (a Pos) Less(b Pos) bool { return a.Line < b.Line || (a.Line == b.Line && a.Col < b.Col) }

func order(a, b Pos) (Pos, Pos) {
	if b.Less(a) {
		return b, a
	}
	return a, b
}

// One step of history: what replaced what, and where the cursor was before and after.
type change struct {
	From     Pos
	Removed  []Line
	Inserted []Line
	Before   Pos
	After    Pos
	kind     string // "type", "delete", "" (others never merge)
	at       time.Time
}

type Buffer struct {
	Path     string // "" for one never saved
	Lines    []Line
	Enc      Encoding
	Eol      byte // for new lines
	Mixed    bool
	ReadOnly bool
	NoWrite  bool // this user may not write the file: it saves as administrator (admin.go)
	AsAdmin  bool // saved as administrator once: the next saves go that way without asking
	IsNew    bool // the file is not there yet: saving makes it
	ModTime  time.Time
	Size     int64

	Cur        Pos
	Anchor     *Pos // the other end of the selection
	WantX      int  // the column up and down aim for
	Top        int  // first line shown
	TopSub     int  // first row of it shown, when lines wrap
	Left       int  // columns scrolled sideways, when they do not
	TabSize    int
	UseTabs    bool
	centerNext bool // the next draw puts the cursor a third down when it is off screen

	undo          []change
	redo          []change
	savedAt       int  // len(undo) when saved; -1 when what was saved is no longer in the history
	formatChanged bool // the encoding was changed: saving writes it
	Binary        bool
	lang          *Lang
	hl            *highlightCache
}

func NewBuffer(path string) *Buffer {
	b := &Buffer{Path: path, Lines: []Line{{}}, Eol: newFileEol(path), TabSize: 4}
	b.detectLang()
	return b
}

func (b *Buffer) Name() string {
	if b.Path == "" {
		return "untitled"
	}
	return filepath.Base(b.Path)
}

func (b *Buffer) Modified() bool { return b.savedAt != len(b.undo) || b.formatChanged }

func (b *Buffer) detectLang() {
	b.lang = langFor(b.Path, b.firstLine())
	b.hl = &highlightCache{}
}

func (b *Buffer) firstLine() string {
	if len(b.Lines) == 0 {
		return ""
	}
	return string(b.Lines[0].R)
}

// SetBytes makes the buffer hold a file's bytes (as read, nothing to undo).
func (b *Buffer) SetBytes(data []byte) {
	d := Decode(data)
	if d.Binary {
		b.Lines, b.Binary, b.ReadOnly = []Line{{}}, true, true
		return
	}
	b.Lines, b.Enc, b.Eol, b.Mixed = d.Lines, d.Enc, d.Eol, d.Mixed
	if len(b.Lines) == 1 && len(b.Lines[0].R) == 0 && len(data) == 0 {
		b.Eol = newFileEol(b.Path)
	}
	b.undo, b.redo, b.savedAt = nil, nil, 0
	b.Cur, b.Anchor = Pos{}, nil
	b.UseTabs, b.TabSize = detectIndent(b.Lines, b.TabSize)
	b.detectLang()
}

// ---- Reading positions ----

func (b *Buffer) lineLen(n int) int { return len(b.Lines[n].R) }

func (b *Buffer) clamp(p Pos) Pos {
	if p.Line < 0 {
		return Pos{}
	}
	if p.Line >= len(b.Lines) {
		last := len(b.Lines) - 1
		return Pos{last, b.lineLen(last)}
	}
	if p.Col < 0 {
		p.Col = 0
	}
	if p.Col > b.lineLen(p.Line) {
		p.Col = b.lineLen(p.Line)
	}
	return p
}

// Selection gives the selected range, or ok false.
func (b *Buffer) Selection() (from, to Pos, ok bool) {
	if b.Anchor == nil || *b.Anchor == b.Cur {
		return b.Cur, b.Cur, false
	}
	from, to = order(*b.Anchor, b.Cur)
	return from, to, true
}

// Fragment between two positions (endings included).
func (b *Buffer) Fragment(from, to Pos) []Line {
	from, to = order(b.clamp(from), b.clamp(to))
	if from.Line == to.Line {
		return []Line{{R: clone(b.Lines[from.Line].R[from.Col:to.Col])}}
	}
	out := []Line{{R: clone(b.Lines[from.Line].R[from.Col:]), Eol: b.Lines[from.Line].Eol}}
	for i := from.Line + 1; i < to.Line; i++ {
		out = append(out, Line{R: clone(b.Lines[i].R), Eol: b.Lines[i].Eol})
	}
	out = append(out, Line{R: clone(b.Lines[to.Line].R[:to.Col])})
	return out
}

// FragmentText: a fragment as text with "\n" between its lines.
func FragmentText(frag []Line) string {
	var s []rune
	for i, l := range frag {
		if i > 0 {
			s = append(s, '\n')
		}
		s = append(s, l.R...)
	}
	return string(s)
}

// TextFragment: text (any line endings) as a fragment whose breaks take ending eol.
func TextFragment(text string, eol byte) []Line {
	lines, _ := splitLines([]rune(text))
	for i := range lines {
		if i < len(lines)-1 {
			lines[i].Eol = eol
		}
	}
	return lines
}

// ---- Changing it ----

// replace puts frag in place of from..to and returns where it ends. The line the change
// starts on keeps its place; the ending after the changed stretch stays with what follows it.
func (b *Buffer) replace(from, to Pos, frag []Line) Pos {
	from, to = order(b.clamp(from), b.clamp(to))
	head := clone(b.Lines[from.Line].R[:from.Col])
	tail := clone(b.Lines[to.Line].R[to.Col:])
	tailEol := b.Lines[to.Line].Eol
	if len(frag) == 0 {
		frag = []Line{{}}
	}
	repl := make([]Line, len(frag))
	for i, f := range frag {
		repl[i] = Line{R: clone(f.R), Eol: f.Eol}
	}
	repl[0].R = append(head, repl[0].R...)
	last := len(repl) - 1
	end := Pos{from.Line + last, len(repl[last].R)}
	if last == 0 {
		end.Col = len(repl[0].R)
	}
	repl[last].R = append(repl[last].R, tail...)
	repl[last].Eol = tailEol
	out := make([]Line, 0, len(b.Lines)-(to.Line-from.Line+1)+len(repl))
	out = append(out, b.Lines[:from.Line]...)
	out = append(out, repl...)
	out = append(out, b.Lines[to.Line+1:]...)
	b.Lines = out
	b.hl.dirty(from.Line)
	return end
}

// Edit replaces from..to with frag as one step of history (kind "type" merges with the one
// before it while typing goes on in place).
func (b *Buffer) Edit(from, to Pos, frag []Line, kind string) Pos {
	if b.ReadOnly {
		return b.Cur
	}
	from, to = order(b.clamp(from), b.clamp(to))
	before := b.Cur
	removed := b.Fragment(from, to)
	end := b.replace(from, to, frag)
	c := change{From: from, Removed: removed, Inserted: frag, Before: before, After: end, kind: kind, at: time.Now()}
	b.redo = nil
	if n := len(b.undo); n > 0 && kind != "" && b.savedAt != n {
		p := &b.undo[n-1]
		if p.kind == kind && time.Since(p.at) < 2*time.Second && mergeable(p, &c) {
			p.Inserted = joinFragments(p.Inserted, c.Inserted)
			if kind == "delete" && c.From == p.From {
				p.Removed = joinFragments(p.Removed, c.Removed) // Delete: what follows
			} else {
				p.Removed = joinFragments(c.Removed, p.Removed) // Backspace: what came before
			}
			if kind == "delete" && c.From.Less(p.From) {
				p.From = c.From
			}
			p.After, p.at = c.After, c.at
			b.Cur, b.Anchor = end, nil
			return end
		}
	}
	if b.savedAt > len(b.undo) {
		b.savedAt = -1
	}
	b.undo = append(b.undo, c)
	b.Cur, b.Anchor = end, nil
	return end
}

// Typing goes on where the last typing ended; deleting backwards goes on where it began.
func mergeable(p, c *change) bool {
	switch c.kind {
	case "type":
		return emptyFrag(c.Removed) && len(c.Inserted) == 1 && c.From == p.After && !isBoundary(c.Inserted[0].R)
	case "delete":
		return emptyFrag(c.Inserted) && emptyFrag(p.Inserted) && (endOf(c.From, c.Removed) == p.From || c.From == p.From)
	}
	return false
}

func emptyFrag(f []Line) bool { return len(f) == 0 || (len(f) == 1 && len(f[0].R) == 0) }

func isBoundary(r []rune) bool { return len(r) == 1 && unicode.IsSpace(r[0]) }

func endOf(from Pos, frag []Line) Pos {
	if len(frag) <= 1 {
		n := 0
		if len(frag) == 1 {
			n = len(frag[0].R)
		}
		return Pos{from.Line, from.Col + n}
	}
	return Pos{from.Line + len(frag) - 1, len(frag[len(frag)-1].R)}
}

func joinFragments(a, b []Line) []Line {
	if len(a) == 0 {
		return b
	}
	out := make([]Line, 0, len(a)+len(b))
	for _, l := range a[:len(a)-1] {
		out = append(out, Line{R: clone(l.R), Eol: l.Eol})
	}
	lastA := a[len(a)-1]
	if len(b) == 0 {
		return append(out, Line{R: clone(lastA.R), Eol: lastA.Eol})
	}
	out = append(out, Line{R: append(clone(lastA.R), b[0].R...), Eol: b[0].Eol})
	for _, l := range b[1:] {
		out = append(out, Line{R: clone(l.R), Eol: l.Eol})
	}
	return out
}

func (b *Buffer) Undo() bool {
	n := len(b.undo)
	if n == 0 || b.ReadOnly {
		return false
	}
	c := b.undo[n-1]
	b.undo = b.undo[:n-1]
	b.replace(c.From, endOf(c.From, c.Inserted), c.Removed)
	b.redo = append(b.redo, c)
	b.Cur, b.Anchor = b.clamp(c.Before), nil
	return true
}

func (b *Buffer) Redo() bool {
	n := len(b.redo)
	if n == 0 || b.ReadOnly {
		return false
	}
	c := b.redo[n-1]
	b.redo = b.redo[:n-1]
	b.replace(c.From, endOf(c.From, c.Removed), c.Inserted)
	b.undo = append(b.undo, c)
	b.Cur, b.Anchor = b.clamp(c.After), nil
	return true
}

// Ends the typing run: the next keys start a new step of history.
func (b *Buffer) Seal() {
	if n := len(b.undo); n > 0 {
		b.undo[n-1].kind = ""
	}
}

// Text of the whole buffer (tests, the clipboard).
func (b *Buffer) Text() string {
	var s []rune
	for _, l := range b.Lines {
		s = append(s, l.R...)
		s = append(s, []rune(eolBytes(l.Eol))...)
	}
	return string(s)
}

// detectIndent: tabs when more indented lines start with a tab; else the commonest step of
// spaces (2, 4 or 8), the fallback otherwise.
func detectIndent(lines []Line, fallback int) (bool, int) {
	tabs, spaces := 0, 0
	steps := map[int]int{}
	prev := 0
	for i, l := range lines {
		if i > 2000 {
			break
		}
		if len(l.R) == 0 {
			continue
		}
		if l.R[0] == '\t' {
			tabs++
			continue
		}
		n := 0
		for n < len(l.R) && l.R[n] == ' ' {
			n++
		}
		if n == len(l.R) {
			continue
		}
		if n > 0 {
			spaces++
		}
		if d := n - prev; d >= 2 && d <= 8 {
			steps[d]++
		}
		prev = n
	}
	if tabs > spaces {
		return true, fallback
	}
	best, count := fallback, 0
	for _, d := range []int{2, 4, 8} {
		if steps[d] > count {
			best, count = d, steps[d]
		}
	}
	return false, best
}
