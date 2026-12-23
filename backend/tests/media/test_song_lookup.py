"""Spotify, Apple Music, TIDAL and Deezer songs: their title, artist and length are read
from the service's public pages, and the song is matched to a YouTube upload of the same recording,
never a cover, a live take or another length, and refused when nothing matches."""

from unittest.mock import MagicMock, patch

import pytest
import requests

from backend.services.media_links import parse_media_link
from backend.services.song_lookup import (
    SongInfo,
    SongNotFound,
    fetch_song_info,
    find_on_youtube,
    match_score,
)

SPOTIFY = "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"
APPLE = "https://music.apple.com/gb/album/never-gonna/1559885420?i=1559885421"
TIDAL = "https://tidal.com/browse/track/77646168"
DEEZER = "https://www.deezer.com/en/track/3135556"
DEEZER_SHARE = "https://link.deezer.com/s/30AbCdEfGh"

DEEZER_TRACK = {
    "id": 3135556,
    "title": "Harder, Better, Faster, Stronger",
    "duration": 226,
    "artist": {"name": "Daft Punk"},
    "contributors": [{"name": "Daft Punk"}],
    "album": {"cover_big": "https://cdn-images.dzcdn.net/images/cover/x/500x500.jpg"},
}

SPOTIFY_PAGE = """<html><head>
<meta property="og:title" content="Never Gonna Give You Up"/>
<meta property="og:description" content="Rick Astley · Whenever You Need Somebody · Song · 1987"/>
<meta property="og:image" content="https://i.scdn.co/image/cover"/>
<meta name="music:duration" content="214"/>
<meta name="music:musician_description" content="Rick Astley"/>
</head></html>"""

TIDAL_PAGE = """<html><head><title>Internal Calm by Afterhour Chillout on TIDAL</title>
<script type="application/ld+json">{"@type":"MusicRecording","name":"Internal Calm",
"byArtist":[{"@type":"MusicGroup","name":"Afterhour Chillout"}],"duration":"PT3M34S"}</script>
</head></html>"""


def _response(text="", data=None, status=200):
    res = MagicMock()
    res.status_code = status
    res.text = text
    res.json.return_value = data
    if status >= 400:
        res.raise_for_status.side_effect = requests.HTTPError(response=res)
    return res


def _fetch(url, response):
    with patch("backend.services.song_lookup.requests.get", return_value=response) as get:
        info = fetch_song_info(parse_media_link(url))
    return info, get


def test_a_spotify_song_is_read_from_its_track_page():
    info, get = _fetch(SPOTIFY, _response(SPOTIFY_PAGE))
    assert (info.title, info.artists, info.duration) == (
        "Never Gonna Give You Up",
        ["Rick Astley"],
        214.0,
    )
    assert get.call_args.args[0] == SPOTIFY


def test_a_spotify_page_without_the_musician_tag_names_the_artist_in_its_description():
    page = SPOTIFY_PAGE.replace('name="music:musician_description"', 'name="other"')
    info, _ = _fetch(SPOTIFY, _response(page))
    assert info.artist == "Rick Astley"


def test_an_apple_music_song_is_read_from_the_itunes_lookup_in_its_country():
    data = {
        "results": [
            {
                "wrapperType": "track",
                "trackName": "Never Gonna Give You Up",
                "artistName": "Rick Astley",
                "trackTimeMillis": 213573,
            }
        ]
    }
    info, get = _fetch(APPLE, _response(data=data))
    assert (info.title, info.artist, info.duration) == (
        "Never Gonna Give You Up",
        "Rick Astley",
        213.573,
    )
    assert get.call_args.args[0] == "https://itunes.apple.com/lookup"
    assert get.call_args.kwargs["params"] == {"id": "1559885421", "country": "gb"}


def test_a_tidal_song_is_read_from_its_pages_structured_data():
    info, _ = _fetch(TIDAL, _response(TIDAL_PAGE))
    assert (info.title, info.artist, info.duration) == ("Internal Calm", "Afterhour Chillout", 214)


def test_a_tidal_page_without_structured_data_is_read_from_its_title():
    page = TIDAL_PAGE.split("<script")[0] + "</head></html>"
    info, _ = _fetch(TIDAL, _response(page))
    assert (info.title, info.artist, info.duration) == ("Internal Calm", "Afterhour Chillout", None)


def test_a_deezer_song_is_read_from_deezers_track_api():
    info, get = _fetch(DEEZER, _response(data=DEEZER_TRACK))
    assert (info.title, info.artists, info.duration) == (
        "Harder, Better, Faster, Stronger",
        ["Daft Punk"],
        226.0,
    )
    assert info.thumbnail == "https://cdn-images.dzcdn.net/images/cover/x/500x500.jpg"
    assert get.call_args.args[0] == "https://api.deezer.com/track/3135556"


