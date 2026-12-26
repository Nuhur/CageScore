"""Video in, dots and suggestions out. Jobs run one at a time in the background."""
import json
import queue
import subprocess
import threading
import time
import traceback

import cv2
import numpy as np

from . import config, db, detect, events, teams
from .pitch import Pitch
from .tracker import BallTracker, Tracker

jobs = queue.Queue()
_cache = {}


def folder(mid):
    p = config.DATA / "matches" / str(mid)
    p.mkdir(parents=True, exist_ok=True)
    return p


def video(mid):
    return folder(mid) / "match.mp4"


def frame_at(mid, n):
    cap = cv2.VideoCapture(str(video(mid)))
    cap.set(cv2.CAP_PROP_POS_FRAMES, n)
    ok, f = cap.read()
    cap.release()
    return f if ok else None


def convert(mid):
    """Phones record odd frame rates and formats browsers can't play. Fix both."""
    import imageio_ffmpeg
    src, out = folder(mid) / "upload", video(mid)
    cap = cv2.VideoCapture(str(src))
    fps, n = cap.get(cv2.CAP_PROP_FPS), cap.get(cv2.CAP_PROP_FRAME_COUNT)
    cap.release()
    if not fps or n <= 0:
        raise ValueError("That file couldn't be read as a video. Try an MP4 or MOV.")
    seconds = n / fps
    log = open(folder(mid) / "convert.log", "w")
    p = subprocess.Popen(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-i", str(src),
         "-vf", f"scale=-2:'min({config.MAX_HEIGHT},ih)',fps={config.FPS}",
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-g", "25", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-movflags", "+faststart", "-progress", "pipe:1", "-nostats", str(out)],
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=log, text=True,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    for line in p.stdout:
        if line.startswith("out_time_us=") and line.split("=")[1].strip().isdigit():
            db.update("matches", mid, progress=min(1, int(line.split("=")[1]) / 1e6 / seconds))
    log.close()
    if p.wait() or not out.exists():
        raise ValueError("That file couldn't be converted. Try exporting it as an MP4 first.")
    src.unlink()
    cap = cv2.VideoCapture(str(out))
    db.update("matches", mid, frames=int(cap.get(7)), w=int(cap.get(3)), h=int(cap.get(4)),
              status="setup", progress=0, message="")
    cap.release()


def analyse(mid):
    m = db.one("select * from matches where id=?", mid)
    pitch = Pitch(json.loads(m["corners"]), m["length"], m["width"], m["goal_width"], m["view"])
    lab = json.loads(m["bib_lab"])
    db.update("matches", mid, message="Loading the player finder")
    if m["detector"] == "demo":
        det = detect.SavedDetector(folder(mid) / "detections.npz")
    else:
        det = detect.YoloDetector()
    start, end = m["start_frame"] or 0, m["end_frame"] or m["frames"]
    trk, ball = Tracker(noise=pitch.noise), BallTracker()
    samples, tracks = [], {}
    cap = cv2.VideoCapture(str(video(mid)))
    cap.set(cv2.CAP_PROP_POS_FRAMES, start)
    t0, f = time.time(), start
    while f < end:
        if (f - start) % config.STEP:
            if not cap.grab():
                break
            f += 1
            continue
        ok, img = cap.read()
        if not ok:
            break
        t = f / config.FPS
        people, balls = det(img, f)
        feet = pitch.to_metres(np.column_stack([(people[:, 0] + people[:, 2]) / 2, people[:, 3]])) if len(people) else np.zeros((0, 2))
        keep = pitch.inside(feet) if len(feet) else np.zeros(0, bool)
        people, feet = people[keep], feet[keep]
        scores = [teams.bib_score(img, b, lab) for b in people]
        looks = [teams.look(img, b) for b in people]
        ids = trk.step(t, feet, people, scores, looks)
        dots = []
        for tid, box, s, lk in zip(ids, people, scores, looks):
            xy = trk.where(tid)
            x, y = round(float(xy[0]), 2), round(float(xy[1]), 2)
            dots.append([tid, *[int(v) for v in box], x, y])
            k = tracks.setdefault(tid, {"start": f, "first": [x, y], "n": 0, "s": 0.0, "look": np.zeros(6)})
            k.update(end=f, last=[x, y], n=k["n"] + 1, s=k["s"] + s, look=k["look"] + lk)
        if len(balls):
            bxy = pitch.to_metres(balls[:, :2])
            ok_b = pitch.inside(bxy, 3)
            ball.add(len(samples), t, bxy[ok_b], balls[ok_b, 2])
        samples.append([f, dots])
        if len(samples) % 10 == 0:
            done = (f - start + 1) / (end - start)
            left = (time.time() - t0) * (1 - done) / done
            db.update("matches", mid, progress=done,
                      message=f"Following players using {det.label}, about {max(1, round(left / 60))} min left")
        f += 1
    cap.release()
    if not samples:
        raise ValueError("No frames to look at. Check the start and end times.")

    for k in tracks.values():
        k["look"] = [round(float(v), 1) for v in k["look"] / k["n"]]
        k["bib"] = teams.is_bib(k.pop("s") / k["n"])
    rate = config.FPS / config.STEP
    path = ball.filled(len(samples), int(rate * .9))
    seen = np.zeros(len(samples), bool)
    seen[[p[0] for p in ball.points]] = True
    data = {
        "samples": [[f, d, None if np.isnan(b[0]) else [round(float(b[0]), 2), round(float(b[1]), 2)]]
                    for (f, d), b in zip(samples, path)],
        "seen": seen.astype(int).tolist(),
        "tracks": tracks,
        "fuzz": [round(float(v), 2) for v in pitch.noise([[x, pitch.width / 2] for x in range(int(pitch.length) + 2)]).max(1)],
        "close": [[round(t * config.FPS), a, b] for t, a, b in trk.close_calls],
    }
    (folder(mid) / "tracks.json").write_text(json.dumps(data, separators=(",", ":")))
    _cache.pop(mid, None)
    for t in ("names", "checked", "events", "stints"):
        db.run(f"delete from {t} where match_id=?", mid)
    find_events(mid)
    db.update("matches", mid, status="ready", progress=1, message="")


