"""Lyric fetching and parsing service integrating LRCLIB API and local LRC timestamp detection for custom and synced lyrics."""

import contextlib
import difflib
import itertools
import logging
import math
import re
import threading
import time
from functools import lru_cache
from typing import Any

import requests
import syncedlyrics

from backend.services.lyric_cleanup import (
    clean_fetched_lines,
    is_all_caps,
    is_annotation,
    repeat_marker,
)
from backend.services.lyric_language import strip_accents
from backend.services.lyric_tokenize import tokenize_lyric_text

logger = logging.getLogger(__name__)

# Section labels that pasted lyrics often carry ("[Verse 1]", "(Chorus x2)", "Bridge:").
# Bracketed labels may name a performer ("[Verse 2: Artist]"); the less distinctive words
# (drop, break, solo...) only count when bracketed, so a sung "Drop" line survives.
_SECTION_WORDS = (
    r"verse|chorus|pre[- ]?chorus|post[- ]?chorus|bridge|intro|outro|hook|refrain|interlude"
)
_BRACKET_ONLY_WORDS = (
    r"instrumental|breakdown|drop|break|solo|guitar solo|coda|vamp|tag|skit|spoken"
)
_SECTION_SUFFIX = r"(?:\s*\d+|\s+[ivx]+)?(?:\s*(?:[x\u00d7]\s*\d+|\d+\s*[x\u00d7]))?"
_SECTION_HEADING = re.compile(
    rf"^\s*(?:[\[\(\{{]\s*(?:{_SECTION_WORDS}|{_BRACKET_ONLY_WORDS}){_SECTION_SUFFIX}"
    rf"\s*(?:[:\-\u2013][^\]\)\}}]*)?[\]\)\}}]"
    rf"|(?:{_SECTION_WORDS}){_SECTION_SUFFIX}\s*:?)\s*$",
    re.IGNORECASE,
)


SYNCEDLYRICS_TIMEOUT_SEC = 6.0
LRCLIB_TIMEOUT_SEC = 5
# How long a lookup the sites did not answer waits before its one more round
ANOTHER_ROUND_AFTER_SEC = 3.0

# What a lookup's answer calls the sites that did not answer it (``unanswered``)
LRCLIB_SITE = "lrclib"
OTHER_SITES = "syncedlyrics"

# The sites that did not answer the lookup running on this thread; None outside a lookup.
# A site that is down, slow or limiting requests is not a song without lyrics, and the
# song says which it was (services/lyrics, pipeline, the studio's check-up)
_lookup = threading.local()


def _did_not_answer(site: str) -> None:
    sites = getattr(_lookup, "unanswered", None)
    if sites is not None and site not in sites:
        sites.append(site)


# On a song: the lyric sites that did not answer when its lyrics were looked for
UNANSWERED_FIELD = "lyrics_unanswered"


def note_unanswered(proj: dict, lyric_data: dict | None) -> None:
    """Writes on the song which lyric sites did not answer the lookup that gave
    ``lyric_data``, and takes the note off a song whose lookup was answered."""
    sites = (lyric_data or {}).get("unanswered")
    named = [site for site in sites if isinstance(site, str)] if isinstance(sites, list) else []
    if named:
        proj[UNANSWERED_FIELD] = named
    else:
        proj.pop(UNANSWERED_FIELD, None)


# The lyric picker's search, answered by nobody
SEARCH_SILENT_DETAIL = (
    "The lyric site did not answer, so nothing can be said about this song's lyrics yet. "
    "Search again in a minute, or paste the lyrics."
)
SITES_SILENT_DETAIL = (
    "The lyric sites did not answer, so this is not a song without lyrics. "
    "Try again in a minute, or paste the lyrics."
)


@contextlib.contextmanager
def noting_silence():
    """The lyric sites that did not answer the requests made on this thread inside the
    block, as a list that fills while it runs: ``with noting_silence() as silent: …``."""
    before = getattr(_lookup, "unanswered", None)
    _lookup.unanswered = []
    try:
        yield _lookup.unanswered
    finally:
        _lookup.unanswered = before


def lrclib_headers() -> dict[str, str]:
    """LRCLIB asks the programs that use it to say who they are: the app and its version."""
    from backend.config import APP_VERSION

    return {"User-Agent": f"KaraokeStudio/{str(APP_VERSION).lstrip('v')}"}


def lrclib_json(url: str, params: dict[str, Any]) -> Any | None:
    """LRCLIB's answer to one request, or None when it has none: nothing found (404), or
    the site did not answer (a timeout, a failed connection, 429 or a server error), which
    is noted for the lookup that is running (``_did_not_answer``)."""
    try:
        resp = requests.get(
            url, params=params, timeout=LRCLIB_TIMEOUT_SEC, headers=lrclib_headers()
        )
    except Exception as e:
        _did_not_answer(LRCLIB_SITE)
        logger.warning(f"LRCLIB did not answer ({params}): {e}")
        return None
    if resp.status_code == 200:
        try:
            return resp.json()
        except Exception as e:
            _did_not_answer(LRCLIB_SITE)
            logger.warning(f"LRCLIB's answer could not be read ({params}): {e}")
            return None
    if resp.status_code == 429 or resp.status_code >= 500:
        _did_not_answer(LRCLIB_SITE)
        logger.warning(f"LRCLIB answered {resp.status_code} ({params})")
    return None


# A synced lyrics file timed for a recording longer or shorter than this is another version
DURATION_MATCH_SEC = 10.0

# Signs of a sloppy lyric file, and what each costs a candidate in score_candidate: an
# uploader's ALL-CAPS transcription with "x2" markers and a translation crammed into the
# last second loses to a clean listing of the same song.
QUALITY_PENALTIES: dict[str, float] = {
    "all_caps": 15.0,
    "long_lines": 15.0,
    "repeat_markers": 10.0,
    "annotations": 20.0,
    "crammed_tail": 20.0,
}
LONG_LINE_CHARS = 120
_LRC_TAG = re.compile(r"\[(\d{1,4}):(\d{2})(?:[.:](\d{1,3}))?\]")
# Line and word time tags: [mm:ss], [mm:ss.xx], [mm:ss:xx] (colon centiseconds)
_LRC_TIME = r"\[(\d{1,4}):(\d{2})(?:[.:](\d{1,3}))?\]"
_LRC_WORD_TIME = r"<(\d{1,4}):(\d{2})(?:[.:](\d{1,3}))?>"
_LRC_META = re.compile(r"^\[(ti|ar|al|length):([^\]]*)\]\s*$", re.IGNORECASE | re.MULTILINE)
_INSTRUMENTAL_WORDS = re.compile(
    r"\b(instrumental|instr\.?|karaoke version|no vocals)\b", re.IGNORECASE
)


# A lyric file "writes repeats once" when a short line comes back (a hook) and a stretch of
# at least SPARSE_GAP_SEC between two lines holds none: the hook sung there was not written
SPARSE_GAP_SEC = 15.0
# A fuller transcription has at least this many times the lines, shares at least this share
# of the current one's words, and reaches at least as far into the song (within 15 s)
FULLER_LINE_RATIO = 1.3
FULLER_WORD_OVERLAP = 0.5
# How many of LRCLIB's other listings of a song the intake may compare with what is sung
OTHER_LISTINGS = 6
# Artist credits at least this alike name one artist ("Beyonce"/"Beyoncé" 0.86, "Charli XCX"
# and "Charli XCX/Tom Boddy" 0.81); "Prince" and "Princess Nokia" are 0.6
SAME_ARTIST_SIM = 0.7


def _line_key(text: str) -> str:
    return re.sub(r"[^\w']+", " ", str(text or "").lower()).strip()


def writes_repeats_once(lines: list[dict[str, Any]]) -> bool:
    """Whether timed lyric lines look like a file that lists a repeated hook only once."""
    keys = [_line_key(line.get("text", "")) for line in lines]
    short = [k for k in keys if k and len(k.split()) <= 8]
    if len(short) == len(set(short)):
        return False
    starts = sorted(float(line.get("start_time", 0)) for line in lines if line.get("text"))
    return any(b - a >= SPARSE_GAP_SEC for a, b in itertools.pairwise(starts))


def _words(texts: list[str]) -> set[str]:
    # Accents come off first, so "canción" is one word and not "canci" and "n"
    return {w for t in texts for w in re.findall(r"[a-z']{3,}", strip_accents(t.lower()))}


def is_fuller_transcription(
    current: dict[str, Any],
    text: str,
    lines: list[dict[str, Any]],
    duration: float | None = None,
) -> bool:
    """Whether ``lines`` (parsed from ``text``) transcribe the same song as ``current`` more
    fully: more lines (FULLER_LINE_RATIO), mostly the same words (FULLER_WORD_OVERLAP),
    reaching as far into the song, and no sloppier (LyricsService.lyric_quality). With the
    audio's ``duration``, lines that start after it ends are timed for a longer version."""
    mine = [line for line in current.get("lines") or [] if line.get("text")]
    theirs = [line for line in lines if line.get("text")]
    if not mine or len(theirs) < FULLER_LINE_RATIO * len(mine):
        return False
    own_words = _words([line["text"] for line in mine])
    if not own_words:
        return False
    shared = len(own_words & _words([line["text"] for line in theirs])) / len(own_words)
    reach = max(float(line.get("start_time", 0)) for line in theirs)
    if shared < FULLER_WORD_OVERLAP or reach < max(float(x["start_time"]) for x in mine) - 15:
        return False
    if duration and reach > float(duration):
        return False
    current_text = current.get("lrc") or "\n".join(line["text"] for line in mine)
    return LyricsService.lyric_quality(text)[0] <= LyricsService.lyric_quality(current_text)[0]


def is_section_heading(line: str) -> bool:
    """True for a line that only labels a song section, such as "[Chorus]" or "Verse 2:"."""
    return bool(_SECTION_HEADING.match(line or ""))


