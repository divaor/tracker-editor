package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/gdamore/tcell/v2"
)

// A row of text on screen: which line, which runes of it, from which screen column.
type rowRef struct {
	line, from, to int
	v0             int // the screen column of rune `from` within its line
	x, y           int // where the text starts on screen
}

type Editor struct {
	s        tcell.Screen
	bufs     []*Buffer
	cur      int
	clip     string
	clipLine bool // the clipboard holds whole lines (copied with nothing selected)
	wrap     bool
	numbers  bool
	mouse    bool

	prompt  *Prompt
	choice  *Choice
	palette *Palette
	help    *helpView
	msg     string
	msgErr  bool
	find    findState

	rows     []rowRef
	textX    int // where text starts (after the gutter)
	textW    int
	textY    int
	textRows int
	tabRects [][3]int // x0, x1, buffer index

	pasting   bool
	paste     []rune
	lastClick time.Time
	clicks    int
	clickAt   Pos
	dragging  bool

	follow   bool // the next draw scrolls to the cursor
	keepX    bool
	quit     bool
	exitCode int
	mu       sync.Mutex
	viewOnly bool
	lastSave time.Time
}

func NewEditor(s tcell.Screen) *Editor {
	return &Editor{s: s, numbers: true, mouse: true, find: findState{}}
}

func (e *Editor) buf() *Buffer { return e.bufs[e.cur] }

func (e *Editor) say(format string, args ...any) {
	e.msg, e.msgErr = fmt.Sprintf(format, args...), false
}

func (e *Editor) fail(format string, args ...any) {
	e.msg, e.msgErr = fmt.Sprintf(format, args...), true
}

// Open adds a buffer for path (or shows the one that has it) and puts the cursor at line:col.
func (e *Editor) Open(path string, line, col int) error {
	if abs, err := filepath.Abs(path); err == nil {
		path = abs
	}
	for i, b := range e.bufs {
		if samePath(b.Path, path) {
			e.cur = i
			e.goTo(b, line, col)
			return nil
		}
	}
	b := NewBuffer(path)
	if err := b.Load(); err != nil {
		return err
	}
	if e.viewOnly {
		b.ReadOnly = true
	}
	e.bufs = append(e.bufs, b)
	e.cur = len(e.bufs) - 1
	e.goTo(b, line, col)
	return nil
}

// NewUntitled adds an empty buffer (with text, for what came on stdin).
func (e *Editor) NewUntitled(data []byte) {
	b := NewBuffer("")
	if data != nil {
		b.SetBytes(data)
		if b.Binary {
			b.Lines, b.Binary, b.ReadOnly = []Line{{}}, false, false
		}
		b.savedAt = -1 // nothing on disk holds it
	}
	e.bufs = append(e.bufs, b)
	e.cur = len(e.bufs) - 1
}

func (e *Editor) goTo(b *Buffer, line, col int) {
	if line <= 0 {
		return
	}
	p := b.clamp(Pos{line - 1, max(col-1, 0)})
	if col <= 0 {
		p.Col = firstNonSpace(b.Lines[p.Line].R)
	}
	b.Cur, b.Anchor, b.WantX = p, nil, -1
	b.Top = max(p.Line-5, 0) // the first draw centers it
	b.centerNext = true
}

func firstNonSpace(r []rune) int {
	i := 0
	for i < len(r) && (r[i] == ' ' || r[i] == '\t') {
		i++
	}
	return i
}

// Run draws and handles events until the editor quits.
func (e *Editor) Run() {
	if e.mouse {
		e.s.EnableMouse(tcell.MouseButtonEvents | tcell.MouseDragEvents)
	}
	e.s.EnablePaste()
	for !e.quit {
		e.mu.Lock()
		e.draw()
		e.mu.Unlock()
		ev := e.s.PollEvent()
		if ev == nil {
			return
		}
		e.mu.Lock()
		e.handle(ev)
		for !e.quit && e.s.HasPendingEvent() {
			if ev = e.s.PollEvent(); ev == nil {
				break
			}
			e.handle(ev)
		}
		e.mu.Unlock()
	}
}

