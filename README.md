# Keegan

Keegan turns an Obsidian vault into a second brain that coding agents can use.

- **Project code graphs (Graphify MCP).** Keegan indexes your source folders
  with [Graphify](https://pypi.org/project/graphifyy/), writes a Home note and
  component notes for each project into the vault, and serves an MCP server so
  agents ask "where does X live?" for a few hundred tokens instead of reading
  files.
- **Obsidian-Templates.** The [Obsidian-Templates](https://github.com/groepl/Obsidian-Templates)
  collection by Edmund Gröpl (MIT) is bundled. Keegan's generated notes use its
  Structure and Note formats, and agents can create any template's note with
  `new_note`.
- **LLM capture skill.** A skill and guarded writer save durable facts from a
  chat as clearly labelled LLM notes under `Keegan/LLM Input/`, with provenance.
- **Obsidian plugin.** *Keegan Second Brain* shows the vault as a 3D graph and
  toggles LLM notes on and off.

Works on macOS, Windows and Linux. Keegan runs on its own;
[Santaro](https://github.com/cepahal/santaro) and
[Baton](https://github.com/cepahal/baton) connect to it automatically when
installed (see [agentlink](docs/agentlink.md)).

## Install

Python 3.10 or later. With [uv](https://docs.astral.sh/uv/):

```sh
uv tool install --python 3.12 git+https://github.com/cepahal/keegan
```

or `pip install .` from a checkout. Then:

```sh
keegan setup --vault /path/to/your/vault      # an Obsidian vault (has a .obsidian folder)
keegan add my-app /path/to/my-app             # index a project
keegan rebuild                                 # build graphs and notes for every project
keegan search my-app "where is auth handled"  # try it
keegan mcp-config                              # print the MCP server entry for your agent
```

Paste the `mcp-config` output into Claude Code (`~/.claude.json` or
`claude mcp add`), Claude Desktop, Codex or Cursor. If `keegan` isn't on your
PATH, `python -m keegan` works everywhere.

Settings live in `~/.config/keegan/config.json` (`KEEGAN_CONFIG` overrides it).
Graphs are cached outside the vault: `%LOCALAPPDATA%\Keegan\graphs` on Windows,
`~/Library/Caches/Keegan/graphs` on macOS, `~/.cache/keegan/graphs` on Linux
(`KEEGAN_CACHE` overrides it).

## MCP tools

| Tool | What it does |
| --- | --- |
| `list_projects` | Indexed project names and their folders. |
| `search_project(project, question, token_budget=350)` | Queries the project's Graphify graph; returns source locations and the matching component notes. |
| `rebuild_project(project)` | Rebuilds one project's graph and notes after structural changes. |
| `list_templates` | The bundled note templates. |
| `new_note(template, title, folder="", lead="", body="")` | Creates a note from a template. Never overwrites; stays inside the vault. |
| `santaro_activity(project, limit=10)` | Recent tasks Santaro delegated inside the project (needs Santaro running). |

Generated notes go under `Projects/<name>/` (or an area you choose with
`keegan add <name> <folder> --area Hackathons --parent "Hackathons/HackNC"`),
and the catalog is `Keegan/Projects/Projects Home.md`. Generated notes carry a
marker; Keegan refuses to overwrite a note you wrote. Keep your own commentary
in adjacent notes.

## Capture skill

Copy `skill/` (including `capture.py`) into your agent's skills folder as
`keegan-capture`:

| Agent | Skill folder |
| --- | --- |
| Claude Code | `~/.claude/skills/keegan-capture/` or `.claude/skills/keegan-capture/` |
| Codex | `~/.codex/skills/keegan-capture/` or `.agents/skills/keegan-capture/` |
| Antigravity | `.agents/skills/keegan-capture/` |

The writer uses Keegan's configured vault (or `--vault`). It creates new files
only in `Keegan/LLM Input/<area>/`, never edits an existing note, and fails
closed without provenance. Preview with `--dry-run`:

```sh
echo '{"title":"A durable insight","lead":"A concise claim.","details":["Evidence."],"kind":"note","area":"Projects","links":[],"agent":"Claude Code","model":"model-id","date":"2026-12-12","chat_id":"chat-id","source":"transcript path or URL"}' \
  | python skill/capture.py --dry-run
```

Each note's frontmatter includes `keegan_source: "llm"`, `llm_agent`,
`llm_model`, `llm_date`, `llm_chat_id` and `llm_source`, plus a visible LLM
callout.

## Obsidian plugin

*Keegan Second Brain* shows your vault as a glowing 3D brain, with forms,
themes, time travel and a filter for LLM notes. See [plugin/README.md](plugin/README.md)
for install and use. In short: `npm ci && npm run build` in `plugin/`, then copy
`main.js`, `manifest.json` and `styles.css` to
`<vault>/.obsidian/plugins/keegan-second-brain/`.

## Development

```sh
pip install -e .
python -m unittest discover -s tests
```

## Credits

Note formats and the bundled templates are from
[Obsidian-Templates](https://github.com/groepl/Obsidian-Templates) by Edmund
Gröpl, MIT licensed (`keegan/templates/LICENSE-Obsidian-Templates.txt`).
