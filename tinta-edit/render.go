package main

import (
	"fmt"
	"strings"

	"github.com/gdamore/tcell/v2"
)

// Colors from the terminal's own 16 (they suit its theme, light or dark, and old consoles).
var (
	stNormal   = tcell.StyleDefault
	stBar      = tcell.StyleDefault.Reverse(true)
	stTab      = tcell.StyleDefault.Reverse(true)
	stTabOn    = tcell.StyleDefault.Bold(true)
	stGutter   = tcell.StyleDefault.Foreground(tcell.ColorGray)
	stGutterOn = tcell.StyleDefault.Bold(true)
	stSel      = tcell.StyleDefault.Reverse(true)
	stMatch    = tcell.StyleDefault.Background(tcell.ColorOlive).Foreground(tcell.ColorBlack)
	stCtrl     = tcell.StyleDefault.Foreground(tcell.ColorFuchsia)
	stKey      = tcell.StyleDefault.Reverse(true)
	stHint     = tcell.StyleDefault
	stErr      = tcell.StyleDefault.Background(tcell.ColorMaroon).Foreground(tcell.ColorWhite)
	stNote     = tcell.StyleDefault.Foreground(tcell.ColorGray)
	stBox      = tcell.StyleDefault.Reverse(true)
	stBoxSel   = tcell.StyleDefault.Bold(true)
	classStyle = [...]tcell.Style{
		clNormal:  tcell.StyleDefault,
		clKeyword: tcell.StyleDefault.Foreground(tcell.ColorBlue).Bold(true),
		clString:  tcell.StyleDefault.Foreground(tcell.ColorGreen),
		clComment: tcell.StyleDefault.Foreground(tcell.ColorGray).Italic(true),
		clNumber:  tcell.StyleDefault.Foreground(tcell.ColorOlive),
		clTag:     tcell.StyleDefault.Foreground(tcell.ColorTeal),
		clKey:     tcell.StyleDefault.Foreground(tcell.ColorTeal),
		clHeading: tcell.StyleDefault.Foreground(tcell.ColorBlue).Bold(true),
	}
)

// put writes text from x, cut at maxX; it returns where it ended.
func (e *Editor) put(x, y, maxX int, text string, st tcell.Style) int {
	for _, r := range text {
		w := runeWidth(r)
		if r < 0x20 {
			r, w = '?', 1
		}
		if w == 0 {
			continue
		}
		if x+w > maxX {
			break
		}
		e.s.SetContent(x, y, r, nil, st)
		x += w
	}
	return x
}

func (e *Editor) fill(x0, x1, y int, st tcell.Style) {
	for x := x0; x < x1; x++ {
		e.s.SetContent(x, y, ' ', nil, st)
	}
}

func textWidth(s string) int {
	n := 0
	for _, r := range s {
		n += runeWidth(r)
	}
	return n
}

func (e *Editor) draw() {
	s := e.s
	s.Clear()
	w, h := s.Size()
	if w < 12 || h < 4 {
		e.put(0, 0, w, "tinta-edit: too small", stNormal)
		s.HideCursor()
		s.Show()
		return
	}
	e.drawTabs(w)
	e.textY, e.textRows = 1, h-3
	cx, cy := e.drawText(w)
	e.drawStatus(w, h-2)
	px, py := e.drawBottom(w, h-1)
	switch {
	case e.help != nil:
		e.drawHelp(w, h)
		s.HideCursor()
	case e.palette != nil:
		x, y := e.drawPalette(w, h)
		s.ShowCursor(x, y)
	case e.choice != nil:
		s.HideCursor()
	case e.prompt != nil:
		s.ShowCursor(px, py)
	case cx >= 0:
		s.ShowCursor(cx, cy)
	default:
		s.HideCursor()
	}
	s.Show()
}

func (e *Editor) drawTabs(w int) {
	e.fill(0, w, 0, stTab)
	e.tabRects = e.tabRects[:0]
	dot := "•"
	if !e.s.CanDisplay('•', false) {
		dot = "*"
	}
	labels := make([]string, len(e.bufs))
	for i, b := range e.bufs {
		mark := " "
		if b.Modified() {
			mark = dot
		}
		labels[i] = " " + b.Name() + " " + mark
	}
	right := " tinta-edit "
	avail := w - textWidth(right)
	// The first tab shown: the one that lets the open one fit.
	first := 0
	for {
		x := 0
		for i := first; i <= e.cur; i++ {
			x += textWidth(labels[i]) + 1
		}
		if x <= avail || first == e.cur {
			break
		}
		first++
	}
	x := 0
	if first > 0 {
		x = e.put(x, 0, avail, "‹", stTab)
	}
	for i := first; i < len(e.bufs) && x < avail; i++ {
		st := stTab
		if i == e.cur {
			st = stTabOn
		}
		x0 := x
		x = e.put(x, 0, avail, labels[i], st)
		e.tabRects = append(e.tabRects, [3]int{x0, x, i})
		x = e.put(x, 0, avail, " ", stTab)
	}
	e.put(max(avail, x), 0, w, right, stTab.Bold(true))
}