func (e *Editor) handle(ev tcell.Event) {
	switch ev := ev.(type) {
	case *tcell.EventResize:
		e.s.Sync()
	case *tcell.EventPaste:
		if ev.Start() {
			e.pasting, e.paste = true, nil
		} else {
			e.pasting = false
			e.pasted(string(e.paste))
			e.paste = nil
		}
	case *tcell.EventKey:
		if e.pasting {
			switch ev.Key() {
			case tcell.KeyRune:
				e.paste = append(e.paste, ev.Rune())
			case tcell.KeyEnter, tcell.KeyCtrlJ:
				e.paste = append(e.paste, '\n')
			case tcell.KeyTab:
				e.paste = append(e.paste, '\t')
			}
			return
		}
		e.key(ev)
	case *tcell.EventMouse:
		e.mouseEvent(ev)
	}
}

// pasted: text the terminal pasted (bracketed paste) goes to what has the keys.
func (e *Editor) pasted(text string) {
	text = strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\r", "\n")
	switch {
	case e.prompt != nil:
		e.prompt.insert(strings.ReplaceAll(text, "\n", " "))
	case e.palette != nil:
		e.palette.insert(text)
	case e.choice != nil, e.help != nil:
	default:
		e.insertText(text, "")
	}
}

func (e *Editor) key(ev *tcell.EventKey) {
	if e.help != nil {
		e.help.key(e, ev)
		return
	}
	if e.choice != nil {
		e.choice.key(e, ev)
		return
	}
	if e.palette != nil {
		e.palette.key(e, ev)
		return
	}
	if e.prompt != nil {
		e.prompt.key(e, ev)
		return
	}
	e.msg = ""
	b := e.buf()
	k, m, r := ev.Key(), ev.Modifiers(), ev.Rune()
	shift, ctrl, alt := m&tcell.ModShift != 0, m&tcell.ModCtrl != 0, m&tcell.ModAlt != 0
	if k != tcell.KeyRune || alt {
		b.Seal()
	}

	// Alt with a letter (or Esc then it)
	if k == tcell.KeyRune && alt {
		switch r {
		case 'z', 'Z':
			e.run("wrap")
		case 'n', 'N':
			e.run("numbers")
		case 'm', 'M':
			e.run("mouse")
		case ',', '<':
			e.switchTab(-1)
		case '.', '>':
			e.switchTab(1)
		case 'c', 'C':
			e.run("comment")
		case 'u', 'U':
			e.run("undo")
		case 'e', 'E':
			e.run("redo")
		default:
			if r >= '1' && r <= '9' {
				if i := int(r - '1'); i < len(e.bufs) {
					e.cur = i
				}
			}
		}
		return
	}

	switch k {
	case tcell.KeyRune:
		e.typeRune(r)
	case tcell.KeyEnter:
		e.newline()
	case tcell.KeyTab:
		e.tab(false)
	case tcell.KeyBacktab:
		e.tab(true)
	case tcell.KeyBackspace, tcell.KeyBackspace2:
		if ctrl || alt {
			e.deleteWord(-1)
		} else {
			e.backspace()
		}
	case tcell.KeyDelete:
		if ctrl {
			e.deleteWord(1)
		} else {
			e.deleteForward()
		}
	case tcell.KeyLeft, tcell.KeyRight:
		dir := 1
		if k == tcell.KeyLeft {
			dir = -1
		}
		switch {
		case alt && !shift:
			e.switchTab(dir)
		case ctrl:
			e.move(shift, func() { e.wordMove(dir) })
		default:
			e.move(shift, func() {
				if _, _, ok := b.Selection(); ok && !shift {
					from, to, _ := b.Selection()
					b.Cur = map[bool]Pos{true: from, false: to}[dir < 0]
					return
				}
				e.charMove(dir)
			})
		}
	case tcell.KeyUp, tcell.KeyDown:
		dir := 1
		if k == tcell.KeyUp {
			dir = -1
		}
		switch {
		case alt:
			e.moveLines(dir)
		case ctrl && !shift:
			e.scroll(dir)
		default:
			e.move(shift, func() { e.vertical(dir) })
		}
	case tcell.KeyHome:
		e.move(shift, func() {
			if ctrl {
				b.Cur = Pos{}
				return
			}
			first := firstNonSpace(b.Lines[b.Cur.Line].R)
			if b.Cur.Col == first {
				first = 0
			}
			b.Cur.Col = first
		})
	case tcell.KeyEnd:
		e.move(shift, func() {
			if ctrl {
				b.Cur = b.clamp(Pos{len(b.Lines), 0})
				return
			}
			b.Cur.Col = b.lineLen(b.Cur.Line)
		})
	case tcell.KeyPgUp, tcell.KeyPgDn:
		if ctrl {
			e.switchTab(map[bool]int{true: -1, false: 1}[k == tcell.KeyPgUp])
			break
		}
		dir := 1
		if k == tcell.KeyPgUp {
			dir = -1
		}
		e.move(shift, func() { e.page(dir) })
	case tcell.KeyEscape:
		if _, _, ok := b.Selection(); ok {
			b.Anchor = nil
		} else {
			e.find.show = false
		}
	case tcell.KeyF1:
		e.run("help")
	case tcell.KeyF3:
		if shift {
			e.run("find-previous")
		} else {
			e.run("find-next")
		}
	case tcell.KeyCtrlS:
		e.run("save")
	case tcell.KeyCtrlQ:
		e.run("quit")
	case tcell.KeyCtrlW:
		e.run("close")
	case tcell.KeyCtrlO:
		e.run("open")
	case tcell.KeyCtrlN:
		e.run("new")
	case tcell.KeyCtrlF:
		e.run("find")
	case tcell.KeyCtrlR:
		e.run("replace")
	case tcell.KeyCtrlG:
		e.run("goto")
	case tcell.KeyCtrlZ:
		e.run("undo")
	case tcell.KeyCtrlY:
		e.run("redo")
	case tcell.KeyCtrlC:
		e.run("copy")
	case tcell.KeyCtrlX:
		e.run("cut")
	case tcell.KeyCtrlK:
		e.run("cut-line")
	case tcell.KeyCtrlV, tcell.KeyCtrlU:
		e.run("paste")
	case tcell.KeyCtrlA:
		e.run("select-all")
	case tcell.KeyCtrlD:
		e.run("duplicate")
	case tcell.KeyCtrlP, tcell.KeyCtrlE:
		e.run("palette")
	case tcell.KeyCtrlUnderscore:
		e.run("comment")
	case tcell.KeyCtrlL:
		e.run("select-line")
	case tcell.KeyCtrlT:
		e.run("trim")
	}
}

