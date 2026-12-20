"""scripts/update_when_idle.sh moves to a new commit only once its CI run passed, builds the new
image first, pauses new jobs, waits until the server reports none running (or stops answering,
or the limit passes), and only then recreates the container. It then waits for Docker to call
the new container healthy, and puts the old version back when it is not. Runs the real script
against a throwaway git origin with fake compose and docker commands and a fake GitHub API."""

import json
import os
import shutil
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "update_when_idle.sh"

pytestmark = pytest.mark.skipif(
    shutil.which("bash") is None or shutil.which("git") is None, reason="needs bash and git"
)

SERVICE_IMAGE = "checkout-karaoke-studio"
ROLLBACK_IMAGE = "karaoke-studio-update:previous"

GIT_ENV = {
    "GIT_AUTHOR_NAME": "test",
    "GIT_AUTHOR_EMAIL": "test@example.invalid",
    "GIT_COMMITTER_NAME": "test",
    "GIT_COMMITTER_EMAIL": "test@example.invalid",
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_SYSTEM": os.devnull,
}


def _git(cwd: Path, *args: str) -> str:
    env = {**os.environ, **GIT_ENV}
    return subprocess.run(
        ["git", *args], cwd=cwd, env=env, check=True, capture_output=True, text=True
    ).stdout.strip()


class Install:
    """A checkout like /opt/karaoke-studio, its origin, a data folder, a fake compose and a
    fake docker. Without with_container() compose lists no container, so the script has
    nothing to ask Docker about and nothing to go back to."""

    def __init__(self, root: Path):
        self.origin = root / "origin.git"
        self.checkout = root / "checkout"
        self.upstream = root / "upstream"
        self.data = root / "data"
        self.calls = root / "compose_calls.log"
        self.compose = root / "fake_compose.sh"
        self.docker = root / "fake_docker.sh"
        self.docker_state = root / "docker"
        self.docker_state.mkdir()
        _git(root, "init", "--quiet", "--bare", "-b", "main", str(self.origin))
        _git(root, "clone", "--quiet", str(self.origin), str(self.upstream))
        (self.upstream / "scripts").mkdir()
        shutil.copy(SCRIPT, self.upstream / "scripts" / "update_when_idle.sh")
        (self.upstream / "app.txt").write_text("v1\n")
        _git(self.upstream, "add", ".")
        _git(self.upstream, "commit", "--quiet", "-m", "v1")
        _git(self.upstream, "push", "--quiet", "origin", "HEAD:main")
        _git(root, "clone", "--quiet", str(self.origin), str(self.checkout))
        # Logs each build and up with whether the drain marker existed at that moment; ps
        # lists the service's container, if the test gave it one (after_up: only once up ran)
        self.compose.write_text(
            "#!/usr/bin/env bash\n"
            f'state_dir="{self.docker_state}"\n'
            'if [[ "$1" == ps ]]; then\n'
            '  [[ -f "$state_dir/container" ]] && cat "$state_dir/container"\n'
            "  exit 0\n"
            "fi\n"
            # exec runs the container's tool: --newer-yt-dlp answers from the file "newer",
            # the check exits with the code in "canary_exit"; each call goes to exec.log
            'if [[ "$1" == exec ]]; then\n'
            '  echo "$*" >> "$state_dir/exec.log"\n'
            '  if [[ "$*" == *--newer-yt-dlp* ]]; then\n'
            '    if [[ -f "$state_dir/newer" ]]; then cat "$state_dir/newer"; else echo "current 2026.1.1"; fi\n'
            "    exit 0\n"
            "  fi\n"
            '  echo "PASS youtube search"\n'
            '  exit "$(cat "$state_dir/canary_exit" 2>/dev/null || echo 0)"\n'
            "fi\n"
            f'marker="{self.data}/.update_draining"\n'
            'state=absent; [[ -f "$marker" ]] && state=present\n'
            f'echo "$* marker=$state" >> "{self.calls}"\n'
            '[[ "$1" == build && -n "${FAIL_BUILD:-}" ]] && exit 1\n'
            '[[ "$1" == up && -n "${FAIL_UP:-}" ]] && exit 1\n'
            # A helper that outlives the command, as a credential helper or a builder may
            '[[ "$1" == up && -n "${LINGER:-}" ]] && (sleep 20 >/dev/null 2>&1 &)\n'
            '[[ "$1" == up ]] && touch "$state_dir/upped"\n'
            'if [[ "$1" == up && -f "$state_dir/container_after_up" ]]; then\n'
            '  cp "$state_dir/container_after_up" "$state_dir/container"\n'
            "fi\n"
            "exit 0\n"
        )
        self.compose.chmod(0o755)
        # Answers inspect from files the test wrote: the state of the new container, and of
        # the old one once the kept image got the service's name back
        self.docker.write_text(
            "#!/usr/bin/env bash\n"
            f'state_dir="{self.docker_state}"\n'
            'echo "$*" >> "$state_dir/calls.log"\n'
            'case "$1" in\n'
            "  inspect)\n"
            '    case "$3" in\n'
            "      '{{.Image}}') echo sha256:running ;;\n"
            f"      '{{{{.Config.Image}}}}') echo {SERVICE_IMAGE} ;;\n"
            "      *)\n"
            # What Docker said of the running container before compose up touched it
            '        if [[ -f "$state_dir/state_before" && ! -f "$state_dir/upped" ]]; then\n'
            '          cat "$state_dir/state_before"\n'
            '        elif [[ -f "$state_dir/rolled_back" ]]; then cat "$state_dir/state_old"\n'
            '        else cat "$state_dir/state_new"; fi ;;\n'
            "    esac ;;\n"
            f'  tag) if [[ "$2" == {ROLLBACK_IMAGE} ]]; then touch "$state_dir/rolled_back"; fi ;;\n'
            '  logs) echo "ImportError: cannot import name app" ;;\n'
            "esac\n"
            "exit 0\n"
        )
        self.docker.chmod(0o755)

    def with_container(
        self,
        new: str,
        old: str = "running healthy 0",
        after_up: bool = False,
        before: str = "running healthy 0",
    ):
        """Gives the service a container. new is what Docker says of the updated one
        ("<status> <health> <restarts>"), old of the one that was running, once it is back,
        before of the one that was running, until compose up replaces it."""
        (self.docker_state / "state_before").write_text(before + "\n")
        (self.docker_state / "upped").unlink(missing_ok=True)
        (self.docker_state / ("container_after_up" if after_up else "container")).write_text(
            "c0ffee\n"
        )
        (self.docker_state / "state_new").write_text(new + "\n")
        (self.docker_state / "state_old").write_text(old + "\n")
        (self.docker_state / "rolled_back").unlink(missing_ok=True)

    def with_tool(self, newer: str | None = None, canary_exit: int = 0) -> None:
        """What the container's python -m backend.tools.canary answers: newer is the yt-dlp
        on PyPI when it is newer than the container's 2026.1.1, canary_exit the check's code."""
        newer_file = self.docker_state / "newer"
        if newer:
            newer_file.write_text(f"newer 2026.1.1 {newer}\n")
        else:
            newer_file.unlink(missing_ok=True)
        (self.docker_state / "canary_exit").write_text(f"{canary_exit}\n")

    def exec_calls(self) -> list[str]:
        log = self.docker_state / "exec.log"
        return log.read_text().splitlines() if log.exists() else []

    def checks_run(self) -> int:
        return sum("--newer-yt-dlp" not in call for call in self.exec_calls())

    def docker_calls(self) -> list[str]:
        log = self.docker_state / "calls.log"
        return log.read_text().splitlines() if log.exists() else []

    def push_new_commit(self, content: str = "v2") -> str:
        (self.upstream / "app.txt").write_text(f"{content}\n")
        _git(self.upstream, "commit", "--quiet", "-am", content)
        _git(self.upstream, "push", "--quiet", "origin", "HEAD:main")
        return _git(self.upstream, "rev-parse", "HEAD")

    def tag_origin_head(self, name: str) -> None:
        _git(self.upstream, "tag", name)
        _git(self.upstream, "push", "--quiet", "origin", name)

    def deployed(self) -> str:
        return (self.checkout / "app.txt").read_text().strip()

    def run(self, *args: str, timeout: float = 30, **env: str) -> subprocess.CompletedProcess:
        full_env = {
            **os.environ,
            **GIT_ENV,
            "KARAOKE_DATA_DIR": str(self.data),
            "COMPOSE_CMD": str(self.compose),
            "DOCKER_CMD": str(self.docker),
            "UPDATE_DRAIN_POLL_SEC": "0.1",
            "UPDATE_HEALTH_POLL_SEC": "0.1",
            # The yt-dlp refresh and daily check have tests of their own (with_tool)
            "UPDATE_SELF_HEAL": "0",
            "ALERT_WEBHOOK_URL": "",
            **env,
        }
        return subprocess.run(
            ["bash", str(self.checkout / "scripts" / "update_when_idle.sh"), *args],
            env=full_env,
            capture_output=True,
            text=True,
            timeout=timeout,
        )

    def compose_calls(self) -> list[str]:
        return self.calls.read_text().splitlines() if self.calls.exists() else []

    def write_jobs(self, count: int, show: bool = False, youtube_failing: bool = False) -> None:
        """The server's job report, as update_drain writes it (json.dumps)."""
        self.data.mkdir(exist_ok=True)
        tmp = self.data / ".jobs_active.tmp"
        report = {
            "count": count,
            "kinds": {},
            "show": show,
            "youtube_failing": youtube_failing,
            "updated_at": time.time(),
        }
        tmp.write_text(json.dumps(report))
        os.replace(tmp, self.data / ".jobs_active")