// ensureVisible scrolls so the cursor shows (a third down when it jumped far).
func (e *Editor) ensureVisible() {
	b := e.buf()
	rows := max(e.textRows, 1)
	center := b.centerNext
	b.centerNext = false
	if !e.wrap {
		b.TopSub = 0
		if b.Cur.Line < b.Top || b.Cur.Line >= b.Top+rows {
			if center {
				b.Top = max(b.Cur.Line-rows/3, 0)
			} else if b.Cur.Line < b.Top {
				b.Top = b.Cur.Line
			} else {
				b.Top = b.Cur.Line - rows + 1
			}
		}
		r := b.Lines[b.Cur.Line].R
		v := vcolOf(r, b.Cur.Col, b.TabSize)
		if v < b.Left {
			b.Left = max(v-e.textW/3, 0)
		} else if v >= b.Left+e.textW-1 {
			b.Left = v - e.textW*2/3
		}
		return
	}
	b.Left = 0
	k := rowOf(wrapRows(b.Lines[b.Cur.Line].R, e.textW, b.TabSize), b.Cur.Col)
	if b.Top >= len(b.Lines) {
		b.Top, b.TopSub = len(b.Lines)-1, 0
	}
	if b.Cur.Line < b.Top || (b.Cur.Line == b.Top && k < b.TopSub) {
		b.Top, b.TopSub = b.Cur.Line, k
		if center {
			e.backRows(rows / 3)
		}
		return
	}
	// rows from the top to the cursor's row
	n, line, sub := 0, b.Top, b.TopSub
	for (line < b.Cur.Line || (line == b.Cur.Line && sub < k)) && n < rows {
		cnt := len(wrapRows(b.Lines[line].R, e.textW, b.TabSize))
		if sub+1 < cnt {
			sub++
		} else {
			line, sub = line+1, 0
		}
		n++
	}
	if n >= rows {
		b.Top, b.TopSub = b.Cur.Line, k
		if center {
			e.backRows(rows / 3)
		} else {
			e.backRows(rows - 1)
		}
	}
}

// backRows moves the top up n rows.
func (e *Editor) backRows(n int) {
	b := e.buf()
	for ; n > 0; n-- {
		if b.TopSub > 0 {
			b.TopSub--
		} else if b.Top > 0 {
			b.Top--
			b.TopSub = len(wrapRows(b.Lines[b.Top].R, e.textW, b.TabSize)) - 1
		} else {
			return
		}
	}
}

