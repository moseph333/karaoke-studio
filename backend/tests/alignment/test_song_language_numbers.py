"""A number in a Spanish or Portuguese song is spelled in that language for the neural
aligner, so "2" is listened for as "dos", not "two"."""

import json
import sys
import types

import pytest

from backend.services import lyric_tokenize
from backend.services.line_realign import realign_line
from backend.services.lyric_sync import sync_lyrics
from backend.tests.helpers.audio_signals import write_test_wav
from backend.tests.helpers.fake_ctc_worker import install_fake_ctc

SPELLED = {
    ("en", 2): "two",
    ("es", 2): "dos",
    ("pt", 2): "dois",
}

SPANISH = [
    "Yo quiero estar contigo y no con ella",
    "Cuando te veo mi corazón se va",
    "Pero hoy no hay nadie donde estoy",
    "Tengo 2 razones para soy feliz ahora",
]
PORTUGUESE = [
    "Eu não sei o que você quer de mim",
    "Meu coração é tudo que tenho agora",
    "Ela ainda está com ele também",
    "São 2 da manhã e eu sou isso",
]
ENGLISH = [
    "I would give you everything I have",
    "And you know that I will be there",
    "When the night is over we will go",
    "There are 2 of us out here tonight",
]


@pytest.fixture
def fake_spelling(monkeypatch):
    lyric_tokenize._num2words.cache_clear()
    module = types.ModuleType("num2words")
    module.num2words = lambda n, lang="en": SPELLED[(lang, n)]
    monkeypatch.setitem(sys.modules, "num2words", module)
    yield
    lyric_tokenize._num2words.cache_clear()


def song(texts: list[str]) -> list[dict]:
    return [
        {"id": i, "text": text, "start_time": 1.0 + 4 * i, "end_time": 4.5 + 4 * i}
        for i, text in enumerate(texts)
    ]


def sent_words(state) -> list[list[str]]:
    return [line["words"] for line in json.loads(state.log.read_text())["lines"]]


@pytest.mark.parametrize(
    ("texts", "spelled"),
    [(SPANISH, "dos"), (PORTUGUESE, "dois"), (ENGLISH, "two")],
)
def test_a_number_is_spelled_in_the_songs_language(
    tmp_path, monkeypatch, fake_spelling, texts, spelled
):
    state = install_fake_ctc(tmp_path, monkeypatch)
    path = write_test_wav(str(tmp_path / "v.wav"), 20.0, [{"start": 1.0, "end": 17.0, "freq": 440}])
    sync_lyrics(path, song(texts), engine="ctc")
    assert spelled in sent_words(state)[-1]


def test_re_timing_one_line_spells_its_number_in_the_given_language(
    tmp_path, monkeypatch, fake_spelling
):
    state = install_fake_ctc(tmp_path, monkeypatch)
    path = write_test_wav(str(tmp_path / "v.wav"), 20.0, [{"start": 1.0, "end": 17.0, "freq": 440}])
    line = song(SPANISH)[-1]
    realign_line(path, line, engine="ctc", language="es")
    assert "dos" in sent_words(state)[0]
