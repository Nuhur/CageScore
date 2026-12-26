"""Turns camera pixels into metres on a top-down pitch.

The camera never moves, so a few clicked landmarks give one homography that is
valid for the whole match. Corners are often out of shot, so any four or more
landmarks will do. x runs from goal
to goal and y runs across. From the touchline, y = 0 is the far side. From
behind a goal, x = 0 is the goal nearest the camera and y = 0 is the left.
"""
import cv2
import numpy as np


def landmarks(L, W, G):
    m, a, b = W / 2, W / 2 - G / 2, W / 2 + G / 2
    return {
        "corner_far_left": (0, 0), "corner_far_right": (L, 0),
        "corner_near_left": (0, W), "corner_near_right": (L, W),
        "half_far": (L / 2, 0), "half_near": (L / 2, W), "centre": (L / 2, m),
        "left_post_far": (0, a), "left_post_near": (0, b),
        "right_post_far": (L, a), "right_post_near": (L, b),
    }


def odd_one(marks, *shape):
    """The mark that spoils the fit: the one the rest agree without. None if it isn't clear."""
    ok = []
    for k in marks:
        try:
            ok.append((Pitch({j: v for j, v in marks.items() if j != k}, *shape).error, k))
        except ValueError:
            pass
    ok.sort()
    return ok[0][1] if ok and (len(ok) == 1 or len(marks) > 5 and ok[0][0] < .4 * ok[1][0]) else None


class Pitch:
    def __init__(self, marks, length, width, goal_width, view="side"):
        """marks: {landmark name: [pixel x, pixel y]}
        view: "side" = camera on a touchline, "end" = camera behind the x = 0 goal,
        "corner" = camera in either corner by the x = 0 goal, looking across"""
        self.corner = view == "corner"
        self.depth = 0 if view in ("end", "corner") else 1      # which axis points away from the camera
        self.length, self.width, self.goal_width = float(length), float(width), float(goal_width)
        where = landmarks(self.length, self.width, self.goal_width)
        keys = [k for k in marks if k in where]
        if len(keys) < 4:
            raise ValueError("Mark at least four points on the pitch.")
        px = np.array([marks[k] for k in keys], np.float64)
        m = np.array([where[k] for k in keys], np.float64)
        bad = "Those points don't fit the shape of a pitch. Use points spread over the whole pitch, not all in one line, and check none are mixed up."
        if not self._spread(m):
            raise ValueError(bad)
        # fitted from metres to pixels so a click error counts the same everywhere
        self.Hinv, _ = cv2.findHomography(m, px, 0)
        if self.Hinv is None or abs(np.linalg.det(self.Hinv)) < 1e-9:
            raise ValueError(bad)
        self.H = np.linalg.inv(self.Hinv)
        # every part of the pitch must be in front of the camera, facing up
        box = np.array([[0, 0, 1], [length, 0, 1], [length, width, 1], [0, width, 1]], float)
        w = box @ self.Hinv.T
        if not (np.all(w[:, 2] > 0) or np.all(w[:, 2] < 0)):
            raise ValueError(bad)
        q = self.to_pixels(box[:, :2])
        if np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]) <= 0:   # mirrored
            raise ValueError(bad)
        self.error = float(np.abs(self.to_pixels(m) - px).max())     # worst miss in pixels

    def blur(self, xy):
        """How many metres one pixel is worth, looking away from the camera.
        Tiny up close, large at the far end, so far away positions are fuzzy."""
        xy = np.asarray(xy, float).reshape(-1, 2)
        if self.corner:
            return self._away(xy)[1]
        step = np.zeros(2)
        step[self.depth] = .5
        px = np.linalg.norm(self.to_pixels(xy + step) - self.to_pixels(xy - step), axis=1)
        return 1 / np.maximum(px, .4)

    def _away(self, xy):
        """From a corner, "away from the camera" is a diagonal that changes across
        the pitch: it's the direction in which a metre covers the fewest pixels."""
        a, b = [(self.to_pixels(xy + s) - self.to_pixels(xy - s)) for s in ([.5, 0], [0, .5])]
        _, px, way = np.linalg.svd(np.stack([a, b], -1))
        return way[:, 1], 1 / np.maximum(px[:, 1], .4)

    def noise(self, xy):
        """Likely error of a position in metres, along and across the pitch."""
        if self.corner:
            way, b = self._away(np.asarray(xy, float).reshape(-1, 2))
            return .15 + np.minimum(2 * b, 4)[:, None] * np.abs(way)
        b = self.blur(xy)
        out = np.full((len(b), 2), .15)
        out[:, self.depth] += np.minimum(2 * b, 4)
        return out

    def gaps(self, a, b):
        """Distances between every a and every b, forgiving the part of the
        depth difference that is within a few pixels of error."""
        a, b = np.asarray(a, float).reshape(-1, 2), np.asarray(b, float).reshape(-1, 2)
        if self.corner:
            (wa, ba), (wb, bb) = self._away(a), self._away(b)
            d, slack = a[:, None] - b[None], 2.5 * np.minimum(ba[:, None], bb[None])
            way = np.where((ba[:, None] < bb[None])[..., None], wa[:, None], wb[None])
            deep = np.abs((d * way).sum(-1))
            across = np.sqrt(np.maximum(0, (d ** 2).sum(-1) - deep ** 2))
            return np.hypot(across, np.maximum(0, deep - slack))
        d = np.abs(a[:, None] - b[None])
        slack = 2.5 * np.minimum(self.blur(a)[:, None], self.blur(b)[None])
        d[..., self.depth] = np.maximum(0, d[..., self.depth] - slack)
        return np.hypot(d[..., 0], d[..., 1])

    @staticmethod
    def _spread(m):
        """Some four of the points must have no three in a line."""
        from itertools import combinations
        for four in combinations(m, 4):
            if all(abs(np.cross(np.append(b - a, 0), np.append(c - a, 0))[2]) > 2 for a, b, c in combinations(four, 3)):
                return True
        return False

    @staticmethod
    def _apply(H, pts):
        pts = np.asarray(pts, np.float64).reshape(-1, 1, 2)
        if len(pts) == 0:
            return np.zeros((0, 2))
        return cv2.perspectiveTransform(pts, H).reshape(-1, 2)

    def to_metres(self, pts):
        return self._apply(self.H, pts)

    def to_pixels(self, pts):
        return self._apply(self.Hinv, pts)

    def ball_radius(self, pts):
        """How many pixels a ball's radius (11 cm) covers at each pixel position."""
        xy = self.to_metres(pts)
        step = np.zeros(2)
        step[1 - self.depth] = .11
        return np.linalg.norm(self.to_pixels(xy + step) - np.asarray(pts, float).reshape(-1, 2), axis=1)

    def inside(self, xy, margin=1.5):
        xy = np.asarray(xy).reshape(-1, 2)
        return ((xy[:, 0] > -margin) & (xy[:, 0] < self.length + margin) &
                (xy[:, 1] > -margin) & (xy[:, 1] < self.width + margin))
