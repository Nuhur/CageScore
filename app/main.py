"""The web server: serves the pages and the data behind them."""
import json
import math
import re
import shutil
from contextlib import asynccontextmanager
from datetime import date, datetime
from pathlib import Path

from fastapi import Body, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from . import cast, config, db, identity, keepers, pipeline, ratings, squad, talk, xg
from .events import direction
from .pitch import Pitch, odd_one
from .version import NAME, VERSION

STATIC = Path(__file__).parent / "static"


@asynccontextmanager
async def life(_):
    pipeline.start_worker()
    yield


app = FastAPI(title=NAME, lifespan=life)


@app.middleware("http")
async def fresh(request, call_next):
    # only this app's own window may talk to it, not a website open in a browser
    host, origin = request.headers.get("host", ""), request.headers.get("origin")
    if host.split(":")[0] not in ("127.0.0.1", "localhost", "testserver") or (origin and origin.split("//")[-1] != host):
        return JSONResponse({"detail": "Not allowed."}, 403)
    r = await call_next(request)
    if request.url.path.startswith(("/static", "/api")) and not request.url.path.endswith("/video"):
        r.headers["Cache-Control"] = "no-cache"
    return r


def match(mid):
    m = db.one("select * from matches where id=?", mid)
    if not m:
        raise HTTPException(404, "That match doesn't exist.")
    m["corners"] = json.loads(m["corners"]) if m["corners"] else None
    m["bib_lab"] = json.loads(m["bib_lab"]) if m["bib_lab"] else None
    m["cast"] = cast.read(m)
    m["final"] = json.loads(m["final"]) if m["final"] else None
    return m


def outline(m):
    """The pitch lines drawn back onto the video, so you can see if the marks fit."""
    import numpy as np
    L, W, G = m["length"], m["width"], m["goal_width"]
    P = Pitch(m["corners"], L, W, G, m["view"])
    line = lambda a, b: P.to_pixels(np.linspace(a, b, 24)).round(1).tolist()
    ends = [((0, 0), (L, 0)), ((L, 0), (L, W)), ((L, W), (0, W)), ((0, W), (0, 0)), ((L / 2, 0), (L / 2, W))]
    return {"lines": [line(a, b) for a, b in ends],
            "goals": [line((x, W / 2 - G / 2), (x, W / 2 + G / 2)) for x in (0, L)]}


def state(mid):
    m = match(mid)
    players = db.rows("select * from players where match_id=? order by bib desc, number, id", mid)
    out = {"match": m, "players": players, "events": [], "keepers": [], "labels": {}, "questions": [], "bibs": {}, "fps": config.FPS, "has_video": pipeline.video(mid).exists()}
    if m["corners"] and m["h"]:
        try:
            out["outline"] = outline(m)
        except ValueError:
            pass
    if not m["corners"] and m["h"]:            # same camera spot as last time? then the marks are nearly right already
        last = db.one("select corners from matches where id!=? and corners is not null and detector!='demo' and view=? and length=? and width=? "
                      "and goal_width=? and w=? and h=? order by played desc, id desc limit 1", mid, *(m[k] for k in ("view", "length", "width", "goal_width", "w", "h")))
        if last:
            out["last_marks"] = json.loads(last["corners"])
    d = pipeline.load(mid)
    if not d:
        return out
    names = [(n["track"], n["frame"], n["player_id"]) for n in db.rows("select * from names where match_id=?", mid)]
    checked = [(c["frame"], c["a"], c["b"]) for c in db.rows("select * from checked where match_id=?", mid)]
    labels, qs = identity.resolve(d["tracks"], names, {p["id"]: bool(p["bib"]) for p in players},
                                  [tuple(c) for c in d["close"]], checked, config.FPS, d.get("fuzz"))
    bib = {p["id"]: bool(p["bib"]) for p in players}
    typed = db.rows("select * from stints where match_id=? order by frame, id", mid)
    done = {bool(k["bib"]) for k in typed}
    stints = [{**k, "bib": bool(k["bib"]), "guess": False} for k in typed]
    if names and len(done) < 2:
        stints += [{**k, "guess": True} for k in
                   keepers.guess(d["samples"], labels, {t: k["bib"] for t, k in d["tracks"].items()}, bib, m["length"], config.FPS, config.STEP, m["bibs_attack"], m["switch_frame"])
                   if k["bib"] not in done]
    out["keepers"] = stints
    ev = db.rows("select * from events where match_id=? order by frame", mid)
    for e in ev:
        if not e["edited"]:
            for who, tr in (("player_id", "track"), ("player2_id", "track2")):
                k = d["tracks"].get(e[tr])
                e[who] = identity.label_at(labels, e[tr], max(e["frame"], k["start"])) if k else None
        side = bib.get(e["player_id"], d["tracks"].get(e["track"], {}).get("bib"))
        e["bib"] = side
        if e["type"] == "shot" and e["outcome"] == "saved" and not e["player2_id"] and not e["edited"] and side is not None:
            e["player2_id"] = keepers.at(stints, not side, e["frame"])
        if e["type"] == "shot" and side is not None and e["x"] is not None:
            goal = m["length"] if direction(side, e["frame"], m["bibs_attack"], m["switch_frame"]) > 0 else 0
            e["goal_x"] = goal
            e["xg"] = round(xg.xg(e["x"], e["y"], goal, m["width"], m["goal_width"]), 3)
        e["counted"] = counts(e)
    # only goals and saves are worth a question. The small stuff barely moves a rating
    live = [e for e in ev if e["status"] != "rejected" and not e["edited"] and e["type"] == "shot" and e["outcome"] in ("goal", "saved")]
    blank = {t for e in live for t, p in ((e["track"], e["player_id"]), (e["track2"], e["player2_id"])) if t and not p}
    for q in qs:
        q["needed"] = q["track"] in blank if q["kind"] == "who" else any(
            t in (q["track"], q["track2"]) and q["frame"] <= e["frame"] < q["frame"] + 20 * config.FPS
            for e in live for t in (e["track"], e["track2"]))
    out.update(events=ev, labels={t: l for t, l in labels.items() if l}, questions=qs,
               bibs={t: k["bib"] for t, k in d["tracks"].items()},
               first_frame=d["samples"][0][0], samples=len(d["samples"]), named=bool(names))
    # kept so the matches list doesn't have to open every match
    stats, score = rate(out)
    best = sorted(({"name": p["name"], "bib": bool(p["bib"]), **stats[p["id"]]} for p in players), key=lambda p: -p["raw"])
    db.update("matches", mid, summary=json.dumps({"score": score, "players": best, "counted": sum(e["counted"] for e in ev)}))
    return out


