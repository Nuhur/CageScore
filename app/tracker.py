"""Follows players from frame to frame on the top-down pitch.

Each track is a Kalman filter: it predicts where its player should be next and
how sure it is. Detections are matched to predictions with the Hungarian
algorithm. The filter is told how fuzzy each position is, which matters a lot
behind a goal: one pixel at the far end can be most of a metre. Clothes count
too, and a bib is never matched to a non-bib.
"""
import numpy as np
from scipy.optimize import linear_sum_assignment

MAX_SPEED = 9.0


def iou(a, b):
    ix = min(a[2], b[2]) - max(a[0], b[0])
    iy = min(a[3], b[3]) - max(a[1], b[1])
    if ix <= 0 or iy <= 0:
        return 0.0
    i = ix * iy
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i)


def look_gap(a, b):
    """How different two outfits are. About 1 = clearly different."""
    d = np.asarray(a, float) - np.asarray(b, float)
    d[..., 0] *= .5            # brightness changes with shade, so it counts less
    d[..., 3] *= .5
    return np.sqrt((d[..., :3] ** 2).sum(-1) + .5 * (d[..., 3:] ** 2).sum(-1)) / 30


class Track:
    ACCEL = 5.0                # m/s2, how sharply people change direction

    def __init__(self, tid, t, xy, box, score, look, noise):
        self.id, self.t, self.box = tid, t, box
        self.xy, self.v = np.array(xy, float), np.zeros(2)
        # variance of position, position/speed and speed, one per axis
        self.pp, self.pv, self.vv = noise ** 2, np.zeros(2), np.full(2, 9.0)
        self.score, self.hits, self.start = score, 1, t
        self.look = np.array(look, float)

    def ahead(self, t):
        """Where they should be at time t, and the variance of that guess."""
        dt = t - self.t
        q = self.ACCEL ** 2
        pp = self.pp + 2 * dt * self.pv + dt ** 2 * self.vv + q * min(dt, 1.0) ** 3 * dt / 4
        return self.xy + self.v * min(dt, .8), pp

    def predict(self, t):
        return self.ahead(t)[0]

    def update(self, t, xy, box, score, look, noise):
        dt = max(t - self.t, 1e-3)
        q = self.ACCEL ** 2
        x, pp = self.ahead(t)
        pv = self.pv + dt * self.vv + q * dt ** 3 / 2
        vv = np.minimum(self.vv + q * dt ** 2, 25)
        s = pp + noise ** 2
        k, kv = pp / s, pv / s
        miss = np.asarray(xy, float) - x
        self.xy, self.v = x + k * miss, np.clip(self.v + kv * miss, -MAX_SPEED, MAX_SPEED)
        self.pp, self.pv, self.vv = (1 - k) * pp, (1 - k) * pv, np.maximum(vv - kv * pv, .05)
        self.box, self.t = box, t
        self.score = .9 * self.score + .1 * score
        self.look = .93 * self.look + .07 * np.asarray(look)
        self.hits += 1


class Tracker:
    def __init__(self, max_gap=2.4, noise=None):
        """noise(xys) gives the error in metres along and across the pitch."""
        self.noise = noise or (lambda xys: np.full((len(xys), 2), .2))
        self.tracks, self.next_id, self.max_gap = [], 1, max_gap
        self.close_calls = []          # (t, id_a, id_b): same team, overlapped
        self._touching = {}

    def step(self, t, xys, boxes, scores, looks=None):
        """Returns one track id per detection."""
        looks = np.zeros((len(xys), 6)) if looks is None else np.asarray(looks, float)
        self.tracks = [k for k in self.tracks
                       if t - k.t <= (self.max_gap if k.hits > 6 else .4)]
        ids = [None] * len(xys)
        noise = self.noise(np.asarray(xys, float)) if len(xys) else None
        if self.tracks and len(xys):
            X = np.asarray(xys, float)
            cost = np.full((len(self.tracks), len(X)), 1e6)
            for r, k in enumerate(self.tracks):
                at, var = k.ahead(t)
                gap = X - at
                m2 = (gap ** 2 / (var + noise ** 2)).sum(1)
                look = look_gap(k.look[None], looks)
                team = np.abs(k.score - np.asarray(scores))
                reach = 1.2 + MAX_SPEED * (t - k.t) + 3 * noise.max(1)
                ok = (m2 < 14) & (team < .55) & (np.hypot(*gap.T) < reach)
                cost[r, ok] = (m2 + 3 * np.log(1 + var.sum()) + 5 * np.minimum(look, 2) + 3 * team)[ok]
            for r, c in zip(*linear_sum_assignment(cost)):
                if cost[r, c] < 1e5:
                    self.tracks[r].update(t, xys[c], boxes[c], scores[c], looks[c], noise[c])
                    ids[c] = self.tracks[r].id
        for i, tid in enumerate(ids):
            if tid is None:
                k = Track(self.next_id, t, xys[i], boxes[i], scores[i], looks[i], noise[i])
                self.next_id += 1
                self.tracks.append(k)
                ids[i] = k.id
        self._watch_close_calls(t)
        return ids

    def where(self, tid):
        """Smoothed position, steadier than the raw one."""
        return next(k.xy for k in self.tracks if k.id == tid)

    def _watch_close_calls(self, t):
        """Two team mates overlapping on screen is when numbers get swapped."""
        live = [k for k in self.tracks if k.hits > 8 and t - k.t < .7]
        for i, a in enumerate(live):
            for b in live[i + 1:]:
                if (a.score > .3) != (b.score > .3) or look_gap(a.look, b.look) > .8:
                    continue           # clothes tell them apart anyway
                key = (a.id, b.id)
                lost = a.t < t or b.t < t
                near = np.linalg.norm(a.predict(t) - b.predict(t)) < 1.6
                if iou(a.box, b.box) > .3 or (lost and near):
                    self._touching[key] = t
        for key, last in list(self._touching.items()):
            if t - last > .8:
                del self._touching[key]
                self.close_calls.append((t, *key))