class FakeServer:
    """Rewrites .jobs_active like the server's heartbeat, with a count the test can change."""

    def __init__(self, install: Install, count: int, youtube_failing: bool = False):
        self.install = install
        self.count = count
        self.youtube_failing = youtube_failing
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._beat, daemon=True)

    def _beat(self):
        while not self._stop.is_set():
            self.install.write_jobs(self.count, youtube_failing=self.youtube_failing)
            self._stop.wait(0.2)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *_exc):
        self._stop.set()
        self._thread.join()


@pytest.fixture
def install(tmp_path):
    return Install(tmp_path)


def test_nothing_new_means_no_build_and_no_restart(install):
    res = install.run()

    assert res.returncode == 0, res.stderr
    assert "nothing to update" in res.stdout
    assert install.compose_calls() == []


def test_force_rebuilds_without_a_new_commit(install):
    res = install.run("--force")

    assert res.returncode == 0, res.stderr
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]


def _build_argument(install) -> Path:
    """Makes the fake compose write the YTDLP_REFRESH it was built with to a file."""
    seen = install.data / "ytdlp_refresh"
    build = install.compose.read_text()
    notes = f'[[ "$1" == build ]] && printf \'%s\' "${{YTDLP_REFRESH-unset}}" > "{seen}"\n'
    head, last_line, _ = build.rpartition("exit 0\n")
    install.data.mkdir(exist_ok=True)
    install.compose.write_text(head + notes + last_line)
    return seen


def test_a_build_is_told_the_day_so_the_image_gets_the_newest_yt_dlp(install):
    seen = _build_argument(install)

    res = install.run("--force")

    assert res.returncode == 0, res.stderr
    assert seen.read_text() == time.strftime("%Y-%m-%d")


def test_a_build_keeps_the_yt_dlp_argument_it_was_given(install):
    seen = _build_argument(install)

    res = install.run("--force", YTDLP_REFRESH="pinned")

    assert res.returncode == 0, res.stderr
    assert seen.read_text() == "pinned"


def test_an_unknown_argument_is_refused(install):
    res = install.run("--now")

    assert res.returncode == 2
    assert install.compose_calls() == []


def test_it_builds_before_pausing_jobs_and_restarts_when_idle(install):
    install.push_new_commit()

    with FakeServer(install, count=0):
        res = install.run()

    assert res.returncode == 0, res.stderr
    assert "no jobs are running" in res.stdout
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]
    assert (install.checkout / "app.txt").read_text() == "v2\n"
    assert not (install.data / ".update_draining").exists()


def test_it_waits_for_a_running_job_to_finish(install):
    install.push_new_commit()

    with FakeServer(install, count=1) as server:
        threading.Timer(2.5, lambda: setattr(server, "count", 0)).start()
        started = time.monotonic()
        res = install.run()
        waited = time.monotonic() - started

    assert res.returncode == 0, res.stderr
    assert waited >= 2.0
    assert "no jobs are running" in res.stdout
    assert install.compose_calls()[-1] == "up -d marker=present"


def test_it_restarts_anyway_once_the_limit_passes(install):
    install.push_new_commit()

    with FakeServer(install, count=2):
        res = install.run(UPDATE_DRAIN_MAX_SEC="1")

    assert res.returncode == 0, res.stderr
    assert "the limit" in res.stdout
    assert "2 job(s) will be interrupted" in res.stdout
    assert install.compose_calls()[-1] == "up -d marker=present"


def test_a_server_that_stopped_reporting_does_not_hold_the_update(install):
    install.push_new_commit()
    install.write_jobs(3)
    old = time.time() - 600
    os.utime(install.data / ".jobs_active", (old, old))

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert "has not reported its jobs" in res.stdout
    assert install.compose_calls()[-1] == "up -d marker=present"


