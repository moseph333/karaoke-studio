"""Transcripts as the transcribe worker writes them, for tests of what the server does with
what was heard. REAL is the worker's own output for a short recording of spoken words (the
"small" model on a CPU): three phrases with silence between them, the first said twice."""

from typing import Any

REAL: dict[str, Any] = {
    "version": 1,
    "model": "small",
    "language": "en",
    "language_probability": 0.933,
    "duration": 25.68,
    "device": "cpu",
    "seconds": 13.22,
    "segments": [
        {
            "start": 2.6,
            "end": 5.46,
            "text": "City lights are shining on the water tonight.",
            "words": [
                {"start": 2.6, "end": 3.28, "word": "City", "probability": 0.54},
                {"start": 3.28, "end": 3.66, "word": "lights", "probability": 0.8},
                {"start": 3.66, "end": 3.94, "word": "are", "probability": 0.993},
                {"start": 3.94, "end": 4.3, "word": "shining", "probability": 0.986},
                {"start": 4.3, "end": 4.58, "word": "on", "probability": 0.982},
                {"start": 4.58, "end": 4.72, "word": "the", "probability": 0.988},
                {"start": 4.72, "end": 5.02, "word": "water", "probability": 0.991},
                {"start": 5.02, "end": 5.46, "word": "tonight.", "probability": 0.99},
            ],
        },
        {
            "start": 13.6,
            "end": 15.96,
            "text": "We are dancing in the rain forever.",
            "words": [
                {"start": 13.6, "end": 14.28, "word": "We", "probability": 0.943},
                {"start": 14.28, "end": 14.42, "word": "are", "probability": 0.977},
                {"start": 14.42, "end": 14.76, "word": "dancing", "probability": 0.994},
                {"start": 14.76, "end": 15.06, "word": "in", "probability": 0.996},
                {"start": 15.06, "end": 15.22, "word": "the", "probability": 0.996},
                {"start": 15.22, "end": 15.44, "word": "rain", "probability": 0.987},
                {"start": 15.44, "end": 15.96, "word": "forever.", "probability": 0.983},
            ],
        },
        {
            "start": 20.06,
            "end": 22.98,
            "text": "City lights are shining on the water tonight.",
            "words": [
                {"start": 20.06, "end": 20.78, "word": "City", "probability": 0.345},
                {"start": 20.78, "end": 21.2, "word": "lights", "probability": 0.857},
                {"start": 21.2, "end": 21.48, "word": "are", "probability": 0.991},
                {"start": 21.48, "end": 21.84, "word": "shining", "probability": 0.992},
                {"start": 21.84, "end": 22.1, "word": "on", "probability": 0.974},
                {"start": 22.1, "end": 22.24, "word": "the", "probability": 0.986},
                {"start": 22.24, "end": 22.56, "word": "water", "probability": 0.991},
                {"start": 22.56, "end": 22.98, "word": "tonight.", "probability": 0.996},
            ],
        },
    ],
}


def heard_phrase(text: str, start: float, end: float, probability: float = 0.95) -> dict[str, Any]:
    """One phrase of a transcript: its words share the span evenly."""
    words = text.split()
    step = (end - start) / len(words)
    return {
        "start": start,
        "end": end,
        "text": text,
        "words": [
            {
                "start": round(start + i * step, 3),
                "end": round(start + (i + 1) * step, 3),
                "word": word,
                "probability": probability,
            }
            for i, word in enumerate(words)
        ],
    }


def transcript(*phrases: dict[str, Any], language: str = "en") -> dict[str, Any]:
    """A transcript of the given phrases (heard_phrase)."""
    return {
        "version": 1,
        "model": "large-v3",
        "language": language,
        "language_probability": 0.98,
        "duration": max((p["end"] for p in phrases), default=0.0) + 5.0,
        "device": "cuda",
        "segments": list(phrases),
    }


def heard_from_lines(
    lines: list[dict[str, Any]], mishear_every: int = 0, longest: float = 4.0
) -> dict[str, Any]:
    """A transcript of somebody singing ``lines`` (parsed LRC lines: text and start_time):
    each line is heard from its start until the next line's (``longest`` seconds at most).
    With ``mishear_every`` every that-many-th word is heard as another word."""
    phrases, count = [], 0
    for index, line in enumerate(lines):
        words = str(line.get("text") or "").split()
        if not words:
            continue
        start = float(line["start_time"])
        later = [float(x["start_time"]) for x in lines[index + 1 :] if x.get("text")]
        end = min(start + longest, later[0] if later else start + longest)
        said = []
        for word in words:
            count += 1
            said.append("zzz" if mishear_every and count % mishear_every == 0 else word)
        phrases.append(heard_phrase(" ".join(said), start, max(end, start + 0.2)))
    return transcript(*phrases)


def keep_heard(path, heard: dict[str, Any]) -> str:
    """Writes a vocal stem at ``path`` that the server holds ``heard`` for, as after a cloud
    separation. The file is not audio, so nothing is known about where the stem is loud and
    every heard word counts. Returns the path as text."""
    import json

    from backend.services import transcript_cache

    data = f"RIFF-stem-{path}".encode()
    with open(path, "wb") as handle:
        handle.write(data)
    assert transcript_cache.store(data, json.dumps(heard).encode()) is not None
    return str(path)