# Credit lines that lyric files put before the words ("作词 : Someone", "Composed by: ...",
# "Letra y música: ..."):
# never sung, and timed at 0:00 they would pull the song's timing toward the start
_CREDIT_LINE = re.compile(
    r"^\s*(?:作词|作詞|作曲|编曲|編曲|词|詞|曲|制作人|製作人|监制|監製|混音|母带|"
    r"lyrics?\s+by|words\s+by|written\s+by|composed\s+by|music\s+by|produced\s+by|"
    r"arranged\s+by|mixed\s+by|mastered\s+by|"
    # Spanish and Portuguese: "Letra y música: ...", "Compositores: ...", "Produção: ..."
    r"letra(?:\s+[ye]\s+m[u\u00fa]sica)?|m[u\u00fa]sica(?:\s+[ye]\s+letra)?|"
    r"compositor(?:es|as?)?|composi[c\u00e7][a\u00e3]o|autor(?:es|as?)?|"
    r"product(?:or|ora|ores)|produt(?:or|ora|ores)|producci[o\u00f3]n|produ[c\u00e7][a\u00e3]o|"
    r"arreglos?|arranjos?|"
    r"(?:escrit[oa]|compuest[oa]|compost[oa]|producid[oa]|produzid[oa])\s+por)\s*[:\uff1a]",
    re.IGNORECASE,
)


def is_credit_line(line: str) -> bool:
    """True for a lyric-file credit line such as "作词 : Someone" or "Written by: Someone"."""
    return bool(_CREDIT_LINE.match(line or ""))


# How long a line of plain LRC (no word tags) is assumed to be sung, from its syllables: an
# LRC gives only start times, and running every line to the next one makes a two-second line
# of a slow song eight seconds long. The aligner extends held notes past this.
LRC_LINE_BASE_SEC = 1.0
LRC_SEC_PER_SYLLABLE = 0.5
LRC_LINE_MIN_SEC = 2.5
LRC_LINE_MAX_SEC = 8.0
_VOWEL_GROUP = re.compile(r"[aeiouy\u00e0-\u00ff]+", re.IGNORECASE)
_WIDE_CHAR = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]")


def sung_line_seconds(text: str) -> float:
    """The longest a line of LRC is assumed to last (see LRC_LINE_BASE_SEC): vowel groups
    count as syllables, CJK and Hangul characters as one each, other words as one."""
    syllables = len(_WIDE_CHAR.findall(text or ""))
    for word in _WIDE_CHAR.sub(" ", text or "").split():
        if any(ch.isalnum() for ch in word):
            syllables += max(1, len(_VOWEL_GROUP.findall(word)))
    seconds = LRC_LINE_BASE_SEC + LRC_SEC_PER_SYLLABLE * syllables
    return min(LRC_LINE_MAX_SEC, max(LRC_LINE_MIN_SEC, seconds))


# Spanish and Portuguese upload noise, stripped from titles in brackets or after " - " like
# the English words below: "(Video Oficial)", "- Letra", "(Ao Vivo)", "[En Directo]"
_SPANISH_PORTUGUESE_NOISE = (
    r"(?:con\s+)?letras?|v[i\u00ed]deo\s*clip(?:e)?(?:\s+oficial)?|v[i\u00ed]deo\s+oficial|"
    r"clipe\s+oficial|[a\u00e1]udio\s+oficial|visualizador(?:\s+oficial)?|"
    r"(?:en\s+vivo|ao\s+vivo|en\s+directo|en\s+concierto)"
    r"(?:\s+(?:desde|en|em|no|na|de)\b[^|\-\/\(\[]*)?|ac[u\u00fa]stic[oa]"
)


