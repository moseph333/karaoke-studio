"""Karaoke requests from a bot, a hotkey or any other thin caller.

A request is resolved to a song, queued on the same pipeline the studio uses, and can be
polled until the song is ready. An optional callback is POSTed when it finishes or fails,
signed so the receiver can check it.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import logging
import threading
import time
import uuid
from typing import Any
from urllib.parse import urlsplit

import requests
from fastapi import BackgroundTasks, HTTPException

from backend import config
from backend.background_jobs import BUSY_PIPELINE_STATES, INTERRUPTED_BY_RESTART
from backend.project_store import PROJECTS_LOCK, find_project, write_text_atomically
from backend.services import request_parse, request_resolve
from backend.services.request_resolve import Candidate, Resolution

logger = logging.getLogger("karaoke_backend")

STORE_NAME = "karaoke_requests.json"
KEEP = 200
CALLBACK_TIMEOUT_SEC = 10.0
CALLBACK_ATTEMPTS = 5
CALLBACK_BACKOFF_SEC = (2, 8, 32, 128)
WATCH_EVERY_SEC = 1.0
WATCH_LIMIT_SEC = 3 * 60 * 60

# Per-token sliding windows
CREATE_LIMIT = 20
CREATE_WINDOW_SEC = 600.0
POLL_LIMIT = 120
POLL_WINDOW_SEC = 60.0

TERMINAL = frozenset({"ready", "failed", "needs_choice"})

_LOCK = threading.Lock()
_cache: dict[str, Any] | None = None
_cache_path: str | None = None
_watchers: dict[str, threading.Thread] = {}
_rate: dict[str, list[float]] = {}


def store_path():
    return config.DATA_DIR / STORE_NAME


def forget() -> None:
    """Drop memory, for tests."""
    global _cache, _cache_path
    with _LOCK:
        _cache = None
        _cache_path = None
        _watchers.clear()
        _rate.clear()


def _empty() -> dict[str, Any]:
    return {"requests": {}, "idempotency": {}}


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
        logger.exception("Could not read %s", path)
        data = _empty()
    if not isinstance(data, dict):
        data = _empty()
    data.setdefault("requests", {})
    data.setdefault("idempotency", {})
    _cache = data
    _cache_path = key
    return data


def _save_locked(data: dict[str, Any]) -> None:
    global _cache, _cache_path
    requests_map = data.get("requests") or {}
    if len(requests_map) > KEEP:
        ordered = sorted(
            requests_map.values(),
            key=lambda row: int(row.get("created_at") or 0),
        )
        drop = {row["id"] for row in ordered[: len(requests_map) - KEEP] if "id" in row}
        data["requests"] = {k: v for k, v in requests_map.items() if k not in drop}
        data["idempotency"] = {
            k: v for k, v in (data.get("idempotency") or {}).items() if v not in drop
        }
    path = store_path()
    write_text_atomically(path, json.dumps(data, indent=2, sort_keys=True) + "\n")
    _cache = data
    _cache_path = str(path)


def _hit_limit(key: str, limit: int, window: float) -> None:
    now = time.monotonic()
    with _LOCK:
        stamps = [t for t in _rate.get(key, []) if now - t < window]
        if len(stamps) >= limit:
            retry = max(1, int(window - (now - stamps[0])))
            raise HTTPException(
                status_code=429,
                detail="Too many karaoke requests. Try again shortly.",
                headers={"Retry-After": str(retry)},
            )
        stamps.append(now)
        _rate[key] = stamps


def check_create_limit(token_id: str) -> None:
    _hit_limit(f"create:{token_id}", CREATE_LIMIT, CREATE_WINDOW_SEC)


def check_poll_limit(token_id: str) -> None:
    _hit_limit(f"poll:{token_id}", POLL_LIMIT, POLL_WINDOW_SEC)


def _callback_url_ok(url: str) -> str:
    parts = urlsplit(url.strip())
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise HTTPException(
            status_code=422, detail="callback_url must be an http or https address."
        )
    host = (parts.hostname or "").lower()
    if host in {"169.254.169.254", "metadata.google.internal"}:
        raise HTTPException(status_code=422, detail="That callback address is not allowed.")
    return url.strip()


def default_callback_url() -> str:
    return (getattr(config, "REQUEST_CALLBACK_URL", "") or "").strip()


def sign_callback(secret: str, timestamp: str, body: bytes) -> str:
    digest = hmac.new(secret.encode("utf-8"), f"{timestamp}.".encode() + body, hashlib.sha256)
    return "v1=" + digest.hexdigest()


def _plain_failure(error: str | None, status: str | None) -> str:
    text = (error or "").strip()
    if status == "cancelled":
        return "The song was cancelled before it finished."
    if not text:
        return "The song could not be made."
    lowered = text.lower()
    if "live" in lowered:
        return "That recording is a live stream, which the studio does not make."
    if "private" in lowered or "removed" in lowered:
        return "That recording is private or has been removed."
    if "sign in" in lowered or "bot" in lowered:
        return "YouTube asked the server to sign in, so the song could not be downloaded."
    return text


def _resolved_view(row: dict[str, Any], proj: dict[str, Any] | None) -> dict[str, Any] | None:
    """The pick, with the catalog link kept apart from the audio that was downloaded."""
    resolved = dict(row.get("resolved") or {})
    if not resolved and not isinstance(proj, dict):
        return row.get("resolved")
    metadata = (
        resolved.get("metadata_url")
        or resolved.get("source_url")
        or row.get("source_url")
        or (proj.get("url") if isinstance(proj, dict) else None)
    )
    audio = resolved.get("audio_url")
    if isinstance(proj, dict):
        match = proj.get("song_match") if isinstance(proj.get("song_match"), dict) else {}
        audio = match.get("youtube_url") or audio
        if not audio:
            url = str(proj.get("url") or "")
            if "youtube.com" in url or "youtu.be" in url:
                audio = url
    if metadata:
        resolved["metadata_url"] = metadata
        resolved["source_url"] = metadata
    if audio:
        resolved["audio_url"] = audio
    return resolved or None


def _links(project_id: str | None, proj: dict[str, Any] | None) -> dict[str, str | None]:
    if not project_id:
        return {"app": None, "mp4": None, "lrc": None, "ass": None}
    video = None
    if isinstance(proj, dict):
        video = proj.get("video_url")
    return {
        "app": f"/?project={project_id}",
        "mp4": video,
        "lrc": f"/api/project/{project_id}/export/lrc",
        "ass": f"/api/project/{project_id}/export/ass",
    }


def public_view(row: dict[str, Any]) -> dict[str, Any]:
    """The request as a caller sees it, brought up to date with the song."""
    sync_from_project(row["id"])
    with _LOCK:
        current = dict((_load_locked()["requests"] or {}).get(row["id"]) or row)
    if current.get("status") not in TERMINAL:
        start_watch(current["id"])
    proj = find_project(current["project_id"]) if current.get("project_id") else None
    resolved = _resolved_view(current, proj if isinstance(proj, dict) else None)
    return {
        "id": current["id"],
        "status": current.get("status"),
        "progress": current.get("progress") or 0,
        "detail": current.get("detail"),
        "text": current.get("text"),
        "reused": bool(current.get("reused")),
        "resolved": resolved,
        "candidates": current.get("candidates") or [],
        "confidence": current.get("confidence"),
        "project_id": current.get("project_id"),
        "semitones": current.get("semitones") or 0,
        "duet": bool(current.get("duet")),
        "error": current.get("error"),
        "links": _links(current.get("project_id"), proj if isinstance(proj, dict) else None),
        "created_at": current.get("created_at"),
        "updated_at": current.get("updated_at"),
    }


def get_request(request_id: str) -> dict[str, Any] | None:
    with _LOCK:
        row = (_load_locked()["requests"] or {}).get(request_id)
        return dict(row) if isinstance(row, dict) else None


def list_requests(limit: int = 20) -> list[dict[str, Any]]:
    with _LOCK:
        rows = [
            dict(row)
            for row in (_load_locked()["requests"] or {}).values()
            if isinstance(row, dict)
        ]
    rows.sort(key=lambda row: int(row.get("created_at") or 0), reverse=True)
    return rows[: max(1, min(limit, 50))]


def _update(request_id: str, **fields: Any) -> dict[str, Any] | None:
    with _LOCK:
        data = _load_locked()
        row = data["requests"].get(request_id)
        if not isinstance(row, dict):
            return None
        row.update(fields)
        row["updated_at"] = int(time.time())
        data["requests"][request_id] = row
        _save_locked(data)
        return dict(row)


def _idempotency_hit(key: str | None) -> dict[str, Any] | None:
    if not key:
        return None
    with _LOCK:
        data = _load_locked()
        request_id = (data.get("idempotency") or {}).get(key)
        if not request_id:
            return None
        row = data["requests"].get(request_id)
        return dict(row) if isinstance(row, dict) else None


def _remember_idempotency(key: str | None, request_id: str) -> None:
    if not key:
        return
    with _LOCK:
        data = _load_locked()
        data.setdefault("idempotency", {})[key] = request_id
        _save_locked(data)


def _settings_match(proj: dict[str, Any], semitones: int) -> bool:
    try:
        return int(proj.get("semitones") or 0) == int(semitones)
    except (TypeError, ValueError):
        return semitones == 0


def _queue_song(
    *,
    url: str,
    title: str | None,
    artist: str | None,
    lyrics: str | None,
    quality: str | None,
    created_by: str,
    bg_tasks: BackgroundTasks,
) -> dict[str, Any]:
    from backend.routers.projects import queue_song_from_link
    from backend.schemas import ProcessRequest

    req = ProcessRequest(
        url_or_id=url,
        custom_lyrics=lyrics,
        created_by=created_by,
        separation_quality=quality,
        title=title,
        artist=artist,
    )
    return queue_song_from_link(req, bg_tasks, created_via="api")


def _apply_mix(project_id: str, semitones: int) -> None:
    if not semitones:
        return
    from backend.master_audio import make_master_mix, master_fields
    from backend.project_store import save_projects

    proj = find_project(project_id)
    if not isinstance(proj, dict) or proj.get("status") != "ready":
        return
    if int(proj.get("semitones") or 0) == semitones:
        return
    try:
        master_path = make_master_mix(proj, semitones, float(proj.get("guide_volume") or 0.0), {})
    except Exception:
        logger.exception("Could not shift the key of %s for a karaoke request", project_id)
        return
    fields = master_fields(master_path)
    with PROJECTS_LOCK:
        current = find_project(project_id)
        if not isinstance(current, dict):
            return
        current["semitones"] = semitones
        current.update(fields)
        save_projects()


def _render_on_job_thread(project_id: str, req: Any) -> None:
    """Run the same job wrapper the web app uses, from the request watcher thread."""
    from backend.background_jobs import run_job
    from backend.routers.projects import run_render_job

    asyncio.run(run_job(run_render_job, project_id, req))


def _render_in_flight(project_id: str) -> bool:
    """True when this process is actually rendering the song, not merely marked queued."""
    import backend.main as main_mod

    running = main_mod.active_cancellations.get(f"{project_id}_render")
    return running is not None and not running.is_set()


def _maybe_render(project_id: str, make_video: bool) -> None:
    if not make_video:
        return
    from backend.routers.projects import queue_video_render
    from backend.schemas import RenderRequest

    proj = find_project(project_id)
    if not isinstance(proj, dict) or proj.get("status") != "ready":
        return
    if proj.get("video_url") and proj.get("render_status") in (None, "completed", "idle"):
        return
    # A restart can leave render_status queued or rendering with no job behind it.
    # Skip only a render this process is running, or a later poll never starts one.
    if _render_in_flight(project_id):
        return
    req = RenderRequest(semitones=int(proj.get("semitones") or 0))
    try:
        queue_video_render(project_id, req)
    except HTTPException as exc:
        if exc.status_code == 409:
            return
        logger.warning(
            "Could not queue a video for karaoke request song %s: %s", project_id, exc.detail
        )
        with PROJECTS_LOCK:
            current = find_project(project_id)
            if isinstance(current, dict) and current.get("render_status") not in (
                "queued",
                "rendering",
                "completed",
            ):
                current["render_status"] = "error"
                current["render_error"] = str(exc.detail)
        return
    thread = threading.Thread(
        target=_render_on_job_thread,
        args=(project_id, req),
        name=f"karaoke-render-{project_id}",
        daemon=True,
    )
    thread.start()


def sync_from_project(request_id: str) -> None:
    """Copy the song's status onto the request, and finish it when the song is done."""
    row = get_request(request_id)
    if row is None or row.get("status") in TERMINAL:
        return
    project_id = row.get("project_id")
    if not project_id:
        return
    proj = find_project(project_id)
    if not isinstance(proj, dict):
        _finish(request_id, "failed", error="The song is no longer in the library.")
        return
    status = str(proj.get("status") or "")
    progress = int(proj.get("progress") or 0)
    if status in BUSY_PIPELINE_STATES or status == "queued":
        mapped = "queued" if status == "queued" else "making"
        _update(
            request_id,
            status=mapped,
            progress=progress,
            detail=proj.get("status_detail") or status.replace("_", " "),
        )
        return
    if status in ("error", "cancelled"):
        _finish(
            request_id, "failed", error=_plain_failure(proj.get("error"), status), progress=progress
        )
        return
    if status == "album":
        _finish(
            request_id,
            "failed",
            error="That link is a whole album. Send one song, or pick the songs in the studio.",
        )
        return
    if status != "ready":
        return

    semitones = int(row.get("semitones") or 0)
    _apply_mix(project_id, semitones)
    proj = find_project(project_id) or proj
    make_video = bool(row.get("make_video"))
    if make_video:
        render_status = proj.get("render_status")
        if proj.get("video_url") and render_status in (None, "completed", "idle"):
            _finish(request_id, "ready", progress=100, detail="Ready")
            return
        if render_status == "error" and proj.get("render_error") != INTERRUPTED_BY_RESTART:
            # The song is still usable: subtitles and the studio page are ready
            _finish(
                request_id,
                "ready",
                progress=100,
                detail="The song is ready. The video could not be rendered.",
            )
            return
        _maybe_render(project_id, True)
        _update(request_id, status="making", progress=max(progress, 95), detail="Making the video")
        return
    _finish(request_id, "ready", progress=100, detail="Ready")


