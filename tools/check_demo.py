"""Runs the demo video through the real pipeline and scores it against the truth.

    python tools/make_demo.py && python tools/check_demo.py
"""
import collections
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ["CAGESCORE_DATA"] = tempfile.mkdtemp()
import numpy as np
from app import db, identity, main, pipeline, teams


def build(demo=ROOT / "demo", detector="demo"):
    truth = json.load(open(demo / "truth.json"))
    mid = db.insert("matches", name="Demo match", played="2026-12-26", length=truth["length"], width=truth["width"],
                    goal_width=truth["goal_width"], view=truth["view"], corners=truth["marks"], detector=detector)
    shutil.copy(demo / "demo.mp4", pipeline.folder(mid) / "upload")
    if detector == "demo":
        shutil.copy(demo / "detections.npz", pipeline.folder(mid))
    pipeline.convert(mid)
    db.update("matches", mid, bib_lab=teams.patch_lab(pipeline.frame_at(mid, 0), *truth["bib_click"], 2))
    pipeline.analyse(mid)
    return mid, truth


def truth_at(truth, f, xy):
    d = np.linalg.norm(np.array(truth["positions"][min(f, len(truth["positions"]) - 1)][:-1]) - xy, axis=1)
    return int(d.argmin()) if d.min() < 1.3 + .07 * xy[0] else None


def name_start(mid, truth):
    ids, n = [], len(truth["names"])
    for i, name in enumerate(truth["names"]):
        ids.append(db.insert("players", match_id=mid, name=name, number=i + 1, bib=int(i < n // 2)))
    d = pipeline.load(mid)
    f, dots, _ = d["samples"][15]
    for q in dots:
        w = truth_at(truth, f, q[5:7])
        if w is not None:
            main.name_track(mid, {"track": q[0], "frame": f, "player_id": ids[w]})
    return ids


def accuracy(mid, truth, ids):
    d, s = pipeline.load(mid), main.state(mid)
    c = collections.Counter()
    for f, dots, _ in d["samples"][15:]:
        for q in dots:
            w = truth_at(truth, f, q[5:7])
            p = identity.label_at(s["labels"], q[0], f)
            c["none" if p is None else "right" if w is not None and ids[w] == p else "wrong"] += 1
    n = sum(c.values())
    return {k: round(v / n, 3) for k, v in c.items()}, len(s["questions"]), s


def answer(mid, truth, ids, needed=False):
    """Plays the person: answers each question correctly, in order."""
    n = 0
    while n < 400:
        s = main.state(mid)
        left = [q for q in s["questions"] if q["needed"] or not needed]
        if not left:
            return n
        q, d = left[0], pipeline.load(mid)
        pos = {t: [] for t in (q["track"], q.get("track2"))}
        for f, dots, _ in d["samples"]:
            if q["frame"] <= f <= q["frame"] + 12:
                for k in dots:
                    if k[0] in pos:
                        w = truth_at(truth, f, k[5:7])
                        if w is not None:
                            pos[k[0]].append(w)
        who = lambda t: ids[collections.Counter(pos[t]).most_common(1)[0][0]] if pos.get(t) else None
        if q["kind"] == "who":
            main.name_track(mid, {"track": q["track"], "frame": q["frame"], "player_id": who(q["track"])})
        else:
            pa = identity.label_at(s["labels"], q["track"], q["frame"])
            real = who(q["track"])
            main.close_call_ok(mid, {"a": q["track"], "b": q["track2"], "frame": q["frame"],
                                     "swap": real is not None and real != pa and real in q["options"]})
        n += 1
    return n


def score_events(s, truth, ids):
    out, used = {}, set()
    for kind in ("shot", "pass", "dribble", "tackle", "interception"):
        T = [e for e in truth["events"] if e["type"] == kind]
        F = [e for e in s["events"] if e["type"] == kind]
        hit = who = res = 0
        used = set()
        for t in T:
            near = [e for e in F if e["id"] not in used and abs(e["frame"] - t["frame"]) < 40]
            if near:
                e = min(near, key=lambda e: abs(e["frame"] - t["frame"]))
                used.add(e["id"])
                hit += 1
                who += e["player_id"] == ids[t["player"]]
                res += e["outcome"] == t["outcome"]
        out[kind] = f"{hit}/{len(T)} found, {len(F) - hit} false, right player {who}/{hit}, right result {res}/{hit}"
    return out


if __name__ == "__main__":
    mid, truth = build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "demo")
    ids = name_start(mid, truth)
    acc, q, s = accuracy(mid, truth, ids)
    print("named once at the start:", acc, "questions:", q, "tracks:", len(s["bibs"]))
    n = answer(mid, truth, ids, True)
    print(f"after the {n} checks that matter for ratings:", accuracy(mid, truth, ids)[0])
    for k, v in score_events(main.state(mid), truth, ids).items():
        print(f"  {k}: {v}")
    print("  in goal:", [(k["frame"] // 25, truth["names"][ids.index(k["player_id"])]) for k in main.state(mid)["keepers"]], "(truth: nobody changes)")
    n = answer(mid, truth, ids)
    acc, _, s = accuracy(mid, truth, ids)
    print(f"after answering {n} questions:", acc)
    if "-v" in sys.argv:
        who = {p["id"]: p["name"] for p in s["players"]}
        rows = [(e["frame"], "TRUE ", e["type"], truth["names"][e["player"]], e["outcome"]) for e in truth["events"]]
        rows += [(e["frame"], "  app", e["type"], who.get(e["player_id"]), e["outcome"]) for e in s["events"]]
        for r in sorted(rows, key=lambda r: r[0]):
            print(*r)
