"""Keeps the right name on the right dot.

The tracker gives raw tracks. A track ends when a player is hidden for too long
and a new one starts when they reappear. You name people once; this module
carries names over to new tracks when there is only one sensible answer, and
otherwise turns the moment into a question for you.

A name given to a track at frame f counts from f onwards, so a fix never
changes what happened before it.
"""
import math
from bisect import bisect_right, insort

from .tracker import look_gap

REACH = 7.0      # m/s someone can cover while off camera
ASK_FROM = 25    # don't ask about dots seen for less than 2 seconds


def resolve(tracks, names, players, close_calls=(), confirmed=(), fps=25, fuzz=None):
    """tracks: {id: {start, end, first:[x,y], last:[x,y], bib:bool, n}}
    names: [(track, frame, player_id)] given by the user, player_id None = nobody
    players: {pid: bib}
    Returns (labels, questions); labels = {track: [(from_frame, pid)]}
    """
    labels = {t: [] for t in tracks}
    for t, f, p in sorted(names, key=lambda n: n[1]):
        if t in labels:
            # one name per track start: naming near the start covers all of it
            f0 = tracks[t]["start"] if not labels[t] and f - tracks[t]["start"] < 3 * fps else f
            labels[t].append((f0, p))
    if not names:
        return labels, []
    unsure = lambda p: fuzz[min(len(fuzz) - 1, max(0, int(p[0])))] if fuzz else 0
    begin = min(n[1] for n in names)
    questions = []

    # per player: when they were on which dot, in time order, plus a running
    # total of their outfit. Kept up to date so an hour long game stays quick.
    spans = {p: [] for p in players}
    outfit = {p: [[0.0] * 6, 0] for p in players}

    def remember(pid, start, end, t):
        if pid not in spans:
            return
        insort(spans[pid], (start, end, t))
        look, n = tracks[t].get("look"), tracks[t]["n"]
        if look:
            outfit[pid] = [[x + v * n for x, v in zip(outfit[pid][0], look)], outfit[pid][1] + n]

    for t, ls in labels.items():
        for i, (f, p) in enumerate(ls):
            remember(p, f, ls[i + 1][0] if i + 1 < len(ls) else tracks[t]["end"], t)

    for t in sorted(tracks, key=lambda k: tracks[k]["start"]):
        tr = tracks[t]
        if labels[t] or tr["n"] < 6 or tr["end"] < begin:
            continue
        s, free, absent = tr["start"], [], []
        for pid, bib in players.items():
            if bib != tr["bib"]:
                continue
            i = bisect_right(spans[pid], (tr["end"], 0, 0))
            sp = spans[pid][max(0, i - 12):i]
            # already on the pitch as another dot (a short overlap is just a late goodbye)
            if any(min(b, tr["end"]) - max(a, s) > min(8, .5 * (tr["end"] - s)) for a, b, _ in sp):
                continue
            absent.append(pid)
            before = [x for x in sp if x[0] <= s]
            if not before:
                free.append((9.0, pid))          # never seen yet: possible, but nothing points to them
                continue
            _, end, lt = max(before, key=lambda x: x[1])
            dt = max(0, s - end) / fps
            d = max(0, math.dist(tracks[lt]["last"], tr["first"]) - 1.5 * max(unsure(tr["first"]), unsure(tracks[lt]["last"])))
            if d > 1.5 + REACH * dt:
                continue
            total, n = outfit[pid]
            wear = float(look_gap([v / n for v in total], tr["look"])) if n and tr.get("look") else 0
            # far for the time they had, or dressed differently = less likely
            free.append((d / (1 + 1.6 * min(dt, 4)) + 3 * min(wear, 2), pid))
        free.sort()
        if free and free[0][0] < 2.6 and (len(free) == 1 or free[1][0] - free[0][0] > 1.1):
            labels[t].append((s, free[0][1]))
            remember(free[0][1], s, tr["end"], t)
        elif tr["n"] >= ASK_FROM:
            questions.append({"kind": "who", "frame": min(s + 5, tr["end"]), "track": t,
                              # likeliest first, then anyone else not on another dot. With
                              # no bench that is often one name. It is still asked, because
                              # filling it in unasked got more names wrong in testing:
                              # people vanish behind each other for a moment.
                              "options": [pid for _, pid in free] + [p for p in absent if p not in {q for _, q in free}]})

    done = {tuple(c) for c in confirmed}
    for frame, a, b in close_calls:
        pa, pb = label_at(labels, a, frame), label_at(labels, b, frame)
        if pa and pb and pa != pb and (frame, a, b) not in done:
            questions.append({"kind": "swap", "frame": frame, "track": a, "track2": b, "options": [pa, pb]})
    questions.sort(key=lambda q: q["frame"])
    return labels, questions


def label_at(labels, track, frame):
    ls = labels.get(track) or []
    i = bisect_right([f for f, _ in ls], frame) - 1
    return ls[i][1] if i >= 0 else None