def _finish(request_id: str, status: str, **fields: Any) -> None:
    row = _update(request_id, status=status, **fields)
    if row is None:
        return
    if row.get("callback_sent"):
        return
    url = row.get("callback_url")
    if not url:
        _update(request_id, callback_sent=True)
        return
    thread = threading.Thread(
        target=_deliver_callback,
        args=(request_id,),
        name=f"karaoke-callback-{request_id}",
        daemon=True,
    )
    thread.start()


def _deliver_callback(request_id: str) -> None:
    row = get_request(request_id)
    if row is None:
        return
    url = row.get("callback_url")
    if not url:
        return
    payload = public_view(row)
    body = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    secret = row.get("callback_secret") or ""
    last_error = ""
    for attempt in range(CALLBACK_ATTEMPTS):
        timestamp = str(int(time.time()))
        headers = {
            "Content-Type": "application/json",
            "X-Karaoke-Timestamp": timestamp,
            "X-Karaoke-Signature": sign_callback(secret, timestamp, body) if secret else "",
            "X-Karaoke-Request-Id": request_id,
        }
        try:
            response = requests.post(url, data=body, headers=headers, timeout=CALLBACK_TIMEOUT_SEC)
            if 200 <= response.status_code < 300:
                _update(request_id, callback_sent=True, callback_error=None)
                return
            last_error = f"Callback answered {response.status_code}"
        except requests.RequestException as exc:
            last_error = str(exc) or "Callback could not be sent"
        if attempt < CALLBACK_ATTEMPTS - 1:
            time.sleep(CALLBACK_BACKOFF_SEC[min(attempt, len(CALLBACK_BACKOFF_SEC) - 1)])
    logger.warning("Karaoke request %s callback failed: %s", request_id, last_error)
    _update(request_id, callback_error=last_error)


