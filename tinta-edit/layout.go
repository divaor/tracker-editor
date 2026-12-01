package main

// Columns on screen: a tab goes to the next stop, control characters show as ^X (two columns),
// wide characters take two, combining marks none. Soft wrap breaks after a space where it can.

import "github.com/rivo/uniseg"

var widthCache = map[rune]int{}

func runeWidth(r rune) int {
	switch {
	case r < 0x20 || r == 0x7f:
		return 2
	case r < 0x300:
		return 1
	}
	if w, ok := widthCache[r]; ok {
		return w
	}
	w := uniseg.StringWidth(string(r))
	if w > 2 {
		w = 2
	}
	widthCache[r] = w
	return w
}

// cellWidth: the columns rune r takes when it starts at column v.
func cellWidth(r rune, v, tab int) int {
	if r == '\t' {
		if tab < 1 {
			tab = 4
		}
		return tab - v%tab
	}
	return runeWidth(r)
}

// vcolOf: the screen column where rune col starts.
func vcolOf(r []rune, col, tab int) int {
	v := 0
	for i := 0; i < col && i < len(r); i++ {
		v += cellWidth(r[i], v, tab)
	}
	return v
}

// colAtV: the rune whose cells hold screen column v (the line's end past it).
func colAtV(r []rune, v, tab int) int {
	x := 0
	for i := 0; i < len(r); i++ {
		w := cellWidth(r[i], x, tab)
		if v < x+w {
			if w > 1 && v >= x+(w+1)/2 && r[i] != '\t' {
				return i + 1
			}
			return i
		}
		x += w
	}
	return len(r)
}

// wrapRows gives the first rune of each row line r takes at width columns.
func wrapRows(r []rune, width, tab int) []int {
	starts := []int{0}
	if width < 4 {
		width = 4
	}
	rowStart, rowV, v, brk := 0, 0, 0, -1
	vcols := make([]int, 0, 64)
	for i := 0; i < len(r); i++ {
		vcols = append(vcols, v)
		w := cellWidth(r[i], v, tab)
		if v+w-rowV > width && i > rowStart {
			at := i
			if brk > rowStart && brk <= i {
				at = brk
			}
			starts = append(starts, at)
			rowStart, rowV, brk = at, vcols[at], -1
		}
		v += w
		if r[i] == ' ' || r[i] == '\t' {
			brk = i + 1
		}
	}
	return starts
}

// rowOf: which of a line's rows holds column col.
func rowOf(starts []int, col int) int {
	k := 0
	for k+1 < len(starts) && starts[k+1] <= col {
		k++
	}
	return k
}
