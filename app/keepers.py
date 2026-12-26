"""Who was in goal, and when.

People take turns, so each team has a list of changes: (frame, player). If
nobody has typed one in, it is worked out from who stays nearest their goal.
"""
from collections import Counter, defaultdict

from .events import direction
from .identity import label_at

WINDOW = 15        # seconds looked at together
SETTLE = 4         # windows in a row (1 minute) before a change is believed
NEAR = 5.5         # metres from the goal line to count as the keeper


def guess(samples, labels, bibs, players, length, fps, step, bibs_attack, switch_frame):
    """bibs: {track: bib}, players: {pid: bib}. Returns [{bib, frame, player_id}]

    If the person nearest the goal has no name, nothing is assumed: the last
    known keeper stays, instead of blaming the nearest defender."""
    gap = defaultdict(lambda: defaultdict(list))
    skip = max(1, round(fps / step))               # one look a second is plenty
    for f, dots, _ in samples[::skip]:
        for q in dots:
            p = label_at(labels, q[0], f)
            bib = players.get(p, bibs.get(q[0]))
            if bib is not None and not (p is None and labels.get(q[0])):      # skip "not a player"
                own = 0 if direction(bib, f, bibs_attack, switch_frame) > 0 else length
                gap[f // (WINDOW * fps)][(bib, p)].append(abs(q[5] - own))
    out = []
    for bib in (True, False):
        picks = []
        for w in sorted(gap):
            c = [(sorted(v)[len(v) // 2], p) for (b, p), v in gap[w].items() if b == bib and len(v) >= 4]
            if c:
                near, p = min(c, key=lambda x: x[0])
                if p is not None and near < NEAR:
                    picks.append((w, p))
        now = None
        for i, (w, p) in enumerate(picks):
            ahead = [q for _, q in picks[i:i + SETTLE]]
            if p != now and len(ahead) == SETTLE and Counter(ahead)[p] >= SETTLE - 1:
                out.append({"bib": bib, "frame": samples[0][0] if now is None else w * WINDOW * fps, "player_id": p})
                now = p
    return out


def at(stints, bib, frame):
    who = None
    for s in stints:
        if s["bib"] == bib and s["frame"] <= frame:
            who = s["player_id"]
    return who


def seconds(stints, end, fps):
    """How long each player spent in goal."""
    out = Counter()
    for bib in (True, False):
        mine = [s for s in stints if s["bib"] == bib]
        for s, nxt in zip(mine, mine[1:] + [{"frame": end}]):
            out[s["player_id"]] += max(0, nxt["frame"] - s["frame"]) / fps
    return out