def test_a_deezer_song_names_every_credited_artist():
    track = {**DEEZER_TRACK, "contributors": [{"name": "Queen"}, {"name": "David Bowie"}]}
    info, _ = _fetch(DEEZER, _response(data=track))
    assert info.artists == ["Queen", "David Bowie"]


def test_a_deezer_share_link_is_followed_to_its_song():
    page = _response("<html></html>")
    page.url = "https://www.deezer.com/us/track/3135556?host=0&utm_campaign=clipboard"
    responses = [page, _response(data=DEEZER_TRACK)]
    with patch("backend.services.song_lookup.requests.get", side_effect=responses) as get:
        info = fetch_song_info(parse_media_link(DEEZER_SHARE))
    assert info.title == "Harder, Better, Faster, Stronger"
    assert [call.args[0] for call in get.call_args_list] == [
        DEEZER_SHARE,
        "https://api.deezer.com/track/3135556",
    ]


@pytest.mark.parametrize(
    "landed", ["https://www.deezer.com/us/album/302127", "https://www.deezer.com/deezer-links-404"]
)
def test_a_deezer_share_link_to_something_else_is_refused(landed):
    page = _response("<html></html>")
    page.url = landed
    with pytest.raises(SongNotFound, match="does not lead to one song"):
        _fetch(DEEZER_SHARE, page)


@pytest.mark.parametrize(
    "error,message",
    [
        ({"type": "DataException", "message": "no data", "code": 800}, "Deezer has no song"),
        ({"type": "Exception", "message": "Quota limit exceeded", "code": 4}, "Deezer did not"),
    ],
)
def test_deezers_error_answers_say_why(error, message):
    with pytest.raises(SongNotFound, match=message):
        _fetch(DEEZER, _response(data={"error": error}))


@pytest.mark.parametrize(
    "response,message",
    [
        (_response(status=404), "Spotify has no song at that link"),
        (_response(status=503), "Spotify did not answer"),
        (_response("<html></html>"), "Could not read the song's title and artist from Spotify"),
    ],
)
def test_a_song_that_cannot_be_read_says_why(response, message):
    with pytest.raises(SongNotFound, match=message):
        _fetch(SPOTIFY, response)


def test_a_service_that_cannot_be_reached_says_so():
    error = requests.ConnectionError("Name or service not known")
    with (
        patch("backend.services.song_lookup.requests.get", side_effect=error),
        pytest.raises(SongNotFound, match="TIDAL could not be reached"),
    ):
        fetch_song_info(parse_media_link(TIDAL))


SONG = SongInfo(title="Never Gonna Give You Up", artists=["Rick Astley"], duration=214.0)


def _upload(title, artist="Rick Astley", duration=214, video_id="v1"):
    return {
        "id": video_id,
        "title": title,
        "artist": artist,
        "duration": duration,
        "url": f"https://www.youtube.com/watch?v={video_id}",
    }


@pytest.mark.parametrize(
    "upload",
    [
        _upload("Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)"),
        _upload("Never Gonna Give You Up", artist="Rick Astley - Topic"),
        _upload(
            "Rick Astley - Never Gonna Give You Up (Lyrics)", artist="Lyric Channel", duration=218
        ),
        _upload("Never Gonna Give You Up - Rick Astley", artist="Some Fan"),
    ],
)
def test_uploads_of_the_recording_match(upload):
    assert match_score(SONG, upload) is not None


@pytest.mark.parametrize(
    "upload",
    [
        _upload("Rick Astley - Never Gonna Give You Up (Sped up)", artist="Fan", duration=164),
        _upload("Never Gonna Give You Up | Rick Astley Live at Glastonbury", duration=216),
        _upload("Rick Astley - Never Gonna Give You Up (Piano Cover)", artist="Pianist"),
        _upload("Never Gonna Give You Up (Karaoke Version)", artist="Sing King"),
        _upload("Rick Astley - Never Gonna Give You Up (Remix)"),
        _upload("Rick Astley - Never Gonna Give You Up", duration=260),
        _upload("Rick Astley - Together Forever"),
        _upload("Never Gonna Give You Up", artist="Cake"),
        _upload(""),
    ],
)
def test_other_versions_songs_and_lengths_do_not_match(upload):
    assert match_score(SONG, upload) is None


# A band whose name is a version word: its own uploads name it in their titles
LIVE = SongInfo(title="Lightning Crashes", artists=["Live"], duration=326.0)
COVER_GIRLS = SongInfo(title="Show Me", artists=["The Cover Girls"], duration=300.0)


@pytest.mark.parametrize(
    "song, upload",
    [
        (LIVE, _upload("Live - Lightning Crashes (Official Music Video)", "LiveVEVO", 326)),
        (LIVE, _upload("LIVE | Lightning Crashes", "Some Fan", 327)),
        (LIVE, _upload("Lightning Crashes", "Live - Topic", 326)),
        (COVER_GIRLS, _upload("The Cover Girls - Show Me (Official Video)", "Fever", 300)),
    ],
)
def test_an_artist_named_like_a_version_still_matches(song, upload):
    assert match_score(song, upload) is not None