def test_a_server_without_the_job_report_is_updated_at_once(install):
    install.push_new_commit()

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert "does not report its jobs" in res.stdout


def test_a_show_that_is_on_leaves_the_update_for_a_later_run(install):
    install.push_new_commit()
    install.write_jobs(1, show=True)

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert "A show is on" in res.stdout
    # Nothing was built, paused or restarted, and the checkout did not move
    assert install.compose_calls() == []
    assert not (install.data / ".update_draining").exists()
    assert (install.checkout / "app.txt").read_text() == "v1\n"

    # The night over, the next run updates
    with FakeServer(install, count=0):
        after = install.run()
    assert after.returncode == 0, after.stderr
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]
    assert (install.checkout / "app.txt").read_text() == "v2\n"


def test_force_updates_during_a_show(install):
    install.push_new_commit()
    install.write_jobs(0, show=True)

    res = install.run("--force", UPDATE_DRAIN_MAX_SEC="0")

    assert res.returncode == 0, res.stderr
    assert "A show is on" not in res.stdout
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]


def test_a_report_the_server_stopped_writing_says_nothing_about_a_show(install):
    install.push_new_commit()
    install.write_jobs(1, show=True)
    old = time.time() - 600
    os.utime(install.data / ".jobs_active", (old, old))

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert "A show is on" not in res.stdout
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]


def test_a_show_that_begins_during_the_build_holds_the_restart_back(install):
    install.push_new_commit()
    # The fake compose's build is when the night begins
    build = install.compose.read_text()
    report = '{"count": 1, "kinds": {"show": 1}, "show": true}'
    begins = f"[[ \"$1\" == build ]] && printf '%s' '{report}' > \"{install.data}/.jobs_active\"\n"
    head, last_line, _ = build.rpartition("exit 0\n")
    install.data.mkdir(exist_ok=True)
    install.compose.write_text(head + begins + last_line)

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert "A show began while the image was built" in res.stdout
    assert install.compose_calls() == ["build marker=absent"]
    assert not (install.data / ".update_draining").exists()

    # The image is built; the run after the night restarts onto it
    install.compose.write_text(build)
    with FakeServer(install, count=0):
        after = install.run()
    assert after.returncode == 0, after.stderr
    assert install.compose_calls()[-1] == "up -d marker=present"
    assert (install.checkout / "app.txt").read_text() == "v2\n"


def test_a_show_that_begins_while_jobs_are_waited_for_is_not_interrupted(install):
    install.push_new_commit()

    with FakeServer(install, count=1) as server:
        # The night begins once the pause is on: the server's next reports say so
        beat = server.install.write_jobs
        begun = threading.Event()
        server.install.write_jobs = lambda count, **_report: beat(count, show=begun.is_set())
        threading.Timer(1.0, begun.set).start()
        res = install.run(UPDATE_DRAIN_MAX_SEC="3")

    assert res.returncode == 0, res.stderr
    assert "A show began while jobs were waited for" in res.stdout
    assert "will be interrupted" not in res.stdout
    # Built and paused, never restarted, and new jobs are let in again
    assert install.compose_calls() == ["build marker=absent"]
    assert not (install.data / ".update_draining").exists()


def test_force_does_not_stop_waiting_for_a_show(install):
    install.push_new_commit()

    with FakeServer(install, count=1) as server:
        beat = server.install.write_jobs
        server.install.write_jobs = lambda count, **_report: beat(count, show=True)
        res = install.run("--force", UPDATE_DRAIN_MAX_SEC="1")

    assert res.returncode == 0, res.stderr
    assert "will be interrupted" in res.stdout
    assert install.compose_calls()[-1] == "up -d marker=present"


def test_a_failed_build_keeps_the_old_container_and_pauses_nothing(install):
    install.push_new_commit()

    res = install.run(FAIL_BUILD="1")

    assert res.returncode != 0
    assert install.compose_calls() == ["build marker=absent"]
    assert not (install.data / ".update_draining").exists()


def test_an_update_whose_build_failed_is_tried_again_by_the_next_call(install):
    sha = install.push_new_commit()
    install.run(FAIL_BUILD="1")
    assert _git(install.checkout, "rev-parse", "HEAD") == sha  # the checkout already moved

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert "nothing to update" not in res.stdout
    assert "trying again" in res.stdout
    assert install.compose_calls() == [
        "build marker=absent",
        "build marker=absent",
        "up -d marker=present",
    ]
    assert (install.data / ".update_deployed").read_text().strip() == sha


def test_an_update_whose_restart_failed_is_tried_again_by_the_next_call(install):
    install.push_new_commit()
    failed = install.run(FAIL_UP="1")
    assert failed.returncode != 0

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert install.compose_calls()[-2:] == ["build marker=absent", "up -d marker=present"]


def test_a_start_compose_refuses_puts_the_old_version_back(install):
    old_sha = _git(install.checkout, "rev-parse", "HEAD")
    new_sha = install.push_new_commit()
    install.with_container(new="running healthy 0")
    # Only the first start is refused: the one that goes back works
    script = install.compose.read_text()
    once = f'"{install.docker_state}/up_refused"'
    install.compose.write_text(
        script.replace(
            '[[ "$1" == up && -n "${FAIL_UP:-}" ]] && exit 1\n',
            f'if [[ "$1" == up && ! -f {once} ]]; then touch {once}; exit 1; fi\n',
        )
    )

    res = install.run()

    assert res.returncode == 1
    assert f"Compose could not start {new_sha[:7]}" in res.stdout
    assert f"Back on {old_sha[:7]}, which is serving again" in res.stdout
    assert install.deployed() == "v1"
    assert f"tag {ROLLBACK_IMAGE} {SERVICE_IMAGE}" in install.docker_calls()
    assert install.compose_calls() == [
        "build marker=absent",
        "up -d marker=present",
        "up -d marker=present",
    ]
    # The container that is running may be the old one: no image is removed
    assert not [call for call in install.docker_calls() if call.startswith("rmi")]
    # Nothing says the commit is at fault, so the next call tries it again
    assert not (install.data / ".update_failed").exists()
    assert not (install.data / ".update_draining").exists()

    again = install.run()
    assert again.returncode == 0, again.stderr
    assert (install.data / ".update_deployed").read_text().strip() == new_sha


def test_a_finished_update_is_not_repeated(install):
    sha = install.push_new_commit()
    install.run()

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert f"Already at {sha[:7]}; nothing to update" in res.stdout
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]