# Counted without being checked. Interceptions are left out, most of the ones it finds are wrong.
AUTO = ("shot", "pass", "dribble", "tackle")


def counts(e):
    if e["status"] == "suggested":
        # a goal counts for the team and a save for the keeper even if nobody knows who hit it
        return e["type"] in AUTO and bool(e["player_id"] or (e["type"] == "shot" and (e["outcome"] == "goal" and e["bib"] is not None or e["outcome"] == "saved" and e["player2_id"])))
    return e["status"] == "confirmed"


def rate(s):
    ok = [e for e in s["events"] if e["counted"]]
    stats, score = ratings.rate(ok, s["players"], lambda b, f: keepers.at(s["keepers"], b, f))
    s["found"] = score
    final = s["match"]["final"]                    # the score you typed in always wins
    return stats, {"bibs": final[0], "others": final[1]} if final else score


# ---------- app ----------
@app.get("/api/version")
def version():
    return {"name": NAME, "version": VERSION}


_copying = set()          # videos on their way in


@app.get("/api/busy")
def busy():
    """The window asks this before closing, so a long job isn't lost by accident."""
    return {"busy": bool(_copying or db.rows("select id from matches where status in ('converting','analysing')"))}


# ---------- matches ----------
def season():
    """Everyone's rated games, from the summaries kept with each match."""
    return matches()["season"]


@app.get("/api/matches")
def matches():
    ms = db.rows("select id,name,played,kickoff,place,view,length,width,goal_width,detector,status,progress,message,summary,slots from matches order by played desc, id desc")
    table = {}
    for m in ms:
        kept, slots = m.pop("summary"), m.pop("slots")
        if m["status"] == "planned":
            m.update(clean_slots(slots))
        if m["status"] != "ready":
            continue
        if not kept:
            state(m["id"])
            kept = db.one("select summary from matches where id=?", m["id"])["summary"]
        r = json.loads(kept)
        m["score"] = r["score"]
        m["best"] = r["players"][0] if r["counted"] and r["players"] else None
        m["top"] = r["players"][:5] if m["best"] else []
        if not m["best"] or m["detector"] == "demo":      # made-up players don't belong in the season
            continue
        for p in r["players"]:
            t = table.setdefault(p["name"].strip().lower(), {"name": p["name"], "games": 0, "total": 0, "goals": 0, "assists": 0, "best": 0, "motm": 0, "history": []})
            t["games"] += 1
            t["total"] += p["rating"]
            t["goals"] += p["goal"]
            t["assists"] += p["assist"]
            t["best"] = max(t["best"], p["rating"])
            t["motm"] += p is r["players"][0]
            t["history"].append({**p, "match": m["id"], "name": m["name"], "played": m["played"], "score": r["score"]})
    table = sorted(({**t, "rating": round(t["total"] / t["games"], 2)} for t in table.values()), key=lambda t: -t["rating"])
    return {"matches": ms, "season": table}


OURS = {"view": "corner", "length": 44.4, "width": 27.0, "goal_width": 3.7}


def sizes(b):
    try:
        L, W, G = float(b["length"]), float(b["width"]), float(b["goal_width"])
    except (KeyError, TypeError, ValueError):
        raise HTTPException(400, "Enter the pitch length, width and goal width in metres.")
    if not (10 <= L <= 130 and 8 <= W <= 100 and 1 <= G < W):
        raise HTTPException(400, "Those pitch sizes don't look right. Use metres.")
    return L, W, G


