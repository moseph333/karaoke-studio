"""The demo tune: a minute of music the studio makes itself, so a song can be opened without
downloading or separating anything.

Everything here is synthesised or written for this project, so it is free to use and needs
no network, model or licence: a four-chord backing track (pads, a bass, a kick and a hat), a
"singer" that is a tone per word (two voices and lines they share, as a duet has), the
lyrics with every word's time, the chords and a cover picture. `backend/demo_song.py` makes
the studio's demo song from it and `backend/tools/seed_demo.py` its development library.
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import soundfile as sf
from PIL import Image, ImageDraw, ImageFilter

SAMPLE_RATE = 44100
DURATION = 62.0
BEAT = 0.5  # 120 BPM
LINE_SECONDS = 3.6

# Original lyrics (written for this project; free to use): when each line starts, its words
# and who sings it
DEMO_LINES: list[tuple[float, str, str]] = [
    (6.0, "City lights are humming low tonight", "singer1"),
    (10.2, "Every window glowing like a sign", "singer1"),
    (14.4, "I can hear the rhythm in the rain", "singer2"),
    (18.6, "Calling out your name again", "singer2"),
    (22.8, "We are neon on the skyline", "both"),
    (27.0, "Burning bright until the morning", "both"),
    (36.0, "Hold the note and let it carry", "singer1"),
    (40.2, "Over rooftops, over bridges", "singer2"),
    (44.4, "Every echo knows the chorus", "singer1"),
    (48.6, "Sing it louder, sing it with me", "both"),
    (52.8, "We are neon on the skyline", "both"),
    (57.0, "Glowing on and on", "both"),
]

# One bar each, round and round: the chord, its triad and its bass note (Hz)
CHORD_CYCLE = [
    ("C", (261.63, 329.63, 392.00), 130.81),
    ("Am", (220.00, 261.63, 329.63), 110.00),
    ("F", (174.61, 220.00, 261.63), 87.31),
    ("G", (196.00, 246.94, 293.66), 98.00),
]
BAR_SECONDS = 2.0

# The melody, a note per word, in C major
MELODY_HZ = [329.63, 349.23, 392.00, 440.00, 392.00, 349.23, 329.63, 293.66, 261.63]
# The second voice sings a fifth above the first, which keeps every note in the key (a major
# third above put half of them outside it)
SECOND_VOICE_RATIO = 1.5


def _envelope(n: int, attack: float, release: float) -> np.ndarray:
    env = np.ones(n, dtype=np.float32)
    a = max(1, int(attack * SAMPLE_RATE))
    r = max(1, int(release * SAMPLE_RATE))
    env[: min(a, n)] = np.linspace(0.0, 1.0, min(a, n), dtype=np.float32)
    if r < n:
        env[-r:] *= np.linspace(1.0, 0.0, r, dtype=np.float32)
    return env


def build_lines() -> list[dict]:
    """The lyric lines as a song stores them, each word with the time its note sounds."""
    lines = []
    for idx, (start, text, singer) in enumerate(DEMO_LINES):
        words = text.split()
        step = LINE_SECONDS / len(words)
        lines.append(
            {
                "id": idx + 1,
                "text": text,
                "start_time": round(start, 3),
                "end_time": round(start + LINE_SECONDS, 3),
                "words": [
                    {
                        "word": word,
                        "start_time": round(start + w_i * step, 3),
                        "end_time": round(start + (w_i + 1) * step - 0.06, 3),
                    }
                    for w_i, word in enumerate(words)
                ],
                "singer": singer,
            }
        )
    return lines


def synth_instrumental() -> np.ndarray:
    total = int(DURATION * SAMPLE_RATE)
    t = np.arange(total, dtype=np.float32) / SAMPLE_RATE
    out = np.zeros(total, dtype=np.float32)
    for i in range(math.ceil(DURATION / BAR_SECONDS)):
        _, triad, bass = CHORD_CYCLE[i % len(CHORD_CYCLE)]
        s = int(i * BAR_SECONDS * SAMPLE_RATE)
        e = min(total, int((i + 1) * BAR_SECONDS * SAMPLE_RATE))
        seg_t = t[s:e]
        pad = sum(np.sin(2 * np.pi * f * seg_t) for f in triad) * 0.05
        low = np.sin(2 * np.pi * bass * seg_t) * 0.12
        out[s:e] += (pad + low) * _envelope(e - s, 0.05, 0.3)
    rng = np.random.default_rng(7)
    for k in range(int(DURATION / BEAT)):
        s = int(k * BEAT * SAMPLE_RATE)
        n = min(int(0.18 * SAMPLE_RATE), total - s)
        if n <= 0:
            break
        kt = np.arange(n, dtype=np.float32) / SAMPLE_RATE
        kick = np.sin(2 * np.pi * (55 + 60 * np.exp(-kt * 30)) * kt) * np.exp(-kt * 18) * 0.35
        out[s : s + n] += kick.astype(np.float32)
        hs = s + int(BEAT * SAMPLE_RATE / 2)
        hn = min(int(0.04 * SAMPLE_RATE), total - hs)
        if hn > 0:
            hat = rng.standard_normal(hn).astype(np.float32) * np.exp(-np.arange(hn) / 300) * 0.05
            out[hs : hs + hn] += hat
    return out


def synth_vocals(lines: list[dict]) -> np.ndarray:
    total = int(DURATION * SAMPLE_RATE)
    out = np.zeros(total, dtype=np.float32)
    note_i = 0
    for line in lines:
        shift = 1.0 if line["singer"] != "singer2" else SECOND_VOICE_RATIO
        for word in line["words"]:
            s = int(word["start_time"] * SAMPLE_RATE)
            e = min(total, int(word["end_time"] * SAMPLE_RATE))
            if e <= s:
                continue
            f0 = MELODY_HZ[note_i % len(MELODY_HZ)] * shift
            note_i += 1
            wt = np.arange(e - s, dtype=np.float32) / SAMPLE_RATE
            vib = 1.0 + 0.006 * np.sin(2 * np.pi * 5.5 * wt)
            phase = 2 * np.pi * f0 * np.cumsum(vib) / SAMPLE_RATE
            tone = np.sin(phase) * 0.5 + np.sin(2 * phase) * 0.22 + np.sin(3 * phase) * 0.1
            out[s:e] += (tone * _envelope(e - s, 0.02, 0.06) * 0.6).astype(np.float32)
    return out


def write_stereo(path: Path, mono: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    peak = float(np.max(np.abs(mono))) or 1.0
    data = (mono / max(1.0, peak / 0.95)).astype(np.float32)
    sf.write(str(path), np.stack([data, data], axis=1), SAMPLE_RATE, subtype="PCM_16")


def make_cover(path: Path, hue_a: tuple[int, int, int], hue_b: tuple[int, int, int]) -> None:
    size = 640
    img = Image.new("RGB", (size, size), hue_a)
    draw = ImageDraw.Draw(img)
    for y in range(size):
        ratio = y / size
        color = tuple(int(hue_a[c] * (1 - ratio) + hue_b[c] * ratio) for c in range(3))
        draw.line([(0, y), (size, y)], fill=color)
    for i in range(7):
        r = 60 + i * 55
        draw.ellipse(
            [size / 2 - r, size * 0.62 - r, size / 2 + r, size * 0.62 + r],
            outline=(255, 255, 255),
            width=2,
        )
    img = img.filter(ImageFilter.GaussianBlur(1.2))
    draw = ImageDraw.Draw(img)
    for x in range(0, size, 16):
        h = int(40 + 160 * abs(math.sin(x * 0.045)))
        draw.rectangle([x, size - h, x + 8, size], fill=(255, 255, 255))
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(path), quality=88)


def build_chords() -> list[dict]:
    """The chords as they are played: one per bar."""
    chords = []
    for i in range(math.ceil(DURATION / BAR_SECONDS)):
        name = CHORD_CYCLE[i % len(CHORD_CYCLE)][0]
        chords.append(
            {
                "id": f"c{i}",
                "start": round(i * BAR_SECONDS, 3),
                "end": round(min(DURATION, (i + 1) * BAR_SECONDS), 3),
                "chord": name,
                "confidence": 0.82,
            }
        )
    return chords
