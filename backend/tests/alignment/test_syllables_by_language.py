"""Syllables are counted by the song's language, so the DSP aligner gives a Spanish or
Portuguese word the share of its line that it takes to sing."""

import pytest

from backend.services.aligner import AudioAligner, calculate_word_weight, count_syllables


@pytest.mark.parametrize(
    ("word", "language", "expected"),
    [
        # Accented letters count, whatever the language
        ("corazón", None, 3),
        ("corazón", "es", 3),
        ("canción", "es", 2),
        # Two strong vowels are two syllables, a weak one shares (po-e-ta, quie-ro)
        ("poeta", "es", 3),
        ("leer", "es", 2),
        ("quiero", "es", 2),
        ("ciudad", "es", 2),
        # An accent splits a weak vowel off (dí-a, pa-ís, o-í-do)
        ("día", "es", 2),
        ("país", "es", 2),
        ("oído", "es", 3),
        # Silent u in que/qui/gue/gui, but not with a diaeresis
        ("queso", "es", 2),
        ("guitarra", "es", 3),
        ("pingüino", "es", 3),
        # Final y after a vowel is a vowel
        ("hoy", "es", 1),
        ("muy", "es", 1),
        ("y", "es", 1),
        # No English silent e in Spanish, Portuguese or Italian
        ("noche", "es", 2),
        ("saudade", "pt", 3),
        ("amore", "it", 3),
        ("perché", "it", 2),
        # Portuguese nasal diphthongs are one syllable
        ("coração", "pt", 3),
        ("não", "pt", 1),
        ("mãe", "pt", 1),
        ("corações", "pt", 3),
        ("gioia", "it", 2),
        # French and German count vowel groups
        ("chérie", "fr", 2),
        ("liebe", "de", 2),
    ],
)
def test_syllables_follow_the_songs_language(word, language, expected):
    assert count_syllables(word, language) == expected


@pytest.mark.parametrize(
    ("word", "expected"),
    [("Hello", 2), ("Mississippi", 4), ("strengths", 1), ("tonight", 2), ("loved", 1)],
)
def test_english_and_unknown_languages_keep_the_english_rules(word, expected):
    assert count_syllables(word) == expected
    assert count_syllables(word, "en") == expected


def test_an_accented_final_e_is_not_silent():
    assert count_syllables("café") == 2


def test_accented_letters_count_toward_a_words_weight():
    assert calculate_word_weight("corazón", "es") == pytest.approx(3 * 3.0 + 7 * 0.2)


def test_a_spanish_line_is_shared_out_by_spanish_syllables():
    # The English rules drop the final e of "noche" as if it were silent
    lines = [
        {"text": "Yo quiero estar contigo y no con ella", "start_time": 0.0, "end_time": 4.0},
        {"text": "Cuando te veo mi corazón se va", "start_time": 4.0, "end_time": 8.0},
        {"text": "Pero hoy no hay nadie donde estoy", "start_time": 8.0, "end_time": 12.0},
        {"text": "Tengo la noche muy larga ahora", "start_time": 12.0, "end_time": 16.0},
    ]
    (*_, last) = AudioAligner()._fallback_distribute_words(lines)
    spans = {w["word"]: w["end_time"] - w["start_time"] for w in last["words"]}
    # "noche" (2 syllables) gets more time than "muy" (1); English rules gave both one
    assert spans["noche"] > spans["muy"] * 1.4
