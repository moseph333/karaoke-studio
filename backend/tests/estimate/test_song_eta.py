"""The estimate of a song being made (services/song_eta): the usual time of each step, from
the built-in figures and from what this server's own songs took, and the clock that turns
them into one figure for the whole song."""

import pytest

from backend.services import activity_log, remote_separation, song_eta
from backend.services import separation_presets as presets
from backend.services.song_eta import STEPS, TAIL, Facts, History, SongClock, SongEstimate


def _song(seconds: dict, **facts) -> dict:
    """A steps event as the log keeps it, for a four-minute song unless told."""
    return {"t": 1, "k": "steps", "length": 240, **facts, **seconds}


def _estimate(events=(), **facts) -> SongEstimate:
    return SongEstimate(Facts(**{"length": 240.0, **facts}), History(events))


class Clock:
    """A clock a test moves by hand."""

    def __init__(self):
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


# --- Without history ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("preset", "cloud", "seconds"),
    [
        ("fast", False, 84),  # 240 s x 0.35
        ("balanced", False, 384),  # x 1.6
        ("best", False, 1536),  # x 6.4
        ("balanced", True, 78),  # 30 s + 240 s x 0.2
        ("best", True, 126),  # 30 s + 240 s x 0.4
    ],
)
def test_a_server_with_no_songs_goes_by_the_built_in_figures(preset, cloud, seconds):
    estimate = _estimate(preset=preset, cloud=cloud)

    assert estimate.expected("separating") == seconds
    assert song_eta.separation_seconds(preset, cloud, 240)[0] == seconds


def test_every_step_has_a_figure_and_the_song_is_their_sum():
    estimate = _estimate(preset="fast")

    each = [estimate.expected(step) for step in STEPS]

    assert all(seconds > 0 for seconds in each)
    assert estimate.whole() == pytest.approx(sum(each))
    assert estimate.rest("separating") == pytest.approx(sum(each[2:]))
    assert estimate.rest("mixing") == 0


def test_listening_here_and_the_neural_aligner_cost_more_than_going_without():
    plain = _estimate()

    assert _estimate(listens=True).expected("fetching_lyrics") > plain.expected("fetching_lyrics")
    here = _estimate(engine="ctc").expected("aligning")
    with_stems = _estimate(engine="ctc", emission=True).expected("aligning")
    assert here > with_stems > plain.expected("aligning")


def test_stems_that_are_there_already_take_no_time():
    assert _estimate(preset="best", cached=True).expected("separating") == 0


def test_a_song_of_unknown_length_is_taken_for_a_usual_one():
    assert _estimate(length=None).length() == song_eta.DEFAULT_LENGTH
    made = [_song({}, length=length) for length in (100, 300, 500)]
    assert _estimate(made, length=None).length() == 300


def test_an_album_is_its_download_and_nothing_after():
    estimate = _estimate(album=True, length=3000.0)

    assert estimate.expected("downloading") > 0
    assert estimate.rest("downloading") == 0


# --- With history ------------------------------------------------------------------------------


def test_the_songs_made_here_correct_the_built_in_figure():
    # Best on the cloud took twice the built-in 126 s for three songs
    made = [_song({"separate": 252}, preset="best", cloud=True) for _ in range(3)]

    assert _estimate(made, preset="best", cloud=True).expected("separating") == 252
    # A song half as long: the correction, not the seconds, is what carries over
    half = _estimate(made, preset="best", cloud=True, length=120.0)
    assert half.expected("separating") == 2 * (30 + 120 * 0.4)


def test_only_songs_that_ran_the_step_the_same_way_count():
    made = [_song({"separate": 252}, preset="best", cloud=True) for _ in range(3)]

    assert _estimate(made, preset="best", cloud=False).expected("separating") == 1536
    assert _estimate(made, preset="balanced", cloud=True).expected("separating") == 78
    assert _estimate(made, preset="fast").expected("separating") == 84


def test_two_songs_are_too_few_to_go_by():
    made = [_song({"separate": 252}, preset="best", cloud=True) for _ in range(2)]

    assert _estimate(made, preset="best", cloud=True).expected("separating") == 126


def test_one_song_that_waited_for_a_gpu_does_not_move_the_estimate():
    made = [_song({"separate": seconds}, preset="best", cloud=True) for seconds in (126, 900, 126)]

    assert _estimate(made, preset="best", cloud=True).expected("separating") == 126


def test_the_latest_songs_count_and_older_ones_do_not():
    slow = [_song({"separate": 840}, preset="fast") for _ in range(30)]
    quick = [_song({"separate": 42}, preset="fast") for _ in range(song_eta.RECENT)]

    assert _estimate(slow + quick, preset="fast").expected("separating") == 42