class LyricsNormalizer:
    """Normalizes noisy track titles and artist names to canonical search queries."""

    # 1. Bracketed media & soundtrack noise patterns: (Official Music Video), [HD], [OST], (From "..."), etc.
    BRACKETED_NOISE_RE = re.compile(
        r"[\(\[\{][^)\]\}]*?\b(?:"
        r"official\s+(?:music\s+)?video|official\s+audio|official\s+lyric\s+video|official\s+visualizer|official\s+stream|"
        r"music\s+video|lyric\s+video|lyrics?|visualizer|audio|"
        r"hd|4k|8k|1080p|hq|(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?|extended(?:\s+mix)?|original\s+mix|"
        r"live(?:\s+(?:at|from)[^)\]}]*)?|clip\s+officiel|video\s+oficial|mv|"
        rf"{_SPANISH_PORTUGUESE_NOISE}|"
        r"deluxe(?:\s+edition)?|bonus\s+track|"
        r"soundtrack|ost|original\s+(?:motion\s+picture\s+)?soundtrack|motion\s+picture\s+soundtrack|"
        r"from\s+[\"'\x27\x22].*?[\"'\x27\x22]|from\s+[^)\]\}]+?(?:\s+(?:soundtrack|album|movie|film|series|score|ost))\b|"
        r"from\s+(?:the\s+)?(?:motion\s+picture|movie|film|netflix|series)\b|"
        r"radio\s+edit|single\s+version|album\s+version|acoustic(?:\s+version)?|"
        # A re-upload's credit to the song's own artist: "(original by Norkkom)"
        r"original(?:ly)?\s+(?:performed\s+)?by"
        r")[^)\]\}]*?[\)\]\}]",
        flags=re.IGNORECASE,
    )

    # 2. Unbracketed trailing delimiter noise: " | Official Video", " - 2011 Remaster", " - Live", etc.
    # The noise must run to the end of the title (more noise words, a year, or another
    # delimited or bracketed part may follow), so a song named "Live Forever" or
    # "Audio Kids" after " - " keeps its name.
    _DELIMITER_NOISE_WORDS = (
        r"official\s+(?:music\s+)?video|official\s+audio|official\s+lyric\s+video|official\s+visualizer|"
        r"music\s+video|lyric\s+video|lyrics?|visualizer|audio|hd|4k|8k|1080p|hq|mv|clip\s+officiel|video\s+oficial|"
        rf"{_SPANISH_PORTUGUESE_NOISE}|"
        r"(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?|live(?:\s+(?:at|from|in|on)\b[^|\-\/\(\[]*)?|"
        r"radio\s+edit|single\s+version|album\s+version|acoustic(?:\s+version)?|"
        r"deluxe(?:\s+edition)?|extended(?:\s+mix)?|original\s+mix|bonus\s+track|"
        r"ost|soundtrack|original\s+(?:motion\s+picture\s+)?soundtrack|motion\s+picture\s+soundtrack|"
        r"from\s+[\"'\x27\x22].*?[\"'\x27\x22]|from\s+(?:the\s+)?[^|\-\/]+(?:\s+(?:soundtrack|album|movie|film|series|score|ost))\b|"
        r"from\s+(?:the\s+)?(?:motion\s+picture|movie|film|netflix|series|album)\b"
    )
    DELIMITER_NOISE_RE = re.compile(
        r"\s*(?:\||//|-|\u2013|\u2014|:)\s*"
        rf"(?:{_DELIMITER_NOISE_WORDS})(?!\w)"
        rf"(?:[\s,&+/]+(?:{_DELIMITER_NOISE_WORDS}|\d{{4}})(?!\w))*"
        r"(?:\s*(?:\||//|-|\u2013|\u2014|:|[\(\[\{]).*)?\s*$",
        flags=re.IGNORECASE,
    )

    # 2b. A remaster tag written after the name with no delimiter or bracket, as fan
    # re-uploads do ("Song REMASTERED ( original by Artist )"), and anything bracketed after
    # it. The name must come first, so a song called "Remastered Hit" keeps its name.
    BARE_REMASTER_RE = re.compile(
        r"(?<=\w)\s+(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?!\w)"
        r"(?:\s*[\(\[\{].*)?\s*$",
        flags=re.IGNORECASE,
    )

    # 3. Featured artist clauses:
    # Bracketed: (feat. Guest), [ft. Guest], (with Guest), and Spanish and Portuguese
    # (con Guest), (part. Guest), (participação especial de Guest)
    FEAT_BRACKET_RE = re.compile(
        r"[\(\[\{]\s*(?:ft\.?|feat\.?|featuring|with|con(?!\s+letras?\b)|part\.|"
        r"participa[c\u00e7][a\u00e3]o(?:\s+especial)?(?:\s+de)?)\s+([^()\[\]{}]+)[\)\]\}]",
        flags=re.IGNORECASE,
    )
    # Cut off before its bracket closes, as LRCLIB track names often are: "Song (feat. Gue"
    FEAT_UNCLOSED_RE = re.compile(
        r"\s*[\(\[\{]\s*(?:ft\.?|feat\.?|featuring|part\.)\s+[^()\[\]{}]*$",
        flags=re.IGNORECASE,
    )
    # Unbracketed: ft. Guest, feat. Guest, featuring Guest, part. Guest (but not "Part. 2").
    # Not "with Guest" or "con Guest": in a title those are far more often part of the name
    # ("Die With A Smile", "Con Calma")
    FEAT_UNBRACKETED_RE = re.compile(
        r"\s+(?:ft\.?|feat\.?|featuring|part\.(?=\s+\D))\s+([^()\[\]{}]+)$",
        flags=re.IGNORECASE,
    )
    # In an artist string "with Guest" does name a guest: "Lady Gaga with Bruno Mars"
    ARTIST_WITH_RE = re.compile(
        r"\s+with\s+(?!(?:me|you|us|myself|him|her|them)\b)[^()\[\]{}]+$",
        flags=re.IGNORECASE,
    )

    # 4. Artist channel suffixes: "- Topic", "VEVO", "Official Channel"
    TOPIC_SUFFIX_RE = re.compile(r"\s*-\s*topic\b.*$", flags=re.IGNORECASE)
    VEVO_SUFFIX_RE = re.compile(r"(?<=[a-zA-Z0-9])\s*vevo\b.*$", flags=re.IGNORECASE)
    OFFICIAL_CHANNEL_RE = re.compile(
        r"\s*(?:-\s*)?official(?:\s+channel|\s+music\s+video|\s+page)?$", flags=re.IGNORECASE
    )

    # 5. Unicode smart quotes translation table
    SMART_QUOTES = str.maketrans(
        {
            "\u201c": '"',  # Left double quotation mark
            "\u201d": '"',  # Right double quotation mark
            "\u2018": "'",  # Left single quotation mark
            "\u2019": "'",  # Right single quotation mark
            "\u00ab": '"',  # Left-pointing double angle quotation mark
            "\u00bb": '"',  # Right-pointing double angle quotation mark
        }
    )

    @classmethod
    def _strip_unbalanced_brackets(cls, s: str) -> str:
        """Strip orphaned/unbalanced closing or opening brackets from edges of a string."""
        s = s.strip()
        bracket_pairs = (("(", ")"), ("[", "]"), ("{", "}"))
        changed = True
        while changed and s:
            changed = False
            for open_b, close_b in bracket_pairs:
                # Check trailing unbalanced closing or opening brackets
                if (s.endswith(close_b) and s.count(close_b) > s.count(open_b)) or (
                    s.endswith(open_b) and s.count(open_b) > s.count(close_b)
                ):
                    s = s[:-1].strip()
                    changed = True
                # Check leading unbalanced closing or opening brackets
                elif (s.startswith(close_b) and s.count(close_b) > s.count(open_b)) or (
                    s.startswith(open_b) and s.count(open_b) > s.count(close_b)
                ):
                    s = s[1:].strip()
                    changed = True
        return s

    @classmethod
    def extract_featured(cls, text: str) -> str | None:
        if not text:
            return None
        m_bracket = cls.FEAT_BRACKET_RE.search(text)
        if m_bracket:
            return m_bracket.group(1).strip()
        m_unbracket = cls.FEAT_UNBRACKETED_RE.search(text)
        if m_unbracket:
            return m_unbracket.group(1).strip()
        return None

    @classmethod
    def extract_primary_artist(cls, artist_name: str) -> str:
        """Extract primary artist from collaboration strings containing &, feat., ft., x, ,, etc."""
        if not artist_name or not isinstance(artist_name, str):
            return "Unknown Artist"
        a = cls.clean_artist(artist_name)
        if a == "Unknown Artist":
            return "Unknown Artist"
        # First strip trailing feat./ft./featuring/with clause
        feat_pat = r"(?i)\s+(?:feat\.?|ft\.?|featuring|with|part\.)\s+.*$"
        a = re.sub(feat_pat, "", a).strip()
        # Split on collaboration conjunctions: &, and, vs., /, comma, or spaced x
        parts = re.split(r"(?i)\s+(?:&|and|vs\.?|\/)\s+|\s*,\s*|\s+[xX]\s+", a)
        if parts and parts[0].strip():
            primary = parts[0].strip()
            primary = re.sub(r"\s*(?:\||//|-|\u2013|\u2014|:)\s*$", "", primary).strip()
            return primary or "Unknown Artist"
        return a or "Unknown Artist"

    @classmethod
    def extract_base_title(cls, track_name: str) -> str:
        """Extract core/base title by stripping subtitle clauses and version suffixes."""
        if not track_name or not isinstance(track_name, str):
            return ""
        clean = cls.clean_title(track_name)
        if not clean:
            return ""
        # Strip any remaining bracketed or parenthetical clauses
        t = re.sub(r"[\(\[\{].*?[\)\]\}]", "", clean).strip()
        # Split on subtitle delimiters: " - ", en-dash, em-dash, colon
        parts = re.split(r"\s*(?: - | \u2013 | \u2014 | : )\s*", t)
        if parts and parts[0].strip():
            base = parts[0].strip()
            base = re.sub(r"^[\"']+|[\"']+$", "", base).strip()
            base = re.sub(r"\s+", " ", base).strip()
            if len(base) >= 2:
                return base
        return clean

    @classmethod
    def clean_title(cls, title: str) -> str:
        if not title or not isinstance(title, str):
            return ""
        t = title.strip().translate(cls.SMART_QUOTES)

        # Iteratively apply stripping until string stabilizes (max 5 iterations)
        for _ in range(5):
            old_t = t
            # 1. Strip bracketed media & soundtrack noise
            t = cls.BRACKETED_NOISE_RE.sub("", t)
            # 2. Strip delimiter noise
            t = cls.DELIMITER_NOISE_RE.sub("", t)
            t = cls.BARE_REMASTER_RE.sub("", t)
            # 3. Strip bracketed featured artist clauses
            t = cls.FEAT_BRACKET_RE.sub("", t)
            t = cls.FEAT_UNCLOSED_RE.sub("", t)
            # 4. Strip unbracketed featured artist clauses
            t = cls.FEAT_UNBRACKETED_RE.sub("", t)
            # 5. Remove any leftover empty brackets
            t = re.sub(r"[\(\[\{]\s*[\)\]\}]", "", t)
            # 6. Clean trailing delimiters
            t = re.sub(r"\s*(?:\||//|-|\u2013|\u2014|:)\s*$", "", t)
            # 7. Clean residual unbalanced/orphaned brackets at boundaries
            t = cls._strip_unbalanced_brackets(t)
            # 8. Clean trailing delimiters again if bracket stripping exposed one
            t = re.sub(r"\s*(?:\||//|-|\u2013|\u2014|:)\s*$", "", t)
            # 9. Clean quotes and extra whitespace
            t = re.sub(r"^[\"']+|[\"']+$", "", t)
            t = re.sub(r"\s+", " ", t).strip()

            if t == old_t:
                break

        return t

    @classmethod
    def clean_artist(cls, artist: str) -> str:
        if not artist or not isinstance(artist, str):
            return "Unknown Artist"
        a = artist.strip().translate(cls.SMART_QUOTES)
        a = cls.TOPIC_SUFFIX_RE.sub("", a)
        a = cls.VEVO_SUFFIX_RE.sub("", a)
        a = cls.OFFICIAL_CHANNEL_RE.sub("", a)
        # Remove featured artist tags in artist string
        a = cls.FEAT_BRACKET_RE.sub("", a)
        a = cls.FEAT_UNBRACKETED_RE.sub("", a)
        a = cls.ARTIST_WITH_RE.sub("", a)
        # Strip generic brackets
        a = re.sub(r"[\(\[\{].*?[\)\]\}]", "", a)
        a = cls._strip_unbalanced_brackets(a)
        a = re.sub(r"\s*(?:\||//|-|\u2013|\u2014|:)\s*$", "", a)
        a = re.sub(r"^[\"']+|[\"']+$", "", a)
        a = re.sub(r"\s+", " ", a).strip()
        return a or "Unknown Artist"

    @classmethod
    def extract_canonical(
        cls, track_title: str, artist_name: str, artist_is_uploader: bool = False
    ) -> tuple[str, str]:
        """Split a video title into (title, artist). ``artist_is_uploader`` says the artist is
        only the channel that posted the video (yt-dlp had no ``artist`` field): a fan upload
        titled "Artist - Song" then names the real artist before the dash."""
        title = (track_title or "").strip()
        artist = (artist_name or "").strip()

        # Check for delimiters: " - ", en-dash, em-dash
        split_delim = None
        for d in (" - ", " \u2013 ", " \u2014 "):
            if d in title:
                split_delim = d
                break

        if split_delim:
            parts = title.split(split_delim, 1)
            clean_part0 = cls.clean_artist(parts[0])
            clean_part1 = cls.clean_artist(parts[1])
            clean_existing_a = cls.clean_artist(artist)

            # Case 1: Title is "Title - Artist" and artist matches parts[1]
            if (
                clean_existing_a != "Unknown Artist"
                and clean_part1.lower() == clean_existing_a.lower()
            ):
                title = parts[0].strip()
                artist = parts[1].strip()
            # Case 2: Title is "Artist - Title" (parts[0] matches artist or artist is unknown/generic)
            # or a fan upload, "Artist - Song" posted by a channel that is neither. For a fan
            # upload the dash must survive cleaning, so "Song - Remastered 2011" or
            # "Song - Live" from a channel without an artist field keeps its title.
            elif (
                not artist
                or artist in ("Unknown Artist", "Unknown", "Various Artists")
                or clean_existing_a in ("Unknown Artist", "Unknown", "Various Artists")
                or clean_part0.lower() == clean_existing_a.lower()
                or (
                    artist_is_uploader
                    and clean_part0 != "Unknown Artist"
                    and split_delim in cls.clean_title(title)
                    and bool(cls.clean_title(parts[1]))
                )
            ):
                artist = parts[0].strip()
                title = parts[1].strip()

        clean_t = cls.clean_title(title)
        clean_a = cls.clean_artist(artist)
        return (clean_t, clean_a)

    @classmethod
    def normalize_track_metadata(
        cls, title: str, artist: str, artist_is_uploader: bool = False
    ) -> tuple[str, str]:
        return cls.extract_canonical(title, artist, artist_is_uploader)


