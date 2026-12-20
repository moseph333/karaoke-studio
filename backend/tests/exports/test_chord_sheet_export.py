"""The chord and lyric sheet as a plain-text download (GET …/export/chord-sheet) and as the
model the sheet page draws (GET …/sheet): both come from `services/sheet`, whose rules are
tested in `test_sheet_model.py`. Here: what the routes take and answer, the download's
name and type, and the text a player opens.

The download used to be Markdown with an LRC time tag on every row inside a code fence;
these tests pinned that format and now pin the plain text.
"""

import re
import urllib.parse
import uuid

import pytest

from backend import config
from backend.main import projects
from backend.project_store import PROJECTS_LOCK, save_projects
from backend.routers.exports import format_timestamp
from backend.tests.helpers.budgets import within


def create_mock_project(
    title: str = "Test Track",
    artist: str = "Test Artist",
    lines: list | None = None,
    chords: list | None = None,
    estimated_key: str | None = "C Major",
) -> str:
    pid = f"chal2_{uuid.uuid4().hex[:8]}"
    stem_dir = config.STEMS_DIR / pid
    stem_dir.mkdir(parents=True, exist_ok=True)

    proj_data = {
        "id": pid,
        "title": title,
        "artist": artist,
        "status": "ready",
        "duration": 60.0,
        "estimated_key": estimated_key,
        "semitones": 0,
        "lines": lines if lines is not None else [],
        "chords": chords if chords is not None else [],
    }

    with PROJECTS_LOCK:
        projects[pid] = proj_data
        save_projects()

    return pid


def words(text: str, start: float, step: float = 0.5) -> list[dict]:
    return [
        {"word": word, "start_time": start + i * step, "end_time": start + (i + 1) * step}
        for i, word in enumerate(text.split())
    ]


def sheet_text(client, pid: str, **params) -> str:
    res = client.get(f"/api/project/{pid}/export/chord-sheet", params=params)
    assert res.status_code == 200, res.text
    return res.text


# ==============================================================================
# SECTION 1: THE TEXT A PLAYER OPENS
# ==============================================================================


def test_chords_sit_over_the_words_they_start_on(client):
    text = "City lights are humming low"
    lines = [
        {"id": 1, "text": text, "start_time": 10.0, "end_time": 12.5, "words": words(text, 10.0)}
    ]
    chords = [
        {"start": 9.0, "end": 11.0, "chord": "C"},
        {"start": 11.0, "end": 12.0, "chord": "Am"},
        {"start": 12.0, "end": 14.0, "chord": "F"},
    ]
    pid = create_mock_project(lines=lines, chords=chords)

    rows = sheet_text(client, pid).splitlines()

    word_row = rows.index(text)
    chord_row = rows[word_row - 1]
    assert chord_row.split() == ["C", "Am", "F"]
    assert chord_row.index("C") == text.index("City")
    assert chord_row.index("Am") == text.index("are")
    assert chord_row.index("F") == text.index("low")


def test_lines_without_word_times_still_get_their_chords_in_order(client):
    lines = [{"id": 1, "text": "one two three four", "start_time": 0.0, "end_time": 4.0}]
    chords = [{"start": 0.0, "end": 2.1, "chord": "C"}, {"start": 2.1, "end": 4.0, "chord": "G"}]
    pid = create_mock_project(lines=lines, chords=chords)

    rows = sheet_text(client, pid).splitlines()

    chord_row = rows[rows.index("one two three four") - 1]
    assert chord_row.index("G") == "one two three four".index("three")


def test_chord_names_never_run_together(client):
    """The old sheet printed 'C#mF#' when one chord ended where the next began."""
    text = "Oh I know"
    timed = [
        {"word": "Oh", "start_time": 0.0, "end_time": 1.0},
        {"word": "I", "start_time": 1.0, "end_time": 2.0},
        {"word": "know", "start_time": 2.0, "end_time": 3.0},
    ]
    lines = [{"id": 1, "text": text, "start_time": 0.0, "end_time": 3.0, "words": timed}]
    chords = [
        {"start": 0.0, "end": 1.0, "chord": "C#m7"},
        {"start": 1.0, "end": 2.0, "chord": "F#7"},
        {"start": 2.0, "end": 3.0, "chord": "Bmaj7"},
    ]
    pid = create_mock_project(lines=lines, chords=chords, estimated_key=None)
    projects[pid]["chosen_key"] = "B Major"

    body = sheet_text(client, pid, chords="full")

    assert "C#m7 F#7 Bmaj7" in body
    assert "C#m7F#7" not in body


