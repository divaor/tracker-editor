package main

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"unicode"

	"github.com/gdamore/tcell/v2"
)

// ---- Moving ----

// move runs a cursor move: with shift it selects from where the cursor was, without it the
// selection goes.
func (e *Editor) move(shift bool, fn func()) {
	b := e.buf()
	if shift && b.Anchor == nil {
		a := b.Cur
		b.Anchor = &a
	}
	e.keepX = false
	fn()
	b.Cur = b.clamp(b.Cur)
	if !shift {
		b.Anchor = nil
	}
	if !e.keepX {
		b.WantX = -1
	}
}

func (e *Editor) charMove(dir int) {
	b := e.buf()
	switch {
	case dir < 0 && b.Cur.Col > 0:
		b.Cur.Col--
	case dir < 0 && b.Cur.Line > 0:
		b.Cur = Pos{b.Cur.Line - 1, b.lineLen(b.Cur.Line - 1)}
	case dir > 0 && b.Cur.Col < b.lineLen(b.Cur.Line):
		b.Cur.Col++
	case dir > 0 && b.Cur.Line < len(b.Lines)-1:
		b.Cur = Pos{b.Cur.Line + 1, 0}
	}
}

func runeClass(r rune) int {
	switch {
	case unicode.IsSpace(r):
		return 0
	case r == '_' || unicode.IsLetter(r) || unicode.IsDigit(r):
		return 1
	}
	return 2
}

func (e *Editor) wordMove(dir int) {
	b := e.buf()
	r := b.Lines[b.Cur.Line].R
	c := b.Cur.Col
	if dir < 0 {
		if c == 0 {
			e.charMove(-1)
			return
		}
		for c > 0 && runeClass(r[c-1]) == 0 {
			c--
		}
		if c > 0 {
			k := runeClass(r[c-1])
			for c > 0 && runeClass(r[c-1]) == k {
				c--
			}
		}
	} else {
		if c == len(r) {
			e.charMove(1)
			return
		}
		k := runeClass(r[c])
		for c < len(r) && runeClass(r[c]) == k && k != 0 {
			c++
		}
		for c < len(r) && runeClass(r[c]) == 0 {
			c++
		}
	}
	b.Cur.Col = c
}

// wordAround: the word (or run of marks or spaces) at col.
func wordAround(r []rune, col int) (int, int) {
	if len(r) == 0 {
		return 0, 0
	}
	if col >= len(r) {
		col = len(r) - 1
	}
	k := runeClass(r[col])
	from, to := col, col
	for from > 0 && runeClass(r[from-1]) == k {
		from--
	}
	for to < len(r) && runeClass(r[to]) == k {
		to++
	}
	return from, to
}

// vertical moves a line (a row, when lines wrap), keeping the column it aimed for.
func (e *Editor) vertical(dir int) {
	b := e.buf()
	e.keepX = true
	tab := b.TabSize
	r := b.Lines[b.Cur.Line].R
	if e.wrap && e.textW > 0 {
		starts := wrapRows(r, e.textW, tab)
		k := rowOf(starts, b.Cur.Col)
		if b.WantX < 0 {
			b.WantX = vcolOf(r, b.Cur.Col, tab) - vcolOf(r, starts[k], tab)
		}
		line, row := b.Cur.Line, k+dir
		if row < 0 {
			if line == 0 {
				b.Cur.Col = 0
				return
			}
			line--
			row = len(wrapRows(b.Lines[line].R, e.textW, tab)) - 1
		} else if row >= len(starts) {
			if line == len(b.Lines)-1 {
				b.Cur.Col = len(r)
				return
			}
			line, row = line+1, 0
		}
		lr := b.Lines[line].R
		st := wrapRows(lr, e.textW, tab)
		col := colAtV(lr, vcolOf(lr, st[row], tab)+b.WantX, tab)
		if col < st[row] {
			col = st[row]
		}
		if row+1 < len(st) && col >= st[row+1] {
			col = st[row+1] - 1
		}
		b.Cur = Pos{line, col}
		return
	}
	if b.WantX < 0 {
		b.WantX = vcolOf(r, b.Cur.Col, tab)
	}
	n := b.Cur.Line + dir
	switch {
	case n < 0:
		b.Cur.Col = 0
	case n >= len(b.Lines):
		b.Cur.Col = len(r)
	default:
		b.Cur = Pos{n, colAtV(b.Lines[n].R, b.WantX, tab)}
	}
}

func (e *Editor) page(dir int) {
	n := max(e.textRows-1, 1)
	e.scrollBy(dir * n)
	for i := 0; i < n; i++ {
		e.vertical(dir)
	}
	e.follow = true
}

// scroll: Ctrl+Up/Down move the view a line; the cursor stays unless it would leave it.
func (e *Editor) scroll(dir int) {
	e.scrollBy(dir)
	e.follow = false
}

