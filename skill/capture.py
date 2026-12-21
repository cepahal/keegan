#!/usr/bin/env python3
"""Write one provenance-marked, append-only Obsidian note from JSON on stdin."""
import argparse
import datetime as dt
import hashlib
import json
import re
import sys
from pathlib import Path

KINDS = {"note": "Note", "observation": "Observation", "decision": "Decision"}
STOP = {"a", "an", "and", "for", "from", "in", "of", "on", "the", "to", "with"}


def scalar(value):
    return json.dumps(str(value), ensure_ascii=False)


def safe_name(value):
    value = re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", str(value))
    value = re.sub(r"\s+", " ", value).strip(" .")
    return value[:90] or "Untitled"


def required(data, key):
    value = data.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{key} must be a nonempty string")
    return value.strip()


def candidate_notes(vault):
    base = (vault / "Keegan" / "LLM Input").resolve()
    for path in vault.rglob("*.md"):
        resolved = path.resolve()
        if not resolved.is_relative_to(vault):
            continue
        if resolved == base or base in resolved.parents:
            continue
        if ".obsidian" in path.parts or path.is_symlink():
            continue
        yield path


def infer_links(vault, title, lead, requested):
    if not isinstance(requested, list):
        raise ValueError("links must be a list of note titles")
    notes = list(candidate_notes(vault))
    by_stem = {}
    for path in notes:
        by_stem.setdefault(path.stem, []).append(path)
    links = []
    unresolved = []
    for name in requested:
        if not isinstance(name, str):
            raise ValueError("links must contain strings")
        matches = by_stem.get(name, [])
        if len(matches) == 1:
            if matches[0] not in links:
                links.append(matches[0])
        else:
            unresolved.append(name)
    words = {w.casefold() for w in re.findall(r"[a-zA-Z0-9]+", title + " " + lead)
             if len(w) >= 4 and w.casefold() not in STOP}
    scored = []
    for path in notes:
        stem_words = {w.casefold() for w in re.findall(r"[a-zA-Z0-9]+", path.stem) if len(w) >= 4}
        overlap = len(words & stem_words)
        if overlap >= 2 or (overlap == 1 and path.stem.casefold() == title.casefold()):
            scored.append((overlap, path))
    suggested = []
    for _, path in sorted(scored, key=lambda x: (-x[0], str(x[1]))):
        if path not in links:
            suggested.append(path)
            if len(suggested) == 5:
                break
    return links, suggested, unresolved


def note_path(vault, path):
    return str(path.relative_to(vault).with_suffix("")).replace("\\", "/")


def area_key(value):
    return " ".join(value.split()).casefold()


def frontmatter_area(path):
    try:
        with path.open("r", encoding="utf-8-sig") as handle:
            if handle.readline().strip() != "---":
                return None
            for line in handle:
                if line.strip() == "---":
                    break
                match = re.match(r"^area:\s*(.*?)\s*$", line)
                if not match:
                    continue
                value = match.group(1)
                if value.startswith('"'):
                    try:
                        value = json.loads(value)
                    except json.JSONDecodeError:
                        return None
                elif value.startswith("'") and value.endswith("'"):
                    value = value[1:-1].replace("''", "'")
                else:
                    value = value.split(" #", 1)[0].strip()
                return value if isinstance(value, str) and value.strip() else None
    except (OSError, UnicodeError):
        return None
    return None


def resolve_area(vault, root, requested):
    raw = requested if isinstance(requested, str) else ""
    area = safe_name(raw) if raw.strip() else "Unsorted"
    if area == "Untitled":
        area = "Unsorted"
    existing = []
    if root.is_dir():
        existing.extend(p.name for p in root.iterdir() if p.is_dir() and not p.is_symlink())
    for path in candidate_notes(vault):
        value = frontmatter_area(path)
        if value:
            existing.append(value)
    match = next((value for value in existing if area_key(value) == area_key(area)), None)
    return (match if match is not None else area), match is None


def is_link(path):
    return path.is_symlink() or (hasattr(path, "is_junction") and path.is_junction())


def check_output_path(vault, root, folder, path):
    for component in (vault / "Keegan", root, folder):
        if is_link(component):
            raise ValueError(f"refusing to write through a symlink or junction: {component}")
    if not path.resolve().is_relative_to(root.resolve()):
        raise ValueError("output escaped the LLM input folder")


