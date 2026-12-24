"""Feedback and browser errors kept on disk: bounded, cleaned of secrets, and recovered
from a backup when a file is damaged."""

import json

from backend import config
from backend.services import client_reports


def test_a_feedback_report_is_kept_and_listed_newest_first():
    first = client_reports.add_feedback(
        kind="feedback",
        message="The timeline is hard to tap.",
        screen="studio",
        version="2.36.0",
        browser="Chrome on Linux",
    )
    second = client_reports.add_feedback(
        kind="problem",
        message="The song failed while downloading.",
        screen="studio",
        version="2.36.0",
        browser="Safari on iPhone",
        note="YouTube asked for a sign-in",
    )

    listed = client_reports.feedback()
    assert [item["id"] for item in listed] == [second["id"], first["id"]]
    assert listed[0]["kind"] == "problem"
    assert listed[0]["note"] == "YouTube asked for a sign-in"
    stored = json.loads((config.DATA_DIR / "feedback.json").read_text(encoding="utf-8"))
    assert stored["items"][-1]["message"] == "The song failed while downloading."


def test_query_strings_and_join_codes_are_stripped_from_what_is_kept():
    item = client_reports.add_feedback(
        kind="problem",
        message="Opened https://karaoke.example/?join=SECRETCODE and it failed.",
        screen="join",
        version="2.36.0",
        browser="Chrome on Android",
        note="See /?join=SECRETCODE&x=1",
    )

    assert "SECRETCODE" not in item["message"]
    assert "SECRETCODE" not in item["note"]
    assert "https://karaoke.example/" in item["message"]


def test_the_oldest_feedback_is_dropped_when_the_store_is_full(monkeypatch):
    monkeypatch.setattr(client_reports, "FEEDBACK_MAX", 3)
    ids = [
        client_reports.add_feedback(
            kind="feedback",
            message=f"Note {n}",
            screen="studio",
            version="1",
            browser="Firefox on Linux",
        )["id"]
        for n in range(4)
    ]

    listed = client_reports.feedback()
    assert [item["id"] for item in listed] == [ids[3], ids[2], ids[1]]
    assert ids[0] not in {item["id"] for item in listed}


def test_the_same_browser_error_is_counted_rather_than_stored_again():
    client_reports.add_error(
        kind="error",
        message="Cannot read properties of null",
        screen="studio",
        version="2.36.0",
        browser="Chrome on Linux",
    )
    client_reports.add_error(
        kind="error",
        message="Cannot read properties of null",
        screen="studio",
        version="2.36.0",
        browser="Chrome on Linux",
    )
    client_reports.add_error(
        kind="video",
        message="YouTube player error: playback",
        screen="stage",
        version="2.36.0",
        browser="Chrome on Linux",
    )

    rolled = client_reports.errors()
    assert rolled["total"] == 3
    by_message = {row["message"]: row for row in rolled["samples"]}
    assert by_message["Cannot read properties of null"]["count"] == 2
    assert by_message["YouTube player error: playback"]["kind"] == "video"


def test_a_damaged_feedback_file_is_read_from_its_backup():
    kept = client_reports.add_feedback(
        kind="feedback",
        message="Still here",
        screen="show",
        version="1",
        browser="Chrome on Linux",
    )
    path = config.DATA_DIR / "feedback.json"
    path.write_text("{not json", encoding="utf-8")

    listed = client_reports.feedback()
    assert listed[0]["id"] == kept["id"]
    assert listed[0]["message"] == "Still here"


def test_dismissing_feedback_removes_that_item_only():
    keep = client_reports.add_feedback(
        kind="feedback", message="Keep me", screen="studio", version="1", browser="A"
    )
    drop = client_reports.add_feedback(
        kind="problem", message="Drop me", screen="studio", version="1", browser="A"
    )

    assert client_reports.dismiss_feedback(drop["id"]) is True
    assert [item["id"] for item in client_reports.feedback()] == [keep["id"]]
    assert client_reports.dismiss_feedback(drop["id"]) is False


def test_clearing_browser_errors_empties_the_rollup():
    client_reports.add_error(
        kind="rejection",
        message="Failed to fetch",
        screen="remote",
        version="1",
        browser="Safari on iPhone",
    )
    client_reports.clear_errors()
    assert client_reports.errors() == {"total": 0, "samples": []}
