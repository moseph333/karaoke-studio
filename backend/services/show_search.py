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

And each says whose recording of the song it follows (``recording``). "I Will Always Love
You" is Whitney Houston's four and a half minutes or Dolly Parton's three, "Live and Let
Die" is Wings' or Guns N' Roses', and a search lists the karaoke videos of all of them
mixed together. The music catalogs the studio's own song search asks (``song_search``) know
the recordings of a song and how long each is; a video follows the one whose artist its
title names. A search that finds videos of more than one recording lists them recording by
recording, and a video much shorter than the record it follows says so.

Last, each says what this studio remembers of it (``here``, from ``show_video_memory``): how
often it was sung to here, and whether a host liked or disliked it. A liked video is listed
first, a disliked one last, and a guest is not shown a disliked one at all.

What YouTube listed for a search is kept for a few minutes (``_youtube``, in memory): a room
asks for the same few songs all night, and every phone in it can search. A search that is
not kept is one more request to YouTube from this server's address, so guests' searches go
there only a few at a time, and one that would wait too long is refused (``Busy``). The
host's search never waits for them.
"""

import itertools
import logging
import re
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor, wait
from typing import Any

from backend.services import show_video_memory, show_videos, song_search, youtube_health
from backend.services.song_search import Song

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
# The music catalogs are asked while YouTube is searched, and waited for this long from the
# start of a search: they answer well inside the time YouTube takes, and a search that
# comes back without them only lists its videos ungrouped
RECORDINGS_WAIT_SEC = 2.5
# A video this much shorter than the record it follows is an edit, a medley or half a song
SHORTER_THAN_RECORD = 0.75
SHORTER_NOTE = "Shorter than the record"
_CATALOGS = ThreadPoolExecutor(max_workers=4, thread_name_prefix="show-catalog")
# What YouTube listed for a search is kept this long, for this many searches. Long enough for
# a room that keeps asking for the same songs, short enough that a video taken down, or one
# uploaded tonight, is not wrong for long
SEARCH_KEPT_SEC = 10 * 60.0
SEARCHES_KEPT = 300
# How many guests' searches may be at YouTube at once, and how long another waits for a turn
# before it is refused. YouTube answers in a second or two, so a real room seldom waits
GUEST_SEARCHES_AT_ONCE = 3
GUEST_WAIT_SEC = 6.0


class Busy(Exception):
    """Too many guests are searching YouTube at once: this search did not get a turn."""


_kept_lock = threading.Lock()
# (the words searched for, how many were asked for) -> (when, what YouTube listed)
_kept: dict[tuple[str, int], tuple[float, list[dict[str, Any]]]] = {}
# One lock per search under way, so the same words asked twice at once are searched once
_asking: dict[tuple[str, int], threading.Lock] = {}
_guest_turns = threading.BoundedSemaphore(GUEST_SEARCHES_AT_ONCE)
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


# --- Whose recording a video follows ---------------------------------------------------------

# Between the acts of a credit ("Paul McCartney & Wings", "Lady Gaga, Bradley Cooper")
_CREDIT_SPLIT = re.compile(
    r"\s+(?:&|x|and|feat\.?|ft\.?|featuring|with|vs\.?)\s+|\s*[,;/+]\s*", re.I
)
_FEATURED = re.compile(r"[(\[]\s*(?:feat\.?|ft\.?|featuring|with)\s+([^)\]]*)[)\]]", re.I)


def _catalog_songs(typed: str) -> list[Song]:
    """The recordings of the typed song as the music catalogs list them, best first: the
    studio's own song search (Deezer and the iTunes Store, kept for five minutes), without
    live takes, remixes and other versions, sound-alike acts, and songs of no known length.
    Empty when no catalog is configured or answers."""
    wanted = " ".join(word for word in typed.split() if "karaoke" not in word.lower())
    return [
        song
        for song in song_search.search_songs(wanted).results
        if song.duration and not song.versions and not song_search.is_soundalike(song)
    ]


def _acts(song: Song) -> list[list[str]]:
    """The acts a recording is credited to, each as its words: the artists of the credit
    and the ones its title features. "Mark Ronson" with "Valerie (feat. Amy Winehouse)"
    gives both, and a video that names either follows it."""
    names = _CREDIT_SPLIT.split(song.artist)
    for featured in _FEATURED.findall(song.title):
        names += _CREDIT_SPLIT.split(featured)
    acts = [[word for word in song_search.words(name) if word != "the"] for name in names]
    return [act for act in acts if act]


def _song_name(song: Song) -> str:
    """The song's name without what a catalog adds in brackets: "Valerie (feat. Amy
    Winehouse) [Version Revisited]" is "Valerie"."""
    return song_search.base_title(_FEATURED.sub(" ", song.title))


