"""The version number lives in desktop/package.json and nowhere else."""
import json
import os
from pathlib import Path

NAME = "CageScore"


def _read():
    if os.environ.get("CAGESCORE_VERSION"):          # the installed app passes it in
        return os.environ["CAGESCORE_VERSION"]
    return json.loads((Path(__file__).parent.parent / "desktop" / "package.json").read_text())["version"]


VERSION = _read()
