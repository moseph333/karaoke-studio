"""Writes down what is sung in a vocal stem on this server's own CPU, for servers (and songs)
the cloud GPU did not listen to.

A cloud separation sends back a transcript of the new vocals (gpu/modal_app.py runs
backend.workers.transcribe_worker after separating), which the lyric check reads
(lyric_choice, lyric_version). A server without the cloud GPU, a Fast separation, or a song
made before the cloud listened, has none, so nothing checks its lyrics. ensure() runs the
same worker here, on the CPU, with a smaller Whisper model, and keeps what it writes in
transcript_cache exactly as a cloud transcript is kept, so everything that reads one finds it.

    LISTEN_ON_SERVER          small (default) | base | off. The Whisper model the server
                              listens with, or off. Also a Server settings choice.
    LISTEN_ALLOW_DOWNLOAD     download the model on first use (default 1)
    LISTEN_MODEL_DIR          where the models live (default <data dir>/models/whisper)
    LISTEN_TIMEOUT_SEC        stop listening to one song after this long (1800)
    LISTEN_STALL_SEC          ... or after this long without output (600)

It needs faster-whisper, which the ML extras install (backend/requirements-ml.txt, and the
Docker image unless it is built with INSTALL_ML_EXTRAS=0); without it nothing runs. One song
is listened to at a time across the server. A stem that already has a transcript (from the
cloud, or from an earlier listen) is not listened to again, whichever model wrote it, and a
listen that failed is not tried again for the same stem until the server restarts. Every
call is best effort: ensure() never raises for a failure of the worker, only for a cancel.
"""

import json
import logging
import os
import subprocess
import sys
import tempfile
import threading
from collections import deque
from collections.abc import Callable
from pathlib import Path
from typing import Any

from backend import server_settings
from backend.services import alignment_config, transcript_cache
from backend.services.process_watchdog import ProcessWatchdog, quietly, worker_env
from backend.services.separation_presets import package_available
from backend.services.still_going import ticking

logger = logging.getLogger(__name__)

MODELS = ("small", "base")
OFF = "off"
DEFAULT_MODEL = "small"
# One local listen at a time: each uses every core it is given
LISTEN_SEMAPHORE = threading.Semaphore(1)
# Threads the model may use: the CPU's cores, less one for the web server and the rest
CPU_THREADS = max(1, (os.cpu_count() or 2) - 1)

ProgressCallback = Callable[[float | None, str], None]

_failed: set[tuple[str, int, int]] = set()
_failed_lock = threading.Lock()


class ListeningCancelled(RuntimeError):
    pass


