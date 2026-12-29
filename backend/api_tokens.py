"""Machine tokens for the karaoke request API.

A token is shown once, stored as HMAC-SHA256 keyed with the server's session secret, and
compared in constant time. It opens only the request routes and the finished song's
downloads: never the rest of the studio. Create and revoke them with
``python -m backend.tools.api_tokens``, or from the owner's admin routes.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import threading
import time
import uuid
from typing import Any

from fastapi import HTTPException, Request

from backend import config
from backend.auth import _session_secret, get_client_ip, record_credential_failure

logger = logging.getLogger("karaoke_backend")

TOKEN_PREFIX = "ks_"
TOKEN_HEADER = "x-api-token"
SCOPES = ("requests:write", "requests:read")
STORE_NAME = "api_tokens.json"

# What a request token may ask for: (methods, the whole path)
_READ = frozenset({"GET", "HEAD"})
_POST = frozenset({"POST"})
ALLOWED: tuple[tuple[frozenset[str], re.Pattern[str]], ...] = (
    (_READ, re.compile(r"/api/health")),
    (_READ, re.compile(r"/api/openapi.json")),
    (_READ, re.compile(r"/api/docs")),
    (_READ | _POST, re.compile(r"/api/karaoke-requests")),
    (_READ, re.compile(r"/api/karaoke-requests/[^/]+")),
    (_POST, re.compile(r"/api/karaoke-requests/[^/]+/choice")),
    (_READ, re.compile(r"/api/project/[^/]+")),
    (_READ, re.compile(r"/api/project/[^/]+/status")),
    (_READ, re.compile(r"/api/project/[^/]+/export/lrc")),
    (_READ, re.compile(r"/api/project/[^/]+/export/ass")),
    (_READ, re.compile(r"/static/output/.+")),
)

TOKEN_ONLY_DETAIL = (
    "This token only makes karaoke requests and reads their results. "
    "Sign in with the studio passphrase to do anything else."
)
MISSING_TOKEN_DETAIL = "Send a karaoke request token as Authorization: Bearer ks_…"

_LOCK = threading.Lock()
_cache: dict[str, Any] | None = None
_cache_path: str | None = None


def store_path():
    return config.DATA_DIR / STORE_NAME


def _write_store(path, text: str) -> None:
    """Replace the token file in one step. Kept here so this module does not import the
    project store, which loads the app and would cycle through the request router."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.parent / f".{path.name}.tmp.{uuid.uuid4().hex}"
    try:
        with open(temp, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(temp, path)
    except Exception:
        temp.unlink(missing_ok=True)
        raise


def forget() -> None:
    """Drop the in-memory copy, for tests."""
    global _cache, _cache_path
    with _LOCK:
        _cache = None
        _cache_path = None


def _digest(raw: str) -> str:
    return hmac.new(_session_secret(), raw.encode("utf-8"), hashlib.sha256).hexdigest()


def callback_secret_for(token_id: str) -> str:
    """The secret a receiver uses to check a callback signed for this token."""
    return hmac.new(_session_secret(), f"callback\0{token_id}".encode(), hashlib.sha256).hexdigest()


def _empty() -> dict[str, Any]:
    return {"tokens": []}


def _load_locked() -> dict[str, Any]:
    global _cache, _cache_path
    path = store_path()
    key = str(path)
    if _cache is not None and _cache_path == key:
        return _cache
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        data = _empty()
    except (OSError, json.JSONDecodeError):
        logger.exception("Could not read %s; treating the token list as empty", path)
        data = _empty()
    if not isinstance(data, dict) or not isinstance(data.get("tokens"), list):
        data = _empty()
    _cache = data
    _cache_path = key
    return data


def _save_locked(data: dict[str, Any]) -> None:
    global _cache, _cache_path
    path = store_path()
    _write_store(path, json.dumps(data, indent=2, sort_keys=True) + "\n")
    try:
        path.chmod(0o600)
    except OSError:
        pass
    _cache = data
    _cache_path = str(path)


def list_tokens() -> list[dict[str, Any]]:
    """Public token records: never the hash."""
    with _LOCK:
        tokens = list(_load_locked()["tokens"])
    return [_public(row) for row in tokens if isinstance(row, dict)]


def _public(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row.get("id"),
        "name": row.get("name"),
        "prefix": row.get("prefix"),
        "scopes": list(row.get("scopes") or SCOPES),
        "created_at": row.get("created_at"),
        "last_used_at": row.get("last_used_at"),
    }


def create_token(name: str, scopes: list[str] | None = None) -> dict[str, Any]:
    """Make a token. The raw value is in the answer once and never stored."""
    label = " ".join(str(name or "").split()) or "request"
    wanted = tuple(scopes) if scopes else SCOPES
    unknown = [scope for scope in wanted if scope not in SCOPES]
    if unknown:
        raise ValueError(f"Unknown scope: {unknown[0]}")
    raw = TOKEN_PREFIX + secrets.token_urlsafe(32)
    token_id = "tok_" + secrets.token_hex(8)
    row = {
        "id": token_id,
        "name": label[:80],
        "prefix": raw[:11],
        "hash": _digest(raw),
        "scopes": list(wanted),
        "created_at": int(time.time()),
        "last_used_at": None,
    }
    with _LOCK:
        data = _load_locked()
        data = {"tokens": [*data["tokens"], row]}
        _save_locked(data)
    logger.info("Created karaoke request token %s (%s)", token_id, row["name"])
    return {
        **_public(row),
        "token": raw,
        "callback_secret": callback_secret_for(token_id),
    }


def revoke_token(token_id: str) -> bool:
    with _LOCK:
        data = _load_locked()
        kept = [
            row
            for row in data["tokens"]
            if not (isinstance(row, dict) and row.get("id") == token_id)
        ]
        if len(kept) == len(data["tokens"]):
            return False
        _save_locked({"tokens": kept})
    logger.info("Revoked karaoke request token %s", token_id)
    return True


def presented(request: Request) -> str | None:
    """The karaoke request token a request carries, if it looks like one."""
    header = (request.headers.get(TOKEN_HEADER) or "").strip()
    if header.startswith(TOKEN_PREFIX):
        return header
    auth = (request.headers.get("authorization") or "").strip()
    if auth.lower().startswith("bearer "):
        value = auth[7:].strip()
        if value.startswith(TOKEN_PREFIX):
            return value
    return None


def verify(raw: str) -> dict[str, Any] | None:
    """The stored token for this value, or None. Always compares every stored hash."""
    if not raw or not raw.startswith(TOKEN_PREFIX):
        return None
    digest = _digest(raw)
    found: dict[str, Any] | None = None
    with _LOCK:
        data = _load_locked()
        for row in data["tokens"]:
            if not isinstance(row, dict):
                continue
            stored = str(row.get("hash") or "")
            if stored and hmac.compare_digest(stored, digest):
                found = row
        if found is not None:
            found["last_used_at"] = int(time.time())
            _save_locked(data)
            return dict(found)
    return None


def allows(method: str, path: str) -> bool:
    return any(method in methods and pattern.fullmatch(path) for methods, pattern in ALLOWED)


def authenticate(request: Request) -> dict[str, Any] | None:
    """The token this request carries, or None when it carries none.

    A wrong token counts against the login rate limit. Raises HTTPException 429 when
    the address is over it.
    """
    raw = presented(request)
    if raw is None:
        return None
    record = verify(raw)
    if record is not None:
        return record
    record_credential_failure(get_client_ip(request), raw)
    raise HTTPException(status_code=401, detail="Invalid karaoke request token")


def require_scope(record: dict[str, Any], scope: str) -> None:
    scopes = record.get("scopes") or []
    if scope not in scopes:
        raise HTTPException(status_code=403, detail=f"This token cannot {scope}")