class LyricsService:
    def __init__(self):
        self.lrclib_url = "https://lrclib.net/api"

    def fetch_lyrics(
        self, track_title: str, artist_name: str, duration: float | None = None
    ) -> dict[str, Any]:
        """
        Fetch synced or plain lyrics from LRCLIB, syncedlyrics, or NetEase.
        Returns structured dict with raw text, synced lines, and source metadata. The
        lines are tidied (clean_fetched_lines); the raw text stays as fetched.
        """
        result = self._fetch_lyrics_raw(track_title, artist_name, duration)
        if result.get("lines"):
            result = {**result, "lines": clean_fetched_lines(result["lines"])}
        return result

    def _fetch_lyrics_raw(
        self, track_title: str, artist_name: str, duration: float | None = None
    ) -> dict[str, Any]:
        result = self._one_round(track_title, artist_name, duration)
        if result.get("unanswered"):
            # A site that was down or slow for a moment is often back a few seconds later,
            # and the lookup runs beside the separation, which takes far longer. One more
            # round, and what it says stands: lyrics, no lyrics, or still no answer
            logger.info(
                f"Lyric sites did not answer for {track_title!r} ({result['unanswered']}); "
                "asking once more"
            )
            time.sleep(max(0.0, ANOTHER_ROUND_AFTER_SEC))
            result = self._one_round(track_title, artist_name, duration)
        return result

    def _one_round(
        self, track_title: str, artist_name: str, duration: float | None = None
    ) -> dict[str, Any]:
        """One pass over the lyric sites; an empty answer says which did not answer."""
        with noting_silence() as silent:
            result = self._look_up(track_title, artist_name, duration)
        if result.get("source") == "none" and silent:
            # Not "this song has no lyrics": the sites that would know did not answer
            result = {**result, "unanswered": list(silent)}
        return result

    def _look_up(
        self, track_title: str, artist_name: str, duration: float | None = None
    ) -> dict[str, Any]:
        clean_title, clean_artist = LyricsNormalizer.normalize_track_metadata(
            track_title, artist_name
        )

        # 1. Try LRCLIB API first
        lrclib_res = self._fetch_from_lrclib(clean_title, clean_artist, duration)
        if lrclib_res:
            if lrclib_res.get("synced") and writes_repeats_once(lrclib_res.get("lines") or []):
                fuller = self._fuller_transcription(
                    lrclib_res, f"{clean_artist} - {clean_title}", duration
                )
                if fuller:
                    return fuller
            return lrclib_res

        # 2. Try syncedlyrics library with strict timeout
        from concurrent.futures import ThreadPoolExecutor
        from concurrent.futures import TimeoutError as FuturesTimeout

        query = f"{clean_artist} - {clean_title}"
        # Not a `with` block: leaving one waits for the search to finish, which defeated the
        # timeout. A late result is simply dropped.
        executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="syncedlyrics")
        try:
            future = executor.submit(syncedlyrics.search, query)
            lrc_content = future.result(timeout=SYNCEDLYRICS_TIMEOUT_SEC)

            if isinstance(lrc_content, str) and lrc_content.strip():
                fitted = self._last_resort_fits(lrc_content, clean_title, clean_artist, duration)
                if fitted:
                    return fitted
        except FuturesTimeout:
            _did_not_answer(OTHER_SITES)
            logger.warning(
                f"syncedlyrics search timed out after {SYNCEDLYRICS_TIMEOUT_SEC:g} seconds for {query}"
            )
        except Exception as e:
            _did_not_answer(OTHER_SITES)
            logger.warning(f"syncedlyrics search failed: {e}")
        finally:
            executor.shutdown(wait=False, cancel_futures=True)

        return {"source": "none", "synced": False, "plain_lyrics": "", "lrc": "", "lines": []}

    def _last_resort_fits(
        self,
        lrc_content: str,
        title: str,
        artist: str,
        duration: float | None,
    ) -> dict[str, Any] | None:
        """syncedlyrics' hit, kept only when it looks like this song: its title, artist and
        length, and not an instrumental given another song's words."""
        if _INSTRUMENTAL_WORDS.search(f"{title} {artist}"):
            return None
        meta = {key.lower(): value.strip() for key, value in _LRC_META.findall(lrc_content)}
        cand = {
            "trackName": meta.get("ti", ""),
            "artistName": meta.get("ar", ""),
            "duration": _lrc_length_seconds(meta.get("length")),
        }
        if (cand["trackName"] or cand["artistName"]) and not self.is_related(cand, title, artist):
            return None
        if self.is_lrc(lrc_content):
            parsed_lines = self.parse_lrc(lrc_content)
            if not parsed_lines or _lyrics_look_instrumental(parsed_lines):
                return None
            last = max((float(line.get("end_time") or 0) for line in parsed_lines), default=0.0)
            if cand["duration"] and not self.duration_matches(
                {"duration": cand["duration"]}, duration
            ):
                return None
            if duration and last > float(duration) + DURATION_MATCH_SEC:
                return None
            return {
                "source": "syncedlyrics",
                "synced": True,
                "plain_lyrics": "\n".join(line["text"] for line in parsed_lines),
                "lrc": lrc_content,
                "lines": parsed_lines,
            }
        plain_lines = self.parse_plain_text(lrc_content)
        if not plain_lines or _lyrics_look_instrumental(plain_lines):
            return None
        return {
            "source": "syncedlyrics",
            "synced": False,
            "plain_lyrics": lrc_content.strip(),
            "lrc": "",
            "lines": plain_lines,
        }

    def _fuller_transcription(
        self, current: dict[str, Any], query: str, duration: float | None = None
    ) -> dict[str, Any] | None:
        """NetEase's synced lyrics for the song when they are a fuller transcription of the
        same song than ``current`` and fit the audio's ``duration`` (is_fuller_transcription),
        else None. NetEase often writes out the repeats an LRCLIB upload lists once."""
        text = self._netease_lrc(query)
        if text is None:
            return None
        lines = self.parse_lrc(text)
        if not is_fuller_transcription(current, text, lines, duration):
            return None
        logger.info(f"Using NetEase's fuller lyrics for {query}: {len(lines)} lines")
        return self._netease_listing(text, lines)

    def _netease_lrc(self, query: str) -> str | None:
        """NetEase's synced lyrics for a search, as LRC text; None when it has none, does
        not answer in SYNCEDLYRICS_TIMEOUT_SEC or fails."""
        from concurrent.futures import ThreadPoolExecutor
        from concurrent.futures import TimeoutError as FuturesTimeout

        executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="netease")
        try:
            future = executor.submit(
                syncedlyrics.search, query, synced_only=True, providers=["NetEase"]
            )
            text = future.result(timeout=SYNCEDLYRICS_TIMEOUT_SEC)
        except FuturesTimeout:
            logger.info(f"NetEase lookup timed out for {query}")
            return None
        except Exception as e:
            logger.info(f"NetEase lookup failed for {query}: {e}")
            return None
        finally:
            executor.shutdown(wait=False, cancel_futures=True)
        if not isinstance(text, str) or not self.is_lrc(text):
            return None
        return text

    @staticmethod
    def _netease_listing(text: str, lines: list[dict[str, Any]]) -> dict[str, Any]:
        return {
            "source": "netease",
            "source_id": None,
            "synced": True,
            "plain_lyrics": "\n".join(line["text"] for line in lines),
            "lrc": text,
            "lines": lines,
        }

    def other_listings(
        self,
        track_title: str,
        artist_name: str,
        duration: float | None = None,
        limit: int = OTHER_LISTINGS,
    ) -> list[dict[str, Any]]:
        """The song's other listings, beside the one fetch_lyrics answers, as lyric data
        (fetch_lyrics's keys, the lines tidied the same way): up to ``limit`` of LRCLIB's
        search results for the song, best first (score_candidate), then NetEase's synced
        lyrics. The intake compares them with what was heard sung (lyric_choice), so the
        one fetch_lyrics chose may be among them. Other songs' listings and instrumentals
        are left out. Timing made for a recording of another length is not offered: such a
        listing comes as plain lyrics, and NetEase's is left out when its lines start after
        the audio ends. A site that does not answer only means fewer listings."""
        title, artist = LyricsNormalizer.normalize_track_metadata(track_title, artist_name)
        params = {
            name: value for name, value in (("track_name", title), ("artist_name", artist)) if value
        }
        results = self._search_lrclib(params) if params else []
        items = [
            item
            for item in results
            if isinstance(item, dict)
            and not item.get("instrumental")
            and self.is_related(item, title, artist)
        ]
        items.sort(
            key=lambda item: self.score_candidate(item, title, artist, duration), reverse=True
        )
        listings = []
        for item in items[: max(0, limit)]:
            fits = self.duration_matches(item, duration)
            listing = self._as_listing(item if fits else self._as_plain(item), "lrclib_search")
            if listing:
                listings.append(listing)
        text = self._netease_lrc(f"{artist} - {title}") if title else None
        if text:
            lines = self.parse_lrc(text)
            reach = max((float(line.get("start_time", 0)) for line in lines), default=0.0)
            if lines and not (duration and reach > float(duration)):
                listings.append(self._netease_listing(text, lines))
        return [{**listing, "lines": clean_fetched_lines(listing["lines"])} for listing in listings]

    @classmethod
    def calculate_similarity(cls, str1: str, str2: str) -> float:
        """
        Calculate string similarity combining SequenceMatcher ratio, token-set intersection,
        and token-sort ratio for resilience against extra words and token reordering.
        Cached (_similarity): ranking compares the same names many times.
        """
        return _similarity(str1, str2)

    @staticmethod
    def _uncached_similarity(str1: str, str2: str) -> float:
        if not str1 and not str2:
            return 1.0
        if not str1 or not str2:
            return 0.0

        s1 = str(str1).lower().strip()
        s2 = str(str2).lower().strip()
        if s1 == s2:
            return 1.0

        seq_ratio = difflib.SequenceMatcher(None, s1, s2).ratio()

        # Token-level similarity
        t1 = set(re.findall(r"\w+", s1))
        t2 = set(re.findall(r"\w+", s2))

        if not t1 or not t2:
            return seq_ratio

        common = t1 & t2
        coverage1 = len(common) / len(t1)
        coverage2 = len(common) / len(t2)
        jaccard = len(common) / len(t1 | t2)

        sorted_s1 = " ".join(sorted(t1))
        sorted_s2 = " ".join(sorted(t2))
        sort_ratio = difflib.SequenceMatcher(None, sorted_s1, sorted_s2).ratio()

        subset_bonus = (
            0.9 * max(coverage1, coverage2) if (t1.issubset(t2) or t2.issubset(t1)) else 0.0
        )
        best_token_sim = max(jaccard, sort_ratio, subset_bonus)
        combined = (0.4 * seq_ratio) + (0.6 * best_token_sim)
        return max(seq_ratio, combined)

    @staticmethod
    def candidate_song_name(track: str, artist: str = "", album: str = "") -> str:
        """A candidate's track name without what LRCLIB uploaders add to it: a leading
        "Artist - " or "Album - " ("Protos - Laser Sharks"), and version or featuring
        clauses, even cut off ("Laser Sharks (Original Mix)", "Song (feat. Gue")."""
        name = (track or "").strip()
        for prefix in (artist, album):
            prefix = (prefix or "").strip()
            if not prefix:
                continue
            for d in (" - ", " \u2013 ", " \u2014 "):
                head, sep, rest = name.partition(d)
                if (
                    sep
                    and rest.strip()
                    and LyricsService.calculate_similarity(
                        LyricsNormalizer.clean_artist(head), LyricsNormalizer.clean_artist(prefix)
                    )
                    >= 0.9
                ):
                    name = rest.strip()
                    break
        return LyricsNormalizer.clean_title(name) or name

    @classmethod
    def metadata_similarity(
        cls, cand: dict[str, Any], target_title: str, target_artist: str
    ) -> tuple[float, float]:
        """(best title similarity 0-1, combined similarity 0-70) of a candidate's title and
        artist with the target's, allowing for title and artist swapped (5 points less). The
        title counts at its better match, as given or as its song name (candidate_song_name
        of both sides)."""
        c_title = str(cand.get("trackName") or cand.get("name") or cand.get("title") or "")
        c_artist = str(cand.get("artistName") or cand.get("artist") or "")
        c_album = str(cand.get("albumName") or cand.get("album") or "")

        title_sim = cls.calculate_similarity(target_title, c_title)
        if c_title:
            names = (
                _song_name(target_title, target_artist, ""),
                _song_name(c_title, c_artist, c_album),
            )
            if names != (target_title, c_title):  # only when cleaning changed a name
                title_sim = max(title_sim, cls.calculate_similarity(*names))
        artist_sim = cls.calculate_similarity(target_artist, c_artist)

        swapped_title_sim = cls.calculate_similarity(target_title, c_artist)
        swapped_artist_sim = cls.calculate_similarity(target_artist, c_title)

        direct_sim = (40.0 * title_sim) + (30.0 * artist_sim)
        swapped_sim = (40.0 * swapped_title_sim) + (30.0 * swapped_artist_sim)
        meta_sim = max(direct_sim, max(0.0, swapped_sim - 5.0))
        return max(title_sim, swapped_title_sim), meta_sim

    @classmethod
    def is_related(cls, cand: dict[str, Any], target_title: str, target_artist: str) -> bool:
        """Whether a candidate is plausibly the song asked for (score_candidate's unrelated
        test: title similarity of at least 0.40, combined similarity of at least 35/70, and
        not another artist's song of another name, is_other_artists_song)."""
        names = ("trackName", "name", "title", "artistName", "artist")
        if not any(str(cand.get(key) or "").strip() for key in names):
            return True  # nothing to compare
        best_title_sim, meta_sim = cls.metadata_similarity(cand, target_title, target_artist)
        return (
            best_title_sim >= 0.40
            and meta_sim >= 35.0
            and not cls.is_other_artists_song(cand, target_title, target_artist)
        )

    @staticmethod
    def same_artist(name: str, target_artist: str) -> bool:
        """Whether two artist credits name one artist (SAME_ARTIST_SIM), as written or by
        their primary artist ("Taylor Swift feat. Ed Sheeran")."""
        if _similarity(name, target_artist) >= SAME_ARTIST_SIM:
            return True
        primary = LyricsNormalizer.extract_primary_artist
        return _similarity(primary(name), primary(target_artist)) >= SAME_ARTIST_SIM

    @classmethod
    def is_other_artists_song(
        cls, cand: dict[str, Any], target_title: str, target_artist: str
    ) -> bool:
        """Whether a candidate is another artist's song under another name, such as
        Guerilla Black's "You're The One" for Imperial Teen's "You're One": alike titles, but
        not the song. Another artist's listing still counts when it has the song's very name
        (a cover, or an upload credited to a channel), when the artist and title are
        swapped, or when the target's title names the candidate's artist (an "Artist - Song"
        upload title). An unknown artist on either side decides nothing."""
        c_title = str(cand.get("trackName") or cand.get("name") or cand.get("title") or "")
        c_artist = str(cand.get("artistName") or cand.get("artist") or "")
        c_album = str(cand.get("albumName") or cand.get("album") or "")
        target_artist = (target_artist or "").strip()
        if not c_artist.strip() or not target_artist or target_artist == "Unknown Artist":
            return False
        if cls.same_artist(c_artist, target_artist) or cls.same_artist(c_title, target_artist):
            return False
        artist_words = set(re.findall(r"\w+", c_artist.casefold()))
        if artist_words and artist_words <= set(re.findall(r"\w+", target_title.casefold())):
            return False
        wanted = _song_key(_song_name(target_title, target_artist, ""))
        return wanted not in (_song_key(c_title), _song_key(_song_name(c_title, c_artist, c_album)))

    @staticmethod
    def duration_matches(cand: dict[str, Any], target_duration: float | None) -> bool:
        """Whether a candidate's length fits the audio within DURATION_MATCH_SEC (also when
        either length is unknown)."""
        try:
            cand_duration = float(cand.get("duration") or 0)
        except (TypeError, ValueError):
            cand_duration = 0.0
        if not target_duration or not math.isfinite(cand_duration) or cand_duration <= 0:
            return True
        return abs(cand_duration - float(target_duration)) <= DURATION_MATCH_SEC

    @staticmethod
    def lyric_quality(text: str) -> tuple[float, list[str]]:
        """(penalty, flags) for how sloppy a lyric file looks, from QUALITY_PENALTIES:
        mostly ALL CAPS, lines too long to sing as one, "x2" repeat markers, translator's
        notes, or three or more lines crammed into the file's last two seconds."""
        flags: list[str] = []
        stamps: list[float] = []
        lines: list[str] = []
        for raw in (text or "").splitlines():
            for m in _LRC_TAG.finditer(raw):
                frac = float(f"0.{m.group(3)}") if m.group(3) else 0.0
                stamps.append(int(m.group(1)) * 60 + int(m.group(2)) + frac)
            line = re.sub(r"\[[^\]]*\]|<[^>]*>", "", raw).strip()
            if line:
                lines.append(line)
        if is_all_caps(lines):
            flags.append("all_caps")
        if any(len(line) > LONG_LINE_CHARS for line in lines):
            flags.append("long_lines")
        if any(repeat_marker(line) for line in lines):
            flags.append("repeat_markers")
        if any(is_annotation(line) for line in lines):
            flags.append("annotations")
        if len(stamps) >= 6:
            last = max(stamps)
            # The closing empty timestamp does not count as a crammed line
            if sum(1 for t in stamps if last - 2.0 <= t < last) >= 3:
                flags.append("crammed_tail")
        return sum(QUALITY_PENALTIES[f] for f in flags), flags

    @classmethod
    def score_candidate(
        cls,
        cand: dict[str, Any],
        target_title: str,
        target_artist: str,
        target_duration: float | None = None,
    ) -> float:
        """
        Score a single candidate using multi-objective metrics:
          - Synced lyrics preference (+100.0 bonus / -10.0 penalty)
          - Line count completeness (+1.0 per line up to +20.0; penalty -140.0 if < 6 lines when duration > 60s or duration is None)
          - Truncated snippet penalty (-130.0 if latest timestamp < 0.5 * duration)
          - Synced bonus gating: revoke +100.0 bonus if candidate is a stub, truncated snippet, or unrelated song (< 35/70 similarity or title < 0.40)
          - Unrelated metadata mismatch penalty (-60.0)
          - Duration proximity & escalated mismatch penalty for differences > 30s
          - Token-set / fuzzy string similarity with swapped artist/title tolerance
        """
        synced_lrc = (cand.get("syncedLyrics") or "").strip()
        plain_lrc = (cand.get("plainLyrics") or "").strip()
        if not synced_lrc and not plain_lrc:
            return -1000.0

        is_synced = bool(synced_lrc and cls.is_lrc(synced_lrc))

        # Parse line count
        if is_synced:
            parsed_lines = cls.parse_lrc(synced_lrc)
            line_count = len(parsed_lines)
        else:
            line_count = len([line for line in plain_lrc.splitlines() if line.strip()])

        # Safe duration extraction
        valid_target_dur: float | None = None
        if target_duration is not None:
            try:
                t_dur = float(target_duration)
                if math.isfinite(t_dur) and t_dur > 0:
                    valid_target_dur = t_dur
            except (ValueError, TypeError):
                pass

        cand_dur: float | None = None
        try:
            c_dur = float(cand.get("duration", 0) or 0)
            if math.isfinite(c_dur) and c_dur > 0:
                cand_dur = c_dur
        except (ValueError, TypeError):
            pass

        # Effective duration: fallback to cand_dur when target_duration is None
        effective_duration = valid_target_dur if valid_target_dur is not None else cand_dur

        # 1. Title & Artist Similarity (Token-set, SequenceMatcher, and Swapped check)
        best_title_sim, meta_sim = cls.metadata_similarity(cand, target_title, target_artist)

        # Unrelated check: title similarity < 0.40 or combined similarity < 35.0 (out of 70.0),
        # or another artist's song of another name
        is_unrelated = bool(
            best_title_sim < 0.40
            or meta_sim < 35.0
            or cls.is_other_artists_song(cand, target_title, target_artist)
        )

        # Completeness / Stub check:
        # If target duration > 60s, or cand duration > 60s, or target_duration is None
        is_long_or_unknown = bool(
            valid_target_dur is None
            or (effective_duration is not None and effective_duration > 60.0)
        )
        is_stub = bool(is_long_or_unknown and line_count < 6)

        # Truncated snippet check (for synced lyrics):
        is_truncated = False
        if is_synced and effective_duration and effective_duration > 60.0:
            ts_matches = re.findall(r"\[(\d{1,4}):(\d{2})(?:\.(\d{1,3}))?\]", synced_lrc)
            if ts_matches:
                max_ts = 0.0
                for m in ts_matches:
                    mins = int(m[0])
                    secs = int(m[1])
                    frac = float(f"0.{m[2]}") if m[2] else 0.0
                    ts = mins * 60 + secs + frac
                    if ts > max_ts:
                        max_ts = ts
                if max_ts < 0.5 * effective_duration:
                    is_truncated = True

        score = 0.0

        # 2. Synced Lyrics Preference & Gating:
        # Gate the +100.0 bonus on not being a stub, not being a truncated snippet, and not being unrelated
        if is_synced:
            if not is_stub and not is_truncated and not is_unrelated:
                score += 100.0
        else:
            score -= 10.0

        # 3. Line count completeness scoring
        if is_stub:
            score -= 140.0
        else:
            score += min(20.0, float(line_count) * 1.0)

        # 4. Truncated snippet penalty
        if is_truncated and not is_stub:
            score -= 130.0

        # 5. Unrelated song mismatch penalty
        if is_unrelated:
            score -= 60.0

        # 6. Duration Proximity & Escalated Mismatch Penalty (>30s)
        if valid_target_dur is not None and cand_dur is not None:
            diff = abs(cand_dur - valid_target_dur)
            if diff <= 3.0:
                score += 50.0 - (diff * 2.0)
            elif diff <= 8.0:
                score += 35.0 - ((diff - 3.0) * 2.0)
            elif diff <= 20.0:
                score += 15.0 - ((diff - 8.0) * 1.0)
            elif diff <= 30.0:
                score -= 10.0 + ((diff - 20.0) * 1.5)
            else:
                score -= min(120.0, 25.0 + ((diff - 30.0) * 2.5))

        # 7. Add metadata similarity
        score += meta_sim

        # 8. A sloppy transcription loses to a clean one of the same song
        score -= cls.lyric_quality(synced_lrc if is_synced else plain_lrc)[0]

        return score

    @classmethod
    def rank_candidates_with_score(
        cls,
        candidates: list[dict[str, Any]],
        target_title: str,
        target_artist: str,
        target_duration: float | None = None,
    ) -> tuple[dict[str, Any] | None, float]:
        if not candidates or not isinstance(candidates, list):
            return None, -float("inf")

        scored: list[tuple[float, dict[str, Any]]] = []
        for cand in candidates:
            if not isinstance(cand, dict):
                continue
            synced_lrc = (cand.get("syncedLyrics") or "").strip()
            plain_lrc = (cand.get("plainLyrics") or "").strip()
            if not synced_lrc and not plain_lrc:
                continue

            score = cls.score_candidate(cand, target_title, target_artist, target_duration)
            scored.append((score, cand))

        if not scored:
            return None, -float("inf")

        # Stable sort preserving original candidate order for ties
        scored.sort(key=lambda x: x[0], reverse=True)
        return scored[0][1], scored[0][0]

    @classmethod
    def rank_candidates(
        cls,
        candidates: list[dict[str, Any]],
        target_title: str,
        target_artist: str,
        target_duration: float | None = None,
    ) -> dict[str, Any] | None:
        """
        Rank search candidates from LRCLIB using a multi-objective scoring formula.
        Returns the top-ranked candidate dict or None.
        """
        best_cand, _ = cls.rank_candidates_with_score(
            candidates, target_title, target_artist, target_duration
        )
        return best_cand

    @classmethod
    def generate_query_ladder(
        cls, track_name: str, artist_name: str, duration: float | None = None
    ) -> list[dict[str, Any]]:
        """
        Generate multi-stage LRCLIB query fallback ladder:
          Stage 1: Exact /api/get with duration (if duration > 0)
          Stage 2: Exact /api/get without duration
          Stage 3: Search q = f"{clean_title} {clean_artist}"
          Stage 4: Search q = f"{clean_title} {primary_artist}" (if different)
          Stage 5: Search q = f"{base_title} {primary_artist}" (if different)
          Stage 6: Search swapped q = f"{clean_artist} {clean_title}"
          Stage 7: Search q = f"{base_title}" (title-only)
        """
        clean_title, clean_artist = LyricsNormalizer.normalize_track_metadata(
            track_name, artist_name
        )
        primary_artist = LyricsNormalizer.extract_primary_artist(clean_artist)
        base_title = LyricsNormalizer.extract_base_title(clean_title)

        ladder: list[dict[str, Any]] = []

        is_valid_duration = (
            duration is not None
            and isinstance(duration, (int, float))
            and math.isfinite(duration)
            and duration > 0
        )
        safe_duration = int(duration) if is_valid_duration else None

        # Stage 1: Exact /api/get with duration (only if valid, finite, > 0)
        if safe_duration is not None:
            ladder.append(
                {
                    "stage": 1,
                    "type": "get",
                    "endpoint": "/get",
                    "track_name": clean_title,
                    "artist_name": clean_artist,
                    "duration": safe_duration,
                    "params": {
                        "track_name": clean_title,
                        "artist_name": clean_artist,
                        "duration": safe_duration,
                    },
                    "description": "Exact GET with duration",
                }
            )

        # Stage 2: Exact /api/get without duration
        ladder.append(
            {
                "stage": 2,
                "type": "get",
                "endpoint": "/get",
                "track_name": clean_title,
                "artist_name": clean_artist,
                "params": {
                    "track_name": clean_title,
                    "artist_name": clean_artist,
                },
                "description": "Exact GET without duration",
            }
        )

        # Stage 3: Search q = f"{clean_title} {clean_artist}"
        q3 = f"{clean_title} {clean_artist}".strip()
        ladder.append(
            {
                "stage": 3,
                "type": "search",
                "endpoint": "/search",
                "q": q3,
                "params": {"q": q3},
                "description": "Search clean title and clean artist",
            }
        )

        # Stage 4: Search q = f"{clean_title} {primary_artist}" (if different)
        q4 = f"{clean_title} {primary_artist}".strip()
        if (
            primary_artist
            and primary_artist.lower() != clean_artist.lower()
            and q4.lower() != q3.lower()
        ):
            ladder.append(
                {
                    "stage": 4,
                    "type": "search",
                    "endpoint": "/search",
                    "q": q4,
                    "params": {"q": q4},
                    "description": "Search clean title and primary artist",
                }
            )

        # Stage 5: Search q = f"{base_title} {primary_artist}" (if different)
        q5 = f"{base_title} {primary_artist}".strip()
        if base_title and q5.lower() not in (q3.lower(), q4.lower()):
            ladder.append(
                {
                    "stage": 5,
                    "type": "search",
                    "endpoint": "/search",
                    "q": q5,
                    "params": {"q": q5},
                    "description": "Search base title and primary artist",
                }
            )

        # Stage 6: Search swapped q = f"{clean_artist} {clean_title}"
        q6 = f"{clean_artist} {clean_title}".strip()
        if clean_artist and clean_artist != "Unknown Artist" and q6.lower() != q3.lower():
            ladder.append(
                {
                    "stage": 6,
                    "type": "search",
                    "endpoint": "/search",
                    "q": q6,
                    "params": {"q": q6},
                    "description": "Search swapped artist and title",
                }
            )

        # Stage 7: Search q = f"{base_title}" (title-only)
        q7 = base_title.strip()
        seen_queries = {q3.lower(), q4.lower(), q5.lower(), q6.lower()}
        if q7 and q7.lower() not in seen_queries:
            ladder.append(
                {
                    "stage": 7,
                    "type": "search",
                    "endpoint": "/search",
                    "q": q7,
                    "params": {"q": q7},
                    "description": "Search base title only",
                }
            )

        return ladder

    @staticmethod
    def normalize_candidate(item: dict[str, Any]) -> dict[str, Any]:
        """An LRCLIB search result with the studio's snake_case keys (LRCLIB answers in
        camelCase) and safe types: missing or null fields become empty values."""
        return {
            "id": item.get("id"),
            "track_name": item.get("trackName") or item.get("name") or item.get("track_name") or "",
            "artist_name": item.get("artistName") or item.get("artist_name") or "",
            "album_name": item.get("albumName") or item.get("album_name") or "",
            "duration": float(item.get("duration", 0.0) or 0.0),
            "instrumental": bool(item.get("instrumental", False)),
            "plain_lyrics": item.get("plainLyrics") or item.get("plain_lyrics") or "",
            "synced_lyrics": item.get("syncedLyrics") or item.get("synced_lyrics") or "",
        }

    def search_lyrics(
        self, track_name: str, artist_name: str | None = None, duration: float | None = None
    ) -> list[dict[str, Any]]:
        """LRCLIB's candidates for a title and artist, for the studio's lyric picker: a
        structured search, then a free-text one when that finds nothing. They come best
        first (score_candidate, LRCLIB's order on ties), each with the ``quality_flags`` of
        lyric_quality. A network error gives no candidates."""
        title = (track_name or "").strip()
        artist = (artist_name or "").strip()
        params = {
            name: value for name, value in (("track_name", title), ("artist_name", artist)) if value
        }
        results = self._search_lrclib(params)
        if not results and (title or artist):
            results = self._search_lrclib({"q": f"{title} {artist}".strip()})
        items = [item for item in results if isinstance(item, dict)]
        scored = sorted(
            items,
            key=lambda item: self.score_candidate(item, title, artist, duration),
            reverse=True,
        )
        out = []
        for item in scored:
            text = item.get("syncedLyrics") or item.get("plainLyrics") or ""
            out.append(
                {**self.normalize_candidate(item), "quality_flags": self.lyric_quality(text)[1]}
            )
        return out

    def _search_lrclib(self, params: dict[str, str]) -> list[Any]:
        data = lrclib_json(f"{self.lrclib_url}/search", params)
        return data if isinstance(data, list) else []

    @classmethod
    def _as_plain(cls, cand: dict[str, Any]) -> dict[str, Any]:
        """A candidate without its timing: its plain lyrics, or its synced lines' text."""
        lrc = cand.get("syncedLyrics") or ""
        if not lrc or not cls.is_lrc(lrc):
            return cand
        plain = cand.get("plainLyrics") or "\n".join(x["text"] for x in cls.parse_lrc(lrc))
        return {**cand, "syncedLyrics": "", "plainLyrics": plain}

    @classmethod
    def _as_listing(cls, cand: dict[str, Any], source: str) -> dict[str, Any] | None:
        """An LRCLIB candidate as lyric data (its timed lines, else its plain lyrics' lines);
        None when it holds no lines."""
        lrc = cand.get("syncedLyrics") or ""
        plain = cand.get("plainLyrics") or ""
        has_synced = bool(lrc) and cls.is_lrc(lrc)
        lines = cls.parse_lrc(lrc) if has_synced else cls.parse_plain_text(plain)
        if not lines:
            return None
        return {
            "source": source,
            "source_id": cand.get("id"),
            "synced": has_synced,
            "plain_lyrics": plain,
            "lrc": lrc if has_synced else "",
            "lines": lines,
        }

    def _fetch_from_lrclib(
        self, track_name: str, artist_name: str, duration: float | None
    ) -> dict[str, Any] | None:
        try:
            safe_duration = (
                float(duration)
                if (
                    duration is not None
                    and isinstance(duration, (int, float))
                    and math.isfinite(duration)
                    and duration > 0
                )
                else None
            )
            ladder = self.generate_query_ladder(track_name, artist_name, safe_duration)
            clean_title, clean_artist = LyricsNormalizer.normalize_track_metadata(
                track_name, artist_name
            )

            exact_plain_cand: dict[str, Any] | None = None
            exact_synced_cand: dict[str, Any] | None = None
            best_candidate_overall: dict[str, Any] | None = None
            best_score_overall: float = -float("inf")

            for step in ladder:
                stype = step["type"]
                endpoint = step["endpoint"]
                params = step["params"]

                # A request that fails (a timeout, a bad answer) only loses its own stage:
                # what earlier stages found is still used
                payload = lrclib_json(f"{self.lrclib_url}{endpoint}", params)

                if stype == "get":
                    if payload is not None:
                        data = payload
                        if isinstance(data, list) and data:
                            data = data[0]
                        if not isinstance(data, dict):
                            continue
                        data.setdefault("trackName", clean_title)
                        data.setdefault("artistName", clean_artist)
                        synced = bool(data.get("syncedLyrics"))
                        lrc = data.get("syncedLyrics") or ""
                        plain = data.get("plainLyrics") or ""
                        if plain and exact_plain_cand is None:
                            exact_plain_cand = {**data, "syncedLyrics": ""}

                        if synced and self.is_lrc(lrc):
                            if exact_synced_cand is None:
                                exact_synced_cand = data
                            score = self.score_candidate(
                                data, clean_title, clean_artist, safe_duration
                            )
                            # Without a duration in the query LRCLIB returns any version of
                            # the song (live, extended, music video), whose timing would not fit
                            if score > 0 and self.duration_matches(data, safe_duration):
                                lines = self.parse_lrc(lrc)
                                return {
                                    "source": "lrclib",
                                    "source_id": data.get("id"),
                                    "synced": True,
                                    "plain_lyrics": plain,
                                    "lrc": lrc,
                                    "lines": lines,
                                }
                    # If 404 or plain-only or invalid synced, proceed to next stage

                elif stype == "search" and payload is not None:
                    results = payload
                    if results and isinstance(results, list):
                        best_cand, cand_score = self.rank_candidates_with_score(
                            results,
                            target_title=clean_title,
                            target_artist=clean_artist,
                            target_duration=safe_duration,
                        )
                        if best_cand and cand_score > best_score_overall:
                            best_score_overall = cand_score
                            best_candidate_overall = best_cand

                            # If we found a high quality synced candidate in search:
                            has_synced = bool(best_cand.get("syncedLyrics")) and self.is_lrc(
                                best_cand["syncedLyrics"]
                            )
                            # An unrelated song can still score 50 on length and line count
                            if (
                                has_synced
                                and cand_score >= 50.0
                                and self.duration_matches(best_cand, safe_duration)
                                and self.is_related(best_cand, clean_title, clean_artist)
                            ):
                                lrc = best_cand["syncedLyrics"]
                                plain = best_cand.get("plainLyrics") or ""
                                return {
                                    "source": "lrclib_search",
                                    "source_id": best_cand.get("id"),
                                    "synced": True,
                                    "plain_lyrics": plain,
                                    "lrc": lrc,
                                    "lines": self.parse_lrc(lrc),
                                }

            # Every stage done without an early answer: the best-scoring of the search's best
            # candidate and the exact matches. A search hit for another song never wins.
            if best_candidate_overall is not None and not self.is_related(
                best_candidate_overall, clean_title, clean_artist
            ):
                best_candidate_overall = None
            finalists: list[tuple[float, int, dict[str, Any], str]] = []
            for order, (cand, source) in enumerate(
                (
                    (exact_synced_cand, "lrclib"),
                    (exact_plain_cand, "lrclib"),
                    (best_candidate_overall, "lrclib_search"),
                )
            ):
                if cand is not None:
                    # Timing made for a version of another length earns no credit here: it
                    # is ranked by its words alone, so this version's plain lyrics beat it.
                    # If it still wins, its timing is kept (the aligner corrects it).
                    ranked = cand
                    if not self.duration_matches(cand, safe_duration):
                        ranked = self._as_plain(cand)
                    score = self.score_candidate(ranked, clean_title, clean_artist, safe_duration)
                    finalists.append((score, -order, cand, source))
            if finalists:
                _, _, chosen, source = max(finalists, key=lambda x: (x[0], x[1]))
                listing = self._as_listing(chosen, source)
                if listing:
                    return listing

        except Exception as e:
            logger.warning(f"LRCLIB fetch error: {e}")
        return None

    @staticmethod
    def is_lrc(text: str) -> bool:
        """
        Checks whether the given lyrics text contains LRC-formatted line timestamps
        such as [mm:ss.xx], [mm:ss.xxx] or [mm:ss:xx]. Safely ignores metadata headers
        ([ti:...]) and section headers ([Verse 1], [Chorus]).
        """
        if not text or not isinstance(text, str):
            return False
        return bool(re.search(r"\[\d{1,4}:\d{2}(?:[.:]\d{1,3})?\]", text))

    @staticmethod
    def parse_lrc(lrc_text: str) -> list[dict[str, Any]]:
        """Parses LRC format into a list of line dicts with all raw tags stripped."""
        if not lrc_text or not isinstance(lrc_text, str):
            return []

        tag_pattern = re.compile(_LRC_TIME)
        word_tag_pattern = re.compile(_LRC_WORD_TIME)
        offset_pattern = re.compile(r"^\[offset:\s*([+-]?\d+)\s*\]", re.IGNORECASE | re.MULTILINE)

        # [offset:+/-ms] header. LRC convention: a positive offset makes the lyrics appear
        # sooner, so it is subtracted from every timestamp.
        offset_sec = 0.0
        offset_match = offset_pattern.search(lrc_text)
        if offset_match:
            try:
                offset_sec = int(offset_match.group(1)) / 1000.0
            except (ValueError, TypeError):
                offset_sec = 0.0

        raw_lines = lrc_text.strip().split("\n")
        parsed_entries: list[tuple[float, str, str]] = []

        for raw_line in raw_lines:
            line_str = raw_line.strip()
            if not line_str:
                continue

            # Find all leading timestamp tags (handles repeated timestamps like [00:04.20][00:15.50])
            pos = 0
            leading_tags = []
            while pos < len(line_str):
                while pos < len(line_str) and line_str[pos].isspace():
                    pos += 1
                m = tag_pattern.match(line_str, pos)
                if m:
                    leading_tags.append(m)
                    pos = m.end()
                else:
                    break

            # If no leading tags, check if there are any timestamp tags anywhere in the line as fallback
            if not leading_tags:
                fallback_matches = list(tag_pattern.finditer(line_str))
                if not fallback_matches:
                    continue
                leading_tags = [fallback_matches[0]]
                body_start = fallback_matches[0].end()
            else:
                body_start = pos

            body = line_str[body_start:]

            clean_text = re.sub(r"\[.*?\]|<.*?>", "", line_str)
            clean_text = re.sub(r"\s+", " ", clean_text).strip()
            if is_credit_line(clean_text):
                continue

            for m in leading_tags:
                minutes, seconds, frac = m.groups()
                divisor = (10 ** len(frac)) if frac else 1
                frac_val = (int(frac) / divisor) if frac else 0.0
                timestamp = int(minutes) * 60 + int(seconds) + frac_val
                adj_timestamp = round(max(0.0, timestamp - offset_sec), 3)
                parsed_entries.append((adj_timestamp, clean_text, body))

        # Sort entries chronologically to handle multi-timestamp or out-of-order lines.
        # Timestamps with no text mark where the line before them stops being sung.
        parsed_entries.sort(key=lambda x: x[0])
        boundaries = [entry[0] for entry in parsed_entries]
        parsed_entries = [entry for entry in parsed_entries if entry[1]]

        lines = []
        for idx, (start_time, text, body) in enumerate(parsed_entries):
            word_tag_matches = list(word_tag_pattern.finditer(body))
            # The line ends where the next line or a blank timestamp starts. A line without
            # word tags also ends once its words could have been sung (sung_line_seconds)
            next_start = next((t for t in boundaries if t > start_time), None)
            if word_tag_matches:
                if next_start is None:
                    end_time = start_time + 4.0
                elif next_start - start_time > 8.0:
                    end_time = start_time + 4.5
                else:
                    end_time = next_start
            else:
                end_time = start_time + sung_line_seconds(text)
                if next_start is not None:
                    end_time = min(end_time, next_start)
            if end_time <= start_time:
                end_time = start_time + 0.5

            # Parse word timings
            has_word_sync = False
            word_objs = []

            if word_tag_matches:
                # Enhanced LRC with <mm:ss.xx> tags
                tags: list[tuple[float, int, int]] = []
                for tm in word_tag_matches:
                    mins, secs, frac = tm.groups()
                    divisor = (10 ** len(frac)) if frac else 1
                    frac_val = (int(frac) / divisor) if frac else 0.0
                    raw_ts = int(mins) * 60 + int(secs) + frac_val
                    ts = round(max(0.0, raw_ts - offset_sec), 3)
                    tags.append((ts, tm.start(), tm.end()))

                # Text before the first tag
                pre_text = body[: tags[0][1]]
                clean_pre = re.sub(r"\[.*?\]|<.*?>", "", pre_text).strip()
                pre_words = [re.sub(r"\[.*?\]|<.*?>", "", w).strip() for w in clean_pre.split()]
                pre_words = [w for w in pre_words if w]
                if pre_words:
                    pre_end = tags[0][0]
                    if pre_end <= start_time:
                        pre_end = round(start_time + 0.1 * len(pre_words), 3)
                    pre_dur = (pre_end - start_time) / len(pre_words)
                    for k, w in enumerate(pre_words):
                        w_s = round(start_time + k * pre_dur, 3)
                        w_e = round(w_s + pre_dur, 3)
                        word_objs.append(
                            {"word": w, "start_time": w_s, "end_time": max(w_s + 0.05, w_e)}
                        )

                # Words between tag i and tag i+1 (or end)
                for i in range(len(tags)):
                    w_start = tags[i][0]
                    next_start = tags[i + 1][1] if i + 1 < len(tags) else len(body)
                    seg_text = body[tags[i][2] : next_start]
                    clean_seg = re.sub(r"\[.*?\]|<.*?>", "", seg_text).strip()
                    seg_words = [re.sub(r"\[.*?\]|<.*?>", "", w).strip() for w in clean_seg.split()]
                    seg_words = [w for w in seg_words if w]
                    if not seg_words:
                        continue

                    w_end = tags[i + 1][0] if i + 1 < len(tags) else end_time

                    if w_end <= w_start:
                        w_end = round(w_start + 0.2 * len(seg_words), 3)

                    dur = (w_end - w_start) / len(seg_words)
                    for k, w in enumerate(seg_words):
                        sw_s = round(w_start + k * dur, 3)
                        sw_e = round(sw_s + dur, 3)
                        word_objs.append(
                            {"word": w, "start_time": sw_s, "end_time": max(sw_s + 0.05, sw_e)}
                        )

                if word_objs:
                    has_word_sync = True
                    # Ensure strict monotonicity
                    cur_t = start_time
                    for w in word_objs:
                        if w["start_time"] < cur_t:
                            w["start_time"] = cur_t
                        if w["end_time"] <= w["start_time"]:
                            w["end_time"] = round(w["start_time"] + 0.05, 3)
                        cur_t = w["start_time"]
                    end_time = max(end_time, word_objs[-1]["end_time"])

            if not has_word_sync:
                words = [re.sub(r"\[.*?\]|<.*?>", "", w).strip() for w in tokenize_lyric_text(text)]
                words = [w for w in words if w]
                if words:
                    word_dur = (end_time - start_time) / len(words)
                    for w_idx, w in enumerate(words):
                        w_start = start_time + (w_idx * word_dur)
                        w_end = w_start + word_dur
                        word_objs.append(
                            {
                                "word": w,
                                "start_time": round(w_start, 3),
                                "end_time": round(w_end, 3),
                            }
                        )

            lines.append(
                {
                    "id": idx,
                    "text": text,
                    "start_time": round(start_time, 3),
                    "end_time": round(end_time, 3),
                    "words": word_objs,
                    "has_word_sync": has_word_sync,
                }
            )

        return lines

    @staticmethod
    def format_lrc_timestamp(seconds: float) -> str:
        """Format seconds into standard LRC timestamp format [mm:ss.xx].

        Handles negative, NaN, Inf, and rollover boundary conditions safely.
        """
        try:
            val = float(seconds)
            if not math.isfinite(val) or val < 0.0:
                val = 0.0
        except (ValueError, TypeError):
            val = 0.0

        total_centis = round(val * 100)
        centis = total_centis % 100
        total_secs = total_centis // 100
        secs = total_secs % 60
        minutes = total_secs // 60
        return f"[{minutes:02d}:{secs:02d}.{centis:02d}]"

    @staticmethod
    def generate_lrc(
        lines: list[dict[str, Any]],
        title: str = "",
        artist: str = "",
    ) -> str:
        """Generate standard UTF-8 LRC text from a list of project lyric lines.

        Includes metadata header tags [ti:...] and [ar:...] if provided,
        sorts lines chronologically by start_time, strips raw timestamp tags,
        and formats timestamps as [mm:ss.xx].
        """
        tag_pattern = re.compile(r"\[\d{1,4}:\d{2}(?:[.:]\d{1,3})?\]")
        bracket_pattern = re.compile(r"<\d{1,4}:\d{2}(?:[.:]\d{1,3})?>")

        lrc_lines: list[str] = []

        clean_title = (title or "").strip()
        clean_artist = (artist or "").strip()
        if clean_title:
            lrc_lines.append(f"[ti:{clean_title}]")
        if clean_artist:
            lrc_lines.append(f"[ar:{clean_artist}]")

        if not lines or not isinstance(lines, list):
            return "\n".join(lrc_lines) + ("\n" if lrc_lines else "")

        def _sort_key(item: dict[str, Any]) -> tuple[float, int]:
            st = item.get("start_time", 0.0) if isinstance(item, dict) else 0.0
            try:
                val = float(st)
                if not math.isfinite(val) or val < 0.0:
                    val = 0.0
            except (ValueError, TypeError):
                val = 0.0
            lid = item.get("id", 0) if isinstance(item, dict) else 0
            try:
                id_val = int(lid)
            except (ValueError, TypeError):
                id_val = 0
            return (val, id_val)

        sorted_lines = sorted(lines, key=_sort_key)

        for item in sorted_lines:
            if not isinstance(item, dict):
                continue
            raw_text = str(item.get("text") or "")
            clean_text = tag_pattern.sub("", raw_text)
            clean_text = bracket_pattern.sub("", clean_text)
            clean_text = re.sub(r"\s+", " ", clean_text).strip()
            if not clean_text:
                continue

            st = item.get("start_time", 0.0)
            timestamp_tag = LyricsService.format_lrc_timestamp(st)
            lrc_lines.append(f"{timestamp_tag}{clean_text}")

        if not lrc_lines:
            return ""

        return "\n".join(lrc_lines) + "\n"

    def process_custom_lyrics(self, custom_lyrics: str) -> dict[str, Any]:
        """
        Processes custom lyrics: auto-detects LRC timestamps vs plain un-timed text.
        Returns structured dict with source, synced, lines, and plain_lyrics.
        """
        clean = custom_lyrics.strip() if custom_lyrics else ""
        if not clean:
            return {"source": "none", "synced": False, "lines": [], "plain_lyrics": "", "lrc": ""}

        if self.is_lrc(clean):
            parsed = self.parse_lrc(clean)
            if parsed:
                plain = "\n".join(line["text"] for line in parsed)
                return {
                    "source": "custom",
                    "synced": True,
                    "lines": parsed,
                    "plain_lyrics": plain,
                    "lrc": clean,
                }

        # Plain text fallback
        return {
            "source": "custom",
            "synced": False,
            "lines": self.parse_plain_text(clean),
            "plain_lyrics": clean,
            "lrc": "",
        }

    @staticmethod
    def parse_plain_text(text: str) -> list[dict[str, Any]]:
        """Parses plain multiline text into unaligned line items, skipping section labels
        such as "[Chorus]" that are not sung."""
        lines = []
        raw_lines = [
            line.strip()
            for line in text.split("\n")
            if line.strip() and not is_section_heading(line) and not is_credit_line(line)
        ]
        for idx, line in enumerate(raw_lines):
            words = tokenize_lyric_text(line)
            lines.append(
                {
                    "id": idx,
                    "text": line,
                    "start_time": 0.0,
                    "end_time": 0.0,
                    "words": [{"word": w, "start_time": 0.0, "end_time": 0.0} for w in words],
                }
            )
        return lines


