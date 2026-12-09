package main

// Reading and saving files. A file that is there is written in place (its owner, mode, links and
// hard links stay as they were), after the new text was written whole beside it, so a full disk
// or a cut connection never leaves half a file: the copy beside it is kept and named. Saving
// refuses when the file changed since it was read, unless asked to write over it.

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const maxFileBytes = 128 << 20

var (
	errChanged = errors.New("the file changed since it was read")
	errIsDir   = errors.New("is a folder")
	errTooBig  = errors.New("is too large for tinta-edit (128 MB at most)")
	errBinary  = errors.New("is not a text file")
)

// The system's line ending, for new files.
func defaultEol() byte {
	if runtime.GOOS == "windows" {
		return EolCRLF
	}
	return EolLF
}

// newFileEol: batch files want CRLF and shell scripts LF wherever they are made.
func newFileEol(path string) byte {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".bat", ".cmd", ".btm":
		return EolCRLF
	case ".sh", ".bash", ".zsh", ".ksh", ".fish":
		return EolLF
	}
	return defaultEol()
}

// writable: the file can be opened for writing (nothing is changed).
func writable(path string) bool {
	f, err := os.OpenFile(path, os.O_WRONLY, 0)
	if err != nil {
		return false
	}
	f.Close()
	return true
}

// Load reads the file at b.Path; one not there yet is an empty new file.
func (b *Buffer) Load() error {
	st, err := os.Stat(b.Path)
	if os.IsNotExist(err) {
		b.IsNew = true
		return nil
	}
	if err != nil {
		return err
	}
	if st.IsDir() {
		return errIsDir
	}
	if st.Size() > maxFileBytes {
		return errTooBig
	}
	data, err := os.ReadFile(b.Path)
	if err != nil {
		return err
	}
	b.SetBytes(data)
	if b.Binary {
		return errBinary
	}
	b.ModTime, b.Size = st.ModTime(), st.Size()
	// Not writable here: still edited, and Ctrl+S offers to save it as administrator.
	b.NoWrite = !writable(b.Path)
	return nil
}

// ChangedOnDisk: the file is not what was read (time or size), or it is gone.
func (b *Buffer) ChangedOnDisk() bool {
	if b.Path == "" || b.IsNew {
		return false
	}
	st, err := os.Stat(b.Path)
	if err != nil {
		return true
	}
	return !st.ModTime().Equal(b.ModTime) || st.Size() != b.Size
}

// Save writes the buffer to path (b.Path when ""). force writes over a file changed since read.
func (b *Buffer) Save(path string, force bool) error {
	if path == "" {
		path = b.Path
	}
	data, err := Encode(b.Lines, b.Enc)
	if err != nil {
		return err
	}
	same := samePath(path, b.Path)
	if same && !b.IsNew && !force {
		if st, err := os.Stat(path); err == nil && (!st.ModTime().Equal(b.ModTime) || st.Size() != b.Size) {
			return errChanged
		}
	}
	if err := saveFile(path, data); err != nil {
		return err
	}
	if st, err := os.Stat(path); err == nil {
		b.ModTime, b.Size = st.ModTime(), st.Size()
	}
	if !same {
		b.Path = path
		b.detectLang()
	}
	b.IsNew, b.ReadOnly, b.NoWrite, b.formatChanged = false, false, false, false
	b.savedAt = len(b.undo)
	b.Seal()
	return nil
}

func samePath(a, b string) bool {
	if a == "" || b == "" {
		return a == b
	}
	x, _ := filepath.Abs(a)
	y, _ := filepath.Abs(b)
	if runtime.GOOS == "windows" || runtime.GOOS == "darwin" {
		return strings.EqualFold(x, y)
	}
	return x == y
}

// saveFile is what Save writes with (tests stand in a refusal: they run as root here).
var saveFile = writeFile

// writeFile: a new file is made whole beside it and renamed; one that is there gets the copy
// beside it first, then is written in place, and the copy goes.
func writeFile(path string, data []byte) error {
	st, err := os.Stat(path)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	dir, base := filepath.Split(path)
	if dir == "" {
		dir = "."
	}
	part, perr := os.CreateTemp(dir, "."+base+".part-")
	if perr == nil {
		_, werr := part.Write(data)
		if werr == nil {
			werr = part.Sync()
		}
		cerr := part.Close()
		if werr == nil {
			werr = cerr
		}
		if werr != nil {
			os.Remove(part.Name())
			return werr
		}
	}
	if st == nil { // a new file
		if perr == nil {
			os.Chmod(part.Name(), 0o666&^umask())
			if err := os.Rename(part.Name(), path); err == nil {
				return nil
			}
			os.Remove(part.Name())
		}
		return os.WriteFile(path, data, 0o666)
	}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_TRUNC, 0)
	if err != nil {
		if perr == nil {
			os.Remove(part.Name())
		}
		return err
	}
	_, werr := f.Write(data)
	if werr == nil {
		werr = f.Sync()
	}
	if cerr := f.Close(); werr == nil {
		werr = cerr
	}
	if werr != nil {
		if perr == nil {
			return fmt.Errorf("%w (the new text is kept in %s)", werr, part.Name())
		}
		return werr
	}
	if perr == nil {
		os.Remove(part.Name())
	}
	return nil
}

// recover writes the unsaved text of each buffer beside its file (name.tinta-save), else in
// the home folder; it returns where.
func recoverBuffers(bufs []*Buffer) []string {
	var kept []string
	stamp := time.Now().Format("20060102-150405")
	for i, b := range bufs {
		if !b.Modified() || b.Binary {
			continue
		}
		data, err := Encode(b.Lines, b.Enc)
		if err != nil {
			data, _ = Encode(b.Lines, EncUTF8)
		}
		var places []string
		if b.Path != "" {
			places = append(places, b.Path+".tinta-save")
		}
		if home, err := os.UserHomeDir(); err == nil {
			name := "untitled"
			if b.Path != "" {
				name = filepath.Base(b.Path)
			}
			places = append(places, filepath.Join(home, fmt.Sprintf("%s.%s-%d.tinta-save", name, stamp, i+1)))
		}
		for _, p := range places {
			if _, err := os.Stat(p); err == nil {
				p = strings.TrimSuffix(p, ".tinta-save") + "." + stamp + ".tinta-save"
			}
			if os.WriteFile(p, data, 0o600) == nil {
				kept = append(kept, p)
				break
			}
		}
	}
	return kept
}
