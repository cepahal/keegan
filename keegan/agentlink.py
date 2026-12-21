"""The agentlink service registry shared by Keegan, Santaro and Baton.

Each tool writes `<home>/.agentlink/services/<name>.json` and reads the others'.
`AGENTLINK_HOME` overrides `~/.agentlink`. See docs/agentlink.md.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

from .files import write_atomic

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
    write_atomic(path, json.dumps({"version": VERSION, **service}, indent=2, ensure_ascii=False))
    return path
