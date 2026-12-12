"""Chooses a new song's lyrics by ear, and says how well a song's lyrics match its singing.

The lookup (LyricsService.fetch_lyrics) picks a listing by title, artist and length, which
cannot tell a listing that writes the hook once, leaves a verse out or belongs to another
version from the one that fits the recording. Where a cloud separation, or this server
(local_listening), wrote down what it heard sung (transcript_cache), the intake can:

- choose(): compare the listing the lookup chose with the song's other listings
  (LyricsService.other_listings) and take another one only when it clearly matches the
  recording better. Pasted lyrics are somebody's own choice and are never swapped;
- written_by_ear(): write the lyrics down from what was heard when the lookup found none,
  as lines with the times they were heard at (source ``heard``), for the aligner to time
  word by word like any listing. Only with enough words the model was sure of;
- heard_check(): the figures a sync report keeps as ``lyrics_check`` for the lines a song
  ended up with, with ``doubt`` set when a transcript the model was sure of holds almost
  none of them (lyrics of another song), and ``other_version`` when the lyrics hold a long
  passage this recording does not sing, or it sings one they do not hold (lyrics of another
  version of the song: lyric_version).

Everything here is best effort and does without when there is no transcript, too little was
heard, or the two cannot be compared (lyric_check.compare answers None for different
scripts): the lookup's choice stands and no check is recorded. Nothing is decided on a
"maybe". ``LYRIC_CHECK=0`` turns all of it off.

The thresholds come from the real listings in the tests (two listings of one song: 0.7 to
1.0 for the complete one, 0.2 to 0.4 for the one that writes the hook once; another song:
under 0.02) with a simulated mishearing, not yet from real transcripts of sung vocals:
``python -m backend.tools.review_library`` is the way to read them on a library.
"""

import logging
import statistics
from typing import Any

from backend.services import (
    alignment_config,
    heard_fill,
    lyric_check,
    lyric_version,
    transcript_cache,
)
from backend.services.lyric_check import HeardUnit, LyricMatch
from backend.services.lyric_cleanup import clean_fetched_lines
from backend.services.lyrics import LyricsService
from backend.services.sync_confidence import load_evidence, vocal_regions

logger = logging.getLogger(__name__)

# Fewer heard words than this say nothing about a song's lyrics
MIN_HEARD_WORDS = 20
# A listing that matches this well is not compared with the others
SURE_MATCH = 0.9
# Another listing is taken when it matches at least this well...
SWITCH_MATCH = 0.3
# ...and this much better than the one the lookup chose
SWITCH_GAIN = 0.15
# Listings this close to the best match count as equal: the lookup's order decides
NEAR_TIE = 0.05
# Lyrics are in doubt when under this share of their words was heard...
DOUBT_LYRICS_HEARD = 0.2
# ...while the heard words number at least this share of the lyrics' words...
DOUBT_HEARD_SHARE = 0.25
# ...and the model was this sure of them on average (it guesses at screamed or buried words)
DOUBT_MIN_PROBABILITY = 0.6
# Lyrics are written down from what was heard only from this many heard words...
MIN_WRITTEN_WORDS = 30
# ...that make at least this many lines...
MIN_WRITTEN_LINES = 4
# ...each of which the model was this sure of on average (the others are left out)
MIN_WRITTEN_PROBABILITY = 0.5
# The source of lyrics written that way
HEARD_SOURCE = "heard"
# Sources that are somebody's own lyrics, or no lyrics at all
NOT_FETCHED = ("custom", "none")


def was_heard(vocals_path: str) -> bool:
    """Whether there is a transcript of these vocals to compare lyrics with."""
    return alignment_config.lyric_check_enabled() and (
        transcript_cache.load(vocals_path) is not None
    )


def heard_regions(vocals_path: str) -> list[tuple[float, float]] | None:
    """Where a vocal stem is loud (the sync report's vocal_regions), or None when that is not
    known (the stem cannot be read, or holds no clear voice)."""
    evidence = load_evidence(vocals_path)
    known = evidence is not None and evidence.strong is not None
    return vocal_regions(evidence) if known else None


