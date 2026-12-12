"""Saved transcripts (backend.services.transcript_cache): keyed by the vocals' content, kept
from a cloud separation, and pruned to the most recently used."""

import json
import os

from backend import config
from backend.services import emission_cache, transcript_cache
from backend.tests.helpers.heard import REAL


def _bytes(transcript=REAL) -> bytes:
    return json.dumps(transcript).encode()


def test_a_transcript_is_kept_under_its_vocals_key_beside_the_emissions(tmp_path):
    vocals, moved = tmp_path / "vocals.wav", tmp_path / "moved.wav"
    vocals.write_bytes(b"RIFF-vocals")
    moved.write_bytes(b"RIFF-vocals")
    assert transcript_cache.load(vocals) is None
    kept = transcript_cache.store(b"RIFF-vocals", _bytes())
    assert kept == transcript_cache.path_for(vocals)
    assert kept.parent == config.DATA_DIR / "alignment_cache"
    assert kept.name.startswith(f"heard-v{transcript_cache.CACHE_VERSION}-")
    assert transcript_cache.load(vocals) == REAL
    assert transcript_cache.load(moved) == REAL  # moved or staged stems keep their transcript
    vocals.write_bytes(b"RIFF-new-vocals")
    assert transcript_cache.load(vocals) is None  # new stems never pick up an old one
    assert transcript_cache.load(tmp_path / "missing.wav") is None
    assert transcript_cache.load(None) is None


def test_only_transcripts_are_kept():
    assert transcript_cache.store(b"RIFF", b"<html>error</html>") is None
    assert transcript_cache.store(b"RIFF", _bytes({"version": 2, "segments": []})) is None
    assert transcript_cache.store(b"RIFF", _bytes({"version": 1})) is None
    assert transcript_cache.store(b"RIFF", _bytes([1, 2])) is None
    assert transcript_cache.store(b"", _bytes()) is None
    assert transcript_cache.store(b"RIFF", b"") is None
    assert not emission_cache.cache_dir().exists()


def test_a_damaged_file_reads_as_no_transcript(tmp_path):
    vocals = tmp_path / "vocals.wav"
    vocals.write_bytes(b"RIFF-vocals")
    transcript_cache.store(b"RIFF-vocals", _bytes()).write_text("{not json")
    assert transcript_cache.load(vocals) is None


def test_pruning_keeps_the_most_recently_used_and_leaves_emissions_alone(tmp_path):
    emission = emission_cache.cache_dir() / "mms_fa-v1-abc.npy"
    emission.parent.mkdir(parents=True, exist_ok=True)
    emission.write_bytes(b"\x93NUMPY")
    for i in range(4):
        path = transcript_cache.store(f"RIFF-{i}".encode(), _bytes())
        os.utime(path, (1000 + i, 1000 + i))
    transcript_cache.prune(keep=2)
    left = sorted(p.name for p in emission_cache.cache_dir().glob(transcript_cache.PATTERN))
    wanted = sorted(
        transcript_cache.path_for_digest(emission_cache.bytes_digest(f"RIFF-{i}".encode())).name
        for i in (2, 3)
    )
    assert left == wanted
    assert emission.exists()
