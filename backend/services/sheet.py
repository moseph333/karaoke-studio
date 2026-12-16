"""A song as a sheet a player reads: sections, lines, and each chord over its word.

``build`` makes the one model of a sheet; the sheet page draws it and ``as_text`` writes
it out as the plain-text download, so there is no second copy of the rules to keep in
step. The options are the reader's: the key the sheet is written in (``semitones`` from the
song's own key), a capo, plain or full chords, or no chords at all.

What the model says:

- Lines are grouped into stanzas at pauses of ``STANZA_SECONDS`` in the singing. A pause of
  ``BREAK_SECONDS`` is a break, written with the chords played through it; the music
  before the first line and after the last is the intro and the outro when it lasts
  ``EDGE_SECONDS``. A breath between two lines is not an "[Instrumental]".
- A line is its words, each with the chords that start on it; a chord still sounding when
  a line begins opens the line. A chord starts on the word whose start is nearest.
- No chord is left off. One played wholly in a pause that is no passage (a turnaround in
  the breath between two lines, an ending too short for an outro) ends the line before
  it, and one before singing that starts too soon for an intro opens the first line.
- Chords are written for the key the sheet is in (``chord_detector.write_chord``), so the
  sheet, the stage and the video agree. Plain chords take the detector's sevenths off
  (C7 and Cmaj7 are C, Am7 is Am) and leave anything a person typed alone; neighbours
  that become the same chord are written once.
- Every chord carries the indexes of the stored chords it stands for, and every word its
  start time, which is what fixing chords by hand on the page works with.
"""

from __future__ import annotations

from typing import Any

from backend.services.ass_generator import card_names
from backend.services.chord_detector import (
    NO_CHORD_VALUES,
    parse_chord_symbol,
    shown_key,
    write_chord,
)
from backend.services.lyric_tokenize import space_after
from backend.services.song_key import song_key
from backend.services.stage_layout import part_name
from backend.services.stage_timing import singer_part

# A pause in the singing this long starts a new stanza; this long, it is a break
STANZA_SECONDS = 3.0
BREAK_SECONDS = 6.0
# Music this long before the first line or after the last is an intro or an outro
EDGE_SECONDS = 4.0
# A stanza this long is split at its longest pause, when that is at least SPLIT_PAUSE
STANZA_LINES = 8
SPLIT_PAUSE = 0.8
# Two stored chords of one name with at most this much "no chord" between are one chord
JOIN_SECONDS = 1.0

CHORD_MODES = ("plain", "full", "none")
CAPO_MAX = 7
# The chords a guitar plays without a barre, and how much each counts for a capo: the open
# shapes in full, and the two barre chords every player meets early for most of one
OPEN_SHAPES = {
    "C": 1.0,
    "G": 1.0,
    "D": 1.0,
    "A": 1.0,
    "E": 1.0,
    "Am": 1.0,
    "Em": 1.0,
    "Dm": 1.0,
    "F": 0.7,
    "Bm": 0.6,
}
# A capo is suggested when it brings this much more of the song onto open shapes
CAPO_GAIN = 0.2
_PLAIN = {"7": "", "maj7": "", "m7": "m"}


def plain_chord(chord: str) -> str:
    """A chord without the sevenths the detector writes: C7 and Cmaj7 are C, Am7 is Am.
    Anything else (sus4, dim, add9, a slash bass) is somebody's own and stays."""
    parsed = parse_chord_symbol(chord)
    if parsed is None:
        return chord
    root, quality, bass = parsed
    if bass is None and quality in _PLAIN:
        return f"{root}{_PLAIN[quality]}"
    return chord


def _number(value: Any, default: float) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if number == number else default


def _within_octave(move: int) -> int:
    """The same move kept within an octave. A capo on a sheet that is already moved down
    is up to nineteen semitones below the song, more than a chord can be moved at once;
    an octave either way names the same chords."""
    while move < -12:
        move += 12
    while move > 12:
        move -= 12
    return move


