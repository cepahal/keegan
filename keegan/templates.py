"""Notes from the bundled Obsidian-Templates collection (MIT, Edmund Gröpl).

Templates keep their Templater/QuickAdd placeholders. Keegan fills the ones it
can ({{Title}}, {{DATE:...}}, the lead placeholder) and never overwrites a note.
"""
from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path

from .config import PACKAGE

TEMPLATES = PACKAGE / "templates"
_DATE_TOKENS = [("YYYY", "%Y"), ("YY", "%y"), ("MM", "%m"), ("DD", "%d"), ("HH", "%H"), ("mm", "%M"), ("ss", "%S"), ("dddd", "%A"), ("ddd", "%a")]
# Characters Windows file names or Obsidian links cannot hold.
_UNSAFE = re.compile(r'[\\/:*?"<>|#^\[\]\x00-\x1f]')
_RESERVED = re.compile(r"(?i)(con|prn|aux|nul|com\d|lpt\d)(\.|$)")
_LEAD_SLOT = re.compile(r"^(\w+:) (?:\+\+\+[^+\n]*\+\+\+)|^(lead:)[ ]*$", re.M)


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


def _file_stem(title: str) -> str:
    stem = " ".join(_UNSAFE.sub(" ", title).split())[:120].strip(" .")
    if not stem:
        raise ValueError("title must contain at least one character a file name can hold")
    return f"{stem} note" if _RESERVED.match(stem) else stem


def fill(text: str, title: str, lead: str = "", now: datetime | None = None) -> str:
    now = now or datetime.now()
    # Fields only the Book Search plugin can fill; left in, they are invalid YAML.
    text = re.sub(r"\{\{(?!title\}|DATE\})\w+\}\}", "", text, flags=re.I)
    text = text.replace('"{{title}}"', json.dumps(title, ensure_ascii=False))  # a YAML value
    text = text.replace("{{Title}}", title).replace("{{title}}", title)
    text = re.sub(r"\{\{DATE:([^}]*)\}\}", lambda m: _moment(m[1], now), text)
    text = text.replace("{{DATE}}", now.strftime("%Y-%m-%d"))
    lead = " ".join(lead.split())
    if lead:  # JSON strings are valid YAML, so quotes, colons and backslashes cannot break the properties.
        text = _LEAD_SLOT.sub(lambda m: f"{m[1] or m[2]} {json.dumps(lead, ensure_ascii=False)}", text, count=1)
    return text


def new_note(vault: Path, template: str, title: str, folder: str = "", lead: str = "", body: str = "") -> Path:
    templates = catalog()
    template = next((name for name in templates if name.casefold() == template.strip().casefold()), template)
    if template not in templates:
        raise ValueError(f"Unknown template {template!r}. Choose one of: {', '.join(templates)}")
    title = " ".join(title.split())
    stem = _file_stem(title)
    vault = vault.resolve()
    target_dir = (vault / folder).resolve()
    if not target_dir.is_relative_to(vault) or any(part.startswith(".") for part in target_dir.relative_to(vault).parts):
        raise ValueError("folder must stay inside the vault and outside hidden folders")
    target = target_dir / f"{stem}.md"
    source = templates[template].read_text(encoding="utf-8")
    text = fill(source, title, lead)
    if lead.strip() and not _LEAD_SLOT.search(source):  # No property for it: keep it in the note.
        body = f"{lead.strip()}\n\n{body}"
    if body.strip():
        text = text.rstrip("\n") + "\n\n" + body.strip() + "\n"
    text.encode("utf-8")  # Fail before creating the file, not halfway through it.
    target_dir.mkdir(parents=True, exist_ok=True)
    try:
        with open(target, "x", encoding="utf-8") as f:  # never overwrite an existing note
            f.write(text)
    except FileExistsError:
        raise FileExistsError(f"{target.relative_to(vault).as_posix()} already exists and was left unchanged. Use another title.") from None
    return target