@pytest.mark.parametrize(
    "song, upload",
    [
        # The band's name is one thing, a live take of its song another
        (LIVE, _upload("Live - Lightning Crashes (Live at Woodstock 99)", "LiveVEVO", 326)),
        (LIVE, _upload("Lightning Crashes (Live)", "Live", 326)),
        (LIVE, _upload("Lightning Crashes - Live", "Some Fan", 326)),
        (LIVE, _upload("Live - Live - Lightning Crashes", "Some Fan", 326)),
        (LIVE, _upload("Live - Lightning Crashes (Acoustic Cover)", "Some Fan", 326)),
        # Only for a band so named
        (SONG, _upload("Live - Never Gonna Give You Up", "Rick Astley", 214)),
    ],
)
def test_another_version_by_such_an_artist_still_does_not_match(song, upload):
    assert match_score(song, upload) is None


def _song(title, artist, duration=217.0):
    return SongInfo(title=title, artists=[artist], duration=duration)


@pytest.mark.parametrize(
    "song, upload",
    [
        # One letter of two: the accent alone put these under the similarity a match needs
        (_song("Tú", "Shakira"), _upload("Shakira - Tu (Official Video)", "shakiraVEVO", 217)),
        (_song("Sí", "Julieta Venegas"), _upload("Julieta Venegas - Si", "JulietaVEVO", 217)),
        (_song("Él", "Lucero"), _upload("Lucero - El", "Lucero", 217)),
        # And the other way round: the catalog dropped it, the upload has it
        (_song("Tu", "Shakira"), _upload("Shakira - Tú", "shakiraVEVO", 217)),
        # Letters with no accent to take off
        (_song("Kamikaze", "MØ"), _upload("Kamikaze", "MO", 217)),
        (_song("Kamikaze", "MØ"), _upload("MO - Kamikaze (Official Video)", "Chess Club", 217)),
    ],
)
def test_an_accent_one_side_drops_does_not_reject_the_song(song, upload):
    assert match_score(song, upload) is not None


def test_a_name_written_without_its_accent_scores_as_the_same_name():
    song = _song("Déjà Vu", "Beyoncé", 240.0)
    with_accents = match_score(song, _upload("Beyoncé - Déjà Vu", "BeyoncéVEVO", 240))
    without = match_score(song, _upload("Beyonce - Deja Vu", "BeyonceVEVO", 240))

    assert without == with_accents


def test_another_song_is_still_another_song_without_its_accents():
    assert match_score(_song("Tú", "Shakira"), _upload("Shakira - Té", "x", 217)) is None
    assert match_score(_song("Tú", "Shakira"), _upload("Shakira - Ojos Así", "x", 217)) is None


def test_a_version_the_songs_own_title_names_can_match():
    live = SongInfo(title="Never Gonna Give You Up (Live)", artists=["Rick Astley"], duration=230)
    assert match_score(live, _upload("Rick Astley - Never Gonna Give You Up (Live)", duration=231))


def test_the_closest_upload_of_the_recording_ranks_first():
    lyric = _upload("Rick Astley - Never Gonna Give You Up (Lyrics)", "Lyrics Fan", 225, "lyric")
    topic = _upload("Never Gonna Give You Up", "Rick Astley - Topic", 213, "topic")
    cover = _upload("Never Gonna Give You Up (Cover)", "Someone", 214, "cover")
    search = MagicMock(return_value=[lyric, cover, topic])

    ranked = find_on_youtube(SONG, search)

    assert [r["id"] for r in ranked] == ["topic", "lyric"]
    search.assert_called_once_with("Rick Astley Never Gonna Give You Up", limit=10)


def test_no_matching_upload_is_refused_rather_than_guessed():
    search = MagicMock(return_value=[_upload("Relaxing Chillout Mix 2 Hours", "Lounge", 7200)])
    with pytest.raises(
        SongNotFound, match=r"Could not find .*Never Gonna Give You Up.* on YouTube"
    ):
        find_on_youtube(SONG, search)


def test_a_failed_search_is_tried_once_more_then_reported_as_a_failed_search():
    topic = _upload("Never Gonna Give You Up", "Rick Astley - Topic")
    flaky = MagicMock(side_effect=[RuntimeError("HTTP Error 403"), [topic]])
    assert find_on_youtube(SONG, flaky) == [topic]

    down = MagicMock(side_effect=RuntimeError("HTTP Error 403: Forbidden"))
    with pytest.raises(RuntimeError, match="YouTube search failed: HTTP Error 403"):
        find_on_youtube(SONG, down)
    assert down.call_count == 2
