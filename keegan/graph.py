"""Builds each project's Graphify code graph and its source-derived notes in the vault."""
import contextlib
import io
import json
import os
import re
import subprocess
import sys
import threading
from collections import defaultdict
from pathlib import Path
from urllib.parse import quote

from .config import Config, cache_dir, load
from .files import write_atomic as write
from .notes import CATALOG_HOME, render

EXT = set(".py .ts .tsx .js .jsx .mjs .cjs .java .cs .rs .go .cpp .hpp .h .c .cc .swift .kt .rb .sh .ps1 .ino .html .css .sql .vue .dart".split())
SKIP = set("node_modules vendor vendors third_party target dist build out bin obj .gradle .venv venv .git __pycache__ graphify-out site-packages .next coverage generated libraries wpilib gradle .obsidian monoBleedingEdge".lower().split())

# Graphify keeps process-wide caches, so concurrent builds in one server corrupt each other.
_BUILD_LOCK = threading.Lock()

class Index:
    """The vault, projects and cache one build works against."""

    def __init__(self, config: Config | None = None):
        self.config = config or load()
        self.vault = self.config.require_vault()
        self.catalog = self.vault / "Keegan/Projects"
        self.cache = cache_dir()
        self.projects = {n: Path(p).expanduser().resolve() for n, p in self.config.projects.items()}

    def link(self, path, title):
        return f"[[{path.relative_to(self.vault).with_suffix('').as_posix()}|{title}]]"

    def branch(self, name):
        return self.config.branches.get(name, ("Projects", CATALOG_HOME))

    def project_folder(self, name):
        area, parent = self.branch(name)
        # Event and lab folders live directly under the subject that owns them.
        folder = self.vault / parent if area in {"Hackathons", "Research"} else self.vault / "Projects"
        return folder / name


def query(root, graph_file, question, budget):
    cmd = [sys.executable, "-m", "graphify", "query", question, "--graph", str(graph_file), "--depth", "1", "--budget", str(budget)]
    # asyncio's named pipes are refused inside a Windows restricted-token sandbox (Codex); plain pipes are not.
    result = subprocess.run(cmd, cwd=root, capture_output=True, stdin=subprocess.DEVNULL, env={**os.environ, "PYTHONUTF8": "1"})
    if result.returncode:
        raise ValueError(result.stderr.decode(errors="replace").strip() or f"graphify query exited with {result.returncode}")
    return result.stdout.decode(errors="replace").strip()


def sources(root, extensions=EXT):
    if (root / ".git").exists():
        cmd = ["git", "-c", f"safe.directory={root.as_posix()}", "ls-files", "-z", "--cached", "--others", "--exclude-standard"]
        # Without its own stdin, git inherits the MCP server's request pipe and hangs on Windows.
        result = subprocess.run(cmd, cwd=root, capture_output=True, stdin=subprocess.DEVNULL)
        if result.returncode:
            raise RuntimeError(result.stderr.decode(errors="replace"))
        listed = set(os.fsdecode(result.stdout).split("\0")) - {""}
    else:
        listed = set()
        for folder, dirs, names in os.walk(root):
            dirs[:] = [d for d in dirs if d.lower() not in SKIP and not d.startswith(".")]
            listed.update(os.path.relpath(os.path.join(folder, n), root) for n in names)
    for item in sorted(listed):
        rel = Path(item)
        if rel.suffix.lower() not in extensions or any(p.lower() in SKIP or p.startswith(".") for p in rel.parts):
            continue
        if rel.name.endswith((".min.js", ".min.css", ".d.ts", ".bundle.js")):
            continue
        path = root / rel
        if path.name == "main.js" and (path.parent / "esbuild.config.mjs").exists():
            continue
        if path.is_file() and path.resolve().is_relative_to(root) and path.stat().st_size < 1_000_000:
            yield path

@contextlib.contextmanager
def _buffered_output():
    """Holds Graphify's output back, then offers it to stderr: an MCP host may have closed that pipe."""
    log = io.StringIO()
    try:
        with contextlib.redirect_stdout(log), contextlib.redirect_stderr(log):
            yield
    finally:
        with contextlib.suppress(OSError, ValueError):
            sys.stderr.write(log.getvalue())
            sys.stderr.flush()


