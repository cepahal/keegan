"""The agentlink service registry shared by Keegan, Santaro and Baton.

Each tool writes `<home>/.agentlink/services/<name>.json` and reads the others'.
`AGENTLINK_HOME` overrides `~/.agentlink`. See docs/agentlink.md.
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

VERSION = 1


def home() -> Path:
    override = os.environ.get("AGENTLINK_HOME")
    return Path(override).expanduser() if override else Path.home() / ".agentlink"


def _file(name: str, root: Path | None = None) -> Path:
    return (root or home()) / "services" / f"{name}.json"


def read(name: str, root: Path | None = None) -> dict | None:
    """One service's entry, or None when absent, malformed or from another format version."""
    try:
        data = json.loads(_file(name, root).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or data.get("version") != VERSION or data.get("name") != name:
        return None
    return data


def write(service: dict, root: Path | None = None) -> Path:
    path = _file(service["name"], root)
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False, encoding="utf-8", suffix=".tmp") as f:
        json.dump({"version": VERSION, **service}, f, indent=2, ensure_ascii=False)
    if sys.platform != "win32":
        os.chmod(f.name, 0o600)
    os.replace(f.name, path)
    return path
