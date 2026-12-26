"""Finds people and the ball in a frame.

YoloDetector is the real one. It runs a YOLO11 model through ONNX Runtime. On
Windows that uses DirectML, which works on AMD, NVIDIA and Intel graphics cards.
SavedDetector only exists for the demo match.
Both return (people, balls): people Nx4 boxes, balls Mx3 (x, y, confidence).
"""
import ast
import contextlib
import io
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
        return s, True, t
    s = open_model(model_file(False))
    return s, False, seconds_per_look(s, 1)


class YoloDetector:
    def __init__(self):
        self.net, gpu, self.speed = best_session()
        i = self.net.get_inputs()[0]
        self.input, (self.h, self.w) = i.name, i.shape[2:]
        names = {str(v).lower(): int(k) for k, v in ast.literal_eval(self.net.get_modelmeta().custom_metadata_map["names"]).items()}
        self.person = [names[n] for n in ("person", "player", "goalkeeper") if n in names]
        self.ball = [names[n] for n in ("sports ball", "ball") if n in names]
        self.label = "your graphics card" if gpu else "your processor"
        print(f"Using {self.label}: {1 / self.speed:.0f} looks a second at {self.w} x {self.h}")

    def __call__(self, frame, n=0):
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
        b, p = pick(self.ball, config.BALL_CONF)
        return people, np.column_stack([(b[:, 0] + b[:, 2]) / 2, b[:, 3], p])


class SavedDetector:
    """Replays saved detections. Only the demo match uses this. Its players are
    cartoons, so tools/make_demo.py writes detections with realistic mistakes."""
    label = "saved demo data"

    def __init__(self, path):
        d = np.load(path)
        self.people, self.balls = d["people"], d["balls"]

    def __call__(self, frame, n=0):
        return (self.people[self.people[:, 0] == n][:, 1:].astype(float),
                self.balls[self.balls[:, 0] == n][:, 1:].astype(float))
