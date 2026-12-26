"""Makes a fake 7-a-side video with known answers, to test the app without footage.

    python tools/make_demo.py            writes demo/demo.mp4 and demo/truth.json
    python tools/make_demo.py 60 7       60 seconds, random seed 7
"""
import json
import math
import random
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

L, W, G, GH = 44.4, 27.0, 3.7, 1.8
T = 7                      # players a side
N = 2 * T
FPS, VW, VH = 25, 1920, 1080
NAMES = ["Ade", "Bilal", "Callum", "Dami", "Emre", "Farhan", "George",
         "Hamza", "Idris", "Jay", "Kofi", "Luca", "Mo", "Nabil"]
SHIRTS = [(60, 60, 200), (150, 60, 40), (240, 240, 240), (40, 40, 40), (150, 40, 120), (90, 130, 60), (190, 170, 60)]   # BGR
BIB = (30, 140, 255)


class Camera:
    """Pinhole camera. The demo is filmed from the fence above one goal."""
    def __init__(self, eye=(-9.0, W / 2, 3.0), zoom=1180, aim=.5):
        eye, look = np.array(eye, float), np.array(aim if np.ndim(aim) else [L * aim, W / 2, 0])
        f = look - eye
        f /= np.linalg.norm(f)
        r = np.cross(f, [0, 0, 1])
        r /= np.linalg.norm(r)
        self.R, self.eye, self.f = np.array([-r, np.cross(f, r), f]), eye, zoom

    def __call__(self, x, y, z=0.0):
        p = self.R @ (np.array([x, y, z]) - self.eye)
        return VW / 2 + self.f * p[0] / p[2], VH / 2 + self.f * p[1] / p[2], self.f / p[2]


