"""Lyric lines as the aligner leaves them, for tests of what happens after timing."""

from typing import Any


def timed_line(
    idx: int,
    text: str,
    start: float,
    end: float,
    method: str | None = "ctc",
    confidence: float | None = 0.9,
    **extra: Any,
) -> dict[str, Any]:
    """A line whose words share its span evenly, timed by ``method`` with ``confidence``
    (None leaves either out, as for a line timed by hand)."""
    words = text.split()
    step = (end - start) / len(words)
    line: dict[str, Any] = {
        "id": idx,
        "text": text,
        "start_time": start,
        "end_time": end,
        "words": [
            {"word": w, "start_time": start + i * step, "end_time": start + (i + 1) * step}
            for i, w in enumerate(words)
        ],
        **extra,
    }
    if method is not None:
        line["align_method"] = method
    if confidence is not None:
        line["confidence"] = confidence
    return line