def load(mid):
    if mid not in _cache:
        p = folder(mid) / "tracks.json"
        if not p.exists():
            return None
        d = json.loads(p.read_text())
        d["tracks"] = {int(k): v for k, v in d["tracks"].items()}
        _cache.clear()
        _cache[mid] = d
    return _cache[mid]


def find_events(mid):
    """Suggest moments again, leaving anything already confirmed or edited."""
    m, d = db.one("select * from matches where id=?", mid), load(mid)
    if not d:
        return
    pitch = Pitch(json.loads(m["corners"]), m["length"], m["width"], m["goal_width"], m["view"])
    ball = np.array([[np.nan, np.nan] if s[2] is None else s[2] for s in d["samples"]], float).reshape(-1, 2)
    found = events.suggest([(s[0], [(q[0], q[5], q[6]) for q in s[1]]) for s in d["samples"]], ball,
                           np.array(d["seen"]), {t: k["bib"] for t, k in d["tracks"].items()}, pitch,
                           config.FPS / config.STEP, m["bibs_attack"], m["switch_frame"])
    db.run("update matches set summary=null where id=?", mid)
    db.run("delete from events where match_id=? and status='suggested' and edited=0", mid)
    kept = {(e["type"], e["frame"]) for e in db.rows("select type,frame from events where match_id=?", mid)}
    for e in found:
        if (e["type"], e["frame"]) not in kept:
            db.insert("events", match_id=mid, **e)


def load_demo(mid):
    """The fake match knows who everyone is, so it does the setup clicks itself."""
    import math
    from . import main
    t = json.loads((config.ROOT / "demo" / "truth.json").read_text())
    convert(mid)
    db.update("matches", mid, bib_lab=teams.patch_lab(frame_at(mid, 0), *t["bib_click"], 2), status="analysing")
    analyse(mid)
    n = len(t["names"])
    ids = [db.insert("players", match_id=mid, name=name, number=i + 1, bib=int(i < n // 2))
           for i, name in enumerate(t["names"])]
    f, dots, _ = load(mid)["samples"][15]
    for q in dots:
        side = range(n // 2) if load(mid)["tracks"][q[0]]["bib"] else range(n // 2, n)
        i = min(side, key=lambda i: math.dist(t["positions"][f][i], q[5:7]))
        main.name_track(mid, {"track": q[0], "frame": f, "player_id": ids[i]})


def worker():
    while True:
        job, mid = jobs.get()
        try:
            {"convert": convert, "analyse": analyse, "demo": load_demo}[job](mid)
        except Exception as e:
            traceback.print_exc()
            m = db.one("select frames from matches where id=?", mid)
            if m:
                db.update("matches", mid, status="setup" if m["frames"] else "failed", progress=0,
                          message=f"Stopped: {e}")


def start_worker():
    db.run("update matches set status=case when frames is null then 'failed' else 'setup' end, progress=0, "
           "message='Stopped because the app was closed. Start it again.' where status in ('converting','analysing')")
    threading.Thread(target=worker, daemon=True).start()
