"""Reads the top-down dots and suggests what happened.

Step 1: work out who is on the ball in every sample.
Step 2: turn that into spells (player A had it, then player B had it).
Step 3: the change from one spell to the next is a pass, interception, tackle
        or shot. Dribbles are looked for inside a spell.
Anything can be put right by hand afterwards.
"""
import numpy as np

CONTROL = 1.35        # metres: closer than this counts as on the ball
SHOT_SPEED = 7.5      # m/s


def direction(bib, frame, bibs_attack, switch_frame):
    """+1 if this team is attacking towards x = length."""
    d = 1 if bibs_attack == "right" else -1
    if switch_frame and frame >= switch_frame:
        d = -d
    return d if bib else -d


def spells(samples, ball, bibs, rate, pitch):
    """[track, first sample, last sample, samples on the ball]"""
    raw, cur = [], None
    for (_, dots), b in zip(samples, ball):
        best = None
        if not np.isnan(b[0]) and dots:
            g = pitch.gaps([q[1:] for q in dots], [b])[:, 0]
            d = {q[0]: float(v) for q, v in zip(dots, g)}
            t = min(d, key=d.get)
            if d[t] < CONTROL:
                # whoever had it keeps it unless someone else is clearly closer
                best = cur if cur in d and d[cur] < CONTROL and d[cur] - d[t] < .45 else t
                cur = best
        raw.append(best)
    out = []
    for i, t in enumerate(raw):
        if t is None:
            continue
        if out and out[-1][0] == t and i - out[-1][2] <= .5 * rate:
            out[-1][2] = i
            out[-1][3] += 1
        else:
            out.append([t, i, i, 1])
    out = [s for s in out if s[3] >= 2]

    # A, then an opponent close by for a moment, then A again: A never lost it
    changed = True
    while changed:
        changed = False
        for k in range(len(out) - 1):
            a, z = out[k], out[k + 1]
            if a[0] == z[0] and z[1] - a[2] <= .8 * rate:
                out[k:k + 2] = [[a[0], a[1], z[2], a[3] + z[3]]]
                changed = True
                break
            if k + 2 < len(out):
                y = out[k + 2]
                if a[0] == y[0] and bibs[z[0]] != bibs[a[0]] and y[1] - a[2] < 1.3 * rate:
                    out[k:k + 3] = [[a[0], a[1], y[2], a[3] + y[3]]]
                    changed = True
                    break
    return out


