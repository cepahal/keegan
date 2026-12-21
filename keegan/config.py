"""Keegan's user config: the vault, the indexed projects, and where graphs are cached.

The file is `~/.config/keegan/config.json` (`KEEGAN_CONFIG` overrides it). It is
versioned: a newer shape bumps VERSION and adds a migration, never starts empty.
"""
from __future__ import annotations

import json
import os
import sys
from dataclasses import dataclass, field
from pathlib import Path

from .files import write_atomic

VERSION = 1
PACKAGE = Path(__file__).resolve().parent
CHECKOUT = PACKAGE.parent


def config_path() -> Path:
    override = os.environ.get("KEEGAN_CONFIG")
    return Path(override).expanduser() if override else Path.home() / ".config" / "keegan" / "config.json"


def cache_dir() -> Path:
    override = os.environ.get("KEEGAN_CACHE")
    if override:
        return Path(override).expanduser()
    if sys.platform == "win32":
        base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
        return base / "Keegan" / "graphs"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Caches" / "Keegan" / "graphs"
    return Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "keegan" / "graphs"


@dataclass
class Config:
    vault: Path | None = None
    projects: dict[str, Path] = field(default_factory=dict)
    # Project name -> (area, parent note) for projects that live outside the catalog.
    branches: dict[str, tuple[str, str]] = field(default_factory=dict)
    path: Path = field(default_factory=config_path)

    def to_json(self) -> dict:
        return {
            "version": VERSION,
            "vault": str(self.vault) if self.vault else None,
            "projects": {name: str(root) for name, root in sorted(self.projects.items(), key=lambda i: i[0].casefold())},
            "branches": {name: list(pair) for name, pair in sorted(self.branches.items())},
        }

    def save(self) -> None:
        write_atomic(self.path, json.dumps(self.to_json(), indent=2, ensure_ascii=False) + "\n")

    def project_name(self, name: str) -> str:
        """The configured spelling of a project name, matched exactly or ignoring case."""
        if name in self.projects:
            return name
        matches = [known for known in self.projects if known.casefold() == name.strip().casefold()]
        if len(matches) != 1:
            raise ValueError(f"Unknown project {name!r}. Call list_projects for the exact names.")
        return matches[0]

    def require_vault(self) -> Path:
        if not self.vault or not self.vault.is_dir():
            raise ValueError(f"No Obsidian vault configured. Run `keegan setup --vault <path>` (config: {self.path}).")
        return self.vault


MIGRATIONS = {0: lambda data: {**data, "version": 1}}


def _parse(data: object, path: Path) -> Config:
    if not isinstance(data, dict):
        raise ValueError(f"{path} is not a JSON object")
    version = data.get("version", 0)
    if not isinstance(version, int) or version > VERSION:
        raise ValueError(f"{path} was written by a newer Keegan (version {version})")
    while version < VERSION:
        data = MIGRATIONS[version](data)
        version = data["version"]
    vault = data.get("vault")
    projects = data.get("projects") or {}
    branches = data.get("branches") or {}
    if vault is not None and not isinstance(vault, str):
        raise ValueError("vault must be a path string")
    if not isinstance(projects, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in projects.items()):
        raise ValueError("projects must map names to folder paths")
    if not isinstance(branches, dict) or not all(
        isinstance(v, list) and len(v) == 2 and all(isinstance(x, str) for x in v) for v in branches.values()
    ):
        raise ValueError("branches must map names to [area, parent note]")
    return Config(
        vault=Path(vault).expanduser() if vault else None,
        projects={name: Path(root).expanduser() for name, root in projects.items()},
        branches={name: (pair[0], pair[1]) for name, pair in branches.items()},
        path=path,
    )


def _legacy(path: Path) -> Config | None:
    """Imports the pre-package layout: skill/vault.txt and projects/projects.json beside this checkout."""
    vault_txt = CHECKOUT / "skill" / "vault.txt"
    registry = CHECKOUT / "projects" / "projects.json"
    if not vault_txt.is_file() and not registry.is_file():
        return None
    config = Config(path=path)
    if vault_txt.is_file():
        text = vault_txt.read_text(encoding="utf-8").strip()
        config.vault = Path(text) if text else None
    if registry.is_file():
        config.projects = {k: Path(v) for k, v in json.loads(registry.read_text(encoding="utf-8")).items()}
    return config


def load(path: Path | None = None) -> Config:
    path = path or config_path()
    if path.is_file():
        return _parse(json.loads(path.read_text(encoding="utf-8")), path)
    legacy = _legacy(path)
    if legacy:
        legacy.save()
        return legacy
    return Config(path=path)
