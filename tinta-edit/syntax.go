package main

// Colors for the usual languages of a server's files: a small tokenizer per language (comments,
// strings, numbers, keywords; tags in markup; keys in config files; headings in Markdown). What a
// line starts inside (a block comment, a string that goes on) is carried from the line before,
// kept per line and worked out again from the first line edited.

import (
	"path/filepath"
	"strings"
	"unicode"
)

const (
	clNormal byte = iota
	clKeyword
	clString
	clComment
	clNumber
	clTag
	clKey
	clHeading
)

type Lang struct {
	Name          string
	LineComment   []string
	BlockComments [][2]string
	Quotes        string // characters that start a string
	MultiQuote    string // of those, ones whose strings may go on past the line
	Keywords      map[string]bool
	Constants     map[string]bool
	NoCase        bool // keywords in any case (SQL, PowerShell, batch)
	Markup        bool
	Keys          bool // "key:" / "key =" at a line's start
	Headings      bool
	Sections      bool // [section] lines
	LineStartOnly bool // line comments only at a line's start (after spaces): batch's REM, ini's ;
}

func words(s string) map[string]bool {
	m := map[string]bool{}
	for _, w := range strings.Fields(s) {
		m[w] = true
	}
	return m
}

var cLike = "if else for while do switch case default break continue return goto"
var constants = words("true false null nil None True False undefined NULL")

