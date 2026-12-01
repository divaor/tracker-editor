package main

// Find and replace within a line (a match never spans lines): plain text, any case unless asked,
// or a regular expression (Go's RE2: $1 in the replacement).

import (
	"fmt"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/gdamore/tcell/v2"
)

type findState struct {
	query     string
	matchCase bool
	regex     bool
	show      bool // matches are marked
	re        *regexp.Regexp
	err       string
}

func (f *findState) compile() {
	f.re, f.err = nil, ""
	if f.query == "" {
		return
	}
	src := f.query
	if !f.regex {
		src = regexp.QuoteMeta(src)
	}
	if !f.matchCase {
		src = "(?i)" + src
	}
	re, err := regexp.Compile(src)
	if err != nil {
		f.err = strings.TrimPrefix(err.Error(), "error parsing regexp: ")
		return
	}
	f.re = re
}

// matches in a line as rune ranges (empty matches left out).
func (f *findState) matches(r []rune) [][2]int {
	if f.re == nil || len(r) == 0 {
		return nil
	}
	s := string(r)
	if !f.regex && !f.matchCase && isASCII(f.query) {
		// fast path: fold ASCII the same length
		q := strings.ToLower(f.query)
		low := []rune(strings.Map(unicode.ToLower, s))
		if len(low) == len(r) {
			var out [][2]int
			ql := []rune(q)
			for i := 0; i+len(ql) <= len(low); {
				if string(low[i:i+len(ql)]) == q {
					out = append(out, [2]int{i, i + len(ql)})
					i += len(ql)
					continue
				}
				i++
			}
			return out
		}
	}
	idx := f.re.FindAllStringIndex(s, -1)
	if idx == nil {
		return nil
	}
	out := make([][2]int, 0, len(idx))
	for _, m := range idx {
		if m[1] == m[0] {
			continue
		}
		a := utf8.RuneCountInString(s[:m[0]])
		out = append(out, [2]int{a, a + utf8.RuneCountInString(s[m[0]:m[1]])})
	}
	return out
}

func isASCII(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] >= 0x80 {
			return false
		}
	}
	return true
}

// findFrom: the next match at or after from (dir 1), or the last one before it (dir -1),
// going round the file once.
func (e *Editor) findFrom(from Pos, dir int) (Pos, Pos, bool) {
	b := e.buf()
	f := &e.find
	n := len(b.Lines)
	for k := 0; k <= n; k++ {
		l := ((from.Line+dir*k)%n + n) % n
		ms := f.matches(b.Lines[l].R)
		if dir > 0 {
			for _, m := range ms {
				if k > 0 || m[0] >= from.Col {
					if k == n && m[0] >= from.Col {
						break
					}
					return Pos{l, m[0]}, Pos{l, m[1]}, true
				}
			}
		} else {
			for i := len(ms) - 1; i >= 0; i-- {
				m := ms[i]
				if k > 0 || m[0] < from.Col {
					return Pos{l, m[0]}, Pos{l, m[1]}, true
				}
			}
		}
	}
	return Pos{}, Pos{}, false
}

// countMatches: how many in all, and which of them [from, to) is.
func (e *Editor) countMatches(at Pos) (int, int) {
	b := e.buf()
	total, which := 0, 0
	for l, line := range b.Lines {
		for _, m := range e.find.matches(line.R) {
			total++
			if l == at.Line && m[0] == at.Col {
				which = total
			}
		}
		if total > 99999 {
			break
		}
	}
	return total, which
}

func (e *Editor) selectMatch(from, to Pos) {
	b := e.buf()
	a := from
	b.Anchor, b.Cur, b.WantX = &a, to, -1
	b.centerNext = true
	e.follow = true
}

// findStep goes to the next (1) or previous (-1) match of the last search.
func (e *Editor) findStep(dir int) {
	if e.find.query == "" {
		e.findPrompt()
		return
	}
	e.find.compile()
	b := e.buf()
	start := b.Cur
	if from, _, ok := b.Selection(); ok && dir < 0 {
		start = from
	}
	from, to, ok := e.findFrom(start, dir)
	if !ok {
		e.fail("No match for %q.", e.find.query)
		return
	}
	e.find.show = true
	e.selectMatch(from, to)
	total, which := e.countMatches(from)
	e.say("Match %d of %d.", which, total)
}