def suggest(samples, ball, seen, bibs, pitch, rate, bibs_attack="right", switch_frame=None):
    """samples: [(frame, [(track, x, y)])], ball: n x 2 metres, seen: n bools
    (really detected, not filled in), bibs: {track: bool}, rate: samples per second."""
    S = spells(samples, ball, bibs, rate, pitch)
    pos = [{t: (x, y) for t, x, y in dots} for _, dots in samples]
    L, W, G = pitch.length, pitch.width, pitch.goal_width
    ev = []

    def add(kind, i, track, track2=None, outcome="good", base=.8, i1=None):
        lo, hi = max(0, i - 3), min(len(seen), (i1 or i) + 4)
        q = float(np.mean(seen[lo:hi])) if hi > lo else 0
        x, y = pos[i].get(track, ball[i])
        ev.append({"type": kind, "frame": samples[i][0], "track": track, "track2": track2, "outcome": outcome,
                   "x": float(x), "y": float(y), "conf": round(base * (.4 + .6 * q), 2)})

    def shot_from(k):
        t, i0, i1, _ = S[k]
        s = direction(bibs[t], samples[i1][0], bibs_attack, switch_frame)
        gx = L if s > 0 else 0
        nxt = S[k + 1] if k + 1 < len(S) else None
        stop = min(len(ball) - 1, i1 + int(1.8 * rate), nxt[1] if nxt else 10 ** 9)
        a = ball[i1]
        if stop - i1 < 2 or np.isnan(a[0]) or abs(gx - a[0]) > .6 * L:
            return None
        j = min(stop, i1 + 4)
        b = ball[j]
        if np.isnan(b[0]):
            return None
        v = (b - a) * rate / (j - i1)
        if v[0] * s < .5 * SHOT_SPEED or np.hypot(*v) < SHOT_SPEED:
            return None
        y_line = a[1] + v[1] * (gx - a[0]) / v[0]
        if abs(y_line - W / 2) > G / 2 + 1.8:
            return None
        soon = nxt if nxt and nxt[1] - i1 < 1.8 * rate else None
        return finish(i1, gx, s, bibs[t], soon)

    def finish(i, gx, s, side, nxt):
        """The ball is flying at goal from sample i. What came of it?"""
        path = ball[i:min(len(ball), i + int(1.8 * rate))]
        path = path[~np.isnan(path[:, 0])]
        over = path[(path[:, 0] - gx) * s > -.15]
        if len(over):
            return ("goal" if abs(over[0][1] - W / 2) < G / 2 + .3 else "off"), None
        close = float(np.abs(path[:, 0] - gx).min())
        if nxt:
            if bibs[nxt[0]] == side:
                return None if close > 4 else ("off", None)
            nx = pos[nxt[1]].get(nxt[0], (gx, 0))[0]
            if close > 7 and abs(nx - gx) > 6:
                return None                       # cut out well before the goal
            return "saved", nxt[0] if abs(nx - gx) < 6 else None
        return "off", None

    last_pass = None
    for k, (t, i0, i1, n) in enumerate(S):
        shot = shot_from(k)
        if shot:
            o, saver = shot
            helper = None
            if o == "goal" and last_pass and last_pass[1] == t and (i1 - last_pass[2]) / rate < 8:
                helper = last_pass[0]
            add("shot", i1, t, saver if o == "saved" else helper, o, .85)
            last_pass = None
        elif k + 1 < len(S):
            u, j0, j1, m = S[k + 1]
            if (j0 - i1) / rate < 4 and u != t:
                gone = float(np.hypot(*(ball[j0] - ball[i1])))
                if bibs[u] == bibs[t]:
                    if gone > 2:
                        add("pass", i1, t, u, "good", .95, j0)
                        last_pass = (t, u, j0)
                elif gone > 3 and m >= 3:
                    add("interception", j0, u, t, "good", .75)
                    last_pass = None
                elif n >= 4 and m >= 5:
                    add("tackle", j0, u, t, "good", .55)
                    last_pass = None
        # dribbles: a defender goes from in front to behind while they keep it
        hit = -99
        for i in range(i0, i1):
            if i - hit < 1.2 * rate or t not in pos[i]:
                continue
            s = direction(bibs[t], samples[i][0], bibs_attack, switch_frame)
            x, y = pos[i][t]
            for o, (ox, oy) in pos[i].items():
                if bibs.get(o) == bibs[t] or not .2 < (ox - x) * s < 1.9 or abs(oy - y) > 1.5:
                    continue
                j = min(i1, i + int(1.3 * rate))
                if t in pos[j] and o in pos[j] and (pos[j][o][0] - pos[j][t][0]) * s < -.6:
                    add("dribble", i, t, o, "good", .55)
                    hit = i
                    break
    # Shots where nobody was clearly on the ball first, usually because it was
    # hidden. If the ball is seen flying at goal, guess the nearest attacker.
    for i in range(len(ball) - 4):
        if not seen[i] or any(e["type"] == "shot" and abs(e["frame"] - samples[i][0]) < 60 for e in ev):
            continue
        later = [j for j in range(i + 2, min(len(ball), i + 6)) if seen[j]]
        if not later:
            continue
        j = later[-1]
        v = (ball[j] - ball[i]) * rate / (j - i)
        s = 1 if v[0] > 0 else -1
        gx = L if s > 0 else 0
        far = abs(gx - ball[i][0])
        # further from the camera the speed is less certain, so ask for more of it
        need = SHOT_SPEED + float(pitch.noise([ball[i]]).max()) * 1.5
        if far > .45 * L or not need < abs(v[0]) < 40 or far < 1:
            continue
        if abs(ball[i][1] + v[1] * (gx - ball[i][0]) / v[0] - W / 2) > G / 2 + 1.2:
            continue
        side = direction(True, samples[i][0], bibs_attack, switch_frame) == s
        near = [(float(np.hypot(x - ball[i][0], y - ball[i][1])), t) for t, (x, y) in pos[i].items()
                if bibs[t] == side and (x - ball[i][0]) * s < 1.5]
        if not near or min(near)[0] > 9:
            continue
        nxt = next((q for q in S if i < q[1] < i + 1.8 * rate), None)
        end = finish(i, gx, s, side, nxt)
        if end:
            add("shot", i, min(near)[1], end[1], end[0], .5)
    # A ball lying in the net is a goal, even if the shot itself was hidden
    def in_net(i):
        x, y = ball[i]
        return seen[i] and abs(y - W / 2) < G / 2 + .3 and (L + .25 < x < L + 2.4 or -2.4 < x < -.25)
    last = -10 ** 9
    for i in range(len(ball)):
        if (i - last) / rate < 8 or not in_net(i):
            continue
        soon = [j for j in range(i, min(len(ball), i + int(2.5 * rate))) if in_net(j) and (ball[j][0] > 0) == (ball[i][0] > 0)]
        if len(soon) < 3:
            continue
        last, s = i, 1 if ball[i][0] > 0 else -1
        side = direction(True, samples[i][0], bibs_attack, switch_frame) == s
        near = [e for e in ev if e["type"] == "shot" and -1 < (samples[i][0] - e["frame"]) / (samples[1][0] - samples[0][0]) / rate < 4 and bibs[e["track"]] == side]
        if near:
            if near[-1]["outcome"] != "goal":
                near[-1].update(outcome="goal", track2=None)
            continue
        had = next((q for q in reversed(S) if q[1] <= i and (i - q[2]) / rate < 5 and bibs[q[0]] == side), None)
        if had:
            at, who = min(i, had[2]), had[0]
        else:                                     # nobody seen on it, so the attacker nearest that goal is the best guess
            at = max(0, i - int(rate))
            near = [(float(np.hypot(x - (L if s > 0 else 0), y - W / 2)), t) for t, (x, y) in pos[at].items() if bibs[t] == side]
            if not near:
                continue
            who = min(near)[1]
        helper = next((e["track"] for e in reversed(ev) if e["type"] == "pass" and e["track2"] == who and 0 <= samples[at][0] - e["frame"] < 8 * rate * (samples[1][0] - samples[0][0])), None)
        add("shot", at, who, helper, "goal", .6)
    return sorted(ev, key=lambda e: e["frame"])
