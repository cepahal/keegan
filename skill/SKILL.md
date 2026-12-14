---
name: keegan-capture
description: At the end of a substantive chat, preserve durable user facts, decisions, project context, or reusable insights as clearly labeled LLM input in the user's Obsidian vault.
---

# Keegan capture

Use this skill near the end of a chat when you learned something likely to matter again. Do not capture routine status, speculation presented as fact, secrets, credentials, or a full transcript. Capture one atomic idea per note.

1. The vault is Keegan's configured vault (`~/.config/keegan/config.json`, set with `keegan setup --vault <path>`); `capture.py` reads it when `--vault` is omitted. If none is configured, use a vault path explicitly provided by the user. Otherwise skip capture and report the missing path. Never guess one.
2. Read a few relevant vault note titles and, when useful, their frontmatter. Infer the best **area** from existing areas or folders. Use `Unsorted` if evidence is weak.
3. Put only exact existing note titles you intend to link in `links` (the filename without `.md`, with matching case). A title that matches no note or more than one note will not be linked. Do not invent targets or change existing notes.
4. Record the actual agent, exact model identifier if available, local date in YYYY-MM-DD, and a stable chat/session ID. If any is unavailable, do not write; report the missing field. Do not substitute a made-up model or chat ID.
5. Prepare JSON with `title`, `lead`, `details`, `kind` (note, observation, decision), `area`, `links`, `agent`, `model`, `date`, `chat_id`, and `source` (chat URL or local transcript path if available).
6. Run `capture.py` (add `--vault <vault>` only for a user-provided path) from this skill directory, passing that JSON on stdin. The script creates only a new file under `Keegan/LLM Input`. It does not edit or delete any existing file. For a preview, use `--dry-run`.
7. Report `suggested_links` and `unresolved_links` to the user. Suggestions are never inserted into the note automatically. Mention `new_area: true` when the requested area did not match an existing spelling. If the tool returns `exists`, treat it as already captured. Do not rewrite it. If it returns an error, report it and leave the vault alone.

Use the Obsidian Templates style: lead callout, Details, Questions, Tasks, and Back Matter with based_on and see links. The writer handles formatting and provenance. Keep the content accurate and concise; distinguish a user's statement from your inference in the lead/details.

The note's `created` property is the chat day from `date`/`llm_date`. `captured` and `modified` record when the writer ran.

Example JSON:

```json
{
  "title": "Keep LLM notes separate from authored notes",
  "lead": "The user wants agent observations stored separately until reviewed.",
  "details": ["User preference stated in this chat."],
  "kind": "observation",
  "area": "Projects",
  "links": ["Second Brain"],
  "agent": "Codex",
  "model": "exact-model-id",
  "date": "2026-12-12",
  "chat_id": "exact-session-id",
  "source": "local transcript path or chat URL"
}
```