class Game:
    def __init__(self, seed):
        self.r = random.Random(seed)
        home = [(1.2, .5), (10, .2), (9, .5), (10, .8), (16, .35), (16, .65), (20.5, .5)]
        home = [(x, y * W) for x, y in home]
        self.home = np.array(home + [(L - x, W - y) for x, y in home])
        self.p, self.v = self.home.copy(), np.zeros((N, 2))
        self.ball, self.bv = np.array([L / 2, W / 2]), np.zeros(2)
        self.own, self.held, self.fly, self.beat, self.pause = 6, 0.0, None, None, 0
        self.passer, self.events, self.next = None, [], 1.2

    def side(self, i):
        return 1 if i < T else -1

    def log(self, f, kind, a, b=None, outcome="good"):
        self.events.append({"frame": f, "type": kind, "player": a, "player2": b, "outcome": outcome})

    def kick(self, target, speed):
        d = np.asarray(target, float) - self.ball
        self.bv = d / max(np.linalg.norm(d), .1) * speed

    def step(self, f):
        r, dt = self.r, 1 / FPS
        if self.pause > 0:
            self.pause -= dt
            goal = self.home
            if self.pause <= 0:
                self.ball, self.bv, self.held = np.array([L / 2, W / 2]), np.zeros(2), 0
                self.fly, self.passer = None, None
                self.next = 1.2
        else:
            goal = self.targets()
        for i in range(N):
            want = goal[i] - self.p[i]
            d = np.linalg.norm(want)
            top = 4.6 if i == self.own else 5.2 if self.fly and self.fly[1] == i else 4.2
            want = want / max(d, .01) * min(top, d * 2.5)
            for j in range(N):          # don't stand on each other
                g = self.p[i] - self.p[j]
                n = np.linalg.norm(g)
                if i != j and n < .8:
                    want = want + g / max(n, .05) * 2.2
            self.v[i] += np.clip(want - self.v[i], -7 * dt * 2, 7 * dt * 2)
            self.p[i] = np.clip(self.p[i] + self.v[i] * dt, [.3, .3], [L - .3, W - .3])
        if self.pause > 0:
            self.ball += self.bv * dt
            self.bv *= .9
            return
        if self.own is not None:
            self.carry(f, dt)
        else:
            self.travel(f, dt)

    def targets(self):
        t = self.home + (self.ball - [L / 2, W / 2]) * [.45, .25]
        m = W / 2 + (self.ball[1] - W / 2) * .15
        t[0], t[T] = (1.2, m), (L - 1.2, m)
        o = self.own
        if o is not None:
            s = self.side(o)
            t[o] = [L - 5 if s > 0 else 5, W / 2 + (self.p[o][1] - W / 2) * .5]
            foes = [i for i in range(N) if self.side(i) != s and i not in (0, T)]
            near = min(foes, key=lambda i: np.linalg.norm(self.p[i] - self.p[o]))
            t[near] = self.p[o] + [s * .9, 0]
            if self.beat and self.beat[1] > 0:       # beaten defender stands still
                t[self.beat[0]] = self.p[self.beat[0]]
                t[o] = self.p[self.beat[0]] + [s * 3.5, self.beat[2] * 1.3]
        elif self.fly and self.fly[0] == "pass":
            t[self.fly[1]] = self.ball + self.bv * .25
        return t

    def carry(self, f, dt):
        o, r = self.own, self.r
        s = self.side(o)
        self.ball = self.p[o] + [s * .45, .1]
        self.held += dt
        if self.beat:
            self.beat[1] -= dt
            if self.beat[1] <= 0:
                self.beat = None
        gx = L if s > 0 else 0
        foes = [i for i in range(N) if self.side(i) != s and i not in (0, T)]
        near = min(foes, key=lambda i: np.linalg.norm(self.p[i] - self.p[o]))
        gap = self.p[near] - self.p[o]
        if not self.beat and o not in (0, T) and self.held > .5 and .3 < gap[0] * s < 1.6 and abs(gap[1]) < 1.1:
            c = r.random()
            if c < .05:
                self.log(f, "tackle", near, o)
                self.own, self.held, self.next, self.passer = near, 0, r.uniform(1.2, 2.2), None
                self.p[near] += (self.p[o] - self.p[near]) * .2
                return
            if c < .13:
                self.beat = [near, 1.1, r.choice([-1, 1])]
                self.log(f, "dribble", o, near)
                self.next = max(self.next, self.held + 1.3)
        if self.beat or self.held < self.next:
            return
        dist = abs(gx - self.p[o][0])
        if dist < 13 and o not in (0, T) and r.random() < .75:
            c = r.random()
            out = "goal" if c < .35 else "saved" if c < .75 else "off"
            keeper = T if s > 0 else 0
            y = W / 2 + (r.uniform(-1.4, 1.4) if out != "off" else r.choice([-1, 1]) * r.uniform(2.3, 3.2))
            aim = self.p[keeper] if out == "saved" else (gx, y)
            self.log(f, "shot", o, keeper if out == "saved" else self.passer if out == "goal" else None, out)
            self.fly = ("shot", keeper, out, 0.0)
            self.kick(aim, 15)
        else:
            mates = [i for i in range(N) if self.side(i) == s and i != o and np.linalg.norm(self.p[i] - self.p[o]) > 4]
            if not mates:
                return
            m = max(mates, key=lambda i: (self.p[i][0] - self.p[o][0]) * s * .15 + r.random() * 2)
            self.fly = ("pass", m, o, 0.0)
            self.kick(self.p[m] + self.v[m] * .35, 10)
        self.own = None

    def travel(self, f, dt):
        kind, who, x, age = self.fly
        self.fly = (kind, who, x, age + dt)
        self.ball = self.ball + self.bv * dt
        if kind == "shot":
            gone = self.ball[0] > L + .5 or self.ball[0] < -.5
            if x == "saved" and np.linalg.norm(self.ball - self.p[who]) < .7:
                self.own, self.held, self.next, self.passer = who, 0, 1.3, None
            elif gone:
                self.bv *= .1
                if x == "goal":
                    self.pause, self.own = 3.5, (6 if who == 0 else 13)
                else:
                    self.own, self.held, self.next, self.passer = who, 0, 1.6, None
            return
        shooter = x
        for i in range(N):
            if i != shooter and np.linalg.norm(self.ball - self.p[i]) < (.75 if i == who else .5) and age > .15:
                if self.side(i) == self.side(shooter):
                    self.log(f, "pass", shooter, i)
                    self.passer = shooter
                else:
                    self.log(f, "interception", i, shooter)
                    self.passer = None
                self.own, self.held, self.next = i, 0, self.r.uniform(1.3, 3.4)
                return
        if age > 3 or not (-.3 < self.ball[0] < L + .3 and -.3 < self.ball[1] < W + .3):
            k = T if self.side(shooter) > 0 else 0
            self.own, self.held, self.next, self.passer = k, 0, 1.2, None