def _stored_chords(chords: Any) -> list[dict[str, Any]]:
    """The song's named chords in time order, each with its index in the stored list."""
    named = []
    for index, segment in enumerate(chords if isinstance(chords, list) else []):
        if not isinstance(segment, dict):
            continue
        name = str(segment.get("chord") or "").strip()
        if not name or name.upper() in NO_CHORD_VALUES:
            continue
        start = _number(segment.get("start"), 0.0)
        end = _number(segment.get("end"), start + 1.0)
        named.append({"index": index, "start": start, "end": max(end, start), "stored": name})
    return sorted(named, key=lambda chord: chord["start"])


def _written(stored: list[dict[str, Any]], mode: str, move: int, key: str | None) -> list[dict]:
    """The chords as the sheet writes them: each name moved and spelt for the sheet's key,
    and neighbours of one name joined into one chord that remembers which stored chords
    it stands for."""
    runs: list[dict[str, Any]] = []
    for chord in stored:
        name = plain_chord(chord["stored"]) if mode == "plain" else chord["stored"]
        try:
            name = write_chord(name, move, key)
        except ValueError:
            pass
        last = runs[-1] if runs else None
        if last and last["name"] == name and chord["start"] - last["end"] <= JOIN_SECONDS:
            last["end"] = max(last["end"], chord["end"])
            last["indexes"].append(chord["index"])
        else:
            runs.append(
                {
                    "name": name,
                    "start": chord["start"],
                    "end": chord["end"],
                    "indexes": [chord["index"]],
                }
            )
    return runs


def _words(line: dict[str, Any], start: float, end: float) -> list[dict[str, Any]]:
    """A line's words with their start times, spaced as the line's text spaces them. A line
    without word times (or whose word times are of other words) has its words spread
    evenly over it."""
    text = " ".join(str(line.get("text") or "").split())
    timed = [
        word
        for word in (line.get("words") if isinstance(line.get("words"), list) else [])
        if isinstance(word, dict) and str(word.get("word") or "").strip()
    ]
    texts = [str(word["word"]).strip() for word in timed]
    # The timed words are used only when they are the line: after an edit that left them
    # behind, the text is what is sung, and its words are spread over the line instead
    if timed and "".join("".join(texts).split()) == "".join(text.split()):
        starts = [_number(word.get("start_time"), start) for word in timed]
    else:
        texts = text.split()
        step = (end - start) / len(texts) if texts else 0.0
        starts = [start + i * step for i in range(len(texts))]
    gaps = space_after(texts, text)
    return [
        {"text": word, "space": gap, "start": round(at, 3), "chords": []}
        for word, gap, at in zip(texts, gaps, starts, strict=True)
    ]


def _chord_entry(run: dict[str, Any], carried: bool = False) -> dict[str, Any]:
    entry = {"name": run["name"], "indexes": list(run["indexes"])}
    if carried:
        entry["carried"] = True
    return entry


def _line(
    line: dict[str, Any], runs: list[dict[str, Any]], start: float, end: float
) -> dict[str, Any]:
    words = _words(line, start, end)
    if words:
        for run in runs:
            if run["start"] >= end or run["end"] <= start:
                continue
            if run["start"] <= start + 0.05:
                # Sounding as the line begins: it opens the line
                words[0]["chords"].append(_chord_entry(run, carried=run["start"] < start - 0.05))
            else:
                nearest = min(words, key=lambda word: abs(word["start"] - run["start"]))
                nearest["chords"].append(_chord_entry(run))
    out: dict[str, Any] = {
        "text": " ".join(str(line.get("text") or "").split()),
        "start": round(start, 3),
        "words": words,
    }
    romaji = " ".join(str(line.get("romaji") or "").split())
    if romaji:
        out["romaji"] = romaji
    if line.get("added"):
        out["added"] = str(line["added"])
    return out


