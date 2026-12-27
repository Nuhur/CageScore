<img src="desktop/build/icon.png" width="96" alt="CageScore logo">

# CageScore

Player ratings and match stats for amateur small-sided football. Film a game, add the video, and get everyone's rating, shots, goals, heatmaps and season stats.

Everything runs on the PC, using the graphics card. Videos are never uploaded anywhere.

## Install (Windows)

Download `CageScore-Setup` from the [latest release](https://github.com/Nuhur/CageScore/releases/latest) and run it. Windows may warn you because the app isn't signed: click **More info**, then **Run anyway**. Ctrl and + or - changes the size of everything. To pin it, right-click its taskbar icon and choose **Pin to taskbar**.

It checks for new versions when it opens and installs them when you say so. Matches are kept in `%APPDATA%\CageScore\data` and survive updates. 4K games keep the original video too, so an hour can take 15 GB or more until the video is deleted.

## Using it with a real match

1. **Set up a game.** Before playing, pick the date, kick-off, location and both teams. This step can be skipped for a match that's already been played.
2. **Add the video.** Afterwards, drop the video in. It's matched to the game by when it was filmed.
3. **Line up the pitch.** Click four points it asks for, and drag any dot until the white lines fit. Next time it remembers the camera spot.
4. **Name the players.** It finds a moment where everyone can be seen. Click each person and pick their name, on the video or in the bird's eye view. Then start tracking, which is the slow part. It uses the graphics card through DirectML, so AMD, NVIDIA and Intel cards all work on Windows. If it loses track of someone, it asks. It also works out who was in goal and when, which is worth checking, because goals and saves count for whoever was in goal at the time.
5. **Match page.** Ratings and stats are there as soon as tracking finishes. It works out the score, who scored, who set it up and when. If the score's wrong, press Score wrong?, and it shows the likeliest clips to pick from. Key moments lists every goal, assist, save and big miss, and each one can be watched or changed.
6. **Share it.** Copy picture puts the ratings in one image for the group chat, and Save highlights video cuts the goals and best chances into one clip.
7. **Clear the space.** Delete the video and the stats and highlights stay. Or put it on YouTube and paste the link, and the key moments on the shared page open it at the right second.

The Review page is optional. It has every moment it found, for anyone who wants to go through them. Adding one while watching is G (goal), S (shot), P, D or T.

## Players

Paste everyone in on the Players page, one name a line, with Attackers, Midfielders or Defenders above each group. Each player gets a card with one rating. Everyone starts on 60 and goes up or down with how they play. The first few games count for less, so one good night doesn't make anyone a 95. Up to 69 is bronze, 70 is silver and 80 is gold. A rating can also be set by hand under Edit on the player's page. Names and photos stay on the PC.

On the Teams page, drag players onto bibs or non-bibs. They line up 3-2-1 with a keeper, each in their own position where there's room. Each side can also play 2-3-1, 2-2-2, 3-1-2 or 1-3-2, by picking it or by dragging someone forward or back. Save it with a date and kick-off and the teams wait there for the video.

## Filming tips

- Best spot with one phone: a corner where two fences meet, about 3 m up, 2 m back from the lines. It's the only place that fits a whole 44 x 27 m pitch in one shot.
- Use the widest lens, 0.5x on most phones, and tilt it about 25° down towards the far corner.
- Film in 4K at 25 fps. On an iPhone that needs Show PAL Formats turned on. Turn HDR video off.
- At night, pick the corner with a floodlight behind the camera, and lock the exposure before kick-off.
- Don't move or zoom the camera once the game starts. A fence that shakes counts as moving.
- Bibs need to be green. Bright ones help, and everyone should know they're being filmed.

## How it works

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

The server is FastAPI with SQLite and the front end is plain JavaScript. `desktop/` wraps them in an Electron window with its own copy of Python, so nothing else needs installing.

## How good is it?

**Finding the ball on real footage.** Ten clips kept out of the training, from an amateur 11-a-side match filmed from the side.

| | Ball found | Marks that were wrong |
|---|---|---|
| Version 1.0.0, 3 clips | 19% | 67% |
| Version 1.1.0, all 10 clips | 81% | 15% |
| Version 1.1.1, all 10 clips | 86% | 11% |
| Version 1.7.0, all 10 clips | 87% | 10% |
| Version 1.1.1, same clips darkened to look like night | 78% | 18% |
| Version 1.7.0, same clips darkened | 79% | 15% |

Filming in 4K makes a big difference when the ball is far away. On one clip where it was 4 pixels wide at 1080p, using the 4K original took it from 7 right out of 75 to 74.

**On a small-sided game filmed from a low corner**, 59 frames from clips kept out of the training. The frames were picked from ones where the ball was spotted at least once, so this shows how well it chooses, not how often the ball can be seen.

| | Real ball was its first choice |
|---|---|
| Version 1.6.0 | 42% |
| Ignoring litter | 64% |
| Version 1.7.0, after training on it too | 93% |

**On a real floodlit game filmed on a phone**, 99 frames with the ball in view from a match kept out of the training. These are single photos, so the ball's movement between frames was made up.

| | Real ball was its first choice |
|---|---|
| Version 1.6.0 | 49% |
| Version 1.7.0 | 86% |

The darkened score comes from daytime clips made dark and grainy. Very dark pitches are still hard: on one badly lit match the ball was its first choice in about a third of frames.

**Everything else** is measured on computer-made 7-a-side matches where the right answers are known (`tools/make_demo.py`, `tools/check_demo.py`).

| 2 minute match, camera 3 m up | Corner | Behind the goal |
|---|---|---|
| Shots found | 6 of 6 | 4 of 6 |
| Dribbles found | 7 of 13 | 7 of 13 |
| Passes found | 8 of 29 | 5 of 29 |
| Tackles found | 0 of 9 | 2 of 9 |
| Right name on the dot, after all checks | 93% | 97% |

Shots and goals are the strong part. Dribbles, passes and tackles are a rough guide, so together they can only move a rating by about 1.2. Interceptions don't count unless they've been checked.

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

Licensed under AGPL-3.0, because it uses YOLO11 from Ultralytics, which is under the same licence. The Archivo font is under the SIL Open Font License. The football, boot and star icons are from [Material Design Icons](https://pictogrammers.com) by Pictogrammers, under Apache 2.0.

The ball finder is trained on [TeamTrack](https://huggingface.co/datasets/trackbench/teamtrack), an open dataset of amateur team sports under the MIT licence. For night games it's also trained on [box2boxcam](https://huggingface.co/datasets/Totorotibo84/box2boxcam-football-ball-detection-dataset) by Thibault Gillard and [SoccerTrack v2](https://huggingface.co/datasets/trackbench/soccertrack_v2), both under CC BY 4.0. Their pictures were cropped and altered for training.