def _without(words: list[str], run: list[str]) -> list[str] | None:
    """``words`` without the first place ``run`` stands in it, or None when it does not."""
    for at in range(len(words) - len(run) + 1):
        if words[at : at + len(run)] == run:
            return words[:at] + words[at + len(run) :]
    return None


def _names(rest: list[str], act: list[str]) -> bool:
    """Whether a title's words name the act: all its words are there ("McCartney, Paul"
    names Paul McCartney), or its name is there written as one word or as two ("B52s" and
    "B 52s" name The B-52's)."""
    if all(word in rest for word in act):
        return True
    joined = "".join(act)
    return joined in rest or any(joined == a + b for a, b in itertools.pairwise(rest))


def follows(title: str, songs: list[Song]) -> Song | None:
    """The recording a video's title says it follows: the one of ``songs`` whose name stands
    in the title and whose artist the rest of the title names. Where several do ("Dolly
    Parton" and "Kristin Chenoweth & Dolly Parton"), the one more of whose acts are named,
    then the better known. The song's own name is set aside first, so "Dancing Queen" names
    no band called Queen. None for a title that names no artist a catalog lists."""
    said = song_search.words(title)
    best: tuple[int, Song] | None = None
    for song in songs:
        name = song_search.words(_song_name(song))
        rest = _without(said, name) if name else None
        if rest is None:
            continue
        named = sum(1 for act in _acts(song) if _names(rest, act))
        if named and (best is None or named > best[0]):
            best = (named, song)
    return best[1] if best else None


def _recording(song: Song) -> dict[str, Any]:
    name = _song_name(song)
    return {
        "id": f"{song_search.fold(song.artist)}|{song_search.fold(name)}",
        "artist": song.artist[:300],
        "title": name[:300],
        "duration": round(float(song.duration or 0)),
    }


def _by_recording(videos: list[dict[str, Any]], songs: list[Song]) -> list[dict[str, Any]]:
    """Says of each video whose recording it follows (``recording``: its ``id``, ``artist``,
    ``title``, ``duration`` and the ``label`` a list heads its videos with; None when its
    title names none), and that it is much shorter than that record. Videos of more than
    one recording are put recording by recording, in the order each first appears, the
    ones that name none last; within a recording their order stays."""
    for video in videos:
        song = follows(video["title"], songs)
        video["recording"] = _recording(song) if song else None
        length, record = video["duration"], song.duration if song else None
        if length and record and length < record * SHORTER_THAN_RECORD:
            video["notes"] = [*video["notes"], SHORTER_NOTE]
    recordings: dict[str, dict[str, Any]] = {}
    for video in videos:
        if video["recording"]:
            recordings.setdefault(video["recording"]["id"], video["recording"])
    # One song by several artists is headed by the artist; several songs by their names too
    one_song = len({song_search.fold(found["title"]) for found in recordings.values()}) <= 1
    for video in videos:
        found = video["recording"]
        if found:
            found["label"] = (
                found["artist"] if one_song else f"{found['title']} · {found['artist']}"
            )
    if len(recordings) < 2:
        return videos
    place = {recording_id: at for at, recording_id in enumerate(recordings)}
    return sorted(
        videos,
        key=lambda video: place[video["recording"]["id"]] if video["recording"] else len(place),
    )


def _answer(asked: Future, by: float) -> list[Song]:
    """What the catalogs answered, or nothing when they have not by then or failed."""
    try:
        return asked.result(timeout=max(0.05, by - time.monotonic()))
    except Exception as exc:
        logger.info(f"A show's search goes without the music catalogs: {exc!r}")
        return []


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


def _rank(video: dict[str, Any], copies_failing: bool = False) -> float:
    """Where a video stands before recordings are put together: the ones a host liked
    here, the karaoke videos that can play, the ones that cannot play here, the ones not
    called karaoke, and last the ones a host disliked. While YouTube is refusing this server
    copies (``copies_failing``), a video that needs one comes after those that play at once:
    it will most likely fail, with its singer at the microphone."""
    mark = (video["here"] or {}).get("mark")
    if mark == "dislike":
        return 4
    if mark == "like":
        return 0
    if not video["karaoke"]:
        return 3
    if video["stage"] == "never":
        return 2
    return 1.5 if copies_failing and video["stage"] == "copy" else 1