// scrollBy moves the first row shown by n rows.
func (e *Editor) scrollBy(n int) {
	b := e.buf()
	e.follow = false
	if !e.wrap || e.textW <= 0 {
		b.Top = min(max(b.Top+n, 0), max(len(b.Lines)-1, 0))
		b.TopSub = 0
		return
	}
	for n > 0 {
		rows := len(wrapRows(b.Lines[b.Top].R, e.textW, b.TabSize))
		if b.TopSub+1 < rows {
			b.TopSub++
		} else if b.Top < len(b.Lines)-1 {
			b.Top, b.TopSub = b.Top+1, 0
		} else {
			break
		}
		n--
	}
	for n < 0 {
		if b.TopSub > 0 {
			b.TopSub--
		} else if b.Top > 0 {
			b.Top--
			b.TopSub = len(wrapRows(b.Lines[b.Top].R, e.textW, b.TabSize)) - 1
		} else {
			break
		}
		n++
	}
}

// ---- Typing ----

func (e *Editor) readOnly() bool {
	b := e.buf()
	if b.ReadOnly {
		if b.Binary {
			e.fail("This file is not text: tinta-edit only shows it.")
		} else {
			e.fail("%s is read-only here. Save as (Ctrl+P) writes a copy elsewhere.", b.Name())
		}
		return true
	}
	return false
}

// insertText puts text in place of the selection (its breaks take the file's ending).
func (e *Editor) insertText(text, kind string) {
	if e.readOnly() {
		return
	}
	b := e.buf()
	from, to, _ := b.Selection()
	b.Edit(from, to, TextFragment(text, b.Eol), kind)
	e.follow = true
}

func (e *Editor) typeRune(r rune) {
	if e.readOnly() {
		return
	}
	b := e.buf()
	if _, _, ok := b.Selection(); ok {
		b.Seal()
		e.insertText(string(r), "")
		return
	}
	e.insertText(string(r), "type")
}

func (e *Editor) indentUnit() string {
	b := e.buf()
	if b.UseTabs {
		return "\t"
	}
	return strings.Repeat(" ", b.TabSize)
}

func (e *Editor) newline() {
	if e.readOnly() {
		return
	}
	b := e.buf()
	from, _, _ := b.Selection()
	r := b.Lines[from.Line].R
	ind := string(r[:min(firstNonSpace(r), from.Col)])
	before := strings.TrimRight(string(r[:from.Col]), " \t")
	after := strings.TrimLeft(string(r[from.Col:]), " \t")
	name := ""
	if b.lang != nil {
		name = b.lang.Name
	}
	opens := strings.HasSuffix(before, "{") || strings.HasSuffix(before, "[") || strings.HasSuffix(before, "(") ||
		(strings.HasSuffix(before, ":") && (name == "Python" || name == "YAML"))
	text := "\n" + ind
	if opens && name != "Plain text" && name != "Markdown" {
		text += e.indentUnit()
		if closes := len(after) > 0 && strings.ContainsRune("}])", rune(after[0])); closes {
			b.Seal()
			e.insertText(text+"\n"+ind, "")
			b.Cur = Pos{from.Line + 1, len([]rune(text)) - 1}
			b.Seal()
			return
		}
	}
	b.Seal()
	e.insertText(text, "")
	b.Seal()
}

// selectedLines: the lines a selection touches (one ending at a line's start leaves it out).
func (b *Buffer) selectedLines() (int, int, bool) {
	from, to, ok := b.Selection()
	if !ok {
		return b.Cur.Line, b.Cur.Line, false
	}
	last := to.Line
	if to.Col == 0 && last > from.Line {
		last--
	}
	return from.Line, last, true
}

// replaceLines swaps lines s..t for others as one step; endings stay where they were.
func (e *Editor) replaceLines(s, t int, lines [][]rune, kind string) {
	b := e.buf()
	frag := make([]Line, len(lines))
	for i, r := range lines {
		frag[i].R = r
		if i < len(lines)-1 {
			if s+i < t {
				frag[i].Eol = b.Lines[s+i].Eol
			} else if b.Lines[t].Eol != EolNone {
				frag[i].Eol = b.Lines[t].Eol
			} else {
				frag[i].Eol = b.Eol
			}
		}
	}
	b.Seal()
	b.Edit(Pos{s, 0}, Pos{t, b.lineLen(t)}, frag, kind)
	b.Seal()
	e.follow = true
}

func (b *Buffer) lineCopies(s, t int) [][]rune {
	out := make([][]rune, 0, t-s+1)
	for i := s; i <= t; i++ {
		out = append(out, clone(b.Lines[i].R))
	}
	return out
}

