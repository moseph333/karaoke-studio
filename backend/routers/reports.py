"""Feedback people send and browser errors the page reports.

``POST /api/feedback`` needs a studio session, a show token or a guest's join code.
``POST /api/client-errors`` is open without a sign-in, like health: a stage window and a
page that crashed before sign-in still have to be able to say so. Both are rate-limited
and stored in a bounded local file (``services/client_reports``).
"""

import logging

from fastapi import APIRouter, HTTPException, Request

from backend.project_store import SAVE_FAILED_DETAIL
from backend.schemas import ClientErrorRequest, FeedbackRequest
from backend.services import alerts, client_reports

logger = logging.getLogger("karaoke_backend")

router = APIRouter(tags=["reports"])

FEEDBACK_ALERT_EVERY_SEC = 300.0
ERROR_ALERT_EVERY_SEC = 3600.0


@router.post("/api/feedback")
def send_feedback(req: FeedbackRequest, request: Request):
    """Keeps a note somebody sent and answers `{ok: true}`. 429 when this address has sent
    too many lately, 507 when the disk would not write."""
    client_reports.throttle_feedback(request)
    try:
        item = client_reports.add_feedback(
            kind=req.kind,
            message=req.message,
            screen=req.screen,
            version=req.version,
            browser=req.browser,
            note=req.note,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Write a short note before sending.") from exc
    except OSError as exc:
        logger.error(f"Could not keep a feedback report: {exc}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from exc
    alerts.send(
        f"Feedback from the {item['screen']}: {item['message'][:180]}",
        key="feedback",
        every_sec=FEEDBACK_ALERT_EVERY_SEC,
    )
    return {"ok": True, "id": item["id"]}


@router.post("/api/client-errors")
def report_client_error(req: ClientErrorRequest, request: Request):
    """Counts a browser-side failure. Open without a sign-in, rate-limited, and never
    stores a query string. 429 when this address has sent too many lately."""
    client_reports.throttle_errors(request)
    try:
        row = client_reports.add_error(
            kind=req.kind,
            message=req.message,
            screen=req.screen,
            version=req.version,
            browser=req.browser,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="The report needs a message.") from exc
    except OSError as exc:
        logger.error(f"Could not keep a browser error: {exc}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from exc
    if int(row.get("count") or 0) == 1:
        alerts.send(
            f"A browser reported an error on the {row['screen']}: {row['message'][:180]}",
            key=f"client-error|{row['kind']}|{row['screen']}|{row['message'][:80]}",
            every_sec=ERROR_ALERT_EVERY_SEC,
        )
    return {"ok": True}