def _kept_answer(key: tuple[str, int]) -> list[dict[str, Any]] | None:
    """What YouTube listed for this search, while it is still kept."""
    with _kept_lock:
        kept = _kept.get(key)
        if kept and time.monotonic() - kept[0] < SEARCH_KEPT_SEC:
            return kept[1]
        _kept.pop(key, None)
        return None


def _ask_youtube(query: str, limit: int) -> list[dict[str, Any]]:
    """What YouTube lists for the query now. Raises what the search raised."""
    import backend.main as main_mod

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
    return found


def _youtube(query: str, limit: int, *, guest: bool) -> list[dict[str, Any]]:
    """What YouTube lists for the query: the answer kept from a moment ago, else asked now
    and kept. The list is the kept one itself, so nothing may change it. An answer with no
    videos, or with no channels, is not kept: either is as often YouTube's bad moment as the
    truth, and the next search should ask again. Raises Busy for a guest's search that got
    no turn at YouTube, and what the search raised."""
    key = (" ".join(query.casefold().split()), limit)
    kept = _kept_answer(key)
    if kept is not None:
        return kept
    with _kept_lock:
        asking = _asking.setdefault(key, threading.Lock())
    with asking:
        try:
            # Somebody asked the same while this search waited: their answer is this one's
            kept = _kept_answer(key)
            if kept is not None:
                return kept
            if guest and not _guest_turns.acquire(timeout=GUEST_WAIT_SEC):
                raise Busy()
            try:
                found = _ask_youtube(query, limit)
            finally:
                if guest:
                    _guest_turns.release()
            if any(video.get("channel") for video in found):
                with _kept_lock:
                    while len(_kept) >= SEARCHES_KEPT:
                        _kept.pop(next(iter(_kept)))
                    _kept[key] = (time.monotonic(), found)
            return found
        finally:
            with _kept_lock:
                _asking.pop(key, None)


def forget() -> None:
    """Forgets what YouTube listed (tests start each case with nothing kept)."""
    with _kept_lock:
        _kept.clear()
        _asking.clear()


def find(words: str, *, more: bool = False, guest: bool = False) -> list[dict[str, Any]]:
    """Karaoke videos on YouTube for the typed song, FIRST_RESULTS of them or MORE_RESULTS:
    each an ``id``, ``title``, ``artist`` (the channel, "" when YouTube did not name it),
    ``duration``, ``thumbnail``, ``views``, what ``describe`` says of it, ``stage``, how it
    would reach the stage (see ``show_videos.stage``; None when that is not known), and
    ``recording``, whose recording of the song it follows (see ``_by_recording``; None when
    its title names none or the catalogs did not answer), and ``here``, what this studio
    remembers of it (see ``show_video_memory.known``; None when that is nothing). They come
    in YouTube's order behind the ones a host liked here, the ones that cannot play here
    after the others, then the ones not called karaoke, and the ones a host disliked last;
    where they follow more than one recording, recording by recording. For a ``guest`` the
    disliked ones are left out, and so are the ones that cannot play here. What YouTube listed is kept a few minutes (``_youtube``);
    the rest is worked out each time. Raises what the search raised when YouTube could not
    be searched, and Busy for a ``guest`` whose search got no turn there."""
    limit = MORE_RESULTS if more else FIRST_RESULTS
    query = karaoke_query(words)
    catalogs_by = time.monotonic() + RECORDINGS_WAIT_SEC
    catalogs = _CATALOGS.submit(_catalog_songs, words)
    found = _youtube(query, limit, guest=guest)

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
    remembered = show_video_memory.known(video["id"] for video in videos)
    for video in videos:
        video["here"] = remembered.get(video["id"])
    if guest:
        # Nor one that cannot play here: on the host screen it says so and the host may
        # know better, on a phone it is a song signed up for that fails at the microphone
        videos = [video for video in videos if _rank(video) < 4 and video["stage"] != "never"]
    copies_failing = youtube_health.is_failing("video")
    videos.sort(key=lambda video: _rank(video, copies_failing))
    return _by_recording(videos, _answer(catalogs, catalogs_by) if videos else [])