def when(text):
    """A date and time from this PC's clock, like 2026-12-27T20:00"""
    try:
        return datetime.fromisoformat(str(text)).replace(tzinfo=None).isoformat(timespec="minutes")
    except ValueError:
        raise HTTPException(400, "Pick a date and a kick-off time.")


@app.post("/api/games")
def plan_game(b: dict = Body(...)):
    """A game you haven't played yet. Its teams wait here until the video turns up."""
    k = when(b.get("kickoff"))
    size = db.one("select view, length, width, goal_width, place from matches where detector!='demo' order by id desc limit 1") or OURS
    mid = db.insert("matches", id=pipeline.next_id(), **{**size, "place": (b.get("place") or "").strip()[:80] or None}, name=(b.get("name") or "").strip()[:80] or f"{datetime.fromisoformat(k):%A}'s game", played=k[:10], kickoff=k, status="planned")
    draft = get_lineup()
    if b.get("teams", True) and draft["slots"]:
        set_lineup(draft, mid)
        db.run("delete from lineup")
    return {"id": mid}


@app.post("/api/matches")
def new_match(b: dict = Body(...)):
    L, W, G = sizes(b)
    return {"id": db.insert("matches", id=pipeline.next_id(), name=(b.get("name") or "Match").strip()[:80],
                            played=b.get("played") or str(date.today()), length=L, width=W, goal_width=G,
                            view=b["view"] if b.get("view") in ("side", "corner") else "end")}


@app.put("/api/matches/{mid}/video")
async def upload(mid: int, request: Request):
    if match(mid)["status"] not in ("new", "failed", "planned"):
        raise HTTPException(409, "This match already has a video.")
    if mid in _copying:
        raise HTTPException(409, "This video's already being copied.")
    path, whole = pipeline.folder(mid) / "upload", False
    _copying.add(mid)
    try:
        with open(path, "wb") as f:
            async for chunk in request.stream():
                f.write(chunk)
        whole = path.stat().st_size > 0
    finally:                    # stopped half way, so don't leave gigabytes behind
        _copying.discard(mid)
        if not whole:
            path.unlink(missing_ok=True)
    if not whole:
        raise HTTPException(400, "That file's empty.")
    if not db.one("select id from matches where id=?", mid):
        pipeline.clear(mid)
        raise HTTPException(404, "That match was deleted.")
    db.update("matches", mid, status="converting", progress=0, message="Getting the video ready")
    pipeline.jobs.put(("convert", mid))
    return {"ok": True}


@app.get("/api/matches/{mid}/video")
def get_video(mid: int):
    if not pipeline.video(mid).exists():
        raise HTTPException(404, "No video yet.")
    return FileResponse(pipeline.video(mid), media_type="video/mp4")


@app.get("/api/matches/{mid}")
def get_state(mid: int):
    return state(mid)


@app.delete("/api/matches/{mid}")
def delete_match(mid: int):
    match(mid)
    if not pipeline.stop(mid, 12):
        raise HTTPException(409, "It's still stopping. Try again in a few seconds.")
    db.run("delete from matches where id=?", mid)
    pipeline._cache.pop(mid, None)
    pipeline.clear(mid)
    return {"ok": True}


@app.post("/api/matches/{mid}/stop")
def stop_match(mid: int):
    match(mid)
    return {"stopped": pipeline.stop(mid, 12)}


def youtube_id(link):
    found = re.search(r"(?:youtu\.be/|youtube\.com/(?:watch\?(?:.*&)?v=|shorts/|live/|embed/)|studio\.youtube\.com/video/)([\w-]{11})(?![\w-])", str(link))
    if not found:
        raise HTTPException(400, "That doesn't look like a YouTube link. Copy it from the Share button.")
    return found[1]


