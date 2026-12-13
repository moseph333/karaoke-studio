"""Server capability discovery for the studio UI."""

from fastapi import APIRouter

from backend.schemas import YouTubeStatus
from backend.services import youtube_health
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