def _between(runs: list[dict[str, Any]], start: float, end: float) -> list[dict[str, Any]]:
    """The chords played from `start` to `end`, the one sounding at `start` first."""
    names: list[dict[str, Any]] = []
    for run in runs:
        if run["end"] <= start + 0.05 or run["start"] >= end - 0.05:
            continue
        if names and names[-1]["name"] == run["name"]:
            names[-1]["indexes"].extend(run["indexes"])
        else:
            names.append(_chord_entry(run))
    return names


def _passage(kind: str, runs: list[dict[str, Any]], start: float, end: float) -> dict[str, Any]:
    return {
        "kind": kind,
        "start": round(start, 3),
        "seconds": round(end - start),
        "chords": _between(runs, start, end),
    }


def _place_strays(
    runs: list[dict[str, Any]],
    sections: list[dict[str, Any]],
    drawn: list[tuple[float, dict[str, Any]]],
) -> None:
    """Puts the chords that are on no line and in no passage where a player reads them:
    after the last chord of the line sung before them, or, before any singing, ahead of
    the first line's first chord. `drawn` is every written line with its start, in order."""
    placed: set[int] = set()
    for section in sections:
        if section["kind"] == "lines":
            entries = [c for ln in section["lines"] for w in ln["words"] for c in w["chords"]]
        else:
            entries = section["chords"]
        for entry in entries:
            placed.update(entry["indexes"])
    opening: list[dict[str, Any]] = []
    for run in runs:
        if placed.intersection(run["indexes"]):
            continue
        before = [written for start, written in drawn if start <= run["start"]]
        if before:
            before[-1]["words"][-1]["chords"].append(_chord_entry(run))
        else:
            opening.append(_chord_entry(run))
    if opening:
        drawn[0][1]["words"][0]["chords"][:0] = opening


def _stanzas(lines: list[tuple[float, float, dict[str, Any]]]) -> list[list[int]]:
    """The lines' indexes grouped into stanzas: a new one at every pause of STANZA_SECONDS,
    and a stanza of more than STANZA_LINES split at its longest pause."""
    groups: list[list[int]] = []
    for i, (start, _end, _line) in enumerate(lines):
        if i == 0 or start - lines[i - 1][1] >= STANZA_SECONDS:
            groups.append([i])
        else:
            groups[-1].append(i)
    split: list[list[int]] = []
    pending = groups[::-1]
    while pending:
        group = pending.pop()
        if len(group) <= STANZA_LINES:
            split.append(group)
            continue
        # Not within two lines of either end, so no stanza of one line is cut off
        inner = group[2:-1]
        at = max(inner, key=lambda i: lines[i][0] - lines[i - 1][1])
        if lines[at][0] - lines[at - 1][1] < SPLIT_PAUSE:
            split.append(group)
            continue
        cut = group.index(at)
        pending.append(group[cut:])
        pending.append(group[:cut])
    return split


def suggest_capo(
    stored: list[dict[str, Any]], own_key: str | None, semitones: int
) -> dict[str, Any] | None:
    """The capo that puts most of the song on open guitar shapes, when one does clearly
    better than none: {"capo", "key", "chords"} (the fret, the key the shapes are in, the
    shapes in the order they first come). None when the song sits well as it is."""
    total = sum(chord["end"] - chord["start"] for chord in stored)
    if total <= 0:
        return None

    def shapes_at(capo: int) -> tuple[float, list[str]]:
        move = _within_octave(semitones - capo)
        key = shown_key(own_key, move)
        open_time = 0.0
        names: list[str] = []
        for chord in stored:
            try:
                name = write_chord(plain_chord(chord["stored"]), move, key)
            except ValueError:
                name = chord["stored"]
            open_time += OPEN_SHAPES.get(name, 0.0) * (chord["end"] - chord["start"])
            if name not in names:
                names.append(name)
        return open_time / total, names

    scores = [shapes_at(capo) for capo in range(CAPO_MAX + 1)]
    best = max(range(CAPO_MAX + 1), key=lambda capo: (scores[capo][0], -capo))
    if best == 0 or scores[best][0] < scores[0][0] + CAPO_GAIN:
        return None
    return {
        "capo": best,
        "key": shown_key(own_key, semitones - best),
        "chords": scores[best][1][:8],
    }