def test_the_intro_the_break_and_the_outro_are_named_with_their_chords(client):
    lines = [
        {"id": 1, "text": "First verse", "start_time": 10.0, "end_time": 12.0},
        {"id": 2, "text": "Second verse", "start_time": 20.0, "end_time": 22.0},
    ]
    chords = [
        {"start": 0.0, "end": 5.0, "chord": "C"},
        {"start": 5.0, "end": 11.0, "chord": "G"},
        {"start": 11.0, "end": 16.0, "chord": "Am"},
        {"start": 16.0, "end": 21.0, "chord": "F"},
        {"start": 21.0, "end": 30.0, "chord": "C"},
    ]
    pid = create_mock_project(lines=lines, chords=chords)
    projects[pid]["duration"] = 30.0

    body = sheet_text(client, pid)

    assert "Intro: C  G" in body
    assert "Break: Am  F" in body
    assert "Outro: C" in body
    for old in ("[Instrumental]", "Chords:", "[00:"):
        assert old not in body


def test_a_breath_between_two_lines_is_not_a_break(client):
    """Every 2 s gap used to print an "[Instrumental]" block."""
    lines = [
        {"id": 1, "text": "First line", "start_time": 1.0, "end_time": 3.0},
        {"id": 2, "text": "Second line", "start_time": 5.2, "end_time": 7.0},
    ]
    chords = [{"start": 0.0, "end": 4.0, "chord": "C"}, {"start": 4.0, "end": 8.0, "chord": "G"}]
    pid = create_mock_project(lines=lines, chords=chords)
    projects[pid]["duration"] = 8.0

    body = sheet_text(client, pid)

    assert "Break" not in body
    assert "First line" in body and "Second line" in body


def test_a_song_without_lyrics_is_its_chords_in_rows(client):
    chords = [
        {"start": i * 2.0, "end": i * 2.0 + 2.0, "chord": name}
        for i, name in enumerate(["C", "G", "Am", "F", "C", "G", "Am", "F", "C", "G"])
    ]
    pid = create_mock_project(lines=[], chords=chords)

    body = sheet_text(client, pid)

    assert "C  G  Am  F  C  G  Am  F\n\nC  G\n" in body
    assert "[No lyric lines" not in body


def test_a_chord_that_repeats_is_written_once(client):
    lines = [
        {"id": 1, "text": "Sung part", "start_time": 0.0, "end_time": 2.0},
        {"id": 2, "text": "After the break", "start_time": 22.0, "end_time": 24.0},
    ]
    chords = [
        {"start": 2.0, "end": 6.0, "chord": "C"},
        {"start": 6.0, "end": 10.0, "chord": "C"},
        {"start": 10.0, "end": 14.0, "chord": "G"},
        {"start": 14.0, "end": 22.0, "chord": "G"},
    ]
    pid = create_mock_project(lines=lines, chords=chords)

    assert "Break: C  G\n" in sheet_text(client, pid)


def test_no_chord_is_never_printed(client):
    lines = [
        {"id": 1, "text": "Quiet line", "start_time": 2.0, "end_time": 4.0},
        {"id": 2, "text": "After a long silence", "start_time": 20.0, "end_time": 22.0},
    ]
    chords = [
        {"start": 0.0, "end": 2.0, "chord": "N"},
        {"start": 2.0, "end": 4.0, "chord": "N.C."},
        {"start": 4.0, "end": 20.0, "chord": "N"},
        {"start": 20.0, "end": 24.0, "chord": "C"},
    ]
    pid = create_mock_project(lines=lines, chords=chords)

    body = sheet_text(client, pid)

    assert "N.C." not in body
    assert not re.search(r"(^|\s)N(\s|$)", body)
    # A break with nothing played is still marked, by its length
    assert "Break (16 s)" in body


