"""Keegan's own agentlink entry: how to launch it, its CLI, vault and projects."""
from __future__ import annotations

import os
import sys

from . import agentlink
from .config import load


def entry() -> dict:
    config = load()
    env = {"KEEGAN_CONFIG": str(config.path)} if os.environ.get("KEEGAN_CONFIG") else {}
    return {
        "name": "keegan",
        "pid": None,
        "mcp": {"command": sys.executable, "args": ["-m", "keegan", "serve"], "env": env},
        "info": {
            "cli": {"command": sys.executable, "args": ["-m", "keegan"]},
            "vault": str(config.vault) if config.vault else None,
            "projects": [{"name": n, "root": str(p)} for n, p in sorted(config.projects.items())],
            "tools": ["search_project", "rebuild_project", "list_projects", "list_templates", "new_note", "santaro_activity"],
        },
    }


def register() -> None:
    agentlink.write(entry())
