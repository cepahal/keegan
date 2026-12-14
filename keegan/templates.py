"""Notes from the bundled Obsidian-Templates collection (MIT, Edmund Gröpl).

Templates keep their Templater/QuickAdd placeholders. Keegan fills the ones it
can ({{Title}}, {{DATE:...}}, the lead placeholder) and never overwrites a note.
"""
from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path

from .config import PACKAGE

TEMPLATES = PACKAGE / "templates"
_DATE_TOKENS = [("YYYY", "%Y"), ("YY", "%y"), ("MM", "%m"), ("DD", "%d"), ("HH", "%H"), ("mm", "%M"), ("ss", "%S"), ("dddd", "%A"), ("ddd", "%a")]
_UNSAFE = re.compile(r'[\\/:*?"<>|#^\[\]]')


def _name(path: Path) -> str:
    """'3_Note Template.md' -> 'Note'; snippets keep their full name."""
    stem = re.sub(r"^x?\d+_", "", path.stem)
    return re.sub(r"[ _]Template$", "", stem)


def catalog() -> dict[str, Path]:
    paths = [p for p in sorted(TEMPLATES.glob("*.md")) if p.stem != "Templates"]
    names = [_name(p) for p in paths]
    # Two templates share a short name (2_Book and 4_Book): keep their stage prefix.
    return {(p.stem.split(" ")[0] if names.count(n) > 1 else n): p for p, n in zip(paths, names)}


def _moment(fmt: str, now: datetime) -> str:
    out, i = "", 0
    while i < len(fmt):
        for token, code in _DATE_TOKENS:
            if fmt.startswith(token, i):
                out += now.strftime(code)
                i += len(token)
                break
        else:
            out += fmt[i]
            i += 1
    return out


def fill(text: str, title: str, lead: str = "", now: datetime | None = None) -> str:
    now = now or datetime.now()
    text = text.replace("{{Title}}", title).replace("{{title}}", title)
    text = re.sub(r"\{\{DATE:([^}]*)\}\}", lambda m: _moment(m[1], now), text)
    text = text.replace("{{DATE}}", now.strftime("%Y-%m-%d"))
    if lead:
        text = re.sub(r"\+\+\+[^+\n]*\+\+\+", lead.replace("\\", "\\\\"), text, count=1)
    return text


def new_note(vault: Path, template: str, title: str, folder: str = "", lead: str = "", body: str = "") -> Path:
    templates = catalog()
    if template not in templates:
        raise ValueError(f"Unknown template {template!r}. Choose one of: {', '.join(templates)}")
    if not title.strip() or _UNSAFE.search(title):
        raise ValueError("title must be non-empty and avoid \\ / : * ? \" < > | # ^ [ ]")
    vault = vault.resolve()
    target_dir = (vault / folder).resolve()
    if not target_dir.is_relative_to(vault) or any(part.startswith(".") for part in target_dir.relative_to(vault).parts):
        raise ValueError("folder must stay inside the vault and outside hidden folders")
    target = target_dir / f"{title.strip()}.md"
    text = fill(templates[template].read_text(encoding="utf-8"), title.strip(), lead)
    if body:
        text = text.rstrip("\n") + "\n\n" + body.strip() + "\n"
    target_dir.mkdir(parents=True, exist_ok=True)
    with open(target, "x", encoding="utf-8") as f:  # never overwrite an existing note
        f.write(text)
    return target
