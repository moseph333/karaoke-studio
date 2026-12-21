"""Log output for the app's own modules.

Uvicorn configures only its own loggers, so without this the `karaoke_backend` logger and the
`backend.*` module loggers dropped everything below WARNING (render queueing, cloud wait times,
fallbacks). configure_logging() gives both one timestamped stderr handler at INFO, or at
LOG_LEVEL when that names a level. Its formatter escapes control characters in messages, so
text from a request cannot forge extra log lines, and lines written while a request is
handled carry its id.

Docker keeps a container's stderr with the container, and every update makes a new one, so
by morning the traceback behind last night's failed song was gone. start_log_file() writes
the same lines to ``<data dir>/logs/server.log`` as well, which an update leaves alone:
LOG_FILE_BYTES a file, the LOG_FILE_KEPT before it kept as ``server.log.1`` and so on
(about 25 MB in all). ``LOG_FILE=off`` writes no file.
"""

import logging
import logging.handlers
import os
import re
from contextvars import ContextVar
from pathlib import Path

APP_LOGGERS = ("karaoke_backend", "backend")
# What the file also keeps: uvicorn's own errors (a server that could not start, a request
# that died outside the app's handlers). Its access log, a line per request, stays out
FILE_LOGGERS = (*APP_LOGGERS, "uvicorn.error")
LOG_FOLDER_NAME = "logs"
LOG_FILE_NAME = "server.log"
LOG_FILE_BYTES = 5 * 1024 * 1024
LOG_FILE_KEPT = 4
_LOG_FILE_OFF = ("off", "0", "no", "false", "none")
_FORMAT = "%(asctime)s %(levelname)s %(name)s%(request_tag)s: %(message)s"

# The id of the request being handled (middleware.RequestContext), so the lines one request
# writes can be found together. Background jobs a request starts keep it, since Starlette
# runs them in the request's context and the job threads copy it.
request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)


class RequestIdFilter(logging.Filter):
    """Adds request_tag (" [req=<id>]", or "" outside a request) to every record."""

    def filter(self, record: logging.LogRecord) -> bool:
        request_id = request_id_var.get()
        record.request_tag = f" [req={request_id}]" if request_id else ""
        return True


# Control characters other than tab. A message carries text from requests (usernames, song
# titles, search queries); a newline in one could otherwise start a forged log line.
_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0a-\x1f\x7f]")


def _escape_control(match: re.Match[str]) -> str:
    char = match.group(0)
    return {"\n": "\\n", "\r": "\\r"}.get(char, f"\\x{ord(char):02x}")


class SafeFormatter(logging.Formatter):
    """Escapes control characters in the message, so each record stays one line. The
    traceback and stack text that follow it keep their line breaks."""

    def formatMessage(self, record: logging.LogRecord) -> str:
        record.message = _CONTROL_CHARS.sub(_escape_control, record.message)
        return super().formatMessage(record)


def _level() -> int:
    level = logging.getLevelName((os.getenv("LOG_LEVEL") or "INFO").strip().upper())
    return level if isinstance(level, int) else logging.INFO


def configure_logging() -> None:
    """Set up the app loggers once; calling it again only re-applies the level."""
    level = _level()
    handler: logging.Handler | None = None
    for name in APP_LOGGERS:
        logger = logging.getLogger(name)
        logger.setLevel(level)
        if any(getattr(h, "karaoke_app_handler", False) for h in logger.handlers):
            continue
        if handler is None:
            handler = logging.StreamHandler()
            handler.setFormatter(SafeFormatter(_FORMAT))
            handler.addFilter(RequestIdFilter())
            handler.karaoke_app_handler = True  # type: ignore[attr-defined]
        logger.addHandler(handler)


def log_file_wanted() -> bool:
    """LOG_FILE: anything but off, 0, no, false or none keeps a log file (the default)."""
    return (os.getenv("LOG_FILE") or "on").strip().lower() not in _LOG_FILE_OFF


def log_file_path(data_dir: Path) -> Path:
    return Path(data_dir) / LOG_FOLDER_NAME / LOG_FILE_NAME


def stop_log_file() -> None:
    """Takes the file handler off again and closes it (a test's folder is about to go)."""
    for name in FILE_LOGGERS:
        logger = logging.getLogger(name)
        for handler in list(logger.handlers):
            if getattr(handler, "karaoke_log_file", False):
                logger.removeHandler(handler)
                handler.close()


def start_log_file(data_dir: Path) -> Path | None:
    """Also writes the app's log lines to ``<data dir>/logs/server.log``, rotated by size.
    Returns the file, or None when LOG_FILE turns it off or the folder cannot be written:
    a server whose disk refuses a log file still starts, and says so on stderr."""
    if not log_file_wanted():
        return None
    path = log_file_path(data_dir)
    stop_log_file()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        handler = logging.handlers.RotatingFileHandler(
            path, maxBytes=LOG_FILE_BYTES, backupCount=LOG_FILE_KEPT, encoding="utf-8"
        )
    except OSError as e:
        logging.getLogger("karaoke_backend").warning(f"Could not keep a log file at {path}: {e}")
        return None
    handler.setFormatter(SafeFormatter(_FORMAT))
    handler.addFilter(RequestIdFilter())
    handler.karaoke_log_file = True  # type: ignore[attr-defined]
    for name in FILE_LOGGERS:
        logging.getLogger(name).addHandler(handler)
    return path