def test_a_retried_build_is_not_checked_against_ci_again(install):
    install.push_new_commit()

    with FakeGitHub(PASSED) as github:
        install.run(FAIL_BUILD="1", **github.env())
        github.replies = [500]
        github.requests.clear()
        res = install.run(**github.env())

    assert res.returncode == 0, res.stderr
    assert github.requests == []
    assert install.compose_calls()[-1] == "up -d marker=present"


def test_an_unreadable_record_of_the_running_commit_falls_back_to_the_checkout(install):
    install.data.mkdir()
    (install.data / ".update_deployed").write_text("not a commit\n")

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert "nothing to update" in res.stdout
    assert install.compose_calls() == []


def test_the_limit_is_read_from_the_env_file(install):
    install.push_new_commit()
    (install.checkout / ".env").write_text('UPDATE_DRAIN_MAX_SEC="1"\n')

    with FakeServer(install, count=1):
        res = install.run()

    assert res.returncode == 0, res.stderr
    assert "waiting up to 1s" in res.stdout


# --- The new container's health and the way back ------------------------------------------------


def test_a_healthy_container_is_recorded_and_the_image_it_replaced_removed(install):
    sha = install.push_new_commit()
    install.with_container(new="running healthy 0")

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert (install.data / ".update_deployed").read_text().strip() == sha
    calls = install.docker_calls()
    assert calls[2] == f"tag sha256:running {ROLLBACK_IMAGE}"  # kept before the build
    assert calls[-1] == f"rmi {ROLLBACK_IMAGE}"
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]


def test_it_waits_for_a_container_that_is_still_starting(install):
    install.push_new_commit()
    install.with_container(new="running starting 0")
    state = install.docker_state / "state_new"
    threading.Timer(1.5, lambda: state.write_text("running healthy 0\n")).start()

    started = time.monotonic()
    res = install.run(UPDATE_HEALTH_WAIT_SEC="20")
    waited = time.monotonic() - started

    assert res.returncode == 0, res.stderr
    assert waited >= 1.0
    assert "done" in res.stdout


def test_a_container_that_does_not_get_healthy_is_replaced_by_the_old_version(install):
    old_sha = _git(install.checkout, "rev-parse", "HEAD")
    new_sha = install.push_new_commit()
    install.with_container(new="running unhealthy 0")

    res = install.run(UPDATE_HEALTH_WAIT_SEC="1")

    assert res.returncode == 1
    assert f"{new_sha[:7]} did not come up" in res.stdout
    assert "health: unhealthy" in res.stdout
    assert "| ImportError: cannot import name app" in res.stdout
    assert f"Back on {old_sha[:7]}, which is serving again" in res.stdout
    # The old files, the old image under the service's name, and one more start
    assert install.deployed() == "v1"
    assert f"tag {ROLLBACK_IMAGE} {SERVICE_IMAGE}" in install.docker_calls()
    assert install.compose_calls() == [
        "build marker=absent",
        "up -d marker=present",
        "up -d marker=present",
    ]
    assert (install.data / ".update_deployed").read_text().strip() == old_sha
    assert (install.data / ".update_failed").read_text().strip() == new_sha
    assert not (install.data / ".update_draining").exists()


def test_a_server_that_was_unhealthy_before_the_update_keeps_the_new_version(install):
    # The old version's own health check failed (it could not read its library, say), and
    # the new one's fails the same way: going back would mend nothing
    new_sha = install.push_new_commit()
    install.with_container(new="running unhealthy 0", before="running unhealthy 0")

    with FakeAlerts() as alerts:
        res = install.run(UPDATE_HEALTH_WAIT_SEC="1", ALERT_WEBHOOK_URL=alerts.url)

    assert res.returncode == 1
    assert "The running container is not healthy as it is" in res.stdout
    assert f"so {new_sha[:7]} stays" in res.stdout
    assert install.deployed() == "v2"
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]
    assert (install.data / ".update_deployed").read_text().strip() == new_sha
    assert not (install.data / ".update_failed").exists()
    assert f"tag {ROLLBACK_IMAGE} {SERVICE_IMAGE}" not in install.docker_calls()
    assert len(alerts.texts()) == 1
    assert "was not healthy before the update" in alerts.texts()[0]


def test_a_new_version_that_keeps_dying_is_put_back_even_after_an_unhealthy_one(install):
    old_sha = _git(install.checkout, "rev-parse", "HEAD")
    new_sha = install.push_new_commit()
    install.with_container(new="restarting starting 4", before="running unhealthy 0")

    res = install.run(UPDATE_HEALTH_WAIT_SEC="600")

    assert res.returncode == 1
    assert install.deployed() == "v1"
    assert (install.data / ".update_deployed").read_text().strip() == old_sha
    assert (install.data / ".update_failed").read_text().strip() == new_sha


def test_a_stopped_container_before_the_update_is_not_taken_for_an_unhealthy_one(install):
    install.push_new_commit()
    install.with_container(new="running unhealthy 0", before="exited unhealthy 0")

    res = install.run(UPDATE_HEALTH_WAIT_SEC="1")

    assert res.returncode == 1
    assert install.deployed() == "v1"


def test_the_image_that_did_not_come_up_is_removed_and_the_kept_one_stays(install):
    install.push_new_commit()
    install.with_container(new="running unhealthy 0")

    install.run(UPDATE_HEALTH_WAIT_SEC="1")

    calls = install.docker_calls()
    assert calls[-1].startswith("inspect")  # the old version's health, asked last
    assert "rmi sha256:running" in calls
    assert f"rmi {ROLLBACK_IMAGE}" not in calls


def test_a_container_that_keeps_restarting_is_not_waited_for(install):
    install.push_new_commit()
    install.with_container(new="restarting starting 4")

    started = time.monotonic()
    res = install.run(UPDATE_HEALTH_WAIT_SEC="600")

    assert time.monotonic() - started < 20
    assert res.returncode == 1
    assert "it stopped and was restarted 4 times" in res.stdout
    assert install.deployed() == "v1"


def test_a_commit_that_did_not_come_up_is_not_tried_again(install):
    new_sha = install.push_new_commit()
    install.with_container(new="running unhealthy 0")
    install.run(UPDATE_HEALTH_WAIT_SEC="1")
    tried = install.compose_calls()

    res = install.run(UPDATE_HEALTH_WAIT_SEC="1")

    assert res.returncode == 0, res.stderr
    assert f"{new_sha[:7]} did not come up when it was last tried" in res.stdout
    assert install.compose_calls() == tried


def test_a_newer_commit_is_tried_after_one_that_did_not_come_up(install):
    install.push_new_commit("v2")
    install.with_container(new="running unhealthy 0")
    install.run(UPDATE_HEALTH_WAIT_SEC="1")
    fix = install.push_new_commit("v3")
    install.with_container(new="running healthy 0")

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert install.deployed() == "v3"
    assert (install.data / ".update_deployed").read_text().strip() == fix
    assert not (install.data / ".update_failed").exists()


