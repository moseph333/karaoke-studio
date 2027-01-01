"""Release notes read from CHANGELOG.md for the What's new page.

The changelog is written by release-please: a heading per version, Features and Bug Fixes
as lists, commit hashes as links. The same change is listed twice when a PR's commits and
its merge both match, so the parser keeps one of each. Chores and other noise stay out.
"""

from pathlib import Path

from backend.services.whats_new import notes_from_file, parse_changelog

FIXTURE = Path(__file__).resolve().parents[1] / "helpers" / "whats_new_changelog.md"


def test_releases_are_newest_first_with_version_and_date():
    notes = parse_changelog(FIXTURE.read_text(encoding="utf-8"))

    assert [release.version for release in notes.releases] == ["2.2.0", "2.1.0", "2.0.0"]
    assert notes.releases[0].date == "2026-12-31"
    assert notes.releases[1].date == "2026-12-24"


def test_features_and_fixes_are_kept_and_chores_are_left_out():
    notes = parse_changelog(FIXTURE.read_text(encoding="utf-8"))
    latest = notes.releases[0]

    assert [item.text for item in latest.features] == [
        "Stems: Add an optional Stem Fission separation worker",
        "Requests: Make a karaoke song from a plain-language request",
        "Keep lyric and mix work from being lost",
    ]
    assert [item.text for item in latest.fixes] == [
        "Cloud: Install CUDA 12 cuBLAS so GPU transcripts can load",
        "Show: Keep the room's host across a server restart",
    ]
    joined = " ".join(item.text for item in latest.features + latest.fixes)
    assert "ruff" not in joined
    assert "Documentation" not in joined


def test_duplicate_lines_are_kept_once():
    notes = parse_changelog(FIXTURE.read_text(encoding="utf-8"))
    latest = notes.releases[0]

    fission = [item for item in latest.features if "plain-language request" in item.text]
    cublas = [item for item in latest.fixes if "CUDA 12 cuBLAS" in item.text]
    assert len(fission) == 1
    assert len(cublas) == 1


def test_commit_hashes_and_links_are_stripped():
    notes = parse_changelog(FIXTURE.read_text(encoding="utf-8"))
    texts = [
        item.text for release in notes.releases for item in (*release.features, *release.fixes)
    ]

    assert all("http" not in text for text in texts)
    assert all("cca958e" not in text for text in texts)
    assert all("](" not in text for text in texts)


def test_a_release_with_only_fixes_has_an_empty_feature_list():
    notes = parse_changelog(FIXTURE.read_text(encoding="utf-8"))
    only_fixes = notes.releases[1]

    assert only_fixes.features == []
    assert [item.text for item in only_fixes.fixes] == [
        "Lyrics: Keep the right words when a note is cut from a line"
    ]


def test_a_release_with_only_features_has_an_empty_fix_list():
    notes = parse_changelog(FIXTURE.read_text(encoding="utf-8"))
    only_features = notes.releases[2]

    assert [item.text for item in only_features.features] == ["Show: A night that holds"]
    assert only_features.fixes == []


def test_an_empty_or_unreadable_changelog_gives_no_releases():
    assert parse_changelog("").releases == []
    assert parse_changelog("# Changelog\n\nNothing released yet.\n").releases == []


def test_notes_from_a_missing_file_are_empty(tmp_path):
    notes = notes_from_file(tmp_path / "missing.md")

    assert notes.releases == []
