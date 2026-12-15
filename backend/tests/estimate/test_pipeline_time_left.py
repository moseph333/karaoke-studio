"""The time left a song's pipeline puts on the project: the whole song's at every step, a
figure of the step's own at each one, and the record of the steps it leaves for later songs."""

import threading
import time

import pytest

import backend.main as main_mod
from backend import pipeline
from backend.main import active_cancellations, projects
from backend.project_store import find_project, save_projects
from backend.services import activity_log, local_listening, song_eta
from backend.services.lyric_sync import SyncResult
from backend.services.song_eta import Facts, SongEstimate

LENGTH = 200.0


class Seen(dict):
    """The time left that was on the project at moments of the song's pipeline, by a name
    for each moment."""

    def note(self, moment: str) -> None:
        self[moment] = find_project("song").get("eta_seconds")


@pytest.fixture
def song(monkeypatch, tmp_path):
    """Stand-ins for the pipeline's services, which note the time left on the project while
    each step runs."""
    seen = Seen()
    note = seen.note
    stems = {}
    for name in ("vocals", "instrumental"):
        path = tmp_path / f"{name}.wav"
        path.write_bytes(b"RIFF" + b"\0" * 64)
        stems[f"{name}_path"] = str(path)

    def extract(url, progress_hook=None):
        note("download starts")
        progress_hook(
            {
                "status": "downloading",
                "downloaded_bytes": 50,
                "total_bytes": 100,
                "eta": 4,
                "info_dict": {"duration": LENGTH},
            }
        )
        note("downloading")
        return {
            "id": url,
            "title": "Song",
            "artist": "Singer",
            "duration": LENGTH,
            "audio_path": str(tmp_path / "song.wav"),
        }

    def separate(**kwargs):
        note("separation starts")
        report = kwargs["progress_callback"]
        report(5.0, "Starting Fast · Demucs…", 70)
        note("separation plan")
        report(50.0, "Demucs AI: 100s of 200s of audio processed (50%)", 33)
        note("separating")
        return {
            **stems,
            "separation": {"preset": "fast", "engine": "demucs"},
            "timing": {"seconds": 71.5, "tail": 2.5, "cloud": False},
        }

    def fetch(*args, **kwargs):
        return {"source": "lrclib", "synced": True, "lines": []}

    def sync(vocals, lines, **kwargs):
        note("aligning")
        kwargs["progress"](50, "Timing the words")
        note("aligning later")
        return SyncResult(lines, {"engine": "dsp"}, "line")

    def mix(**kwargs):
        note("mixing")
        return "master.wav"

    monkeypatch.setattr(main_mod.downloader, "extract_info_and_download", extract)
    monkeypatch.setattr(main_mod.separator, "separate_stems", separate)
    monkeypatch.setattr(main_mod.lyrics_service, "fetch_lyrics", fetch)
    monkeypatch.setattr(pipeline, "sync_lyrics", sync)
    monkeypatch.setattr(main_mod.audio_mixer, "mix_and_shift", mix)
    monkeypatch.delattr(main_mod, "chord_detector", raising=False)
    monkeypatch.delattr(main_mod, "vocal_analyzer", raising=False)
    return seen


def _process(**fields) -> dict:
    projects["song"] = {"id": "song", "status": "queued", "separation_quality": "fast", **fields}
    save_projects()
    active_cancellations.pop("song", None)
    pipeline.run_pipeline("song", "song")
    proj = find_project("song")
    assert proj["status"] == "ready", proj.get("error")
    return proj


def _usual(**facts) -> SongEstimate:
    """What the server expects of the stand-in song, with nothing made here before."""
    return SongEstimate(Facts(**{"length": LENGTH, "preset": "fast", **facts}))


def test_the_download_already_counts_the_separation_and_everything_after(song):
    _process()
    usual = _usual()

    # yt-dlp says four seconds; the song has its stems, lyrics, timing and mix ahead
    assert song["downloading"] == round(4 + usual.rest("downloading"))
    assert song["downloading"] > usual.expected("separating") > 60
    # Before yt-dlp knew the song's length it was taken for a usual one
    assert song["download starts"] == round(SongEstimate(Facts(preset="fast")).whole())


def test_the_separation_gives_the_time_left_of_the_plan_that_runs(song):
    _process()
    rest = _usual().rest("separating")

    assert song["separation starts"] == round(_usual().expected("separating") + rest)
    assert song["separation plan"] == round(70 + rest)
    assert song["separating"] == round(33 + rest)


def test_no_step_leaves_the_figure_of_the_step_before(song):
    proj = _process()
    usual = _usual()

    # Timing and the mix pass no figure of their own: each is counted from its usual time
    assert song["aligning"] == round(usual.expected("aligning") + usual.expected("mixing"))
    assert song["aligning later"] == song["aligning"]
    assert song["mixing"] == round(usual.expected("mixing"))
    assert song["mixing"] < song["aligning"] < song["separating"] < song["downloading"]
    assert proj["eta_seconds"] == 0


