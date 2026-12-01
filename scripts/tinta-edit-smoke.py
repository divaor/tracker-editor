#!/usr/bin/env python3
"""tinta-edit in a real terminal (a pty; Linux and macOS): it draws the file, types, saves in place
keeping CRLF, quits with 0; a hang-up with unsaved text keeps it beside the file; --version.

    python3 scripts/tinta-edit-smoke.py out/tinta-edit/linux-amd64/tinta-edit [version]
"""
import os
import pty
import select
import signal
import sys
import tempfile
import time

te = os.path.abspath(sys.argv[1])
want_version = sys.argv[2] if len(sys.argv) > 2 else None
work = tempfile.mkdtemp()
f = os.path.join(work, "notes.txt")
with open(f, "wb") as out:
    out.write(b"first\r\nsecond\r\n")


def spawn(args):
    pid, fd = pty.fork()
    if pid == 0:
        env = dict(os.environ, TERM="xterm-256color", LANG="C.UTF-8", LC_ALL="C.UTF-8")
        os.execve(te, [te] + args, env)
    return pid, fd


def drain(fd, seconds):
    got = b""
    end = time.time() + seconds
    while time.time() < end:
        ready, _, _ = select.select([fd], [], [], 0.05)
        if ready:
            try:
                got += os.read(fd, 65536)
            except OSError:
                break
    return got


failed = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else " — " + detail))
    if not ok:
        failed.append(name)


def read(p):
    with open(p, "rb") as x:
        return x.read()


# Type, save (Ctrl+S), quit (Ctrl+Q).
pid, fd = spawn([f + ":2"])
screen = drain(fd, 1.5)
check("draws the file", b"second" in screen and b"notes.txt" in screen)
os.write(fd, b"\x1b[F")  # End
os.write(fd, b" edited")
drain(fd, 0.4)
os.write(fd, b"\x13")
said = drain(fd, 0.8)
check("says it saved", b"Saved" in said, said[-200:].decode("utf8", "replace"))
os.write(fd, b"\x11")
drain(fd, 0.8)
_, status = os.waitpid(pid, 0)
check("quits with 0", os.WIFEXITED(status) and os.WEXITSTATUS(status) == 0, str(status))
check("saved in place, CRLF kept", read(f) == b"first\r\nsecond edited\r\n", repr(read(f)))

# The terminal hangs up with unsaved text: it is kept beside the file, the file untouched.
pid, fd = spawn([f])
drain(fd, 1.2)
os.write(fd, b"LOST ")
drain(fd, 0.4)
os.kill(pid, signal.SIGHUP)
os.waitpid(pid, 0)
kept = f + ".tinta-save"
check("a hang-up keeps unsaved text", os.path.exists(kept) and read(kept) == b"LOST first\r\nsecond edited\r\n")
check("the file itself untouched", read(f) == b"first\r\nsecond edited\r\n")

pid, fd = spawn(["--version"])
said = drain(fd, 1.0)
os.waitpid(pid, 0)
check("--version", said.startswith(b"tinta-edit ") and (want_version is None or ("tinta-edit " + want_version).encode() in said), repr(said))

sys.exit(1 if failed else 0)