// tab indents (or with outdent, takes indentation off) the lines selected, else types an indent.
func (e *Editor) tab(outdent bool) {
	if e.readOnly() {
		return
	}
	b := e.buf()
	s, t, sel := b.selectedLines()
	if !outdent && !(sel && t > s) {
		if b.UseTabs {
			e.insertText("\t", "type")
		} else {
			v := vcolOf(b.Lines[b.Cur.Line].R, b.Cur.Col, b.TabSize)
			e.insertText(strings.Repeat(" ", b.TabSize-v%b.TabSize), "type")
		}
		return
	}
	anchor, cur := b.Anchor, b.Cur
	lines := b.lineCopies(s, t)
	unit := []rune(e.indentUnit())
	shift := make([]int, len(lines))
	for i, r := range lines {
		if outdent {
			n := 0
			for n < len(r) && n < b.TabSize && r[n] == ' ' {
				n++
			}
			if n == 0 && len(r) > 0 && r[0] == '\t' {
				n = 1
			}
			lines[i], shift[i] = r[n:], -n
		} else if len(r) > 0 {
			lines[i], shift[i] = append(append([]rune{}, unit...), r...), len(unit)
		}
	}
	e.replaceLines(s, t, lines, "")
	at := func(p Pos) Pos {
		if p.Line >= s && p.Line <= t {
			p.Col = max(p.Col+shift[p.Line-s], 0)
		}
		return b.clamp(p)
	}
	b.Cur = at(cur)
	if anchor != nil {
		a := at(*anchor)
		b.Anchor = &a
	}
}

func (e *Editor) backspace() {
	if e.readOnly() {
		return
	}
	b := e.buf()
	if from, to, ok := b.Selection(); ok {
		b.Seal()
		b.Edit(from, to, nil, "")
		e.follow = true
		return
	}
	p := b.Cur
	switch {
	case p.Col > 0:
		r := b.Lines[p.Line].R
		n := 1
		if !b.UseTabs && firstNonSpace(r) >= p.Col && r[p.Col-1] == ' ' {
			v := vcolOf(r, p.Col, b.TabSize)
			n = (v-1)%b.TabSize + 1
			n = min(n, p.Col)
		}
		b.Edit(Pos{p.Line, p.Col - n}, p, nil, "delete")
	case p.Line > 0:
		b.Edit(Pos{p.Line - 1, b.lineLen(p.Line - 1)}, p, nil, "delete")
	}
	e.follow = true
}

func (e *Editor) deleteForward() {
	if e.readOnly() {
		return
	}
	b := e.buf()
	if from, to, ok := b.Selection(); ok {
		b.Seal()
		b.Edit(from, to, nil, "")
		e.follow = true
		return
	}
	p := b.Cur
	switch {
	case p.Col < b.lineLen(p.Line):
		b.Edit(p, Pos{p.Line, p.Col + 1}, nil, "delete")
	case p.Line < len(b.Lines)-1:
		b.Edit(p, Pos{p.Line + 1, 0}, nil, "delete")
	}
	e.follow = true
}

func (e *Editor) deleteWord(dir int) {
	if e.readOnly() {
		return
	}
	b := e.buf()
	if _, _, ok := b.Selection(); ok {
		e.deleteForward()
		return
	}
	start := b.Cur
	e.wordMove(dir)
	end := b.Cur
	b.Cur = start
	b.Seal()
	b.Edit(start, end, nil, "")
	b.Seal()
	e.follow = true
}

// moveLines moves the lines selected (or the cursor's) up or down past their neighbor.
func (e *Editor) moveLines(dir int) {
	if e.readOnly() {
		return
	}
	b := e.buf()
	s, t, _ := b.selectedLines()
	if (dir < 0 && s == 0) || (dir > 0 && t >= len(b.Lines)-1) {
		return
	}
	anchor, cur := b.Anchor, b.Cur
	block := b.lineCopies(s, t)
	var lines [][]rune
	if dir < 0 {
		lines = append(block, clone(b.Lines[s-1].R))
		e.replaceLines(s-1, t, lines, "")
	} else {
		lines = append([][]rune{clone(b.Lines[t+1].R)}, block...)
		e.replaceLines(s, t+1, lines, "")
	}
	b.Cur = b.clamp(Pos{cur.Line + dir, cur.Col})
	if anchor != nil {
		a := b.clamp(Pos{anchor.Line + dir, anchor.Col})
		b.Anchor = &a
	}
}

// ---- The clipboard ----

func (e *Editor) setClip(text string, lines bool) {
	e.clip, e.clipLine = text, lines
	e.s.SetClipboard([]byte(text)) // the terminal's own clipboard, where it takes OSC 52
}

