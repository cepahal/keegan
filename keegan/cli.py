"""`keegan` / `python -m keegan`: set up the vault and projects, query graphs, run the MCP server."""
from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

from . import graph, registry, templates
from .config import load


def _setup(args) -> str:
    config = load()
    vault = Path(args.vault).expanduser().resolve()
    if not (vault / ".obsidian").is_dir():
        raise ValueError(f"{vault} is not an Obsidian vault (no .obsidian folder). Open it in Obsidian once first.")
    config.vault = vault
    config.save()
    registry.register()
    return f"Vault set to {vault}. Config: {config.path}"


def _add(args) -> str:
    config = load()
    root = Path(args.folder).expanduser().resolve()
    if not root.is_dir():
        raise ValueError(f"{root} is not a folder")
    config.projects[args.name] = root
    if args.area and args.parent:
        config.branches[args.name] = (args.area, args.parent)
    config.save()
    registry.register()
    return f"Added {args.name}: {root}. Build it with `keegan rebuild {json.dumps(args.name)}`."


def _remove(args) -> str:
    config = load()
    if config.projects.pop(args.name, None) is None:
        raise ValueError(f"No project named {args.name!r}")
    config.branches.pop(args.name, None)
    config.save()
    registry.register()
    return f"Removed {args.name} (its vault notes and cached graph are left in place)."


def _mcp_config(_args) -> str:
    server = registry.entry()["mcp"]
    return json.dumps({"mcpServers": {"keegan": {k: v for k, v in server.items() if v}}}, indent=2)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="keegan", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("serve", help="run the stdio MCP server")
    p = sub.add_parser("setup", help="choose the Obsidian vault")
    p.add_argument("--vault", required=True)
    p = sub.add_parser("add", help="index a project folder")
    p.add_argument("name")
    p.add_argument("folder")
    p.add_argument("--area", help="vault area for its notes, e.g. Hackathons")
    p.add_argument("--parent", help="parent note path for its notes, e.g. Hackathons/HackNC")
    p = sub.add_parser("remove", help="stop indexing a project")
    p.add_argument("name")
    sub.add_parser("list", help="list indexed projects")
    p = sub.add_parser("rebuild", help="rebuild graphs and notes (all projects when none named)")
    p.add_argument("projects", nargs="*")
    p = sub.add_parser("search", help="query one project's code graph")
    p.add_argument("project")
    p.add_argument("question")
    p.add_argument("--budget", type=int, default=350)
    sub.add_parser("templates", help="list bundled note templates")
    sub.add_parser("register", help="refresh Keegan's agentlink registry entry")
    sub.add_parser("mcp-config", help="print an mcpServers snippet for Claude, Codex or Cursor")
    args = parser.parse_args(argv)
    try:
        if args.command == "serve":
            from .server import main as serve

            serve()
            return 0
        if args.command == "search":
            from .server import search

            out = asyncio.run(search(args.project, args.question, args.budget))
        elif args.command == "rebuild":
            out = "\n".join(graph.build(args.projects))
            registry.register()
        elif args.command == "list":
            out = "\n".join(f"{n}: {p}" for n, p in sorted(load().projects.items())) or "No projects."
        elif args.command == "templates":
            out = "\n".join(templates.catalog())
        elif args.command == "register":
            registry.register()
            out = "Registered."
        else:
            out = {"setup": _setup, "add": _add, "remove": _remove, "mcp-config": _mcp_config}[args.command](args)
    except (ValueError, RuntimeError, OSError) as error:
        print(f"keegan: {error}", file=sys.stderr)
        return 1
    print(out)
    return 0
