import asyncio
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from keegan import agentlink, config, files, graph, registry, santaro, templates  # noqa: E402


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
        self.assertEqual(text, "# T\nlead: \"L\"\ncreated: 2026-01-02, 03:04")
        path = templates.new_note(self.vault, "Note", "Idea", "Inbox", lead="A claim.")
        self.assertIn("# Idea", path.read_text(encoding="utf-8"))
        with self.assertRaises(FileExistsError):
            templates.new_note(self.vault, "Note", "Idea", "Inbox")
        with self.assertRaises(ValueError):
            templates.new_note(self.vault, "Note", "Escape", "../outside")
        with self.assertRaises(ValueError):
            templates.new_note(self.vault, "Nope", "X")


    def test_special_characters_survive(self):
        lead = 'He said "yes": C:\\new # 1 \u2014 \U0001f9e0\nsecond line'
        for name in templates.catalog():
            path = templates.new_note(self.vault, name, f'{name}: what "now"?', lead=lead, body="caf\u00e9")
            text = path.read_text(encoding="utf-8")
            self.assertIn("caf\u00e9", text)
            self.assertNotIn("{{", text)
            quoted = json.dumps(" ".join(lead.split()), ensure_ascii=False)
            self.assertTrue(f": {quoted}\n" in text or lead in text, name)
        path = templates.new_note(self.vault, "note", "Fix: A/B?")
        self.assertEqual(path.name, "Fix A B.md")
        self.assertIn("# Fix: A/B?", path.read_text(encoding="utf-8"))
        for title in ("", "???", "\n"):
            with self.assertRaises(ValueError):
                templates.new_note(self.vault, "Note", title)
        self.assertEqual(templates.new_note(self.vault, "Note", "CON").name, "CON note.md")


class ProjectNameTests(Env):
    def test_ignores_case_only_when_unambiguous(self):
        c = config.load()
        c.projects.update({"baton": self.root, "App": self.root, "APP": self.root})
        self.assertEqual(c.project_name("Baton"), "baton")
        self.assertEqual(c.project_name("App"), "App")
        for name in ("app", "nope"):
            with self.assertRaises(ValueError):
                c.project_name(name)


class AtomicWriteTests(Env):
    def test_retries_then_cleans_up(self):
        path = self.root / "out" / "x.json"
        real, calls = os.replace, []

        def flaky(a, b):
            calls.append(a)
            if len(calls) < 3:
                raise PermissionError(5, "Access is denied")
            real(a, b)

        with mock.patch.object(files.os, "replace", flaky), mock.patch.object(files.time, "sleep"):
            files.write_atomic(path, "one")
            files.write_atomic(path, "one")  # unchanged: no replace
        self.assertEqual((path.read_text(), len(calls)), ("one", 3))
        with mock.patch.object(files.os, "replace", side_effect=PermissionError), mock.patch.object(files.time, "sleep"):
            with self.assertRaises(PermissionError):
                files.write_atomic(path, "two")
        self.assertEqual([p.name for p in path.parent.iterdir()], ["x.json"])


class ServerTests(Env):
    def test_concurrent_rebuilds_of_git_projects_over_stdio(self):
        """Git must not inherit the request pipe, and nothing but JSON-RPC may reach stdout."""
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client

        c = config.load()
        c.vault = self.vault
        for name in ("one", "two"):
            root = self.root / name
            root.mkdir()
            (root / "app.py").write_text("def hello():\n    return 1\n")
            subprocess.run(["git", "init", "-q", str(root)], check=True, stdin=subprocess.DEVNULL)
            c.projects[name] = root
        c.save()
        noise = []

        async def on_message(message):
            if isinstance(message, Exception):
                noise.append(message)

        async def run():
            env = {**os.environ, "KEEGAN_CACHE": str(self.root / "cache")}
            params = StdioServerParameters(command=sys.executable, args=["-m", "keegan", "serve"], env=env,
                                           cwd=str(Path(__file__).resolve().parents[1]))
            async with stdio_client(params) as (read, write):
                async with ClientSession(read, write, message_handler=on_message) as session:
                    await session.initialize()
                    calls = (session.call_tool("rebuild_project", {"project": name}) for name in ("One", "two"))
                    return await asyncio.wait_for(asyncio.gather(*calls), 40)

        for result in asyncio.run(run()):
            self.assertFalse(result.isError, result.content)
        self.assertEqual(noise, [])


class SearchTests(Env):
    def test_search_needs_no_asyncio_subprocess_pipes(self):
        from keegan.server import search

        c = config.load()
        c.vault = self.vault
        project = self.root / "one"
        project.mkdir()
        (project / "app.py").write_text("def hello():\n    return 1\n")
        c.projects["one"] = project
        c.save()
        with mock.patch.dict(os.environ, {"KEEGAN_CACHE": str(self.root / "cache")}):
            graph.build(["one"])
            refused = PermissionError(5, "Access is denied")
            with mock.patch("asyncio.base_events.BaseEventLoop.subprocess_exec", side_effect=refused):
                answer = asyncio.run(search("one", "hello"))
        self.assertIn("app.py", answer)


class ClosedStderrTests(Env):
    def test_rebuild_survives_a_host_that_closed_stderr(self):
        c = config.load()
        c.vault = self.vault
        project = self.root / "one"
        project.mkdir()
        (project / "app.py").write_text("def hello():\n    return 1\n")
        c.projects["one"] = project
        c.save()
        broken = mock.Mock()
        broken.write.side_effect = broken.flush.side_effect = OSError(22, "Invalid argument")
        with mock.patch.dict(os.environ, {"KEEGAN_CACHE": str(self.root / "cache")}), mock.patch("sys.stderr", broken):
            self.assertEqual(graph.build(["one"]), ["one: 1 files, 1 components"])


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