func (e *Editor) copy(cut bool) {
	b := e.buf()
	if from, to, ok := b.Selection(); ok {
		e.setClip(FragmentText(b.Fragment(from, to)), false)
		if cut && !e.readOnly() {
			b.Seal()
			b.Edit(from, to, nil, "")
			b.Seal()
			e.follow = true
		}
		return
	}
	// Nothing selected: the whole line.
	l := b.Cur.Line
	e.setClip(string(b.Lines[l].R)+"\n", true)
	if !cut || e.readOnly() {
		return
	}
	b.Seal()
	switch {
	case l < len(b.Lines)-1:
		b.Edit(Pos{l, 0}, Pos{l + 1, 0}, nil, "")
	case l > 0:
		b.Edit(Pos{l - 1, b.lineLen(l - 1)}, Pos{l, b.lineLen(l)}, nil, "")
		b.Cur = Pos{l - 1, 0}
	default:
		b.Edit(Pos{0, 0}, Pos{0, b.lineLen(0)}, nil, "")
	}
	b.Cur = b.clamp(Pos{b.Cur.Line, firstNonSpace(b.Lines[b.Cur.Line].R)})
	b.Seal()
	e.follow = true
}

func (e *Editor) pasteClip() {
	if e.clip == "" {
		e.say("The clipboard is empty. To paste from your computer, use the terminal's own paste.")
		return
	}
	if e.readOnly() {
		return
	}
	b := e.buf()
	b.Seal()
	if _, _, ok := b.Selection(); !ok && e.clipLine {
		col := b.Cur.Col
		at := Pos{b.Cur.Line, 0}
		b.Edit(at, at, TextFragment(e.clip, b.Eol), "")
		b.Cur = b.clamp(Pos{b.Cur.Line, col})
	} else {
		e.insertText(e.clip, "")
	}
	b.Seal()
	e.follow = true
}

func (e *Editor) duplicate() {
	if e.readOnly() {
		return
	}
	b := e.buf()
	b.Seal()
	if from, to, ok := b.Selection(); ok {
		frag := b.Fragment(from, to)
		b.Edit(to, to, frag, "")
		a := to
		b.Anchor = &a
	} else {
		l := b.Cur.Line
		eol := b.Lines[l].Eol
		if eol == EolNone {
			eol = b.Eol
		}
		col := b.Cur.Col
		end := Pos{l, b.lineLen(l)}
		b.Edit(end, end, []Line{{Eol: eol}, {R: clone(b.Lines[l].R)}}, "")
		b.Cur = Pos{l + 1, col}
	}
	b.Seal()
	e.follow = true
}

// comment puts the language's comment mark before the lines (or takes it off when all have it).
func (e *Editor) comment() {
	if e.readOnly() {
		return
	}
	b := e.buf()
	l := b.lang
	open, close := "", ""
	switch {
	case l != nil && len(l.LineComment) > 0:
		open = strings.TrimRight(l.LineComment[0], " ")
		if l.Name == "Batch" {
			open = "REM"
		}
	case l != nil && len(l.BlockComments) > 0:
		open, close = l.BlockComments[0][0], l.BlockComments[0][1]
	default:
		open = "#"
	}
	s, t, _ := b.selectedLines()
	lines := b.lineCopies(s, t)
	all, indent := true, -1
	for _, r := range lines {
		text := strings.TrimSpace(string(r))
		if text == "" {
			continue
		}
		if !strings.HasPrefix(strings.ToUpper(text), strings.ToUpper(open)) || (close != "" && !strings.HasSuffix(text, close)) {
			all = false
		}
		if n := firstNonSpace(r); indent < 0 || n < indent {
			indent = n
		}
	}
	if indent < 0 {
		return
	}
	anchor, cur := b.Anchor, b.Cur
	for i, r := range lines {
		if strings.TrimSpace(string(r)) == "" {
			continue
		}
		str := string(r)
		if all {
			n := firstNonSpace(r)
			head, rest := string(r[:n]), string(r[n:])
			rest = rest[len(open):]
			rest = strings.TrimPrefix(rest, " ")
			if close != "" {
				rest = strings.TrimSuffix(strings.TrimSuffix(rest, close), " ")
			}
			str = head + rest
		} else {
			str = string(r[:indent]) + open + " " + string(r[indent:])
			if close != "" {
				str += " " + close
			}
		}
		lines[i] = []rune(str)
	}
	e.replaceLines(s, t, lines, "")
	b.Cur, b.Anchor = b.clamp(cur), nil
	if anchor != nil {
		a := b.clamp(*anchor)
		b.Anchor = &a
	}
}

// transformLines changes the selected lines (all of them with nothing selected) by fn.
func (e *Editor) transformLines(fn func([][]rune) [][]rune, what string) {
	if e.readOnly() {
		return
	}
	b := e.buf()
	s, t, sel := b.selectedLines()
	if !sel {
		s, t = 0, len(b.Lines)-1
	}
	before := b.lineCopies(s, t)
	after := fn(b.lineCopies(s, t))
	same := len(before) == len(after)
	for i := 0; same && i < len(before); i++ {
		same = string(before[i]) == string(after[i])
	}
	if same {
		e.say("Nothing to %s.", what)
		return
	}
	cur := b.Cur
	e.replaceLines(s, t, after, "")
	b.Cur, b.Anchor = b.clamp(cur), nil
	if sel {
		a := Pos{s, 0}
		b.Anchor, b.Cur = &a, b.clamp(Pos{s + len(after) - 1, len(after[len(after)-1])})
	}
}

