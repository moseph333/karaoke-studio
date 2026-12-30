"""The owner's pages' API. Server settings: the owner unlocks it with the admin passphrase,
reads every setting and saves changes, which take effect at once (see backend.admin_auth for
who the owner is, backend.services.admin_settings for the settings). Server stats: what the
server holds, what it has made and what that took (backend.services.server_stats), unlocked
by the same passphrase."""

import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from backend import admin_auth, api_tokens
from backend.auth import (
    check_login_rate_limit,
    get_client_ip,
    record_login_failure,
    reset_login_failures,
)
from backend.project_store import SAVE_FAILED_DETAIL
from backend.schemas import AdminLoginRequest, AdminSettingsUpdate, ApiTokenCreate
from backend.services import (
    admin_settings,
    alerts,
    client_reports,
    owner_watch,
    server_stats,
    show_stats,
    song_bin,
)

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
    (whether it still answers), `watch` (whether alerts are on, and the last daily check)
    `cloud_app` (whether the deployed cloud app is as new as this server) and `cloud_limit`
    (the daily ceiling on cloud time, and what the last 24 hours used of it). Days are the
    asker's (`tz`). Only the owner reads it."""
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


NOT_IN_BIN_DETAIL = "That song is not in the bin any more."


@router.get("/api/admin/bin", dependencies=[Depends(admin_auth.require_admin)])
def read_bin():
    """The deleted songs the server still keeps: `songs`, newest first, each with its bin
    `entry`, `title`, `artist`, who made and who deleted it, `deleted_at`, the `seconds_left`
    before it is removed for good and its `bytes`; `keep_days` (BIN_KEEP_DAYS, 0 when the bin
    is off) and the `bytes` of all of it. Only the owner reads it."""
    return song_bin.listing()


@router.post("/api/admin/bin/{entry}/restore", dependencies=[Depends(admin_auth.require_admin)])
def restore_from_bin(entry: str, request: Request):
    """Puts a deleted song back in the library with its files, as it was. 404 when it is not
    in the bin, 409 when a song with its id is in the library again, 507 when the library
    could not be saved (the song then stays in the bin). Answers the bin as it is now."""
    try:
        song = song_bin.restore(entry)
    except song_bin.NotInBin as exc:
        raise HTTPException(status_code=404, detail=NOT_IN_BIN_DETAIL) from exc
    except song_bin.InTheWay as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    logger.info(f"Song {song.get('id')} restored from the bin from {get_client_ip(request)}")
    return {"restored": song.get("id"), **song_bin.listing()}


@router.delete("/api/admin/bin/{entry}", dependencies=[Depends(admin_auth.require_admin)])
def delete_from_bin(entry: str, request: Request):
    """Deletes one song of the bin for good. 404 when it is not there. Answers the bin as it
    is now."""
    try:
        song_bin.remove(entry)
    except song_bin.NotInBin as exc:
        raise HTTPException(status_code=404, detail=NOT_IN_BIN_DETAIL) from exc
    logger.info(f"Bin entry {entry} deleted for good from {get_client_ip(request)}")
    return song_bin.listing()


@router.delete("/api/admin/bin", dependencies=[Depends(admin_auth.require_admin)])
def empty_bin(request: Request):
    """Deletes everything in the bin for good. Answers the bin as it is now."""
    count = song_bin.empty()
    logger.info(f"The bin was emptied from {get_client_ip(request)}: {count} song(s)")
    return song_bin.listing()


NOT_IN_FEEDBACK_DETAIL = "That note is not there any more."


@router.delete("/api/admin/feedback/{item_id}", dependencies=[Depends(admin_auth.require_admin)])
def dismiss_feedback(item_id: str, request: Request):
    """Removes one feedback report the owner has dealt with. 404 when it is not there.
    Answers the reports as they now stand. The owner only."""
    if not client_reports.dismiss_feedback(item_id):
        raise HTTPException(status_code=404, detail=NOT_IN_FEEDBACK_DETAIL)
    logger.info(f"Feedback {item_id} dismissed from {get_client_ip(request)}")
    return client_reports.summary()


@router.delete("/api/admin/client-errors", dependencies=[Depends(admin_auth.require_admin)])
def clear_client_errors(request: Request):
    """Clears the rolled-up browser errors. Answers the reports as they now stand.
    The owner only."""
    try:
        client_reports.clear_errors()
    except OSError as exc:
        logger.error(f"Could not clear browser errors: {exc}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from exc
    logger.info(f"Browser errors cleared from {get_client_ip(request)}")
    return client_reports.summary()


@router.get("/api/admin/api-tokens", dependencies=[Depends(admin_auth.require_admin)])
def list_api_tokens():
    """The karaoke request tokens: id, name, prefix and scopes. Never the token itself."""
    return {"tokens": api_tokens.list_tokens()}


@router.post("/api/admin/api-tokens", dependencies=[Depends(admin_auth.require_admin)])
def create_api_token(req: ApiTokenCreate):
    """Make a karaoke request token. The token and callback secret are in this answer once."""
    try:
        return api_tokens.create_token(req.name, req.scopes)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/api/admin/api-tokens/{token_id}", dependencies=[Depends(admin_auth.require_admin)])
def revoke_api_token(token_id: str):
    """Revoke a karaoke request token. It stops working at once."""
    if not api_tokens.revoke_token(token_id):
        raise HTTPException(status_code=404, detail="No token with that id.")
    return {"tokens": api_tokens.list_tokens()}
