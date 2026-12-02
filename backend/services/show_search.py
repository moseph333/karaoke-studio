"""Karaoke videos for a typed song: what a show's host and a guest's phone pick from.

YouTube lists a dozen uploads for any song, and they are not one thing to sing to: another
maker's backing track, a lower key, a piano arrangement, one half of a duet, with or without
backing vocals, the other artist's recording of the song, and now and then the record itself
with its singer on it. ``find`` searches YouTube for the typed words (with "karaoke" added)
and says of each video what a host needs to tell them apart before a singer is on stage:
its whole title, its channel, its length, how often it has been watched, and what its title
says about the version (``describe``).

Nothing here listens to a video. ``describe`` only reads the title and the channel, so it
says what the uploader wrote: a video it calls karaoke is one whose title or channel says so.
The ones that do not are listed last, since a search for a song with "karaoke" added still
finds the record and its lyric videos. The first line of a video's description, which the
search gives too, is read for what the title leaves out (most often "Original key"), with
care: a description as often names the other versions of the song as this one.

Each video also says how it would reach the stage (``show_videos.stage``): whether YouTube's
player will play it, a copy has to be fetched first, or it cannot play here at all. A host
then knows before picking, not when the singer is called.
"""

import logging
import re
from concurrent.futures import ThreadPoolExecutor, wait
from typing import Any

from backend.services import show_videos

logger = logging.getLogger("karaoke_backend")

FIRST_RESULTS = 12
MORE_RESULTS = 24
# A recording longer than this is a compilation or a stream, never one song to queue
MAX_SONG_SEC = 20 * 60
MAX_NOTES = 4
# YouTube is asked about every video of a search at once, and waited for this long in all:
# what it has not said by then is left unsaid, and the search answers
STAGE_WAIT_SEC = 2.5
STAGE_WORKERS = 12
_VIDEO_ID = re.compile(r"[0-9A-Za-z_-]{11}")

# --- Whether an upload is a karaoke video ----------------------------------------------------

_KARAOKE = re.compile(
    r"karaok|videoke|instrumental|backing\s+track|minus\s+one|カラオケ|노래방|\bktv\b", re.I
)
# The record itself, on a channel with "karaoke" in its name
_RECORD = re.compile(r"\bofficial\b|\(\s*audio\s*\)|\blyric\s+video\b", re.I)
# Somebody singing or teaching the song, whatever else the title says
_PERFORMANCE = re.compile(
    r"\b(?:sings|singing|sang|reaction|reacts|tutorial|lesson|audition)\b", re.I
)

# --- What a title says about the version -----------------------------------------------------