def _lrc_length_seconds(value: str | None) -> float:
    """An LRC [length:] tag as seconds, or 0 when it cannot be read."""
    text = (value or "").strip()
    if not text:
        return 0.0
    try:
        if ":" in text:
            minutes, seconds = text.split(":", 1)
            return int(minutes) * 60 + float(seconds)
        return float(text)
    except (TypeError, ValueError):
        return 0.0


def _lyrics_look_instrumental(lines: list[dict[str, Any]]) -> bool:
    """Whether a listing is an instrumental card rather than a song's words."""
    texts = [str(line.get("text") or "").strip() for line in lines]
    sung = [text for text in texts if text]
    if not sung:
        return True
    marked = sum(
        1 for text in sung if _INSTRUMENTAL_WORDS.search(text) or text in {"♪", "♫", "..."}
    )
    return marked >= max(1, len(sung) - 1) and len(sung) <= 4


@lru_cache(maxsize=8192)
def _similarity(str1: str, str2: str) -> float:
    return LyricsService._uncached_similarity(str1, str2)


def _song_key(name: str) -> str:
    """A song name for equality: case, spacing and punctuation dropped ("Don't Stop" is
    "Dont Stop")."""
    return re.sub(r"[\W_]+", "", name.casefold())


@lru_cache(maxsize=8192)
def _song_name(track: str, artist: str, album: str) -> str:
    """LyricsService.candidate_song_name, cached: ranking asks for the same names often."""
    return LyricsService.candidate_song_name(track, artist, album)


def extract_canonical(track_name: str, artist_name: str) -> tuple[str, str]:
    """Extract canonical track title and artist name."""
    return LyricsNormalizer.extract_canonical(track_name, artist_name)


def extract_primary_artist(artist_name: str) -> str:
    """Extract primary artist name from collaborative or multi-artist strings."""
    return LyricsNormalizer.extract_primary_artist(artist_name)


def extract_base_title(track_name: str) -> str:
    """Extract base track title by stripping subtitle clauses and version tags."""
    return LyricsNormalizer.extract_base_title(track_name)


def generate_query_ladder(
    track_name: str, artist_name: str, duration: float | None = None
) -> list[dict[str, Any]]:
    """Generate multi-stage LRCLIB query fallback ladder."""
    return LyricsService.generate_query_ladder(track_name, artist_name, duration)