def test_force_tries_a_commit_that_did_not_come_up_again(install):
    new_sha = install.push_new_commit()
    install.with_container(new="running unhealthy 0")
    install.run(UPDATE_HEALTH_WAIT_SEC="1")
    install.with_container(new="running healthy 0")

    res = install.run("--force")

    assert res.returncode == 0, res.stderr
    assert (install.data / ".update_deployed").read_text().strip() == new_sha
    assert not (install.data / ".update_failed").exists()


def test_the_old_version_not_coming_up_either_is_reported(install):
    install.push_new_commit()
    install.with_container(new="running unhealthy 0", old="exited starting 0")

    res = install.run(UPDATE_HEALTH_WAIT_SEC="1")

    assert res.returncode == 1
    assert "The old version did not come up either" in res.stdout
    assert "it is exited" in res.stdout


def test_without_a_container_before_the_update_there_is_nothing_to_go_back_to(install):
    new_sha = install.push_new_commit()
    install.with_container(new="running unhealthy 0", after_up=True)

    res = install.run(UPDATE_HEALTH_WAIT_SEC="1")

    assert res.returncode == 1
    assert "no earlier image to go back to" in res.stdout
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]
    assert install.deployed() == "v2"
    # It is what runs, such as it is: the next call does not build it again
    assert (install.data / ".update_deployed").read_text().strip() == new_sha
    assert not (install.data / ".update_failed").exists()


def test_a_container_without_a_health_check_counts_once_it_stays_up(install):
    sha = install.push_new_commit()
    install.with_container(new="running none 0")

    res = install.run(UPDATE_HEALTH_WAIT_SEC="1")

    assert res.returncode == 0, res.stderr
    assert (install.data / ".update_deployed").read_text().strip() == sha


def test_the_health_check_can_be_switched_off(install):
    sha = install.push_new_commit()
    install.with_container(new="running unhealthy 0")
    (install.checkout / ".env").write_text("UPDATE_HEALTH_WAIT_SEC=0\n")

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert (install.data / ".update_deployed").read_text().strip() == sha
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]


@pytest.mark.skipif(shutil.which("flock") is None, reason="needs flock")
def test_a_second_call_leaves_a_running_update_alone(install):
    install.push_new_commit()

    with FakeServer(install, count=1) as server:
        first: list[subprocess.CompletedProcess] = []
        thread = threading.Thread(target=lambda: first.append(install.run()))
        thread.start()
        deadline = time.monotonic() + 20
        while not (install.data / ".update_draining").exists() and time.monotonic() < deadline:
            time.sleep(0.05)
        second = install.run()
        calls_while_waiting = install.compose_calls()
        server.count = 0
        thread.join()

    assert second.returncode == 0, second.stderr
    assert "Another update is still running" in second.stdout
    assert calls_while_waiting == ["build marker=absent"]
    assert first[0].returncode == 0, first[0].stderr
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]


@pytest.mark.skipif(shutil.which("flock") is None, reason="needs flock")
def test_a_helper_compose_leaves_running_does_not_keep_the_lock(install):
    install.push_new_commit("v2")
    first = install.run(LINGER="1")
    assert first.returncode == 0, first.stderr
    install.push_new_commit("v3")

    res = install.run()

    assert res.returncode == 0, res.stderr
    assert "Another update is still running" not in res.stdout
    assert install.deployed() == "v3"


# --- The CI check -----------------------------------------------------------------------------


def _run_reply(status: str | None, conclusion: str | None = None, compact: bool = False) -> str:
    """GitHub's reply to "list this workflow's runs for a commit", with the keys in its order.
    status None is a commit without a run."""
    runs = []
    if status is not None:
        runs.append(
            {
                "id": 1,
                "name": "CI",
                "head_branch": "main",
                # A commit subject that looks like the fields the script reads
                "display_title": 'fix: report "status": "completed" and "conclusion": "success"',
                "event": "push",
                "status": status,
                "conclusion": conclusion,
                "workflow_id": 7,
                "pull_requests": [],
                "actor": {"login": "someone", "type": "User"},
                "head_commit": {"id": "abc", "message": "v2"},
                "repository": {"name": "app", "private": False},
            }
        )
    body = {"total_count": len(runs), "workflow_runs": runs}
    return json.dumps(body) if compact else json.dumps(body, indent=2)


PASSED = _run_reply("completed", "success")
FAILED = _run_reply("completed", "failure")
RUNNING = _run_reply("in_progress")
QUEUED = _run_reply("queued")
NO_RUN = _run_reply(None)


class FakeGitHub:
    """Answers the Actions API with the given replies in turn (the last one repeats). A reply
    is a JSON body (200) or an HTTP status code."""

    def __init__(self, *replies: str | int):
        self.replies = list(replies)
        self.requests: list[str] = []
        self.auth: list[str | None] = []
        self.on_request = None
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                fake.requests.append(self.path)
                fake.auth.append(self.headers.get("Authorization"))
                if fake.on_request:
                    fake.on_request(len(fake.requests))
                reply = fake.replies.pop(0) if len(fake.replies) > 1 else fake.replies[0]
                code, body = (reply, "{}") if isinstance(reply, int) else (200, reply)
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(body.encode())

            def log_message(self, *_args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        self._thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def env(self, **extra: str) -> dict[str, str]:
        return {
            "UPDATE_CI_API_URL": self.url,
            "UPDATE_CI_REPO": "acme/app",
            "UPDATE_CI_POLL_SEC": "0.1",
            **extra,
        }

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *_exc):
        self.server.shutdown()
        self.server.server_close()
        self._thread.join()


def test_a_commit_whose_ci_passed_is_deployed(install):
    sha = install.push_new_commit()

    with FakeGitHub(PASSED) as github:
        res = install.run(**github.env())

    assert res.returncode == 0, res.stderr
    assert f"CI passed for {sha[:7]}" in res.stdout
    assert install.deployed() == "v2"
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]
    assert github.requests == [
        f"/repos/acme/app/actions/workflows/ci.yml/runs?head_sha={sha}&per_page=1"
    ]
    assert github.auth == [None]


def test_a_commit_whose_ci_failed_is_not_deployed(install):
    sha = install.push_new_commit()

    with FakeGitHub(FAILED) as github:
        res = install.run(**github.env())

    assert res.returncode == 0, res.stderr
    assert f"CI did not pass for {sha[:7]} (failure)" in res.stdout
    assert "UPDATE_REQUIRE_CI=0" in res.stdout
    assert install.deployed() == "v1"
    assert install.compose_calls() == []
    assert not (install.data / ".update_draining").exists()


