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


def add_squad(client, n=14):
    r = client.post("/api/squad", json={"text": "\n".join(f"Player {chr(65 + i)}" for i in range(n))}).json()
    return [p["id"] for p in r["players"]]


def test_a_game_planned_ahead_keeps_its_teams(client):
    ids = add_squad(client)
    slots = {f"{s}{i}": ids[i + 7 * (s == "n")] for s in "bn" for i in range(7)}
    client.put("/api/lineup", json={"slots": slots})
    mid = client.post("/api/games", json={"kickoff": "2026-12-27T20:00", "place": "The cage"}).json()["id"]
    m = client.get("/api/matches").json()["matches"][0]
    assert (m["status"], m["name"], m["place"], m["played"]) == ("planned", "Sunday's game", "The cage", "2026-12-27")
    assert m["slots"] == slots and client.get("/api/lineup").json()["slots"] == {}
    players = client.get(f"/api/matches/{mid}").json()["players"]
    assert len(players) == 14 and sum(p["bib"] for p in players) == 7
    # someone drops out and someone else changes sides
    del slots["b0"], slots["n0"]
    slots["n0"] = ids[0]
    client.put(f"/api/lineup?game={mid}", json={"slots": slots})
    players = client.get(f"/api/matches/{mid}").json()["players"]
    assert len(players) == 13 and sum(p["bib"] for p in players) == 6
    client.patch(f"/api/matches/{mid}", json={"kickoff": "2026-12-29T19:30"})
    assert client.get(f"/api/matches/{mid}").json()["match"]["name"] == "Tuesday's game"
    client.delete(f"/api/squad/{ids[0]}")
    assert "n0" not in client.get("/api/matches").json()["matches"][0]["slots"]
    assert client.post("/api/games", json={"kickoff": "soon"}).status_code == 400


def test_final_score_and_youtube_link(client):
    mid = client.post("/api/matches", json={"name": "Sat", "length": 44.4, "width": 27, "goal_width": 3.7}).json()["id"]
    put = lambda **b: client.patch(f"/api/matches/{mid}", json=b)
    assert put(final=[8, 6]).json()["match"]["final"] == [8, 6]
    assert put(final=[8]).status_code == 400 and put(final=["8", 6]).status_code == 400
    for link in ("https://youtu.be/abcdefghi_1?si=x", "https://www.youtube.com/watch?t=3&v=abcdefghi_1", "youtube.com/shorts/abcdefghi_1"):
        assert put(youtube=link).json()["match"]["youtube"] == "abcdefghi_1"
    assert put(youtube="https://example.com/abcdefghi_1").status_code == 400
    assert client.delete(f"/api/matches/{mid}/video").status_code == 409


def test_what_counts_without_checking():
    from app.main import counts
    e = {"status": "suggested", "type": "shot", "outcome": "goal", "player_id": None, "player2_id": None, "bib": True}
    assert counts(e) and counts({**e, "outcome": "saved", "player2_id": 4})
    assert not counts({**e, "outcome": "off"}) and not counts({**e, "type": "interception", "player_id": 3})
    assert counts({**e, "type": "interception", "player_id": 3, "status": "confirmed"}) and not counts({**e, "status": "rejected"})


def test_teams_of_any_size(client):
    import json
    import re
    from pathlib import Path
    from app import squad
    js = (Path(__file__).parent.parent / "app/static/report.js").read_text()
    same = json.loads(re.sub(r"(\d+):", r'"\1":', re.search(r"const FORMS = (\{.*?\});", js)[1]))
    assert {int(k): tuple(v) for k, v in same.items()} == squad.FORMATIONS
    assert all(sum(map(int, s.split("-"))) == n - 1 for n, shapes in squad.FORMATIONS.items() for s in shapes)
    ids = add_squad(client, 22)
    slots = {f"{s}{i}": ids[i + 11 * (s == "n")] for s in "bn" for i in range(11)}
    assert client.put("/api/lineup", json={"slots": slots}).status_code == 400          # still 7 a side
    assert client.put("/api/lineup", json={"slots": slots, "shapes": {"b": "4-4-2", "n": "4-3-3"}}).status_code == 200
    mid = client.post("/api/games", json={"kickoff": "2026-12-27T20:00"}).json()["id"]
    m = client.get("/api/matches").json()["matches"][0]
    assert m["slots"] == slots and m["shapes"] == {"b": "4-4-2", "n": "4-3-3"}
    players = client.get(f"/api/matches/{mid}").json()["players"]
    assert len(players) == 22 and sum(p["bib"] for p in players) == 11 and len({p["number"] for p in players}) == 22
    assert next(p for p in players if p["number"] == 3)["name"] == "Player C"
    five = {k: v for k, v in slots.items() if int(k[1:]) < 5}
    assert client.put(f"/api/lineup?game={mid}", json={"slots": five, "shapes": {"b": "2-1-1", "n": "1-2-1"}}).status_code == 200
    assert len(client.get(f"/api/matches/{mid}").json()["players"]) == 10


def test_a_new_match_never_gets_a_deleted_ones_files(client):
    from app import pipeline
    new = lambda: client.post("/api/matches", json={"name": "A", "length": 44.4, "width": 27, "goal_width": 3.7}).json()["id"]
    a = new()
    client.delete(f"/api/matches/{a}")
    left = pipeline.folder(a) / "tracks.json"          # as if Windows wouldn't let go of it
    left.write_text("{}")
    b = new()
    assert b != a and not (pipeline.folder(b) / "tracks.json").exists()
    pipeline.start_worker()
    assert not left.exists() and pipeline.folder(b).exists()


def test_stopping_and_deleting_a_match_thats_being_worked_on(client):
    import time
    mid = client.post("/api/demo").json()["id"]
    assert client.post(f"/api/matches/{mid}/stop").json() == {"stopped": True}
    m = client.get(f"/api/matches/{mid}").json()["match"]
    assert m["status"] in ("failed", "setup") and "stopped" in m["message"].lower()
    other = client.post("/api/demo").json()["id"]
    assert client.delete(f"/api/matches/{other}").status_code == 200
    assert client.get(f"/api/matches/{other}").status_code == 404
    third = client.post("/api/demo").json()["id"]          # the queue still works afterwards
    for _ in range(300):
        m = client.get(f"/api/matches/{third}").json()["match"]
        if m["status"] not in ("converting", "analysing"):
            break
        time.sleep(.2)
    assert m["status"] == "ready", m["message"]


def test_blank_names_and_empty_videos_are_refused(client):
    mid = client.post("/api/matches", json={"name": "A", "length": 44.4, "width": 27, "goal_width": 3.7}).json()["id"]
    assert client.patch(f"/api/matches/{mid}", json={"name": "   "}).status_code == 400
    assert client.patch(f"/api/matches/{mid}", json={"name": " B "}).json()["match"]["name"] == "B"
    assert client.put(f"/api/matches/{mid}/video", content=b"").status_code == 400
    assert client.get("/api/busy").json() == {"busy": False}