class BallTracker:
    """Keeps every spot that might be the ball, then finds the best path through
    the whole match. A lone bright spot can't beat a run of spots that move the
    way a ball does, and anything that sits still for ages is not the match ball.
    """
    GAP = 2.0          # seconds the ball can be out of sight and still be one path
    START = 2.4        # what a new path costs, so stray spots aren't worth it
    KEEP = 6           # spots remembered per frame
    SURE = 4.2         # how much a confident spot is worth
    JUMP = .37         # what speed costs
    LOST = .27         # what each second out of sight costs

    def __init__(self, max_speed=36, noise=None):
        self.max_speed, self.noise = max_speed, noise or (lambda xy: np.full((len(xy), 2), .2))
        self.seen, self._points = [], None

    def add(self, i, t, xys, confs):
        xys, confs = np.asarray(xys, float).reshape(-1, 2), np.asarray(confs, float).reshape(-1)
        if len(xys):
            k = np.argsort(-confs)[:self.KEEP]
            self.seen.append((i, t, xys[k], confs[k], self.noise(xys[k]).max(1)))
            self._points = None

    def _still(self):
        """How much of the match something was found in the same half metre."""
        from collections import Counter
        cell = lambda xy: [tuple(c) for c in np.round(xy * 2).astype(int)]
        count = Counter(c for _, _, xy, _, _ in self.seen for c in set(cell(xy)))
        n = max(len(self.seen), 1)
        return [np.array([count[c] / n if count[c] > 40 else 0 for c in cell(xy)]) for _, _, xy, _, _ in self.seen]

    @property
    def points(self):
        if self._points is None:
            self._points = self._solve()
        return self._points

    def _solve(self):
        best, back = [], []
        for k, ((i, t, xy, c, fuzz), still) in enumerate(zip(self.seen, self._still())):
            worth = self.SURE * (c - np.minimum(still * 9, 1.15))
            top, frm = np.full(len(xy), -self.START), [None] * len(xy)
            for j in range(k - 1, -1, -1):
                _, t0, xy0, _, fuzz0 = self.seen[j]
                dt = t - t0
                if dt > self.GAP:
                    break
                d = np.maximum(0, np.hypot(*(xy[:, None] - xy0[None]).transpose(2, 0, 1)) - 1.2 * (fuzz[:, None] + fuzz0[None]))
                v = best[j][None] - self.JUMP * d / (.3 + dt) - self.LOST * max(0, dt - .09)
                v[d > self.max_speed * dt + .5] = -1e9
                m = v.argmax(1)
                for a in np.nonzero(v[np.arange(len(m)), m] > top)[0]:
                    top[a], frm[a] = v[a, m[a]], (j, int(m[a]))
            best.append(top + worth)
            back.append(frm)
        # take whole paths, best ending first, never two at the same moment
        out, busy, used = {}, np.zeros(len(self.seen), bool), set()
        for k, a in sorted(((k, a) for k in range(len(best)) for a in range(len(best[k])) if best[k][a] > 0), key=lambda e: -best[e[0]][e[1]]):
            path, at = [], (k, a)
            while at is not None and at not in used and not busy[at[0]]:
                path.append(at)
                at = back[at[0]][at[1]]
            if len(path) < 3 or (at is not None and len(path) < 6):
                continue
            lo, hi = path[-1][0], path[0][0]
            if busy[lo:hi + 1].any():
                continue
            busy[lo:hi + 1] = True
            used.update(path)
            for p, q in path:
                out[p] = q
        return [(self.seen[p][0], self.seen[p][1], self.seen[p][2][q]) for p, q in sorted(out.items())]

    def filled(self, n, max_gap):
        """Array n x 2 of ball positions, NaN where it is truly unknown."""
        out = np.full((n, 2), np.nan)
        for i, _, xy in self.points:
            out[i] = xy
        for a, b in zip(self.points, self.points[1:]):
            if 1 < b[0] - a[0] <= max_gap:
                for k in range(a[0] + 1, b[0]):
                    out[k] = a[2] + (b[2] - a[2]) * (k - a[0]) / (b[0] - a[0])
        return out