def _watch(request_id: str) -> None:
    deadline = time.monotonic() + WATCH_LIMIT_SEC
    while time.monotonic() < deadline:
        row = get_request(request_id)
        if row is None or row.get("status") in TERMINAL:
            return
        try:
            sync_from_project(request_id)
        except Exception:
            logger.exception("Watching karaoke request %s failed", request_id)
        time.sleep(WATCH_EVERY_SEC)
    row = get_request(request_id)
    if row and row.get("status") not in TERMINAL:
        _finish(request_id, "failed", error="The song took too long to make.")


def start_watch(request_id: str) -> None:
    with _LOCK:
        existing = _watchers.get(request_id)
        if existing is not None and existing.is_alive():
            return
        thread = threading.Thread(
            target=_watch, args=(request_id,), daemon=True, name=f"karaoke-watch-{request_id}"
        )
        _watchers[request_id] = thread
        thread.start()


def resume_watches() -> int:
    """Settle and watch every request that is not finished. Called when the server starts.

    Watchers live in memory, so a restart leaves making requests sitting until this runs
    or a caller polls. Repeated calls are safe: a live watcher is left alone, and a render
    already in flight is not queued again.
    """
    with _LOCK:
        ids = [
            row["id"]
            for row in (_load_locked()["requests"] or {}).values()
            if isinstance(row, dict) and row.get("id") and row.get("status") not in TERMINAL
        ]
    resumed = 0
    for request_id in ids:
        try:
            sync_from_project(request_id)
        except Exception:
            logger.exception("Could not settle karaoke request %s at startup", request_id)
        row = get_request(request_id)
        if row is None or row.get("status") in TERMINAL:
            continue
        start_watch(request_id)
        resumed += 1
    return resumed