func (e *Editor) changeCase(upper bool) {
	b := e.buf()
	from, to, ok := b.Selection()
	if !ok {
		from, to = wordPos(b)
	}
	if from == to || e.readOnly() {
		return
	}
	frag := b.Fragment(from, to)
	for i := range frag {
		for j, r := range frag[i].R {
			if upper {
				frag[i].R[j] = unicode.ToUpper(r)
			} else {
				frag[i].R[j] = unicode.ToLower(r)
			}
		}
	}
	b.Seal()
	b.Edit(from, to, frag, "")
	a := from
	b.Anchor = &a
	b.Seal()
}

func wordPos(b *Buffer) (Pos, Pos) {
	r := b.Lines[b.Cur.Line].R
	f, t := wordAround(r, b.Cur.Col)
	return Pos{b.Cur.Line, f}, Pos{b.Cur.Line, t}
}

// setEndings makes every line end with eol (one step, undone as one).
func (e *Editor) setEndings(eol byte) {
	if e.readOnly() {
		return
	}
	b := e.buf()
	n := 0
	for i, l := range b.Lines {
		if i < len(b.Lines)-1 && l.Eol != eol {
			n++
		}
	}
	b.Eol, b.Mixed = eol, false
	if n == 0 {
		e.say("Every line already ends with %s.", eolName(eol))
		return
	}
	frag := make([]Line, len(b.Lines))
	for i, l := range b.Lines {
		frag[i] = Line{R: clone(l.R)}
		if i < len(b.Lines)-1 {
			frag[i].Eol = eol
		}
	}
	cur := b.Cur
	b.Seal()
	b.Edit(Pos{}, Pos{len(b.Lines) - 1, b.lineLen(len(b.Lines) - 1)}, frag, "")
	b.Seal()
	b.Cur = b.clamp(cur)
	e.say("%d lines now end with %s; save to keep it.", n, eolName(eol))
}

func (e *Editor) setEncoding(enc Encoding) {
	b := e.buf()
	if b.Enc == enc {
		e.say("It is %s already.", enc)
		return
	}
	if enc == EncCP1252 {
		if _, err := Encode(b.Lines, enc); err != nil {
			e.fail("%v: it stays %s.", err, b.Enc)
			return
		}
	}
	b.Enc, b.formatChanged = enc, true
	e.say("Saved as %s from now on; save to write it.", enc)
}

// ---- Commands (the palette lists them) ----

type command struct {
	id, label, keys string
}

var commands = []command{
	{"save", "Save", "Ctrl+S"},
	{"save-as", "Save as…", ""},
	{"open", "Open a file…", "Ctrl+O"},
	{"new", "New file", "Ctrl+N"},
	{"close", "Close this file", "Ctrl+W"},
	{"quit", "Quit", "Ctrl+Q"},
	{"find", "Find", "Ctrl+F"},
	{"find-next", "Find next", "F3"},
	{"find-previous", "Find previous", "Shift+F3"},
	{"replace", "Replace", "Ctrl+R"},
	{"goto", "Go to line", "Ctrl+G"},
	{"undo", "Undo", "Ctrl+Z"},
	{"redo", "Redo", "Ctrl+Y"},
	{"copy", "Copy (the line, with nothing selected)", "Ctrl+C"},
	{"cut", "Cut (the line, with nothing selected)", "Ctrl+X / Ctrl+K"},
	{"paste", "Paste", "Ctrl+V / Ctrl+U"},
	{"select-all", "Select all", "Ctrl+A"},
	{"select-line", "Select the line", "Ctrl+L"},
	{"duplicate", "Duplicate the line or selection", "Ctrl+D"},
	{"delete-line", "Delete the line", ""},
	{"move-up", "Move the line up", "Alt+Up"},
	{"move-down", "Move the line down", "Alt+Down"},
	{"comment", "Comment or uncomment", "Ctrl+/ or Alt+C"},
	{"indent", "Indent", "Tab"},
	{"outdent", "Outdent", "Shift+Tab"},
	{"upper", "Upper case", ""},
	{"lower", "Lower case", ""},
	{"sort", "Sort lines", ""},
	{"trim", "Trim spaces at line ends", "Ctrl+T"},
	{"wrap", "Wrap long lines on/off", "Alt+Z"},
	{"numbers", "Line numbers on/off", "Alt+N"},
	{"mouse", "Mouse on/off (off: the terminal selects)", "Alt+M"},
	{"eol-lf", "Line endings: LF (Linux, macOS)", ""},
	{"eol-crlf", "Line endings: CRLF (Windows)", ""},
	{"enc-utf8", "Encoding: UTF-8", ""},
	{"enc-utf8bom", "Encoding: UTF-8 with BOM", ""},
	{"enc-cp1252", "Encoding: Windows-1252", ""},
	{"indent-spaces", "Indent with spaces", ""},
	{"indent-tabs", "Indent with tabs", ""},
	{"tab-2", "Tab size 2", ""},
	{"tab-4", "Tab size 4", ""},
	{"tab-8", "Tab size 8", ""},
	{"reload", "Read the file again from disk", ""},
	{"next-tab", "Next file", "Alt+. / Ctrl+PgDn"},
	{"prev-tab", "Previous file", "Alt+, / Ctrl+PgUp"},
	{"help", "Help", "F1"},
}