def build(
    proj: dict[str, Any],
    *,
    chords: Any = None,
    semitones: int = 0,
    capo: int = 0,
    mode: str = "plain",
) -> dict[str, Any]:
    """The sheet of a song. `chords` are the song's chords (default: the stored ones);
    `semitones` moves the sheet from the song's own key, `capo` writes the shapes a guitar
    plays with a capo on that fret, and `mode` is "plain", "full" or "none" (lyrics only)."""
    if mode not in CHORD_MODES:
        raise ValueError(f"mode must be one of {CHORD_MODES}")
    capo = max(0, min(CAPO_MAX, int(capo)))
    title, artist = card_names(proj)
    key = song_key(proj)
    own_key = key["name"] if key else None
    stored = _stored_chords(proj.get("chords") if chords is None else chords)
    move = _within_octave(semitones - capo)
    runs = [] if mode == "none" else _written(stored, mode, move, shown_key(own_key, move))

    raw_lines = [line for line in (proj.get("lines") or []) if isinstance(line, dict)]
    timed = []
    for line in raw_lines:
        if not " ".join(str(line.get("text") or "").split()):
            continue
        start = _number(line.get("start_time"), 0.0)
        timed.append((start, max(_number(line.get("end_time"), start + 1.0), start), line))
    timed.sort(key=lambda entry: entry[0])

    parts = [singer_part(line) for _start, _end, line in timed]
    names = proj.get("part_names") if isinstance(proj.get("part_names"), dict) else None
    # Parts are named only where there is more than one, or somebody gave one a name
    show_parts = len(set(parts)) > 1 or bool(names)

    sections: list[dict[str, Any]] = []
    last_chord_end = max((chord["end"] for chord in stored), default=0.0)
    song_end = max(_number(proj.get("duration"), 0.0), last_chord_end)
    if timed:
        first = timed[0][0]
        if first >= EDGE_SECONDS and _between(runs, 0.0, first):
            sections.append(_passage("intro", runs, 0.0, first))
        said_part: str | None = None
        previous_end: float | None = None
        drawn: list[tuple[float, dict[str, Any]]] = []
        for group in _stanzas(timed):
            start = timed[group[0]][0]
            if previous_end is not None and start - previous_end >= BREAK_SECONDS:
                sections.append(_passage("break", runs, previous_end, start))
                said_part = None
            stanza: dict[str, Any] = {"kind": "lines", "lines": []}
            for i in group:
                l_start, l_end, line = timed[i]
                written = _line(line, runs, l_start, l_end)
                if show_parts and (parts[i] != said_part or i == group[0]):
                    written["part"] = part_name(parts[i], names)
                said_part = parts[i]
                stanza["lines"].append(written)
                drawn.append((l_start, written))
            sections.append(stanza)
            previous_end = timed[group[-1]][1]
        if (
            previous_end is not None
            and song_end - previous_end >= EDGE_SECONDS
            and _between(runs, previous_end, song_end)
        ):
            sections.append(_passage("outro", runs, previous_end, song_end))
        _place_strays(runs, sections, drawn)
    elif runs:
        # No lyrics: the chords alone, in rows of eight
        played = _between(runs, 0.0, song_end + 1.0)
        for at in range(0, len(played), 8):
            sections.append({"kind": "chords", "chords": played[at : at + 8]})

    sheet: dict[str, Any] = {
        "id": proj.get("id"),
        "title": title or "Untitled",
        "artist": artist,
        "mode": mode,
        "semitones": semitones,
        "capo": capo,
        "key": None,
        "has_chords": bool(stored),
        "sections": sections,
    }
    if key:
        sheet["key"] = {
            "name": shown_key(own_key, semitones),
            "own": own_key,
            "source": key["source"],
            "sure": key["sure"],
        }
        if capo:
            sheet["key"]["shapes"] = shown_key(own_key, move)
    sheet["capo_suggestion"] = (
        suggest_capo(stored, own_key, semitones) if mode != "none" and stored else None
    )
    sheet["about"] = key_line(sheet)
    return sheet