def background(cam):
    """Works out which bit of ground each pixel is looking at."""
    u, v = np.meshgrid(np.arange(VW) + .5, np.arange(VH) + .5)
    ray = np.stack([(u - VW / 2) / cam.f, (v - VH / 2) / cam.f, np.ones_like(u)], -1) @ cam.R
    far = -cam.eye[2] / np.where(ray[..., 2] < -1e-4, ray[..., 2], np.nan)
    x, y = cam.eye[0] + far * ray[..., 0], cam.eye[1] + far * ray[..., 1]
    wide = np.maximum(.05, far / cam.f * .9)           # lines never thinner than a pixel or two
    img = np.full((VH, VW, 3), (128, 118, 108), np.uint8)
    img[~np.isnan(far)] = (84, 104, 66)
    img[(x > 0) & (x < L) & (y > 0) & (y < W)] = (92, 122, 62)
    m, box = W / 2, 6
    lines = ((np.abs(x) < wide) | (np.abs(x - L) < wide) | (np.abs(x - L / 2) < wide)) & (y > 0) & (y < W)
    lines |= ((np.abs(y) < wide) | (np.abs(y - W) < wide)) & (x > 0) & (x < L)
    lines |= np.abs(np.hypot(x - L / 2, y - m) - 3) < wide
    for d in (x, L - x):
        lines |= (np.abs(d - box) < wide) & (np.abs(y - m) < 6) | (np.abs(np.abs(y - m) - 6) < wide) & (d > 0) & (d < box)
    img[lines] = (235, 235, 235)
    noise = np.random.default_rng(0).integers(-6, 7, (VH, VW, 1))
    return np.clip(img + noise, 0, 255).astype(np.uint8)


def goal(img, cam, x):
    p = [cam(x, W / 2 + s * G / 2, z)[:2] for s, z in ((-1, 0), (-1, GH), (1, GH), (1, 0))]
    cv2.polylines(img, [np.array(p, np.int32)], False, (250, 250, 250), 5 if x == 0 else 2, cv2.LINE_AA)


def person(img, cam, x, y, i, phase):
    u, v, s = cam(x, y)
    top = cam(x, y, 1.75)[1]
    h, w = v - top, .46 * s
    shirt = BIB if i < T else SHIRTS[i - T]
    P = lambda a, b: (round(a * 16), round(b * 16))
    swing = .16 * s * math.sin(phase)
    for d in (-1, 1):
        cv2.line(img, P(u + d * .09 * s, v - .47 * h), P(u + d * swing, v - .02 * h), (45, 38, 36), max(2, int(.13 * s)), cv2.LINE_AA, 4)
    cv2.rectangle(img, P(u - w / 2, v - .84 * h), P(u + w / 2, v - .42 * h), shirt, -1, cv2.LINE_AA, 4)
    cv2.circle(img, P(u, v - .92 * h), round(.13 * s * 16), (90, 120, 170), -1, cv2.LINE_AA, 4)


