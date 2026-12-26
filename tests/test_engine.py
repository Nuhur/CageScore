import cv2
import numpy as np
import pytest

from app import cast, events, identity, keepers, ratings, squad, talk, xg
from app.pitch import Pitch, landmarks, odd_one
from app.tracker import Tracker

L, W, G = 36, 24, 3.66
FLAT = {k: (100 + 10 * x, 50 + 10 * y) for k, (x, y) in landmarks(L, W, G).items()}


def pitch(*keys):
    return Pitch({k: FLAT[k] for k in keys}, L, W, G)


def test_pitch_works_without_near_corners():
    p = pitch("corner_far_left", "corner_far_right", "half_near", "left_post_near")
    assert np.allclose(p.to_metres([[280, 170]]), [[18, 12]], atol=1e-6)


def test_pitch_rejects_points_in_a_line_and_mirrored_marks():
    with pytest.raises(ValueError):
        pitch("corner_far_left", "half_far", "corner_far_right", "centre")
    swapped = {"corner_far_left": FLAT["corner_far_right"], "corner_far_right": FLAT["corner_far_left"],
               "corner_near_left": FLAT["corner_near_right"], "corner_near_right": FLAT["corner_near_left"]}
    with pytest.raises(ValueError):
        Pitch(swapped, L, W, G)


def test_tracker_keeps_opponents_apart_when_they_cross():
    trk, ids = Tracker(), []
    for i in range(60):
        t = i * .08
        xy = [(5 + 3 * t, 10.0), (19 - 3 * t, 10.3)]
        ids.append(trk.step(t, xy, [[x * 30, 0, x * 30 + 20, 50] for x, _ in xy], [.9, 0.0]))
    assert ids[0] == ids[-1]


def track(start, end, first, last, bib=True):
    return {"start": start, "end": end, "first": first, "last": last, "bib": bib, "n": 50, "look": [100] * 6}


def test_name_carries_over_when_only_one_answer():
    tr = {1: track(0, 100, [5, 5], [9, 5]), 2: track(0, 400, [20, 5], [22, 5]), 3: track(130, 400, [10, 5], [12, 5])}
    labels, qs = identity.resolve(tr, [(1, 0, 11), (2, 0, 12)], {11: True, 12: True})
    assert identity.label_at(labels, 3, 200) == 11 and not qs


def test_asks_when_two_answers_fit_and_fixes_never_change_the_past():
    tr = {1: track(0, 100, [5, 5], [9, 5]), 2: track(0, 100, [9, 7], [10, 6]), 3: track(130, 400, [10, 5], [12, 5])}
    _, qs = identity.resolve(tr, [(1, 0, 11), (2, 0, 12)], {11: True, 12: True})
    assert [q["kind"] for q in qs] == ["who"] and set(qs[0]["options"]) == {11, 12}
    labels, _ = identity.resolve(tr, [(1, 0, 11), (2, 0, 12), (3, 300, 12), (3, 135, 11)], {11: True, 12: True})
    assert identity.label_at(labels, 3, 200) == 11 and identity.label_at(labels, 3, 350) == 12


def play(moves):
    """Two bibs (1, 2) and a non-bib keeper (9). moves = ball positions."""
    samples = [(i * 2, [(1, 10.0, 12.0), (2, 26.0, 12.0), (9, 35.0, 12.0)]) for i in range(len(moves))]
    ball = np.array(moves, float)
    return events.suggest(samples, ball, np.ones(len(ball), int), {1: True, 2: True, 9: False},
                          Pitch(FLAT, L, W, G), 12.5)


def test_pass_then_goal_with_assist():
    b = [(10.3, 12)] * 8 + [(10.3 + 1.1 * i, 12) for i in range(1, 14)] + [(26.3, 12)] * 8 + [(26.3 + 1.2 * i, 12 + .12 * i) for i in range(1, 10)]
    ev = play(b)
    assert [e["type"] for e in ev] == ["pass", "shot"]
    assert ev[1]["outcome"] == "goal" and ev[1]["track"] == 2 and ev[1]["track2"] == 1


def test_xg_makes_sense():
    near, far, wide = xg.xg(30, 12, 36, W, G), xg.xg(16, 12, 36, W, G), xg.xg(33, 2, 36, W, G)
    assert near > far and near > wide and 0 < far < near < 1