def render(data, links, timestamp, area):
    kind = KINDS.get(data.get("kind", "note"))
    if not kind:
        raise ValueError("kind must be note, observation, or decision")
    title = required(data, "title")
    lead = required(data, "lead")
    model = required(data, "model")
    agent = required(data, "agent")
    chat_id = required(data, "chat_id")
    date = required(data, "date")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        raise ValueError("date must be YYYY-MM-DD")
    dt.date.fromisoformat(date)
    details = data.get("details", [])
    if isinstance(details, str):
        details = [details]
    if not isinstance(details, list) or not all(isinstance(x, str) for x in details):
        raise ValueError("details must be a string or list of strings")
    source = str(data.get("source", "")).strip()
    lines = [
        "---", "tags:", "  - type/permanent",
        f"  - type/{kind.lower()}", "  - source/llm-input",
        f"lead: {scalar(lead)}", f"created: {scalar(date)}",
        f"captured: {scalar(timestamp)}", f"modified: {scalar(timestamp)}",
        f"template_type: {scalar(kind)}",
        'template_version: "keegan-1.0"', 'keegan_source: "llm"',
        f"llm_agent: {scalar(agent)}", f"llm_model: {scalar(model)}",
        f"llm_date: {scalar(date)}", f"llm_chat_id: {scalar(chat_id)}",
        f"llm_source: {scalar(source or chat_id)}", f"area: {scalar(area)}",
        "---", f"# {title}", "",
        f"> [!{kind}]", f"> {lead}", ">",
        f"> _LLM input · {agent} · {model} · {date} · chat {chat_id}_",
        "", "## Details",
    ]
    lines += [f"- {item.strip()}" for item in details if item.strip()] or ["- "]
    lines += ["", "##### Questions", "- ", "", "##### Tasks", "- ", "", "---", "# Back Matter",
              "", "**_Sources_**", f"- based_on:: {source or chat_id}",
              "", "**_References_**"]
    lines += [f"- see:: [[{path}]]" for path in links] or ["- see::"]
    lines += ["", "**_Context_**", f"- scene:: {agent} chat on {date}",
              f"- context:: {chat_id}", "", "**_Terms_**", "- term::",
              "", "**_Targets_**", "- used_in::", ""]
    return "\n".join(lines), area


def capture(vault, data, dry_run=False):
    vault = Path(vault).expanduser().resolve(strict=True)
    if not vault.is_dir() or not (vault / ".obsidian").is_dir():
        raise ValueError("vault must be an existing Obsidian vault with .obsidian")
    if not isinstance(data, dict):
        raise ValueError("input must be a JSON object")
    title = required(data, "title")
    if "\n" in title or "\r" in title:
        raise ValueError("title must be one line")
    lead = required(data, "lead")
    root = vault / "Keegan" / "LLM Input"
    check_output_path(vault, root, root, root / "check.md")
    links, suggested, unresolved = infer_links(vault, title, lead, data.get("links", []))
    area, new_area = resolve_area(vault, root, data.get("area"))
    timestamp = dt.datetime.now().astimezone().isoformat(timespec="minutes")
    link_paths = [note_path(vault, p) for p in links]
    body, area = render(data, link_paths, timestamp, area)
    folder = root / area
    digest = hashlib.sha256((required(data, "agent") + "\0" + required(data, "chat_id") + "\0" + title).encode()).hexdigest()[:12]
    path = folder / f"{safe_name(title)}--{digest}.md"
    check_output_path(vault, root, folder, path)
    result = {"path": str(path), "links": link_paths,
              "suggested_links": [note_path(vault, p) for p in suggested],
              "unresolved_links": unresolved, "new_area": new_area}
    if path.exists():
        return {"status": "exists", **result}
    if dry_run:
        return {"status": "preview", **result, "content": body}
    body.encode("utf-8")  # Fail before creating the file: an empty one would read as "exists" on retry.
    folder.mkdir(parents=True, exist_ok=True)
    check_output_path(vault, root, folder, path)
    try:
        with path.open("x", encoding="utf-8", newline="\n") as handle:
            handle.write(body)
    except FileExistsError:
        return {"status": "exists", **result}
    return {"status": "created", **result}


def configured_vault():
    """The vault from Keegan's config (KEEGAN_CONFIG or ~/.config/keegan/config.json), if any."""
    import os

    path = Path(os.environ.get("KEEGAN_CONFIG") or Path.home() / ".config" / "keegan" / "config.json").expanduser()
    try:
        vault = json.loads(path.read_text(encoding="utf-8")).get("vault")
    except (OSError, ValueError, AttributeError):
        return None
    return vault if isinstance(vault, str) and vault else None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vault", help="Path to an Obsidian vault (default: Keegan's configured vault)")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    vault = args.vault or configured_vault()
    if not vault:
        print(json.dumps({"error": "No vault: pass --vault or run `keegan setup --vault <path>`."}), file=sys.stderr)
        return 1
    try:
        # JSON is UTF-8. Windows would decode a pipe as cp1252 and garble or reject the note,
        # and could not print every path back, so read bytes and answer in ASCII-escaped JSON.
        result = capture(vault, json.loads(sys.stdin.buffer.read().decode("utf-8-sig")), args.dry_run)
        print(json.dumps(result))
    except (ValueError, OSError, json.JSONDecodeError) as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
