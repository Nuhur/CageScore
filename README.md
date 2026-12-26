<img src="desktop/build/icon.png" width="96" alt="CageScore logo">

# CageScore

Player ratings for your own football games. Film a match from the fence, add the video, and get ratings, a shot map, heatmaps and season stats for everyone who played.

It runs on your own PC and uses your graphics card. Videos are never uploaded anywhere.

## Install (Windows)

Download `CageScore-Setup` from the [latest release](https://github.com/Nuhur/CageScore/releases/latest) and run it. Windows may warn you because the app isn't signed: click **More info**, then **Run anyway**. To pin it, right-click its taskbar icon and choose **Pin to taskbar**.

It checks for new versions when it opens and installs them when you say so. Matches are kept in `%APPDATA%\CageScore\data` and survive updates.

## Using it with a real match

1. **Add a match** and pick where the camera was.
2. **Setup.** Click at least four points on the pitch, click someone's bib, and say which way the bibs attack.
3. **Find everyone.** The app follows each player and the ball. This is the slow part. It uses your graphics card through DirectML, so AMD, NVIDIA and Intel cards all work on Windows. 
4. **Who's who.** Add everyone's names, then click each player once near the start. If the app loses track of someone, it asks. It also works out who was in goal and when, so people can take turns. Check that list, because goals and saves count for whoever was in goal at the time.
5. **Moments.** Count or reject what it found. Add anything it missed with G (goal), S (shot), P, D or T while watching.
6. **Match page.** Ratings and stats. Save a copy to send to the group chat.

## Filming tips

- The sideline by the halfway line works best by a long way, if you can get the whole pitch in.
- Otherwise clip the camera high on the fence above a goal, pointing down the pitch, on a wide lens. In testing that halved the name questions compared with a 3 m tripod.
- Most of the picture should be pitch, not sky.
- Don't move or zoom the camera once the game starts. A fence that shakes counts as moving.
- 4K if your phone has it, bright bibs, and tell everyone they're being filmed.

## How it works

| Step | File | Idea |
|---|---|---|
| Find people and the ball | `app/detect.py` | YOLO11 on ONNX Runtime (DirectML) |
| Pixels to metres | `app/pitch.py` | Homography from clicked landmarks |
| Bibs or not | `app/teams.py` | Colour distance to the clicked bib |
| Follow players | `app/tracker.py` | Kalman filter and Hungarian matching, with noise that grows with distance |
| Who was in goal | `app/keepers.py` | Whoever stays nearest the goal for a minute or more |
| Keep names right | `app/identity.py` | Links tracks by reach, clothes and who is missing, or asks |
| Suggest moments | `app/events.py` | Possession spells, then rules for each change |
| xG | `app/xg.py` | Logistic regression on distance and goal angle |
| Ratings | `app/ratings.py` | Points per action from a 6.0 start |

The server is FastAPI with SQLite and the front end is plain JavaScript. `desktop/` wraps them in an Electron window with its own copy of Python, so nothing else needs installing.

## How good is it?

Measured on computer-made matches where the right answers are known (`tools/make_demo.py`, `tools/check_demo.py`). **It has not been measured on real match footage yet.**

| | Sideline (1 match, real YOLO detections) | Fence above goal, 4.5 m (2 matches, simulated detections) |
|---|---|---|
| Right name on the dot, after all checks | 99% | 89 to 97% |
| Shots found | 12 of 14 | 6 of 14 |
| Passes found | 17 of 24 | 21 of 55 |
| Tackles found | 2 of 2 | 3 of 12 |

Some suggestions are wrong too, mostly interceptions, which is why nothing counts until you say so.

## Changing things

- **Rating points:** the `POINTS` table in `app/ratings.py`.
- **Your own xG model:** put its coefficients in `models/xg.json` (format in `app/xg.py`). The built-in numbers are hand-picked, not trained.
- **A better detector:** export a YOLO model trained on football to ONNX, save it as `models/football.onnx`, and it is used automatically.
- **Speed or accuracy:** `DETAIL` in `app/config.py`. Graphics cards use the sharp setting, processors the fast one.

## Working on it

```
pip install -r requirements.txt pytest
python serve.py                 # opens at http://127.0.0.1:8000
python -m pytest tests
```

For the desktop window: `cd desktop`, `npm install`, `npm start`.

### Releasing a new version

1. Change `version` in `desktop/package.json`, and add what changed to `CHANGELOG.md`.
2. Commit and push to `main`. GitHub sees the new number, builds the installer and publishes it with those notes. Installed copies then update themselves.

Licensed under AGPL-3.0, because it uses YOLO11 from Ultralytics, which is under the same licence. The Archivo font is under the SIL Open Font License.
