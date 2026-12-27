<div align="center">

<img src="desktop/build/icon.png" width="96" alt="CageScore logo">

# CageScore

**Player ratings and match stats for casual football, from one phone video.**

[![Release](https://img.shields.io/github/v/release/Nuhur/CageScore?color=22d46f&label=release)](https://github.com/Nuhur/CageScore/releases/latest)
[![Tests](https://github.com/Nuhur/CageScore/actions/workflows/tests.yml/badge.svg)](https://github.com/Nuhur/CageScore/actions/workflows/tests.yml)
![Platform](https://img.shields.io/badge/platform-Windows-3f5bff)
[![Licence](https://img.shields.io/badge/licence-AGPL--3.0-555)](LICENSE)

[Download](https://github.com/Nuhur/CageScore/releases/latest) &nbsp;&nbsp; [Guide](docs/guide.md) &nbsp;&nbsp; [Accuracy](docs/accuracy.md) &nbsp;&nbsp; [Update log](CHANGELOG.md)

<img src="docs/images/match.webp" width="900" alt="Match page with the score, both line-ups with player ratings, and the player of the match">

</div>

CageScore is a Windows app that turns a recording of a casual football game into the kind of match page professional games get. It follows the players and the ball, then works out the score, who scored, who set it up, and a rating for everyone.

It isn't tied to one team size: there are 5, 7 and 11-a-side pitches to pick from, and any number of players can be named and tracked. The team builder goes up to 7 a side for now, and 7-a-side is what it's been tested on most.

Everything runs on the PC, using the graphics card. Videos are never uploaded anywhere.

## Features

- **Player ratings** out of 10, with a breakdown of what moved them up or down
- **Score, scorers and assists** worked out from the video, with a quick fix if any are wrong
- **Key moments**: goals, assists, saves and big misses, each one ready to watch
- **Shot map, heatmaps and xG** for each match
- **Player cards** that go from bronze to gold with form across the season
- **Team builder** with drag and drop, formations and a kick-off countdown
- **Sharing**: a ratings picture for the group chat, a highlights video and a match page

## Screenshots

<table>
<tr>
<td width="50%"><img src="docs/images/setup.webp" alt="Naming players on the video and on a bird's eye view"><br><b>Name the players once</b><br>Click each person on the video or the bird's eye view, and it follows them from there.</td>
<td width="50%"><img src="docs/images/shots.webp" alt="Shot map next to the player of the match"><br><b>Shot map and heatmaps</b><br>Bigger circles are better chances. Solid ones went in.</td>
</tr>
<tr>
<td><img src="docs/images/teams.webp" alt="Two teams of player cards on a pitch"><br><b>Pick the teams</b><br>Drag players onto bibs or non-bibs, and set the date and kick-off.</td>
<td><img src="docs/images/players.webp" alt="Bronze, silver and gold player cards"><br><b>Player cards</b><br>Everyone starts on 60 and moves with how they play.</td>
</tr>
</table>

<div align="center">
<img src="docs/images/moments.webp" width="900" alt="Key moments with the goals and assists, and the match awards">
</div>

The screenshots use the built-in demo match, with made-up players.

## Install

1. Download `CageScore-Setup` from the [latest release](https://github.com/Nuhur/CageScore/releases/latest) and run it.
2. The app isn't signed, so Windows may show a warning. Click **More info**, then **Run anyway**.
3. Open CageScore and load the demo match to have a look around.

It needs Windows and works best with a dedicated AMD, NVIDIA or Intel graphics card. New versions are offered when the app opens, and matches are kept through updates.

## How a match works

1. **Set up the game** with a date, a location and two teams. This can be skipped.
2. **Film it** on one phone, up high in a corner of the pitch. One team needs green bibs.
3. **Add the video**, line up the pitch with four clicks and name the players.
4. **Let it track.** The ratings, stats and key moments are there when it finishes.

The [guide](docs/guide.md) covers every step, plus where to put the camera and which settings to use.

## Accuracy

| Test | Result |
|---|---|
| Ball found, daytime amateur match | 87%, with 10% of marks wrong |
| Ball is the first choice, floodlit match filmed on a phone | 86% |
| Shots found, computer-made match filmed from a corner | 6 of 6 |
| Right name on each player, same match | 93% |

Shots and goals are the strong part. Passes, dribbles and tackles are a rough guide, so they only move a rating slightly. Very dark pitches are still hard. The [accuracy page](docs/accuracy.md) has every test, how it was measured and where it falls short.

## Under the hood

Python, FastAPI and SQLite, with a plain JavaScript front end in an Electron window. The models run through ONNX Runtime and DirectML.

<details>
<summary>What each part does</summary>

| Step | File | Idea |
|---|---|---|
| Find people | `app/detect.py` | YOLO11 on ONNX Runtime (DirectML) |
| Find the ball | `app/detect.py` | Small network trained on real matches, looking at three frames at once |
| Follow the ball | `app/tracker.py` | Best path through every likely spot, by dynamic programming |
| Pixels to metres | `app/pitch.py` | Homography from clicked landmarks |
| Name everyone | `app/cast.py` | People found on one frame, then tied to the tracks by position |
| Bibs or not | `app/teams.py` | Colour distance to the bibs that were named, compared with the grass around each player |
| Follow players | `app/tracker.py` | Kalman filter and Hungarian matching, with noise that grows with distance |
| Who was in goal | `app/keepers.py` | Whoever stays nearest the goal for a minute or more |
| Keep names right | `app/identity.py` | Links tracks by reach, clothes and who is missing, or asks |
| Suggest moments | `app/events.py` | Possession spells, then rules for each change |
| xG | `app/xg.py` | Logistic regression on distance and goal angle |
| Ratings | `app/ratings.py` | Points per action from a 6.0 start |
| Player cards | `app/squad.py` | One rating from every game, starting from 60 |
| Highlights | `app/talk.py` | Awards for the match, and which moments make the video |

</details>

<details>
<summary>Changing how it works</summary>

- **Rating points:** the `POINTS` table in `app/ratings.py`.
- **Your own xG model:** put its coefficients in `models/xg.json` (format in `app/xg.py`). The built-in numbers are hand-picked, not trained.
- **A better detector:** export a YOLO model trained on football to ONNX, save it as `models/football.onnx`, and it is used automatically.
- **Speed or accuracy:** `DETAIL` in `app/config.py`. Graphics cards use the sharp setting, processors the fast one.

</details>

## Development

```
pip install -r requirements.txt pytest httpx
python serve.py                 # opens at http://127.0.0.1:8000
python -m pytest tests
```

For the desktop window, run `npm install` and `npm start` inside `desktop`.

To release a new version, change `version` in `desktop/package.json`, add what changed to `CHANGELOG.md` and push to `main`. GitHub builds the installer and publishes it, and installed copies then offer the update.

## Licence and credits

CageScore is under [AGPL-3.0](LICENSE), because it uses YOLO11 from Ultralytics, which is under the same licence.

- **Training footage:** [TeamTrack](https://huggingface.co/datasets/trackbench/teamtrack) under the MIT licence, and [box2boxcam](https://huggingface.co/datasets/Totorotibo84/box2boxcam-football-ball-detection-dataset) by Thibault Gillard and [SoccerTrack v2](https://huggingface.co/datasets/trackbench/soccertrack_v2), both under CC BY 4.0. The pictures were cropped and altered for training.
- **Font:** Archivo, under the SIL Open Font License.
- **Icons:** football, boot and star from [Material Design Icons](https://pictogrammers.com) by Pictogrammers, under Apache 2.0.
