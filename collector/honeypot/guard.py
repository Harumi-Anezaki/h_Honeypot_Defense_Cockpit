"""Runtime guard: once armed, this process can no longer run commands, connect out or open other files.

It uses Python audit hooks. That is an extra layer, not a sandbox: the container limits and the
firewall are the main protection (see SECURITY.md).
"""

from __future__ import annotations

import os
import sys
import traceback

BLOCKED_EVENTS = frozenset(
    {
        # running commands
        "os.system",
        "os.exec",
        "os.fork",
        "os.forkpty",
        "os.posix_spawn",
        "os.spawn",
        "os.startfile",
        "os.startfile/2",
        "pty.spawn",
        "subprocess.Popen",
        # turning text into code, or loading native code
        "compile",
        "exec",
        "ctypes.dlopen",
        "ctypes.dlsym",
        # talking to other machines
        "socket.connect",
        "socket.sendto",
        "socket.sendmsg",
        "socket.getaddrinfo",
        "socket.gethostbyname",
        "socket.gethostbyaddr",
        "socket.getnameinfo",
        # changing files
        "os.remove",
        "os.rename",
        "os.rmdir",
        "os.mkdir",
        "os.chmod",
        "os.chown",
        "os.link",
        "os.symlink",
        "os.truncate",
    }
)


class GuardViolation(PermissionError):
    pass


def _load_lazy_modules() -> None:
    """Python imports some modules on first use. Importing is `exec`, so use them before arming."""
    for codec in ("ascii", "utf-8", "latin-1", "idna"):
        "".encode(codec)
    try:
        raise ValueError
    except ValueError:
        traceback.format_exc()


def arm(log_path: str) -> None:
    """Refuse dangerous operations from now on. There is deliberately no way to undo this."""
    _load_lazy_modules()
    allowed = os.path.abspath(log_path)

    def hook(event: str, args: tuple) -> None:
        if event == "open":
            target = args[0]
            if isinstance(target, int) or os.path.abspath(os.fsdecode(target)) == allowed:
                return
        elif event not in BLOCKED_EVENTS:
            return
        sys.stderr.write(f"guard: blocked {event}\n")
        raise GuardViolation(f"blocked by the honeypot guard: {event}")

    sys.addaudithook(hook)
