"""Pick the song a karaoke request asked for.

Catalog search already prefers the released recording over live takes, covers and remixes.
A pasted link skips the search. When two songs are close, the caller can ask to be shown
the candidates instead of taking the best.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from backend.services import song_search
from backend.services.media_links import UnusableLink, parse_media_link

# How far ahead the top song must be, as a share of its own score, to count as a clear pick
CLEAR_LEAD = 0.12
# Below this the pick is reported as unsure even when it is the only one
SURE_SCORE = 40.0


@dataclass
class Candidate:
    title: str
    artist: str
    url: str
    duration: float | None = None
    score: float = 0.0
    versions: tuple[str, ...] = ()

    def public(self) -> dict[str, Any]:
        return {
            "title": self.title,
            "artist": self.artist,
            "url": self.url,
            "duration": self.duration,
            "score": round(self.score, 2),
            "versions": list(self.versions),
        }


@dataclass
class Resolution:
    status: str  # picked | needs_choice | none
    picked: Candidate | None = None
    candidates: list[Candidate] = field(default_factory=list)
    confidence: float = 0.0
    reason: str = ""
    source_url: str | None = None


def resolve_link(url: str) -> Resolution:
    """A source URL the caller already chose."""
    try:
        link = parse_media_link(url)
    except UnusableLink as exc:
        return Resolution(status="none", reason=str(exc) or "That link is not one song.")
    if link is None:
        return Resolution(status="none", reason="That link is not a song this studio can make.")
    picked = Candidate(title="", artist="", url=link.url, score=100.0)
    return Resolution(
        status="picked",
        picked=picked,
        candidates=[picked],
        confidence=1.0,
        reason="Started from the link you sent.",
        source_url=link.url,
    )


def _from_song(song: song_search.Song) -> Candidate | None:
    url = song.url
    if not url:
        return None
    return Candidate(
        title=song.title,
        artist=song.artist,
        url=url,
        duration=song.duration,
        score=float(song.score or 0.0),
        versions=tuple(song.versions or ()),
    )


def resolve_query(query: str, *, ask: bool = False) -> Resolution:
    """Search the catalogs and pick, or ask when the top two are close."""
    clean = " ".join(str(query or "").split())
    if not clean:
        return Resolution(status="none", reason="Say which song to make.")
    outcome = song_search.search_songs(clean)
    candidates = [c for song in outcome.results if (c := _from_song(song))]
    if not candidates:
        if not outcome.sources:
            return Resolution(
                status="none",
                reason="The song catalogs did not answer. Try again, or send a song link.",
            )
        return Resolution(status="none", reason=f"No song matched “{clean}”.")

    top = candidates[0]
    second = candidates[1] if len(candidates) > 1 else None
    lead = 1.0 if second is None else max(0.0, (top.score - second.score) / max(top.score, 1.0))
    confidence = min(1.0, max(0.0, (top.score / 100.0) * 0.6 + lead * 0.4))
    close = second is not None and lead < CLEAR_LEAD
    unsure = top.score < SURE_SCORE or close

    if ask and unsure:
        return Resolution(
            status="needs_choice",
            picked=None,
            candidates=candidates[:5],
            confidence=round(confidence, 3),
            reason="Several songs match. Pick one, or send the request again with on_ambiguous=pick.",
        )

    reason = f"Picked {top.title} by {top.artist}."
    if close:
        reason += " Another song was close; send on_ambiguous=ask to choose."
    return Resolution(
        status="picked",
        picked=top,
        candidates=candidates[:5],
        confidence=round(confidence, 3),
        reason=reason,
        source_url=top.url,
    )
