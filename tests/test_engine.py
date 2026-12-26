import numpy as np
import pytest

from app import events, identity, keepers, ratings, xg
from app.pitch import Pitch, landmarks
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