# A video of several keys names three or more of them, or says "all keys"; "Lower Female
# Key" is one key
_SEVERAL_KEYS = re.compile(
    r"\ball\s+keys\b|\b(?:(?:lower|higher|male|female|original)\b[\s,&/+]*(?:and\s+)?){3,}key",
    re.I,
)
# The minus and dash characters uploaders type, the hyphen last so it is no range in a class
_DASHES = "−–-"  # noqa: RUF001
# Read anywhere in a title: (what is said of the video, how the title says it). Within a
# group only the first that matches is said, so "no backing vocals" is not also "backing
# vocals"
_PHRASES: tuple[tuple[tuple[str, re.Pattern[str]], ...], ...] = (
    (
        (
            "Lower key",
            re.compile(
                rf"\blow(?:er(?:ed)?)?\s+(?:(?:fe)?male\s+)?key\b|\blower\s*[{_DASHES}]?\s*\d"
                rf"|\bkey\s*:?\s*[{_DASHES}]\s*\d"
                rf"|(?<![\w{_DASHES}])[{_DASHES}]\d\s*(?:key|semitones?|st\b|tones?|steps?)",
                re.I,
            ),
        ),
    ),
    (
        (
            "Higher key",
            re.compile(
                r"\bhigh(?:er)?\s+(?:(?:fe)?male\s+)?key\b|\bhigher\s*\+?\s*\d"
                r"|\bkey\s*:?\s*\+\s*\d"
                r"|\+\d\s*(?:key|semitones?|st\b|tones?|steps?)",
                re.I,
            ),
        ),
    ),
    (("Female key", re.compile(r"\bfemale\s+(?:key|version|ver\b)", re.I)),),
    (("Male key", re.compile(r"\bmale\s+(?:key|version|ver\b)", re.I)),),
    (("Original key", re.compile(r"\boriginal\s+key\b", re.I)),),
    (
        (
            "One part of a duet",
            re.compile(
                r"\bpart\s+only\b|\b(?:male|female|boy|girl)\s+(?:vocals?\s+)?only\b"
                r"|\byou\s+sing\b|\b(?:male|female)\s+part\b",
                re.I,
            ),
        ),
        ("Duet", re.compile(r"\bduet\b", re.I)),
    ),
    (
        (
            "No backing vocals",
            re.compile(
                r"\b(?:without|no|w/o)\s+(?:backing|backup|background|bg)\s+"
                r"(?:vocals?|voices?|chorus)\b",
                re.I,
            ),
        ),
        (
            "Backing vocals",
            re.compile(
                r"(?:\b|_)(?:backing|backup|background|bkgd|bg)\s+(?:vocals?|voices?|chorus)\b",
                re.I,
            ),
        ),
    ),
    (
        ("No guide melody", re.compile(r"\b(?:no|without)\s+guide\b", re.I)),
        (
            "Guide melody",
            re.compile(r"\bguide\s+melody\b|\(\s*melody\s*\)|\bwith\s+melody\b", re.I),
        ),
        (
            "Guide vocal",
            re.compile(
                r"\bvocal\s+guide\b|\bguide\s+vocals?\b|\bwith\s+(?:lead\s+)?vocals?\b"
                r"|\bfull\s+vocals?\b|\bwith\s+singer\b",
                re.I,
            ),
        ),
    ),
    (("Album version", re.compile(r"\balbum\s+(?:version|ver\b|edit)", re.I)),),
    (("Single version", re.compile(r"\bsingle\s+(?:version|ver\b|edit)", re.I)),),
    (("Radio edit", re.compile(r"\bradio\s+(?:version|edit)\b", re.I)),),
    (("Short version", re.compile(r"\bshort\s+(?:version|ver\b)|\btv\s+size\b", re.I)),),
    (("Sped up", re.compile(r"\bsped\s+up\b|\bnightcore\b", re.I)),),
)
# One word, which is as often part of a song's name ("Piano Man", "Live and Let Die", "Slow
# Hands"): read only where a title speaks of the version (``_version_text``)
_WORDS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("Piano", re.compile(r"\bpiano\b", re.I)),
    ("Acoustic", re.compile(r"\bacoustic\b|\bunplugged\b", re.I)),
    ("Jazz", re.compile(r"\bjazz\b", re.I)),
    ("Reggae", re.compile(r"\breggae\b", re.I)),
    ("Bossa nova", re.compile(r"\bbossa\b", re.I)),
    ("Slow", re.compile(r"\bslow(?:ed|er)?\b", re.I)),
    ("Live", re.compile(r"\blive\b", re.I)),
    ("Remix", re.compile(r"\bremix\b", re.I)),
    ("Extended", re.compile(r"\bextended\b", re.I)),
    ("Medley", re.compile(r"\bmedley\b|\bmashup\b", re.I)),
)

_OPEN, _CLOSE = "([{【「〔（", ")]}】」〕）"  # noqa: RUF001 (full-width brackets are in titles)
_BRACKETED = re.compile(
    f"[{re.escape(_OPEN)}]([^{re.escape(_OPEN + _CLOSE)}]*)[{re.escape(_CLOSE)}]"
)
_GAP = "\x00"
_PIPE = re.compile(r"[|｜]")  # noqa: RUF001
_DASH = re.compile(r"\s+[-–—•:/]+\s+|\s*//\s*")  # noqa: RUF001
_VERSION_WORD = re.compile(r"karaok|videoke|instrumental|\b(?:version|ver|cover|edit)\b", re.I)
# The words a part of a title is made of when it says nothing but the version ("Acoustic
# karaoke", "Piano Karaoke Version", "Karaoke with lyrics")
_VERSION_VOCABULARY = frozenset(
    re.findall(
        r"\S+",
        "karaoke karaokê karaoké videoke version ver instrumental hd hq lyrics lyric with w on "
        "screen and in the of style original key full band studio song songs track tracks "
        "backing video cover edit mix no without vocal vocals guide melody only male female "
        "lower higher low high piano acoustic unplugged jazz reggae bossa nova slow slowed "
        "slower live remix extended medley mashup duet smooth soulful easy",
    )
)
_LETTERS = re.compile(r"[^\W\d_]+")


def karaoke_query(words: str) -> str:
    """The words YouTube is searched with: the song, as a karaoke video."""
    return words if "karaoke" in words.lower() else f"{words} karaoke"


def _only_version_words(text: str) -> bool:
    words = _LETTERS.findall(text.casefold())
    return bool(words) and all(word in _VERSION_VOCABULARY for word in words)