@app.patch("/api/matches/{mid}")
def edit_match(mid: int, b: dict = Body(...)):
    m = match(mid)
    allowed = {"name", "played", "corners", "bibs_attack", "switch_frame", "start_frame", "end_frame",
               "length", "width", "goal_width", "view", "kickoff", "filmed", "cast", "place", "final", "youtube"}
    b = {k: v for k, v in b.items() if k in allowed}
    for k in ("kickoff", "filmed"):
        if b.get(k):
            b[k] = when(b[k])
    if b.get("final") is not None:
        f = b["final"]
        if not (isinstance(f, list) and len(f) == 2 and all(type(v) is int and 0 <= v <= 99 for v in f)):
            raise HTTPException(400, "Type both scores as whole numbers.")
    if b.get("youtube"):
        b["youtube"] = youtube_id(b["youtube"])
    if "name" in b:
        b["name"] = str(b["name"] or "").strip()[:80]
        if not b["name"]:
            raise HTTPException(400, "Type a name first.")
    if {"final"} & b.keys():
        b["summary"] = None
    if b.get("kickoff"):
        b["played"] = b["kickoff"][:10]
        if m["kickoff"] and m["name"] == f"{datetime.fromisoformat(m['kickoff']):%A}'s game":
            b.setdefault("name", f"{datetime.fromisoformat(b['kickoff']):%A}'s game")
    if {"length", "width", "goal_width", "view"} & b.keys():
        sizes({**m, **b})
        if m["corners"]:
            raise HTTPException(400, "The pitch is already marked for this match.")
    if b.get("corners"):
        shape, why = (m["length"], m["width"], m["goal_width"], m["view"]), None
        try:
            if Pitch(b["corners"], *shape).error > 40 * (m["h"] or 1080) / 1080:
                why = "One of the dots looks out of place."
        except ValueError as e:
            why = str(e)
        if why:
            return JSONResponse({"detail": why, "odd": odd_one(b["corners"], *shape) if len(b["corners"]) > 4 else None}, 400)
    db.update("matches", mid, **b)
    if m["status"] == "ready" and {"bibs_attack", "switch_frame"} & b.keys():
        pipeline.find_events(mid)
    return state(mid)


@app.post("/api/matches/{mid}/analyse")
def analyse(mid: int):
    m = match(mid)
    if not m["corners"]:
        raise HTTPException(400, "Mark the pitch first.")
    if not m["bib_lab"] and not any(p.get("player") for p in (m["cast"] or {}).get("people", [])):
        raise HTTPException(400, "Name the players first.")
    if m["status"] in ("converting", "analysing"):
        raise HTTPException(409, "Already running.")
    db.update("matches", mid, status="analysing", progress=0, message="Waiting to start")
    pipeline.jobs.put(("analyse", mid))
    return {"ok": True}


@app.get("/api/matches/{mid}/still/{frame}")
def get_still(mid: int, frame: int):
    import cv2
    match(mid)
    img = pipeline.still(mid, frame)
    if img is None:
        raise HTTPException(404, "Couldn't read that moment.")
    return Response(cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 92])[1].tobytes(), media_type="image/jpeg")


@app.post("/api/matches/{mid}/outline")
def try_outline(mid: int, b: dict = Body(...)):
    """Draws the pitch for some marks without keeping them."""
    try:
        return outline({**match(mid), "corners": b["corners"]})
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/matches/{mid}/spot")
def spot(mid: int, b: dict = Body(...)):
    """Where on the pitch a click in the video is."""
    m = match(mid)
    pitch = Pitch(m["corners"], m["length"], m["width"], m["goal_width"], m["view"])
    p = pitch.to_metres([[float(b["x"]), float(b["y"])]])
    if not pitch.inside(p)[0]:
        raise HTTPException(400, "That's off the pitch. Click their feet.")
    return {"x": round(float(p[0][0]), 2), "y": round(float(p[0][1]), 2)}


@app.post("/api/matches/{mid}/scan")
def scan(mid: int, b: dict = Body({})):
    """Find everyone on one frame, or find a good frame first if none is given."""
    m = match(mid)
    if not m["corners"] or not m["frames"]:
        raise HTTPException(400, "Mark the pitch first.")
    around = None
    if m["kickoff"] and m["filmed"]:
        around = (datetime.fromisoformat(m["kickoff"]) - datetime.fromisoformat(m["filmed"])).total_seconds()
        around = around if 0 <= around < m["frames"] / config.FPS else None
    n = db.one("select count(*) n from players where match_id=?", mid)["n"]
    try:
        return cast.scan(m, b.get("frame"), around, n or 14)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/api/matches/{mid}/tracks/{part}")
def tracks(mid: int, part: int):
    """Dots for one minute of video at a time."""
    d = pipeline.load(mid)
    if not d:
        raise HTTPException(404, "Not analysed yet.")
    n = 60 * config.FPS
    return [s for s in d["samples"] if part * n <= s[0] < (part + 1) * n]


@app.post("/api/demo")
def demo():
    """Loads the fake match that comes with the app, with everyone already named."""
    src = config.ROOT / "demo"
    if not (src / "detections.npz").exists():
        raise HTTPException(404, "The demo files are missing.")
    t = json.loads((src / "truth.json").read_text())
    mid = db.insert("matches", id=pipeline.next_id(), name="Demo match", played=str(date.today()), length=t["length"], width=t["width"],
                    goal_width=t["goal_width"], view=t["view"], corners=t["marks"], detector="demo", status="converting",
                    message="Getting the video ready")
    for f, to in (("demo.mp4", "upload"), ("detections.npz", "detections.npz")):
        shutil.copy(src / f, pipeline.folder(mid) / to)
    pipeline.jobs.put(("demo", mid))
    return {"id": mid}


# ---------- players and names ----------
@app.post("/api/matches/{mid}/players")
def add_player(mid: int, b: dict = Body(...)):
    name = (b.get("name") or "").strip()[:40]
    if not name:
        raise HTTPException(400, "Type a name first.")
    top = db.one("select max(number) n from players where match_id=?", match(mid)["id"])["n"] or 0
    db.insert("players", match_id=mid, name=name, bib=int(bool(b.get("bib"))), number=top + 1)
    return state(mid)


