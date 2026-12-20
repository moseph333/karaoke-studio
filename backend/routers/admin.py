"""The owner's pages' API. Server settings: the owner unlocks it with the admin passphrase,
reads every setting and saves changes, which take effect at once (see backend.admin_auth for
who the owner is, backend.services.admin_settings for the settings). Server stats: what the
server holds, what it has made and what that took (backend.services.server_stats), unlocked
by the same passphrase."""

import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from backend import admin_auth
from backend.auth import (
    check_login_rate_limit,
    get_client_ip,
    record_login_failure,
    reset_login_failures,
)
from backend.project_store import SAVE_FAILED_DETAIL
from backend.schemas import AdminLoginRequest, AdminSettingsUpdate
from backend.services import admin_settings, alerts, owner_watch, server_stats, show_stats

logger = logging.getLogger("karaoke_backend")

router = APIRouter(tags=["admin"])


@router.get("/api/admin/status")
async def admin_status(request: Request):
    """Whether this server has an admin passphrase, and whether this browser has given it."""
    if not admin_auth.enabled():
        return {"enabled": False, "authenticated": False}
    try:
        authenticated = admin_auth.is_admin(request)
    except HTTPException:
        # Over the login limit: the page reads "locked" and the next unlock says why
        authenticated = False
    return {"enabled": True, "authenticated": authenticated}


@router.post("/api/admin/login")
async def admin_login(req: AdminLoginRequest, request: Request):
    """Trades the admin passphrase for a token the page sends as X-Admin-Token."""
    if not admin_auth.enabled():
        raise HTTPException(status_code=403, detail=admin_auth.ADMIN_OFF_DETAIL)
    client_ip = get_client_ip(request)
    limit_key = admin_auth.limit_key(request)
    check_login_rate_limit(limit_key)
    if not admin_auth.passphrase_matches((req.password or "").strip()):
        record_login_failure(limit_key)
        logger.warning(f"Wrong admin passphrase from {client_ip}")
        raise HTTPException(status_code=403, detail=admin_auth.WRONG_PASSPHRASE_DETAIL)
    reset_login_failures(limit_key)
    logger.info(f"Server settings unlocked from {client_ip}")
    return {"status": "ok", "token": admin_auth.create_admin_token()}


@router.get("/api/admin/settings", dependencies=[Depends(admin_auth.require_admin)])
def read_settings():
    """Every setting: its value now, what the environment alone gives, and its options."""
    return admin_settings.describe()


@router.put("/api/admin/settings", dependencies=[Depends(admin_auth.require_admin)])
def save_settings(req: AdminSettingsUpdate, request: Request):
    """Saves changes by setting id (null forgets a saved value) and answers with every
    setting as it now stands. All of the changes are saved or none."""
    try:
        changed = admin_settings.update(req.values)
    except admin_settings.SettingError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except OSError as exc:
        logger.error(f"Could not save the server settings: {exc}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from exc
    logger.info(f"Server settings changed from {get_client_ip(request)}: {', '.join(changed)}")
    return admin_settings.describe()


@router.get("/api/admin/stats", dependencies=[Depends(admin_auth.require_admin)])
def read_stats(
    tz: int = Query(
        0,
        ge=-show_stats.TZ_MAX_MINUTES,
        le=show_stats.TZ_MAX_MINUTES,
        description="How many minutes the asker's clock is ahead of UTC",
    ),
):
    """The Server stats page: `server` (version, running since), `library` (songs, music,
    how they were made, where they came from, who made them), `activity` (songs made and
    failed day by day for 30 days, the last 30 days and everything counted, why songs
    failed, how long the cloud machines ran), `disk` (the data folder by what is in it, and
    what is free), `shows` (what every room's shows have sung in 30 nights), `youtube`
    (whether it still answers) and `watch` (whether alerts are on, and the last daily
    check). Days are the asker's (`tz`). Only the owner reads it."""
    return server_stats.summary(tz)


ALERTS_OFF_DETAIL = (
    "Alerts are off. Set ALERT_WEBHOOK_URL in the server's .env to an ntfy topic's address "
    "or a Telegram bot's, then restart the server."
)


@router.post("/api/admin/alerts/test", dependencies=[Depends(admin_auth.require_admin)])
def send_test_alert(request: Request):
    """Sends a test line to ALERT_WEBHOOK_URL and waits for the answer: `sent` says whether
    the address took it, `to` where it went (a host, never the address). 409 while alerts
    are off."""
    if not alerts.configured():
        raise HTTPException(status_code=409, detail=ALERTS_OFF_DETAIL)
    sent = owner_watch.send_test()
    logger.info(
        f"Test alert asked for from {get_client_ip(request)}: "
        f"{'sent' if sent else 'the address did not take it'}"
    )
    return {"sent": sent, "to": alerts.destination()}