def _version_text(title: str) -> tuple[str, str]:
    """The parts of a title that speak of the version and not of the song, as two texts.
    The first is certain: a part with a word like "karaoke" or "version" in it that is in
    brackets, follows a ``|`` or the last bracket, and a part between dashes made of such
    words alone. The second is what else is in brackets, which is nearly always the version
    ("(Live)") and now and then half of the song's name. "Billy Joel - Piano Man (Karaoke
    Piano)" gives "Karaoke Piano"; "Billy Joel - Piano Man KARAOKE" gives nothing."""
    sure: list[str] = []
    maybe: list[str] = []
    for match in _BRACKETED.finditer(title):
        inside = match.group(1)
        (sure if _VERSION_WORD.search(inside) else maybe).append(inside)
    outside = _BRACKETED.sub(_GAP, title)
    for index, piece in enumerate(_PIPE.split(outside)):
        chunks = piece.split(_GAP)
        for position, chunk in enumerate(chunks):
            after = index > 0 or (position > 0 and position == len(chunks) - 1)
            for part in _DASH.split(chunk):
                if _only_version_words(part) or (after and _VERSION_WORD.search(part)):
                    sure.append(part)
    return " \n ".join(sure), " \n ".join(maybe)


def _said(pattern: re.Pattern[str], text: str, typed: frozenset[str]) -> bool:
    """Whether ``text`` says what ``pattern`` looks for in words that are not simply the
    song's own: somebody who typed "piano man" gets no "Piano" for it."""
    for match in pattern.finditer(text):
        words = re.findall(r"\w+", match.group(0).casefold())
        if not words or not all(word in typed for word in words):
            return True
    return False


# What "Several keys" and the key notes are to each other: one thing said of a video
_KEY_NOTES = frozenset({"Several keys", "Lower key", "Higher key", "Female key", "Male key"})
_KEY_NOTES |= {"Original key"}
# Which group of _PHRASES a note is of (the keys are one), and where it stands among them
_GROUP_OF = {
    label: "key" if label in _KEY_NOTES else str(index)
    for index, group in enumerate(_PHRASES)
    for label, _ in group
} | {"Several keys": "key"}
_PLACE_OF = {"Several keys": -1} | {
    label: place for place, label in enumerate(label for group in _PHRASES for label, _ in group)
}
# What follows a phrase in a description when it is not said of this video: a link (the
# phrase names another upload: "With guide melody ver. https://...", "Male Key - https://...")
# or a hedge ("with backing vocals if possible")
_NAMES_ANOTHER = re.compile(r"\s*(?:ver(?:sion)?\b\.?)?[\s\-:–|↓>→]*https?://", re.I)  # noqa: RUF001
_HEDGED = re.compile(r"\W*(?:if|where|when|whenever)\s+(?:possible|available)", re.I)


def _stated(pattern: re.Pattern[str], description: str, typed: frozenset[str]) -> bool:
    """``_said`` for a description: what it says of this video, not what it points to."""
    for match in pattern.finditer(description):
        after = description[match.end() : match.end() + 48]
        if _NAMES_ANOTHER.match(after) or _HEDGED.match(after):
            continue
        words = re.findall(r"\w+", match.group(0).casefold())
        if not words or not all(word in typed for word in words):
            return True
    return False


def _phrase_notes(text: str, typed: frozenset[str], said: Any) -> list[str]:
    """What ``text`` says in the phrases of _PHRASES, one note a group; a text that names
    three keys or more says "Several keys" and no key by itself."""
    notes: list[str] = []
    several_keys = bool(_SEVERAL_KEYS.search(text))
    if several_keys:
        notes.append("Several keys")
    for group in _PHRASES:
        for label, pattern in group:
            if several_keys and label in _KEY_NOTES:
                break
            if said(pattern, text, typed):
                notes.append(label)
                break
    return notes


def describe(
    title: str, channel: str = "", typed: str = "", description: str = ""
) -> dict[str, Any]:
    """What a video's title and channel say about it: ``karaoke`` (whether either calls it a
    karaoke or instrumental track, and the title does not call it somebody's performance or
    the record) and ``notes``, the few words that tell this version from the others ("Lower
    key", "Piano", "One part of a duet", "No backing vocals"), at most MAX_NOTES. ``typed``
    is what was searched for: its words are the song's, and say nothing of a version.

    ``description`` is the start of the video's description. It adds a note only of a kind
    the title says nothing of (a title that names a key is not given another), only in
    phrases, never single words, and never one it hedges or follows with a link. A
    description that names the original key beside another key is listing the uploads of
    the song, and no key is taken from it."""
    words = frozenset(re.findall(r"\w+", typed.casefold()))
    if _KARAOKE.search(title):
        karaoke = True
    else:
        karaoke = bool(_KARAOKE.search(channel)) and not _RECORD.search(title)
    if _said(_PERFORMANCE, title, words):
        karaoke = False

    notes = _phrase_notes(title, words, _said)
    if description:
        stated = _phrase_notes(description, words, _stated)
        keys = [note for note in stated if note in _KEY_NOTES]
        if "Original key" in keys and len(keys) > 1:
            stated = [note for note in stated if note not in _KEY_NOTES]
        said_of = {_GROUP_OF[note] for note in notes}
        notes += [note for note in stated if _GROUP_OF[note] not in said_of]
        notes.sort(key=_PLACE_OF.__getitem__)
    sure, maybe = _version_text(title)
    for label, pattern in _WORDS:
        # In a part that names itself a version the word is about the version even when it
        # was typed: "Piano Man (Piano Karaoke)" is a piano version
        if pattern.search(sure) or _said(pattern, maybe, words):
            notes.append(label)
    return {"karaoke": karaoke, "notes": notes[:MAX_NOTES]}


