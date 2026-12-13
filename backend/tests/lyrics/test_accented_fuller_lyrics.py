"""A fuller transcription is recognized as the same song when one source writes the
Spanish or Portuguese accents and the other leaves them off."""

from backend.services.lyrics import LyricsService, is_fuller_transcription

ACCENTED = [
    "Canción de mi corazón",
    "Ya no sé qué más decir",
    "Tú estás aquí conmigo",
    "Mañana será otro día",
    "Bailaré hasta el amanecer",
    "Así es la vida, así",
]
# Another source's copy: no accents, and the hook written out each time it is sung
PLAIN = [
    "Cancion de mi corazon",
    "Ya no se que mas decir",
    "Cancion de mi corazon",
    "Tu estas aqui conmigo",
    "Manana sera otro dia",
    "Cancion de mi corazon",
    "Bailare hasta el amanecer",
    "Asi es la vida, asi",
    "Cancion de mi corazon",
]


def lrc(texts: list[str]) -> str:
    return "\n".join(f"[00:{10 + 6 * i:02d}.00]{text}" for i, text in enumerate(texts)) + "\n"


def test_a_fuller_copy_without_accents_is_the_same_song():
    mine = lrc(ACCENTED)
    current = {"lines": LyricsService.parse_lrc(mine), "lrc": mine}
    theirs = lrc(PLAIN)
    assert is_fuller_transcription(current, theirs, LyricsService.parse_lrc(theirs))
