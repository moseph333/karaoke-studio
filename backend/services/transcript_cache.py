"""Saved transcripts: what the listening model heard sung in one vocal stem.

A cloud separation writes down the words it hears in the new vocals, each with a time
(backend.workers.transcribe_worker, run by gpu/modal_app.py), and sends that back with the
stems; remote_separation calls store(). Like the aligner's emission (emission_cache), a
transcript depends only on the vocals, so it is kept by the SHA-256 of their bytes, in the
same folder: stems can be moved and swapped without bookkeeping, new stems never pick up an
old transcript, and every later look at the same vocals (a re-sync, replaced lyrics) finds it.
The folder keeps the MAX_FILES most recently used transcripts.

A server without the cloud can write its own on the CPU (local_listening, which calls
store() the same way). Where nobody listened, load() answers None and everything that reads
one does without.
"""

import json
import logging
import os
import tempfile
from pathlib import Path
from typing import Any

from backend.services import emission_cache

logger = logging.getLogger(__name__)

# Part of every file name: bump it when the worker's output changes shape, so transcripts
# written the old way are no longer read (pruning removes them later)
CACHE_VERSION = 1
MAX_FILES = 200
PATTERN = f"heard-v{CACHE_VERSION}-*.json"


def path_for_digest(digest: str) -> Path:
    return emission_cache.cache_dir() / f"heard-v{CACHE_VERSION}-{digest}.json"


def path_for(vocals_path: str | Path) -> Path | None:
    """Where the transcript of these vocals is (or would be) kept; None when the vocals
    cannot be read."""
    try:
        return path_for_digest(emission_cache.file_digest(vocals_path))
    except OSError as exc:
        logger.warning(f"Cannot key the transcript for {vocals_path}: {exc}")
        return None


def usable(transcript: Any) -> bool:
    """Whether this is a transcript as the worker writes one."""
    return (
        isinstance(transcript, dict)
        and transcript.get("version") == 1
        and isinstance(transcript.get("segments"), list)
    )


def store(vocals: bytes, transcript: bytes) -> Path | None:
    """Keeps a transcript made elsewhere (a cloud separation) for these vocals' bytes.
    Returns its path, or None when it was not kept. Never raises."""
    if not vocals or not transcript:
        return None
    try:
        if not usable(json.loads(transcript)):
            return None
    except (ValueError, UnicodeDecodeError):
        return None
    target = path_for_digest(emission_cache.bytes_digest(vocals))
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".heard-", suffix=".json", dir=str(target.parent))
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(transcript)
            os.replace(tmp, target)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
    except OSError as exc:
        logger.warning(f"Could not keep the transcript: {exc}")
        return None
    prune()
    return target


def load(vocals_path: str | Path | None) -> dict[str, Any] | None:
    """The transcript kept for these vocals, or None. Reading one counts as using it."""
    if not vocals_path:
        return None
    path = path_for(vocals_path)
    if path is None or not path.is_file():
        return None
    try:
        transcript = json.loads(path.read_text(encoding="utf-8"))
        os.utime(path)
    except (OSError, ValueError) as exc:
        logger.warning(f"Could not read the transcript {path.name}: {exc}")
        return None
    return transcript if usable(transcript) else None


def prune(keep: int = MAX_FILES) -> None:
    """Deletes all but the ``keep`` most recently used transcripts. Never raises."""
    try:
        files = [p for p in emission_cache.cache_dir().glob(PATTERN) if p.is_file()]
        if len(files) <= keep:
            return
        files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        for old in files[keep:]:
            old.unlink(missing_ok=True)
    except OSError as exc:
        logger.warning(f"Could not prune the saved transcripts: {exc}")
