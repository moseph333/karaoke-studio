"""A song a karaoke night is about to sing is left as it is.

The studio and a show share one library, and whoever has the studio need not know a show is
on: deleting a song, or re-making its stems (which deletes the mixes of the old ones when it
ends), takes away the file a host screen is playing or is about to. So both are refused, with
the reason in plain words, while a show that is on has the song on stage, waiting in its
queue or signed up for (``show_night.holds_song``), and allowed again once it has been sung
or the show is over.

Nothing else is held: lyric edits and a re-timing change what the next singer reads, which is
what somebody fixing a song before its turn is after, and the host screen reads a song once,
when it starts.
"""

from backend.services import show_night

DELETE = "Delete it"
REMAKE_STEMS = "Re-make its stems"


def reason(proj: dict, doing: str) -> str | None:
    """Why the song cannot be changed that way now (``doing``: DELETE or REMAKE_STEMS, the
    words the answer goes on with), or None when no show needs it."""
    held = show_night.holds_song(str(proj.get("id") or ""), str(proj.get("track_id") or ""))
    if held == "stage":
        return (
            f"This song is being sung at a karaoke night right now. {doing} when it has been sung."
        )
    if held == "queue":
        return (
            "A singer is waiting to sing this song at a karaoke night. "
            f"{doing} when it has been sung, or take it off the show's queue first."
        )
    return None
