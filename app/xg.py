"""Expected goals from where the shot was taken.

Logistic regression on distance and the angle the goal takes up. The angle uses
the real goal size, so small goals are handled too. The default numbers are
hand-picked to look sensible, NOT trained. To use your own model, save its
coefficients to models/xg.json:
  {"intercept": .., "distance": .., "angle": ..}   (metres and radians)
"""
import json
import math
from . import config

DEFAULT = {"intercept": -1.9, "distance": -0.09, "angle": 2.4}


def coefficients():
    f = config.MODELS / "xg.json"
    return json.loads(f.read_text()) if f.exists() else DEFAULT


def features(x, y, goal_x, width, goal_width):
    dx, dy = abs(goal_x - x), y - width / 2
    a = math.atan2(dy + goal_width / 2, dx) - math.atan2(dy - goal_width / 2, dx)
    return math.hypot(dx, dy), abs(a)


def xg(x, y, goal_x, width, goal_width):
    d, a = features(x, y, goal_x, width, goal_width)
    c = coefficients()
    return 1 / (1 + math.exp(-(c["intercept"] + c["distance"] * d + c["angle"] * a)))
