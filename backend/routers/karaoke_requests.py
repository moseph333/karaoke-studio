"""Machine-to-machine karaoke requests: plain language in, a song in the library out."""

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException, Query, Request

from backend import api_tokens
from backend.schemas import KaraokeRequestChoice, KaraokeRequestCreate
from backend.services import karaoke_requests

router = APIRouter(tags=["karaoke-requests"])


def _caller(request: Request) -> dict | None:
    """The request token, if this call used one. A studio session is also enough."""
    record = getattr(request.state, "api_token", None)
    if isinstance(record, dict):
        return record
    return api_tokens.authenticate(request)


@router.post(
    "/api/karaoke-requests",
    status_code=202,
    summary="Ask for a karaoke song in plain language",
)
def create_karaoke_request(
    body: KaraokeRequestCreate,
    request: Request,
    bg_tasks: BackgroundTasks,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
):
    """Resolve the words to a song, queue the normal pipeline, and return a request id to poll.

    Send `Idempotency-Key` so a retry does not start a second job. When the same song with
    the same key is already in the library, that song is reused.
    """
    token = _caller(request)
    if token:
        api_tokens.require_scope(token, "requests:write")
    row = karaoke_requests.create_request(
        body.model_dump(),
        bg_tasks=bg_tasks,
        token=token,
        idempotency_key=(idempotency_key or "").strip() or None,
    )
    return karaoke_requests.public_view(row)


@router.get("/api/karaoke-requests", summary="Recent karaoke requests")
def list_karaoke_requests(
    request: Request,
    limit: int = Query(20, ge=1, le=50),
):
    token = _caller(request)
    if token:
        api_tokens.require_scope(token, "requests:read")
        karaoke_requests.check_poll_limit(str(token.get("id") or "studio"))
    return {
        "requests": [
            karaoke_requests.public_view(row) for row in karaoke_requests.list_requests(limit)
        ]
    }


@router.get("/api/karaoke-requests/{request_id}", summary="Poll a karaoke request")
def get_karaoke_request(request_id: str, request: Request):
    token = _caller(request)
    if token:
        api_tokens.require_scope(token, "requests:read")
        karaoke_requests.check_poll_limit(str(token.get("id") or "studio"))
    row = karaoke_requests.get_request(request_id)
    if row is None:
        raise HTTPException(status_code=404, detail="No karaoke request with that id.")
    return karaoke_requests.public_view(row)


@router.post(
    "/api/karaoke-requests/{request_id}/choice",
    summary="Pick one of the songs an ambiguous request listed",
)
def choose_karaoke_request(
    request_id: str,
    body: KaraokeRequestChoice,
    request: Request,
    bg_tasks: BackgroundTasks,
):
    token = _caller(request)
    if token:
        api_tokens.require_scope(token, "requests:write")
    created_by = (token or {}).get("name") or "Request"
    row = karaoke_requests.choose_candidate(
        request_id,
        url=body.url,
        index=body.index,
        bg_tasks=bg_tasks,
        created_by=created_by,
    )
    return karaoke_requests.public_view(row)
