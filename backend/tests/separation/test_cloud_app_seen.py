"""Which version of the cloud app answered (services/cloud_app.py): every result of a cloud
job is noted, kept across a restart, and compared with the version this server expects."""

import json

import pytest

from backend.services import cloud_app, modal_jobs
from backend.tests.helpers.song_loops import FakeCall, install_fake_modal

STARTED = modal_jobs.STARTED


@pytest.fixture
def fake_modal(monkeypatch):
    return install_fake_modal(monkeypatch)


@pytest.fixture
def expects(monkeypatch):
    monkeypatch.setattr(cloud_app, "expected", lambda: 4)


def _job(fake_modal, result, function="separate"):
    fake_modal.items = [STARTED]
    fake_modal.call = FakeCall(result)
    return modal_jobs.run_modal_job(
        function, {}, lambda line: None, None, timeout_s=5, stall_s=5, queue_s=5
    )


def test_nothing_is_known_before_a_cloud_job_has_answered(expects):
    assert cloud_app.state() == {
        "expected": 4,
        "deployed": None,
        "seen_at": None,
        "state": "unknown",
    }


@pytest.mark.parametrize(
    ("answered", "deployed", "standing"),
    [(4, 4, "current"), (3, 3, "older"), (5, 5, "newer"), (None, 0, "older"), ("4", 0, "older")],
    ids=["the same", "an earlier one", "a later one", "from before versions", "not a number"],
)
def test_a_cloud_job_s_result_says_which_deployment_answered(
    fake_modal, expects, answered, deployed, standing
):
    result = {"returncode": 0}
    if answered is not None:
        result["app_version"] = answered

    _job(fake_modal, result)

    state = cloud_app.state()
    assert (state["deployed"], state["state"]) == (deployed, standing)
    assert state["seen_at"] > 0


def test_a_failed_job_s_result_counts_too(fake_modal, expects):
    _job(fake_modal, {"returncode": 1, "app_version": 2}, function="render")

    assert cloud_app.state()["deployed"] == 2
    assert cloud_app.deployed()["function"] == "render"


def test_what_was_seen_is_there_after_a_restart(fake_modal, expects):
    _job(fake_modal, {"returncode": 0, "app_version": 3})
    assert json.loads(cloud_app.seen_file().read_text())["version"] == 3

    cloud_app.forget()  # a new process has nothing in memory

    assert cloud_app.state()["state"] == "older"


def test_the_file_is_not_written_for_every_job(fake_modal, expects, monkeypatch):
    writes = []
    monkeypatch.setattr(cloud_app, "_write", lambda path, seen: writes.append(seen["version"]))

    cloud_app.note("separate", {"app_version": 4}, now=1000.0)
    cloud_app.note("separate", {"app_version": 4}, now=1060.0)
    cloud_app.note("render", {"app_version": 4}, now=1120.0)
    assert writes == [4]
    assert cloud_app.deployed()["seen_at"] == 1120

    cloud_app.note("separate", {"app_version": 5}, now=1180.0)  # a new deployment
    cloud_app.note("separate", {"app_version": 5}, now=1180.0 + cloud_app.REWRITE_EVERY_SEC)
    assert writes == [4, 5, 5]


def test_a_note_never_fails_the_job(fake_modal, monkeypatch):
    def broken():
        raise OSError("the data folder is gone")

    monkeypatch.setattr(cloud_app, "seen_file", broken)

    outcome, result = _job(fake_modal, {"returncode": 0, "app_version": 4})

    assert outcome.returncode == 0 and result["app_version"] == 4


def test_a_file_that_cannot_be_read_is_nothing_seen(expects):
    cloud_app.seen_file().write_text("{not json")

    assert cloud_app.state()["state"] == "unknown"
