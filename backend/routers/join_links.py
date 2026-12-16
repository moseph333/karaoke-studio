"""A guest's sign-up address, typed with a slip.

The TV and the paper slips say "or type this address": the site, ``/?join=`` and the
venue's code. A guest who leaves out the question mark (``/join=CODE``), writes it as a
path (``/join/CODE``, ``/j/CODE``) or puts the code after ``/join?`` asked for a file the
built frontend does not have, and was shown the raw text ``{"detail":"Not Found"}`` on a
white page. These addresses now lead to the sign-up page.

Nothing here reads a night or checks the code: it is cleaned of the spaces and dashes
people type into eight letters and handed to the page, which asks the server as it always
does. The routes are not under ``/api``, so no passphrase is asked for (a guest has none),
and they answer nothing but a redirect to this site's own front page.
"""

import re

from fastapi import APIRouter, Request
from fastapi.responses import RedirectResponse

router = APIRouter(include_in_schema=False)

# What the page itself takes for a code (frontend/src/utils/joinLink.ts)
_CODE = re.compile(r"[A-Za-z0-9]{4,16}")


def _sign_up_page(typed: str) -> RedirectResponse:
    """The sign-up page for what was typed, or the front page when that is no code."""
    code = re.sub(r"[\s-]", "", typed)
    if _CODE.fullmatch(code):
        return RedirectResponse(f"/?join={code.upper()}", status_code=307)
    return RedirectResponse("/", status_code=307)


@router.get("/join/{code}")
@router.get("/join={code}")
@router.get("/j/{code}")
def typed_as_a_path(code: str):
    return _sign_up_page(code)


@router.get("/join")
def typed_after_join(request: Request):
    # "/join?CODE", or "/join?code=CODE": whatever follows the question mark
    typed = request.url.query
    return _sign_up_page(typed.split("=", 1)[1] if "=" in typed else typed)
