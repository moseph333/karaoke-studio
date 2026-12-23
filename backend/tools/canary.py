"""Checks that the outside services songs are made from still answer this server.

    python -m backend.tools.canary                 # the check; exit 0 passed, 1 failed
    python -m backend.tools.canary --no-alert      # the same, without telling the owner
    python -m backend.tools.canary --newer-yt-dlp  # "newer <installed> <latest>" or "current <installed> <latest>"
    python -m backend.tools.canary --newer-yt-dlp --nightly   # the same, counting nightly builds

YouTube changes under yt-dlp every few weeks, and the first person to find out used to be a
friend whose song failed. This does what making a song does, on a small scale, from the
server's own address (YouTube treats a data centre's address, such as a CI runner's,
differently from a home server's, so a check from anywhere else proves little):

1. ``search``: a YouTube search lists videos (``TrackDownloader.search_tracks_or_raise``).
2. ``download``: the audio of a short, long-lived video downloads through the same client
   profiles a song uses (``TrackDownloader.extract_info_and_download``), into a temporary
   folder that is removed afterwards. ``CANARY_VIDEO`` picks another video (an id or a link).
3. ``lyrics``: the lyric lookup finds a well-known song's lines (``LyricsService``).

The result is written to ``<data dir>/canary.json`` (``ok``, ``checked_at``, ``yt_dlp``, each
step's ``ok``, ``seconds`` and ``detail``, and whether the owner was ``alerted``), which
``scripts/update_when_idle.sh`` reads: a failed check makes it look for a newer yt-dlp on
every run until one passes.

With ``ALERT_WEBHOOK_URL`` set (``services/alerts.py``), a failed check sends one line, and
nothing more while it keeps failing with the same yt-dlp; a check that still fails after
yt-dlp changed says so, and the first check that passes after an alert says so too.

``--newer-yt-dlp`` asks PyPI for the newest yt-dlp and compares it with the installed one,
for the update script (exit 2, with ``unknown <why>``, when either cannot be read). The
newest is the newest release; with ``--nightly`` it is the newest of everything PyPI lists,
yt-dlp's nightly builds included (pre-releases such as ``2026.9.27.232945.dev0``, which
``pip install --pre`` installs and which call themselves ``2026.9.27.232945``): a fix for a
change at YouTube is in a nightly build days before it is in a release.

``scripts/update_when_idle.sh`` runs the check once a day and after each update, inside the
container. Without Docker, run it from cron the same way.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import tempfile
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from backend import config
from backend.services import alerts, youtube_health

# "Me at the zoo": 19 seconds, on YouTube since 2005, and kept there by YouTube itself
DEFAULT_VIDEO = "jNQXAC9IVRw"
SEARCH_WORDS = "karaoke"
# A song every lyric source has had for years, with its length in seconds
LYRICS_SONG = ("Bohemian Rhapsody", "Queen", 355.0)
STATUS_NAME = "canary.json"
PYPI_URL = "https://pypi.org/pypi/yt-dlp/json"
DETAIL_MAX = 300

_ANSI = re.compile(r"\x1b\[[0-9;]*m")


def status_file() -> Path:
    return Path(config.DATA_DIR) / STATUS_NAME


def read_status() -> dict[str, Any]:
    """The last check's result, {} when there is none or it cannot be read."""
    try:
        data = json.loads(status_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def write_status(status: dict[str, Any]) -> None:
    target = status_file()
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_name(f"{target.name}.tmp")
        tmp.write_text(json.dumps(status, indent=2), encoding="utf-8")
        os.replace(tmp, target)
    except OSError as exc:
        print(f"Could not write {target}: {exc}", file=sys.stderr)


def _detail(error: BaseException | str) -> str:
    text = _ANSI.sub("", str(error)).strip().removeprefix("ERROR:").strip()
    text = " ".join(text.split())
    if len(text) > DETAIL_MAX:
        text = text[: DETAIL_MAX - 1].rstrip() + "…"
    return text or type(error).__name__


def check_search(folder: Path) -> str:
    from backend.services.downloader import TrackDownloader

    results = TrackDownloader(output_dir=folder).search_tracks_or_raise(SEARCH_WORDS, limit=3)
    if not results:
        raise RuntimeError("YouTube's search listed no videos")
    return f"{len(results)} videos listed"


def check_download(folder: Path) -> str:
    from backend.services.downloader import TrackDownloader

    video = os.getenv("CANARY_VIDEO", "").strip() or DEFAULT_VIDEO
    result = TrackDownloader(output_dir=folder).extract_info_and_download(video, detect_album=False)
    audio = Path(result.get("audio_path") or "")
    if not audio.is_file() or audio.stat().st_size == 0:
        raise RuntimeError("the download left no audio")
    return f"{audio.stat().st_size // 1024} KB of audio"


def check_lyrics(_folder: Path) -> str:
    from backend.services.lyrics import LyricsService

    title, artist, duration = LYRICS_SONG
    result = LyricsService().fetch_lyrics(title, artist, duration)
    lines = result.get("lines") or []
    if not lines:
        raise RuntimeError(f"no lyrics were found for {artist} - {title}")
    kind = "timed" if result.get("synced") else "untimed"
    return f"{len(lines)} {kind} lines from {result.get('source') or 'an unknown source'}"


STEPS: tuple[tuple[str, Callable[[Path], str]], ...] = (
    ("search", check_search),
    ("download", check_download),
    ("lyrics", check_lyrics),
)


def run_steps(steps=STEPS) -> list[dict[str, Any]]:
    results = []
    folder = Path(tempfile.mkdtemp(prefix="karaoke-canary-"))
    try:
        for name, step in steps:
            started = time.monotonic()
            try:
                detail, ok = step(folder), True
            except Exception as exc:
                detail, ok = _detail(exc), False
            results.append(
                {
                    "name": name,
                    "ok": ok,
                    "seconds": round(time.monotonic() - started, 1),
                    "detail": detail,
                }
            )
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    return results


def _failures(steps: list[dict[str, Any]]) -> str:
    return "; ".join(f"{step['name']}: {step['detail']}" for step in steps if not step["ok"])


def alert_for(previous: dict[str, Any], current: dict[str, Any]) -> str | None:
    """The line to send the owner for this result after ``previous``, or None."""
    version = current.get("yt_dlp") or "unknown"
    if current["ok"]:
        if previous.get("alerted"):
            return f"The daily YouTube and lyrics check passes again (yt-dlp {version})."
        return None
    if not previous.get("alerted") or previous.get("ok", True):
        return (
            f"The daily YouTube and lyrics check failed (yt-dlp {version}). "
            f"{_failures(current['steps'])}"
        )
    if previous.get("yt_dlp") != current.get("yt_dlp"):
        return (
            f"The daily YouTube and lyrics check still fails after yt-dlp changed to {version}. "
            f"{_failures(current['steps'])}"
        )
    return None


def run_check(*, alert: bool = True, steps=STEPS) -> dict[str, Any]:
    """Runs the steps, writes the status file and sends the alert it calls for."""
    previous = read_status()
    results = run_steps(steps)
    current: dict[str, Any] = {
        "ok": all(step["ok"] for step in results),
        "checked_at": int(time.time()),
        "yt_dlp": youtube_health.version(),
        "steps": results,
    }
    line = alert_for(previous, current) if alert else None
    sent = bool(line) and alerts.send(line, wait=True)
    if current["ok"]:
        current["alerted"] = False
    else:
        # Still owed: an alert that could not be sent is tried again by the next check
        current["alerted"] = sent or (
            bool(previous.get("alerted")) and not previous.get("ok", True)
        )
    write_status(current)
    return current


def _version_key(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in re.findall(r"\d+", _as_installed(version)))


def _as_installed(version: str) -> str:
    """A version as the installed yt-dlp says it: PyPI lists a nightly build as
    "2026.9.27.232945.dev0", and that build calls itself "2026.9.27.232945"."""
    return re.sub(r"\.?dev\d*$", "", version.strip())


def _newest_listed(releases: Any) -> str:
    """The newest of every version PyPI lists, nightly builds included ("" for none)."""
    if not isinstance(releases, dict):
        return ""
    listed = [name for name, files in releases.items() if files and _version_key(str(name))]
    return _as_installed(max(listed, key=_version_key)) if listed else ""


def newer_yt_dlp(*, nightly: bool = False) -> tuple[str, str, str]:
    """("newer" | "current", installed, latest); raises when either cannot be read.
    ``latest`` is the newest release, or with ``nightly`` the newest of the releases and the
    nightly builds."""
    import httpx

    installed = youtube_health.version()
    if not installed:
        raise RuntimeError("yt-dlp is not installed")
    response = httpx.get(PYPI_URL, timeout=20.0, follow_redirects=True)
    response.raise_for_status()
    listing = response.json()
    latest = str(listing["info"]["version"]).strip()
    if not _version_key(latest):
        raise RuntimeError(f"PyPI gave an unreadable version: {latest!r}")
    if nightly:
        newest = _newest_listed(listing.get("releases"))
        if newest and _version_key(newest) > _version_key(latest):
            latest = newest
    word = "newer" if _version_key(latest) > _version_key(installed) else "current"
    return word, installed, latest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Check that YouTube downloads and the lyric lookup still work here."
    )
    parser.add_argument("--no-alert", action="store_true", help="never send an alert")
    parser.add_argument(
        "--newer-yt-dlp",
        action="store_true",
        help="only say whether PyPI has a newer yt-dlp than the installed one",
    )
    parser.add_argument(
        "--nightly",
        action="store_true",
        help="with --newer-yt-dlp: count yt-dlp's nightly builds too",
    )
    args = parser.parse_args(argv)

    if args.newer_yt_dlp:
        try:
            word, installed, latest = newer_yt_dlp(nightly=args.nightly)
        except Exception as exc:
            print(f"unknown {_detail(exc)}")
            return 2
        print(f"{word} {installed} {latest}")
        return 0

    result = run_check(alert=not args.no_alert)
    for step in result["steps"]:
        mark = "ok  " if step["ok"] else "FAIL"
        print(f"{mark} {step['name']:<9} {step['seconds']:>5.1f}s  {step['detail']}")
    print(f"{'Passed' if result['ok'] else 'Failed'} with yt-dlp {result['yt_dlp'] or 'unknown'}")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