func (e *Editor) run(id string) {
	b := e.buf()
	switch id {
	case "save":
		e.save(b, func() {})
	case "save-as":
		e.saveAs(b, func() {})
	case "open":
		e.openPrompt()
	case "new":
		e.NewUntitled(nil)
	case "close":
		e.closeBuffer(e.cur)
	case "quit":
		e.quitAll()
	case "find":
		e.findPrompt()
	case "find-next", "find-previous":
		e.findStep(map[bool]int{true: 1, false: -1}[id == "find-next"])
	case "replace":
		e.replacePrompt()
	case "goto":
		e.gotoPrompt()
	case "undo":
		if b.Undo() {
			e.follow = true
		} else {
			e.say("Nothing to undo.")
		}
	case "redo":
		if b.Redo() {
			e.follow = true
		} else {
			e.say("Nothing to redo.")
		}
	case "copy":
		e.copy(false)
		e.say("Copied.")
	case "cut", "cut-line":
		if id == "cut-line" {
			b.Anchor = nil
		}
		e.copy(true)
	case "paste":
		e.pasteClip()
	case "select-all":
		a := Pos{}
		b.Anchor, b.Cur = &a, b.clamp(Pos{len(b.Lines), 0})
	case "select-line":
		s, t, sel := b.selectedLines()
		if sel {
			t++
		}
		a := Pos{s, 0}
		b.Anchor = &a
		if t+1 < len(b.Lines) {
			b.Cur = Pos{t + 1, 0}
		} else {
			b.Cur = Pos{len(b.Lines) - 1, b.lineLen(len(b.Lines) - 1)}
		}
		e.follow = true
	case "duplicate":
		e.duplicate()
	case "delete-line":
		clip, line := e.clip, e.clipLine
		b.Anchor = nil
		e.copy(true)
		e.clip, e.clipLine = clip, line
	case "move-up", "move-down":
		e.moveLines(map[bool]int{true: -1, false: 1}[id == "move-up"])
	case "comment":
		e.comment()
	case "indent", "outdent":
		if _, _, ok := b.Selection(); !ok {
			a := Pos{b.Cur.Line, 0}
			b.Anchor = &a
			b.Cur = Pos{b.Cur.Line, b.lineLen(b.Cur.Line)}
			e.tab(id == "outdent")
			b.Anchor = nil
			b.Cur.Col = b.lineLen(b.Cur.Line)
		} else {
			e.tab(id == "outdent")
		}
	case "upper", "lower":
		e.changeCase(id == "upper")
	case "sort":
		e.transformLines(func(l [][]rune) [][]rune {
			sort.SliceStable(l, func(i, j int) bool { return string(l[i]) < string(l[j]) })
			return l
		}, "sort")
	case "trim":
		e.transformLines(func(l [][]rune) [][]rune {
			for i, r := range l {
				l[i] = []rune(strings.TrimRight(string(r), " \t"))
			}
			return l
		}, "trim")
	case "wrap":
		e.wrap = !e.wrap
		b.TopSub, b.Left = 0, 0
		e.follow = true
		e.say("Wrapping long lines: %s.", onOff(e.wrap))
	case "numbers":
		e.numbers = !e.numbers
	case "mouse":
		e.mouse = !e.mouse
		if e.mouse {
			e.s.EnableMouse(tcell.MouseButtonEvents | tcell.MouseDragEvents)
			e.say("The mouse is tinta-edit's: Shift+drag still selects in most terminals.")
		} else {
			e.s.DisableMouse()
			e.say("The mouse is the terminal's: drag to select and copy as usual.")
		}
	case "eol-lf":
		e.setEndings(EolLF)
	case "eol-crlf":
		e.setEndings(EolCRLF)
	case "enc-utf8":
		e.setEncoding(EncUTF8)
	case "enc-utf8bom":
		e.setEncoding(EncUTF8BOM)
	case "enc-cp1252":
		e.setEncoding(EncCP1252)
	case "indent-spaces", "indent-tabs":
		b.UseTabs = id == "indent-tabs"
		e.say("Indenting with %s.", map[bool]string{true: "tabs", false: fmt.Sprintf("%d spaces", b.TabSize)}[b.UseTabs])
	case "tab-2", "tab-4", "tab-8":
		b.TabSize = int(id[4] - '0')
		e.say("Tab size %d.", b.TabSize)
	case "reload":
		e.reload(b)
	case "next-tab":
		e.switchTab(1)
	case "prev-tab":
		e.switchTab(-1)
	case "palette":
		e.palette = newPalette()
	case "help":
		e.help = newHelp()
	}
}