def test_plain_chords_by_default_and_full_chords_on_request(client):
    text = "one two three"
    lines = [
        {"id": 1, "text": text, "start_time": 0.0, "end_time": 3.0, "words": words(text, 0.0, 1.0)}
    ]
    chords = [
        {"start": 0.0, "end": 1.0, "chord": "Cmaj7"},
        {"start": 1.0, "end": 2.0, "chord": "Am7"},
        {"start": 2.0, "end": 3.0, "chord": "G7"},
    ]
    pid = create_mock_project(lines=lines, chords=chords)

    assert "C   Am  G\n" in sheet_text(client, pid)
    assert "Cmaj7 Am7 G7\n" in sheet_text(client, pid, chords="full")


def test_lyrics_only_has_the_words_and_no_chords(client):
    lines = [{"id": 1, "text": "Just the words", "start_time": 0.0, "end_time": 2.0}]
    chords = [{"start": 0.0, "end": 2.0, "chord": "C"}]
    pid = create_mock_project(title="Plain Song", lines=lines, chords=chords)

    res = client.get(f"/api/project/{pid}/export/chord-sheet", params={"chords": "none"})

    assert res.status_code == 200
    assert res.text.splitlines()[0] == "Plain Song"
    assert "Just the words" in res.text
    assert "may be wrong" not in res.text
    assert "(Lyrics).txt" in urllib.parse.unquote(res.headers["content-disposition"])


def test_a_duet_and_romaji_are_on_the_sheet(client):
    lines = [
        {
            "id": 1,
            "text": "街の灯りが",
            "romaji": "machi no akari ga",
            "start_time": 0.0,
            "end_time": 2.0,
            "singer": "singer1",
        },
        {"id": 2, "text": "Your turn now", "start_time": 2.2, "end_time": 4.0, "singer": "singer2"},
    ]
    pid = create_mock_project(lines=lines, chords=[])
    projects[pid]["part_names"] = {"singer2": "Sam"}

    rows = sheet_text(client, pid).splitlines()

    assert rows[rows.index("街の灯りが") - 1] == "Singer 1:"
    assert rows[rows.index("街の灯りが") + 1] == "machi no akari ga"
    assert rows[rows.index("Your turn now") - 1] == "Sam:"


# ==============================================================================
# SECTION 2: THE DOWNLOAD'S NAME AND TYPE
# ==============================================================================


@pytest.mark.parametrize(
    "title,artist",
    [
        ("夜に駆ける", "YOASOBI"),  # Japanese CJK
        ("🎵 Karaoke Party! 🎤 🌟 🚀", "Emoji Singer"),  # Emojis
        ("Über den Wolken — Chanson d'été & Joséphine à Noël", "Français/Deutsch"),  # Diacritics
        ("千里之外", "周杰伦 & 费玉清"),  # Chinese CJK
        ("Звезда по имени Солнце", "Кино"),  # Cyrillic
        ("يا مسافر وحدك", "محمد عبد الوهاب"),  # Arabic RTL
        ('Title With "Quotes" and ; Semicolons & \\ Backslash\nNewline', "Dangerous Punctuation"),
        ("   ", "   "),  # Empty whitespace title/artist
        ("🔥", ""),  # Single emoji only
        ("A" * 250, "B" * 50),  # Long strings
    ],
)
def test_rfc5987_and_rfc6266_headers_fuzzing(client, title, artist):
    """Fuzz RFC 5987 & RFC 6266 Content-Disposition and Content-Type across diverse Unicode titles."""
    lines = [{"id": 1, "text": "Singing along", "start_time": 0.0, "end_time": 2.0}]
    chords = [{"start": 0.0, "end": 2.0, "chord": "C"}]

    pid = create_mock_project(title=title, artist=artist, lines=lines, chords=chords)
    res = client.get(f"/api/project/{pid}/export/chord-sheet")

    # 1. Must succeed with HTTP 200
    assert res.status_code == 200

    # 2. Content-Type must be text/plain; charset=utf-8
    ct = res.headers.get("content-type", "").lower()
    assert "text/plain" in ct
    assert "utf-8" in ct

    # 3. Content-Disposition must exist
    cd = res.headers.get("content-disposition", "")
    assert cd, "Content-Disposition header must be present"
    assert cd.startswith("attachment;"), f"Expected attachment disposition, got {cd}"

    # 4. Must be 100% 7-bit ASCII encodable (guarantees Starlette latin-1 compliance)
    try:
        cd.encode("ascii")
    except UnicodeEncodeError as exc:
        pytest.fail(f"Content-Disposition contains non-ASCII characters: {exc} in {cd}")

    # 5. Must contain legacy ASCII filename="..." parameter
    m_ascii = re.search(r'filename="([^"]+)"', cd)
    assert m_ascii, f"Missing ASCII filename parameter in {cd}"
    ascii_fn = m_ascii.group(1)
    assert ascii_fn.endswith(".txt")
    # Must not contain unescaped quotes or path separators
    assert "/" not in ascii_fn
    assert "\\" not in ascii_fn

    # 6. Must contain RFC 5987 filename*=UTF-8''... parameter
    m_rfc5987 = re.search(r"filename\*=UTF-8''([^\s;]+)", cd)
    assert m_rfc5987, f"Missing RFC 5987 filename* parameter in {cd}"
    encoded_fn = m_rfc5987.group(1)

    # 7. Decoding the RFC 5987 percent-encoded filename must recover intended content
    decoded_fn = urllib.parse.unquote(encoded_fn)
    assert decoded_fn.endswith(".txt")

    # If title has clean alphanumeric or recognizable words, verify presence in decoded name
    clean_title_chars = re.sub(r'[\r\n"\\/:*?<>|\x00-\x1f\x7f]', "", title).strip()
    if clean_title_chars and not clean_title_chars.isspace():
        # At least one meaningful word or character from title must be preserved
        first_token = clean_title_chars.split()[0]
        if first_token:
            assert first_token in decoded_fn