def rebuild(ix, name):
    from graphify.extract import extract

    root = ix.projects[name]
    cache = ix.cache / name
    files = list(sources(root))
    if not files:
        files = [p for p in sources(root, {".md", ".txt"}) if p.suffix == ".md" or p.name == "explanation.txt"]
    cache.mkdir(parents=True, exist_ok=True)
    # Keep extractor paths project-relative for citations and cross-file resolution.
    # Graphify prints progress, and stdout is the JSON-RPC channel when serving MCP.
    with _buffered_output():
        graph = extract(files, root=root, cache_root=cache, parallel=False) if files else {"nodes": [], "edges": []}
    edges_by_file = defaultdict(list)
    for edge in graph["edges"]:
        if edge.get("relation") == "calls" and edge.get("confidence") == "EXTRACTED":
            edges_by_file[edge.get("source_file", "").replace("\\", "/")].append(edge)
    labels = {n["id"]: n["label"] for n in graph["nodes"]}
    by_file = defaultdict(list)
    for node in graph["nodes"]:
        by_file[node.get("source_file", "").replace("\\", "/")].append(node)
    groups = defaultdict(list)
    for path in files:
        rel = path.relative_to(root).as_posix()
        nodes = by_file[rel]
        if not nodes:
            node = dict(id="keegan:file:" + rel, label=path.name, source_file=rel, source_location="L1", file_type="code")
            graph["nodes"].append(node)
            nodes.append(node)
        if path.suffix in {".ino", ".txt"} and len(nodes) == 1:
            for line_no, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
                match = re.match(r"^\s*(?:void|int|bool|float|double|long|String)\s+(\w+)\s*\(", line)
                label = match[1] + "()" if match else None
                if path.name == "explanation.txt" and line.strip():
                    label = line.strip()[:150]
                if label:
                    child = dict(id=f"keegan:{rel}:{line_no}", label=label, source_file=rel, source_location=f"L{line_no}", file_type="code")
                    nodes.append(child)
                    graph["nodes"].append(child)
                    graph["edges"].append(dict(source=nodes[0]["id"], target=child["id"], relation="contains", confidence="EXTRACTED"))
                    if path.suffix == ".txt":
                        break
        groups[Path(rel).parent.as_posix()].append((rel, nodes))
    home = ix.project_folder(name) / "Home.md"
    lines = [f"# {name}", "", f"Source root: `{root}`", "", f"Search Graphify with project `{name}` before opening a component.", ""]
    area, parent = ix.branch(name)
    for part in list(groups):
        for ancestor in Path(part).parents:
            groups.setdefault(ancestor.as_posix(), [])
    for part, entries in sorted(groups.items()):
        page = home.parent / "Parts" / part / "Component.md"
        title = "Root files" if part == "." else part
        if any(c in part for c in "#[]^|"):
            target = quote(page.relative_to(home.parent).as_posix())
            display = title.replace("[", r"\[").replace("]", r"\]")
            lines.append(f"- [{display}]({target})")
        else:
            lines.append("- " + ix.link(page, title))
        details = [f"# {name} / {title}", "", ix.link(home, name), ""]
        for rel, nodes in entries:
            details.extend([f"## {Path(rel).name}", "", f"Source: `{rel}`", ""])
            symbols = [n for n in nodes if n.get("label") != Path(rel).name and n.get("source_location")]
            details.extend(f"- `{n['label']}` ({n['source_location']})" for n in symbols[:16])
            if len(symbols) > 16:
                details.append(f"- Search the project graph for {len(symbols)-16} additional symbols.")
            for e in edges_by_file[rel][:3]:
                if e["source"] in labels and e["target"] in labels:
                    details.append(f"- `{labels[e['source']]}` calls `{labels[e['target']]}` ({e.get('source_location', rel)}).")
            details.append("")
        parent_page = home if part == "." else home.parent / "Parts" / Path(part).parent / "Component.md"
        children = [sub for sub in sorted(groups) if sub != "." and Path(sub).parent.as_posix() == part]
        for sub in children:
            child = home.parent / "Parts" / sub / "Component.md"
            details.append(f"- [{Path(sub).name.replace('[', '&#91;').replace(']', '&#93;')}]({quote(child.relative_to(page.parent).as_posix())})")
        parent_ref = parent_page.relative_to(ix.vault).with_suffix("").as_posix()
        write(page, render(page, f"{name} / {title}", f"{len(entries)} source files and {len(children)} child folders in {name} / {title}.",
                           area, parent_ref, details[4:], False, f"`{root / part}`"))
    if not files:
        lines.append("No supported source files found in this checkout.")
    write(cache / "graph.json", json.dumps({"nodes":graph["nodes"], "links":graph["edges"], "directed":True, "multigraph":True},ensure_ascii=False))
    write(home, render(home, name, f"Source map for {name}.", area, parent, lines[2:], True, f"`{root}`"))
    return f"{name}: {len(files)} files, {len(groups)} components"

def index(ix):
    lines = ["# Projects", "", "Choose a project, open its Home, then search its Graphify graph before reading component notes.", ""]
    for name in sorted(ix.projects, key=str.casefold):
        home = ix.project_folder(name) / "Home.md"
        if home.exists():
            lines.append("- " + ix.link(home, name))
    page = ix.catalog / "Projects Home.md"
    write(page, render(page, "Project catalog", "Choose a project to search its code graph.", "Projects", "Projects/Projects", lines[4:], True, "`keegan config`"))

def build(names=None, config=None):
    """Rebuilds the named projects (all when empty) and the catalog; returns one summary line each."""
    ix = Index(config)
    unknown = [n for n in names or [] if n not in ix.projects]
    if unknown:
        raise ValueError(f"Unknown project(s): {', '.join(unknown)}. Add them with `keegan add <name> <folder>`.")
    with _BUILD_LOCK:
        lines = [rebuild(ix, name) for name in names or ix.projects]
        index(ix)
    return lines
