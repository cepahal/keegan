import json
import os
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from keegan import agentlink, config, registry, santaro, templates  # noqa: E402


class Env(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.vault = self.root / "vault"
        (self.vault / ".obsidian").mkdir(parents=True)
        patch = mock.patch.dict(os.environ, {
            "KEEGAN_CONFIG": str(self.root / "config.json"),
            "AGENTLINK_HOME": str(self.root / "agentlink"),
        })
        patch.start()
        self.addCleanup(patch.stop)
        self.addCleanup(self.tmp.cleanup)


class ConfigTests(Env):
    def test_round_trip_and_rejects_newer(self):
        c = config.load()
        c.vault = self.vault
        c.projects["App"] = self.root
        c.branches["App"] = ("Hackathons", "Hackathons/X")
        c.save()
        again = config.load()
        self.assertEqual(again.vault, self.vault)
        self.assertEqual(again.projects, {"App": self.root})
        self.assertEqual(again.branches, {"App": ("Hackathons", "Hackathons/X")})
        (self.root / "config.json").write_text(json.dumps({"version": 99}))
        with self.assertRaises(ValueError):
            config.load()

    def test_migrates_unversioned(self):
        (self.root / "config.json").write_text(json.dumps({"vault": str(self.vault)}))
        self.assertEqual(config.load().vault, self.vault)

    def test_missing_vault_is_reported(self):
        with self.assertRaises(ValueError):
            config.load().require_vault()


class RegistryTests(Env):
    def test_entry_lists_projects_and_ignores_other_versions(self):
        c = config.load()
        c.projects["App"] = self.root
        c.save()
        registry.register()
        entry = agentlink.read("keegan")
        self.assertEqual(entry["info"]["projects"], [{"name": "App", "root": str(self.root)}])
        self.assertEqual(entry["mcp"]["args"], ["-m", "keegan", "serve"])
        path = self.root / "agentlink" / "services" / "keegan.json"
        path.write_text(json.dumps({**entry, "version": 2}))
        self.assertIsNone(agentlink.read("keegan"))


class TemplateTests(Env):
    def test_catalog_names_are_unique_and_include_core_types(self):
        names = templates.catalog()
        for expected in ("Note", "Structure", "2_Book", "4_Book"):
            self.assertIn(expected, names)
        self.assertNotIn("Templates", names)

    def test_fill_and_never_overwrite(self):
        text = templates.fill("# {{Title}}\nlead: +++ x +++\ncreated: {{DATE:YYYY-MM-DD, HH:mm}}", "T", "L",
                              datetime(2026, 1, 2, 3, 4))
        self.assertEqual(text, "# T\nlead: L\ncreated: 2026-01-02, 03:04")
        path = templates.new_note(self.vault, "Note", "Idea", "Inbox", lead="A claim.")
        self.assertIn("# Idea", path.read_text(encoding="utf-8"))
        with self.assertRaises(FileExistsError):
            templates.new_note(self.vault, "Note", "Idea", "Inbox")
        with self.assertRaises(ValueError):
            templates.new_note(self.vault, "Note", "Escape", "../outside")
        with self.assertRaises(ValueError):
            templates.new_note(self.vault, "Nope", "X")


class SantaroLinkTests(Env):
    def test_endpoint_only_for_loopback(self):
        self.assertIsNone(santaro.endpoint())
        agentlink.write({"name": "santaro", "http": {"url": "http://127.0.0.1:5000/", "token": "t"}})
        self.assertEqual(santaro.endpoint(), ("http://127.0.0.1:5000", "t"))
        agentlink.write({"name": "santaro", "http": {"url": "http://example.com", "token": "t"}})
        self.assertIsNone(santaro.endpoint())
        with self.assertRaises(RuntimeError):
            santaro.tasks_under(self.root)


if __name__ == "__main__":
    unittest.main()
