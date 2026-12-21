"""scripts/update_when_idle.sh reports in: every run that gets the lock writes when it ran
and how it ended, a fetch that keeps failing and a server that stopped reporting each send
one alert, and a run that ended well asks the owner's dead-man's switch."""

import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from backend.tests.helpers.updater_install import NEEDS_BASH_AND_GIT, FakeAlerts, Install

pytestmark = NEEDS_BASH_AND_GIT


@pytest.fixture
def install(tmp_path):
    return Install(tmp_path)


def _report(install) -> dict:
    return json.loads((install.data / ".update_report").read_text())


def _break_origin(install) -> None:
    install.origin.rename(install.origin.with_name("origin-gone.git"))


def _mend_origin(install) -> None:
    install.origin.with_name("origin-gone.git").rename(install.origin)


class Heartbeat:
    """The owner's dead-man's switch: counts the times it was asked."""

    def __init__(self):
        self.asked: list[str] = []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                fake.asked.append(self.path)
                self.send_response(200)
                self.end_headers()

            def log_message(self, *_args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/ping/secret-id"
        self._thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *_exc):
        self.server.shutdown()
        self.server.server_close()
        self._thread.join()


# --- The report ---------------------------------------------------------------------------------


def test_a_run_with_nothing_to_do_says_when_it_ran_and_how_it_ended(install):
    before = int(time.time())

    res = install.run()

    assert res.returncode == 0, res.stderr
    report = _report(install)
    assert before <= report["at"] <= int(time.time())
    assert report["status"] == 0
    assert "nothing to update" in report["note"]


def test_an_update_reports_that_it_is_done(install):
    sha = install.push_new_commit()

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert _report(install)["note"] == f"Update to {sha[:7]} done"


def test_a_run_that_failed_reports_its_exit_code_and_why(install):
    install.push_new_commit()

    res = install.run(FAIL_BUILD="1")

    assert res.returncode == 1
    report = _report(install)
    assert report["status"] == 1
    assert report["note"] == "The build failed; the running container keeps serving"


def test_a_run_still_going_has_reported_that_it_began(install):
    install.push_new_commit()
    install.write_jobs(1)
    seen: list[dict] = []

    def look():
        seen.append(_report(install))

    timer = threading.Timer(1.5, look)
    timer.start()
    # A job that never ends: the run waits for it until its limit
    res = install.run(UPDATE_DRAIN_MAX_SEC="3", UPDATE_DRAIN_STALE_SEC="600")
    timer.join()

    assert res.returncode == 0, res.stderr
    assert seen[0]["status"] is None
    assert _report(install)["status"] == 0


def test_a_last_line_with_quotes_is_still_a_report_that_can_be_read(install):
    # The commit's subject never reaches the report, but a path or an error with quotes may
    install.data.mkdir(exist_ok=True)
    (install.data / ".update_failed").write_text('not a "commit" \\ at all\n')

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert isinstance(_report(install)["note"], str)


