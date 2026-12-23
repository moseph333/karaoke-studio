"""The daily YouTube and lyrics check (`python -m backend.tools.canary`): each step's result
goes to canary.json for the update script, the owner hears once when it starts failing, again
only when yt-dlp changed and it still fails, and once when it passes again."""

import json

import pytest

from backend.services import alerts
from backend.tools import canary


def _ok(_folder):
    return "fine"


def _broken(_folder):
    raise RuntimeError("ERROR: \x1b[0;31m[youtube] Requested format is not available\x1b[0m")


PASSING = (("search", _ok), ("download", _ok), ("lyrics", _ok))
FAILING = (("search", _ok), ("download", _broken), ("lyrics", _ok))


@pytest.fixture
def sent(monkeypatch):
    lines: list[str] = []

    def fake_send(text, **kwargs):
        assert kwargs.get("wait") is True
        lines.append(text)
        return True

    monkeypatch.setattr(alerts, "send", fake_send)
    return lines


@pytest.fixture(autouse=True)
def yt_dlp_version(monkeypatch):
    monkeypatch.setattr(canary.youtube_health, "version", lambda: "2026.11.01")


def test_a_passing_check_is_written_for_the_update_script(sent):
    result = canary.run_check(steps=PASSING)

    assert result["ok"] is True
    status = json.loads(canary.status_file().read_text())
    assert status["ok"] is True
    assert status["yt_dlp"] == "2026.11.01"
    assert [step["name"] for step in status["steps"]] == ["search", "download", "lyrics"]
    assert all(step["ok"] and step["detail"] == "fine" for step in status["steps"])
    assert status["alerted"] is False
    assert sent == []


def test_a_failing_step_is_written_plainly_and_alerted_once(sent):
    first = canary.run_check(steps=FAILING)
    canary.run_check(steps=FAILING)

    assert first["ok"] is False
    download = first["steps"][1]
    assert download["ok"] is False
    assert download["detail"] == "[youtube] Requested format is not available"
    assert first["steps"][2]["ok"] is True  # the other steps still run
    assert sent == [
        "The daily YouTube and lyrics check failed (yt-dlp 2026.11.01). "
        "download: [youtube] Requested format is not available"
    ]
    assert json.loads(canary.status_file().read_text())["alerted"] is True


def test_still_failing_after_yt_dlp_changed_is_said(sent, monkeypatch):
    canary.run_check(steps=FAILING)
    monkeypatch.setattr(canary.youtube_health, "version", lambda: "2026.12.10")

    canary.run_check(steps=FAILING)

    assert len(sent) == 2
    assert sent[1].startswith("The daily YouTube and lyrics check still fails after yt-dlp")
    assert "2026.12.10" in sent[1]


def test_passing_after_an_alert_is_said_once(sent):
    canary.run_check(steps=FAILING)
    canary.run_check(steps=PASSING)
    canary.run_check(steps=PASSING)

    assert len(sent) == 2
    assert sent[1] == "The daily YouTube and lyrics check passes again (yt-dlp 2026.11.01)."


def test_an_alert_that_could_not_be_sent_is_tried_by_the_next_check(monkeypatch):
    tries: list[str] = []
    monkeypatch.setattr(alerts, "send", lambda text, **_kw: tries.append(text) and False)

    canary.run_check(steps=FAILING)
    canary.run_check(steps=FAILING)

    assert len(tries) == 2
    assert json.loads(canary.status_file().read_text())["alerted"] is False


def test_no_alert_sends_nothing(sent):
    canary.run_check(alert=False, steps=FAILING)

    assert sent == []


def test_the_temporary_folder_is_removed(sent):
    seen = []

    def keeps(folder):
        (folder / "song.m4a").write_bytes(b"x")
        seen.append(folder)
        return "fine"

    canary.run_check(steps=(("download", keeps),))

    assert seen and not seen[0].exists()


def test_main_exits_with_the_result(monkeypatch, capsys, sent):
    original = canary.run_check

    def with_steps(steps):
        return lambda alert=True: original(alert=alert, steps=steps)

    monkeypatch.setattr(canary, "run_check", with_steps(FAILING))
    assert canary.main([]) == 1
    out = capsys.readouterr().out
    assert "FAIL download" in out and "Failed with yt-dlp 2026.11.01" in out

    monkeypatch.setattr(canary, "run_check", with_steps(PASSING))
    assert canary.main(["--no-alert"]) == 0