var langs = map[string]*Lang{
	"go": {Name: "Go", LineComment: []string{"//"}, BlockComments: [][2]string{{"/*", "*/"}}, Quotes: "\"'`", MultiQuote: "`",
		Keywords: words("break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var")},
	"c": {Name: "C/C++", LineComment: []string{"//"}, BlockComments: [][2]string{{"/*", "*/"}}, Quotes: "\"'",
		Keywords: words(cLike + " auto char class const delete double enum extern float inline int long namespace new private protected public register short signed sizeof static struct template this typedef union unsigned using virtual void volatile #include #define #if #ifdef #ifndef #endif #else #pragma")},
	"cs": {Name: "C#", LineComment: []string{"//"}, BlockComments: [][2]string{{"/*", "*/"}}, Quotes: "\"'",
		Keywords: words(cLike + " abstract as async await base bool byte catch char class const decimal delegate double enum event explicit extern finally fixed float foreach get implicit in int interface internal is lock long namespace new object operator out override params private protected public readonly ref sbyte sealed set short static string struct this throw try typeof uint ulong using var virtual void")},
	"java": {Name: "Java", LineComment: []string{"//"}, BlockComments: [][2]string{{"/*", "*/"}}, Quotes: "\"'",
		Keywords: words(cLike + " abstract boolean byte catch char class extends final finally float implements import instanceof int interface long native new package private protected public short static super synchronized this throw throws try var void volatile")},
	"js": {Name: "JavaScript", LineComment: []string{"//"}, BlockComments: [][2]string{{"/*", "*/"}}, Quotes: "\"'`", MultiQuote: "`",
		Keywords: words(cLike + " async await catch class const debugger delete export extends finally from function import in instanceof let new of static super this throw try typeof var void with yield interface type enum implements private public readonly")},
	"rust": {Name: "Rust", LineComment: []string{"//"}, BlockComments: [][2]string{{"/*", "*/"}}, Quotes: "\"",
		Keywords: words("as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while")},
	"php": {Name: "PHP", LineComment: []string{"//", "#"}, BlockComments: [][2]string{{"/*", "*/"}}, Quotes: "\"'",
		Keywords: words(cLike + " abstract array as catch class clone const echo elseif extends final finally fn foreach function global implements include include_once instanceof interface namespace new private protected public require require_once static throw trait try use var yield"), NoCase: true},
	"css":  {Name: "CSS", BlockComments: [][2]string{{"/*", "*/"}}, Quotes: "\"'", Keys: true},
	"json": {Name: "JSON", Quotes: "\"", LineComment: []string{"//"}, BlockComments: [][2]string{{"/*", "*/"}}},
	"py": {Name: "Python", LineComment: []string{"#"}, Quotes: "\"'",
		Keywords: words("and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield self")},
	"rb": {Name: "Ruby", LineComment: []string{"#"}, Quotes: "\"'",
		Keywords: words("alias and begin break case class def defined? do else elsif end ensure for if in module next not or redo rescue retry return self super then undef unless until when while yield require")},
	"sh": {Name: "Shell", LineComment: []string{"#"}, Quotes: "\"'",
		Keywords: words("if then else elif fi case esac for while until do done in function return local export readonly set unset shift exit source alias echo cd")},
	"ps": {Name: "PowerShell", LineComment: []string{"#"}, BlockComments: [][2]string{{"<#", "#>"}}, Quotes: "\"'", NoCase: true,
		Keywords: words("begin break catch class continue data do dynamicparam else elseif end enum exit filter finally for foreach from function if in param process return switch throw trap try until using while -eq -ne -gt -lt -ge -le -like -notlike -match -notmatch -and -or -not")},
	"bat": {Name: "Batch", LineComment: []string{"rem ", "::", "@rem "}, Quotes: "\"", NoCase: true, LineStartOnly: true,
		Keywords: words("echo set if else goto call exit for in do not exist defined errorlevel setlocal endlocal pause shift start cd pushd popd @echo")},
	"sql": {Name: "SQL", LineComment: []string{"--"}, BlockComments: [][2]string{{"/*", "*/"}}, Quotes: "'\"", NoCase: true,
		Keywords: words("select from where and or not insert into values update set delete create table alter drop index view join left right inner outer full on group by order having limit offset as distinct union all case when then else end is null like in exists between primary key foreign references default begin commit rollback transaction declare procedure function returns return")},
	"yaml": {Name: "YAML", LineComment: []string{"#"}, Quotes: "\"'", Keys: true},
	"ini":  {Name: "Config", LineComment: []string{"#", ";"}, Quotes: "\"", Keys: true, Sections: true, LineStartOnly: true},
	"toml": {Name: "TOML", LineComment: []string{"#"}, Quotes: "\"'", Keys: true, Sections: true},
	"xml":  {Name: "XML", BlockComments: [][2]string{{"<!--", "-->"}}, Markup: true},
	"html": {Name: "HTML", BlockComments: [][2]string{{"<!--", "-->"}}, Markup: true},
	"md":   {Name: "Markdown", Headings: true},
	"docker": {Name: "Dockerfile", LineComment: []string{"#"}, Quotes: "\"'", NoCase: false,
		Keywords: words("FROM RUN CMD LABEL EXPOSE ENV ADD COPY ENTRYPOINT VOLUME USER WORKDIR ARG ONBUILD STOPSIGNAL HEALTHCHECK SHELL AS")},
	"make": {Name: "Makefile", LineComment: []string{"#"}, Quotes: "\"'", Keys: true},
	"nginx": {Name: "nginx", LineComment: []string{"#"}, Quotes: "\"'",
		Keywords: words("server location listen server_name root index return rewrite proxy_pass include upstream http events if set try_files error_page access_log error_log ssl_certificate ssl_certificate_key")},
	"text": {Name: "Plain text"},
}

var extLang = map[string]string{
	".go": "go", ".c": "c", ".h": "c", ".cpp": "c", ".cc": "c", ".hpp": "c", ".cxx": "c", ".cs": "cs", ".java": "java", ".kt": "java", ".scala": "java", ".swift": "java",
	".js": "js", ".mjs": "js", ".cjs": "js", ".jsx": "js", ".ts": "js", ".tsx": "js", ".rs": "rust", ".php": "php",
	".css": "css", ".scss": "css", ".less": "css", ".json": "json", ".jsonc": "json", ".py": "py", ".rb": "rb",
	".sh": "sh", ".bash": "sh", ".zsh": "sh", ".ksh": "sh", ".fish": "sh", ".ps1": "ps", ".psm1": "ps", ".psd1": "ps",
	".bat": "bat", ".cmd": "bat", ".sql": "sql", ".yaml": "yaml", ".yml": "yaml", ".ini": "ini", ".conf": "ini", ".cfg": "ini",
	".properties": "ini", ".env": "ini", ".toml": "toml", ".xml": "xml", ".config": "xml", ".csproj": "xml", ".xaml": "xml", ".svg": "xml",
	".plist": "xml", ".html": "html", ".htm": "html", ".vue": "html", ".md": "md", ".markdown": "md",
}