@pytest.mark.parametrize("conclusion", ["cancelled", "timed_out", "skipped", "action_required"])
def test_only_a_successful_run_counts_as_passed(install, conclusion):
    install.push_new_commit()

    with FakeGitHub(_run_reply("completed", conclusion)) as github:
        res = install.run(**github.env())

    assert f"({conclusion})" in res.stdout
    assert install.deployed() == "v1"


def test_it_waits_for_a_run_that_is_still_going(install):
    install.push_new_commit()

    with FakeGitHub(QUEUED, RUNNING, RUNNING, PASSED) as github:
        res = install.run(**github.env())

    assert res.returncode == 0, res.stderr
    assert len(github.requests) == 4
    assert install.deployed() == "v2"


def test_a_run_still_going_at_the_limit_leaves_the_update_for_the_next_call(install):
    sha = install.push_new_commit()

    with FakeGitHub(RUNNING) as github:
        held = install.run(**github.env(UPDATE_CI_WAIT_SEC="1"))
        assert held.returncode == 0, held.stderr
        assert f"CI is still running for {sha[:7]}" in held.stdout
        assert install.deployed() == "v1"
        assert install.compose_calls() == []

        github.replies = [PASSED]
        res = install.run(**github.env())

    assert res.returncode == 0, res.stderr
    assert install.deployed() == "v2"


def test_the_first_reply_in_a_compact_body_is_read_too(install):
    install.push_new_commit()

    with FakeGitHub(_run_reply("completed", "failure", compact=True)) as github:
        res = install.run(**github.env())

    assert "(failure)" in res.stdout
    assert install.deployed() == "v1"


@pytest.mark.parametrize("code", [403, 404, 500])
def test_an_api_that_gives_no_result_does_not_hold_the_update(install, code):
    install.push_new_commit()

    with FakeGitHub(code) as github:
        res = install.run(**github.env())

    assert res.returncode == 0, res.stderr
    assert f"answered HTTP {code}" in res.stdout
    assert "updating without it" in res.stdout
    assert install.deployed() == "v2"


def test_an_api_that_cannot_be_reached_does_not_hold_the_update(install):
    install.push_new_commit()
    with FakeGitHub(PASSED) as github:
        env = github.env()  # the port is closed again once the block ends

    res = install.run(**env)

    assert res.returncode == 0, res.stderr
    assert "did not answer" in res.stdout
    assert install.deployed() == "v2"


@pytest.mark.parametrize("unreadable", [500, 403, NO_RUN])
def test_a_commit_seen_failing_is_not_deployed_when_a_later_call_reads_no_result(
    install, unreadable
):
    sha = install.push_new_commit()

    with FakeGitHub(FAILED) as github:
        install.run(**github.env())
        assert install.deployed() == "v1"

        github.replies = [unreadable]
        res = install.run(**github.env(UPDATE_CI_WAIT_SEC="1"))

    assert res.returncode == 0, res.stderr
    assert "an earlier call saw" in res.stdout
    assert sha[:7] in res.stdout
    assert install.deployed() == "v1"
    assert install.compose_calls() == []


def test_a_commit_seen_failing_is_not_deployed_when_the_api_is_down_later(install):
    install.push_new_commit()
    with FakeGitHub(FAILED) as github:
        env = github.env()
        install.run(**env)

    res = install.run(**env)  # the port is closed now

    assert res.returncode == 0, res.stderr
    assert "did not answer" in res.stdout
    assert install.deployed() == "v1"
    assert install.compose_calls() == []


def test_a_run_left_going_is_not_deployed_when_a_later_call_reads_no_result(install):
    install.push_new_commit()

    with FakeGitHub(RUNNING) as github:
        install.run(**github.env(UPDATE_CI_WAIT_SEC="1"))
        github.replies = [500]
        res = install.run(**github.env())
        assert install.deployed() == "v1"
        assert install.compose_calls() == []

        github.replies = [PASSED]
        res = install.run(**github.env())

    assert res.returncode == 0, res.stderr
    assert install.deployed() == "v2"
    assert not (install.data / ".update_ci_hold").exists()


def test_a_fix_pushed_after_a_failed_commit_is_judged_on_its_own(install):
    install.push_new_commit()

    with FakeGitHub(FAILED) as github:
        install.run(**github.env())
        install.push_new_commit("v3")
        github.replies = [500]
        res = install.run(**github.env())

    assert res.returncode == 0, res.stderr
    assert "updating without it" in res.stdout
    assert install.deployed() == "v3"


def test_the_check_switched_off_deploys_a_commit_seen_failing(install):
    install.push_new_commit()

    with FakeGitHub(FAILED) as github:
        install.run(**github.env())
        res = install.run(**github.env(UPDATE_REQUIRE_CI="0"))

    assert res.returncode == 0, res.stderr
    assert install.deployed() == "v2"


def test_a_lost_connection_while_a_run_is_going_keeps_waiting(install):
    install.push_new_commit()

    with FakeGitHub(RUNNING, 500) as github:
        res = install.run(**github.env(UPDATE_CI_WAIT_SEC="1"))

    assert res.returncode == 0, res.stderr
    assert "CI is still running" in res.stdout
    assert install.deployed() == "v1"


def test_a_commit_without_a_ci_run_is_deployed_and_says_so(install):
    sha = install.push_new_commit()

    with FakeGitHub(NO_RUN) as github:
        res = install.run(**github.env(UPDATE_CI_WAIT_SEC="1"))

    assert res.returncode == 0, res.stderr
    assert f"No CI run exists for {sha[:7]}" in res.stdout
    assert len(github.requests) > 1  # it gave the run a moment to appear
    assert install.deployed() == "v2"


def test_a_run_that_appears_a_moment_after_the_push_is_followed(install):
    install.push_new_commit()

    with FakeGitHub(NO_RUN, QUEUED, FAILED) as github:
        res = install.run(**github.env())

    assert "CI did not pass" in res.stdout
    assert install.deployed() == "v1"


def test_the_check_can_be_switched_off(install):
    install.push_new_commit()

    with FakeGitHub(FAILED) as github:
        res = install.run(**github.env(UPDATE_REQUIRE_CI="0"))

    assert res.returncode == 0, res.stderr
    assert github.requests == []
    assert install.deployed() == "v2"


def test_the_switch_and_the_token_are_read_from_the_env_file(install):
    install.push_new_commit()
    (install.checkout / ".env").write_text("UPDATE_CI_TOKEN=ghp_example\n")

    with FakeGitHub(PASSED) as github:
        res = install.run(**github.env())
        assert res.returncode == 0, res.stderr
        assert github.auth == ["Bearer ghp_example"]

        install.push_new_commit("v3")
        (install.checkout / ".env").write_text("UPDATE_REQUIRE_CI=0\n")
        github.requests.clear()
        res = install.run(**github.env())

    assert res.returncode == 0, res.stderr
    assert github.requests == []
    assert install.deployed() == "v3"