@pytest.mark.parametrize(
    ("latest", "expected"),
    [
        ("2026.12.10", "newer 2026.11.01 2026.12.10"),
        ("2026.11.01", "current 2026.11.01 2026.11.01"),
    ],
)
def test_newer_yt_dlp_compares_with_pypi(monkeypatch, capsys, latest, expected):
    import httpx

    class Reply:
        def raise_for_status(self):
            return None

        def json(self):
            return {"info": {"version": latest}}

    monkeypatch.setattr(httpx, "get", lambda *_a, **_kw: Reply())

    assert canary.main(["--newer-yt-dlp"]) == 0
    assert capsys.readouterr().out.strip() == expected


# What PyPI lists for yt-dlp: releases, and the nightly builds as pre-releases
LISTED = {
    "2026.10.20": [{"filename": "yt_dlp-2026.10.20.tar.gz"}],
    "2026.11.01": [{"filename": "yt_dlp-2026.11.1.tar.gz"}],
    "2026.11.3.232945.dev0": [{"filename": "yt_dlp-2026.11.3.232945.dev0.tar.gz"}],
    "2026.9.27.232945.dev0": [{"filename": "yt_dlp-2026.9.27.232945.dev0.tar.gz"}],
    "2026.11.9.1.dev0": [],  # listed, with no files: nothing pip could install
}


def _pypi(monkeypatch, stable="2026.11.01", releases=LISTED):
    import httpx

    class Reply:
        def raise_for_status(self):
            return None

        def json(self):
            return {"info": {"version": stable}, "releases": releases}

    monkeypatch.setattr(httpx, "get", lambda *_a, **_kw: Reply())


def test_a_nightly_build_newer_than_the_installed_release_is_named_as_it_calls_itself(
    monkeypatch, capsys
):
    """The update script asked only for releases, so while YouTube failed and yt-dlp's fix
    was in its nightly build, it said there was no newer yt-dlp and waited for a release."""
    _pypi(monkeypatch)

    assert canary.main(["--newer-yt-dlp"]) == 0
    assert capsys.readouterr().out.strip() == "current 2026.11.01 2026.11.01"

    assert canary.main(["--newer-yt-dlp", "--nightly"]) == 0
    assert capsys.readouterr().out.strip() == "newer 2026.11.01 2026.11.3.232945"


def test_the_installed_nightly_build_is_not_newer_than_itself(monkeypatch, capsys):
    _pypi(monkeypatch)
    monkeypatch.setattr(canary.youtube_health, "version", lambda: "2026.11.3.232945")

    assert canary.main(["--newer-yt-dlp", "--nightly"]) == 0
    assert capsys.readouterr().out.strip() == "current 2026.11.3.232945 2026.11.3.232945"


def test_a_release_newer_than_every_nightly_build_is_the_newest(monkeypatch, capsys):
    _pypi(monkeypatch, stable="2026.11.20")

    assert canary.main(["--newer-yt-dlp", "--nightly"]) == 0
    assert capsys.readouterr().out.strip() == "newer 2026.11.01 2026.11.20"


def test_a_listing_without_its_builds_still_answers_for_the_release(monkeypatch, capsys):
    _pypi(monkeypatch, stable="2026.12.10", releases=None)

    assert canary.main(["--newer-yt-dlp", "--nightly"]) == 0
    assert capsys.readouterr().out.strip() == "newer 2026.11.01 2026.12.10"


def test_newer_yt_dlp_that_cannot_ask_pypi_says_unknown(monkeypatch, capsys):
    import httpx

    def down(*_a, **_kw):
        raise httpx.ConnectError("no route")

    monkeypatch.setattr(httpx, "get", down)

    assert canary.main(["--newer-yt-dlp"]) == 2
    assert capsys.readouterr().out.startswith("unknown ")


def test_version_order_is_numeric():
    assert canary._version_key("2026.12.10") > canary._version_key("2026.9.30")
    assert canary._version_key("2026.12.10.1") > canary._version_key("2026.12.10")