# ==============================================================================
# SECTION 3: THE KEY, THE MOVE AND THE CAPO
# ==============================================================================

PROGRESSION = [
    {"start": 0.0, "end": 4.0, "chord": "C"},
    {"start": 4.0, "end": 8.0, "chord": "F"},
    {"start": 8.0, "end": 12.0, "chord": "G"},
    {"start": 12.0, "end": 16.0, "chord": "Am"},
]
MOVED = {
    -12: "C", -11: "Db", -10: "D", -9: "Eb", -8: "E", -7: "F", -6: "Gb", -5: "G", -4: "Ab",
    -3: "A", -2: "Bb", -1: "B", 0: "C", 1: "Db", 2: "D", 3: "Eb", 4: "E", 5: "F", 6: "Gb",
    7: "G", 8: "Ab", 9: "A", 10: "Bb", 11: "B", 12: "C",
}  # fmt: skip
SAID = {"b": " flat"}


@pytest.mark.parametrize("semitones", list(range(-12, 13)))
def test_every_move_from_twelve_down_to_twelve_up(client, semitones):
    lines = [{"id": 1, "text": "Melody line", "start_time": 0.0, "end_time": 2.0}]
    pid = create_mock_project(title="Transpose Range Test", lines=lines, chords=PROGRESSION)

    rows = sheet_text(client, pid, semitones=semitones).splitlines()

    tonic = MOVED[semitones]
    key = f"{tonic[0]}{SAID.get(tonic[1:], '')} major"
    steps = abs(semitones)
    moved = f"{steps} semitone{'' if steps == 1 else 's'} {'up' if semitones > 0 else 'down'}"
    if semitones == 0:
        assert rows[2] == "Key: C major."
    elif steps == 12:
        assert rows[2] == f"Key: C major ({moved} from C major)."
    else:
        assert rows[2] == f"Key: {key} ({moved} from C major)."
    # The first chord of the song is its tonic, written for the key it moved to
    assert rows[rows.index("Melody line") - 1].split()[0] == tonic


@pytest.mark.parametrize(
    "invalid_semitones",
    [13, -13, 14, -14, 50, -50, 100, -999, "invalid", "1.5", "-12.5", ""],
)
def test_invalid_semitones_returns_http_422(client, invalid_semitones):
    pid = create_mock_project(
        title="Boundary Project",
        lines=[{"id": 1, "text": "Test line", "start_time": 0.0, "end_time": 2.0}],
        chords=[{"start": 0.0, "end": 2.0, "chord": "C"}],
    )
    for route in ("export/chord-sheet", "sheet"):
        res = client.get(f"/api/project/{pid}/{route}?semitones={invalid_semitones}")
        assert res.status_code == 422, (
            f"Expected 422 for semitones={invalid_semitones}, got {res.status_code}"
        )


