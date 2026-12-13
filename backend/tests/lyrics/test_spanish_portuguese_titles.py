"""Spanish and Portuguese upload noise and featured-artist words come off a title, so the
lyric search looks for the song's own name."""

import pytest

from backend.services.lyrics import LyricsNormalizer


@pytest.mark.parametrize(
    ("title", "expected"),
    [
        ("Despacito (Video Oficial)", "Despacito"),
        ("Tusa (Con Letra)", "Tusa"),
        ("La Bicicleta - Letra", "La Bicicleta"),
        ("Me Porto Bonito (Letra/Lyrics)", "Me Porto Bonito"),
        ("Malamente - Videoclip Oficial", "Malamente"),
        ("Ai Se Eu Te Pego (Clipe Oficial)", "Ai Se Eu Te Pego"),
        ("Canción (Audio Oficial)", "Canción"),
        ("Volví (Visualizador Oficial)", "Volví"),
        ("Evidências (Ao Vivo)", "Evidências"),
        ("Evidências - Ao Vivo Em Goiânia", "Evidências"),
        ("Corazón Partío (En Directo)", "Corazón Partío"),
        ("Song - En Vivo desde Madrid", "Song"),
        ("Song (Acústico)", "Song"),
        ("Hola (con Bad Bunny)", "Hola"),
        ("Vai Malandra (part. MC Zaac)", "Vai Malandra"),
        ("Song (participação especial de Fulano)", "Song"),
        ("Song part. Fulano", "Song"),
    ],
)
def test_noise_comes_off_the_title(title, expected):
    assert LyricsNormalizer.clean_title(title) == expected


@pytest.mark.parametrize("title", ["Con Calma", "Letra Muerta", "En Vivo", "Song Part. 2"])
def test_a_title_that_is_only_made_of_those_words_keeps_its_name(title):
    assert LyricsNormalizer.clean_title(title) == title


@pytest.mark.parametrize(
    ("title", "guest"),
    [
        ("Hola (con Bad Bunny)", "Bad Bunny"),
        ("Vai Malandra (part. MC Zaac)", "MC Zaac"),
        ("Song (participação especial de Fulano)", "Fulano"),
        ("Tusa (Con Letra)", None),
    ],
)
def test_the_featured_artist_is_found(title, guest):
    assert LyricsNormalizer.extract_featured(title) == guest


def test_the_primary_artist_drops_a_portuguese_guest():
    assert LyricsNormalizer.extract_primary_artist("Anitta part. MC Zaac") == "Anitta"
