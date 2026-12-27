"""The regulars: reading a pasted list, and the rating on player cards."""
import re

POSITIONS = ("ATT", "MID", "DEF")
HEAD = re.compile(r"^\W*(?:best\s+)?(attack|forward|striker|midfield|defen[cd]e?|att|mid|def)(?:er|ers|s)?\W*$", re.I)


def tidy(name):
    """Collapses spaces and gives each word a capital, leaving the rest alone."""
    return " ".join(w[0].upper() + w[1:] for w in str(name).split())[:40].strip()


def read_list(text):
    """One name a line. A line that only says attacker, midfielder or defender
    sets the position for the names under it. Returns [(name, position)]."""
    out, seen, pos = [], set(), None
    for line in text.splitlines():
        h = HEAD.match(line)
        if h:
            pos = {"m": "MID", "d": "DEF"}.get(h[1][0].lower(), "ATT")
            continue
        name = tidy(line.strip(" \t,;-*•"))
        if name and name.lower() not in seen:
            seen.add(name.lower())
            out.append((name, pos))
    return out


# slot 0 is in goal, then the rest go from the back to the front of the formation
SLOTS = [f"{side}{i}" for side in "bn" for i in range(11)]        # b for bibs, n for non-bibs
# by how many are on a side, usual one first. report.js has the same list
FORMATIONS = {
    5: ("2-1-1", "1-2-1", "1-1-2"),
    6: ("2-2-1", "3-1-1", "1-3-1", "2-1-2"),
    7: ("3-2-1", "2-3-1", "2-2-2", "3-1-2", "1-3-2"),
    8: ("3-3-1", "2-4-1", "4-2-1", "3-2-2", "2-3-2"),
    9: ("3-3-2", "3-4-1", "4-3-1", "2-4-2", "3-2-3"),
    10: ("4-4-1", "4-3-2", "3-4-2", "3-5-1", "3-3-3"),
    11: ("4-4-2", "4-3-3", "4-5-1", "3-5-2", "3-4-3", "5-3-2", "5-4-1"),
}
USUAL = FORMATIONS[7][0]
SHAPES = [s for sizes in FORMATIONS.values() for s in sizes]
START = 60


def card(history):
    """One number for a player card. Everyone starts on 60 and moves with their
    match ratings. The first few games move it less, so one good night doesn't
    make anyone a 95."""
    n = len(history)
    by = 12 * (sum(g["rating"] for g in history) / n - 6) if n else 0
    form = sum(g["rating"] for g in history[:3]) / 3            # newest first
    return {"overall": round(min(99, max(35, START + by * n / (n + 2)))),
            "form": "On fire" if n > 2 and form >= 7.5 else "Gone cold" if n > 2 and form < 5.8 else ""}
