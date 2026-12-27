"""Finds people and the ball in a frame.

YoloDetector is the real one. A YOLO11 model finds the people and BallFinder,
a small network trained on real matches, finds the ball. Both run through ONNX
Runtime. On Windows that uses DirectML, which works on AMD, NVIDIA and Intel
graphics cards. SavedDetector only exists for the demo match.
They return (people, balls): people Nx4 boxes, balls Mx3 (x, y, confidence).
"""
import ast
import contextlib
import io
import math
import time

import cv2
import numpy as np

from . import config


def model_file(gpu):
    """Your own football model if there is one, else the built-in one. A graphics
    card gets the sharper version, which looks at the full 1920 x 1080 picture
    instead of shrinking it, so a far away ball is still a few pixels wide."""
    own = config.MODELS / "football.onnx"
    if own.exists():
        return own
    size = config.DETAIL if config.DETAIL != "auto" else "sharp" if gpu else "fast"
    return config.MODELS / f"yolo11s_{size}.onnx"


def open_model(path, device=None):
    import onnxruntime as ort
    o = ort.SessionOptions()
    o.log_severity_level = 3
    if device is None:
        return ort.InferenceSession(str(path), o, providers=["CPUExecutionProvider"])
    o.enable_mem_pattern = False                  # DirectML needs both of these
    o.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    # asking for a card that isn't there prints a scary but harmless error, so hide it
    with contextlib.redirect_stdout(io.StringIO()):
        s = ort.InferenceSession(str(path), o, providers=[("DmlExecutionProvider", {"device_id": device}), "CPUExecutionProvider"])
    if s.get_providers()[0] != "DmlExecutionProvider":
        raise RuntimeError("no graphics card here")
    return s


def seconds_per_look(session, tries=3):
    i = session.get_inputs()[0]
    x = np.zeros(i.shape, np.float32)
    session.run(None, {i.name: x})                # the first run is always slow
    t = time.perf_counter()
    for _ in range(tries):
        session.run(None, {i.name: x})
    return (time.perf_counter() - t) / tries


def best_session():
    """Many PCs have two graphics chips: the real card and a weak one inside the
    processor. Windows can list either first, so time each and keep the fastest."""
    import onnxruntime as ort
    found = []
    if "DmlExecutionProvider" in ort.get_available_providers():
        for device in range(3):
            try:
                s = open_model(model_file(True), device)
                found.append((seconds_per_look(s), device, s))
            except Exception as e:
                if device:                        # past the end of the list
                    break
                print(f"Graphics card not used: {str(e).splitlines()[0][:120]}")
    if found:
        t, device, s = min(found, key=lambda f: f[0])
        return s, device, t
    s = open_model(model_file(False))
    return s, None, seconds_per_look(s, 1)


