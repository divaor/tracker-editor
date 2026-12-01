package main

import (
	"bytes"
	"testing"
	"time"
)

func roundTrip(t *testing.T, name string, in []byte) Decoded {
	t.Helper()
	d := Decode(in)
	if d.Binary {
		t.Fatalf("%s: read as binary", name)
	}
	out, err := Encode(d.Lines, d.Enc)
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	if !bytes.Equal(in, out) {
		t.Fatalf("%s: wrote %q, read %q", name, out, in)
	}
	return d
}

func TestFilesComeBackAsTheyWere(t *testing.T) {
	cases := map[string][]byte{
		"lf":          []byte("one\ntwo\n"),
		"crlf":        []byte("one\r\ntwo\r\n"),
		"no end":      []byte("one\r\ntwo"),
		"mixed":       []byte("a\r\nb\nc\rd\r\n"),
		"empty":       {},
		"bom":         append([]byte{0xEF, 0xBB, 0xBF}, "héllo\r\n"...),
		"utf8":        []byte("añadir € ✓ 日本\n"),
		"blank lines": []byte("\n\n\r\n\n"),
	}
	for name, in := range cases {
		roundTrip(t, name, in)
	}
	// UTF-16 both ways, with a character outside the BMP.
	for _, enc := range []Encoding{EncUTF16LE, EncUTF16BE} {
		lines := TextFragment("añ 😀\nb", EolCRLF)
		data, err := Encode(lines, enc)
		if err != nil {
			t.Fatal(err)
		}
		d := roundTrip(t, enc.String(), data)
		if d.Enc != enc || FragmentText(d.Lines) != "añ 😀\nb" {
			t.Fatalf("%s: %v %q", enc, d.Enc, FragmentText(d.Lines))
		}
	}
}

func TestWindows1252RoundTripsEveryByte(t *testing.T) {
	var in []byte
	for c := 1; c < 256; c++ {
		in = append(in, byte(c))
	}
	d := roundTrip(t, "cp1252", in)
	if d.Enc != EncCP1252 {
		t.Fatalf("read as %v", d.Enc)
	}
	if got := string(Decode([]byte{0x80, 0x93, 'x', 0x94}).Lines[0].R); got != "€“x”" {
		t.Fatalf("got %q", got)
	}
	_, err := Encode(TextFragment("café 中", EolLF), EncCP1252)
	if u, ok := err.(ErrUnencodable); !ok || string(u.Cannot) != "中" {
		t.Fatalf("want ErrUnencodable for 中, got %v", err)
	}
}

func TestEndingsAndBinary(t *testing.T) {
	d := Decode([]byte("a\r\nb\r\nc\n"))
	if d.Eol != EolCRLF || !d.Mixed {
		t.Fatalf("eol %c mixed %v", d.Eol, d.Mixed)
	}
	if d := Decode([]byte("a\nb\r\n")); d.Eol != EolCRLF {
		t.Fatalf("a tie is CRLF, got %c", d.Eol)
	}
	if d := Decode([]byte("one line")); d.Eol != EolLF || d.Mixed {
		t.Fatalf("no ending: %c %v", d.Eol, d.Mixed)
	}
	if !Decode([]byte("PK\x03\x04\x00\x00")).Binary {
		t.Fatal("NUL bytes are binary")
	}
}

func TestHistory(t *testing.T) {
	b := NewBuffer("")
	b.SetBytes([]byte("hello\r\nworld\n"))
	for _, r := range " there" {
		b.Cur = b.Edit(Pos{0, b.Cur.Col + 5*boolInt(b.Cur.Col == 0)}, Pos{0, b.Cur.Col + 5*boolInt(b.Cur.Col == 0)}, []Line{{R: []rune{r}}}, "type")
	}
	if b.Text() != "hello there\r\nworld\n" {
		t.Fatalf("%q", b.Text())
	}
	if !b.Modified() {
		t.Fatal("modified")
	}
	// One word typed: one undo step (a space starts a new one).
	b.Undo()
	b.Undo()
	if b.Text() != "hello\r\nworld\n" || b.Modified() {
		t.Fatalf("after undo %q modified %v", b.Text(), b.Modified())
	}
	b.Redo()
	b.Redo()
	if b.Text() != "hello there\r\nworld\n" {
		t.Fatalf("after redo %q", b.Text())
	}
	// A break typed takes the file's commonest ending; the line after keeps its own.
	b.Edit(Pos{0, 5}, Pos{0, 5}, TextFragment("\n", b.Eol), "")
	if b.Text() != "hello\r\n there\r\nworld\n" {
		t.Fatalf("%q", b.Text())
	}
	b.Undo()
	if b.Text() != "hello there\r\nworld\n" {
		t.Fatalf("%q", b.Text())
	}
}

func boolInt(v bool) int {
	if v {
		return 1
	}
	return 0
}

func TestDeletesMergeBothWays(t *testing.T) {
	b := NewBuffer("")
	b.SetBytes([]byte("abcdef"))
	// Backspace three times from the end: one step.
	b.Cur = Pos{0, 6}
	for i := 0; i < 3; i++ {
		c := b.Cur
		b.Edit(Pos{0, c.Col - 1}, c, nil, "delete")
	}
	if b.Text() != "abc" || len(b.undo) != 1 {
		t.Fatalf("%q steps %d", b.Text(), len(b.undo))
	}
	b.Undo()
	if b.Text() != "abcdef" {
		t.Fatalf("undo backspaces: %q", b.Text())
	}
	// Delete three times at the start: one step, undone whole.
	b.Cur = Pos{0, 0}
	for i := 0; i < 3; i++ {
		b.Edit(Pos{0, 0}, Pos{0, 1}, nil, "delete")
		b.Cur = Pos{0, 0}
	}
	if b.Text() != "def" || len(b.undo) != 1 {
		t.Fatalf("%q steps %d", b.Text(), len(b.undo))
	}
	b.Undo()
	if b.Text() != "abcdef" {
		t.Fatalf("undo deletes: %q", b.Text())
	}
	// Typing after a pause is a new step.
	b.Edit(Pos{0, 6}, Pos{0, 6}, []Line{{R: []rune("x")}}, "type")
	b.undo[len(b.undo)-1].at = time.Now().Add(-time.Minute)
	b.Edit(Pos{0, 7}, Pos{0, 7}, []Line{{R: []rune("y")}}, "type")
	if len(b.undo) != 2 {
		t.Fatalf("steps %d", len(b.undo))
	}
}

func TestSavedStateSurvivesUndoPastIt(t *testing.T) {
	b := NewBuffer("")
	b.SetBytes([]byte("a"))
	b.Edit(Pos{0, 1}, Pos{0, 1}, []Line{{R: []rune("b")}}, "")
	b.savedAt = len(b.undo) // saved with "ab"
	b.Undo()
	if !b.Modified() {
		t.Fatal("undone past the save: modified")
	}
	b.Edit(Pos{0, 1}, Pos{0, 1}, []Line{{R: []rune("c")}}, "")
	b.Undo()
	if !b.Modified() {
		t.Fatal("the saved text is no longer in the history: still modified")
	}
}
