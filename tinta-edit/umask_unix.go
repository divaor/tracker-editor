//go:build !windows

package main

import (
	"io/fs"
	"syscall"
)

var processUmask = func() int {
	m := syscall.Umask(0o022)
	syscall.Umask(m)
	return m
}()

func umask() fs.FileMode { return fs.FileMode(processUmask) }