func (e *Editor) findLabel(what string) string {
	how := "any case"
	if e.find.matchCase {
		how = "this case"
	}
	if e.find.regex {
		how += ", regex"
	}
	return fmt.Sprintf("%s (%s): ", what, how)
}

// findKeys: what the find and replace prompts take beside typing.
func (e *Editor) findKeys(p *Prompt, what string, live bool) func(*tcell.EventKey) bool {
	return func(ev *tcell.EventKey) bool {
		alt := ev.Modifiers()&tcell.ModAlt != 0
		switch {
		case ev.Key() == tcell.KeyRune && alt && (ev.Rune() == 'c' || ev.Rune() == 'C'):
			e.find.matchCase = !e.find.matchCase
		case ev.Key() == tcell.KeyRune && alt && (ev.Rune() == 'r' || ev.Rune() == 'R'):
			e.find.regex = !e.find.regex
		case live && (ev.Key() == tcell.KeyF3 || ev.Key() == tcell.KeyDown || ev.Key() == tcell.KeyCtrlF || ev.Key() == tcell.KeyUp):
			dir := 1
			if ev.Key() == tcell.KeyUp || ev.Modifiers()&tcell.ModShift != 0 {
				dir = -1
			}
			e.find.query = string(p.Text)
			e.findStep(dir)
			return true
		default:
			return false
		}
		p.Label = e.findLabel(what)
		if p.OnChange != nil {
			p.OnChange(string(p.Text))
		}
		return true
	}
}

func (e *Editor) findPrompt() {
	b := e.buf()
	origin := b.Cur
	if from, _, ok := b.Selection(); ok {
		origin = from
	}
	text := e.find.query
	if from, to, ok := b.Selection(); ok && from.Line == to.Line && to.Col-from.Col < 200 {
		text = string(b.Lines[from.Line].R[from.Col:to.Col])
	}
	p := &Prompt{Text: []rune(text), Cur: len([]rune(text)), Hint: "Enter go · ↑ ↓ F3 more · Alt+C case · Alt+R regex · Esc"}
	p.Label = e.findLabel("Find")
	p.OnChange = func(text string) {
		e.find.query = text
		e.find.compile()
		e.find.show = true
		if e.find.err != "" {
			p.Note = e.find.err
			return
		}
		if text == "" {
			p.Note = ""
			return
		}
		from, to, ok := e.findFrom(origin, 1)
		if !ok {
			p.Note = "No match"
			b.Anchor = nil
			return
		}
		e.selectMatch(from, to)
		total, which := e.countMatches(from)
		p.Note = fmt.Sprintf("%d of %d", which, total)
	}
	p.OnKey = e.findKeys(p, "Find", true)
	p.OnDone = func(text string) {
		e.find.query = text
		if text == "" {
			return
		}
		if _, _, ok := b.Selection(); !ok {
			e.findStep(1)
		}
	}
	e.prompt = p
	if text != "" {
		p.OnChange(text)
	}
}

func (e *Editor) replacePrompt() {
	if e.readOnly() {
		return
	}
	b := e.buf()
	text := e.find.query
	if from, to, ok := b.Selection(); ok && from.Line == to.Line && to.Col-from.Col < 200 {
		text = string(b.Lines[from.Line].R[from.Col:to.Col])
	}
	p := &Prompt{Text: []rune(text), Cur: len([]rune(text)), Hint: "Enter next · Alt+C case · Alt+R regex · Esc"}
	p.Label = e.findLabel("Replace")
	p.OnChange = func(text string) {
		e.find.query = text
		e.find.compile()
		e.find.show = true
		p.Note = e.find.err
	}
	p.OnKey = e.findKeys(p, "Replace", false)
	p.OnDone = func(text string) {
		e.find.query = text
		e.find.compile()
		if e.find.re == nil {
			if e.find.err != "" {
				e.fail("%s", e.find.err)
			}
			return
		}
		e.prompt = &Prompt{
			Label: "With: ",
			Hint:  map[bool]string{true: "$1 is the first group · Enter · Esc", false: "Enter · Esc"}[e.find.regex],
			OnDone: func(with string) {
				b.Anchor = nil
				e.replaceNext(b.Cur, &replaceRun{with: with, origin: b.Cur})
			},
		}
	}
	e.prompt = p
	if text != "" {
		p.OnChange(text)
	}
}

