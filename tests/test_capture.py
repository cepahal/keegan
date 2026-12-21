import datetime as dt
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skill"))
from capture import capture


class CaptureTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.vault = Path(self.tmp.name)
        (self.vault / ".obsidian").mkdir()
        (self.vault / "Projects").mkdir()
        self.existing = self.vault / "Projects" / "Second Brain.md"
        self.existing.write_text("# Second Brain\nOriginal content\n", encoding="utf-8")
        self.data = {
            "title": "Second Brain provenance",
            "lead": "Second Brain notes need visible source labels.",
            "details": ["This was requested in the chat."],
            "kind": "observation",
            "area": "Projects",
            "links": ["Second Brain"],
            "agent": "Codex",
            "model": "gpt-6",
            "date": "2026-12-12",
            "chat_id": "chat-123",
            "source": "rollout.jsonl",
        }

    def tearDown(self):
        self.tmp.cleanup()

    def test_capture_is_append_only_and_labeled(self):
        original = self.existing.read_bytes()
        preview = capture(self.vault, self.data, dry_run=True)
        self.assertEqual(preview["status"], "preview")
        self.assertFalse((self.vault / "Keegan").exists())
        result = capture(self.vault, self.data)
        self.assertEqual(result["status"], "created")
        note = Path(result["path"]).read_text(encoding="utf-8")
        for field in ("keegan_source: \"llm\"", "llm_model: \"gpt-6\"",
                      "llm_chat_id: \"chat-123\"", "source/llm-input",
                      "based_on:: rollout.jsonl", "[[Projects/Second Brain]]"):
            self.assertIn(field, note)
        self.assertEqual(capture(self.vault, self.data)["status"], "exists")
        self.assertEqual(original, self.existing.read_bytes())
        self.assertEqual(len(list((self.vault / "Keegan").rglob("*.md"))), 1)

    def test_missing_provenance_fails_without_writes(self):
        del self.data["model"]
        with self.assertRaises(ValueError):
            capture(self.vault, self.data)
        self.assertFalse((self.vault / "Keegan").exists())

    def test_area_cannot_escape(self):
        self.data["area"] = "../../Other"
        result = capture(self.vault, self.data)
        self.assertTrue(Path(result["path"]).is_relative_to(self.vault / "Keegan" / "LLM Input"))
        self.assertFalse((self.vault / "Other").exists())

    def test_word_overlap_is_suggested_not_written(self):
        other = self.vault / "Projects" / "Second Brain provenance patterns.md"
        other.write_text("# Second Brain provenance patterns\n", encoding="utf-8")
        self.data["links"] = []
        preview = capture(self.vault, self.data, dry_run=True)
        self.assertEqual(preview["links"], [])
        self.assertIn("Projects/Second Brain provenance patterns", preview["suggested_links"])
        self.assertNotIn("[[Projects/Second Brain provenance patterns]]", preview["content"])
        self.assertIn("- see::\n", preview["content"])
        result = capture(self.vault, self.data)
        self.assertNotIn("[[Projects/Second Brain provenance patterns]]",
                         Path(result["path"]).read_text(encoding="utf-8"))

    def test_ambiguous_requested_link_is_unresolved(self):
        second = self.vault / "Other"
        second.mkdir()
        (self.vault / "Projects" / "Same Topic.md").write_text("# Same Topic\n", encoding="utf-8")
        (second / "Same Topic.md").write_text("# Same Topic\n", encoding="utf-8")
        self.data["links"] = ["Same Topic", "Missing Topic"]
        preview = capture(self.vault, self.data, dry_run=True)
        self.assertEqual(preview["unresolved_links"], ["Same Topic", "Missing Topic"])
        self.assertEqual(preview["links"], [])
        self.assertNotIn("[[", preview["content"])

    def test_created_is_chat_day_and_captured_is_write_time(self):
        preview = capture(self.vault, self.data, dry_run=True)
        note = preview["content"]
        self.assertIn('created: "2026-12-12"', note)
        captured = re.search(r'^captured: "([^"]+)"$', note, re.MULTILINE)
        modified = re.search(r'^modified: "([^"]+)"$', note, re.MULTILINE)
        self.assertIsNotNone(captured)
        self.assertEqual(captured.group(1), modified.group(1))
        self.assertIsNotNone(dt.datetime.fromisoformat(captured.group(1)).utcoffset())

    def test_area_uses_existing_folder_spelling(self):
        (self.vault / "Keegan" / "LLM Input" / "Projects & Hardware").mkdir(parents=True)
        self.data["area"] = "  projects   &  HARDWARE "
        result = capture(self.vault, self.data, dry_run=True)
        self.assertFalse(result["new_area"])
        self.assertEqual(Path(result["path"]).parent.name, "Projects & Hardware")
        self.assertIn('area: "Projects & Hardware"', result["content"])

    def test_area_uses_existing_frontmatter_spelling_and_reports_new_area(self):
        self.existing.write_text("---\narea: 'Research & Ideas'\n---\n# Second Brain\n", encoding="utf-8")
        self.data["area"] = "research  & ideas"
        matched = capture(self.vault, self.data, dry_run=True)
        self.assertFalse(matched["new_area"])
        self.assertEqual(Path(matched["path"]).parent.name, "Research & Ideas")
        self.data["area"] = "New Territory"
        new = capture(self.vault, self.data, dry_run=True)
        self.assertTrue(new["new_area"])
        self.assertEqual(Path(new["path"]).parent.name, "New Territory")

    def test_utf8_json_on_stdin_whatever_the_console_encoding(self):
        data = {**self.data, "title": "Caf\u00e9 \u2192 \U0001f9e0", "lead": "\u201cna\u00efve\u201d"}
        script = Path(__file__).resolve().parents[1] / "skill" / "capture.py"
        run = subprocess.run([sys.executable, str(script), "--vault", str(self.vault)],
                             input=json.dumps(data, ensure_ascii=False).encode("utf-8"), capture_output=True,
                             env={**os.environ, "PYTHONIOENCODING": "cp1252", "PYTHONUTF8": "0"})
        self.assertEqual(run.returncode, 0, run.stderr)
        text = Path(json.loads(run.stdout)["path"]).read_text(encoding="utf-8")
        self.assertIn("# Caf\u00e9 \u2192 \U0001f9e0", text)
        self.assertIn("\u201cna\u00efve\u201d", text)

    def test_failed_write_leaves_no_file(self):
        with self.assertRaises(ValueError):
            capture(self.vault, {**self.data, "lead": "broken \udc9d"})
        self.assertEqual(list((self.vault / "Keegan").rglob("*.md")), [])

    def test_symlinked_keegan_folder_is_refused(self):
        with tempfile.TemporaryDirectory() as outside:
            try:
                (self.vault / "Keegan").symlink_to(outside, target_is_directory=True)
            except (OSError, NotImplementedError) as exc:
                self.skipTest(f"symlinks unavailable: {exc}")
            with self.assertRaisesRegex(ValueError, "symlink or junction"):
                capture(self.vault, self.data)
            self.assertEqual(list(Path(outside).rglob("*.md")), [])


if __name__ == "__main__":
    unittest.main()