def test_ratings():
    ps = [{"id": 1, "bib": True}, {"id": 2, "bib": True}, {"id": 3, "bib": False}]
    goal = {"type": "shot", "outcome": "goal", "player_id": 1, "player2_id": 2, "xg": .3, "frame": 500}
    out, score = ratings.rate([goal], ps, lambda bib, f: 3 if not bib else None)
    assert score == {"bibs": 1, "others": 0}
    assert (out[1]["rating"], out[2]["rating"], out[3]["rating"]) == (7.0, 6.7, 5.8)
    many, _ = ratings.rate([goal] * 40, ps, lambda bib, f: 3 if not bib else None)
    assert many[1]["rating"] == 10 and many[3]["rating"] == 3
    assert ratings.goal_scale(6) == 1 and ratings.goal_scale(24) == .5


def test_only_the_keeper_at_the_time_answers_for_a_goal():
    ps = [{"id": 1, "bib": True}, {"id": 2, "bib": False}, {"id": 3, "bib": False}]
    turns = [{"bib": False, "frame": 0, "player_id": 2}, {"bib": False, "frame": 1000, "player_id": 3}]
    goals = [{"type": "shot", "outcome": "goal", "player_id": 1, "frame": f} for f in (500, 1500, 1600)]
    out, _ = ratings.rate(goals, ps, lambda b, f: keepers.at(turns, b, f))
    assert (out[2]["conceded"], out[3]["conceded"]) == (1, 2)


def test_keeper_turns_are_worked_out():
    """Two team mates swap after 7 minutes; one long throw upfield is ignored."""
    samples = []
    for f in range(0, 14 * 60 * 25, 25):
        first = f < 7 * 60 * 25
        a, b = (1.5, 20) if first else (20, 1.5)
        if 3000 < f < 3300:
            a = 25
        samples.append([f, [[1, 0, 0, 0, 0, a, 12], [2, 0, 0, 0, 0, b, 12]], None])
    out = keepers.guess(samples, {1: [(0, 11)], 2: [(0, 12)]}, {1: True, 2: True}, {11: True, 12: True}, 44, 25, 25, "right", None)
    assert [k["player_id"] for k in out] == [11, 12] and abs(out[1]["frame"] - 7 * 60 * 25) <= 15 * 25


def test_a_nameless_keeper_does_not_hand_the_gloves_to_a_defender():
    samples = [[f, [[1 if f < 5000 else 3, 0, 0, 0, 0, 1.5, 12], [2, 0, 0, 0, 0, 7, 12]], None] for f in range(0, 15000, 25)]
    out = keepers.guess(samples, {1: [(0, 11)], 2: [(0, 12)]}, {1: True, 2: True, 3: True}, {11: True, 12: True}, 44, 25, 25, "right", None)
    assert [k["player_id"] for k in out] == [11]


def test_the_only_missing_player_is_offered_but_never_assumed():
    tr = {1: track(0, 100, [5, 5], [5, 5]), 2: track(0, 400, [20, 5], [22, 5]), 3: track(130, 400, [40, 20], [40, 20])}
    names = [(1, 0, 11), (2, 0, 12)]
    labels, qs = identity.resolve(tr, names, {11: True, 12: True})
    assert identity.label_at(labels, 3, 200) is None and qs[0]["options"] == [11]


def test_ball_path_ignores_a_spare_ball_and_stray_spots():
    from app.tracker import BallTracker
    rng, b = np.random.default_rng(1), BallTracker()
    for i in range(300):
        t = i * .08
        spots, conf = [(40.0, 26.0)], [.9]                           # a spare ball by the fence, clearer than the real one
        if rng.random() < .7:
            spots.append((10 + 8 * np.sin(t), 13 + 5 * np.cos(t)))
            conf.append(.45)
        if rng.random() < .3:
            spots.append(tuple(rng.uniform([0, 0], [44, 27])))
            conf.append(.4)
        b.add(i, t, spots, conf)
    err = [np.hypot(p[0] - 10 - 8 * np.sin(t), p[1] - 13 - 5 * np.cos(t)) for _, t, p in b.points]
    assert len(err) > 180 and np.mean(np.array(err) < .5) > .95


def test_each_look_gets_the_frames_either_side(tmp_path):
    """Frame n is painted n * 10, so we can tell which frames came back."""
    from app import pipeline
    path = str(tmp_path / "v.avi")
    out = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"FFV1"), 25, (64, 48))
    for n in range(12):
        out.write(np.full((48, 64, 3), n * 10, np.uint8))
    out.release()
    seen = [(f, round(im.mean() / 10), None if a is None else round(a.mean() / 10), None if b is None else round(b.mean() / 10))
            for f, im, a, b in pipeline.looks(cv2.VideoCapture(path), 0, 12, True)]
    assert seen == [(f, f, f - 1 if f else None, f + 1) for f in range(0, 12, 2)]
    assert [f for f, *_ in pipeline.looks(cv2.VideoCapture(path), 0, 12, False)] == list(range(0, 12, 2))


