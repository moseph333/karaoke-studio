"""Passphrase auth and security headers, as pure ASGI middleware.

They replace two BaseHTTPMiddleware layers, which ran every request's endpoint in a task of
its own and passed each response body through an extra stream.
"""

import os
import re
import uuid

from fastapi import HTTPException as FastAPIHTTPException
from starlette.datastructures import MutableHeaders
from starlette.exceptions import HTTPException
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from backend import api_tokens, config, show_auth, show_join
from backend.auth import authenticate_request, get_client_ip, log_credential_rejection
from backend.http_delivery import cache_control_for
from backend.logging_setup import request_id_var
from backend.upload_utils import (
    MAX_BACKGROUND_UPLOAD_BYTES,
    MAX_INSTRUMENTAL_UPLOAD_BYTES,
    MAX_TRACK_UPLOAD_BYTES,
)

REQUEST_ID_HEADER = "X-Request-ID"
# An id a proxy already gave the request is kept if it looks like one
_REQUEST_ID_PATTERN = re.compile(r"[A-Za-z0-9-]{1,64}")


class RequestContext:
    """Gives each HTTP request an id: the X-Request-ID it came with (if it is 1-64 letters,
    digits and dashes) or a new one. The id tags the app's log lines while the request is
    handled, is kept in scope["state"]["request_id"] for the error handler, and is echoed in
    the response's X-Request-ID header."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        incoming = Request(scope).headers.get(REQUEST_ID_HEADER, "")
        request_id = incoming if _REQUEST_ID_PATTERN.fullmatch(incoming) else uuid.uuid4().hex[:12]
        scope.setdefault("state", {})["request_id"] = request_id

        async def send_with_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)[REQUEST_ID_HEADER] = request_id
            await send(message)

        token = request_id_var.set(request_id)
        try:
            await self.app(scope, receive, send_with_id)
        finally:
            request_id_var.reset(token)


class PassphraseAuth:
    """While APP_PASSWORD is set (read on each request), answers 401 to /api/ and /static/
    requests without a valid session. /api/auth stays open, GET /api/health for health
    checks and uptime monitors, and POST /api/client-errors so a page can report a browser
    failure; its POST form and /api/system/update can start a production update, so they
    need a session.

    Wrong credentials in headers or cookies count against the login rate limit, and a client
    IP over it gets a 429 with Retry-After before a guess is compared; a token that is still
    good gets through all the same (``auth.authenticate_request``). A 401 for cookie
    credentials also expires both session cookies, so a stale cookie counts once.

    A request without a session but with a show token (``show_auth``: a venue's sign-in, which
    only runs a show) goes through when it is one a show makes, and gets 403 otherwise. On a
    server with a show passphrase, what only a host screen or its remote asks of a night
    (``show_auth.HOSTS_ONLY``) needs that token from a request with a session too."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def _refuse(
        self, scope: Scope, receive: Receive, send: Send, status: int, detail: str, headers=None
    ):
        response = JSONResponse(status_code=status, content={"detail": detail}, headers=headers)
        await response(scope, receive, send)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        app_pwd = config.APP_PASSWORD
        if scope["type"] == "http":
            request = Request(scope)
            try:
                machine = api_tokens.authenticate(request)
            except HTTPException as exc:
                await self._refuse(scope, receive, send, exc.status_code, exc.detail, exc.headers)
                return
            if machine is not None:
                if api_tokens.allows(scope["method"], scope["path"]):
                    scope.setdefault("state", {})["api_token"] = machine
                    await self.app(scope, receive, send)
                    return
                await self._refuse(scope, receive, send, 403, api_tokens.TOKEN_ONLY_DETAIL)
                return
        if scope["type"] == "http" and app_pwd:
            path = scope["path"]
            # /api/auth/* exactly: a later route that merely starts with "/api/auth" (say
            # /api/authors) stays behind the passphrase
            is_public_api = (
                path == "/api/auth"
                or path.startswith("/api/auth/")
                or (path == "/api/health" and scope["method"] in ("GET", "HEAD"))
                # A stage window and a page that crashed before sign-in still report errors
                or (path == "/api/client-errors" and scope["method"] == "POST")
            )
            protected = (path.startswith("/api/") and not is_public_api) or path.startswith(
                "/static/"
            )
            if protected:
                request = Request(scope)
                try:
                    authenticated, stale_cookie = authenticate_request(request, app_pwd)
                except HTTPException as exc:
                    limited = JSONResponse(
                        status_code=exc.status_code,
                        content={"detail": exc.detail},
                        headers=exc.headers,
                    )
                    await limited(scope, receive, send)
                    return
                if (
                    authenticated
                    and show_auth.enabled()
                    and show_auth.needs_show_sign_in(scope["method"], path)
                ):
                    # A night is the show sign-in's: the studio's does not make its host
                    try:
                        hosts = show_auth.holds_token(request)
                    except HTTPException as exc:
                        limited = JSONResponse(
                            status_code=exc.status_code,
                            content={"detail": exc.detail},
                            headers=exc.headers,
                        )
                        await limited(scope, receive, send)
                        return
                    if not hosts:
                        # 403, not 401: a 401 would sign the studio out of its own library
                        needed = JSONResponse(
                            status_code=403,
                            content={"detail": show_auth.NEEDS_SHOW_DETAIL},
                            headers={show_auth.NEEDS_SHOW_HEADER: "needed"},
                        )
                        await needed(scope, receive, send)
                        return
                if not authenticated:
                    # A venue's sign-in: it runs a show and reads the library, nothing else
                    try:
                        show_only = show_auth.holds_token(request)
                    except HTTPException as exc:
                        limited = JSONResponse(
                            status_code=exc.status_code,
                            content={"detail": exc.detail},
                            headers=exc.headers,
                        )
                        await limited(scope, receive, send)
                        return
                    if show_only:
                        if show_auth.allows(scope["method"], path):
                            await self.app(scope, receive, send)
                            return
                        # 403, not 401: the host screen takes a 401 to mean it was signed out
                        refused = JSONResponse(
                            status_code=403, content={"detail": show_auth.SHOW_ONLY_DETAIL}
                        )
                        await refused(scope, receive, send)
                        return
                    # A guest in the room, with the code from the venue's QR: it signs up
                    # for a song and reads the line, nothing else. Feedback is the one
                    # note a guest may leave for the person who runs the server
                    guest_feedback = path == "/api/feedback" and scope["method"] == "POST"
                    if show_join.allows(scope["method"], path) or guest_feedback:
                        try:
                            guest = show_join.holds_code(request)
                        except HTTPException as exc:
                            limited = JSONResponse(
                                status_code=exc.status_code,
                                content={"detail": exc.detail},
                                headers=exc.headers,
                            )
                            await limited(scope, receive, send)
                            return
                        if guest:
                            await self.app(scope, receive, send)
                            return
                        if show_join.presented(request):
                            # A code that is not in use says so; it is not a studio sign-in
                            # that ended
                            ended = JSONResponse(
                                status_code=403, content={"detail": show_join.ENDED_DETAIL}
                            )
                            await ended(scope, receive, send)
                            return
                    if _presents_credentials(request):
                        log_credential_rejection(get_client_ip(request))
                    response = JSONResponse(
                        status_code=401, content={"detail": "Invalid or missing studio passphrase"}
                    )
                    if stale_cookie:
                        response.delete_cookie("session_token")
                        response.delete_cookie("karaoke_token")
                    await response(scope, receive, send)
                    return
        await self.app(scope, receive, send)