@app.patch("/api/players/{pid}")
def edit_player(pid: int, b: dict = Body(...)):
    p = db.one("select * from players where id=?", pid)
    if not p:
        raise HTTPException(404, "That player doesn't exist.")
    db.update("players", pid, **{k: v for k, v in b.items() if k in ("name", "bib", "number")})
    return state(p["match_id"])


@app.delete("/api/players/{pid}")
def drop_player(pid: int):
    p = db.one("select * from players where id=?", pid)
    if not p:
        raise HTTPException(404, "That player doesn't exist.")
    db.run("delete from names where player_id=?", pid)
    db.run("update events set player_id=null where player_id=?", pid)
    db.run("update events set player2_id=null where player2_id=?", pid)
    db.run("delete from players where id=?", pid)
    return state(p["match_id"])


@app.post("/api/matches/{mid}/name")
def name_track(mid: int, b: dict = Body(...)):
    """Say who a dot is from this frame on. If that player was on another dot,
    the two dots trade names, which is what a mix-up needs."""
    s, d = state(mid), pipeline.load(mid)
    track, frame, pid = int(b["track"]), int(b["frame"]), b.get("player_id")
    if not d or track not in d["tracks"]:
        raise HTTPException(404, "That dot isn't there any more.")
    if pid is not None and pid not in {p["id"] for p in s["players"]}:
        raise HTTPException(400, "That player isn't in this match.")
    old = identity.label_at(s["labels"], track, frame)
    if pid is not None and pid != old:
        for t in s["labels"]:
            if t != track and d["tracks"][t]["end"] >= frame and identity.label_at(s["labels"], t, frame) == pid:
                db.insert("names", match_id=mid, track=t, frame=frame, player_id=old)
    db.insert("names", match_id=mid, track=track, frame=frame, player_id=pid)
    return state(mid)


@app.post("/api/matches/{mid}/checked")
def close_call_ok(mid: int, b: dict = Body(...)):
    """The person looked at a close call. swap=true means the names had crossed."""
    match(mid)
    if b.get("swap"):
        s = state(mid)
        pb = identity.label_at(s["labels"], b["b"], b["frame"])
        name_track(mid, {"track": b["a"], "frame": b["frame"], "player_id": pb})
    db.insert("checked", match_id=mid, frame=b["frame"], a=b["a"], b=b["b"])
    return state(mid)


# ---------- who's in goal ----------
def own_list(mid, bib):
    """Turn the worked-out list into a typed one before changing it."""
    for k in state(mid)["keepers"]:
        if k["bib"] == bib and k["guess"]:
            db.insert("stints", match_id=mid, bib=int(bib), frame=k["frame"], player_id=k["player_id"])


@app.post("/api/matches/{mid}/keepers")
def keeper_change(mid: int, b: dict = Body(...)):
    p = db.one("select * from players where id=? and match_id=?", b.get("player_id"), match(mid)["id"])
    if not p:
        raise HTTPException(400, "Pick who went in goal.")
    own_list(mid, bool(p["bib"]))
    db.run("delete from stints where match_id=? and bib=? and abs(frame-?)<?", mid, p["bib"], int(b["frame"]), 10 * config.FPS)
    db.insert("stints", match_id=mid, bib=p["bib"], frame=int(b["frame"]), player_id=p["id"])
    return state(mid)


@app.post("/api/matches/{mid}/keepers/remove")
def keeper_remove(mid: int, b: dict = Body(...)):
    own_list(mid, bool(b["bib"]))
    db.run("delete from stints where match_id=? and bib=? and frame=?", mid, int(bool(b["bib"])), int(b["frame"]))
    return state(mid)


# ---------- moments ----------
TYPES = {"shot": ("goal", "saved", "off", "blocked"), "pass": ("good", "bad"), "dribble": ("good", "bad"),
         "tackle": ("good",), "interception": ("good",), "error": ("good",), "own_goal": ("good",)}


@app.post("/api/matches/{mid}/events")
def add_event(mid: int, b: dict = Body(...)):
    match(mid)
    if b.get("type") not in TYPES:
        raise HTTPException(400, "Unknown type of moment.")
    f, pid = int(b["frame"]), b.get("player_id")
    x, y = b.get("x"), b.get("y")
    d = pipeline.load(mid)
    if x is None and d and f >= 0:            # -1 means they don't know when it was, so no keeper gets the blame
        i = min(range(len(d["samples"])), key=lambda i: abs(d["samples"][i][0] - f))
        labels = state(mid)["labels"]
        for q in d["samples"][i][1]:
            if pid and identity.label_at(labels, q[0], f) == pid:
                x, y = q[5], q[6]
        if x is None and d["samples"][i][2]:
            x, y = d["samples"][i][2]
    db.insert("events", match_id=mid, frame=f, type=b["type"], outcome=b.get("outcome") or TYPES[b["type"]][0],
              player_id=pid, player2_id=b.get("player2_id"), edited=1, x=x, y=y, status=b.get("status") or "confirmed")
    return state(mid)


