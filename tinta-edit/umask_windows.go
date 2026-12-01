//go:build windows

package main

import "io/fs"

func umask() fs.FileMode { return 0 }
