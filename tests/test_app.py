"""The server starts, adds up a season, and only talks to its own window."""
import importlib

import pytest


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("CAGESCORE_DATA", str(tmp_path))
    from app import config, db
    importlib.reload(config)
    monkeypatch.setattr(db, "_con", None)
    monkeypatch.setattr(db, "config", config)
    from fastapi.testclient import TestClient
    from app import main
    with TestClient(main.app) as c:
        yield c


def test_new_match_and_bad_sizes(client):
    ok = client.post("/api/matches", json={"name": "Sat", "length": 44.4, "width": 27, "goal_width": 3.7})
    assert ok.status_code == 200
    assert client.post("/api/matches", json={"length": 4, "width": 27, "goal_width": 3.7}).status_code == 400
    assert [m["name"] for m in client.get("/api/matches").json()["matches"]] == ["Sat"]


def test_other_websites_are_refused(client):
    assert client.get("/api/matches", headers={"origin": "https://example.com"}).status_code == 403
    assert client.get("/api/matches", headers={"host": "example.com"}).status_code == 403


def test_version_matches_the_installer(client):
    import json
    from pathlib import Path
    v = json.loads((Path(__file__).parent.parent / "desktop/package.json").read_text())["version"]
    assert client.get("/api/version").json() == {"name": "CageScore", "version": v}
