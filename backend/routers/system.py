"""Server capability discovery for the studio UI."""

from fastapi import APIRouter

from backend.schemas import WhatsNewItem, WhatsNewNotes, WhatsNewRelease, YouTubeStatus
from backend.services import whats_new, youtube_health
from backend.services.capabilities import get_capabilities

router = APIRouter(tags=["system"])


@router.get("/api/capabilities")
def capabilities():
    """Separation presets and the lyric alignment engine, with reasons when one cannot run."""
    return get_capabilities()


@router.get("/api/youtube/status", response_model=YouTubeStatus)
def youtube_status() -> YouTubeStatus:
    """Whether YouTube downloads and searches are failing here now, so the home screen can
    point to an uploaded file or the demo song before somebody pastes a link that will fail."""
    return YouTubeStatus(
        downloads_failing=youtube_health.is_failing("song"),
        search_failing=youtube_health.is_failing("search"),
    )


@router.get("/api/whats-new", response_model=WhatsNewNotes)
def whats_new_notes() -> WhatsNewNotes:
    """Release notes from CHANGELOG.md, for the studio's What's new page and banner."""
    notes = whats_new.notes_from_file()
    return WhatsNewNotes(
        releases=[
            WhatsNewRelease(
                version=release.version,
                date=release.date,
                features=[WhatsNewItem(text=item.text) for item in release.features],
                fixes=[WhatsNewItem(text=item.text) for item in release.fixes],
            )
            for release in notes.releases
        ]
    )