def heard_words(vocals_path: str) -> tuple[list[HeardUnit], dict[str, Any]] | None:
    """What was heard sung in a vocal stem (the words that fall where the stem is loud) and
    the transcript they come from; None when the check is off or nothing was written down."""
    if not alignment_config.lyric_check_enabled():
        return None
    transcript = transcript_cache.load(vocals_path)
    if transcript is None:
        return None
    return lyric_check.heard_units(transcript, heard_regions(vocals_path)), transcript


def in_doubt(match: LyricMatch, heard: list[HeardUnit]) -> bool:
    """Whether a confident transcript holds so little of the lyrics that they are probably
    not this recording's."""
    if match.lyrics_heard >= DOUBT_LYRICS_HEARD or match.heard_words < MIN_HEARD_WORDS:
        return False
    if match.heard_words < DOUBT_HEARD_SHARE * match.lyric_words:
        return False
    return statistics.fmean(unit.probability for unit in heard) >= DOUBT_MIN_PROBABILITY


def _check(match: LyricMatch, heard: list[HeardUnit], transcript: dict[str, Any]) -> dict[str, Any]:
    return {
        **match.summary(),
        "heard_words": match.heard_words,
        "language": transcript.get("language") or None,
        "doubt": in_doubt(match, heard),
    }


def check_of(
    found: tuple[list[HeardUnit], dict[str, Any]] | None,
    lines: list[dict[str, Any]],
    regions: list | None = None,
) -> dict[str, Any] | None:
    """A sync report's ``lyrics_check`` for ``lines`` against what heard_words() found: how
    well they match what was heard sung (lyric_check's figures), the transcript's language,
    and ``doubt``; with ``regions`` (where the stem is loud, heard_regions) also what
    lyric_version says of the version. None when nothing can be said (see the module
    docstring)."""
    if found is None or len(found[0]) < MIN_HEARD_WORDS:
        return None
    heard, transcript = found
    match = lyric_check.compare(heard, lines)
    if match is None:
        return None
    figures = _check(match, heard, transcript)
    version = _version(heard, lines, regions, transcript)
    if version is not None:
        figures.update(version.summary())
        figures["other_version"] = version.other_version and not figures["doubt"]
    return figures


def _version(
    heard: list[HeardUnit], lines: list[dict[str, Any]], regions: list | None, transcript: dict
) -> lyric_version.VersionCheck | None:
    try:
        return lyric_version.check(heard, lines, regions, transcript.get("duration"))
    except Exception as exc:
        logger.warning(f"The lyrics' version was not checked: {exc}", exc_info=True)
        return None


def heard_check(vocals_path: str, lines: list[dict[str, Any]]) -> dict[str, Any] | None:
    """check_of() for a vocal stem's transcript. Never raises."""
    try:
        return check_of(heard_words(vocals_path), lines, heard_regions(vocals_path))
    except Exception as exc:
        logger.warning(f"Lyrics were not compared with what was heard: {exc}", exc_info=True)
        return None


def written_by_ear(vocals_path: str) -> dict[str, Any] | None:
    """Lyric data (LyricsService.fetch_lyrics's keys, source ``heard``) written from what was
    heard sung in a stem: a line per heard phrase (heard_fill.phrases), timed where it was
    heard. None when there is no transcript or it holds too little the model was sure of
    (MIN_WRITTEN_WORDS, MIN_WRITTEN_LINES, MIN_WRITTEN_PROBABILITY). Never raises."""
    try:
        found = heard_words(vocals_path)
        if found is None:
            return None
        written = []
        words = 0
        for phrase in heard_fill.phrases(heard_fill.heard_words(found[0])):
            sure = sum(word.probability for word in phrase) / len(phrase)
            text = heard_fill.tidy([word.text for word in phrase])
            if sure >= MIN_WRITTEN_PROBABILITY and text:
                written.append(f"{LyricsService.format_lrc_timestamp(phrase[0].start)}{text}")
                words += len(phrase)
        if words < MIN_WRITTEN_WORDS or len(written) < MIN_WRITTEN_LINES:
            return None
        lrc = "\n".join(written)
        lines = clean_fetched_lines(LyricsService.parse_lrc(lrc))
        if not lines:
            return None
        return {
            "source": HEARD_SOURCE,
            "source_id": None,
            "synced": True,
            "plain_lyrics": "\n".join(line["text"] for line in lines),
            "lrc": lrc,
            "lines": lines,
        }
    except Exception as exc:
        logger.warning(f"Lyrics could not be written from what was heard: {exc}", exc_info=True)
        return None