def test_ball_radius_shrinks_with_distance():
    p = Pitch({"corner_near_left": [200, 1000], "corner_near_right": [1700, 1000], "corner_far_left": [700, 300], "corner_far_right": [1200, 300]}, 44.4, 27, 3.7)
    near, far = p.ball_radius([[950, 1000], [950, 300]])
    assert 3 < near < 5 and .8 < far < 2 and near > far


def test_missing_a_sitter_costs_you():
    ps = [{"id": 1, "bib": 1}, {"id": 2, "bib": 0}]
    shot = lambda xg, outcome: {"type": "shot", "outcome": outcome, "player_id": 1, "player2_id": None, "frame": 0, "xg": xg}
    r = lambda *e: ratings.rate(list(e), ps)[0][1]
    assert r(shot(.5, "off"))["rating"] == 5.7 and r(shot(.1, "off"))["rating"] == 6.0 and r(shot(.5, "goal"))["missed"] == 0


def test_highlights():
    ps = [{"id": i, "bib": i % 2} for i in range(1, 5)]
    ev = [{"type": "shot", "outcome": "goal", "player_id": 1, "player2_id": 2, "frame": 0, "xg": .1}] * 3
    ev += [{"type": "shot", "outcome": "off", "player_id": 3, "player2_id": None, "frame": 0, "xg": .5}] * 3
    out, _ = ratings.rate(ev, ps)
    got = {a["title"]: (a["player_id"], a["line"]) for a in talk.awards(sorted(({**p, **out[p["id"]]} for p in ps), key=lambda p: -p["raw"]))}
    assert got == {"Player of the match": (1, "Rated 9.0"), "Clinical": (1, "3 goals from 0.3 xG"), "Playmaker": (2, "3 assists"),
                   "Should have scored": (3, "No goals from 1.5 xG"), "Had a shocker": (3, "Rated 5.1")}
    assert talk.awards([]) == []
    shot = lambda f, o, xg=.1: {"type": "shot", "outcome": o, "frame": f, "xg": xg}
    assert talk.reel([shot(100, "goal"), shot(200, "saved"), shot(2500, "off"), shot(5000, "off", .4)], 25) == [[0, 12], [194, 204]]


def test_far_part_covers_the_far_end_only():
    from app import pipeline
    p = Pitch({"corner_near_left": [200, 1000], "corner_near_right": [1700, 1000], "corner_far_left": [700, 300], "corner_far_right": [1200, 300]}, 44.4, 27, 3.7)
    x0, y0, x1, y1 = pipeline.far_part(p, 1920, 1080)
    assert y0 < 300 / 1080 and y1 > .5 and x0 < 700 / 1920 and x1 > 1200 / 1920


def test_reading_a_pasted_squad():
    text = "Best attacker\nAlan\nbob smith\n\n, midfielder\nCarl\nalan\n\n, defender\nDefoe\nMidge jr\n"
    assert squad.read_list(text) == [("Alan", "ATT"), ("Bob Smith", "ATT"), ("Carl", "MID"), ("Defoe", "DEF"), ("Midge Jr", "DEF")]


def test_cards_start_on_60_and_move_with_ratings():
    of = lambda *r: squad.card([{"rating": x} for x in r])
    assert of()["overall"] == of(6.0)["overall"] == 60
    assert of(4.5, 4.5, 4.5)["overall"] < 60 < of(9.5)["overall"] < of(*[9.5] * 10)["overall"] <= 99
    assert of(9.5)["form"] == "" and of(9, 9, 9)["form"] == "On fire" and of(4, 4, 4)["form"] == "Gone cold"


