"""Video in, dots and suggestions out. Jobs run one at a time in the background."""
import json
import queue
import shutil
import subprocess
import threading
import time
import traceback

import cv2
import numpy as np
from scipy.optimize import linear_sum_assignment

from . import cast, config, db, detect, events, teams
from .pitch import Pitch
from .tracker import BallTracker, Tracker

jobs = queue.Queue()
_cache = {}
_stopping = set()          # matches you've asked to stop


class Stopped(Exception):
    pass


def check(mid):
    if mid in _stopping:
        raise Stopped


def stop(mid, wait=0):
    """Ask the worker to drop this match, and give it a moment to do so. True once it has."""
    busy = lambda: (db.one("select status from matches where id=?", mid) or {}).get("status") in ("converting", "analysing")
    if not busy():
        return True
    _stopping.add(mid)
    end = time.time() + wait
    while busy() and time.time() < end:
        time.sleep(.1)
    return not busy()


def next_id():
    """A number no match has had, going by the files too, so a new match can never
    pick up what a deleted one left behind."""
    home = config.DATA / "matches"
    used = [int(p.name) for p in home.iterdir() if p.name.isdigit()] if home.exists() else []
    return max([db.one("select max(id) n from matches")["n"] or 0, *used]) + 1


def clear(mid):
    """Windows won't delete a video that's still open, so try a few times. Anything
    left goes next time the app opens."""
    p = config.DATA / "matches" / str(mid)
    for _ in range(6):
        shutil.rmtree(p, ignore_errors=True)
        if not p.exists():
            return True
        time.sleep(.25)
    return False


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


def still(mid, n):
    """One frame as sharp as it was filmed, so faces far away are easier to make out."""
    sharp = folder(mid) / "original"
    if sharp.exists():
        cap = cv2.VideoCapture(str(sharp))
        cap.set(cv2.CAP_PROP_POS_MSEC, n * 1000 / config.FPS)
        ok, f = cap.read()
        cap.release()
        if ok:
            return f
    return frame_at(mid, n)


def convert(mid, then="setup"):
    """Phones record odd frame rates and formats browsers can't play. Fix both."""
    import imageio_ffmpeg
    src, out = folder(mid) / "upload", video(mid)
    cap = cv2.VideoCapture(str(src))
    fps, n = cap.get(cv2.CAP_PROP_FPS), cap.get(cv2.CAP_PROP_FRAME_COUNT)
    high = cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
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
        if mid in _stopping:
            p.kill()
            p.wait()
            log.close()
            out.unlink(missing_ok=True)
            raise Stopped
        if line.startswith("out_time_us=") and line.split("=")[1].strip().isdigit():
            db.update("matches", mid, progress=min(1, int(line.split("=")[1]) / 1e6 / seconds))
    log.close()
    if p.wait() or not out.exists():
        raise ValueError("That file couldn't be converted. Try exporting it as an MP4 first.")
    if high > config.MAX_HEIGHT:             # keep the sharp one, a far away ball needs every pixel
        src.replace(folder(mid) / "original")
    else:
        src.unlink()
    cap = cv2.VideoCapture(str(out))
    db.update("matches", mid, frames=int(cap.get(7)), w=int(cap.get(3)), h=int(cap.get(4)),
              status=then, progress=0, message="")
    cap.release()