def _flag(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() not in ("0", "false", "no", "off")


def _positive(name: str, default: float) -> float:
    try:
        value = float(os.getenv(name, ""))
    except ValueError:
        return default
    return value if value > 0 else default


def chosen_model() -> str:
    """The Whisper model the owner chose (``LISTEN_ON_SERVER``), or ``off``."""
    value = (server_settings.env("LISTEN_ON_SERVER") or "").strip().lower()
    if value in (OFF, "0", "false", "no", "none"):
        return OFF
    return value if value in MODELS else DEFAULT_MODEL


def model_dir() -> Path:
    raw = os.getenv("LISTEN_MODEL_DIR", "").strip()
    if raw:
        return Path(raw)
    from backend.config import DATA_DIR

    return DATA_DIR / "models" / "whisper"


def downloads_allowed() -> bool:
    return _flag("LISTEN_ALLOW_DOWNLOAD", True)


def timeout_seconds() -> float:
    return _positive("LISTEN_TIMEOUT_SEC", 1800.0)


def stall_seconds() -> float:
    return _positive("LISTEN_STALL_SEC", 600.0)


def status() -> tuple[bool, str | None]:
    """Whether this server can listen to a stem now, and why not."""
    if not alignment_config.lyric_check_enabled():
        return False, "The lyric check is off (LYRIC_CHECK=0)"
    if chosen_model() == OFF:
        return False, "Listening on this server is off"
    if not package_available("faster_whisper"):
        return False, "faster-whisper is not installed (it comes with the ML extras)"
    return True, None


def _stem_key(vocals_path: str) -> tuple[str, int, int] | None:
    try:
        stat = Path(vocals_path).stat()
    except OSError:
        return None
    return str(Path(vocals_path).resolve()), stat.st_size, stat.st_mtime_ns


def ensure(
    vocals_path: str,
    progress: ProgressCallback | None = None,
    cancel_event: Any | None = None,
) -> bool:
    """Makes sure there is a transcript of these vocals, listening to them here when there is
    none and this server can. Whether there is one afterwards. Raises ListeningCancelled
    when ``cancel_event`` is set while listening; never raises otherwise."""
    try:
        if transcript_cache.load(vocals_path) is not None:
            return True
        ready, _ = status()
        key = _stem_key(vocals_path)
        if not ready or key is None:
            return False
        with _failed_lock:
            if key in _failed:
                return False
        # Waiting for another song's listening and loading the model say nothing for a
        # while: the last progress is said again meanwhile, so the song's heartbeat moves
        said = _Said(progress)
        with ticking(said.again if progress else None), LISTEN_SEMAPHORE:
            # Another job may have listened to the same stem while this one waited
            if transcript_cache.load(vocals_path) is not None:
                return True
            heard = listen(vocals_path, chosen_model(), said, cancel_event)
        if heard is None or transcript_cache.store(Path(vocals_path).read_bytes(), heard) is None:
            with _failed_lock:
                _failed.add(key)
            return False
        return True
    except ListeningCancelled:
        raise
    except Exception as exc:
        logger.warning(f"Could not listen to {vocals_path}: {exc}", exc_info=True)
        return False


class _Said:
    """The listening's progress callback, which remembers what it last said so that it can
    be said again (still_going). Before the worker's first word that is "no figure yet"."""

    def __init__(self, progress: ProgressCallback | None):
        self.progress = progress
        self.last: tuple[float | None, str] = (None, "")

    def __call__(self, pct: float | None, detail: str) -> None:
        self.last = (pct, detail)
        if self.progress is not None:
            self.progress(pct, detail)

    def again(self) -> None:
        if self.progress is not None:
            self.progress(*self.last)


def _report(progress: ProgressCallback | None, event: dict) -> None:
    if progress is None:
        return
    try:
        done, total = event.get("done"), event.get("total")
        pct = 100.0 * float(done) / float(total) if done is not None and total else None
        progress(None if pct is None else max(0.0, min(100.0, pct)), str(event.get("detail") or ""))
    except Exception:
        pass


def worker_command(vocals_path: str, out: Path, model: str) -> list[str]:
    """The transcribe worker, on the CPU, writing what it hears in these vocals to ``out``."""
    return [
        sys.executable,
        "-u",
        "-m",
        "backend.workers.transcribe_worker",
        "--audio",
        str(Path(vocals_path).resolve()),
        "--out",
        str(out),
        "--model-dir",
        str(model_dir().resolve()),
        "--model",
        model,
        "--allow-download",
        "1" if downloads_allowed() else "0",
        "--device",
        "cpu",
        "--cpu-threads",
        str(CPU_THREADS),
    ]


def listen(
    vocals_path: str,
    model: str,
    progress: ProgressCallback | None = None,
    cancel_event: Any | None = None,
) -> bytes | None:
    """Runs the transcribe worker on the CPU and returns the transcript it wrote (its JSON
    bytes), or None when it failed. Raises ListeningCancelled on cancel."""
    with tempfile.TemporaryDirectory(prefix="karaoke-listen-") as tmp:
        out = Path(tmp) / "transcript.json"
        process = subprocess.Popen(
            worker_command(vocals_path, out, model),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            env=worker_env(),
        )
        watchdog = ProcessWatchdog(
            process, cancel_event, timeout_seconds(), stall_seconds(), label="listening"
        )
        watchdog.start()
        tail: deque[str] = deque(maxlen=15)
        error = None
        try:
            if process.stderr:
                for raw in process.stderr:
                    watchdog.touch()
                    text = raw.strip()
                    try:
                        event = json.loads(text) if text.startswith("{") else None
                    except ValueError:
                        event = None
                    if not isinstance(event, dict):
                        if text:
                            tail.append(text[:400])
                        continue
                    if event.get("event") == "error":
                        error = str(event.get("detail") or "") or None
                    elif event.get("event") == "stage":
                        _report(progress, event)
            process.wait()
        finally:
            watchdog.halt()
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    process.kill()
            if process.stderr:
                quietly(process.stderr.close)
            watchdog.join(timeout=1)

        if (cancel_event is not None and cancel_event.is_set()) or watchdog.reason == "cancelled":
            raise ListeningCancelled("Listening cancelled by user")
        if watchdog.reason in ("timeout", "stalled") or process.returncode != 0:
            detail = error or watchdog.reason or (tail[-1] if tail else "no details")
            logger.warning(f"No transcript of {Path(vocals_path).name}: {detail}")
            return None
        try:
            return out.read_bytes()
        except OSError as exc:
            logger.warning(f"The transcript of {Path(vocals_path).name} was not written: {exc}")
            return None


def forget_failures() -> None:
    """Lets every stem be tried again (tests, and a changed setting)."""
    with _failed_lock:
        _failed.clear()
