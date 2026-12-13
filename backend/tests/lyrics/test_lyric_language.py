"""A song's language guessed from its lyric words (services/lyric_language.py)."""

from backend.services.lyric_language import guess_language, song_language

SPANISH = [
    "Yo no sé si es amor o si es locura",
    "Pero cuando te veo, mi corazón se va",
    "Hoy quiero estar contigo, tú eres mi vida",
    "Donde estés, ahí voy a estar",
    "Y ella baila sola, muy sola",
    "Soy tuyo, estoy aquí, no hay nadie más",
]
PORTUGUESE = [
    "Eu sei que você não vai voltar",
    "Meu coração é tudo o que eu tenho",
    "Ela dança e eu fico olhando",
    "Agora sou seu, ainda estou aqui",
    "Com você tudo é muito melhor",
    "Isso é amor, também é saudade",
]
ENGLISH = [
    "I know that you don't love me anymore",
    "But all the stars are shining for your eyes",
    "When the night comes, I'm still waiting",
    "This is what they never told me",
]


def test_spanish_portuguese_and_english_lyrics_are_told_apart():
    assert guess_language(SPANISH) == "es"
    assert guess_language(PORTUGUESE) == "pt"
    assert guess_language(ENGLISH) == "en"


def test_lyrics_typed_without_accents_count_the_same():
    plain = ["Eu sei que voce nao vai voltar", *PORTUGUESE[1:]]
    assert guess_language(plain) == "pt"
    assert guess_language([line.replace("ó", "o") for line in SPANISH]) == "es"


def test_a_few_words_or_a_script_without_a_list_is_no_guess():
    assert guess_language(["Hola"]) is None
    assert guess_language(["夜の街を歩いて", "君を探している"]) is None
    assert guess_language([]) is None


def test_a_song_split_between_two_languages_is_no_guess():
    assert guess_language(SPANISH[:3] + ENGLISH[:3]) is None


def test_song_language_reads_the_text_of_lyric_lines():
    lines = [{"text": text, "start_time": 0.0} for text in SPANISH] + ["not a line", None]
    assert song_language(lines) == "es"
    assert song_language([]) is None
    assert song_language(None) is None