def test_listening_to_the_vocals_here_is_counted_while_it_runs(song, monkeypatch):
    def ensure(vocals_path, progress=None, cancel_event=None):
        progress(50, "Listening to the words that are sung...")
        song.note("listening")
        return False

    monkeypatch.setattr(local_listening, "status", lambda: (True, None))
    monkeypatch.setattr(local_listening, "ensure", ensure)

    _process()
    usual = _usual(listens=True)

    assert song["listening"] == round(
        usual.expected("fetching_lyrics") + usual.rest("fetching_lyrics")
    )
    assert song["listening"] > LENGTH * 0.2  # not the five seconds a lyric lookup takes
    # The download knew it would listen: the whole song was estimated with it
    assert song["downloading"] == round(4 + usual.rest("downloading"))


def test_a_song_with_stems_already_made_counts_no_separation(song, monkeypatch):
    monkeypatch.setattr(main_mod.separator, "has_cached_stems", lambda track, preset: True)

    _process()
    usual = _usual(cached=True)

    assert song["downloading"] == round(4 + usual.rest("downloading"))
    assert song["downloading"] < 60


def test_a_finished_song_leaves_what_its_steps_took(song):
    _process()

    [event] = activity_log.events((song_eta.EVENT,))
    assert event["id"] == "song" and event["length"] == LENGTH and event["via"] == "link"
    assert (event["preset"], event["cloud"]) == ("fast", False)
    assert (event["separate"], event["tail"]) == (71.5, 2.5)
    assert (event["listened"], event["engine"], event["emission"]) == (False, "dsp", False)
    for step in ("download", "lyrics", "align", "mix"):
        assert event[step] >= 0


def test_later_songs_are_estimated_from_the_songs_made_here(song):
    for _ in range(3):
        song_eta.record(
            "earlier", Facts(length=LENGTH, preset="fast"), {}, {"seconds": 210.0, "cloud": False}
        )

    _process()

    # Three songs took three times the built-in 70 s to separate
    assert _usual().expected("separating") == 210
    assert song["downloading"] == round(4 + _usual().rest("downloading")) > 210


def test_a_song_that_fails_leaves_no_record(song, monkeypatch):
    def broken(**kwargs):
        raise RuntimeError("mixer crashed")

    monkeypatch.setattr(main_mod.audio_mixer, "mix_and_shift", broken)
    projects["song"] = {"id": "song", "status": "queued"}
    save_projects()
    active_cancellations.pop("song", None)

    pipeline.run_pipeline("song", "song")

    assert find_project("song")["status"] == "error"
    assert activity_log.events((song_eta.EVENT,)) == []


def test_an_estimate_that_fails_never_fails_the_song(song, monkeypatch):
    def broken(self, status, figure=None):
        raise RuntimeError("estimate crashed")

    monkeypatch.setattr(song_eta.SongClock, "left", broken)

    proj = _process()

    # Each step's own figure, as before there was an estimate
    assert song["downloading"] == 4 and song["separating"] == 33
    assert proj["eta_seconds"] == 0


# --- The progress callback by itself -----------------------------------------------------------


def _updater(**fields):
    projects["song"] = {"id": "song", "status": "queued", "separation_quality": "fast", **fields}
    return pipeline._progress_updater("song", threading.Event(), time.time())


def test_an_upload_is_estimated_as_an_upload_from_its_first_update():
    update = _updater()

    update("processing", 5, "Preparing audio track...")

    usual = SongEstimate(Facts(via="upload", preset="fast"))
    assert find_project("song")["eta_seconds"] == round(usual.whole())


def test_a_song_cut_from_an_album_knows_its_length_before_it_starts():
    update = _updater(album_track={"album_id": "album", "start": 60.0, "end": 300.0})

    update("downloading", 15, "Cutting the song out of the album...")

    usual = SongEstimate(Facts(via="album", preset="fast", length=240.0))
    assert find_project("song")["eta_seconds"] == round(usual.whole())


def test_what_is_learned_before_the_first_update_is_kept_for_it():
    update = _updater()
    song_eta.tell(update, length=600.0)

    update("downloading", 10, "Fetching audio track and metadata...")

    usual = SongEstimate(Facts(preset="fast", length=600.0))
    assert find_project("song")["eta_seconds"] == round(usual.whole())


def test_a_link_that_is_an_album_counts_its_download_and_nothing_after():
    update = _updater()
    update("downloading", 10, "Fetching audio track and metadata...")
    a_song = find_project("song")["eta_seconds"]

    song_eta.tell(update, album=True, length=3000.0)
    update("downloading", 12, "This link is a whole album. Downloading it to find its songs...", 40)
    assert find_project("song")["eta_seconds"] == 40 < a_song

    update("processing", 40, "Finding where each song starts...", 20)
    assert find_project("song")["eta_seconds"] == 20


def test_telling_a_plain_callback_does_nothing():
    song_eta.tell(lambda *args, **kwargs: None, length=600.0)
    song_eta.tell(None, length=600.0)
