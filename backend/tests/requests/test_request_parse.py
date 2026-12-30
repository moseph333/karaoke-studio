"""Free-text karaoke requests: title, artist, key shift, tempo and duet."""

from backend.services.request_parse import parse_request_text


def test_title_and_artist_from_by():
    parsed = parse_request_text("Mr. Brightside by the Killers")
    assert parsed.title == "Mr. Brightside"
    assert parsed.artist == "the Killers"
    assert parsed.semitones is None


def test_make_me_and_a_whole_step_down():
    parsed = parse_request_text("make me Dancing Queen, down a whole step")
    assert parsed.title == "Dancing Queen"
    assert parsed.semitones == -2


def test_up_two_semitones_and_duet():
    parsed = parse_request_text("Shallow by Lady Gaga, up 2 semitones, as a duet")
    assert parsed.title == "Shallow"
    assert parsed.artist == "Lady Gaga"
    assert parsed.semitones == 2
    assert parsed.duet is True


def test_tempo_is_read_so_the_api_can_refuse_it():
    parsed = parse_request_text("Halo at 1.2x speed")
    assert parsed.tempo == 1.2
    assert "Halo" in (parsed.title or parsed.query)