def test_a_rating_can_be_set_by_hand(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from app import config, db, main
    monkeypatch.setattr(config, "DATA", tmp_path)
    monkeypatch.setattr(db, "_con", None)
    c = TestClient(main.app)
    p = c.post("/api/squad", json={"text": "Defenders\nChris"}).json()["players"][0]
    of = lambda r: r.json()["players"][0]["card"]["overall"]
    assert p["card"]["overall"] == 60 and of(c.patch(f"/api/squad/{p['id']}", json={"manual": 84})) == 84
    assert c.patch(f"/api/squad/{p['id']}", json={"manual": 120}).status_code == 400 and of(c.get("/api/squad")) == 84
    assert of(c.patch(f"/api/squad/{p['id']}", json={"manual": None})) == 60


def test_green_bibs_on_green_grass():
    from app import teams
    grass, green, navy = (60, 100, 55), (70, 225, 90), (90, 50, 30)
    im = np.full((120, 200, 3), grass, np.uint8)
    for x, shirt in ((40, green), (130, navy)):
        im[20:60, x:x + 20] = shirt
    lab = teams.patch_lab(im, 50, 40)
    assert teams.is_bib(teams.bib_score(im, (34, 8, 66, 100), lab)) and not teams.is_bib(teams.bib_score(im, (124, 8, 156, 100), lab))
    dull = teams.patch_lab(np.full((9, 9, 3), (62, 112, 58), np.uint8), 4, 4)          # a bib close to the colour of the grass
    assert not teams.is_bib(teams.bib_score(im, (124, 8, 156, 100), dull))


def test_picked_teams_go_into_a_match(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from app import config, db, main
    monkeypatch.setattr(config, "DATA", tmp_path)
    monkeypatch.setattr(db, "_con", None)
    c = TestClient(main.app)
    a, b = [p["id"] for p in c.post("/api/squad", json={"text": "Alan\nBob"}).json()["players"]]
    assert c.put("/api/lineup", json={"slots": {"b0": a, "n6": a}}).status_code == 400 and c.put("/api/lineup", json={"slots": {"x1": a}}).status_code == 400
    assert c.put("/api/lineup", json={"slots": {}, "shapes": {"b": "0-0-6"}}).status_code == 400
    want = {"slots": {"b0": a, "n6": b}, "shapes": {"b": "3-2-1", "n": "2-3-1"}}
    assert c.put("/api/lineup", json={"slots": want["slots"], "shapes": {"n": "2-3-1"}}).json() == c.get("/api/lineup").json() == want
    m = db.insert("matches", name="m", length=44.4, width=27, goal_width=3.7, view="end")
    assert [(p["name"], p["bib"]) for p in c.post(f"/api/matches/{m}/lineup").json()["players"]] == [("Alan", 1), ("Bob", 0)]
    assert c.post(f"/api/matches/{m}/lineup").status_code == 400
    c.delete(f"/api/squad/{a}")
    assert c.get("/api/lineup").json()["slots"] == {"n6": b}


def test_names_land_on_the_right_dots():
    box = lambda x: [x, 100, x + 20, 160]
    people = [{"box": box(100), "player": 1}, {"box": box(300), "player": 2}, {"box": box(500), "player": None, "nobody": True},
              {"box": box(700), "player": 3}, {"box": box(900), "player": None}]
    first = [[11, *box(301), 0, 0], [12, *box(101), 0, 0], [13, *box(500), 0, 0], [15, *box(900), 0, 0]]
    later = first + [[14, *box(706), 0, 0]]                 # missed on the first frame
    assert sorted(cast.tie([[50, first, None], [60, later, None]], people)) == [(11, 50, 2), (12, 50, 1), (13, 50, None), (14, 60, 3)]


def test_says_which_dot_is_wrong():
    marks = {k: list(FLAT[k]) for k in ("corner_far_left", "corner_far_right", "corner_near_left", "corner_near_right", "half_far", "half_near")}
    marks["half_far"] = [marks["half_far"][0] + 90, marks["half_far"][1] + 60]
    assert odd_one(marks, L, W, G) == "half_far"


def test_small_things_cannot_run_away_with_a_rating():
    ps = [{"id": 1, "bib": True}, {"id": 2, "bib": False}]
    ev = [{"type": "dribble", "outcome": "good", "player_id": 1, "frame": i} for i in range(40)]
    ev += [{"type": "shot", "outcome": "goal", "player_id": 2, "frame": i} for i in range(2)]
    out, _ = ratings.rate(ev, ps)
    assert out[1]["rating"] <= 7.2 < out[2]["rating"] and out[1]["rating"] > 7
    assert abs(6 + sum(w["points"] for w in ratings.explain(out[1], 2)) - out[1]["raw"]) < .02


def test_a_ball_lying_in_the_net_is_a_goal():
    P = Pitch(FLAT, L, W, G)
    dots = [(1, 28.0, 12.0), (2, 20.0, 12.0), (9, 34.0, 15.0)]
    samples = [(i * 2, dots) for i in range(120)]
    ball = np.full((120, 2), np.nan)
    ball[5:20] = [28.0, 12.3]                       # on player 1's feet, then hidden
    ball[50:70] = [36.8, 12.5]
    go = lambda b: [e for e in events.suggest(samples, b, ~np.isnan(b[:, 0]), {1: True, 2: True, 9: False}, P, 12.5) if e["type"] == "shot"]
    assert [(e["track"], e["outcome"]) for e in go(ball)] == [(1, "goal")]
    ball[50:70] = [36.8, 16.5]                      # past the post
    assert go(ball) == []