// drawText draws the text area; it returns where the cursor is (-1 when not shown).
func (e *Editor) drawText(w int) (int, int) {
	b := e.buf()
	gw := 0
	if e.numbers {
		gw = len(fmt.Sprint(len(b.Lines))) + 2
		if gw < 4 {
			gw = 4
		}
	}
	e.textX, e.textW = gw, max(w-gw, 4)
	if e.follow || b.centerNext {
		e.ensureVisible()
		e.follow = false
	}
	if b.Top >= len(b.Lines) {
		b.Top = len(b.Lines) - 1
	}
	from, to, hasSel := b.Selection()
	matches := e.find.show && e.find.re != nil
	e.rows = e.rows[:0]
	cx, cy := -1, -1
	y := e.textY
	line, sub := b.Top, b.TopSub
	for y < e.textY+e.textRows && line < len(b.Lines) {
		r := b.Lines[line].R
		starts := []int{0}
		if e.wrap {
			starts = wrapRows(r, e.textW, b.TabSize)
		}
		cls := b.Classes(line)
		var ms [][2]int
		if matches {
			ms = e.find.matches(r)
		}
		for k := sub; k < len(starts) && y < e.textY+e.textRows; k++ {
			start := starts[k]
			end := len(r)
			if k+1 < len(starts) {
				end = starts[k+1]
			}
			// the gutter
			if gw > 0 {
				if k == 0 {
					num := fmt.Sprintf("%*d ", gw-1, line+1)
					st := stGutter
					if line == b.Cur.Line {
						st = stGutterOn
					}
					e.put(0, y, gw, num, st)
				}
			}
			v0 := vcolOf(r, start, b.TabSize)
			left := v0
			if !e.wrap {
				left = b.Left
			}
			row := rowRef{line: line, from: start, to: end, v0: left, x: gw, y: y}
			if !e.wrap {
				row.from = colAtV(r, b.Left, b.TabSize)
			}
			e.rows = append(e.rows, row)
			v := v0
			for i := start; i < end; i++ {
				ch := r[i]
				cw := cellWidth(ch, v, b.TabSize)
				x := gw + v - left
				if i == b.Cur.Col && line == b.Cur.Line {
					cx, cy = x, y
				}
				if x+cw > w {
					if !e.wrap {
						break
					}
				}
				if x >= gw {
					st := stNormal
					if i < len(cls) {
						st = classStyle[cls[i]]
					}
					for _, m := range ms {
						if i >= m[0] && i < m[1] {
							st = stMatch
						}
					}
					p := Pos{line, i}
					if hasSel && !p.Less(from) && p.Less(to) {
						st = stSel
					}
					switch {
					case ch == '\t':
						for j := 0; j < cw && x+j < w; j++ {
							e.s.SetContent(x+j, y, ' ', nil, st)
						}
					case ch < 0x20 || ch == 0x7f:
						c := '?'
						if ch < 0x20 {
							c = ch + '@'
						}
						e.s.SetContent(x, y, '^', nil, stCtrl.Reverse(st == stSel))
						if x+1 < w {
							e.s.SetContent(x+1, y, c, nil, stCtrl.Reverse(st == stSel))
						}
					case ch >= 0x80 && ch < 0xa0:
						e.s.SetContent(x, y, '¿', nil, stCtrl.Reverse(st == stSel))
					case cw == 0:
						if x > gw {
							mainc, comb, cst, _ := e.s.GetContent(x-1, y)
							e.s.SetContent(x-1, y, mainc, append(comb, ch), cst)
						}
					default:
						e.s.SetContent(x, y, ch, nil, st)
					}
				}
				v += cw
			}
			// the cursor at the row's end, and a selected line ending
			last := k == len(starts)-1
			if last && line == b.Cur.Line && b.Cur.Col == len(r) {
				cx, cy = gw+v-left, y
			}
			if last && hasSel && line >= from.Line && line < to.Line {
				x := gw + v - left
				if x >= gw && x < w {
					e.s.SetContent(x, y, ' ', nil, stSel)
				}
			}
			y++
		}
		line, sub = line+1, 0
	}
	if cx >= w || cx < gw {
		cx, cy = -1, -1
	}
	return cx, cy
}

func (e *Editor) drawStatus(w, y int) {
	b := e.buf()
	e.fill(0, w, y, stBar)
	// right: where the cursor is and how the file is written
	parts := []string{fmt.Sprintf("Ln %d/%d, Col %d", b.Cur.Line+1, len(b.Lines), vcolOf(b.Lines[b.Cur.Line].R, b.Cur.Col, b.TabSize)+1)}
	if from, to, ok := b.Selection(); ok {
		n := len([]rune(FragmentText(b.Fragment(from, to))))
		parts = append(parts, fmt.Sprintf("%d selected", n))
	}
	enc := b.Enc.String()
	if b.formatChanged {
		enc += "*"
	}
	eol := eolName(b.Eol)
	if b.Mixed {
		eol = "Mixed"
	}
	lang := "Plain text"
	if b.lang != nil {
		lang = b.lang.Name
	}
	parts = append(parts, enc, eol)
	if w > 70 {
		parts = append(parts, lang)
		if b.UseTabs {
			parts = append(parts, "Tabs")
		} else {
			parts = append(parts, fmt.Sprintf("Spaces: %d", b.TabSize))
		}
	}
	if e.wrap {
		parts = append(parts, "Wrap")
	}
	right := " " + strings.Join(parts, "  ·  ") + " "
	rx := max(w-textWidth(right), 0)
	// left: a message, else the file
	left := ""
	st := stBar
	switch {
	case e.msg != "":
		left = " " + e.msg + " "
		if e.msgErr {
			st = stErr
		}
	case b.Path == "":
		left = " untitled"
	default:
		left = " " + home(b.Path)
		switch {
		case b.Binary:
			left += "  (not text)"
		case b.ReadOnly:
			left += "  (read-only)"
		case b.AsAdmin:
			left += "  (as administrator)"
		case b.NoWrite:
			left += "  (no permission: saves as administrator)"
		case b.IsNew:
			left += "  (new file)"
		}
	}
	if e.msg != "" && textWidth(left) > rx {
		rx = w // a message wins the whole bar
	}
	e.put(0, y, rx, left, st)
	if rx < w {
		e.put(rx, y, w, right, stBar)
	}
}