def _text_key(listing: dict[str, Any]) -> tuple[str, ...]:
    keys = (
        lyric_check.text_keys(str(line.get("text") or "")) for line in listing.get("lines") or []
    )
    return tuple(key for line in keys for key in line)


def _others(
    lyrics_service: Any, lyric_data: dict[str, Any], title: str, artist: str, duration: Any
) -> list[dict[str, Any]]:
    """The song's other listings with different words than ``lyric_data`` and each other.
    A listing without timing is offered only when the lookup's has none either or the neural
    aligner can run: plain lyrics timed by the DSP pass alone would be a step back."""
    try:
        listings = lyrics_service.other_listings(title, artist, duration)
    except Exception as exc:
        logger.warning(f"Other lyric listings could not be fetched: {exc}")
        return []
    plain_allowed = not lyric_data.get("synced") or alignment_config.effective_engine()[0] == "ctc"
    seen = {_text_key(lyric_data)}
    others = []
    for listing in listings:
        key = _text_key(listing)
        if not key or key in seen or not (listing.get("synced") or plain_allowed):
            continue
        seen.add(key)
        others.append(listing)
    return others


def choose(
    lyrics_service: Any,
    vocals_path: str,
    lyric_data: dict[str, Any],
    title: str,
    artist: str,
    duration: float | None = None,
) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """The lyric data a new song should be timed with, and what was done to choose it:
    ``{"tried": listings compared, "switched_from": {source, source_id, match}}`` (the
    second only when another listing was taken), or None when nothing was compared.

    ``lyric_data`` is what the lookup answered (or the pasted lyrics); it comes back
    unchanged unless another listing matches what was heard clearly better (SWITCH_MATCH,
    SWITCH_GAIN). See the module docstring. Never raises."""
    try:
        return _choose(lyrics_service, vocals_path, lyric_data, title, artist, duration)
    except Exception as exc:
        logger.warning(f"Lyrics were not chosen by ear: {exc}", exc_info=True)
        return lyric_data, None


def _choose(
    lyrics_service: Any,
    vocals_path: str,
    lyric_data: dict[str, Any],
    title: str,
    artist: str,
    duration: float | None,
) -> tuple[dict[str, Any], dict[str, Any] | None]:
    found = heard_words(vocals_path)
    if found is None or len(found[0]) < MIN_HEARD_WORDS:
        return lyric_data, None
    heard = found[0]
    current = lyric_check.compare(heard, lyric_data.get("lines") or [])
    if current is None:
        return lyric_data, None
    if lyric_data.get("source") in NOT_FETCHED or current.score >= SURE_MATCH:
        return lyric_data, {"tried": 1}

    scored = []
    for listing in _others(lyrics_service, lyric_data, title, artist, duration):
        match = lyric_check.compare(heard, listing.get("lines") or [])
        if match is not None:
            scored.append((match.score, listing))
    choice: dict[str, Any] = {"tried": 1 + len(scored)}
    if not scored:
        return lyric_data, choice
    top = max(score for score, _ in scored)
    # The first of the near ties: other_listings puts timed lyrics of the right length first
    score, best = next((s, x) for s, x in scored if s >= top - NEAR_TIE)
    if score < SWITCH_MATCH or score < current.score + SWITCH_GAIN:
        return lyric_data, choice
    logger.info(
        f"Lyrics of {artist} - {title}: {best.get('source')} matches what is sung "
        f"({score:.2f}) better than {lyric_data.get('source')} ({current.score:.2f})"
    )
    choice["switched_from"] = {
        "source": lyric_data.get("source"),
        "source_id": lyric_data.get("source_id"),
        "match": round(current.score, 3),
    }
    return best, choice