def _new_row(**fields: Any) -> dict[str, Any]:
    now = int(time.time())
    row = {
        "id": "req_" + uuid.uuid4().hex[:12],
        "created_at": now,
        "updated_at": now,
        "status": "resolving",
        "progress": 0,
        "callback_sent": False,
        **fields,
    }
    with _LOCK:
        data = _load_locked()
        data["requests"][row["id"]] = row
        _save_locked(data)
    return dict(row)


def _apply_resolution(
    row: dict[str, Any],
    resolution: Resolution,
    *,
    bg_tasks: BackgroundTasks,
    created_by: str,
) -> dict[str, Any]:
    candidates = [c.public() for c in resolution.candidates]
    if resolution.status == "none":
        finished = _update(
            row["id"],
            status="failed",
            error=resolution.reason,
            candidates=candidates,
            confidence=resolution.confidence,
            detail=resolution.reason,
        )
        _finish(row["id"], "failed", error=resolution.reason)
        return finished or row
    if resolution.status == "needs_choice":
        updated = _update(
            row["id"],
            status="needs_choice",
            candidates=candidates,
            confidence=resolution.confidence,
            detail=resolution.reason,
        )
        return updated or row

    picked = resolution.picked
    assert picked is not None
    return _start_picked(row, picked, resolution, bg_tasks=bg_tasks, created_by=created_by)