# --- The plain-text download ------------------------------------------------------------


def _key_words(name: str) -> str:
    """ "Bb Major" inside a sentence: "B flat major"."""
    root, _, mode = name.partition(" ")
    said = {"b": " flat", "#": " sharp"}.get(root[1:], "")
    return f"{root[0]}{said} {mode.lower()}".strip()


def key_line(sheet: dict[str, Any]) -> str | None:
    """The sheet's one line about its key, its move and its capo; None when there is
    nothing to say (no key known, not moved, no capo)."""
    key = sheet.get("key")
    semitones = int(sheet.get("semitones") or 0)
    capo = int(sheet.get("capo") or 0)
    steps = abs(semitones)
    moved = f"{steps} semitone{'' if steps == 1 else 's'} {'up' if semitones > 0 else 'down'}"
    parts: list[str] = []
    if key:
        text = f"Key: {_key_words(key['name'])}"
        if semitones:
            text += f" ({moved} from {_key_words(key['own'])})"
        elif not key["sure"] and key["source"] != "chosen":
            text += " (not sure)"
        parts.append(text)
    elif semitones:
        parts.append(f"Moved {moved}")
    if capo:
        shapes = f", play in {_key_words(key['shapes'])}" if key and key.get("shapes") else ""
        parts.append(f"Capo {capo}{shapes}")
    return ". ".join(parts) + "." if parts else None


PASSAGE_NAMES = {"intro": "Intro", "break": "Break", "outro": "Outro"}


def _chord_row(words: list[dict[str, Any]]) -> tuple[str, str]:
    """A line as two rows of text: the chords, each over the word it starts on, and the
    words. A chord wider than its word pushes the words apart, so two chord names never
    run together."""
    chord_row = ""
    word_row = ""
    for word in words:
        names = " ".join(chord["name"] for chord in word["chords"])
        if names:
            if chord_row and not chord_row.endswith(" ") and len(chord_row) >= len(word_row):
                # The chord before ran up to here: move this word along, one space clear
                word_row = word_row.ljust(len(chord_row) + 1)
            chord_row = chord_row.ljust(len(word_row)) + names
        word_row += word["text"] + (" " if word["space"] else "")
    return chord_row.rstrip(), word_row.rstrip()


def as_text(sheet: dict[str, Any]) -> str:
    """The sheet as plain text: no time tags and no markup, a blank line between stanzas
    only. It reads in any text viewer; the chords stay over their words in a typeface
    whose letters are all one width."""
    out: list[str] = [sheet["title"]]
    if sheet.get("artist"):
        out.append(sheet["artist"])
    if sheet.get("about"):
        out.append(sheet["about"])
    if sheet["mode"] != "none" and sheet.get("has_chords"):
        out.append("The chords were read from the recording and may be wrong.")
    for section in sheet["sections"]:
        out.append("")
        if section["kind"] == "lines":
            for line in section["lines"]:
                if line.get("part"):
                    out.append(f"{line['part']}:")
                chord_row, word_row = _chord_row(line["words"])
                if chord_row:
                    out.append(chord_row)
                out.append(word_row or line["text"])
                if line.get("romaji"):
                    out.append(line["romaji"])
        elif section["kind"] == "chords":
            out.append("  ".join(chord["name"] for chord in section["chords"]))
        else:
            names = "  ".join(chord["name"] for chord in section["chords"])
            label = PASSAGE_NAMES[section["kind"]]
            out.append(f"{label}: {names}" if names else f"{label} ({section['seconds']} s)")
    if not sheet["sections"]:
        out += ["", "This song has no lyrics or chords yet."]
    return "\n".join(out).rstrip() + "\n"