func (e *Editor) switchTab(dir int) {
	n := len(e.bufs)
	e.cur = ((e.cur+dir)%n + n) % n
}

// ---- The mouse ----

func (e *Editor) mouseEvent(ev *tcell.EventMouse) {
	if e.help != nil || e.choice != nil || e.palette != nil {
		if e.help != nil {
			switch ev.Buttons() {
			case tcell.WheelUp:
				e.help.top = max(e.help.top-3, 0)
			case tcell.WheelDown:
				e.help.top += 3
			}
		}
		return
	}
	x, y := ev.Position()
	b := e.buf()
	btn := ev.Buttons()
	switch {
	case btn&tcell.WheelUp != 0:
		e.scrollBy(-3)
		return
	case btn&tcell.WheelDown != 0:
		e.scrollBy(3)
		return
	}
	if btn&tcell.Button1 == 0 {
		e.dragging = false
		return
	}
	if y == 0 && !e.dragging {
		for _, t := range e.tabRects {
			if x >= t[0] && x < t[1] {
				e.cur = t[2]
				e.prompt = nil
			}
		}
		return
	}
	p, ok := e.posAt(x, y)
	if !ok {
		return
	}
	b.Seal()
	if e.dragging {
		if b.Anchor == nil {
			a := b.Cur
			b.Anchor = &a
		}
		b.Cur, b.WantX = p, -1
		return
	}
	e.dragging = true
	now := time.Now()
	if now.Sub(e.lastClick) < 400*time.Millisecond && p.Line == e.clickAt.Line {
		e.clicks++
	} else {
		e.clicks = 1
	}
	e.lastClick, e.clickAt = now, p
	switch {
	case e.clicks == 2:
		from, to := wordAround(b.Lines[p.Line].R, p.Col)
		a := Pos{p.Line, from}
		b.Anchor, b.Cur = &a, Pos{p.Line, to}
	case e.clicks >= 3:
		a := Pos{p.Line, 0}
		b.Anchor, b.Cur = &a, b.clamp(Pos{p.Line + 1, 0})
		if p.Line == len(b.Lines)-1 {
			b.Cur = Pos{p.Line, b.lineLen(p.Line)}
		}
	case ev.Modifiers()&tcell.ModShift != 0:
		if b.Anchor == nil {
			a := b.Cur
			b.Anchor = &a
		}
		b.Cur = p
	default:
		b.Cur, b.Anchor = p, nil
	}
	b.WantX = -1
}