@app.patch("/api/events/{eid}")
def edit_event(eid: int, b: dict = Body(...)):
    e = db.one("select * from events where id=?", eid)
    if not e:
        raise HTTPException(404, "That moment doesn't exist.")
    up = {k: b[k] for k in ("type", "outcome", "player_id", "player2_id", "x", "y", "status") if k in b}
    if up.get("type", e["type"]) not in TYPES:
        raise HTTPException(400, "Unknown type of moment.")
    if {"player_id", "player2_id"} & up.keys() and not e["edited"]:
        now = next(k for k in state(e["match_id"])["events"] if k["id"] == eid)
        up = {"player_id": now["player_id"], "player2_id": now["player2_id"], **up, "edited": 1}
    db.update("events", eid, **up)
    return state(e["match_id"])


@app.post("/api/matches/{mid}/confirm-all")
def confirm_all(mid: int, b: dict = Body(...)):
    """Only accepts suggestions that already have a named player."""
    for e in state(mid)["events"]:
        if e["status"] == "suggested" and e["type"] == b["type"] and e["player_id"]:
            db.update("events", e["id"], status="confirmed")
    return state(mid)


# ---------- squad ----------
def photo_file(rid):
    p = config.DATA / "photos"
    p.mkdir(parents=True, exist_ok=True)
    return p / f"{int(rid)}.jpg"


def regular(rid):
    r = db.one("select * from regulars where id=?", rid)
    if not r:
        raise HTTPException(404, "That player isn't in the squad.")
    return r


@app.get("/api/squad")
def get_squad():
    """Everyone in the squad, plus anyone who has played but was never added."""
    played = {t["name"].strip().lower(): t for t in season()}
    out = []
    for r in db.rows("select * from regulars order by name"):
        t = played.pop(r["name"].lower(), None)
        out.append({**(t or {"games": 0, "goals": 0, "assists": 0, "motm": 0, "history": []}), **r, "rating": t["rating"] if t else None})
    out += [{**t, "id": None, "position": None, "photo": 0} for t in played.values()]
    for p in out:
        p["card"] = squad.card(p["history"])
        p["earned"] = p["card"]["overall"]
        if p.get("manual") is not None:            # set by hand, matches don't move it
            p["card"]["overall"] = p["manual"]
    out.sort(key=lambda p: (-p["card"]["overall"], -(p["rating"] or 0), p["name"].lower()))
    return {"players": out}


@app.post("/api/squad")
def add_squad(b: dict = Body(...)):
    names = squad.read_list(str(b.get("text") or "")[:20000])
    if not names:
        raise HTTPException(400, "Type at least one name first.")
    for name, pos in names:
        old = db.one("select id from regulars where name=?", name)
        if old is None:
            db.insert("regulars", name=name, position=pos)
        elif pos:
            db.update("regulars", old["id"], position=pos)
    return {**get_squad(), "added": len(names)}


@app.patch("/api/squad/{rid}")
def edit_regular(rid: int, b: dict = Body(...)):
    r = regular(rid)
    if "position" in b:
        db.update("regulars", rid, position=b["position"] if b["position"] in squad.POSITIONS else None)
    if "manual" in b:
        v = b["manual"]
        if v is not None and (type(v) is not int or not 1 <= v <= 99):
            raise HTTPException(400, "Pick a rating from 1 to 99.")
        db.run("update regulars set manual=? where id=?", v, rid)
    name = squad.tidy(b.get("name") or "")
    if name and name != r["name"]:
        if db.one("select id from regulars where name=? and id!=?", name, rid):
            raise HTTPException(400, f"There's already a {name}. Add a last initial to tell them apart.")
        db.update("regulars", rid, name=name)
        db.run("update players set name=? where lower(trim(name))=?", name, r["name"].lower())      # past games come along
        db.run("update matches set summary=null")
    return get_squad()


@app.delete("/api/squad/{rid}")
def drop_regular(rid: int):
    regular(rid)
    photo_file(rid).unlink(missing_ok=True)
    db.run("delete from regulars where id=?", rid)
    return get_squad()


@app.put("/api/squad/{rid}/photo")
async def set_photo(rid: int, request: Request):
    r, data = regular(rid), await request.body()
    if not data.startswith(b"\xff\xd8") or len(data) > 5_000_000:
        raise HTTPException(400, "That picture couldn't be used. Try a different one.")
    photo_file(rid).write_bytes(data)
    db.update("regulars", rid, photo=r["photo"] + 1)          # the number changes so the old one isn't shown
    return get_squad()


@app.delete("/api/squad/{rid}/photo")
def drop_photo(rid: int):
    regular(rid)
    photo_file(rid).unlink(missing_ok=True)
    db.update("regulars", rid, photo=0)
    return get_squad()


