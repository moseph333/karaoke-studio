"""scripts/update_when_idle.sh comes back to the same trouble every half hour, and says it once:
a commit whose CI run failed, and a build that fails, each alert once per commit."""

import pytest

from backend.tests.helpers.updater_install import (
    FAILED,
    NEEDS_BASH_AND_GIT,
    PASSED,
    RUNNING,
    FakeAlerts,
    FakeGitHub,
    Install,
)

pytestmark = NEEDS_BASH_AND_GIT


@pytest.fixture
def install(tmp_path):
    return Install(tmp_path)


# --- CI holds a commit --------------------------------------------------------------------------


def test_a_commit_whose_ci_failed_tells_the_owner_once(install):
    old = (install.checkout / "app.txt").read_text().strip()
    sha = install.push_new_commit()

    with FakeGitHub(FAILED) as github, FakeAlerts() as alerts:
        for _ in range(3):
            res = install.run(ALERT_WEBHOOK_URL=alerts.url, **github.env())
            assert res.returncode == 0, res.stderr

    assert install.deployed() == old
    assert len(alerts.texts()) == 1
    assert alerts.texts()[0].startswith(
        f"Karaoke Studio: CI did not pass for {sha[:7]} (failure), so the server stays on "
    )
    assert "A fix pushed to main goes out by itself." in alerts.texts()[0]


def test_the_next_commit_whose_ci_fails_is_said_too(install):
    with FakeGitHub(FAILED) as github, FakeAlerts() as alerts:
        install.push_new_commit("v2")
        install.run(ALERT_WEBHOOK_URL=alerts.url, **github.env())
        second = install.push_new_commit("v3")
        install.run(ALERT_WEBHOOK_URL=alerts.url, **github.env())
        install.run(ALERT_WEBHOOK_URL=alerts.url, **github.env())

    assert len(alerts.texts()) == 2
    assert second[:7] in alerts.texts()[1]


def test_a_commit_that_fails_again_after_one_that_passed_is_said_again(install):
    with FakeAlerts() as alerts:
        install.push_new_commit("v2")
        with FakeGitHub(FAILED) as github:
            install.run(ALERT_WEBHOOK_URL=alerts.url, **github.env())
        install.push_new_commit("v3")
        with FakeGitHub(PASSED) as github:
            res = install.run(ALERT_WEBHOOK_URL=alerts.url, **github.env())
            assert res.returncode == 0, res.stderr
        assert install.deployed() == "v3"
        assert not (install.data / ".update_alerted_ci_failed").exists()

    assert len(alerts.texts()) == 1


def test_a_ci_run_that_is_still_going_tells_nobody(install):
    install.push_new_commit()

    with FakeGitHub(RUNNING) as github, FakeAlerts() as alerts:
        res = install.run(ALERT_WEBHOOK_URL=alerts.url, **github.env(UPDATE_CI_WAIT_SEC="1"))

    assert res.returncode == 0, res.stderr
    assert "CI is still running" in res.stdout
    assert alerts.texts() == []


# --- A build that fails -------------------------------------------------------------------------


def test_a_build_that_keeps_failing_tells_the_owner_once(install):
    sha = install.push_new_commit()

    with FakeAlerts() as alerts:
        for _ in range(3):
            res = install.run(FAIL_BUILD="1", ALERT_WEBHOOK_URL=alerts.url)
            assert res.returncode == 1

    # Every run built again, and one alert was sent
    assert install.compose_calls() == ["build marker=absent"] * 3
    assert len(alerts.texts()) == 1
    assert alerts.texts()[0].startswith(
        f"Karaoke Studio: The update to {sha[:7]} did not build; the server keeps running "
    )


def test_the_next_commit_that_does_not_build_is_said_too(install):
    with FakeAlerts() as alerts:
        install.push_new_commit("v2")
        install.run(FAIL_BUILD="1", ALERT_WEBHOOK_URL=alerts.url)
        second = install.push_new_commit("v3")
        install.run(FAIL_BUILD="1", ALERT_WEBHOOK_URL=alerts.url)

    assert len(alerts.texts()) == 2
    assert second[:7] in alerts.texts()[1]


def test_a_build_that_fails_again_after_one_that_worked_is_said_again(install):
    with FakeAlerts() as alerts:
        install.push_new_commit("v2")
        install.run(FAIL_BUILD="1", ALERT_WEBHOOK_URL=alerts.url)
        res = install.run(ALERT_WEBHOOK_URL=alerts.url)
        assert res.returncode == 0, res.stderr
        assert not (install.data / ".update_alerted_build_failed").exists()
        install.run("--force", FAIL_BUILD="1", ALERT_WEBHOOK_URL=alerts.url)

    assert len(alerts.texts()) == 2


def test_the_report_of_a_failed_build_still_says_the_build_failed(install):
    import json

    install.push_new_commit()

    install.run(FAIL_BUILD="1")

    report = json.loads((install.data / ".update_report").read_text())
    assert report["note"] == "The build failed; the running container keeps serving"