def _presents_credentials(request: Request) -> bool:
    """Whether a refused request carried any credential (one without is a client that has not
    signed in yet, which is not worth a log line)."""
    headers = request.headers
    return bool(
        headers.get("x-session-token")
        or headers.get("x-app-password")
        or (headers.get("authorization") or "").startswith("Bearer ")
        or request.cookies.get("session_token")
        or request.cookies.get("karaoke_token")
    )


# Answered whatever ALLOWED_HOSTS says: a rebinding attack needs a name the attacker owns,
# and the container's health check asks localhost
_LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})


def host_allowed(host_header: str, allowed: list[str]) -> bool:
    """Whether a Host header (port and IPv6 brackets ignored) is one of the allowed names; a
    "*.example.com" entry matches example.com's subdomains. An empty list allows any."""
    if not allowed:
        return True
    host = host_header.strip().lower()
    if host.startswith("["):
        host = host[1 : host.find("]")] if "]" in host else host
    elif host.count(":") == 1:
        host = host.split(":", 1)[0]
    if host in _LOOPBACK_HOSTS:
        return True
    for pattern in allowed:
        if pattern.startswith("*.") and host.endswith(pattern[1:]) and host != pattern[2:]:
            return True
        if host == pattern:
            return True
    return False


class AllowedHosts:
    """With ALLOWED_HOSTS set (read on each request), answers 400 to a request whose Host
    header names another host, so a website that rebinds its own DNS name to this server
    cannot read or drive the API (which, without a passphrase, needs no credentials)."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and config.ALLOWED_HOSTS:
            host = Request(scope).headers.get("host", "")
            if not host_allowed(host, config.ALLOWED_HOSTS):
                response = JSONResponse(status_code=400, content={"detail": "Invalid host header"})
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


# Multipart framing and the form's other fields on top of the file itself
_UPLOAD_SLACK_BYTES = 1024 * 1024
_UPLOAD_LIMITS = {
    "/api/upload-track": MAX_TRACK_UPLOAD_BYTES,
    "/api/upload-audio": MAX_TRACK_UPLOAD_BYTES,
    "/api/upload-instrumental": MAX_INSTRUMENTAL_UPLOAD_BYTES,
    "/api/upload-background": MAX_BACKGROUND_UPLOAD_BYTES,
}
BODY_TOO_LARGE_DETAIL = "The request is too large."


def body_limit_for(path: str) -> int:
    """The largest body a request to path may send: an upload route's own file limit plus
    1 MB, else MAX_JSON_BODY_MB (read on each request)."""
    upload_limit = _UPLOAD_LIMITS.get(path)
    if upload_limit is not None:
        return upload_limit + _UPLOAD_SLACK_BYTES
    return int(config.MAX_JSON_BODY_MB * 1024 * 1024)


class BodyLimit:
    """Answers 413 to a request whose body is larger than body_limit_for(path).

    A Content-Length over the limit is refused before anything is read. A body without one
    (chunked) is counted as the app reads it, and reading past the limit raises the 413.
    Without this, Starlette spooled a whole multipart upload to disk, and parsed a JSON body
    of any size in memory, before a route could look at its size."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = body_limit_for(scope["path"])
        declared = Request(scope).headers.get("content-length")
        if declared is not None and declared.strip().isdigit() and int(declared) > limit:
            response = JSONResponse(status_code=413, content={"detail": BODY_TOO_LARGE_DETAIL})
            await response(scope, receive, send)
            return

        received = 0

        async def counting_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    # FastAPI re-raises an HTTPException met while it reads the body
                    raise FastAPIHTTPException(status_code=413, detail=BODY_TOO_LARGE_DETAIL)
            return message

        await self.app(scope, counting_receive, send)