@app.get("/api/squad/{rid}/photo")
def get_photo(rid: int):
    if not photo_file(regular(rid)["id"]).exists():
        raise HTTPException(404, "No photo yet.")
    return FileResponse(photo_file(rid), media_type="image/jpeg")


# ---------- teams ----------
def clean_slots(text):
    """A match keeps its own teams. Anyone deleted from the squad since then drops out."""
    d, here = json.loads(text) if text else {}, {r["id"] for r in db.rows("select id from regulars")}
    return {"slots": {k: v for k, v in d.get("slots", {}).items() if v in here},
            "shapes": {"b": squad.USUAL, "n": squad.USUAL, **d.get("shapes", {})}}


@app.get("/api/lineup")
def get_lineup(game: int | None = None):
    """The teams for one match, or the ones being put together for a game with no date yet."""
    if game is not None:
        return clean_slots(match(game)["slots"])
    return {"slots": {r["slot"]: r["player"] for r in db.rows("select slot, player from lineup")},
            "shapes": {"b": squad.USUAL, "n": squad.USUAL, **{r["side"]: r["shape"] for r in db.rows("select * from shapes")}}}


@app.put("/api/lineup")
def set_lineup(b: dict = Body(...), game: int | None = None):
    slots, shapes = b.get("slots") or {}, b.get("shapes") or {}
    here = {r["id"]: r["name"] for r in db.rows("select id, name from regulars")}
    if any(k not in squad.SLOTS or v not in here for k, v in slots.items()) or len(set(slots.values())) != len(slots):
        raise HTTPException(400, "Someone's in two places. Try that again.")
    if any(k not in ("b", "n") or v not in squad.SHAPES for k, v in shapes.items()):
        raise HTTPException(400, "Pick one of the formations.")
    shapes = {**get_lineup(game)["shapes"], **shapes}
    if any(int(k[1:]) > sum(map(int, shapes[k[0]].split("-"))) for k in slots):
        raise HTTPException(400, "There are more players than places in that formation.")
    if game is not None:
        if match(game)["status"] in ("analysing", "ready"):
            raise HTTPException(409, "This match has been tracked. Change its players on the Review page.")
        db.update("matches", game, slots={"slots": slots, "shapes": shapes})
        follow(game, slots, here)
        return get_lineup(game)
    db.run("delete from lineup")
    for k, v in slots.items():
        db.insert("lineup", slot=k, player=v)
    for k, v in shapes.items():
        db.run("insert or replace into shapes(side, shape) values(?,?)", k, v)
    return get_lineup()


def follow(mid, slots, squad_names):
    """Keep the match's players the same as its teams. Anyone typed in by hand stays."""
    want = {squad_names[v].lower(): (squad_names[v], int(k[0] == "b"), i + 1) for i, (k, v) in enumerate(sorted(slots.items(), key=lambda s: (s[0][0], int(s[0][1:]))))}
    regulars = {n.lower() for n in squad_names.values()}
    for p in db.rows("select * from players where match_id=?", mid):
        new = want.pop(p["name"].strip().lower(), None)
        if new:
            db.update("players", p["id"], bib=new[1], number=new[2])
        elif p["name"].strip().lower() in regulars:
            db.run("delete from players where id=?", p["id"])
    for name, bib, number in want.values():
        db.insert("players", match_id=mid, name=name, bib=bib, number=number)


@app.post("/api/matches/{mid}/lineup")
def use_lineup(mid: int):
    """Teams were picked but never saved as a game, so give them to this match."""
    draft = get_lineup()
    if not draft["slots"]:
        raise HTTPException(400, "Pick the teams on the Teams page first.")
    if db.one("select id from players where match_id=? limit 1", mid):
        raise HTTPException(400, "This match already has players.")
    m = match(mid)
    if m["status"] == "ready":
        follow(mid, draft["slots"], {r["id"]: r["name"] for r in db.rows("select id, name from regulars")})
    else:
        set_lineup(draft, mid)
    return state(mid)


