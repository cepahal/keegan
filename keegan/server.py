"""Keegan's stdio MCP server: project code graphs (Graphify), vault templates, and Santaro history."""
from __future__ import annotations

import asyncio
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from mcp.server.fastmcp import FastMCP

from . import graph, registry, santaro, templates
from .config import cache_dir, load

server = FastMCP("Keegan")


def _project(name: str) -> tuple[str, Path]:
    """The project's configured name and its source folder."""
    config = load()
    name = config.project_name(name)
    return name, config.projects[name].expanduser().resolve()


async def search(project: str, question: str, token_budget: int = 350) -> str:
    project, root = _project(project)
    graph_file = cache_dir() / project / "graph.json"
    if not graph_file.exists():
        raise ValueError("Run rebuild_project for this project first.")
    budget = max(100, min(token_budget, 1500))
    params = StdioServerParameters(command=sys.executable, args=["-m", "graphify.serve", str(graph_file)], cwd=str(root))
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            result = await session.call_tool("query_graph", {"question": question, "depth": 1, "token_budget": budget})
    answer = "\n".join(item.text for item in result.content if item.type == "text")
    if result.isError:
        raise ValueError(answer)
    hits = re.findall(r"\[src=(.+?) loc=", answer)
    parts = list(dict.fromkeys(str(Path(hit).parent).replace("\\", "/") for hit in hits if hit.strip()))
    refs: list[str] = []
    try:
        ix = graph.Index()
        notes = [ix.project_folder(project) / "Parts" / part / "Component.md" for part in parts[:3]]
        refs = [p.relative_to(ix.vault).as_posix() for p in notes if p.is_file()]
    except ValueError:
        pass  # No vault: graph answers still work.
    answer = "\n".join(line for line in answer.splitlines() if not line.startswith(("[i]", "[!]")))
    if len(answer) > budget * 4:
        answer = answer[: budget * 4].rsplit("\n", 1)[0] + "\n[Result shortened.]"
    return answer + ("\nComponent notes: " + " | ".join(refs) if refs else "")


@server.tool()
def list_projects() -> str:
    """The indexed projects and their source folders. Use these exact names with search_project."""
    projects = load().projects
    if not projects:
        return "No projects yet. Add one with `keegan add <name> <folder>`."
    return "\n".join(f"{name}: {root}" for name, root in sorted(projects.items(), key=lambda i: i[0].casefold()))


@server.tool()
async def search_project(project: str, question: str, token_budget: int = 350) -> str:
    """Search one project's code graph before reading files. Returns source locations and component notes."""
    return await search(project, question, token_budget)


@server.tool()
async def rebuild_project(project: str) -> str:
    """Refresh one project's graph and component notes after structural changes."""
    project, _ = _project(project)
    lines = await asyncio.to_thread(graph.build, [project])
    registry.register()
    return lines[-1]


@server.tool()
def list_templates() -> str:
    """The bundled Obsidian-Templates note types new_note can create."""
    return ", ".join(templates.catalog())


@server.tool()
def new_note(template: str, title: str, folder: str = "", lead: str = "", body: str = "") -> str:
    """Create a new vault note from a bundled template. Never overwrites; folder is relative to the vault.

    Returns the note's path. Characters a file name cannot hold are dropped from it; the heading keeps the title.
    """
    vault = load().require_vault()
    path = templates.new_note(vault, template, title, folder, lead, body)
    return path.relative_to(vault.resolve()).as_posix()


@server.tool()
def santaro_activity(project: str, limit: int = 10) -> str:
    """Recent tasks Santaro delegated inside one project's folder (needs Santaro running)."""
    project, root = _project(project)
    tasks = santaro.tasks_under(root, limit)
    if not tasks:
        return f"Santaro has no delegated tasks under {project}."
    lines = []
    for t in tasks:
        when = datetime.fromtimestamp(t.get("created") or 0, timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
        lines.append(f"{when} {t.get('status')} {t.get('category')} via {t.get('model') or '?'} [{t.get('id')}]"
                     + (f" — {t['reason']}" if t.get("reason") else ""))
    return "\n".join(lines)


def main() -> None:
    try:
        registry.register()
    except OSError as error:
        print(f"keegan: could not write the agentlink registry: {error}", file=sys.stderr)
    server.run()