func onOff(on bool) string {
	if on {
		return "on"
	}
	return "off"
}

// ---- Saving and opening ----

func (e *Editor) save(b *Buffer, then func()) {
	if b.Binary {
		e.fail("This file is not text: tinta-edit does not save it.")
		return
	}
	if b.Path == "" {
		e.saveAs(b, then)
		return
	}
	e.write(b, b.Path, false, then)
}

func (e *Editor) write(b *Buffer, path string, force bool, then func()) {
	err := b.Save(path, force)
	var un ErrUnencodable
	switch {
	case err == nil:
		e.say("Saved %s (%d lines, %s, %s).", home(b.Path), len(b.Lines), b.Enc, eolLabel(b))
		then()
	case err == errChanged:
		e.choice = &Choice{
			Question: fmt.Sprintf("%s changed on disk since it was read.", b.Name()),
			Options: []Option{
				{Key: 'o', Label: "Overwrite it", Run: func() { e.write(b, path, true, then) }},
				{Key: 'r', Label: "Read it again (your changes go)", Run: func() { e.reload(b) }},
			},
		}
	case asUnencodable(err, &un):
		e.choice = &Choice{
			Question: fmt.Sprintf("Windows-1252 cannot hold %q. Save as UTF-8?", string(un.Cannot)),
			Options: []Option{
				{Key: 'y', Label: "Yes, UTF-8", Run: func() { b.Enc = EncUTF8; e.write(b, path, force, then) }},
			},
		}
	case os.IsPermission(err) || strings.Contains(err.Error(), "permission denied") || strings.Contains(err.Error(), "Access is denied"):
		way := findAdminWay()
		// Saved as administrator before: again, without asking (sudo may remember the password).
		if way.How != "" && b.AsAdmin && samePath(path, b.Path) {
			e.writeAdmin(b, way, force, then)
			return
		}
		question := fmt.Sprintf("You may not write %s.", home(path))
		var options []Option
		if way.How != "" && samePath(path, b.Path) {
			options = append(options, Option{Key: 'a', Label: way.label(), Run: func() { e.writeAdmin(b, way, force, then) }})
		} else if way.Why != "" {
			question = fmt.Sprintf("You may not write %s (%s).", home(path), way.Why)
		}
		options = append(options, Option{Key: 's', Label: "Save as…", Run: func() { e.saveAs(b, then) }})
		e.choice = &Choice{Question: question, Options: options, EnterFirst: true}
	default:
		e.fail("Not saved: %v", err)
	}
}

// writeAdmin saves b through sudo, doas or UAC. sudo and doas ask for the password in the
// terminal, so the screen is suspended meanwhile (the terminal as it was before tinta-edit).
func (e *Editor) writeAdmin(b *Buffer, way adminWay, force bool, then func()) {
	var err error
	if way.How == "uac" {
		e.say("Windows asks for permission to save %s…", b.Name())
		e.draw()
		err = b.SaveAsAdmin(way, force, nil)
	} else {
		suspended := e.s.Suspend() == nil
		if suspended {
			fmt.Fprintf(os.Stderr, "\r\nSaving %s as administrator (%s)…\r\n", home(b.Path), way.How)
			err = b.SaveAsAdmin(way, force, os.Stderr)
			e.s.Resume()
		} else {
			err = b.SaveAsAdmin(way, force, nil)
		}
	}
	var un ErrUnencodable
	switch {
	case err == nil:
		e.say("Saved %s as administrator (%d lines, %s, %s).", home(b.Path), len(b.Lines), b.Enc, eolLabel(b))
		then()
	case err == errChanged:
		e.choice = &Choice{
			Question: fmt.Sprintf("%s changed on disk since it was read.", b.Name()),
			Options: []Option{
				{Key: 'o', Label: "Overwrite it", Run: func() { e.writeAdmin(b, way, true, then) }},
				{Key: 'r', Label: "Read it again (your changes go)", Run: func() { e.reload(b) }},
			},
		}
	case asUnencodable(err, &un):
		e.choice = &Choice{
			Question: fmt.Sprintf("Windows-1252 cannot hold %q. Save as UTF-8?", string(un.Cannot)),
			Options: []Option{
				{Key: 'y', Label: "Yes, UTF-8", Run: func() { b.Enc = EncUTF8; e.writeAdmin(b, way, force, then) }},
			},
		}
	case err == errDeclined:
		e.fail("Not saved: no permission was given.")
	default:
		e.fail("Not saved as administrator: %v", err)
	}
}

func asUnencodable(err error, out *ErrUnencodable) bool {
	u, ok := err.(ErrUnencodable)
	if ok {
		*out = u
	}
	return ok
}

func eolLabel(b *Buffer) string {
	if b.Mixed {
		return "mixed endings"
	}
	return eolName(b.Eol)
}