def _start_picked(
    row: dict[str, Any],
    picked: Candidate,
    resolution: Resolution,
    *,
    bg_tasks: BackgroundTasks,
    created_by: str,
) -> dict[str, Any]:
    url = picked.url or resolution.source_url or row.get("source_url")
    if not url:
        _finish(row["id"], "failed", error="The song had no link to download.")
        return get_request(row["id"]) or row

    # Reuse a song already in the library with the same key
    from backend.services.media_links import parse_media_link

    link = parse_media_link(url)
    track_id = link.track_id if link else None
    reused = False
    queued: dict[str, Any]
    if track_id:
        existing = find_project(track_id)
        if (
            isinstance(existing, dict)
            and existing.get("status") == "ready"
            and _settings_match(existing, int(row.get("semitones") or 0))
            and not row.get("make_video")
        ) or (
            isinstance(existing, dict)
            and existing.get("status") == "ready"
            and row.get("make_video")
        ):
            queued = {"project_id": existing.get("id") or track_id, "status": "ready"}
            reused = True
        else:
            queued = _queue_song(
                url=url,
                title=picked.title or row.get("title"),
                artist=picked.artist or row.get("artist"),
                lyrics=row.get("lyrics"),
                quality=row.get("separation_quality"),
                created_by=created_by,
                bg_tasks=bg_tasks,
            )
            reused = (
                queued.get("status") in ("ready", "queued") and queued.get("status") != "queued"
            )
            if queued.get("status") == "ready":
                reused = True
    else:
        queued = _queue_song(
            url=url,
            title=picked.title or row.get("title"),
            artist=picked.artist or row.get("artist"),
            lyrics=row.get("lyrics"),
            quality=row.get("separation_quality"),
            created_by=created_by,
            bg_tasks=bg_tasks,
        )

    resolved = {
        "title": picked.title or (find_project(queued["project_id"]) or {}).get("title"),
        "artist": picked.artist or (find_project(queued["project_id"]) or {}).get("artist"),
        "source_url": url,
        "metadata_url": url,
        "audio_url": None,
        "confidence": resolution.confidence,
        "reason": resolution.reason,
        "picked": True,
    }
    status = "ready" if queued.get("status") == "ready" and not row.get("make_video") else "queued"
    if queued.get("status") == "ready":
        status = "making" if row.get("make_video") else "ready"
    updated = _update(
        row["id"],
        status=status if status != "ready" else "making",
        project_id=queued["project_id"],
        reused=reused or queued.get("status") == "ready",
        resolved=resolved,
        candidates=[c.public() for c in resolution.candidates],
        confidence=resolution.confidence,
        detail=resolution.reason,
        progress=100 if queued.get("status") == "ready" else 0,
    )
    if queued.get("status") == "ready" and not row.get("make_video"):
        _apply_mix(queued["project_id"], int(row.get("semitones") or 0))
        _finish(row["id"], "ready", progress=100, detail="Ready")
    else:
        start_watch(row["id"])
        if queued.get("status") == "ready":
            sync_from_project(row["id"])
    return get_request(row["id"]) or updated or row