// drawBottom: the prompt, a question, or the keys; it returns the prompt's cursor.
func (e *Editor) drawBottom(w, y int) (int, int) {
	switch {
	case e.prompt != nil:
		p := e.prompt
		x := e.put(0, y, w, p.Label, stHint.Bold(true))
		note := p.Note
		if note == "" {
			note = p.Hint
		}
		room := w - x - 1
		if note != "" && textWidth(note)+2 < room/2 {
			room -= textWidth(note) + 2
			e.put(w-textWidth(note)-1, y, w, note, stNote)
		}
		// scroll the text so its cursor shows
		start := 0
		for textWidth(string(p.Text[start:p.Cur])) >= room && start < p.Cur {
			start++
		}
		cx := x + textWidth(string(p.Text[start:p.Cur]))
		e.put(x, y, x+room, string(p.Text[start:]), stHint)
		return cx, y
	case e.choice != nil:
		c := e.choice
		x := e.put(0, y, w, c.Question+"  ", stHint.Bold(true))
		for _, o := range c.Options {
			x = e.put(x, y, w, " "+strings.ToUpper(string(o.Key))+" ", stKey)
			x = e.put(x, y, w, " "+o.Label+"  ", stHint)
		}
		x = e.put(x, y, w, " Esc ", stKey)
		e.put(x, y, w, " Cancel", stHint)
		return -1, -1
	}
	hints := [][2]string{{"^S", "Save"}, {"^Q", "Quit"}, {"^F", "Find"}, {"^R", "Replace"}, {"^G", "Go to"}, {"^Z", "Undo"}, {"^C", "Copy"}, {"^V", "Paste"}, {"^P", "Commands"}, {"F1", "Help"}}
	x := 0
	for _, h := range hints {
		need := textWidth(h[0]) + textWidth(h[1]) + 3
		if x+need > w {
			break
		}
		x = e.put(x, y, w, h[0], stKey)
		x = e.put(x, y, w, " "+h[1]+"  ", stHint)
	}
	return -1, -1
}

func (e *Editor) drawPalette(w, h int) (int, int) {
	p := e.palette
	bw := min(w-4, 64)
	x0 := (w - bw) / 2
	rows := min(len(commands), h-6)
	y0 := 2
	e.fill(x0, x0+bw, y0, stBox)
	label := " Command: "
	x := e.put(x0, y0, x0+bw, label, stBox.Bold(true))
	cx := e.put(x, y0, x0+bw-1, string(p.filter), stBox)
	top := 0
	if p.sel >= rows {
		top = p.sel - rows + 1
	}
	for i := 0; i < rows; i++ {
		y := y0 + 1 + i
		st := stBox
		if top+i == p.sel {
			st = stBoxSel
		}
		e.fill(x0, x0+bw, y, st)
		if top+i < len(p.items) {
			c := p.items[top+i]
			e.put(x0+1, y, x0+bw-textWidth(c.keys)-2, c.label, st)
			e.put(x0+bw-textWidth(c.keys)-1, y, x0+bw, c.keys, st)
		} else if i == 0 {
			e.put(x0+1, y, x0+bw, "No command has those words.", st)
		}
	}
	return cx, y0
}

func (e *Editor) drawHelp(w, h int) {
	for y := 0; y < h-1; y++ {
		e.fill(0, w, y, stNormal)
		i := e.help.top + y
		if i < len(helpText) {
			st := stNormal
			line := helpText[i]
			if line != "" && line == strings.ToUpper(line) {
				st = st.Bold(true)
			}
			if i == 0 {
				st = st.Bold(true).Underline(true)
			}
			e.put(1, y, w, line, st)
		}
	}
	e.fill(0, w, h-1, stBar)
	e.put(0, h-1, w, fmt.Sprintf(" Help  ·  ↑ ↓ PgUp PgDn to scroll  ·  Esc to go back to the text  (tinta-edit %s)", version), stBar)
}