// langFor picks by name, then by the first line (#!).
func langFor(path, first string) *Lang {
	base := strings.ToLower(filepath.Base(path))
	switch {
	case base == "dockerfile" || strings.HasPrefix(base, "dockerfile.") || strings.HasSuffix(base, ".dockerfile"):
		return langs["docker"]
	case base == "makefile" || base == "gnumakefile" || strings.HasSuffix(base, ".mk"):
		return langs["make"]
	case strings.Contains(strings.ToLower(path), "nginx") && strings.HasSuffix(base, ".conf"):
		return langs["nginx"]
	case base == ".bashrc" || base == ".profile" || base == ".bash_profile" || base == ".zshrc" || base == ".zshenv":
		return langs["sh"]
	case base == ".gitconfig" || base == ".editorconfig" || strings.HasPrefix(base, ".env"):
		return langs["ini"]
	}
	if id, ok := extLang[filepath.Ext(base)]; ok {
		return langs[id]
	}
	if strings.HasPrefix(first, "#!") {
		switch {
		case strings.Contains(first, "python"):
			return langs["py"]
		case strings.Contains(first, "node"):
			return langs["js"]
		case strings.Contains(first, "pwsh") || strings.Contains(first, "powershell"):
			return langs["ps"]
		case strings.Contains(first, "ruby"):
			return langs["rb"]
		default:
			return langs["sh"]
		}
	}
	if strings.HasPrefix(strings.TrimSpace(first), "<?xml") {
		return langs["xml"]
	}
	return langs["text"]
}

// What a line starts inside: 0 nothing, 1+i the i-th block comment, 64+q a string of quote q.
type hlState uint16

const stringState = 64

type highlightCache struct {
	starts []hlState // the state at the start of line i, known for i < len(starts)
}

func (h *highlightCache) dirty(line int) {
	if line+1 < len(h.starts) {
		h.starts = h.starts[:line+1]
	}
}

// Classes gives a class per rune of line n.
func (b *Buffer) Classes(n int) []byte {
	l := b.lang
	if l == nil || l.Name == "Plain text" {
		return nil
	}
	h := b.hl
	if len(h.starts) == 0 {
		h.starts = append(h.starts, 0)
	}
	for len(h.starts) <= n {
		i := len(h.starts) - 1
		_, end := highlightLine(l, b.Lines[i].R, h.starts[i])
		h.starts = append(h.starts, end)
	}
	cls, _ := highlightLine(l, b.Lines[n].R, h.starts[n])
	return cls
}

func hasAt(r []rune, i int, s string, nocase bool) bool {
	rs := []rune(s)
	if i+len(rs) > len(r) {
		return false
	}
	for k, c := range rs {
		x := r[i+k]
		if nocase {
			x = unicode.ToLower(x)
		}
		if x != c {
			return false
		}
	}
	return true
}

func isWordRune(c rune) bool { return c == '_' || unicode.IsLetter(c) || unicode.IsDigit(c) }

