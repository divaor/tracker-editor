package main

// Files as Tinta reads and writes them (electron/diskFiles.cjs): UTF-8 (with or without a BOM),
// UTF-16 with a BOM, else Windows-1252 (Tinta's own table, the five undefined bytes kept as
// U+0081…, so bytes round-trip). Every line keeps its own ending (CRLF, LF or a lone CR), so a
// file with mixed endings is written back as it was except for the lines edited; new lines take
// the file's most common ending. A character Windows-1252 cannot hold is never written as a wrong
// byte: saving says so and offers UTF-8.

import (
	"bytes"
	"unicode/utf16"
	"unicode/utf8"
)

type Encoding int

const (
	EncUTF8 Encoding = iota
	EncUTF8BOM
	EncUTF16LE
	EncUTF16BE
	EncCP1252
)

func (e Encoding) String() string {
	switch e {
	case EncUTF8BOM:
		return "UTF-8 BOM"
	case EncUTF16LE:
		return "UTF-16 LE"
	case EncUTF16BE:
		return "UTF-16 BE"
	case EncCP1252:
		return "Windows-1252"
	}
	return "UTF-8"
}

// Line endings: what follows a line. EolNone only on the last line.
const (
	EolNone byte = 0
	EolLF   byte = 'L'
	EolCRLF byte = 'C'
	EolCR   byte = 'R'
)

func eolName(e byte) string {
	switch e {
	case EolCRLF:
		return "CRLF"
	case EolCR:
		return "CR"
	}
	return "LF"
}

func eolBytes(e byte) string {
	switch e {
	case EolCRLF:
		return "\r\n"
	case EolCR:
		return "\r"
	case EolLF:
		return "\n"
	}
	return ""
}

// A line of text and the ending after it.
type Line struct {
	R   []rune
	Eol byte
}

// Windows-1252's 0x80–0x9F (Tinta's CP1252_HIGH).
var cp1252High = [32]rune{
	0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
	0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
}

var cp1252Back = func() map[rune]byte {
	m := map[rune]byte{}
	for i, r := range cp1252High {
		m[r] = byte(0x80 + i)
	}
	return m
}()

// Decoded is a file's text as lines, how it was written, and whether it looks binary.
type Decoded struct {
	Lines  []Line
	Enc    Encoding
	Eol    byte // the most common ending (a tie: CRLF); LF for a file without any
	Mixed  bool
	Binary bool
}

// Decode reads a file's bytes.
func Decode(b []byte) Decoded {
	var text []rune
	enc := EncUTF8
	switch {
	case bytes.HasPrefix(b, []byte{0xEF, 0xBB, 0xBF}):
		enc = EncUTF8BOM
		text = []rune(string(b[3:]))
	case bytes.HasPrefix(b, []byte{0xFF, 0xFE}):
		enc = EncUTF16LE
		text = decodeUTF16(b[2:], false)
	case bytes.HasPrefix(b, []byte{0xFE, 0xFF}):
		enc = EncUTF16BE
		text = decodeUTF16(b[2:], true)
	default:
		if bytes.IndexByte(b[:min(len(b), 8192)], 0) >= 0 {
			return Decoded{Lines: []Line{{}}, Eol: EolLF, Binary: true}
		}
		if utf8.Valid(b) {
			text = []rune(string(b))
		} else {
			enc = EncCP1252
			text = make([]rune, len(b))
			for i, c := range b {
				if c >= 0x80 && c <= 0x9f {
					text[i] = cp1252High[c-0x80]
				} else {
					text[i] = rune(c)
				}
			}
		}
	}
	lines, counts := splitLines(text)
	d := Decoded{Lines: lines, Enc: enc, Eol: EolLF}
	kinds := 0
	for _, n := range counts {
		if n > 0 {
			kinds++
		}
	}
	d.Mixed = kinds > 1
	switch {
	case counts[0] >= counts[1] && counts[0] >= counts[2] && counts[0] > 0:
		d.Eol = EolCRLF
	case counts[1] >= counts[2] && counts[1] > 0:
		d.Eol = EolLF
	case counts[2] > 0:
		d.Eol = EolCR
	}
	return d
}

func decodeUTF16(b []byte, big bool) []rune {
	n := len(b) / 2
	u := make([]uint16, n)
	for i := 0; i < n; i++ {
		if big {
			u[i] = uint16(b[2*i])<<8 | uint16(b[2*i+1])
		} else {
			u[i] = uint16(b[2*i+1])<<8 | uint16(b[2*i])
		}
	}
	return utf16.Decode(u)
}

// splitLines cuts text at CRLF, LF and lone CR, keeping each line's ending; the counts are
// CRLF, LF, CR.
func splitLines(text []rune) ([]Line, [3]int) {
	var counts [3]int
	lines := []Line{}
	start := 0
	for i := 0; i < len(text); i++ {
		switch text[i] {
		case '\r':
			if i+1 < len(text) && text[i+1] == '\n' {
				lines = append(lines, Line{R: clone(text[start:i]), Eol: EolCRLF})
				counts[0]++
				i++
			} else {
				lines = append(lines, Line{R: clone(text[start:i]), Eol: EolCR})
				counts[2]++
			}
			start = i + 1
		case '\n':
			lines = append(lines, Line{R: clone(text[start:i]), Eol: EolLF})
			counts[1]++
			start = i + 1
		}
	}
	lines = append(lines, Line{R: clone(text[start:])})
	return lines, counts
}

func clone(r []rune) []rune {
	out := make([]rune, len(r))
	copy(out, r)
	return out
}

// ErrUnencodable: Windows-1252 cannot hold a character of the text (Cannot lists a few).
type ErrUnencodable struct{ Cannot []rune }

func (e ErrUnencodable) Error() string {
	return "Windows-1252 cannot hold " + string(e.Cannot)
}

// Encode writes lines back with their own endings in enc.
func Encode(lines []Line, enc Encoding) ([]byte, error) {
	var sb []rune
	for _, l := range lines {
		sb = append(sb, l.R...)
		sb = append(sb, []rune(eolBytes(l.Eol))...)
	}
	switch enc {
	case EncUTF8BOM:
		return append([]byte{0xEF, 0xBB, 0xBF}, []byte(string(sb))...), nil
	case EncUTF16LE, EncUTF16BE:
		u := utf16.Encode(sb)
		out := make([]byte, 2, 2+2*len(u))
		if enc == EncUTF16LE {
			out[0], out[1] = 0xFF, 0xFE
		} else {
			out[0], out[1] = 0xFE, 0xFF
		}
		for _, c := range u {
			if enc == EncUTF16LE {
				out = append(out, byte(c), byte(c>>8))
			} else {
				out = append(out, byte(c>>8), byte(c))
			}
		}
		return out, nil
	case EncCP1252:
		out := make([]byte, 0, len(sb))
		var cannot []rune
		for _, r := range sb {
			switch {
			case r < 0x80 || (r >= 0xa0 && r <= 0xff):
				out = append(out, byte(r))
			default:
				if c, ok := cp1252Back[r]; ok {
					out = append(out, c)
				} else if len(cannot) < 5 {
					cannot = append(cannot, r)
				} else if cannot != nil {
					continue
				}
			}
		}
		if cannot != nil {
			return nil, ErrUnencodable{Cannot: cannot}
		}
		return out, nil
	}
	return []byte(string(sb)), nil
}
