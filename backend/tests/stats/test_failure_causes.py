"""A failed song's error text is read as one of a dozen causes, as the failed screen reads it."""

import pytest

from backend.services import failure_causes
from backend.services.failure_causes import cause, classify, step_words

# What yt-dlp, the song lookup, FFmpeg and the server itself really say
CASES = [
    ("Interrupted by a server restart", "restart"),
    ("That link is a live stream, which has no end to download.", "not_one_song"),
    (
        "This recording is 95 minutes long. The longest this server downloads is 60 minutes.",
        "not_one_song",
    ),
    ("The longest album this server downloads is 180 minutes.", "not_one_song"),
    ("This item holds 14 recordings. Open the one song you want.", "not_one_song"),
    ("The album this song came from is gone. Paste its link again.", "not_one_song"),
    ("Deezer has no song at that link.", "not_one_song"),
    ("ERROR: [youtube] abc: Requested format is not available", "youtube_format"),
    ("Could not find “Jolene” by Dolly Parton on YouTube. Try a link.", "no_match"),
    ("ERROR: [youtube] abc: Video unavailable. This video is private", "private"),
    ("ERROR: [youtube] abc: Sign in to confirm you’re not a bot", "youtube_sign_in"),
    ("ERROR: [youtube] abc: Sign in to confirm your age", "youtube_sign_in"),
    ("ERROR: [vimeo] 1: The web client only works when logged-in.", "site_sign_in"),
    ("ERROR: [youtube] abc: Video unavailable", "private"),
    ("The uploader has not made this video available in your country", "private"),
    ("[Errno 28] No space left on device", "disk"),
    ("This server is out of room. Tell the person who runs it.", "disk"),
    ("Stem separation failed: the worker ran out of memory", "separation"),
    ("Separated stem output files are invalid or empty", "separation"),
    ("FFmpeg could not read the file", "audio"),
    # YouTube turning the server away, not a download that did not get through
    ("ERROR: unable to download video data: HTTP Error 403: Forbidden", "youtube_format"),
    ("ERROR: [youtube] abc: This video is unavailable", "private"),
    ("ERROR: [youtube] abc: This video is not available", "private"),
    ("ERROR: [youtube] abc: This content isn’t available.", "private"),
    ("YouTube search failed: The read operation timed out", "youtube_search"),
    ("YouTube search failed: Unable to download API page: HTTP Error 403", "youtube_search"),
    ("YouTube search failed: Sign in to confirm you’re not a bot", "youtube_sign_in"),
    ("ERROR: [youtube] abc: Read timed out.", "network"),
    # The server's own deadline, not a lost connection
    (
        "The download took longer than 15 minutes and was stopped (DOWNLOAD_TIMEOUT_SEC)",
        "download_slow",
    ),
    ("KeyError: 'duration'", "other"),
    ("", "other"),
    (None, "other"),
]


@pytest.mark.parametrize(("error", "expected"), CASES)
def test_an_error_text_is_read_as_its_cause(error, expected):
    assert classify(error) == expected


def test_a_private_video_is_not_read_as_a_removed_one_or_a_download_that_timed_out():
    assert classify("Video unavailable. This video is private. Connection reset") == "private"


def test_only_what_the_server_can_fix_tells_the_owner():
    quiet = {c.id for c in (*failure_causes.CAUSES, failure_causes.OTHER) if not c.tells_owner}

    assert quiet == {"restart", "not_one_song", "private", "site_sign_in"}


def test_a_cause_this_version_does_not_know_is_something_else():
    assert cause("a later version's") is failure_causes.OTHER
    assert cause(None) is failure_causes.OTHER
    assert cause("disk").words == "The disk is full"


def test_every_step_a_song_is_made_in_has_words():
    from backend.background_jobs import BUSY_PIPELINE_STATES

    assert set(failure_causes.STEPS) == set(BUSY_PIPELINE_STATES)
    assert step_words("fetching_lyrics") == "finding the lyrics"
    assert step_words("ready") == step_words(None) == ""
