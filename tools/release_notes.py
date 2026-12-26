"""Prints one version's notes from CHANGELOG.md. Stops the release if there are none.

    python tools/release_notes.py 1.0.0
"""
import pathlib
import re
import sys

log = (pathlib.Path(__file__).parents[1] / "CHANGELOG.md").read_text(encoding="utf-8")
notes = re.search(rf"^## {re.escape(sys.argv[1])}\b[^\n]*\n(.*?)(?=^## |\Z)", log, re.M | re.S)
if not notes or not notes[1].strip():
    sys.exit(f"Add a '## {sys.argv[1]}' section to CHANGELOG.md first.")
print(notes[1].strip())
