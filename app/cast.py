"""Who's who before kick-off.

You name everyone on one frozen frame. Here is what makes that work: finding a
moment where everyone can be seen, finding the people in it, learning what this
match's bibs look like from the ones you named, and tying each name to a dot
once the tracking starts.
"""
import json
import threading

import cv2
import numpy as np
from scipy.optimize import linear_sum_assignment

from . import config, db, detect, pipeline, teams
from .pitch import Pitch

GREENS = [(75, 224, 79), (120, 235, 60), (170, 235, 70), (60, 190, 100), (50, 165, 60), (40, 125, 60)]      # RGB, bright day to dim floodlight
TRIES = 18
_lock = threading.Lock()
_real = None


def lab_of(rgb):
    return cv2.cvtColor(np.uint8([[rgb]]), cv2.COLOR_RGB2LAB)[0, 0].astype(float).tolist()


def finder(m):
    """The real one takes a few seconds to open, so it is kept."""
    global _real
    if m["detector"] == "demo":
        return detect.SavedDetector(pipeline.folder(m["id"]) / "detections.npz")
    if _real is None:
        _real = detect.YoloDetector(ball=False)
    return _real


def on_pitch(det, img, n, pitch):
    boxes = det(img, n)[0]
    if not len(boxes):
        return boxes, np.zeros((0, 2))
    feet = pitch.to_metres(np.column_stack([(boxes[:, 0] + boxes[:, 2]) / 2, boxes[:, 3]]))
    ok = pitch.inside(feet)
    return boxes[ok], feet[ok]


def hidden(boxes):
    """How many people are standing behind someone else."""
    n = 0
    for i, a in enumerate(boxes):
        for b in boxes[i + 1:]:
            w, h = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
            if w > 0 and h > 0 and w * h > .2 * min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])):
                n += 1
    return n


def pick_green(img, boxes, extra=(), truth=None):
    """The green that splits these people into two teams best. truth: True or
    False for the ones whose team is known, None for the rest."""
    best = None
    for lab in [lab_of(c) for c in GREENS] + list(extra):
        s = np.array([teams.bib_score(img, b, lab) for b in boxes])
        got = np.array([teams.is_bib(v) for v in s], bool)
        if truth is None:
            fit = -abs(got.sum() - len(boxes) / 2)
        else:
            sides = [np.mean(got[[i for i, t in enumerate(truth) if t is side]] == side) for side in (True, False) if side in truth]
            fit = 10 * float(np.mean(sides))
        clear = float(np.abs(s - .3).clip(0, .3).mean()) if len(s) else 0
        if best is None or fit + clear > best[0]:
            best = (fit + clear, lab, got.tolist())
    return best[1], best[2]


def scan(m, frame=None, around=None, squad=14):
    """Everyone on the pitch at a frame. With no frame, looks for a good one near
    the start, or near kick-off if that is known (around, in seconds)."""
    pitch = Pitch(m["corners"], m["length"], m["width"], m["goal_width"], m["view"])
    cap = cv2.VideoCapture(str(pipeline.video(m["id"])))

    def see(f):
        cap.set(cv2.CAP_PROP_POS_FRAMES, f)
        ok, img = cap.read()
        return (img, *on_pitch(det, img, f, pitch)) if ok else (None, [], [])
    last = max(0, m["frames"] - 1 - config.STEP)
    with _lock:
        try:
            det = finder(m)
            if frame is None:
                a = (around - 45) * config.FPS if around is not None else 0
                a = int(min(max(0, a), last * .9))
                b = min(last, a + 240 * config.FPS)
                tried = []
                for f in np.linspace(a, b, TRIES).astype(int) // config.STEP * config.STEP:
                    _, boxes, _ = see(int(f))
                    n = len(boxes)
                    # everyone in view and nobody hidden. Earlier wins a tie, so less of the game is skipped
                    tried.append((min(n, squad) - .4 * max(0, n - squad) - .5 * hidden(boxes) - 1.5 * (f - a) / (b - a + 1), int(f)))
                frame = max(tried)[1]
            frame = int(min(max(0, frame), last)) // config.STEP * config.STEP
            img, boxes, feet = see(frame)
        finally:
            cap.release()
    if img is None:
        raise ValueError("Couldn't read that moment. Move the video a little and try again.")
    _, bibs = pick_green(img, boxes) if len(boxes) else (None, [])
    return {"frame": frame, "people": [{"box": [round(float(v)) for v in b], "x": round(float(x), 2), "y": round(float(y), 2), "bib": g, "player": None}
                                       for b, (x, y), g in zip(boxes, feet, bibs)]}


def learn(m):
    """This match's bib colour, from the people you named."""
    c, img = m["cast"], pipeline.frame_at(m["id"], m["cast"]["frame"])
    team = {p["id"]: bool(p["bib"]) for p in db.rows("select id, bib from players where match_id=?", m["id"])}
    known = [(p["box"], team[p["player"]]) for p in c["people"] if p["player"] in team and not p.get("added")]
    if img is None or not any(b for _, b in known):
        boxes = [p["box"] for p in c["people"]]
        return pick_green(img, boxes)[0] if img is not None and boxes else lab_of(GREENS[0])
    shirts = [teams.look(img, box)[:3] for box, b in known if b]
    return pick_green(img, [b for b, _ in known], [np.median(shirts, axis=0).tolist(), *shirts], [b for _, b in known])[0]


def tie(samples, people, fps=config.FPS, seconds=1.5):
    """[(track, frame, player)]: which dot each named person turned into. Most are
    there on the first frame. Anyone missed then gets a moment to show up."""
    left = [p for p in people if p.get("player") or p.get("nobody")]
    taken, out = set(), []
    for f, dots, *_ in samples:
        late = (f - samples[0][0]) / fps
        free = [q for q in dots if q[0] not in taken]
        if not left or late > seconds:
            break
        if not free:
            continue
        foot = lambda b: np.array([(b[0] + b[2]) / 2, b[3]], float)
        tall = lambda b: max(12, b[3] - b[1])
        cost = np.array([[np.linalg.norm(foot(p["box"]) - foot(q[1:5])) / tall(p["box"]) for q in free] for p in left])
        got = [(i, j) for i, j in zip(*linear_sum_assignment(cost)) if cost[i, j] < .3 + .5 * late]
        for i, j in got:
            taken.add(free[j][0])
            out.append((free[j][0], f, left[i].get("player")))
        left = [p for i, p in enumerate(left) if i not in {i for i, _ in got}]
    return out


def read(m):
    c = m.get("cast")
    return json.loads(c) if isinstance(c, str) else c
