package main

import "testing"

func classesOf(t *testing.T, name, text string) (*Buffer, func(line int, sub string) byte) {
	t.Helper()
	b := NewBuffer(name)
	b.SetBytes([]byte(text))
	return b, func(line int, sub string) byte {
		r := string(b.Lines[line].R)
		i := indexRunes(r, sub)
		if i < 0 {
			t.Fatalf("no %q in line %d", sub, line)
		}
		return b.Classes(line)[i]
	}
}

func indexRunes(s, sub string) int {
	rs, ss := []rune(s), []rune(sub)
	for i := 0; i+len(ss) <= len(rs); i++ {
		if string(rs[i:i+len(ss)]) == sub {
			return i
		}
	}
	return -1
}

func TestHighlighting(t *testing.T) {
	_, at := classesOf(t, "main.go", "package main // hi\nvar s = \"x\" /* open\nstill */ 42\nx := `raw\nraw`")
	checks := []struct {
		line int
		sub  string
		want byte
	}{
		{0, "package", clKeyword}, {0, "hi", clComment}, {1, "\"x\"", clString}, {1, "open", clComment},
		{2, "still", clComment}, {2, "42", clNumber}, {4, "raw`", clString},
	}
	for _, c := range checks {
		if got := at(c.line, c.sub); got != c.want {
			t.Errorf("%q on line %d: %d, want %d", c.sub, c.line, got, c.want)
		}
	}
	_, ps := classesOf(t, "x.ps1", "<# note\n#> Get-Item $x -eq 'a'")
	if ps(1, "Get") != clNormal || ps(0, "note") != clComment || ps(1, "-eq") != clKeyword || ps(1, "'a'") != clString {
		t.Error("PowerShell")
	}
	b, yml := classesOf(t, "c.yaml", "name: web # c\nport: 80")
	if yml(0, "name") != clKey || yml(0, "c") != clComment || yml(1, "80") != clNumber {
		t.Error("YAML")
	}
	// An edit above changes what lines below start inside.
	b2, _ := classesOf(t, "a.c", "int a;\nint b;\n")
	if b2.Classes(1)[0] != clKeyword {
		t.Fatal("int")
	}
	b2.Edit(Pos{0, 0}, Pos{0, 0}, []Line{{R: []rune("/* ")}}, "")
	if b2.Classes(1)[0] != clComment {
		t.Fatal("the comment opened above")
	}
	_ = b
	if langFor("/etc/nginx/sites-enabled/site.conf", "").Name != "nginx" || langFor("Dockerfile", "").Name != "Dockerfile" || langFor("run", "#!/usr/bin/env python3").Name != "Python" {
		t.Error("languages by name and #!")
	}
}

func TestColumnsAndWrap(t *testing.T) {
	r := []rune("\tab日本x")
	if v := vcolOf(r, 1, 4); v != 4 {
		t.Fatalf("after a tab %d", v)
	}
	if v := vcolOf(r, 5, 4); v != 10 {
		t.Fatalf("after wide %d", v)
	}
	if c := colAtV(r, 2, 4); c != 0 {
		t.Fatalf("inside the tab %d", c)
	}
	starts := wrapRows([]rune("aaaa bbbb cccc dddd"), 10, 4)
	if len(starts) != 2 || starts[1] != 10 {
		t.Fatalf("%v", starts)
	}
	if rows := wrapRows([]rune("abcdefghijklmnopqrstuvwxyz"), 10, 4); len(rows) != 3 || rows[1] != 10 {
		t.Fatalf("hard breaks %v", rows)
	}
}