def test_a_forced_rebuild_of_the_running_commit_is_not_checked(install):
    with FakeGitHub(FAILED) as github:
        res = install.run("--force", **github.env())

    assert res.returncode == 0, res.stderr
    assert github.requests == []
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]


def test_force_does_not_skip_the_check_for_a_new_commit(install):
    install.push_new_commit()

    with FakeGitHub(FAILED) as github:
        res = install.run("--force", **github.env())

    assert res.returncode == 0, res.stderr
    assert install.deployed() == "v1"
    assert install.compose_calls() == []


def test_it_deploys_the_commit_it_checked_even_if_the_branch_moved_meanwhile(install):
    checked = install.push_new_commit()

    with FakeGitHub(RUNNING, PASSED) as github:
        # Another commit lands while CI for the first is still going
        github.on_request = lambda n: install.push_new_commit("v3") if n == 1 else None
        res = install.run(**github.env())

    assert res.returncode == 0, res.stderr
    assert install.deployed() == "v2"
    assert _git(install.checkout, "rev-parse", "HEAD") == checked
    assert all(checked in path for path in github.requests)


def test_a_release_tag_arrives_with_the_commit_even_when_it_was_made_during_the_wait(install):
    install.push_new_commit()

    with FakeGitHub(RUNNING, PASSED) as github:
        github.on_request = lambda n: install.tag_origin_head("v9.9.9") if n == 1 else None
        res = install.run(**github.env())

    assert res.returncode == 0, res.stderr
    assert _git(install.checkout, "describe", "--tags", "--always") == "v9.9.9"


def test_the_repository_is_read_from_a_github_origin(install):
    sha = install.push_new_commit()
    # The checkout names GitHub as its origin; git fetches from the local one behind it
    for url in ("https://github.com/acme/app.git", "git@github.com:acme/app"):
        _git(install.checkout, "config", f"url.{install.origin}.insteadOf", url)
        _git(install.checkout, "config", "remote.origin.url", url)
        with FakeGitHub(FAILED) as github:
            env = github.env()
            del env["UPDATE_CI_REPO"]
            res = install.run(**env)
        assert res.returncode == 0, res.stderr
        assert github.requests[0].startswith(
            f"/repos/acme/app/actions/workflows/ci.yml/runs?head_sha={sha}"
        )


def test_an_origin_that_is_not_on_github_is_updated_without_a_check(install):
    install.push_new_commit()

    with FakeGitHub(FAILED) as github:
        env = github.env()
        del env["UPDATE_CI_REPO"]
        res = install.run(**env)

    assert res.returncode == 0, res.stderr
    assert "origin is not a GitHub repository" in res.stdout
    assert github.requests == []
    assert install.deployed() == "v2"


# The yt-dlp refresh between commits, the daily check and the alerts (UPDATE_SELF_HEAL)

HEAL = {"UPDATE_SELF_HEAL": "1", "UPDATE_HEALTH_WAIT_SEC": "1"}


class FakeAlerts:
    """Takes the alerts the script posts, as an ntfy topic would."""

    def __init__(self):
        self.posts: list[tuple[str | None, str]] = []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                length = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(length).decode()
                fake.posts.append((self.headers.get("Content-Type"), body))
                self.send_response(200)
                self.end_headers()

            def log_message(self, *_args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/karaoke-topic"
        self._thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def texts(self) -> list[str]:
        return [body for _type, body in self.posts]

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *_exc):
        self.server.shutdown()
        self.server.server_close()
        self._thread.join()


def _today(install) -> None:
    install.data.mkdir(exist_ok=True)
    (install.data / ".daily_check_day").write_text(time.strftime("%Y-%m-%d") + "\n")


def test_with_nothing_new_the_day_s_check_runs_once(install):
    install.with_tool()

    first = install.run(**HEAL)
    second = install.run(**HEAL)

    assert first.returncode == 0, first.stderr
    assert second.returncode == 0, second.stderr
    assert "nothing to update" in first.stdout and "nothing to update" in second.stdout
    assert "The check passed" in first.stdout
    assert "    | PASS youtube search" in first.stdout
    assert install.checks_run() == 1
    assert install.compose_calls() == []
    day = (install.data / ".daily_check_day").read_text().strip()
    assert day == time.strftime("%Y-%m-%d")


def test_a_newer_yt_dlp_rebuilds_the_running_commit(install):
    seen = _build_argument(install)
    install.with_container(new="running healthy 0")
    install.with_tool(newer="2026.12.10")

    res = install.run(**HEAL)

    assert res.returncode == 0, res.stderr
    assert "Refreshing yt-dlp on" in res.stdout
    assert "yt-dlp 2026.12.10 is out (the server runs 2026.1.1)" in res.stdout
    assert "yt-dlp refreshed on" in res.stdout
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]
    assert install.deployed() == "v1"
    # A build argument the day's earlier build did not use, so the layer is built again
    assert seen.read_text().startswith(time.strftime("%Y-%m-%d") + "-")
    when, version = (install.data / ".ytdlp_refresh_tried").read_text().split()
    assert version == "2026.12.10" and abs(int(when) - time.time()) < 60
    # The check runs on the new container
    assert install.checks_run() == 1


def test_youtube_failing_on_the_server_looks_for_a_newer_yt_dlp_the_same_day(install):
    _today(install)
    install.with_tool(newer="2026.12.10")
    with FakeServer(install, 0, youtube_failing=True):
        res = install.run(**HEAL)

    assert res.returncode == 0, res.stderr
    assert "and YouTube is failing on the server" in res.stdout
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]


def test_a_failed_check_looks_for_a_newer_yt_dlp_the_same_day(install):
    _today(install)
    install.with_tool(newer="2026.12.10")
    (install.data / "canary.json").write_text('{"ok": false, "steps": []}')

    res = install.run(**HEAL)

    assert res.returncode == 0, res.stderr
    assert "and the last YouTube check failed" in res.stdout
    assert install.compose_calls()[0] == "build marker=absent"


def test_a_healthy_server_that_was_checked_today_asks_nothing(install):
    _today(install)
    install.with_tool(newer="2026.12.10")
    install.write_jobs(0)

    res = install.run(**HEAL)

    assert res.returncode == 0, res.stderr
    assert "nothing to update" in res.stdout
    assert install.exec_calls() == []
    assert install.compose_calls() == []