// replacement: what match m of line r becomes.
func (e *Editor) replacement(r []rune, m [2]int, with string) []rune {
	if !e.find.regex {
		return []rune(with)
	}
	s := string(r)
	bf := len(string(r[:m[0]]))
	tmpl := groupNumbers.ReplaceAllString(with, "$${$1}") // $1WO: group 1, then "WO"
	for _, sm := range e.find.re.FindAllStringSubmatchIndex(s, -1) {
		if sm[0] == bf {
			return []rune(string(e.find.re.ExpandString(nil, tmpl, s, sm)))
		}
	}
	return []rune(with)
}

var groupNumbers = regexp.MustCompile(`\$(\d+)`)

// A replace going through the file: where it began, and whether it went round past the end.
type replaceRun struct {
	with    string
	origin  Pos
	wrapped bool
	done    int
}

// replaceNext asks about the next match from `at`: replace it, skip it, or replace all the rest.
func (e *Editor) replaceNext(at Pos, run *replaceRun) {
	b := e.buf()
	from, to, ok := e.findFrom(at, 1)
	if ok && from.Less(at) {
		run.wrapped = true
	}
	if !ok || (run.wrapped && !from.Less(run.origin)) {
		if run.done > 0 {
			e.say("Replaced %d.", run.done)
		} else if !ok {
			e.fail("No match for %q.", e.find.query)
		} else {
			e.say("No more matches.")
		}
		return
	}
	e.selectMatch(from, to)
	e.choice = &Choice{
		Question:   "Replace this one?",
		EnterFirst: true,
		Options: []Option{
			{Key: 'y', Label: "Yes", Run: func() {
				r := b.Lines[from.Line].R
				repl := e.replacement(r, [2]int{from.Col, to.Col}, run.with)
				b.Seal()
				end := b.Edit(from, to, []Line{{R: repl}}, "")
				b.Seal()
				if !run.wrapped && from.Line == run.origin.Line && from.Col < run.origin.Col {
					run.origin.Col += len(repl) - (to.Col - from.Col)
				}
				run.done++
				e.replaceNext(end, run)
			}},
			{Key: 'n', Label: "No", Run: func() { e.replaceNext(to, run) }},
			{Key: 'a', Label: "All the rest", Run: func() {
				n := e.replaceAll(run.with, func(p Pos) bool {
					if run.wrapped {
						return !p.Less(from) && p.Less(run.origin)
					}
					return !p.Less(from) || p.Less(run.origin)
				})
				e.say("Replaced %d.", run.done+n)
			}},
		},
		OnCancel: func() {
			if run.done > 0 {
				e.say("Replaced %d.", run.done)
			}
		},
	}
}

// replaceAll replaces the matches `in` takes as one step; it returns how many.
func (e *Editor) replaceAll(with string, in func(Pos) bool) int {
	b := e.buf()
	first, last, n := -1, -1, 0
	newLines := map[int][]rune{}
	for l, line := range b.Lines {
		var out []rune
		prev, here := 0, 0
		for _, m := range e.find.matches(line.R) {
			if !in(Pos{l, m[0]}) {
				continue
			}
			out = append(out, line.R[prev:m[0]]...)
			out = append(out, e.replacement(line.R, m, with)...)
			prev = m[1]
			here++
		}
		if here == 0 {
			continue
		}
		n += here
		newLines[l] = append(out, line.R[prev:]...)
		if first < 0 {
			first = l
		}
		last = l
	}
	if n == 0 {
		return 0
	}
	lines := b.lineCopies(first, last)
	for l, r := range newLines {
		lines[l-first] = r
	}
	cur := b.Cur
	b.Anchor = nil
	e.replaceLines(first, last, lines, "")
	b.Cur = b.clamp(cur)
	return n
}