def test_a_call_that_found_another_update_running_leaves_its_report_alone(install):
    import fcntl

    install.run()
    first = _report(install)
    time.sleep(1.1)
    with open(install.data / ".update_lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        res = install.run()

    assert "Another update is still running" in res.stdout
    assert _report(install) == first


# --- A fetch that fails -------------------------------------------------------------------------


def test_one_failed_fetch_is_logged_and_reported_but_not_alerted(install):
    _break_origin(install)

    with FakeAlerts() as alerts:
        res = install.run(ALERT_WEBHOOK_URL=alerts.url)

    assert res.returncode == 1
    assert "git fetch failed (1 in a row)" in res.stdout
    assert _report(install)["status"] == 1
    assert alerts.texts() == []


def test_a_fetch_that_fails_twice_in_a_row_alerts_once(install):
    _break_origin(install)

    with FakeAlerts() as alerts:
        for _ in range(4):
            install.run(ALERT_WEBHOOK_URL=alerts.url)

    assert len(alerts.texts()) == 1
    assert alerts.texts()[0].startswith(
        "Karaoke Studio: The updater cannot fetch from the repository (2 runs in a row)"
    )


def test_a_fetch_that_works_again_starts_the_count_anew(install):
    _break_origin(install)
    with FakeAlerts() as alerts:
        install.run(ALERT_WEBHOOK_URL=alerts.url)
        install.run(ALERT_WEBHOOK_URL=alerts.url)
        _mend_origin(install)
        res = install.run(ALERT_WEBHOOK_URL=alerts.url)
        assert res.returncode == 0, res.stderr
        _break_origin(install)
        install.run(ALERT_WEBHOOK_URL=alerts.url)
        assert len(alerts.texts()) == 1
        install.run(ALERT_WEBHOOK_URL=alerts.url)

    assert len(alerts.texts()) == 2


# --- A server that stopped reporting ------------------------------------------------------------


def _age_jobs_report(install, seconds: int) -> None:
    then = time.time() - seconds
    os.utime(install.data / ".jobs_active", (then, then))


def test_a_server_that_stopped_reporting_alerts_once_until_it_reports_again(install):
    install.with_container(new="running unhealthy 0", before="running unhealthy 0")
    install.write_jobs(0)
    _age_jobs_report(install, 900)

    with FakeAlerts() as alerts:
        first = install.run(ALERT_WEBHOOK_URL=alerts.url)
        install.run(ALERT_WEBHOOK_URL=alerts.url)
        assert len(alerts.texts()) == 1

        install.write_jobs(0)
        install.run(ALERT_WEBHOOK_URL=alerts.url)
        _age_jobs_report(install, 900)
        install.run(ALERT_WEBHOOK_URL=alerts.url)

    assert first.returncode == 0, first.stderr
    assert "The server has not reported for 15 minutes" in first.stdout
    assert alerts.texts()[0].startswith(
        "Karaoke Studio: The server has not reported for 15 minutes "
        "(its container: running unhealthy 0)"
    )
    assert len(alerts.texts()) == 2


def test_a_server_that_reports_alerts_nobody(install):
    install.with_container(new="running healthy 0")
    install.write_jobs(0)

    with FakeAlerts() as alerts:
        res = install.run(ALERT_WEBHOOK_URL=alerts.url)

    assert res.returncode == 0, res.stderr
    assert alerts.texts() == []


def test_an_install_without_a_container_or_a_report_is_not_called_quiet(install):
    # No container: nothing is deployed here yet, so an old report says nothing
    install.write_jobs(0)
    _age_jobs_report(install, 900)

    with FakeAlerts() as alerts:
        res = install.run(ALERT_WEBHOOK_URL=alerts.url)

    assert res.returncode == 0, res.stderr
    assert alerts.texts() == []


# --- The dead-man's switch ----------------------------------------------------------------------


def test_a_run_that_ended_well_asks_the_heartbeat_address_without_logging_it(install):
    with Heartbeat() as heartbeat:
        res = install.run(UPDATE_HEARTBEAT_URL=heartbeat.url)

    assert res.returncode == 0, res.stderr
    assert heartbeat.asked == ["/ping/secret-id"]
    assert "secret-id" not in res.stdout + res.stderr


def test_a_run_that_failed_does_not_ask_it(install):
    install.push_new_commit()

    with Heartbeat() as heartbeat:
        res = install.run(FAIL_BUILD="1", UPDATE_HEARTBEAT_URL=heartbeat.url)

    assert res.returncode == 1
    assert heartbeat.asked == []


def test_the_heartbeat_address_is_read_from_the_env_file(install):
    with Heartbeat() as heartbeat:
        (install.checkout / ".env").write_text(f"UPDATE_HEARTBEAT_URL={heartbeat.url}\n")
        res = install.run()

    assert res.returncode == 0, res.stderr
    assert len(heartbeat.asked) == 1