func highlightLine(l *Lang, r []rune, start hlState) ([]byte, hlState) {
	cls := make([]byte, len(r))
	state := start
	i := 0
	fill := func(from, to int, c byte) {
		for k := from; k < to && k < len(cls); k++ {
			cls[k] = c
		}
	}
	// Carried over: a block comment or a string still open.
	if state > 0 && state < stringState {
		end := l.BlockComments[state-1][1]
		j := i
		for ; j < len(r); j++ {
			if hasAt(r, j, end, false) {
				j += len([]rune(end))
				state = 0
				break
			}
		}
		fill(0, j, clComment)
		i = j
		if state != 0 {
			return cls, state
		}
	} else if state >= stringState {
		q := rune(state - stringState)
		j := i
		closed := false
		for ; j < len(r); j++ {
			if r[j] == '\\' {
				j++
				continue
			}
			if r[j] == q {
				j++
				closed = true
				break
			}
		}
		fill(0, j, clString)
		i = j
		if !closed {
			return cls, state
		}
		state = 0
	}
	firstText := 0
	for firstText < len(r) && (r[firstText] == ' ' || r[firstText] == '\t') {
		firstText++
	}
	if l.Headings && firstText < len(r) && r[firstText] == '#' {
		fill(0, len(r), clHeading)
		return cls, 0
	}
	if l.Sections && firstText < len(r) && r[firstText] == '[' {
		fill(firstText, len(r), clHeading)
		return cls, 0
	}
	if l.Keys && i == 0 {
		// key: or key = before anything else
		j := firstText
		for j < len(r) && r[j] != ':' && r[j] != '=' && r[j] != '#' && r[j] != '"' && r[j] != '\'' {
			j++
		}
		if j < len(r) && j > firstText && (r[j] == ':' || r[j] == '=') {
			fill(firstText, j, clKey)
			i = j
		}
	}
	for i < len(r) {
		c := r[i]
		// Line comments.
		if l.LineStartOnly && i != firstText {
			// only at the start
		} else {
			done := false
			for _, lc := range l.LineComment {
				if hasAt(r, i, lc, l.NoCase) || (strings.HasSuffix(lc, " ") && hasAt(r, i, strings.TrimSpace(lc), l.NoCase) && i+len([]rune(strings.TrimSpace(lc))) == len(r)) {
					// a "#" inside a word is not a comment (shell's a#b, URLs' #anchors in some files)
					if lc == "#" && i > 0 && !unicode.IsSpace(r[i-1]) && l.Name == "Shell" {
						continue
					}
					fill(i, len(r), clComment)
					return cls, state
				}
			}
			_ = done
		}
		// Block comments.
		opened := false
		for bi, bc := range l.BlockComments {
			if hasAt(r, i, bc[0], false) {
				j := i + len([]rune(bc[0]))
				end := -1
				for k := j; k < len(r); k++ {
					if hasAt(r, k, bc[1], false) {
						end = k + len([]rune(bc[1]))
						break
					}
				}
				if end < 0 {
					fill(i, len(r), clComment)
					return cls, hlState(1 + bi)
				}
				fill(i, end, clComment)
				i = end
				opened = true
				break
			}
		}
		if opened {
			continue
		}
		// Markup: a tag's name and its attributes' values.
		if l.Markup && c == '<' {
			j := i + 1
			if j < len(r) && (r[j] == '/' || r[j] == '?' || r[j] == '!') {
				j++
			}
			k := j
			for k < len(r) && (isWordRune(r[k]) || r[k] == '-' || r[k] == ':' || r[k] == '.') {
				k++
			}
			fill(i, k, clTag)
			i = k
			continue
		}
		if l.Markup && c == '>' {
			cls[i] = clTag
			i++
			continue
		}
		// Strings.
		if strings.ContainsRune(l.Quotes, c) && !(c == '\'' && l.Markup) {
			j := i + 1
			closed := false
			for ; j < len(r); j++ {
				if r[j] == '\\' && l.Name != "Batch" && l.Name != "PowerShell" {
					j++
					continue
				}
				if r[j] == c {
					j++
					closed = true
					break
				}
			}
			if j > len(r) {
				j = len(r)
			}
			fill(i, j, clString)
			if !closed && strings.ContainsRune(l.MultiQuote, c) {
				return cls, hlState(stringState + int(c))
			}
			i = j
			continue
		}
		if l.Markup && (c == '"' || c == '\'') {
			j := i + 1
			for j < len(r) && r[j] != c {
				j++
			}
			if j < len(r) {
				j++
			}
			fill(i, j, clString)
			i = j
			continue
		}
		// Numbers.
		if unicode.IsDigit(c) && (i == 0 || !isWordRune(r[i-1])) {
			j := i
			for j < len(r) && (isWordRune(r[j]) || r[j] == '.') {
				j++
			}
			fill(i, j, clNumber)
			i = j
			continue
		}
		// Words: keywords and constants.
		if isWordRune(c) || ((c == '#' || c == '@' || c == '-') && l.Keywords != nil) {
			j := i + 1
			for j < len(r) && (isWordRune(r[j]) || (r[j] == '?' && l.Name == "Ruby")) {
				j++
			}
			w := string(r[i:j])
			if l.NoCase {
				w = strings.ToLower(w)
			}
			switch {
			case l.Keywords[w] || (l.NoCase && l.Keywords[strings.ToUpper(w)]):
				fill(i, j, clKeyword)
			case constants[string(r[i:j])]:
				fill(i, j, clNumber)
			}
			i = j
			continue
		}
		i++
	}
	return cls, state
}
