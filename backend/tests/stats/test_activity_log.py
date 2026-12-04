"""The activity log: what happened on the server, a line an event, for the stats pages.
Writing one down never fails the thing it counts, a damaged line costs only itself, and the
file stops growing."""

import json

from backend.services import activity_log


def _lines() -> list[dict]:
    text = activity_log.log_file().read_text(encoding="utf-8")
    return [json.loads(line) for line in text.splitlines()]


def test_nothing_was_written_down_where_nothing_happened():
    assert activity_log.events() == []
    assert not activity_log.log_file().exists()


def test_an_event_is_one_line_with_when_and_what_kind():
    activity_log.record("sung", at=1_764_000_000, room="main", singer="Dana", phone=True)

    assert _lines() == [
        {"t": 1_764_000_000, "k": "sung", "room": "main", "singer": "Dana", "phone": True}
    ]
    assert activity_log.events() == _lines()


def test_events_come_back_oldest_first_and_by_kind():
    activity_log.record("song", at=300, outcome="ready")
    activity_log.record("sung", at=100, room="main")
    activity_log.record("render", at=200, outcome="done")

    assert [event["k"] for event in activity_log.events()] == ["sung", "render", "song"]
    assert [event["k"] for event in activity_log.events(("song", "render"))] == ["render", "song"]
    assert activity_log.events(("cloud",)) == []


def test_text_is_kept_on_one_line_and_short_and_empty_values_are_left_out():
    activity_log.record(
        "song",
        at=100,
        reason="  The download\nfailed  " + "x" * 400,
        preset=None,
        sec=12.3456,
        nested={"not": "kept"},
        t=5,
    )

    (event,) = _lines()
    assert event["t"] == 100
    assert event["reason"].startswith("The download failed x")
    assert len(event["reason"]) == activity_log.TEXT_MAX
    assert event["sec"] == 12.3
    assert "preset" not in event
    assert "nested" not in event


def test_a_value_shaped_like_a_kind_is_not_taken_for_one():
    activity_log.record("song", at=100, reason='"k":"cloud"')

    assert activity_log.events(("cloud",)) == []
    assert len(activity_log.events(("song",))) == 1


def test_a_line_that_is_not_an_event_costs_only_itself():
    activity_log.record("sung", at=100, room="main")
    with open(activity_log.log_file(), "a", encoding="utf-8") as f:
        f.write('{"t": 150, "k": "sung", "room": "ma')
        f.write('\n[1, 2]\n{"k": "sung"}\n{"t": "soon", "k": "sung"}\n\n')
    activity_log.record("sung", at=200, room="main")

    assert [event["t"] for event in activity_log.events()] == [100, 200]


def test_writing_never_raises(monkeypatch, tmp_path):
    # A data folder that is a file: nothing can be written under it
    blocked = tmp_path / "not-a-folder"
    blocked.write_text("x", encoding="utf-8")
    monkeypatch.setattr(activity_log.config, "DATA_DIR", blocked)

    activity_log.record("sung", room="main")

    assert activity_log.events() == []


def test_a_full_file_drops_its_older_half(monkeypatch):
    monkeypatch.setattr(activity_log, "MAX_BYTES", 2000)
    for n in range(100):
        activity_log.record("sung", at=1000 + n, room="main", singer="Dana")

    kept = [event["t"] for event in activity_log.events()]
    assert activity_log.log_file().stat().st_size <= 2000 + 100
    assert kept[-1] == 1099
    assert kept == list(range(kept[0], 1100))
    assert 20 <= len(kept) < 100