def detections(cam, players, ball, rng):
    """Stands in for the AI detector, which is trained on real people and can't
    read cartoon ones reliably. Makes the mistakes a real one makes: misses
    anyone mostly hidden, wobbles by a couple of pixels, and often loses the
    ball when it is small or behind someone. These rates are guesses."""
    boxes = []
    for x, y in players:
        u, v, s = cam(x, y)
        boxes.append((u - .3 * s, cam(x, y, 1.75)[1], u + .3 * s, v))
    order = np.argsort([-cam(*p)[2] for p in players])           # nearest the camera first
    found = []
    for n, i in enumerate(order):
        a = boxes[i]
        cover = [(max(0, min(a[2], b[2]) - max(a[0], b[0])) / (a[2] - a[0])) * (max(0, min(a[3], b[3]) - max(a[1], b[1])) / (a[3] - a[1]))
                 for b in (boxes[j] for j in order[:n])]
        if max(cover, default=0) > .65 or not 0 < (a[0] + a[2]) / 2 < VW or a[3] > VH or rng.random() < .04:
            continue
        found.append(np.array(a) + rng.normal(0, 1.3, 4))
    u, v, s = cam(*ball)
    size = .22 * s
    hidden = any(b[0] < u < b[2] and b[1] < v < b[3] and cam(*p)[2] > s * 1.005 for b, p in zip(boxes, players))
    seen = [] if hidden or not 0 < u < VW or rng.random() > np.interp(size, [4, 8, 16], [.45, .75, .92]) else \
        [[u + rng.normal(0, .8), v + rng.normal(0, .8), .5]]
    if rng.random() < .04:                      # now and then something else looks like a ball
        q = cam(rng.uniform(5, L), rng.uniform(0, W))
        seen.append([q[0], q[1], .2])
    return found, seen


def main(seconds=120, seed=12, out="demo", eye=(-3.0, W / 2, 4.5), zoom=800, aim=.32, view="end"):
    out = Path(out)
    out.mkdir(exist_ok=True)
    import imageio_ffmpeg
    cam, game = Camera(eye, zoom, aim), Game(seed)
    bg = background(cam)
    p = subprocess.Popen([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24",
                          "-s", f"{VW}x{VH}", "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "veryfast",
                          "-crf", "23", "-pix_fmt", "yuv420p", str(out / "demo.mp4")], stdin=subprocess.PIPE)
    where, dist, people, balls, rng = [], np.zeros(N), [], [], np.random.default_rng(seed)
    for f in range(int(seconds * FPS)):
        game.step(f)
        dist += np.linalg.norm(game.v, axis=1) / FPS
        img = bg.copy()
        goal(img, cam, L)
        bx, by, bs = cam(*game.ball, .11)
        for y, i in sorted([(cam(*game.p[i])[2], i) for i in range(N)] + [(cam(*game.ball)[2], -1)]):
            if i < 0:
                cv2.circle(img, (round(bx * 16), round(by * 16)), round(max(3.2, .13 * bs) * 16), (250, 250, 250), -1, cv2.LINE_AA, 4)
            else:
                person(img, cam, *game.p[i], i, dist[i] * 4)
        goal(img, cam, 0)          # the near goal is between the camera and everyone
        p.stdin.write(img.tobytes())
        if f % 2 == 0:
            a, b = detections(cam, game.p, game.ball, rng)
            people += [[f, *q] for q in a]
            balls += [[f, *q] for q in b]
        where.append([[round(float(v), 2) for v in q] for q in game.p] + [[round(float(v), 2) for v in game.ball]])
    p.stdin.close()
    p.wait()
    a, b = W / 2 - G / 2, W / 2 + G / 2
    marks = {"corner_far_right": (L, 0), "half_far": (L / 2, 0), "half_near": (L / 2, W),
             "corner_near_right": (L, W), "left_post_far": (0, a), "left_post_near": (0, b)}
    marks = {k: list(cam(*v)[:2]) for k, v in marks.items()}
    np.savez_compressed(out / "detections.npz", people=np.array(people, np.float32), balls=np.array(balls, np.float32))
    json.dump({"names": NAMES, "length": L, "width": W, "goal_width": G, "view": view, "marks": marks,
               "bib_click": [cam(*where[0][4], 1.15)[0], cam(*where[0][4], 1.15)[1]],
               "events": game.events, "positions": where}, open(out / "truth.json", "w"))
    return out


if __name__ == "__main__":
    a = [int(v) for v in sys.argv[1:]]
    print("Saved to", main(*a))