@pytest.mark.parametrize("params", [{"capo": 8}, {"capo": -1}, {"chords": "jazz"}, {"capo": "x"}])
def test_a_capo_or_a_chord_mode_that_is_none_is_refused(client, params):
    pid = create_mock_project(chords=PROGRESSION)

    assert client.get(f"/api/project/{pid}/sheet", params=params).status_code == 422


def test_the_sheet_opens_in_the_key_set_in_audio_mix(client):
    pid = create_mock_project(lines=[], chords=PROGRESSION)
    projects[pid]["semitones"] = 2

    model = client.get(f"/api/project/{pid}/sheet").json()

    assert model["semitones"] == 2
    assert model["song_semitones"] == 2
    assert model["key"]["name"] == "D Major"
    assert model["about"] == "Key: D major (2 semitones up from C major)."
    # Asked for by name, another key is the sheet's alone
    assert client.get(f"/api/project/{pid}/sheet?semitones=0").json()["key"]["name"] == "C Major"


def test_a_capo_writes_shapes_and_the_header_says_so(client):
    in_e_flat = [
        dict(c, chord=name) for c, name in zip(PROGRESSION, ["D#", "G#", "A#", "Cm"], strict=True)
    ]
    pid = create_mock_project(lines=[], chords=in_e_flat, estimated_key=None)

    model = client.get(f"/api/project/{pid}/sheet").json()
    assert model["capo_suggestion"] == {
        "capo": 3,
        "key": "C Major",
        "chords": ["C", "F", "G", "Am"],
    }

    body = sheet_text(client, pid, capo=3)
    assert "Key: E flat major. Capo 3, play in C major." in body
    assert "C  F  G  Am" in body


def test_a_song_whose_key_is_not_known_says_nothing_about_it(client):
    """'Key: Standard / Not specified' and 'Pitch Shift: Original key (0 semitones)'."""
    lines = [{"id": 1, "text": "No chords here", "start_time": 0.0, "end_time": 2.0}]
    pid = create_mock_project(lines=lines, chords=[], estimated_key=None)

    body = sheet_text(client, pid)

    assert body == "Test Track\nTest Artist\n\nNo chords here\n"
    assert "Moved 2 semitones down." in sheet_text(client, pid, semitones=-2)


# ==============================================================================
# SECTION 4: EDGE CASES
# ==============================================================================


def test_a_song_with_neither_lyrics_nor_chords_has_no_sheet(client):
    pid = create_mock_project(lines=[], chords=[])

    for route in ("export/chord-sheet", "sheet"):
        res = client.get(f"/api/project/{pid}/{route}")
        assert res.status_code == 400
        assert "no lyrics or chords" in res.json()["detail"]


def test_an_unknown_song_is_a_404(client):
    for route in ("export/chord-sheet", "sheet"):
        assert client.get(f"/api/project/{uuid.uuid4().hex}/{route}").status_code == 404


def test_slash_chords_move_with_their_bass(client):
    text = "Slash chords"
    lines = [
        {"id": 1, "text": text, "start_time": 0.0, "end_time": 2.0, "words": words(text, 0.0, 1.0)}
    ]
    chords = [
        {"start": 0.0, "end": 1.0, "chord": "C/G"},
        {"start": 1.0, "end": 2.0, "chord": "Am7/F#"},
    ]
    pid = create_mock_project(lines=lines, chords=chords)
    projects[pid]["chosen_key"] = "C Major"

    body = sheet_text(client, pid, semitones=2, chords="full")

    assert "D/A" in body
    assert "Bm7/G#" in body


def test_lyrics_in_any_script_come_through(client):
    lines = [{"id": 1, "text": "沈むように 溶けてゆくように", "start_time": 0.0, "end_time": 4.0}]
    chords = [
        {"start": 0.0, "end": 2.0, "chord": "F#m"},
        {"start": 2.0, "end": 4.0, "chord": "G#m"},
    ]
    pid = create_mock_project(title="夜に駆ける", artist="YOASOBI", lines=lines, chords=chords)

    body = sheet_text(client, pid)

    assert body.splitlines()[:2] == ["夜に駆ける", "YOASOBI"]
    assert "F#m" in body and "G#m" in body
    assert "沈むように" in body and "溶けてゆくように" in body


