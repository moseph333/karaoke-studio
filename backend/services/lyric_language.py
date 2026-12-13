"""The language a song's lyrics are written in, guessed from their most common words.

Alignment reads a few things differently by language: numbers are spelled out in it before
the neural aligner listens for them (``lyric_tokenize.normalize_for_mms``), and the DSP
aligner counts syllables with its rules (``aligner.count_syllables``). Nothing records a
song's language, so ``song_language`` guesses it from the lyric lines whenever it is needed:
each language's short, frequent words (articles, pronouns, "and", "not") are counted, and the
language with clearly the most wins. A song in a script these lists do not cover, a song too
short to tell, or one split between two languages answers None, which every caller reads as
"no language rules" (English spelling for numbers, as before).

The guess is from the words alone, so it is the same every time for the same lyrics, needs no
model and costs a pass over the text.
"""

import re
import unicodedata
from collections.abc import Iterable
from functools import lru_cache
from typing import Any

# Each language's frequent short words. Words are compared without accents, so "nao" in a
# file typed without them still counts as "não". Words that several of these languages share
# ("de", "la", "que", "no", "me", "tu", "amor") are left out: they would add the same to each
# and tell nothing apart.
_WORDS: dict[str, str] = {
    "en": "the and you i my it is of that your we don't i'm im be all for this what with just "
    "was can't love when like got know never how they she",
    "es": "el los las y yo eres estoy quiero cuando pero hoy muy voy soy hay tengo esto "
    "corazón donde ella ahora usted nadie",
    "pt": "o os e eu você meu minha não com um uma da coração sou estou tô seu é tudo ainda "
    "agora ela ele muito isso também",
    "fr": "les et je elle ne pas qui des une est mon pour dans avec c'est j'ai moi toi suis "
    "tout nous vous au",
    "it": "e è io che di per sono cuore amore più della nel gli questo tutto ancora anche",
    "de": "der die das und ich du nicht ist ein eine mit mich dich mir dir auf wir sie zu "
    "wenn noch nur bin bist",
}


def strip_accents(word: str) -> str:
    """``word`` with its accents taken off: "canción" becomes "cancion"."""
    decomposed = unicodedata.normalize("NFD", word)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


STOPWORDS: dict[str, frozenset[str]] = {
    lang: frozenset(strip_accents(word) for word in words.split()) for lang, words in _WORDS.items()
}

# The guess needs at least this many matched words in all...
MIN_HITS = 6
# ...and the winner this many times the runner-up's, or the song may be in two languages
MARGIN = 2.0

_WORD = re.compile(r"[^\W\d_]+(?:'[^\W\d_]+)?")


def _fold(text: str) -> str:
    """Lower case, with typographic apostrophes as "'"."""
    return unicodedata.normalize("NFC", text).casefold().replace("\u2019", "'")


def guess_language(texts: Iterable[str]) -> str | None:
    """The language code (a key of STOPWORDS) the texts are most likely written in, or None
    when no language has MIN_HITS words and MARGIN times the next language's."""
    counts = dict.fromkeys(STOPWORDS, 0)
    for text in texts:
        for word in _WORD.findall(_fold(str(text or ""))):
            plain = strip_accents(word)
            for lang, words in STOPWORDS.items():
                if plain in words:
                    counts[lang] += 1
    ranked = sorted(counts.items(), key=lambda item: item[1], reverse=True)
    (best, top), (_, second) = ranked[0], ranked[1]
    if top < MIN_HITS or top < MARGIN * second:
        return None
    return best


@lru_cache(maxsize=64)
def _cached_guess(texts: tuple[str, ...]) -> str | None:
    return guess_language(texts)


def song_language(lines: Iterable[Any] | None) -> str | None:
    """guess_language over the ``text`` of a song's lyric lines (dicts; other items are
    skipped). Cached by the lines' text, since one sync asks for the same song's often."""
    texts = tuple(str(line.get("text") or "") for line in lines or [] if isinstance(line, dict))
    return _cached_guess(texts) if texts else None
