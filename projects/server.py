"""Compatibility entry for MCP configs that still point at projects/server.py. Use `python -m keegan serve`."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from keegan.server import main  # noqa: E402

main()