def test_each_step_is_learned_by_itself():
    made = [
        _song({"download": 30.4, "lyrics": 8, "align": 88, "mix": 10.8}, engine="dsp")
        for _ in range(3)
    ]
    estimate = _estimate(made)

    assert estimate.expected("downloading") == pytest.approx(30.4)  # twice 8 + 240 x 0.03
    assert estimate.expected("fetching_lyrics") == pytest.approx(8)
    assert estimate.expected("aligning") == pytest.approx(88)
    assert estimate.expected("mixing") == pytest.approx(10.8)
    assert estimate.expected("separating") == 84  # no song said: the built-in figure


def test_what_comes_after_the_progress_bar_is_learned_too():
    made = [_song({"separate": 150, "tail": 44}, preset="best", cloud=True) for _ in range(3)]

    assert _estimate(made, preset="best", cloud=True).expected(TAIL) == 44
    assert song_eta.separation_seconds("best", True, 240) == (126, 22)  # this server: no songs


def test_events_that_are_not_songs_are_passed_over():
    junk = [
        {"t": 1, "k": "steps"},
        _song({"separate": "long"}, preset="fast"),
        _song({"separate": -5}, preset="fast"),
        _song({"separate": True}, preset="fast"),
        _song({"separate": 42}, preset="fast", length=0),
    ]

    assert _estimate(junk, preset="fast").expected("separating") == 84


def test_a_broken_clock_cannot_make_the_estimate_absurd():
    made = [_song({"separate": 10_000_000}, preset="fast") for _ in range(3)]

    assert _estimate(made, preset="fast").expected("separating") == 84 * 40


# --- Written down and read back ----------------------------------------------------------------


def test_a_finished_song_is_written_down_and_later_songs_go_by_it():
    facts = Facts(length=240.0, via="link", preset="best", cloud=True, engine="ctc", emission=True)
    took = {"downloading": 12.0, "separating": 260.0, "fetching_lyrics": 6.0, "aligning": 40.0}
    for _ in range(3):
        song_eta.record(
            "song", facts, {**took, "mixing": 5.0}, {"seconds": 252.0, "tail": 30.0, "cloud": True}
        )

    [event, *_] = activity_log.events(("steps",))
    assert event["separate"] == 252 and event["tail"] == 30 and event["cloud"] is True
    assert (event["download"], event["lyrics"], event["align"], event["mix"]) == (12, 6, 40, 5)
    later = SongEstimate(
        Facts(length=240.0, preset="best", cloud=True, engine="ctc", emission=True)
    )
    # The separator's own time for the plan, not the step's (which waits on fallbacks too)
    assert later.expected("separating") == 252
    assert later.expected("aligning") == pytest.approx(40)


def test_a_song_whose_stems_were_there_already_says_nothing_of_separating():
    facts = Facts(length=240.0, preset="best", cloud=True, cached=True)
    for _ in range(3):
        song_eta.record("song", facts, {"separating": 0.1, "mixing": 5.0}, None)

    [event, *_] = activity_log.events(("steps",))
    assert "separate" not in event and "preset" not in event
    assert (
        SongEstimate(Facts(length=240.0, preset="best", cloud=True)).expected("separating") == 126
    )


def test_a_song_of_unknown_length_is_not_written_down():
    song_eta.record("song", Facts(), {"mixing": 5.0}, None)

    assert activity_log.events(("steps",)) == []


def test_a_history_that_cannot_be_read_leaves_the_built_in_figures(monkeypatch):
    def broken(kinds=None):
        raise OSError("disk gone")

    monkeypatch.setattr(activity_log, "events", broken)

    assert song_eta.separation_seconds("best", True, 240) == (126, 22)
    assert SongEstimate(Facts(length=240.0, preset="fast")).expected("separating") == 84