// posAt: the text position under a screen cell (rows drawn last time).
func (e *Editor) posAt(x, y int) (Pos, bool) {
	if len(e.rows) == 0 {
		return Pos{}, false
	}
	var row *rowRef
	for i := range e.rows {
		if e.rows[i].y == y {
			row = &e.rows[i]
		}
	}
	b := e.buf()
	if row == nil {
		if y < e.rows[0].y {
			row = &e.rows[0]
		} else {
			last := e.rows[len(e.rows)-1]
			return Pos{last.line, b.lineLen(last.line)}, true
		}
	}
	r := b.Lines[row.line].R
	v := row.v0 + max(x-row.x, 0)
	col := colAtV(r, v, b.TabSize)
	if col < row.from {
		col = row.from
	}
	if row.to < len(r) && col >= row.to {
		col = max(row.to-1, row.from)
		if row.to > row.from && col < row.to-1 {
			col = row.to - 1
		}
	}
	return Pos{row.line, col}, true
}

// ---- Quitting ----

// unsaved: buffers with changes, the shown one first.
func (e *Editor) unsaved() []int {
	var out []int
	if e.buf().Modified() {
		out = append(out, e.cur)
	}
	for i, b := range e.bufs {
		if i != e.cur && b.Modified() {
			out = append(out, i)
		}
	}
	return out
}

func (e *Editor) quitAll() {
	list := e.unsaved()
	var next func()
	next = func() {
		if len(list) == 0 {
			e.quit = true
			return
		}
		i := list[0]
		list = list[1:]
		e.cur = i
		e.askToSave(e.bufs[i], next)
	}
	next()
}

// askToSave: Save / Don't save / Cancel, then `then` (not on cancel or a failed save).
func (e *Editor) askToSave(b *Buffer, then func()) {
	e.choice = &Choice{
		Question: fmt.Sprintf("Save the changes to %s?", b.Name()),
		Options: []Option{
			{Key: 'y', Label: "Yes", Run: func() { e.save(b, then) }},
			{Key: 'n', Label: "No", Run: func() { b.savedAt = len(b.undo); b.formatChanged = false; then() }},
		},
	}
}

func (e *Editor) closeBuffer(i int) {
	b := e.bufs[i]
	done := func() {
		e.bufs = append(e.bufs[:i], e.bufs[i+1:]...)
		if len(e.bufs) == 0 {
			e.quit = true
			e.bufs = []*Buffer{NewBuffer("")}
			return
		}
		if e.cur >= len(e.bufs) {
			e.cur = len(e.bufs) - 1
		}
	}
	if b.Modified() {
		e.cur = i
		e.askToSave(b, done)
		return
	}
	done()
}

// home shortens a path under the home folder to ~.
func home(p string) string {
	if h, err := os.UserHomeDir(); err == nil && h != "" && strings.HasPrefix(p, h+string(filepath.Separator)) {
		return "~" + p[len(h):]
	}
	return p
}
