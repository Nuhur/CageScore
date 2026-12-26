"""Highlights: the awards everyone argues about, and which moments make the video."""

many = lambda n, one, more=None: f"{n} {one if n == 1 else more or one + 's'}"


def awards(players):
    """players: rated ones, best first. Returns [{title, player_id, line, kind}],
    good ones first. Each only shows up if someone really earned it, and nobody
    gets more than two."""
    if not players:
        return []
    out, had = [], {}

    def give(kind, title, score, least, line):
        for p in sorted(players, key=lambda p: (-score(p), -p["raw"])):
            if score(p) < least:
                return
            if had.get(p["id"], 0) < 2:
                had[p["id"]] = had.get(p["id"], 0) + 1
                out.append({"kind": kind, "title": title, "player_id": p["id"], "line": line(p)})
                return

    best, worst = players[0], players[-1]
    if best["raw"] > 6:
        give("good", "Player of the match", lambda p: p is best, 1, lambda p: f"Rated {p['rating']:.1f}")
    give("good", "Clinical", lambda p: p["goal"] - p["xg"] if p["goal"] > 1 else 0, .8,
         lambda p: f"{many(p['goal'], 'goal')} from {p['xg']:.1f} xG")
    give("good", "Playmaker", lambda p: p["assist"], 2, lambda p: many(p["assist"], "assist"))
    give("good", "Brick wall", lambda p: p["tackle"] + p["interception"], 3,
         lambda p: f"Won the ball {many(p['tackle'] + p['interception'], 'time')}")
    give("good", "Skill merchant", lambda p: p["dribble"], 3, lambda p: many(p["dribble"], "dribble"))
    give("good", "Safe hands", lambda p: p["save"], 2, lambda p: many(p["save"], "save"))
    give("bad", "Should have scored", lambda p: p["xg"] - p["goal"] if p["shots"] > 1 else 0, .6,
         lambda p: f"{many(p['goal'], 'goal') if p['goal'] else 'No goals'} from {p['xg']:.1f} xG")
    give("bad", "Gave it away", lambda p: p["bad_pass"] + p["lost_ball"], 4,
         lambda p: f"Lost it {many(p['bad_pass'] + p['lost_ball'], 'time')}")
    give("bad", "Open door", lambda p: p["conceded"] - p["save"], 3, lambda p: f"{p['conceded']} let in while in goal")
    if worst["raw"] < 5.5:
        give("bad", "Had a shocker", lambda p: p is worst, 1, lambda p: f"Rated {p['rating']:.1f}")
    return out


def reel(events, fps, before=6, after=4, most=20):
    """Start and end times in seconds of the moments worth watching again: every
    goal, then the best chances up to `most`. Overlapping ones become one clip."""
    goal = lambda e: e["type"] == "own_goal" or e["outcome"] == "goal"
    shots = [e for e in events if e["type"] in ("shot", "own_goal") and e["frame"] >= 0]
    rest = sorted((e for e in shots if not goal(e) and (e["outcome"] == "saved" or (e.get("xg") or 0) >= .2)), key=lambda e: -(e.get("xg") or 0))
    goals = [e for e in shots if goal(e)]
    out = []
    for e in sorted(goals + rest[:max(0, most - len(goals))], key=lambda e: e["frame"]):
        a, b = max(0, e["frame"] / fps - before), e["frame"] / fps + after
        if out and a <= out[-1][1]:
            out[-1][1] = b
        else:
            out.append([a, b])
    return out
