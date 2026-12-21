"""Whose song it is: who may rename or delete a song.

The studio has no accounts. A song carries the nickname it was made under (``created_by``),
and a request says which nickname it comes from, so this is a guard against a slip and
against a friend tidying up somebody else's songs, not against somebody who signs in under
another person's nickname: whoever uses a nickname is that person here, as with favourites.

A song may be renamed or deleted by the nickname that made it and by the server's owner (a
request that carries the admin unlock, ``admin_auth``). The demo song is nobody's, so anybody
may remove it. A request that names nobody comes from "Friend", the nickname of a studio
that asks for none: on a server without a passphrase everybody is Friend and every song is
theirs, as before.
"""

from fastapi import HTTPException, Request

from backend import admin_auth

DEFAULT_NAME = "Friend"


def _clean(name: object) -> str:
    return " ".join(str(name or "").split())


def maker(proj: dict) -> str:
    """The nickname the song was made under, as it was given."""
    return _clean(proj.get("created_by")) or DEFAULT_NAME


def _same(one: str, other: str) -> bool:
    return _clean(one).casefold() == _clean(other).casefold()


def _is_owner(request: Request) -> bool:
    """Whether the request carries the server owner's unlock. Asked only of a request that
    presents one: the admin limit must not turn a friend's refusal into a 429."""
    headers = request.headers
    if not admin_auth.enabled():
        return False
    if not (headers.get(admin_auth.TOKEN_HEADER) or headers.get(admin_auth.PASSWORD_HEADER)):
        return False
    return admin_auth.is_admin(request)


def may_change(proj: dict, user: str | None, request: Request) -> bool:
    """Whether the request may rename or delete the song."""
    from backend.demo_song import DEMO_ID

    if proj.get("id") == DEMO_ID:
        return True
    if _same(user or DEFAULT_NAME, maker(proj)):
        return True
    return _is_owner(request)


def refusal(proj: dict, doing: str) -> str:
    """Why somebody else's song was not changed; ``doing`` is "rename" or "delete"."""
    name = maker(proj)
    return f"{name} made this song. Only {name} or the person who runs this server can {doing} it."


def require(proj: dict, user: str | None, request: Request, doing: str) -> None:
    """403 unless the request may rename or delete the song. Never 401, which would sign a
    browser out of the studio."""
    if not may_change(proj, user, request):
        raise HTTPException(status_code=403, detail=refusal(proj, doing))


def who(user: str | None, request: Request) -> str:
    """Who a change is from, for the log: the nickname, and whether as the owner."""
    name = _clean(user) or DEFAULT_NAME
    owner = admin_auth.enabled() and bool(
        request.headers.get(admin_auth.TOKEN_HEADER)
        or request.headers.get(admin_auth.PASSWORD_HEADER)
    )
    return f"{name} (as the owner)" if owner else name