def create_request(
    body: dict[str, Any],
    *,
    bg_tasks: BackgroundTasks,
    token: dict[str, Any] | None,
    idempotency_key: str | None,
) -> dict[str, Any]:
    token_id = (token or {}).get("id") or "studio"
    check_create_limit(str(token_id))

    existing = _idempotency_hit(idempotency_key)
    if existing:
        return existing

    text = (body.get("text") or "").strip()
    parsed = request_parse.parse_request_text(text) if text else None
    title = body.get("title") or (parsed.title if parsed else None) or None
    artist = body.get("artist") or (parsed.artist if parsed else None) or None
    source_url = (body.get("source_url") or "").strip() or None
    lyrics = body.get("lyrics")
    quality = body.get("separation_quality")
    on_ambiguous = body.get("on_ambiguous") or "pick"
    make_video = bool(body.get("make_video", True))
    duet = bool(
        body.get("duet") if body.get("duet") is not None else (parsed.duet if parsed else False)
    )

    tempo = body.get("tempo")
    if tempo is None and parsed and parsed.tempo is not None:
        tempo = parsed.tempo
    if tempo is not None and float(tempo) != 1.0:
        raise HTTPException(
            status_code=422,
            detail="This studio changes the key without changing the tempo. Leave tempo unset, or send 1.",
        )

    semitones = body.get("semitones")
    if semitones is None:
        semitones = body.get("key_shift")
    if semitones is None and parsed and parsed.semitones is not None:
        semitones = parsed.semitones
    semitones = int(semitones or 0)
    if semitones < -12 or semitones > 12:
        raise HTTPException(status_code=422, detail="semitones must be between -12 and 12.")

    if not text and not source_url and not (title or artist):
        raise HTTPException(status_code=422, detail="Send text, a title, or a source_url.")

    callback = (body.get("callback_url") or default_callback_url() or "").strip() or None
    if callback:
        callback = _callback_url_ok(callback)

    created_by = (token or {}).get("name") or body.get("created_by") or "Request"
    callback_secret = ""
    if token and token.get("id"):
        from backend.api_tokens import callback_secret_for

        callback_secret = callback_secret_for(str(token["id"]))

    row = _new_row(
        text=text or None,
        title=title,
        artist=artist,
        source_url=source_url,
        lyrics=lyrics,
        separation_quality=quality,
        semitones=semitones,
        duet=duet,
        make_video=make_video,
        on_ambiguous=on_ambiguous,
        callback_url=callback,
        callback_secret=callback_secret,
        token_id=(token or {}).get("id"),
        created_by=created_by,
        idempotency_key=idempotency_key,
    )
    _remember_idempotency(idempotency_key, row["id"])

    if source_url:
        resolution = request_resolve.resolve_link(source_url)
        if resolution.picked and title:
            resolution.picked.title = title
        if resolution.picked and artist:
            resolution.picked.artist = artist
    else:
        query = " ".join(part for part in (title, artist) if part) or (
            parsed.query if parsed else text
        )
        resolution = request_resolve.resolve_query(query, ask=(on_ambiguous == "ask"))

    return _apply_resolution(row, resolution, bg_tasks=bg_tasks, created_by=created_by)


