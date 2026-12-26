"""All the settings you might want to tweak live here."""
from pathlib import Path
import os

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("CAGESCORE_DATA", ROOT / "data"))
MODELS = ROOT / "models"

FPS = 25              # every upload is converted to this constant frame rate
MAX_HEIGHT = 1080     # and scaled down to this height
STEP = 2              # look at every 2nd frame (12.5 looks per second)

DETAIL = "auto"       # "sharp" (1920 wide), "fast" (1280 wide) or "auto" (sharp on a graphics card)
PLAYER_CONF = 0.25
BALL_CONF = 0.12