# For API and media responses: nothing they return may run as a page. An uploaded backdrop or
# a JSON body opened directly in a tab then renders inert, in a sandbox with no script.
API_AND_MEDIA_CSP = "default-src 'none'; frame-ancestors 'none'; sandbox"
# The studio's own pages may ask for the microphone (practice shows a singer's pitch, which
# is worked out in the browser and sent nowhere); no page it embeds may. The studio uses none
# of the rest, and a script that got in could not ask for them either
PERMISSIONS_POLICY = "camera=(), microphone=(self), geolocation=(), payment=(), usb=()"
# The interactive API reference loads its viewer script, so it is not sandboxed
_CSP_EXEMPT_PATHS = frozenset({"/api/docs"})

# For the studio's own pages (the built frontend: the studio, a stage window, a show). Script
# runs only from this server's files and from YouTube, whose player a show's karaoke videos
# use, so text that got into the page (a song title, a lyric line, a search result) cannot
# run as script, load a plugin, change where the page's links and forms point, or send what
# the page knows to another server with fetch. Images and sound may come from any https
# host: search results show the catalogs' artwork and play their previews. Styles are not
# restricted further, since the boot shell in index.html is styled inline.
PAGE_CSP = "; ".join(
    (
        "default-src 'self'",
        "script-src 'self' https://www.youtube.com",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "media-src 'self' blob: https:",
        "font-src 'self' data:",
        "connect-src 'self'",
        "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
        "worker-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    )
)
# The page the service worker shows without a connection reloads itself from an inline
# script and an onclick, and holds nothing of the library
_PAGE_CSP_EXEMPT_PATHS = frozenset({"/offline.html"})


def page_csp() -> str:
    """The Content-Security-Policy for the studio's pages: PAGE_CSP, or the text of
    PAGE_CONTENT_SECURITY_POLICY when that is set (read on each request), where "off" sends
    none. The setting is there so an owner can loosen or drop the policy from .env the day
    something the page loads moves, without waiting for a release."""
    override = os.getenv("PAGE_CONTENT_SECURITY_POLICY", "").strip()
    if not override:
        return PAGE_CSP
    if override.lower() in ("off", "none", "0", "false"):
        return ""
    return override


def _wants_inert_csp(path: str) -> bool:
    return (path.startswith("/api/") or path.startswith("/static/")) and (
        path not in _CSP_EXEMPT_PATHS
    )


def _is_studio_page(path: str, headers: MutableHeaders) -> bool:
    """Whether a response is one of the frontend's HTML pages. Only documents get the page
    policy: on sw.js it would become the service worker's own."""
    if path.startswith("/api/") or path.startswith("/static/"):
        return False
    if path in _PAGE_CSP_EXEMPT_PATHS:
        return False
    return headers.get("content-type", "").lower().startswith("text/html")


class SecurityHeaders:
    """nosniff, frame, referrer, permissions and opener headers on every response, a
    Content-Security-Policy that sandboxes API and media responses and one that lets the
    studio's own pages run only this server's script (page_csp()), plus the Cache-Control of
    cache_control_for() when the response sets none."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = scope["path"]

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["X-Content-Type-Options"] = "nosniff"
                headers["X-Frame-Options"] = "DENY"
                headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
                headers["Permissions-Policy"] = PERMISSIONS_POLICY
                headers["Cross-Origin-Opener-Policy"] = "same-origin"
                if "content-security-policy" not in headers:
                    if _wants_inert_csp(path):
                        headers["Content-Security-Policy"] = API_AND_MEDIA_CSP
                    elif _is_studio_page(path, headers):
                        policy = page_csp()
                        if policy:
                            headers["Content-Security-Policy"] = policy
                cache_control = cache_control_for(path, message["status"])
                if cache_control and "cache-control" not in headers:
                    headers["Cache-Control"] = cache_control
            await send(message)

        await self.app(scope, receive, send_with_headers)
