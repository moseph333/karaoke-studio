"""Who sings a song at a show: one singer, or the several of a duet or a group.

A queue entry has a ``singer``, the one it was signed up by, and may have ``partners``, the
others who sing it with them (``utils/showQueue.ts`` on the host screen, which decides the
order and counts a duet as a turn for each of its singers). The server only keeps and reads
them: it bills an entry by all its names where a guest's phone lists the line (``billed``),
and writes a song down for each of its singers (``services/show_history``,
``services/show_stats``), so a duet is in both partners' songs.

Nothing here imports the rest of the app: the request models clean partners with it.
"""

from __future__ import annotations

from typing import Any

from backend.shared_assets import load

# How many people can sing a song with the singer it was signed up by
# (backend/assets/shared/show_line.json, which the host screen and a guest's page read too)
PARTNERS_MAX: int = load("show_line")["partners_max"]
# The longest name kept (``show_night.SINGER_MAX``, ``utils/showQueue.ts``)
NAME_MAX = 40


def _name(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    return " ".join(value.split())[:NAME_MAX].strip()


def singer_key(name: Any) -> str:
    """What makes two names one singer: the name, whatever its capitals and spacing."""
    return _name(name).casefold()


def clean_partners(value: Any, singer: Any = "") -> list[str]:
    """Who sings a song with its ``singer``, among whatever was sent or stored: names, each
    once, never the singer's own, PARTNERS_MAX at most. Anything that is not a list of
    names is nobody: a song sung alone."""
    if not isinstance(value, list | tuple):
        return []
    taken = {singer_key(singer)}
    partners: list[str] = []
    for item in value:
        name = _name(item)
        key = name.casefold()
        if not name or key in taken or len(partners) >= PARTNERS_MAX:
            continue
        taken.add(key)
        partners.append(name)
    return partners


def singers_of(entry: dict[str, Any]) -> list[str]:
    """Everybody who sings a queue entry, a sign-up or a song of the history: its singer
    first, then the partners."""
    singer = _name(entry.get("singer"))
    return [name for name in (singer, *clean_partners(entry.get("partners"), singer)) if name]


def join_names(names: list[str]) -> str:
    """Names as they are said together: "Ana", "Ana & Bo", "Ana, Bo & Cy"."""
    if len(names) <= 2:
        return " & ".join(names)
    return f"{', '.join(names[:-1])} & {names[-1]}"


def billed(entry: dict[str, Any]) -> str:
    """How an entry is called: its singer, with the partners of a duet or a group."""
    return join_names(singers_of(entry)) or str(entry.get("singer") or "")
