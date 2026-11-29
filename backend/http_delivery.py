"""Compression and cache headers for HTTP responses.

API JSON, the page and the built frontend's scripts and styles are gzipped; media under
/static, the audio stem downloads and the backdrop and cover images are not (they are already
compressed or streamed by byte range, and older Starlette versions would compress them too).
Vite's hashed assets never change, so browsers may keep them for a year, while the page itself
is revalidated so a new build is picked up, as are the service worker and manifest of the
installed app.

Starlette's FileResponse names a file's version (ETag) but sends the whole file again to a
browser that already holds that version. `kept_file_response` answers such a request with
304, for the images a route makes and keeps under a name that changes with their content.
"""

from pathlib import Path

from starlette.middleware.gzip import GZipMiddleware
from starlette.requests import Request
from starlette.responses import FileResponse, Response
from starlette.types import ASGIApp, Receive, Scope, Send

IMMUTABLE_ASSET_CACHE = "public, max-age=31536000, immutable"
# Revalidated on every load: the page, and the files an installed app must see change soon
# (the service worker, its offline page and the web app manifest)
NO_CACHE_PATHS = frozenset(("/", "/index.html", "/sw.js", "/offline.html", "/manifest.json"))


# The page itself, a few kB of HTML that every visit asks for again
PAGE_PATHS = frozenset(("/", "/index.html"))


def compressible_path(path: str) -> bool:
    if path.startswith("/assets/") or path in PAGE_PATHS:
        return True
    return (
        path.startswith("/api/")
        and "/export/audio/" not in path
        and not path.endswith(("/backdrop", "/cover"))
    )


def cache_control_for(path: str, status_code: int) -> str | None:
    """The Cache-Control a frontend response should carry, or None to leave it unset."""
    if status_code != 200:
        return None  # never let a browser keep a missing asset for a year
    if path.startswith("/assets/"):
        return IMMUTABLE_ASSET_CACHE
    if path in NO_CACHE_PATHS:
        return "no-cache"
    return None


def _holds_version(if_none_match: str | None, etag: str) -> bool:
    """Whether an If-None-Match header names etag (weak comparison, as GET asks for)."""
    if not if_none_match:
        return False
    names = [name.strip().removeprefix("W/") for name in if_none_match.split(",")]
    return "*" in names or etag in names


def kept_file_response(
    request: Request, path: Path, media_type: str, cache_control: str
) -> Response:
    """The file at path, or 304 with no body when the browser says it holds this version.

    For a file whose name changes whenever its content does (a digest of what it was made
    from is part of the name), so the name is the version.
    """
    etag = f'"{path.name}"'
    headers = {"Cache-Control": cache_control, "ETag": etag}
    if _holds_version(request.headers.get("if-none-match"), etag):
        return Response(status_code=304, headers=headers)
    return FileResponse(path, media_type=media_type, headers=headers)


class CompressTextResponses:
    """Applies GZipMiddleware to the paths that compressible_path() accepts."""

    def __init__(self, app: ASGIApp, minimum_size: int = 1024) -> None:
        self.app = app
        self.gzip = GZipMiddleware(app, minimum_size=minimum_size)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and compressible_path(scope["path"]):
            await self.gzip(scope, receive, send)
        else:
            await self.app(scope, receive, send)
