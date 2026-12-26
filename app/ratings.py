"""Player ratings: everyone starts on 6.0 and moves with what they do."""

import math

START, LOW, HIGH = 6.0, 3.0, 10.0

POINTS = {
    "goal": 1.0, "assist": 0.7, "on_target": 0.2, "dribble": 0.2, "tackle": 0.2,
    "interception": 0.2, "save": 0.3, "pass": 0.02, "bad_pass": -0.05,
    "lost_ball": -0.1, "missed": -0.3, "error": -0.7, "own_goal": -0.7, "conceded": -0.2,
}
SITTER = .35         # xG from which not scoring costs you
VERSION = 3          # goes up when the points change, so saved season ratings get worked out again
STATS = list(POINTS) + ["shots"]
# These add up fast over an hour and some get counted wrong, so together they can
# only ever move a rating by about this much. Goals, assists and saves decide it.
SMALL = ("dribble", "tackle", "interception", "pass", "bad_pass", "lost_ball")
MOST = 1.2


def small_scale(st):
    total = sum(st[k] * POINTS[k] for k in SMALL)
    return MOST * math.tanh(total / MOST) / total if abs(total) > 1e-9 else 1.0


def goal_scale(total_goals):
    """Up to 6 goals count in full, then each is worth less so a 9-8 game
    doesn't hand everyone a 10."""
    return 1.0 if total_goals <= 6 else (6 / total_goals) ** 0.5


def rate(events, players, keeper_at=lambda bib, frame: None):
    """events: confirmed ones with type, outcome, player_id, player2_id, xg.
    players: [{id, bib}]
    keeper_at(bib, frame): who was in goal, so only they answer for that goal."""
    s = {p["id"]: {**{k: 0 for k in STATS}, "xg": 0.0} for p in players}
    bib = {p["id"]: p["bib"] for p in players}
    score = {True: 0, False: 0}

    def add(pid, key):
        if pid in s:
            s[pid][key] += 1

    for e in events:
        a, b, t, o = e["player_id"], e.get("player2_id"), e["type"], e.get("outcome")
        if t == "shot":
            add(a, "shots")
            if a in s:
                s[a]["xg"] += e.get("xg") or 0
            if o == "goal":
                add(a, "goal")
                add(b, "assist")
                side = bib.get(a, e.get("bib"))          # nobody named yet still counts for the team
                if side is not None:
                    score[side] += 1
                    add(keeper_at(not side, e["frame"]), "conceded")
            else:
                if o == "saved":
                    add(a, "on_target")
                    add(b, "save")
                if (e.get("xg") or 0) >= SITTER:
                    add(a, "missed")
        elif t == "own_goal":
            add(a, "own_goal")
            if a in bib:
                score[not bib[a]] += 1
                add(keeper_at(bib[a], e["frame"]), "conceded")
        elif t == "pass":
            add(a, "pass" if o == "good" else "bad_pass")
        elif t == "dribble":
            add(a, "dribble" if o == "good" else "lost_ball")
        elif t == "tackle":
            add(a, "tackle")
            add(b, "lost_ball")
        elif t == "interception":
            add(a, "interception")
            add(b, "bad_pass")
        elif t == "error":
            add(a, "error")

    scale = goal_scale(sum(score.values()))
    out = {}
    for pid, st in s.items():
        small = small_scale(st)
        r = START + sum(st[k] * v * (scale if k in ("goal", "assist", "conceded") else small if k in SMALL else 1)
                        for k, v in POINTS.items())
        out[pid] = {**st, "xg": round(st["xg"], 2), "rating": round(min(HIGH, max(LOW, r)), 1), "raw": r}
    return out, {"bibs": score[True], "others": score[False]}


WORDS = {"goal": "Goals", "assist": "Assists", "on_target": "Shots saved", "dribble": "Dribbles", "tackle": "Tackles",
         "interception": "Interceptions", "save": "Saves", "pass": "Passes", "bad_pass": "Misplaced passes",
         "lost_ball": "Lost the ball", "missed": "Big chances missed", "error": "Mistakes", "own_goal": "Own goals", "conceded": "Conceded in goal"}


def explain(st, total_goals):
    """Why a rating is what it is: [{name, count, points}], biggest first."""
    scale, small = goal_scale(total_goals), small_scale(st)
    out = [{"name": WORDS[k], "count": st[k], "points": round(st[k] * v * (scale if k in ("goal", "assist", "conceded") else small if k in SMALL else 1), 2)}
           for k, v in POINTS.items() if st[k]]
    return sorted(out, key=lambda p: -abs(p["points"]))
