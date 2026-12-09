"""How long the singers in a show's line have to wait, roughly.

A guest who has signed up from their phone is told their place in the line
(``show_night.line``). A place says little about when: five singers ahead is twenty minutes
in one bar and forty in another. So their own songs also come with a guess in seconds, which
the phone words loosely ("About 15 minutes to go").

The guess is the songs ahead, each as long as its video or its library song says, with a
changeover after each: the applause, the next singer finding the stage, the host starting
the song. A song whose length nobody knows counts as an ordinary one. Of the song on stage
only what is left counts, where the host screen has said where it is
(``show_remote.song_left``), and half of it otherwise.

It is a guess and is worded as one. It knows nothing of a host who lets somebody jump the
line, a singer who cannot be found, or a break; and the line is only as the host screen last
saved it.
"""

from __future__ import annotations

from typing import Any

# A song whose length nobody knows (a video the search gave no length for)
SONG_SEC = 240.0
# From one song's end to the next one's start
BETWEEN_SEC = 75.0
# A length outside these is not a song's (a ten-hour video, a clip): it counts as SONG_SEC
SHORTEST_SONG_SEC = 30.0
LONGEST_SONG_SEC = 900.0


def song_sec(entry: dict[str, Any]) -> float:
    """How long a queue entry's song takes, in seconds."""
    duration = entry["source"].get("duration")
    if isinstance(duration, bool) or not isinstance(duration, int | float):
        return SONG_SEC
    return float(duration) if SHORTEST_SONG_SEC <= duration <= LONGEST_SONG_SEC else SONG_SEC


def waits(queue: list[dict[str, Any]], left: tuple[str, float] | None = None) -> dict[str, int]:
    """Seconds until each waiting entry of the queue is called up, by the entry's id.

    ``left`` is the entry on stage and how many seconds of its song are left, where that is
    known. With nobody on stage the head of the line waits for nothing. A singer on hold
    (they were called and were not there) has no wait to be told, and takes no time from the
    ones behind them: nobody knows when they will be back."""
    on_stage = next((e for e in queue if e["status"] == "playing"), None)
    at = 0.0
    if on_stage is not None:
        known = left is not None and left[0] == on_stage["id"]
        at = (max(0.0, left[1]) if known and left else song_sec(on_stage) / 2) + BETWEEN_SEC
    ahead: dict[str, int] = {}
    for entry in queue:
        if entry["status"] != "waiting" or entry.get("hold") is True:
            continue
        ahead[entry["id"]] = round(at)
        at += song_sec(entry) + BETWEEN_SEC
    return ahead
