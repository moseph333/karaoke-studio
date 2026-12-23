"""Why a song failed, as one of a dozen causes, and the step it failed at, in words.

A failed song keeps the failing step's own error text (yt-dlp's, FFmpeg's, the song lookup's),
which is different for every video: the same YouTube trouble then reads as twenty reasons on
the Server stats page, and an alert throttled by that text would be sent twenty times.
``classify`` reads the text for what happened, in the order the failed screen does
(``frontend/src/utils/processingErrors.ts``): the first rule that matches wins, so the
specific reasons come before the general ones.

``tells_owner`` says whether a cause is the server's to look at. A link that was a live
stream, a playlist or a private video, a recording longer than the server downloads and a
song the restart cut off (which the server starts again by itself) are answered on the failed
screen and need nobody else.
"""

import re
from typing import NamedTuple


class Cause(NamedTuple):
    id: str
    # What the Server stats page and an alert call it
    words: str
    # Whether an alert is sent for it
    tells_owner: bool
    pattern: re.Pattern[str] | None


def _cause(cause_id: str, words: str, tells_owner: bool, pattern: str) -> Cause:
    return Cause(cause_id, words, tells_owner, re.compile(pattern, re.IGNORECASE))


OTHER = Cause("other", "Something else went wrong", True, None)

CAUSES: tuple[Cause, ...] = (
    _cause("restart", "The server restarted", False, r"interrupted by a server restart"),
    _cause(
        "not_one_song",
        "The link was not one song",
        False,
        r"is a live stream|minutes long\. the longest this server downloads"
        r"|the longest album this server downloads|holds \d+ recordings"
        r"|the album (?:file )?this song came from (?:is gone|was deleted)"
        r"|has no song at that link|could not read the song's title",
    ),
    _cause(
        "youtube_format",
        "YouTube would not hand over the audio",
        True,
        r"requested format is not available|no video formats found|only images are available",
    ),
    _cause("no_match", "No YouTube upload matched the song", True, r"could not find .* on youtube"),
    _cause("private", "The video is private, removed or blocked", False, r"\bprivate\b"),
    _cause(
        "youtube_sign_in",
        "YouTube asked for a sign-in",
        True,
        r"age[- ]restrict|confirm your age|sign in to confirm|not a bot|log ?in required",
    ),
    _cause(
        "site_sign_in",
        "The site asked for a sign-in or a password",
        False,
        r"logged[- ]in|--cookies|protected by a password|--video-password",
    ),
    _cause(
        "private",
        "The video is private, removed or blocked",
        False,
        r"\b(?:in|from) your (?:country|region)\b|geo[- ]?(?:restrict|block)"
        r"|video (?:is )?unavailable|this (?:video|content) is(?:n['\u2019]t| not) available"
        r"|has been removed|no longer available|does not exist"
        r"|account.{0,20}terminated|http error 404",
    ),
    _cause(
        "disk",
        "The disk is full",
        True,
        r"no space left|disk (?:is )?(?:almost )?full|not enough (?:free )?(?:disk )?space"
        r"|out of room",
    ),
    _cause(
        "separation",
        "Separating the vocals failed",
        True,
        r"no separation engine|stem separation|\bdemucs\b|roformer"
        r"|separation (?:timed out|stalled|failed)|out of memory|\bcuda\b|separated stem",
    ),
    _cause(
        "audio",
        "The audio could not be read",
        True,
        r"ffmpeg|could not (?:read|decode)|invalid data|unsupported|not found or empty",
    ),
    _cause(
        "youtube_search",
        "The server could not search YouTube",
        True,
        r"youtube search failed",
    ),
    # A 403 to the download itself is YouTube turning the server away. After the search,
    # as on the failed screen: a search refused with 403 is a failed search
    _cause(
        "youtube_format",
        "YouTube would not hand over the audio",
        True,
        r"http error 403|403:? forbidden",
    ),
    # The server's own deadline on a download (DOWNLOAD_TIMEOUT_SEC), not a lost connection
    _cause(
        "download_slow",
        "The download was too slow and was stopped",
        True,
        r"download took longer than",
    ),
    _cause(
        "network",
        "The download did not get through",
        True,
        r"timed? ?out|connection|network|temporar|too many requests|http error (?:429|5\d\d)"
        r"|unable to download|name resolution",
    ),
)

_BY_ID = {cause.id: cause for cause in (*CAUSES, OTHER)}

# A song's status while it is made, as the step is called when it failed there
STEPS = {
    "queued": "waiting to start",
    "processing": "starting",
    "downloading": "downloading",
    "separating": "separating the vocals",
    "fetching_lyrics": "finding the lyrics",
    "aligning": "timing the lyrics",
    "mixing": "mixing",
}


def classify(error: object) -> str:
    """The id of the cause an error text reads as; ``other`` for one no rule knows and for
    no text at all."""
    text = error if isinstance(error, str) else ""
    for cause in CAUSES:
        if cause.pattern is not None and cause.pattern.search(text):
            return cause.id
    return OTHER.id


def cause(cause_id: object) -> Cause:
    """The cause by its id; ``other`` for an id this version does not know."""
    return _BY_ID.get(cause_id if isinstance(cause_id, str) else "", OTHER)


def step_words(step: object) -> str:
    """The step in words ("downloading"), or "" when the song did not say where it was."""
    return STEPS.get(step if isinstance(step, str) else "", "")
