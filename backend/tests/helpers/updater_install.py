"""A stand-in for a server's install, for the tests of scripts/update_when_idle.sh: a
checkout with its origin, a data folder, fake compose and docker commands, and fakes of what
the script talks to (the server's job report, GitHub's Actions API, an alert address). The
tests run the real script against them."""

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

NEEDS_BASH_AND_GIT = pytest.mark.skipif(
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


def git(cwd: Path, *args: str) -> str:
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
        git(root, "init", "--quiet", "--bare", "-b", "main", str(self.origin))
        git(root, "clone", "--quiet", str(self.origin), str(self.upstream))
        (self.upstream / "scripts").mkdir()
        shutil.copy(SCRIPT, self.upstream / "scripts" / "update_when_idle.sh")
        (self.upstream / "app.txt").write_text("v1\n")
        git(self.upstream, "add", ".")
        git(self.upstream, "commit", "--quiet", "-m", "v1")
        git(self.upstream, "push", "--quiet", "origin", "HEAD:main")
        git(root, "clone", "--quiet", str(self.origin), str(self.checkout))
        # Logs each build and up with whether the drain marker existed at that moment; ps
        # lists the service's container, if the test gave it one (after_up: only once up ran)
        self.compose.write_text(
            "#!/usr/bin/env bash\n"
            f'state_dir="{self.docker_state}"\n'
            'if [[ "$1" == ps ]]; then\n'
            '  [[ -f "$state_dir/container" ]] && cat "$state_dir/container"\n'
            "  exit 0\n"
            "fi\n"
            # exec runs the container's tool: --newer-yt-dlp answers from the file "newer"
            # (with --nightly: "nightly"), the check exits with the code in "canary_exit";
            # each call goes to exec.log
            'if [[ "$1" == exec ]]; then\n'
            '  echo "$*" >> "$state_dir/exec.log"\n'
            '  if [[ "$*" == *--newer-yt-dlp* ]]; then\n'
            "    answer=newer\n"
            '    [[ "$*" == *--nightly* ]] && answer=nightly\n'
            '    if [[ -f "$state_dir/$answer" ]]; then cat "$state_dir/$answer"\n'
            '    elif [[ -f "$state_dir/current" ]]; then cat "$state_dir/current"\n'
            '    else echo "current 2026.1.1 2026.1.1"; fi\n'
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
            # Removing build cache frees what the test said it would (with_disk)
            "  builder)\n"
            '    if [[ "$*" == *--all* && -f "$state_dir/free_after_all" ]]; then\n'
            '      cp "$state_dir/free_after_all" "$state_dir/free_mb"\n'
            '    elif [[ "$*" != *--all* && -f "$state_dir/free_after_prune" ]]; then\n'
            '      cp "$state_dir/free_after_prune" "$state_dir/free_mb"\n'
            "    fi ;;\n"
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

    def with_disk(self, free_mb: int, after_prune: int | None = None, after_all: int | None = None):
        """Gives the script a df that says free_mb is free, then after_prune once Docker's
        unused build cache was removed and after_all once all of it was. Returns the
        settings to run the script with."""
        (self.docker_state / "free_mb").write_text(f"{free_mb}\n")
        if after_prune is not None:
            (self.docker_state / "free_after_prune").write_text(f"{after_prune}\n")
        if after_all is not None:
            (self.docker_state / "free_after_all").write_text(f"{after_all}\n")
        df = self.docker_state.parent / "fake_df.sh"
        df.write_text(
            "#!/usr/bin/env bash\n"
            f'state_dir="{self.docker_state}"\n'
            'echo "$*" >> "$state_dir/df.log"\n'
            'echo "Filesystem 1048576-blocks Used Available Capacity Mounted on"\n'
            'echo "/dev/sda1 40000 1 $(cat "$state_dir/free_mb") 1% /"\n'
        )
        df.chmod(0o755)
        return {"UPDATE_DF_CMD": str(df), "UPDATE_BUILD_MIN_FREE_MB": "6144"}

    def with_tool(
        self,
        newer: str | None = None,
        canary_exit: int = 0,
        nightly: str | None = None,
        installed: str = "2026.1.1",
        release: str | None = None,
    ) -> None:
        """What the container's python -m backend.tools.canary answers: newer is the yt-dlp
        release on PyPI when it is newer than the container's (installed), nightly its
        newest nightly build when that is, canary_exit the check's code, release the
        newest release when it is no newer than the installed yt-dlp."""
        for name, version in (("newer", newer), ("nightly", nightly)):
            answer = self.docker_state / name
            if version:
                answer.write_text(f"newer {installed} {version}\n")
            else:
                answer.unlink(missing_ok=True)
        (self.docker_state / "current").write_text(f"current {installed} {release or installed}\n")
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
        git(self.upstream, "commit", "--quiet", "-am", content)
        git(self.upstream, "push", "--quiet", "origin", "HEAD:main")
        return git(self.upstream, "rev-parse", "HEAD")

    def tag_origin_head(self, name: str) -> None:
        git(self.upstream, "tag", name)
        git(self.upstream, "push", "--quiet", "origin", name)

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
            # The free space of the computer the tests run on is not theirs to depend on;
            # the tests of the check give the script a df of their own (with_disk)
            "UPDATE_BUILD_MIN_FREE_MB": "0",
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


def run_reply(status: str | None, conclusion: str | None = None, compact: bool = False) -> str:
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


PASSED = run_reply("completed", "success")
FAILED = run_reply("completed", "failure")
RUNNING = run_reply("in_progress")
QUEUED = run_reply("queued")
NO_RUN = run_reply(None)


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