@pytest.mark.perf
def test_large_song_stress_scalability(client):
    """Stress test with 500 lines and 2,000 chords to verify sub-second completion and linear scaling."""
    import time

    lines = []
    chords = []
    for i in range(500):
        t0 = float(i * 2.0)
        t1 = t0 + 1.8
        lines.append(
            {
                "id": i,
                "text": f"This is lyric line number {i} for high volume stress testing",
                "start_time": t0,
                "end_time": t1,
                "words": [
                    {"word": "This", "start_time": t0, "end_time": t0 + 0.3},
                    {"word": "is", "start_time": t0 + 0.3, "end_time": t0 + 0.6},
                    {"word": "lyric", "start_time": t0 + 0.6, "end_time": t0 + 0.9},
                    {"word": "line", "start_time": t0 + 0.9, "end_time": t0 + 1.2},
                    {"word": "number", "start_time": t0 + 1.2, "end_time": t0 + 1.5},
                ],
            }
        )
    for j in range(2000):
        t0 = float(j * 0.5)
        t1 = t0 + 0.5
        chords.append(
            {
                "start": t0,
                "end": t1,
                "chord": ["C", "Am", "F", "G7"][j % 4],
            }
        )

    pid = create_mock_project(title="Scale Stress Song", lines=lines, chords=chords)
    t_start = time.perf_counter()
    res = client.get(f"/api/project/{pid}/export/chord-sheet")
    elapsed = time.perf_counter() - t_start

    assert res.status_code == 200
    within(elapsed, 1.0, "exporting a sheet of 500 lines and 2,000 chords")
    assert "This is lyric line number 499" in res.text


def test_zero_duration_and_out_of_order_chords_graceful(client):
    """Verify zero-duration or out-of-order chords are sorted and handled without crash."""
    lines = [{"id": 1, "text": "Testing stability", "start_time": 2.0, "end_time": 5.0}]
    chords = [
        {"start": 4.0, "end": 4.0, "chord": "G"},  # 0 duration
        {"start": 1.0, "end": 2.0, "chord": "C"},  # before line
        {"start": 2.5, "end": 3.5, "chord": "Am"},  # during line
        {"start": 6.0, "end": 8.0, "chord": "F"},  # after line (outro)
    ]
    pid = create_mock_project(title="Order & Zero Duration", lines=lines, chords=chords)
    res = client.get(f"/api/project/{pid}/export/chord-sheet")
    assert res.status_code == 200
    assert "Testing stability" in res.text


def test_the_model_carries_what_the_page_needs_to_fix_chords(client):
    text = "Fix me here"
    lines = [
        {"id": 1, "text": text, "start_time": 0.0, "end_time": 3.0, "words": words(text, 0.0, 1.0)}
    ]
    chords = [
        {"start": 0.0, "end": 1.0, "chord": "N"},
        {"start": 1.0, "end": 2.0, "chord": "Fmaj7"},
        {"start": 2.0, "end": 3.0, "chord": "G"},
    ]
    pid = create_mock_project(lines=lines, chords=chords)

    model = client.get(f"/api/project/{pid}/sheet", params={"chords": "full"}).json()

    (stanza,) = [s for s in model["sections"] if s["kind"] == "lines"]
    found = [(w["text"], w["start"], w["chords"]) for w in stanza["lines"][0]["words"]]
    assert found == [
        ("Fix", 0.0, []),
        ("me", 1.0, [{"name": "Fmaj7", "indexes": [1], "carried": False}]),
        ("here", 2.0, [{"name": "G", "indexes": [2], "carried": False}]),
    ]
    assert model["mode"] == "full" and model["has_chords"] is True


def test_lrc_timestamps_carry_over_into_the_next_minute():
    assert format_timestamp(59.996) == "[01:00.00]"
    assert format_timestamp(119.999) == "[02:00.00]"
    assert format_timestamp(3.0) == "[00:03.00]"