class Original:
    """Reads the video as it was filmed, at the same 25 frames a second as match.mp4.
    Works like cv2.VideoCapture for the bits looks() needs."""
    def __init__(self, path, start):
        import imageio_ffmpeg
        c = cv2.VideoCapture(str(path))
        self.w, self.h = int(c.get(3)) // 2 * 2, int(c.get(4)) // 2 * 2
        c.release()
        z = min(1, 2160 / self.h)
        self.w, self.h = round(self.w * z / 2) * 2, round(self.h * z / 2) * 2
        self.p = subprocess.Popen(
            [imageio_ffmpeg.get_ffmpeg_exe(), "-loglevel", "error", "-hwaccel", "auto", "-i", str(path), "-an",
             "-vf", f"fps={config.FPS},trim=start_frame={start},setpts=PTS-STARTPTS,scale={self.w}:{self.h}", "-fps_mode", "passthrough", "-pix_fmt", "yuv420p", "-f", "rawvideo", "pipe:1"],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=self.w * self.h * 3,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        self.raw = np.empty((self.h * 3 // 2, self.w), np.uint8)

    def grab(self):
        return self.p.stdout.readinto(memoryview(self.raw).cast("B")) == self.raw.size

    def read(self):
        return (True, cv2.cvtColor(self.raw, cv2.COLOR_YUV2BGR_I420)) if self.grab() else (False, None)

    def release(self):
        self.p.kill()
        self.p.stdout.close()
        self.p.wait()


def all_over(path, seconds, start, looks=40):
    """(frame, before, after) from evenly spread moments, for spotting what never moves."""
    grey = lambda im: cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    cap = cv2.VideoCapture(str(path))
    skip = max(1, round((cap.get(cv2.CAP_PROP_FPS) or config.FPS) / config.FPS))      # a 60 a second original
    for t in np.linspace(start + 1, max(start + 1, seconds - 1), looks):
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        got = []
        for i in range(2 * skip + 1):
            ok, f = cap.read() if i % skip == 0 else (cap.grab(), None)
            if ok and f is not None:
                got.append(f)
        if len(got) == 3:
            yield got[1], grey(got[0]), grey(got[2])
    cap.release()


def far_part(pitch, w, h):
    """Where in the picture the ball would be under 11 pixels wide at 1080p, as
    fractions with some room for it to be in the air. None if nowhere is."""
    x, y = np.meshgrid(np.linspace(0, pitch.length, 40), np.linspace(0, pitch.width, 30))
    px = pitch.to_pixels(np.column_stack([x.ravel(), y.ravel()]))
    r = pitch.ball_radius(px) * 1080 / h
    small = px[(r < 5.5) & (px[:, 0] > 0) & (px[:, 0] < w) & (px[:, 1] > 0) & (px[:, 1] < h)]
    if not len(small):
        return None
    (x0, y0), (x1, y1) = small.min(0), small.max(0)
    return max(0, x0 / w - .02), max(0, y0 / h - .07), min(1, x1 / w + .02), min(1, y1 / h + .02)


def highlights(mid, clips):
    """Cuts the clips out of the match video and joins them into one file."""
    import imageio_ffmpeg
    exe, src, out = imageio_ffmpeg.get_ffmpeg_exe(), video(mid), folder(mid) / "highlights.mp4"
    quiet = {"stdin": subprocess.DEVNULL, "capture_output": True, "creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)}
    sound = b"Audio:" in subprocess.run([exe, "-i", str(src)], **quiet).stderr
    args, joined = [], ""
    for i, (a, b) in enumerate(clips):
        args += ["-ss", f"{a:.2f}", "-t", f"{b - a:.2f}", "-i", str(src)]
        joined += f"[{i}:v]" + (f"[{i}:a]" if sound else "")
    done = subprocess.run([exe, "-y", *args, "-filter_complex", f"{joined}concat=n={len(clips)}:v=1:a={int(sound)}[v]" + ("[a]" if sound else ""),
                           "-map", "[v]", *(["-map", "[a]", "-c:a", "aac"] if sound else []), "-c:v", "libx264", "-preset", "veryfast",
                           "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)], **quiet)
    if done.returncode:
        raise ValueError("The highlights couldn't be made.")
    (folder(mid) / "highlights.json").write_text(json.dumps(clips))      # so a moment can still be found once the match video is gone
    return out


def video_files(mid):
    return [p for p in (folder(mid) / n for n in ("match.mp4", "original", "upload")) if p.exists()]


def looks(cap, start, end, around):
    """Every STEPth frame as (number, picture, before, after). The frames either
    side are in grey, and only decoded if the detector wants them. Needs STEP > 1."""
    grey = lambda im: cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    before = now = None
    f = start
    while f < end:
        wanted = (f - start) % config.STEP == 0
        beside = around and (f - start) % config.STEP in (1, config.STEP - 1)
        if not (wanted or beside):
            if not cap.grab():
                break
            f += 1
            continue
        ok, img = cap.read()
        if not ok:
            break
        if not around:
            yield f, img, None, None
        elif wanted:
            now = f, img
        else:
            g = grey(img)
            if now and f == now[0] + 1:
                yield *now, before, g
                now = None
            before = g
        f += 1
    if now:
        yield *now, before, None


def analyse(mid):
    m = db.one("select * from matches where id=?", mid)
    pitch = Pitch(json.loads(m["corners"]), m["length"], m["width"], m["goal_width"], m["view"])
    lab = json.loads(m["bib_lab"]) if m["bib_lab"] else None
    m["corners"], m["cast"] = json.loads(m["corners"]), cast.read(m)
    if m["cast"]:                       # you named everyone at this moment, so that's where it starts
        lab = cast.learn(m)
        db.update("matches", mid, bib_lab=lab, start_frame=m["cast"]["frame"])
        m["start_frame"] = m["cast"]["frame"]
    db.update("matches", mid, message="Loading the player finder")
    if m["detector"] == "demo":
        det = detect.SavedDetector(folder(mid) / "detections.npz")
    else:
        det = detect.YoloDetector()
    start, end = m["start_frame"] or 0, m["end_frame"] or m["frames"]
    trk, ball = Tracker(noise=pitch.noise), BallTracker(noise=pitch.noise)
    samples, tracks = [], {}
    sharp = folder(mid) / "original"
    if det.ball_finder and sharp.exists():
        cap, det.far = Original(sharp, start), far_part(pitch, m["w"], m["h"])
    else:
        cap = cv2.VideoCapture(str(video(mid)))
        cap.set(cv2.CAP_PROP_POS_FRAMES, start)
    if det.ball_finder and (end - start) / config.FPS > 120:      # too short and a resting ball would count as litter
        db.update("matches", mid, message="Learning what's litter and what's the ball")
        det.ball_finder.learn_litter(all_over(sharp if sharp.exists() else video(mid), end / config.FPS, start / config.FPS), det.far)
    t0 = time.time()
    for f, full, before, after in looks(cap, start, end, det.ball_finder):
        if mid in _stopping:
            cap.release()
            raise Stopped
        t = f / config.FPS
        img = full if full.shape[1] == m["w"] else cv2.resize(full, (m["w"], m["h"]), interpolation=cv2.INTER_AREA)
        people, balls = det(img, f, before, after, full)
        if det.ball_finder and len(balls):
            balls[:, 1] += pitch.ball_radius(balls[:, :2])      # centre of the ball to where it touches the grass
        feet = pitch.to_metres(np.column_stack([(people[:, 0] + people[:, 2]) / 2, people[:, 3]])) if len(people) else np.zeros((0, 2))
        keep = pitch.inside(feet) if len(feet) else np.zeros(0, bool)
        people, feet = people[keep], feet[keep]
        scores = [teams.bib_score(img, b, lab) for b in people]
        clothes = [teams.look(img, b) for b in people]
        ids = trk.step(t, feet, people, scores, clothes)
        dots = []
        for tid, box, s, lk in zip(ids, people, scores, clothes):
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
    named = []
    if m["cast"]:
        side = {p["id"]: bool(p["bib"]) for p in db.rows("select id, bib from players where match_id=?", mid)}
        named = [(t, f, p) for t, f, p in cast.tie(data["samples"], m["cast"]["people"]) if p is None or p in side]
        for t, _, p in named:
            if p is not None:
                tracks[t]["bib"] = side[p]          # you said which team they're on, so no need to guess
    (folder(mid) / "tracks.json").write_text(json.dumps(data, separators=(",", ":")))
    _cache.pop(mid, None)
    for t in ("names", "checked", "events", "stints"):
        db.run(f"delete from {t} where match_id=?", mid)
    if m["cast"]:
        for t, f, p in named:
            db.insert("names", match_id=mid, track=t, frame=f, player_id=p)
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
    t = json.loads((config.ROOT / "demo" / "truth.json").read_text())
    convert(mid, "analysing")
    n = len(t["names"])
    ids = [db.insert("players", match_id=mid, name=name, number=i + 1, bib=int(i < n // 2))
           for i, name in enumerate(t["names"])]
    m = db.one("select * from matches where id=?", mid)
    m["corners"] = json.loads(m["corners"])
    c = max((cast.scan(m, f) for f in range(0, 24, 4)), key=lambda c: len(c["people"]))
    gap = np.linalg.norm(np.array([[p["x"], p["y"]] for p in c["people"]])[:, None] - np.array(t["positions"][c["frame"]])[None], axis=2)
    for i, j in zip(*linear_sum_assignment(gap)):
        c["people"][i]["player"] = ids[j]
    pitch = Pitch(m["corners"], m["length"], m["width"], m["goal_width"], m["view"])
    for j in set(range(n)) - {ids.index(p["player"]) for p in c["people"] if p["player"]}:      # hidden behind someone just then
        x, y = t["positions"][c["frame"]][j]
        px, py = pitch.to_pixels([[x, y]])[0]
        tall = min(c["people"], key=lambda p: abs(p["box"][3] - py))["box"]
        w, h = (tall[2] - tall[0]) / 2, tall[3] - tall[1]
        c["people"].append({"box": [round(float(v)) for v in (px - w, py - h, px + w, py)], "x": x, "y": y, "bib": j < n // 2, "player": ids[j], "added": True})
    db.update("matches", mid, cast=c, status="analysing")
    analyse(mid)
    # anyone hidden at that moment gets named as soon as they're seen
    d, named = load(mid), {r["player_id"] for r in db.rows("select player_id from names where match_id=?", mid)}
    taken = {r["track"] for r in db.rows("select track from names where match_id=?", mid)}
    for j in (j for j in range(n) if ids[j] not in named):
        for f, dots, _ in d["samples"]:
            near = [(float(np.hypot(q[5] - t["positions"][f][j][0], q[6] - t["positions"][f][j][1])), q[0]) for q in dots
                    if q[0] not in taken and d["tracks"][q[0]]["n"] >= 25 and d["tracks"][q[0]]["bib"] == (j < n // 2)]
            if near and min(near)[0] < 1:
                db.insert("names", match_id=mid, track=min(near)[1], frame=f, player_id=ids[j])
                taken.add(min(near)[1])
                break


def worker():
    while True:
        job, mid = jobs.get()
        try:
            if not db.one("select id from matches where id=?", mid):
                continue
            check(mid)
            {"convert": convert, "analyse": analyse, "demo": load_demo}[job](mid)
        except Stopped:
            halt(mid, "You stopped this one.")
        except Exception as e:
            traceback.print_exc()
            halt(mid, f"Stopped: {e}")
        finally:
            _stopping.discard(mid)


def halt(mid, why):
    """Back to where it was before the job: a match that already had ratings keeps them."""
    m = db.one("select frames from matches where id=?", mid)
    if m:
        done = m["frames"] and (config.DATA / "matches" / str(mid) / "tracks.json").exists()
        db.update("matches", mid, status="ready" if done else "setup" if m["frames"] else "failed", progress=0, message=why)


def start_worker():
    for m in db.rows("select id from matches where status in ('converting','analysing')"):
        halt(m["id"], "Stopped because the app was closed. Start it again.")
    have, home = {str(m["id"]) for m in db.rows("select id from matches")}, config.DATA / "matches"
    for p in home.iterdir() if home.exists() else []:      # left behind by a match that was deleted while its video was open
        if p.name.isdigit() and p.name not in have:
            shutil.rmtree(p, ignore_errors=True)
    threading.Thread(target=worker, daemon=True).start()
