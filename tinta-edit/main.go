// tinta-edit: Tinta's text editor for the terminal (Windows, macOS, Linux; one file, no setup).
package main

import (
	"fmt"
	"io"
	"os"
	"os/signal"
	"regexp"
	"strconv"
	"strings"
	"syscall"

	"github.com/gdamore/tcell/v2"
)

var version = "dev" // set when built: -ldflags "-X main.version=…"

const usage = `tinta-edit %s — Tinta's text editor for the terminal

  tinta-edit [options] [file[:line[:column]] | +line file]...

  tinta-edit notes.txt            open (or make) a file
  tinta-edit app.log:120:5        at line 120, column 5
  tinta-edit +120 app.log         the same, as other editors take it
  tinta-edit a.conf b.conf        several files, one tab each
  some-command | tinta-edit -     what a command printed

Options:
  -r, --read-only   only view the files
  -w, --wrap        wrap long lines (Alt+Z switches it)
      --no-mouse    leave the mouse to the terminal (Alt+M switches it)
  -v, --version     the version
  -h, --help        this

Keys: Ctrl+S save, Ctrl+Q quit, Ctrl+F find, Ctrl+R replace, Ctrl+G go to line,
Ctrl+Z undo, Ctrl+P every command, F1 help.
`

type target struct {
	path      string
	line, col int
	stdin     bool
}

var lineSuffix = regexp.MustCompile(`^(.+?):(\d+)(?::(\d+))?:?$`)

// splitLineSuffix: "file:12:3" → file, 12, 3 (a file whose name is that, as it is).
func splitLineSuffix(arg string) (string, int, int) {
	if _, err := os.Stat(arg); err == nil {
		return arg, 0, 0
	}
	m := lineSuffix.FindStringSubmatch(arg)
	if m == nil || len(m[1]) == 1 { // "C:12" is a drive's folder, not a line
		return arg, 0, 0
	}
	line, _ := strconv.Atoi(m[2])
	col, _ := strconv.Atoi(m[3])
	return m[1], line, col
}

func parseArgs(args []string) (targets []target, readOnly, wrap, mouse bool, err error) {
	mouse = true
	nextLine, nextCol := 0, 0
	noMore := false
	for i := 0; i < len(args); i++ {
		a := args[i]
		switch {
		case !noMore && a == "--":
			noMore = true
		case !noMore && (a == "-h" || a == "--help" || a == "/?"):
			return nil, false, false, false, errHelp
		case !noMore && (a == "-v" || a == "--version"):
			return nil, false, false, false, errVersion
		case !noMore && (a == "-r" || a == "--read-only" || a == "--view"):
			readOnly = true
		case !noMore && (a == "-w" || a == "--wrap"):
			wrap = true
		case !noMore && a == "--no-mouse":
			mouse = false
		case !noMore && a == "-":
			targets = append(targets, target{stdin: true})
		case !noMore && strings.HasPrefix(a, "+") && len(a) > 1:
			spec := a[1:]
			var l, c int
			if _, e := fmt.Sscanf(strings.ReplaceAll(spec, ",", ":"), "%d:%d", &l, &c); e != nil {
				if _, e := fmt.Sscanf(spec, "%d", &l); e != nil {
					return nil, false, false, false, fmt.Errorf("%s: a line number goes after +", a)
				}
			}
			nextLine, nextCol = l, c
		case !noMore && strings.HasPrefix(a, "-") && len(a) > 1:
			return nil, false, false, false, fmt.Errorf("unknown option %s (tinta-edit --help lists them)", a)
		default:
			p, l, c := a, 0, 0
			if !noMore {
				p, l, c = splitLineSuffix(a)
			}
			if nextLine > 0 {
				l, c, nextLine, nextCol = nextLine, nextCol, 0, 0
			}
			targets = append(targets, target{path: p, line: l, col: c})
		}
	}
	return targets, readOnly, wrap, mouse, nil
}

var (
	errHelp    = fmt.Errorf("help")
	errVersion = fmt.Errorf("version")
)

func main() {
	os.Exit(run(os.Args[1:]))
}

func run(args []string) int {
	targets, readOnly, wrap, mouse, err := parseArgs(args)
	switch err {
	case nil:
	case errHelp:
		fmt.Printf(usage, version)
		return 0
	case errVersion:
		fmt.Printf("tinta-edit %s\n", version)
		return 0
	default:
		fmt.Fprintln(os.Stderr, "tinta-edit:", err)
		return 2
	}

	var stdinText []byte
	for _, t := range targets {
		if t.stdin {
			stdinText, err = io.ReadAll(io.LimitReader(os.Stdin, maxFileBytes+1))
			if err != nil {
				fmt.Fprintln(os.Stderr, "tinta-edit: could not read what came in:", err)
				return 1
			}
			break
		}
	}

	s, err := tcell.NewScreen()
	if err == nil {
		err = s.Init()
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "tinta-edit: this needs a terminal:", err)
		return 1
	}
	e := NewEditor(s)
	e.viewOnly, e.wrap, e.mouse = readOnly, wrap, mouse
	var problems []string
	for _, t := range targets {
		if t.stdin {
			e.NewUntitled(stdinText)
			if readOnly {
				e.buf().ReadOnly = true
			}
			continue
		}
		if err := e.Open(t.path, t.line, t.col); err != nil {
			problems = append(problems, fmt.Sprintf("%s %v", home(t.path), err))
		}
	}
	if len(e.bufs) == 0 {
		e.NewUntitled(nil)
	}
	switch {
	case len(problems) > 0:
		e.fail("Not opened: %s", strings.Join(problems, "; "))
	case e.buf().IsNew:
		e.say("%s is a new file: Ctrl+S makes it. F1 for help.", e.buf().Name())
	case e.buf().NoWrite && !e.buf().ReadOnly:
		if way := findAdminWay(); way.How != "" {
			e.say("You may not write %s: Ctrl+S offers to save it as administrator.", e.buf().Name())
		} else {
			e.say("You may not write %s (%s).", e.buf().Name(), way.Why)
		}
	case e.buf().Mixed:
		e.say("This file mixes line endings: each line keeps its own (Ctrl+P → Line endings).")
	default:
		e.say("F1 help · Ctrl+S save · Ctrl+Q quit")
	}

	// The connection dropping (SIGHUP) or the program being ended: unsaved text is kept.
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGHUP, syscall.SIGTERM)
	go func() {
		got := <-sig
		e.mu.Lock()
		kept := recoverBuffers(e.bufs)
		if got != syscall.SIGHUP {
			s.Fini()
			for _, k := range kept {
				fmt.Fprintln(os.Stderr, "tinta-edit: unsaved text kept in", k)
			}
		}
		os.Exit(1)
	}()

	func() {
		defer func() {
			if r := recover(); r != nil {
				kept := recoverBuffers(e.bufs)
				s.Fini()
				fmt.Fprintln(os.Stderr, "tinta-edit stopped on an error:", r)
				for _, k := range kept {
					fmt.Fprintln(os.Stderr, "unsaved text kept in", k)
				}
				os.Exit(3)
			}
		}()
		e.Run()
	}()
	s.Fini()
	return e.exitCode
}