def test_trouble_with_no_newer_yt_dlp_is_said_and_nothing_is_built(install):
    _today(install)
    install.with_tool()
    install.write_jobs(0, youtube_failing=True)

    res = install.run(**HEAL)

    assert res.returncode == 0, res.stderr
    assert "YouTube is failing on the server, and there is no newer yt-dlp yet" in res.stdout
    assert install.compose_calls() == []


def test_a_refresh_to_the_same_yt_dlp_waits_before_it_is_tried_again(install):
    _today(install)
    install.with_tool(newer="2026.12.10")
    install.write_jobs(0, youtube_failing=True)
    tried = install.data / ".ytdlp_refresh_tried"
    tried.write_text(f"{int(time.time()) - 60} 2026.12.10\n")

    held = install.run(**HEAL)
    assert held.returncode == 0, held.stderr
    assert "not yet again" in held.stdout
    assert install.compose_calls() == []

    with FakeServer(install, 0, youtube_failing=True):
        gap_over = install.run(**HEAL, UPDATE_REFRESH_GAP_SEC="30")
    assert gap_over.returncode == 0, gap_over.stderr
    assert install.compose_calls() == ["build marker=absent", "up -d marker=present"]


def test_a_newer_yt_dlp_than_the_last_try_is_tried_at_once(install):
    _today(install)
    install.with_tool(newer="2026.12.12")
    install.write_jobs(0, youtube_failing=True)
    (install.data / ".ytdlp_refresh_tried").write_text(f"{int(time.time())} 2026.12.10\n")

    with FakeServer(install, 0, youtube_failing=True):
        res = install.run(**HEAL)

    assert res.returncode == 0, res.stderr
    assert install.compose_calls()[0] == "build marker=absent"


def test_a_pinned_yt_dlp_is_not_refreshed(install):
    install.with_tool(newer="2026.12.10")

    res = install.run(**HEAL, YTDLP_REFRESH="pinned")

    assert res.returncode == 0, res.stderr
    assert "YTDLP_REFRESH is set, so yt-dlp is kept" in res.stdout
    assert install.compose_calls() == []
    assert install.checks_run() == 1


def test_a_refresh_waits_for_a_show_to_end(install):
    install.with_tool(newer="2026.12.10")
    install.write_jobs(0, show=True)

    res = install.run(**HEAL)

    assert res.returncode == 0, res.stderr
    assert "A show is on" in res.stdout
    assert install.compose_calls() == []
    assert not (install.data / ".ytdlp_refresh_tried").exists()


def test_a_refresh_that_does_not_come_up_goes_back_without_blaming_the_commit(install):
    sha = _git(install.checkout, "rev-parse", "HEAD")
    install.with_container(new="running unhealthy 0")
    install.with_tool(newer="2026.12.10")

    res = install.run(**HEAL)

    assert res.returncode == 1
    assert f"Back on {sha[:7]}, which is serving again" in res.stdout
    assert not (install.data / ".update_failed").exists()
    assert (install.data / ".ytdlp_refresh_tried").exists()


def test_the_check_runs_after_an_update(install):
    _today(install)
    install.with_tool()
    install.push_new_commit()

    res = install.run(**HEAL)

    assert res.returncode == 0, res.stderr
    assert "Update to" in res.stdout
    assert install.checks_run() == 1


def test_a_check_that_fails_is_said_and_does_not_fail_the_run(install):
    install.with_tool(canary_exit=1)

    res = install.run(**HEAL)

    assert res.returncode == 0, res.stderr
    assert "The check failed" in res.stdout


def test_self_heal_switched_off_asks_the_container_nothing(install):
    install.with_tool(newer="2026.12.10")
    install.write_jobs(0, youtube_failing=True)

    res = install.run(UPDATE_SELF_HEAL="0")

    assert res.returncode == 0, res.stderr
    assert install.exec_calls() == []
    assert install.compose_calls() == []


def test_a_failed_build_sends_an_alert_without_logging_the_address(install):
    install.push_new_commit()

    with FakeAlerts() as alerts:
        res = install.run(FAIL_BUILD="1", ALERT_WEBHOOK_URL=alerts.url)

    assert res.returncode == 1
    assert len(alerts.posts) == 1
    content_type, text = alerts.posts[0]
    assert content_type.startswith("text/plain")
    assert text.startswith("Karaoke Studio: The update to ")
    assert "did not build" in text
    assert alerts.url not in res.stdout + res.stderr


def test_an_update_that_does_not_come_up_sends_an_alert(install):
    old_sha = _git(install.checkout, "rev-parse", "HEAD")
    new_sha = install.push_new_commit()
    install.with_container(new="running unhealthy 0")

    with FakeAlerts() as alerts:
        res = install.run(UPDATE_HEALTH_WAIT_SEC="1", ALERT_WEBHOOK_URL=alerts.url)

    assert res.returncode == 1
    assert len(alerts.texts()) == 1
    text = alerts.texts()[0]
    assert text.startswith(f"Karaoke Studio: The update to {new_sha[:7]} did not come up (")
    assert text.endswith(f"); back on {old_sha[:7]}.")


def test_the_old_version_not_coming_back_sends_an_alert(install):
    install.push_new_commit()
    install.with_container(new="running unhealthy 0", old="running unhealthy 0")

    with FakeAlerts() as alerts:
        res = install.run(UPDATE_HEALTH_WAIT_SEC="1", ALERT_WEBHOOK_URL=alerts.url)

    assert res.returncode != 0
    assert any("The server is down" in text for text in alerts.texts())


def test_the_alert_address_is_read_from_the_env_file(install):
    install.push_new_commit()
    with FakeAlerts() as alerts:
        (install.checkout / ".env").write_text(f"ALERT_WEBHOOK_URL={alerts.url}\n")
        env = {key: value for key, value in os.environ.items() if key != "ALERT_WEBHOOK_URL"}
        full = {
            **env,
            **GIT_ENV,
            "KARAOKE_DATA_DIR": str(install.data),
            "COMPOSE_CMD": str(install.compose),
            "DOCKER_CMD": str(install.docker),
            "UPDATE_SELF_HEAL": "0",
            "FAIL_BUILD": "1",
        }
        res = subprocess.run(
            ["bash", str(install.checkout / "scripts" / "update_when_idle.sh")],
            env=full,
            capture_output=True,
            text=True,
            timeout=30,
        )

    assert res.returncode == 1
    assert len(alerts.posts) == 1


def test_an_alert_that_cannot_be_sent_changes_nothing_else(install):
    install.push_new_commit()

    res = install.run(ALERT_WEBHOOK_URL="http://127.0.0.1:9/nobody")

    assert res.returncode == 0, res.stderr
    assert install.deployed() == "v2"