def choose_candidate(
    request_id: str,
    *,
    url: str | None,
    index: int | None,
    bg_tasks: BackgroundTasks,
    created_by: str,
) -> dict[str, Any]:
    row = get_request(request_id)
    if row is None:
        raise HTTPException(status_code=404, detail="No karaoke request with that id.")
    if row.get("status") != "needs_choice":
        raise HTTPException(status_code=409, detail="This request is not waiting for a choice.")
    candidates = row.get("candidates") or []
    picked_pub = None
    if url:
        picked_pub = next((c for c in candidates if c.get("url") == url), None)
        if picked_pub is None:
            resolution = request_resolve.resolve_link(url)
            if resolution.status != "picked" or resolution.picked is None:
                raise HTTPException(status_code=422, detail=resolution.reason)
            picked = resolution.picked
        else:
            picked = Candidate(
                title=picked_pub.get("title") or "",
                artist=picked_pub.get("artist") or "",
                url=picked_pub.get("url") or url,
                duration=picked_pub.get("duration"),
                score=float(picked_pub.get("score") or 0),
            )
            resolution = Resolution(
                status="picked",
                picked=picked,
                candidates=[],
                confidence=float(row.get("confidence") or 0),
                reason="Picked the song you chose.",
                source_url=picked.url,
            )
    elif index is not None:
        if index < 0 or index >= len(candidates):
            raise HTTPException(status_code=422, detail="That choice is not in the list.")
        picked_pub = candidates[index]
        picked = Candidate(
            title=picked_pub.get("title") or "",
            artist=picked_pub.get("artist") or "",
            url=picked_pub.get("url") or "",
            duration=picked_pub.get("duration"),
            score=float(picked_pub.get("score") or 0),
        )
        resolution = Resolution(
            status="picked",
            picked=picked,
            candidates=[],
            confidence=float(row.get("confidence") or 0),
            reason="Picked the song you chose.",
            source_url=picked.url,
        )
    else:
        raise HTTPException(status_code=422, detail="Send the candidate's url or its index.")
    return _start_picked(row, picked, resolution, bg_tasks=bg_tasks, created_by=created_by)
