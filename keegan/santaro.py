"""Reads Santaro's delegated-task history through its loopback API, found via agentlink."""
from __future__ import annotations

import json
import urllib.parse
import urllib.request
from pathlib import Path

from . import agentlink


def endpoint() -> tuple[str, str] | None:
    """Santaro's (url, token) while it runs, else None."""
    service = agentlink.read("santaro")
    http = (service or {}).get("http") or {}
    url, token = http.get("url"), http.get("token")
    if not isinstance(url, str) or not url.startswith(("http://127.0.0.1:", "http://localhost:")):
        return None
    return url.rstrip("/"), token if isinstance(token, str) else ""


def tasks_under(root: Path, limit: int = 10) -> list[dict]:
    found = endpoint()
    if not found:
        raise RuntimeError("Santaro is not running (no live entry in the agentlink registry).")
    url, token = found
    query = urllib.parse.urlencode({"under": str(root), "limit": max(1, min(limit, 100))})
    request = urllib.request.Request(f"{url}/v1/tasks?{query}", headers={"Authorization": f"Bearer {token}"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(request, timeout=5) as response:
        data = json.loads(response.read())
    return data if isinstance(data, list) else []
