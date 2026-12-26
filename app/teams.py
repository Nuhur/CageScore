"""Bibs or no bibs?

The no-bibs team can be wearing anything, so instead of looking for two kits we
only look for one colour: the bib you clicked on during setup.
"""
import cv2
import numpy as np


def patch_lab(frame, x, y, r=4):
    h, w = frame.shape[:2]
    x, y = int(np.clip(x, 0, w - 1)), int(np.clip(y, 0, h - 1))
    p = frame[max(0, y - r):y + r + 1, max(0, x - r):x + r + 1]
    lab = cv2.cvtColor(p, cv2.COLOR_BGR2LAB).reshape(-1, 3)
    return np.median(lab, axis=0).tolist()


def bib_score(frame, box, bib_lab):
    """Share of the torso that matches the bib colour, 0 to 1."""
    x1, y1, x2, y2 = box
    w, h = x2 - x1, y2 - y1
    a = frame[int(max(0, y1 + .18 * h)):int(y1 + .52 * h), int(max(0, x1 + .2 * w)):int(x2 - .2 * w)]
    if a.size == 0:
        return 0.0
    d = cv2.cvtColor(a, cv2.COLOR_BGR2LAB).astype(np.float32) - np.array(bib_lab, np.float32)
    # brightness counts for less than colour, so shade and floodlights matter less
    dist = np.sqrt((.35 * d[..., 0]) ** 2 + d[..., 1] ** 2 + d[..., 2] ** 2)
    return float((dist < 24).mean())


def is_bib(score):
    return score > 0.3


def look(frame, box):
    """Average colour of the top and of the legs: six numbers per person."""
    x1, y1, x2, y2 = box
    w, h, out = x2 - x1, y2 - y1, []
    for a, b in ((.18, .5), (.55, .85)):
        c = frame[int(max(0, y1 + a * h)):int(y1 + b * h) + 1, int(max(0, x1 + .28 * w)):int(x2 - .28 * w) + 1]
        out += np.median(cv2.cvtColor(c, cv2.COLOR_BGR2LAB).reshape(-1, 3), axis=0).tolist() if c.size else [128.0] * 3
    return out
