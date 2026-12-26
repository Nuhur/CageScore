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
    """Share of the torso that matches the bib colour, 0 to 1, ignoring any grass
    showing around them. Brightness counts for less than colour, so shade and
    floodlights matter less."""
    x1, y1, x2, y2 = box
    w, h = x2 - x1, y2 - y1
    a = frame[int(max(0, y1 + .18 * h)):int(y1 + .52 * h), int(max(0, x1 + .2 * w)):int(x2 - .2 * w)]
    if a.size == 0:
        return 0.0
    lab = cv2.cvtColor(a, cv2.COLOR_BGR2LAB).astype(np.float32)
    far = lambda c: np.sqrt(((lab - np.array(c, np.float32)) ** 2 * [.35 ** 2, 1, 1]).sum(-1))
    match = far(bib_lab) < 24
    # the ground either side of their feet: a green bib has to look more like the bib than the grass
    top, end, gap = int(y1 + .8 * h), int(y2 + .1 * h) + 1, int(.5 * w) + 2
    ground = [g.reshape(-1, 3) for g in (frame[top:end, max(0, int(x1) - gap):max(0, int(x1))], frame[top:end, int(x2):int(x2) + gap]) if g.size]
    if ground:
        grass = np.median(cv2.cvtColor(np.concatenate(ground)[None], cv2.COLOR_BGR2LAB)[0], axis=0)
        ground = (far(grass) < far(bib_lab)) & (far(grass) < 14)
        match &= far(bib_lab) < far(grass)
        if (~ground).mean() > .1:
            return float(match.sum() / (~ground).sum())
    return float(match.mean())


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
