# Accuracy

[Back to the README](../README.md)

Every number here comes from footage kept out of the training, or from computer-made matches where the right answers are known.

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
