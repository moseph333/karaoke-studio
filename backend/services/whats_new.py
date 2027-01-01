"""Release notes for the studio's What's new page, read from CHANGELOG.md.

release-please writes the changelog on every release: a heading per version, then Features
and Bug Fixes as lists, each line ending in a commit-hash link. The same change is listed
twice when a pull request's commits and its merge both match, so a line is kept once, by
its wording. Chores, docs and other noise stay out. Conventional-commit scopes become short
labels (`**stems:**` → `Stems:`), and the hash links are stripped.

The file is read from the repository root (the image copies it there). A missing or
unreadable file is an empty list, never an error: the page can say there is nothing to show.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

from backend.config import BASE_DIR

CHANGELOG_PATH = BASE_DIR / "CHANGELOG.md"

_RELEASE = re.compile(r"^## \[(\d+\.\d+\.\d+)\](?:\([^)]+\))? \((\d{4}-\d{2}-\d{2})\)\s*$")
_SECTION = re.compile(r"^### (.+?)\s*$")
_ITEM = re.compile(r"^\* (.+)$")
_HASH_LINK = re.compile(r"\s*\(\[[0-9a-f]+\]\([^)]+\)\)\s*$", re.IGNORECASE)
_MD_LINK = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_SCOPE = re.compile(r"^\*\*([^*]+):\*\*\s*")
_SPACE = re.compile(r"\s+")

# Sections the page shows. Anything else (chores, docs, CI) is left out.
_SECTIONS = {
    "features": "features",
    "bug fixes": "fixes",
}

# Conventional-commit scopes as a singer would name them. An unknown scope is title-cased.
SCOPE_LABELS = {
    "a11y": "Accessibility",
    "admin": "Owner",
    "albums": "Albums",
    "album": "Albums",
    "alerts": "Alerts",
    "alignment": "Lyrics",
    "api": "API",
    "app": "App",
    "auth": "Sign-in",
    "checkup": "Check-up",
    "chords": "Chords",
    "cloud": "Cloud",
    "copy": "Wording",
    "dialog": "Dialogs",
    "dialogs": "Dialogs",
    "disk": "Disk",
    "docs": "Docs",
    "download": "Download",
    "downloader": "Download",
    "duet": "Duet",
    "edit": "Editor",
    "editor": "Editor",
    "errors": "Errors",
    "export": "Export",
    "fonts": "Fonts",
    "guidance": "Guidance",
    "guide": "Guide",
    "health": "Health",
    "help": "Help",
    "home": "Home",
    "input": "Input",
    "intake": "Intake",
    "jobs": "Jobs",
    "join": "Guests",
    "library": "Library",
    "links": "Links",
    "listening": "Lyrics",
    "logging": "Logs",
    "logs": "Logs",
    "look": "Look",
    "lookup": "Lookup",
    "loop": "Song loop",
    "loops": "Song loop",
    "lyrics": "Lyrics",
    "media": "Media",
    "menu": "Menu",
    "metadata": "Details",
    "mix": "Mix",
    "palette": "Palette",
    "parts": "Vocal parts",
    "practice": "Practice",
    "processing": "Processing",
    "projects": "Library",
    "pwa": "App",
    "remote": "Remote",
    "render": "Export",
    "reports": "Feedback",
    "requests": "Requests",
    "search": "Search",
    "security": "Security",
    "separation": "Stems",
    "server": "Server",
    "settings": "Settings",
    "sheet": "Sheet",
    "shortcuts": "Shortcuts",
    "show": "Show",
    "sign-in": "Sign-in",
    "stage": "Stage",
    "stats": "Stats",
    "stems": "Stems",
    "store": "Library",
    "studio": "Studio",
    "subtitles": "Subtitles",
    "sync": "Lyrics",
    "theme": "Look",
    "timeline": "Timeline",
    "tools": "Tools",
    "touch": "Touch",
    "transport": "Player",
    "ui": "Studio",
    "update": "Updates",
    "updater": "Updates",
    "updates": "Updates",
    "upload": "Upload",
    "visualizer": "Stage",
    "vocal-range": "Vocal range",
    "voices": "Voices",
    "waveform": "Player",
    "youtube": "YouTube",
}


@dataclass(frozen=True)
class WhatsNewItem:
    """One feature or fix, already worded for the page."""

    text: str


@dataclass
class WhatsNewRelease:
    """One released version: its features and its fixes, newest first in the list."""

    version: str
    date: str
    features: list[WhatsNewItem] = field(default_factory=list)
    fixes: list[WhatsNewItem] = field(default_factory=list)


@dataclass
class WhatsNewNotes:
    """Every release the changelog holds that has a feature or a fix to show."""

    releases: list[WhatsNewRelease] = field(default_factory=list)


_cached: tuple[float, WhatsNewNotes] | None = None


def forget() -> None:
    """Drop the notes kept from the last read (tests, and a changelog that changed)."""
    global _cached
    _cached = None


def notes_from_file(path: Path | None = None) -> WhatsNewNotes:
    """The notes of `path` (the repo's CHANGELOG.md by default), read again when it changes."""
    global _cached
    changelog = path or CHANGELOG_PATH
    try:
        mtime = changelog.stat().st_mtime
        text = changelog.read_text(encoding="utf-8")
    except OSError:
        return WhatsNewNotes()
    if path is None and _cached is not None and _cached[0] == mtime:
        return _cached[1]
    notes = parse_changelog(text)
    if path is None:
        _cached = (mtime, notes)
    return notes


def parse_changelog(text: str) -> WhatsNewNotes:
    """The releases in a release-please changelog, newest first."""
    releases: list[WhatsNewRelease] = []
    current: WhatsNewRelease | None = None
    bucket: str | None = None
    seen: dict[str, set[str]] = {"features": set(), "fixes": set()}

    def close() -> None:
        nonlocal current, bucket, seen
        if current and (current.features or current.fixes):
            releases.append(current)
        current = None
        bucket = None
        seen = {"features": set(), "fixes": set()}

    for raw in text.splitlines():
        heading = _RELEASE.match(raw)
        if heading:
            close()
            current = WhatsNewRelease(version=heading.group(1), date=heading.group(2))
            continue
        if current is None:
            continue
        section = _SECTION.match(raw)
        if section:
            bucket = _SECTIONS.get(section.group(1).strip().lower())
            continue
        item = _ITEM.match(raw)
        if not item or bucket is None:
            continue
        cleaned = _clean_item(item.group(1))
        if cleaned is None:
            continue
        key = _normalize(cleaned)
        if key in seen[bucket]:
            continue
        seen[bucket].add(key)
        getattr(current, bucket).append(WhatsNewItem(text=cleaned))

    close()
    return WhatsNewNotes(releases=releases)


def _clean_item(raw: str) -> str | None:
    """A changelog line as the page shows it, or None when nothing is left."""
    text = _HASH_LINK.sub("", raw).strip()
    text = _MD_LINK.sub(r"\1", text).strip()
    if not text:
        return None
    scope = ""
    matched = _SCOPE.match(text)
    if matched:
        scope = matched.group(1).strip()
        text = text[matched.end() :].strip()
    if not text:
        return None
    text = text[0].upper() + text[1:]
    if scope:
        return f"{_scope_label(scope)}: {text}"
    return text


def _scope_label(scope: str) -> str:
    known = SCOPE_LABELS.get(scope.lower())
    if known:
        return known
    return scope.replace("-", " ").replace("_", " ").title()


def _normalize(text: str) -> str:
    return _SPACE.sub(" ", text).strip().lower()