func (e *Editor) saveAs(b *Buffer, then func()) {
	start := b.Path
	if start == "" {
		wd, _ := os.Getwd()
		start = wd + string(filepath.Separator)
	}
	e.prompt = &Prompt{
		Label:    "Save as: ",
		Text:     []rune(start),
		Cur:      len([]rune(start)),
		Complete: completePath,
		OnDone: func(text string) {
			p := expandHome(strings.TrimSpace(text))
			if p == "" {
				return
			}
			if abs, err := filepath.Abs(p); err == nil {
				p = abs
			}
			if st, err := os.Stat(p); err == nil && st.IsDir() {
				e.fail("%s is a folder.", home(p))
				return
			}
			if _, err := os.Stat(p); err == nil && !samePath(p, b.Path) {
				e.choice = &Choice{
					Question: fmt.Sprintf("%s is there already. Replace it?", home(p)),
					Options:  []Option{{Key: 'y', Label: "Replace it", Run: func() { e.write(b, p, true, then) }}},
				}
				return
			}
			e.write(b, p, samePath(p, b.Path), then)
		},
	}
}

func (e *Editor) reload(b *Buffer) {
	if b.Path == "" || b.IsNew {
		e.say("Nothing on disk to read.")
		return
	}
	cur := b.Cur
	nb := NewBuffer(b.Path)
	if err := nb.Load(); err != nil {
		e.fail("Could not read %s: %v", b.Name(), err)
		return
	}
	nb.Top, nb.Cur = b.Top, nb.clamp(cur)
	for i := range e.bufs {
		if e.bufs[i] == b {
			e.bufs[i] = nb
		}
	}
	e.follow = true
	e.say("Read %s again.", b.Name())
}

func (e *Editor) openPrompt() {
	b := e.buf()
	dir, _ := os.Getwd()
	if b.Path != "" {
		dir = filepath.Dir(b.Path)
	}
	start := dir + string(filepath.Separator)
	e.prompt = &Prompt{
		Label:    "Open: ",
		Text:     []rune(start),
		Cur:      len([]rune(start)),
		Complete: completePath,
		OnDone: func(text string) {
			p, line, col := splitLineSuffix(expandHome(strings.TrimSpace(text)))
			if p == "" {
				return
			}
			if err := e.Open(p, line, col); err != nil {
				e.fail("Could not open %s: %v", home(p), err)
				return
			}
			e.follow = true
			if nb := e.buf(); nb.IsNew {
				e.say("%s is a new file: saving makes it.", nb.Name())
			}
		},
	}
}

func expandHome(p string) string {
	if p == "~" || strings.HasPrefix(p, "~/") || strings.HasPrefix(p, `~\`) {
		if h, err := os.UserHomeDir(); err == nil {
			return h + p[1:]
		}
	}
	return p
}

// completePath completes the last part of a path from its folder; several matches give their
// common start and a note listing them.
func completePath(text string) (string, string) {
	p := expandHome(text)
	dir, part := filepath.Split(p)
	look := dir
	if look == "" {
		look = "."
	}
	entries, err := os.ReadDir(look)
	if err != nil {
		return text, "No such folder."
	}
	var names []string
	fold := os.PathSeparator == '\\'
	for _, en := range entries {
		n := en.Name()
		match := strings.HasPrefix(n, part)
		if fold {
			match = strings.HasPrefix(strings.ToLower(n), strings.ToLower(part))
		}
		if match && (part != "" || !strings.HasPrefix(n, ".")) {
			if en.IsDir() {
				n += string(filepath.Separator)
			}
			names = append(names, n)
		}
	}
	switch len(names) {
	case 0:
		return text, "Nothing matches."
	case 1:
		return dir + names[0], ""
	}
	common := names[0]
	for _, n := range names[1:] {
		for !strings.HasPrefix(n, common) && !(fold && strings.HasPrefix(strings.ToLower(n), strings.ToLower(common))) {
			common = common[:len(common)-1]
		}
	}
	note := strings.Join(names, "  ")
	if len(names) > 12 {
		note = strings.Join(names[:12], "  ") + fmt.Sprintf("  …%d more", len(names)-12)
	}
	return dir + common, note
}

func (e *Editor) gotoPrompt() {
	b := e.buf()
	e.prompt = &Prompt{
		Label: fmt.Sprintf("Go to line (1–%d)[:column]: ", len(b.Lines)),
		OnDone: func(text string) {
			var line, col int
			text = strings.TrimSpace(text)
			if _, err := fmt.Sscanf(strings.ReplaceAll(text, ",", ":"), "%d:%d", &line, &col); err != nil {
				col = 0
				if _, err := fmt.Sscanf(text, "%d", &line); err != nil {
					e.fail("Type a line number, like 120 or 120:5.")
					return
				}
			}
			if line < 0 {
				line = len(b.Lines) + 1 + line
			}
			e.goTo(b, max(line, 1), col)
			e.follow = true
		},
	}
}
