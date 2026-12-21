"""Short messages to the owner's phone when something the studio depends on breaks.

The friends who use a server find out that YouTube stopped answering when their song fails.
The owner finds out only if somebody tells them, or if they open the Server stats page. With
``ALERT_WEBHOOK_URL`` set, the server sends one line instead: when downloads from YouTube
start failing and when they work again (``services/youtube_health.py``), and
``python -m backend.tools.canary`` when its daily check fails or passes again, and when
somebody's song fails for a reason that is the server's to look at
(``services/server_stats.py``, one line per cause an hour).
``scripts/update_when_idle.sh`` sends its own (an update that did not come up) the same way.

Two kinds of address are understood:

- a Telegram bot's ``https://api.telegram.org/bot<token>/sendMessage?chat_id=<chat>``: the
  line is sent as its ``text`` field;
- anything else, such as an ntfy topic (``https://ntfy.sh/<topic>``): the line is POSTed as
  the body, as plain text.

Without the setting nothing is sent and nothing changes. A message that cannot be sent is
logged and dropped: an alert never fails the work it is about. The address can hold a bot's
token, so it is never logged; only its host is.
"""

from __future__ import annotations

import logging
import os
import threading
import time
from urllib.parse import urlsplit

logger = logging.getLogger("karaoke_backend")

PREFIX = "Karaoke Studio: "
TIMEOUT_SEC = 15.0
# Telegram refuses longer messages; ntfy shows the start of a long one anyway
MAX_CHARS = 1000

_lock = threading.Lock()
# When each key last sent, so a flapping problem sends one line, not one a minute
_sent_at: dict[str, float] = {}


def webhook_url() -> str:
    """ALERT_WEBHOOK_URL, read on each call; "" when unset or not an http(s) address."""
    url = os.getenv("ALERT_WEBHOOK_URL", "").strip()
    if not url:
        return ""
    if urlsplit(url).scheme not in ("http", "https"):
        logger.warning("ALERT_WEBHOOK_URL is not an http(s) address; alerts are off")
        return ""
    return url


def configured() -> bool:
    return bool(webhook_url())


def destination() -> str:
    """Where alerts go, for the owner's page: the address's host and never the address,
    which holds a bot's token or a topic nobody else should know. "" while alerts are off."""
    url = webhook_url()
    if not url:
        return ""
    return "Telegram" if _is_telegram(url) else _host(url)


def _is_telegram(url: str) -> bool:
    return (urlsplit(url).hostname or "").lower() == "api.telegram.org"


def _host(url: str) -> str:
    return urlsplit(url).hostname or "the alert address"


def _post(url: str, text: str) -> bool:
    import httpx

    try:
        if _is_telegram(url):
            response = httpx.post(url, data={"text": text}, timeout=TIMEOUT_SEC)
        else:
            response = httpx.post(
                url,
                content=text.encode("utf-8"),
                headers={"Content-Type": "text/plain; charset=utf-8"},
                timeout=TIMEOUT_SEC,
            )
    except Exception as exc:
        logger.warning(f"Could not send an alert to {_host(url)}: {type(exc).__name__}")
        return False
    if response.status_code >= 400:
        logger.warning(
            f"Could not send an alert to {_host(url)}: it answered HTTP {response.status_code}"
        )
        return False
    logger.info(f"Sent an alert to {_host(url)}")
    return True


def send(
    text: str,
    *,
    key: str | None = None,
    every_sec: float = 0.0,
    wait: bool = False,
) -> bool:
    """Sends ``text`` (prefixed with the app's name) to ALERT_WEBHOOK_URL.

    ``key`` with ``every_sec``: a message with that key is sent at most once per
    ``every_sec`` seconds; a later one inside that time is dropped. ``wait``: send before
    returning (a command-line tool that exits next); otherwise a thread sends it, so a
    download that noted a failure does not wait on the network.

    Returns whether it was sent (with ``wait``) or handed to the thread. Never raises."""
    try:
        url = webhook_url()
        if not url:
            return False
        if key is not None and every_sec > 0:
            now = time.monotonic()
            with _lock:
                last = _sent_at.get(key)
                if last is not None and now - last < every_sec:
                    return False
                _sent_at[key] = now
        message = PREFIX + " ".join(str(text).split())
        if len(message) > MAX_CHARS:
            message = message[: MAX_CHARS - 1].rstrip() + "…"
        if wait:
            return _post(url, message)
        threading.Thread(target=_post, args=(url, message), name="alert", daemon=True).start()
        return True
    except Exception:  # pragma: no cover - an alert must not fail the work it is about
        logger.debug("Could not send an alert", exc_info=True)
        return False


def forget() -> None:
    """Forgets when each key last sent (tests start each case with nothing sent)."""
    with _lock:
        _sent_at.clear()