def test_writing_down_never_raises(monkeypatch):
    def broken(*args, **kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(activity_log, "record", broken)

    song_eta.record("song", Facts(length=240.0), {"mixing": 5.0}, None)


# --- The clock ---------------------------------------------------------------------------------


def test_the_download_already_counts_the_steps_after_it():
    estimate = _estimate(preset="fast")
    clock = SongClock(estimate, Clock())

    left = clock.left("downloading", 4)  # yt-dlp: four seconds of download left

    assert left == round(4 + estimate.rest("downloading"))
    assert left > estimate.expected("separating")


def test_a_step_that_says_nothing_is_counted_down_from_its_usual_time():
    estimate, now = _estimate(preset="fast"), Clock()
    clock = SongClock(estimate, now)
    clock.left("separating", 30)

    now.now += 31
    first = clock.left("fetching_lyrics")
    now.now += 3
    later = clock.left("fetching_lyrics")

    # Not the separation's last figure: the lyrics' own, then three seconds less
    assert first == round(estimate.expected("fetching_lyrics") + estimate.rest("fetching_lyrics"))
    assert later == first - 3


def test_a_step_is_counted_down_from_its_last_figure_between_figures():
    estimate, now = _estimate(preset="fast"), Clock()
    clock = SongClock(estimate, now)
    rest = estimate.rest("separating")

    assert clock.left("separating", 60) == round(60 + rest)
    now.now += 20
    assert clock.left("separating") == round(40 + rest)
    assert clock.left("separating", 50) == round(50 + rest)


def test_a_step_that_overruns_leaves_the_steps_after_it():
    estimate, now = _estimate(preset="fast"), Clock()
    clock = SongClock(estimate, now)
    clock.left("mixing")

    now.now += 600

    assert clock.left("mixing") == 0
    clock.left("aligning")
    now.now += 600
    assert clock.left("aligning") == round(estimate.expected("mixing"))


def test_a_song_never_jumps_up_between_steps_that_go_as_usual():
    estimate, now = _estimate(preset="fast", engine="ctc"), Clock()
    clock = SongClock(estimate, now)
    seen = []
    for step in STEPS:
        seen.append(clock.left(step))
        now.now += estimate.expected(step)
        seen.append(clock.left(step))
    seen.append(clock.left("ready"))

    assert seen == sorted(seen, reverse=True)
    assert seen[0] == round(estimate.whole()) and seen[-1] == 0


def test_an_upload_is_prepared_where_a_link_is_downloaded():
    estimate = _estimate(via="upload")
    clock = SongClock(estimate, Clock())

    assert clock.left("processing") == round(estimate.whole())


def test_a_status_that_is_no_step_gets_no_figure():
    clock = SongClock(_estimate(), Clock())

    assert clock.left("queued") is None
    assert clock.left("ready") == 0


def test_the_clock_says_what_each_finished_step_took():
    now = Clock()
    clock = SongClock(_estimate(), now)
    for step, seconds in zip(STEPS, (10, 70, 5, 20, 4), strict=True):
        clock.left(step)
        now.now += seconds
    clock.left("ready")

    assert clock.took() == dict(zip(STEPS, (10, 70, 5, 20, 4), strict=True))


def test_what_is_learned_during_the_song_changes_the_steps_to_come():
    estimate, now = _estimate(length=None, preset="fast"), Clock()
    clock = SongClock(estimate, now)
    before = clock.left("downloading", 5)

    estimate.know(length=480.0, nothing=1, engine=None)

    assert estimate.facts.engine == "dsp"  # None is no fact
    assert clock.left("downloading", 5) > before  # a longer song than a usual one


# --- A song that falls back to another preset --------------------------------------------------


def test_a_song_that_falls_back_mid_run_is_estimated_at_the_preset_that_runs():
    cloud = [_song({"separate": 126}, preset="best", cloud=True) for _ in range(3)]
    here = [_song({"separate": 168}, preset="fast") for _ in range(3)]  # twice the built-in
    estimate, now = _estimate(cloud + here, preset="best", cloud=True), Clock()
    clock = SongClock(estimate, now)
    rest = estimate.rest("separating")
    assert clock.left("separating") == round(126 + rest)

    # Five minutes without a cloud GPU, then the separator starts Fast here and says so
    now.now += 300
    fast = _estimate(cloud + here, preset="fast").expected("separating")
    assert fast == 168
    assert clock.left("separating", fast) == round(168 + rest)
    now.now += 100
    assert clock.left("separating") == round(68 + rest)


def test_the_preset_ahead_is_the_first_of_the_chain_that_can_run(monkeypatch):
    monkeypatch.setattr(presets, "plan_status", lambda plan: (plan.preset != "best", "no"))
    assert song_eta.plan_ahead("best") == ("balanced", False)
    assert song_eta.plan_ahead("fast") == ("fast", False)

    monkeypatch.setattr(presets, "plan_status", lambda plan: (True, None))
    monkeypatch.setenv("SEPARATION_REMOTE", "modal")
    assert song_eta.plan_ahead("best") == ("best", True)
    assert song_eta.plan_ahead("fast") == ("fast", False)  # Fast always runs here

    # A cloud GPU that did not take a song just before is passed over, as the separator does
    remote_separation.mark_down("no GPU answered")
    try:
        assert song_eta.plan_ahead("best") == ("fast", False)
    finally:
        remote_separation.forget_down()