class BallFinder:
    """Looks at three frames at once: the one we want in colour, and the ones just
    before and after in grey, so a moving ball stands out even when it is a few
    dim pixels under floodlights. Returns the centre of each likely spot."""
    LIKELY = .15
    MOST = 40

    def __init__(self, path, device=None):
        self.net = open_model(path, device)
        i = self.net.get_inputs()[0]
        self.input, (self.h, self.w) = i.name, i.shape[2:]
        self.litter = np.zeros((0, 2))          # as fractions of the picture

    def __call__(self, frame, before, after, far=None):
        """far: the part of a 4K picture (x0, y0, x1, y1, as fractions) where the
        ball is so far off that shrinking to 1080p would lose it. That part gets a
        second look at full size."""
        H, W = frame.shape[:2]
        z = min(1, self.w / W, self.h / H)
        size = (round(W * z), round(H * z))
        layers = [frame, before, after]
        found = self._look(layers if z == 1 else [cv2.resize(c, size, interpolation=cv2.INTER_AREA) for c in layers]) / [z, z, 1]
        if far is not None and z < .8:
            x0, y0, x1, y1 = np.round(np.array(far) * [W, H, W, H]).astype(int)
            across, down = max(1, math.ceil((x1 - x0) / self.w)), max(1, math.ceil((y1 - y0) / self.h))
            for y in np.linspace(y0, max(y0, y1 - self.h), down).astype(int):
                for x in np.linspace(x0, max(x0, x1 - self.w), across).astype(int):
                    y, x = max(0, min(y, H - self.h)), max(0, min(x, W - self.w))
                    part = self._look([c[y:y + self.h, x:x + self.w] for c in layers])
                    found = np.vstack([found, part + [x, y, 0]])
            found = found[np.argsort(-found[:, 2])]
            keep = []
            for q in found:                       # the same ball seen in both looks
                if all(math.hypot(q[0] - k[0], q[1] - k[1]) > 10 / z for k in keep):
                    keep.append(q)
            found = np.array(keep[:self.MOST]).reshape(-1, 3)
        if len(self.litter) and len(found):
            gap = np.linalg.norm(found[:, None, :2] - self.litter[None] * [W, H], axis=2).min(1)
            found = found[gap > 11 * H / 1080]
        return found

    def learn_litter(self, looks, far=None):
        """Bits of rubbish, worn turf and lights look like a ball but never move. Given
        (frame, before, after) from all over the match, remembers every spot that keeps
        turning up in the same place. The camera has to stay still."""
        self.litter = np.zeros((0, 2))
        spots, n = [], 0
        for frame, before, after in looks:
            H, W = frame.shape[:2]
            spots += [(x / W, y / H, n, c) for x, y, c in self(frame, before, after, far)]
            n += 1
        if n < 12 or not spots:
            return
        spots = np.array(spots)
        left, out = np.ones(len(spots), bool), []
        for i in np.argsort(-spots[:, 3]):
            if not left[i]:
                continue
            near = np.hypot(*((spots[:, :2] - spots[i, :2]) * [W, H]).T) < 9 * H / 1080
            left &= ~near
            if len(set(spots[near, 2])) >= max(4, .2 * n):
                out.append(np.median(spots[near, :2], axis=0))
        self.litter = np.array(out).reshape(-1, 2)

    def _look(self, layers):
        h, w = layers[0].shape[:2]
        x = np.zeros((1, 5, self.h, self.w), np.uint8)
        for k, c in enumerate([*cv2.split(layers[0]), *layers[1:]]):
            x[0, k, :h, :w] = c
        heat = self.net.run(None, {self.input: x})[0][0, 0][:h // 4, :w // 4]
        top = np.where((heat == cv2.dilate(heat, np.ones((5, 5), np.uint8))) & (heat > self.LIKELY))
        order = np.argsort(-heat[top])[:self.MOST]
        v, u = top[0][order], top[1][order]
        return np.column_stack([u * 4 + 1.5, v * 4 + 1.5, heat[v, u]]).astype(float)


class YoloDetector:
    def __init__(self, ball=True):
        self.net, device, self.speed = best_session()
        i = self.net.get_inputs()[0]
        self.input, (self.h, self.w) = i.name, i.shape[2:]
        names = {str(v).lower(): int(k) for k, v in ast.literal_eval(self.net.get_modelmeta().custom_metadata_map["names"]).items()}
        self.person = [names[n] for n in ("person", "player", "goalkeeper") if n in names]
        self.ball = [names[n] for n in ("sports ball", "ball") if n in names]
        path = config.MODELS / "ball.onnx"
        self.ball_finder = BallFinder(path, device) if ball and path.exists() else None
        self.far = None
        self.label = "your graphics card" if device is not None else "your processor"
        print(f"Using {self.label}: {1 / self.speed:.0f} looks a second at {self.w} x {self.h}")

    def __call__(self, frame, n=0, before=None, after=None, full=None):
        """full: the same frame before it was shrunk to 1080p, if the video was sharper.
        before and after match full."""
        # shrink to fit, grey bars on the sides if the shape differs
        H, W = frame.shape[:2]
        z = min(self.w / W, self.h / H)
        nw, nh = round(W * z), round(H * z)
        left, top = (self.w - nw) // 2, (self.h - nh) // 2
        img = np.full((self.h, self.w, 3), 114, np.uint8)
        img[top:top + nh, left:left + nw] = frame if z == 1 else cv2.resize(frame, (nw, nh), interpolation=cv2.INTER_LINEAR)
        out = self.net.run(None, {self.input: cv2.dnn.blobFromImage(img, 1 / 255, swapRB=True)})[0][0]      # (4 + classes) x boxes

        def pick(classes, conf):
            p = out[[4 + c for c in classes]].max(axis=0)
            k = p >= conf
            b, p = out[:4, k].T, p[k]
            if not len(p):
                return np.zeros((0, 4)), p
            xy = b[:, :2] - b[:, 2:] / 2
            keep = np.asarray(cv2.dnn.NMSBoxes(np.hstack([xy, b[:, 2:]]).tolist(), p.tolist(), conf, .7)).reshape(-1)
            box = (np.hstack([xy, xy + b[:, 2:]])[keep] - [left, top, left, top]) / z
            return np.clip(box, 0, [W, H, W, H]), p[keep]

        people, _ = pick(self.person, config.PLAYER_CONF)
        if self.ball_finder:
            full = frame if full is None else full
            grey = cv2.cvtColor(full, cv2.COLOR_BGR2GRAY) if before is None or after is None else None
            balls = self.ball_finder(full, grey if before is None else before, grey if after is None else after, self.far)
            return people, balls / [full.shape[1] / W, full.shape[0] / H, 1]
        b, p = pick(self.ball, config.BALL_CONF)
        return people, np.column_stack([(b[:, 0] + b[:, 2]) / 2, b[:, 3], p])


class SavedDetector:
    """Replays saved detections. Only the demo match uses this. Its players are
    cartoons, so tools/make_demo.py writes detections with realistic mistakes."""
    label = "saved demo data"
    ball_finder = None

    def __init__(self, path):
        d = np.load(path)
        self.people, self.balls = d["people"], d["balls"]

    def __call__(self, frame, n=0, before=None, after=None, full=None):
        return (self.people[self.people[:, 0] == n][:, 1:].astype(float),
                self.balls[self.balls[:, 0] == n][:, 1:].astype(float))
