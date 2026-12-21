"""Atomic file replacement that survives Windows' transient sharing violations."""
from __future__ import annotations

import os
import tempfile
import time
from pathlib import Path

ATTEMPTS = 6


def write_atomic(path: Path, content: str) -> None:
    """Replaces `path` with `content`; does nothing when it already holds it. Never leaves a temporary file behind."""
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        if path.read_text(encoding="utf-8") == content:
            return
    except (OSError, UnicodeError):
        pass  # Absent, unreadable or being replaced right now: write it.
    # NamedTemporaryFile creates the file owner-only, which the agentlink registry relies on.
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False, encoding="utf-8", suffix=".tmp") as f:
        temporary = Path(f.name)
        try:
            f.write(content)
        except BaseException:
            f.close()
            temporary.unlink(missing_ok=True)
            raise
    try:
        for attempt in range(ATTEMPTS):
            try:
                os.replace(temporary, path)
                return
            except PermissionError:  # Another process has the target open.
                if attempt == ATTEMPTS - 1:
                    raise
                time.sleep(0.1 * 2**attempt)
    finally:
        temporary.unlink(missing_ok=True)