# ---------- match page ----------
def report(mid):
    s = state(mid)
    m, d = s["match"], pipeline.load(mid)
    ev = [e for e in s["events"] if e["counted"]]
    stats, score = rate(s)
    kept = pipeline.folder(mid) / "highlights.json"
    end = d["samples"][-1][0] if d else 0
    goal_time = keepers.seconds(s["keepers"], end, config.FPS)
    L, W = m["length"], m["width"]
    nx, ny = 24, 16
    heat = {p["id"]: [[0] * nx for _ in range(ny)] for p in s["players"]}
    spot = {p["id"]: [0, 0, 0] for p in s["players"]}
    bib = {p["id"]: bool(p["bib"]) for p in s["players"]}
    if d:
        for f, dots, _ in d["samples"][::max(1, len(d["samples"]) // 9000)]:
            for q in dots:
                p = identity.label_at(s["labels"], q[0], f)
                if p not in heat:
                    continue
                x, y = q[5], q[6]
                if direction(bib[p], f, m["bibs_attack"], m["switch_frame"]) < 0:
                    x, y = L - x, W - y          # everyone shown attacking right
                heat[p][min(ny - 1, max(0, int(y / W * ny)))][min(nx - 1, max(0, int(x / L * nx)))] += 1
                spot[p][0] += x
                spot[p][1] += y
                spot[p][2] += 1
    players = []
    for p in s["players"]:
        n = spot[p["id"]][2]
        players.append({**p, **stats[p["id"]], "in_goal": round(goal_time[p["id"]] / 60),
                        "why": ratings.explain(stats[p["id"]], sum(score.values())), "heat": heat[p["id"]],
                        "spot": [spot[p["id"]][0] / n, spot[p["id"]][1] / n] if n else None})
    players.sort(key=lambda p: -p["raw"])
    picked = clean_slots(m["slots"]) if m["slots"] else {"slots": {}, "shapes": None}
    regulars = {r["id"]: r["name"].lower() for r in db.rows("select id, name from regulars")}
    where = {regulars[v]: k for k, v in picked["slots"].items()}
    for p in players:
        k = where.get(p["name"].strip().lower())
        p["slot"] = int(k[1:]) if k and (k[0] == "b") == bool(p["bib"]) else None
    return {"match": {k: m[k] for k in ("id", "name", "played", "length", "width", "goal_width")},
            "score": score, "players": players, "shapes": picked["shapes"], "events": ev, "awards": talk.awards(players), "reel": bool(talk.reel(ev, config.FPS)), "fps": config.FPS,
            "maybe": [e for e in s["events"] if e["type"] == "shot" and e["status"] != "rejected" and not e["counted"]],
            "found": s["found"], "final": m["final"], "youtube": m["youtube"], "has_video": s["has_video"],
            "size": sum(p.stat().st_size for p in pipeline.video_files(mid)),
            "clips": json.loads(kept.read_text()) if kept.exists() else [], "checks": sum(q.get("needed", False) for q in s["questions"])}


@app.get("/api/matches/{mid}/report")
def get_report(mid: int):
    return report(mid)


@app.post("/api/matches/{mid}/highlights")
def make_highlights(mid: int):
    if not pipeline.video(mid).exists() and (pipeline.folder(mid) / "highlights.mp4").exists():
        return {"clips": 0}                        # the match video is gone, so what was cut before is what there is
    clips = talk.reel([e for e in state(mid)["events"] if e["counted"]], config.FPS)
    if not clips or not pipeline.video(mid).exists():
        raise HTTPException(400, "Count a goal or a good chance first.")
    try:
        pipeline.highlights(mid, clips)
    except ValueError as e:
        raise HTTPException(500, str(e))
    return {"clips": len(clips)}


@app.delete("/api/matches/{mid}/video")
def drop_video(mid: int):
    """Frees the space. Stats, ratings and a highlights video stay."""
    if match(mid)["status"] != "ready":
        raise HTTPException(409, "Track the match first, or there'd be no stats to keep.")
    if not pipeline.video(mid).exists():
        raise HTTPException(404, "The video's already gone.")
    s = state(mid)
    if talk.reel([e for e in s["events"] if e["counted"]], config.FPS):
        make_highlights(mid)                       # stops here if it fails, before anything is deleted
    try:
        for p in pipeline.video_files(mid):
            p.unlink()
    except PermissionError:
        raise HTTPException(409, "The video's still open somewhere. Close it and try again.")
    return report(mid)


@app.get("/api/matches/{mid}/highlights.mp4")
def get_highlights(mid: int, play: bool = False):
    f = pipeline.folder(match(mid)["id"]) / "highlights.mp4"
    if not f.exists():
        raise HTTPException(404, "No highlights yet.")
    name = "".join(c for c in match(mid)["name"] if c.isalnum() or c in " -_").strip() or "match"
    return FileResponse(f, media_type="video/mp4", **({} if play else {"filename": f"{name} highlights.mp4"}))


@app.get("/api/matches/{mid}/report.html")
def share(mid: int):
    """One file with everything inside, to send to the group chat."""
    r = report(mid)
    data = json.dumps(r).replace("<", "\\u003c")
    import base64
    font = base64.b64encode((STATIC / "fonts" / "archivo.woff2").read_bytes()).decode()
    css = (STATIC / "style.css").read_text("utf8").replace("/static/fonts/archivo.woff2", "data:font/woff2;base64," + font)
    css = "\n".join(line for line in css.splitlines() if "archivo-italic" not in line)      # only the app's own name uses it
    js = (STATIC / "report.js").read_text("utf8")
    title = r["match"]["name"].replace("&", "&amp;").replace("<", "&lt;")
    html = (f'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
            f'<title>{title}</title><style>{css}</style><body class="share"><main id="page"></main><script>{js}\n'
            f'renderReport(document.getElementById("page"), {data}, true)</script></body></html>')
    return HTMLResponse(html, headers={"Content-Disposition": f'attachment; filename="cagescore-match-{mid}.html"'})


app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")