def _listed(video: dict[str, Any], typed: str) -> dict[str, Any] | None:
    """A search result as the host screen and a guest's phone take it, or None for one that
    cannot be queued (no id or title, or far too long to be one song)."""
    video_id = str(video.get("id") or "")
    title = str(video.get("title") or "").strip()
    if not _VIDEO_ID.fullmatch(video_id) or not title:
        return None
    duration = video.get("duration")
    if not isinstance(duration, int | float) or duration <= 0:
        duration = None
    elif duration > MAX_SONG_SEC:
        return None
    channel = str(video.get("channel") or "").strip()
    views = video.get("views")
    thumbnail = video.get("thumbnail")
    return {
        "id": video_id,
        "title": title[:300],
        "artist": channel[:300],
        "duration": duration,
        "thumbnail": thumbnail if isinstance(thumbnail, str) else None,
        "views": views if isinstance(views, int) and views >= 0 else None,
        **describe(title, channel, typed, str(video.get("description") or "")),
    }


def _stages(video_ids: list[str]) -> dict[str, str | None]:
    """``show_videos.stage`` of each video. YouTube is asked about them side by side, and
    waited for STAGE_WAIT_SEC in all: a video it has not answered for by then is left out
    (its answer is still kept for the next search), so a slow answer never holds a search."""
    if not video_ids:
        return {}
    pool = ThreadPoolExecutor(
        max_workers=min(STAGE_WORKERS, len(video_ids)), thread_name_prefix="show-stage"
    )
    asked = {pool.submit(show_videos.stage, video_id): video_id for video_id in video_ids}
    answered, _ = wait(asked, timeout=STAGE_WAIT_SEC)
    pool.shutdown(wait=False)
    stages: dict[str, str | None] = {}
    for future in answered:
        try:
            stages[asked[future]] = future.result()
        except Exception as exc:
            logger.info(f"Could not tell how show video {asked[future]} would play: {exc}")
    return stages


def find(words: str, *, more: bool = False) -> list[dict[str, Any]]:
    """Karaoke videos on YouTube for the typed song, FIRST_RESULTS of them or MORE_RESULTS:
    each an ``id``, ``title``, ``artist`` (the channel, "" when YouTube did not name it),
    ``duration``, ``thumbnail``, ``views``, what ``describe`` says of it, and ``stage``, how
    it would reach the stage (see ``show_videos.stage``; None when that is not known). They
    come in YouTube's order, the ones that cannot play here after the others and the ones
    not called karaoke last. Raises what the search raised when YouTube could not be
    searched."""
    import backend.main as main_mod

    limit = MORE_RESULTS if more else FIRST_RESULTS
    query = karaoke_query(words)
    found = main_mod.downloader.search_tracks_or_raise(query, limit=limit) or []
    if found and not any(video.get("channel") for video in found):
        # YouTube answers about one search in ten in a form with no channel in it, and
        # the channel is half of telling two uploads apart: ask once more
        try:
            again = main_mod.downloader.search_tracks_or_raise(query, limit=limit) or []
        except Exception as exc:
            logger.info(f"A second search for the channels of '{query}' failed: {exc}")
            again = []
        if any(video.get("channel") for video in again):
            found = again

    videos: list[dict[str, Any]] = []
    seen: set[str] = set()
    for video in found:
        listed = _listed(video, words)
        if listed and listed["id"] not in seen:
            seen.add(listed["id"])
            videos.append(listed)
    stages = _stages([video["id"] for video in videos])
    for video in videos:
        video["stage"] = stages.get(video["id"])
        # A search answered without channels: YouTube has just named the channel of every
        # video it will embed
        video["artist"] = video["artist"] or show_videos.channel_said(video["id"])
    return sorted(videos, key=lambda video: (not video["karaoke"], video["stage"] == "never"))
