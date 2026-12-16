"""CPU-based Harmonic Chord Progression Detector and Key-Aware Transposition Engine.

Reads chords from a recording with numpy and scipy alone (no librosa, no model): a
Short-Time Fourier Transform, the harmonic part of it (median filters take the drums
out), a 12-bin pitch class profile (chroma) across [65Hz, 2100Hz] matched against 60
chord templates (major, minor, dominant 7th, major 7th, minor 7th), the bass note as a
second witness for the root, and one smoothed path through the whole song in place of a
decision per frame. Then flicker pruning, and circle-of-fifths key-aware chromatic
transposition for the names.
"""

from __future__ import annotations

import logging
import math
import re
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np
import scipy.ndimage
import scipy.signal
import soundfile as sf

logger = logging.getLogger("karaoke_backend")

# Canonical 12-pitch chromatic scales
SHARP_SCALE: list[str] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
FLAT_SCALE: list[str] = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]

# Mapping from any recognized note spelling to pitch class integer (0-11)
NOTE_TO_PITCH_CLASS: dict[str, int] = {
    # Naturals
    "C": 0,
    "D": 2,
    "E": 4,
    "F": 5,
    "G": 7,
    "A": 9,
    "B": 11,
    # Sharps
    "C#": 1,
    "D#": 3,
    "E#": 5,
    "F#": 6,
    "G#": 8,
    "A#": 10,
    "B#": 0,
    # Flats
    "CB": 11,
    "DB": 1,
    "EB": 3,
    "FB": 4,
    "GB": 6,
    "AB": 8,
    "BB": 10,
}

# Key classifications for enharmonic spelling preference
FLAT_KEYS: set[tuple[str, str]] = {
    # Major keys
    ("F", "major"),
    ("BB", "major"),
    ("EB", "major"),
    ("AB", "major"),
    ("DB", "major"),
    ("GB", "major"),
    ("CB", "major"),
    # Minor keys
    ("D", "minor"),
    ("G", "minor"),
    ("C", "minor"),
    ("F", "minor"),
    ("BB", "minor"),
    ("EB", "minor"),
    ("AB", "minor"),
}

SHARP_KEYS: set[tuple[str, str]] = {
    # Major keys
    ("G", "major"),
    ("D", "major"),
    ("A", "major"),
    ("E", "major"),
    ("B", "major"),
    ("F#", "major"),
    ("C#", "major"),
    # Minor keys
    ("E", "minor"),
    ("B", "minor"),
    ("F#", "minor"),
    ("C#", "minor"),
    ("G#", "minor"),
    ("D#", "minor"),
    ("A#", "minor"),
}

CHORD_REGEX = re.compile(r"^([A-Ga-g][#b♯♭]?)(.*)$")
NO_CHORD_VALUES: set[str] = {"N", "N.C.", "NC", "NO-CHORD", "NONE", ""}

# Supported chord qualities and relative pitch class intervals
CHORD_QUALITIES: dict[str, list[int]] = {
    "": [0, 4, 7],  # Major triad
    "m": [0, 3, 7],  # Minor triad
    "7": [0, 4, 7, 10],  # Dominant 7th
    "maj7": [0, 4, 7, 11],  # Major 7th
    "m7": [0, 3, 7, 10],  # Minor 7th
}


class ChordList(list):
    """List of chord segment dictionaries with dict-compatible 'chords' access."""

    def get(self, key: str, default: Any = None) -> Any:
        if key == "chords":
            return self
        return default

    def __getitem__(self, item: Any) -> Any:
        if item == "chords":
            return self
        return super().__getitem__(item)

    def __contains__(self, item: Any) -> bool:
        if item == "chords":
            return True
        return super().__contains__(item)


def parse_chord_symbol(chord: str) -> tuple[str, str, str | None] | None:
    """Parse a chord string into (root, quality, optional_bass).

    Returns None if the chord is empty or a no-chord symbol.
    """
    if not chord:
        return None
    trimmed = chord.strip()
    if trimmed.upper() in NO_CHORD_VALUES:
        return None

    # Handle slash chords (e.g. "C/G", "Am7/F#")
    if "/" in trimmed:
        main_part, bass_part = trimmed.split("/", 1)
        main_part = main_part.strip()
        bass_part = bass_part.strip()
        if bass_part:
            b_match = CHORD_REGEX.match(bass_part)
            if b_match:
                b_raw = b_match.group(1)
                b_letter = b_raw[0].upper()
                b_acc = b_raw[1:] if len(b_raw) > 1 else ""
                if b_acc in ("#", "♯"):
                    b_acc = "#"
                elif b_acc.lower() in ("b", "♭"):
                    b_acc = "b"
                bass_part = f"{b_letter}{b_acc}"
        else:
            bass_part = None
    else:
        main_part = trimmed
        bass_part = None

    match = CHORD_REGEX.match(main_part)
    if not match:
        return None

    raw_root, raw_quality = match.group(1), match.group(2)
    letter = raw_root[0].upper()
    accidental = raw_root[1:] if len(raw_root) > 1 else ""
    if accidental in ("#", "♯"):
        accidental = "#"
    elif accidental.lower() in ("b", "♭"):
        accidental = "b"
    normalized_root = f"{letter}{accidental}"

    if normalized_root.upper() not in NOTE_TO_PITCH_CLASS:
        return None

    return normalized_root, raw_quality, bass_part


# A flat on a chord's root or bass note: "Bb", "Ebm7", "C/Bb". The note B itself ("B", "Bm",
# "C/B") has none.
_FLAT_NOTE = re.compile(r"(?:^|/)\s*[A-Ga-g][bB\u266d]")


def _is_flat_chord(chord: str) -> bool:
    return bool(_FLAT_NOTE.search((chord or "").strip()))


def classify_key_spelling(key: str | None, original_chord: str = "") -> str:
    """Determine whether to use 'flat' or 'sharp' scale based on key context and chord accidental."""
    if not key or key.strip().upper() in ("UNKNOWN", "NONE", ""):
        return "flat" if _is_flat_chord(original_chord) else "sharp"

    clean_key = key.strip()
    parts = clean_key.split()

    if len(parts) >= 2:
        root_str = parts[0]
        mode_str = parts[1].lower()
    else:
        match = re.match(r"^([A-Ga-g][#bB]?)(.*)$", clean_key)
        if match:
            root_str = match.group(1)
            mode_str = match.group(2).lower()
        else:
            root_str = clean_key
            mode_str = ""

    root_upper = root_str[0].upper()
    if len(root_str) > 1:
        acc = root_str[1:].lower()
        if acc in ("#", "♯"):
            root_upper += "#"
        elif acc in ("b", "♭"):
            root_upper += "B"
    if root_upper == "BB" and len(root_str) > 1 and root_str[1:].upper() == "B":
        root_upper = "BB"

    mode = (
        "minor"
        if (mode_str.startswith("min") or mode_str == "m" or mode_str == "minor")
        else "major"
    )
    key_tuple = (root_upper, mode)

    if key_tuple in FLAT_KEYS:
        return "flat"
    if key_tuple in SHARP_KEYS:
        return "sharp"

    # Neutral keys (C Major, A Minor) fallback: check original chord accidental
    return "flat" if _is_flat_chord(original_chord) else "sharp"


def project_key_signature(key: str | None, semitones: int) -> str:
    """Project a musical key signature through semitone transposition using circle of fifths."""
    if not key or key.strip().upper() in ("UNKNOWN", "NONE", "") or semitones == 0:
        return key or "C Major"
    clean = key.strip()
    match = re.match(r"^([A-Ga-g][#bB]?)(.*)$", clean)
    if not match:
        return clean
    root_str, mode = match.group(1), match.group(2)
    root_upper = root_str.upper()
    if root_upper not in NOTE_TO_PITCH_CLASS:
        return clean
    orig_pc = NOTE_TO_PITCH_CLASS[root_upper]
    new_pc = (orig_pc + semitones) % 12
    mode_lower = mode.strip().lower()
    is_minor = mode_lower.startswith("min") or mode_lower.endswith("m") or mode_lower == "m"

    prefer_flat = new_pc in [2, 7, 0, 5, 10, 3] if is_minor else new_pc in [5, 10, 3, 8, 1, 6]
    new_root = FLAT_SCALE[new_pc] if prefer_flat else SHARP_SCALE[new_pc]
    return f"{new_root}{mode}".strip()


def _transpose_root(
    root: str, semitones: int, spelling: str, preserve_accidental: bool = False
) -> str:
    """Transpose a root note string by semitones using the chosen spelling scale."""
    root_key = root.upper()
    if root_key not in NOTE_TO_PITCH_CLASS:
        return root

    pitch_class = NOTE_TO_PITCH_CLASS[root_key]

    if preserve_accidental:
        letter = root[0].upper()
        acc = root[1:] if len(root) > 1 else ""
        return f"{letter}{acc}"

    shifted_pc = (pitch_class + semitones) % 12
    scale = FLAT_SCALE if spelling == "flat" else SHARP_SCALE
    return scale[shifted_pc]


def transpose_chord(
    chord: str,
    semitones: int,
    key: str | None = None,
    target_key: str | None = None,
) -> str:
    """Transpose a single chord symbol by semitones with key-aware enharmonic spelling.

    Args:
        chord: Chord symbol (e.g. "C", "Am", "G7", "Cmaj7", "Dm7", "N", "C/G").
        semitones: Integer shift in [-12, +12].
        key: Key context (e.g. "F Major", "Bb", "B Minor", "G").
        target_key: Optional explicit target key override.

    Returns:
        Transposed chord symbol string.
    """
    if not (-12 <= semitones <= 12):
        raise ValueError(f"semitones must be in range [-12, 12], got {semitones}")

    # 0 is strict identity
    if semitones == 0:
        return chord

    # Silence / no-chord
    if not chord or chord.strip().upper() in NO_CHORD_VALUES:
        return "N"

    parsed = parse_chord_symbol(chord)
    if parsed is None:
        return chord

    root, quality, bass = parsed
    eff_key = target_key or key
    spelling = classify_key_spelling(eff_key, chord)
    preserve_accidental = semitones in (-12, 12)

    new_root = _transpose_root(root, semitones, spelling, preserve_accidental)

    if bass:
        new_bass = _transpose_root(bass, semitones, spelling, preserve_accidental)
        return f"{new_root}{quality}/{new_bass}"

    return f"{new_root}{quality}"


def transpose_chord_progression(
    chords: list[dict[str, Any]],
    semitones: int,
    key: str | None = None,
    target_key: str | None = None,
) -> list[dict[str, Any]]:
    """Transpose an entire chord progression non-destructively.

    Args:
        chords: List of chord segment dicts (each having at least 'start', 'end', 'chord').
        semitones: Integer shift in [-12, +12].
        key: Key context.
        target_key: Optional explicit target key override.

    Returns:
        New list of chord segment dicts with transposed 'chord' values.
    """
    if not (-12 <= semitones <= 12):
        raise ValueError(f"semitones must be in range [-12, 12], got {semitones}")

    if not chords:
        return []

    if semitones == 0:
        return [dict(seg) for seg in chords]

    result = []
    eff_key = target_key or key
    for seg in chords:
        new_seg = dict(seg)
        if "chord" in new_seg and isinstance(new_seg["chord"], str):
            new_seg["chord"] = transpose_chord(new_seg["chord"], semitones, key=eff_key)
        result.append(new_seg)

    return result


# Pitch classes of the keys written with flats (as project_key_signature writes them)
FLAT_MAJOR_KEYS = (5, 10, 3, 8, 1, 6)
FLAT_MINOR_KEYS = (2, 7, 0, 5, 10, 3)

# The two keys without sharps or flats take each black key's usual name there: the flats
# a fifth or more below the tonic, the sharps above it (Bb in both; Ab in C, G# in A minor)
_C_MAJOR_SCALE = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
_A_MINOR_SCALE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "Bb", "B"]

_KEY_NAME = re.compile(r"^\s*([A-Ga-g])([#b♯♭]?)\s*(.*)$")


def read_key(name: Any) -> tuple[int, bool] | None:
    """(pitch class, minor?) of a key's name ("A# Major", "Bb", "f# minor", "Am"); None for
    no key at all ("Unknown", an empty value, anything that is not a key)."""
    match = _KEY_NAME.match(name) if isinstance(name, str) else None
    if not match:
        return None
    letter, accidental, mode = match.group(1).upper(), match.group(2), match.group(3)
    shift = 1 if accidental in ("#", "♯") else -1 if accidental else 0
    mode = mode.strip().lower()
    if mode in ("", "major", "maj"):
        return (NOTE_TO_PITCH_CLASS[letter] + shift) % 12, False
    if mode in ("minor", "min", "m"):
        return (NOTE_TO_PITCH_CLASS[letter] + shift) % 12, True
    return None


def key_name(pitch_class: int, minor: bool) -> str:
    """A key's name as a player writes it: flats in the flat keys ("Bb Major", "C Minor")."""
    flats = FLAT_MINOR_KEYS if minor else FLAT_MAJOR_KEYS
    scale = FLAT_SCALE if pitch_class % 12 in flats else SHARP_SCALE
    return f"{scale[pitch_class % 12]} {'Minor' if minor else 'Major'}"


def spell_key(name: Any) -> str | None:
    """A stored key's name as a player writes it ("A# Major" is "Bb Major"); None for no key."""
    key = read_key(name)
    return key_name(*key) if key else None


def shown_key(key: Any, semitones: int = 0) -> str | None:
    """The key a song in `key` sounds in once it is moved by `semitones`, as a player
    writes it; None when the song's key is not known. This is the one key the stage, the
    video and the sheet write a moved song's chords for."""
    read = read_key(key)
    if read is None:
        return None
    return key_name((read[0] + semitones) % 12, read[1])


def _scale_of_key(key: Any) -> tuple[list[str], bool] | None:
    """The twelve note names a key is written with, and whether it is one of the two keys
    without sharps or flats; None when the key is not known."""
    read = read_key(key)
    if read is None:
        return None
    if read == (0, False):
        return _C_MAJOR_SCALE, True
    if read == (9, True):
        return _A_MINOR_SCALE, True
    flats = FLAT_MINOR_KEYS if read[1] else FLAT_MAJOR_KEYS
    return (FLAT_SCALE if read[0] in flats else SHARP_SCALE), False


def respell_chord(chord: str, key: Any) -> str:
    """The same chord with its notes named as `key` names them: A# is Bb in F major, Bb is
    A# in B major. The detector names every root from the sharp scale, and a song is not
    moved for that to need mending. Without a key, and for "N" or text that is no chord,
    the chord comes back as it is; in C major and A minor a bass note keeps its name (the
    G# under E/G# is the chord's own third)."""
    scale = _scale_of_key(key)
    parsed = parse_chord_symbol(chord) if isinstance(chord, str) else None
    if scale is None or parsed is None:
        return chord
    names, plain_key = scale
    root, quality, bass = parsed
    if "/" in chord and (not bass or bass.upper() not in NOTE_TO_PITCH_CLASS):
        return chord  # a slash with no note after it: not ours to rewrite
    new_root = names[NOTE_TO_PITCH_CLASS[root.upper()]]
    if not bass:
        return f"{new_root}{quality}"
    if not plain_key:
        bass = names[NOTE_TO_PITCH_CLASS[bass.upper()]]
    return f"{new_root}{quality}/{bass}"


def write_chord(chord: str, semitones: int, key: Any) -> str:
    """A stored chord as it is written for a song moved by `semitones`, where `key` is the
    key it then sounds in (``shown_key``). Every place that shows a chord uses this, so the
    stage, the video and the sheet agree, moved or not."""
    moved = transpose_chord(chord, semitones, key=key) if semitones else chord
    return respell_chord(moved, key)


def _unit_columns(chroma: np.ndarray) -> np.ndarray:
    """Each column with its mean taken off and scaled to length 1 (an all-equal column
    stays zero, which matches no template)."""
    centred = chroma - chroma.mean(axis=0, keepdims=True)
    norms = np.linalg.norm(centred, axis=0, keepdims=True)
    norms[norms < 1e-9] = 1.0
    return centred / norms


def _steadiest_path(score: np.ndarray, change_cost: float) -> np.ndarray:
    """The state per frame that scores highest in total when every change of state costs
    `change_cost` (Viterbi with one price for any change). `score` is [state, frame]."""
    states, frames = score.shape
    best = score[:, 0].astype(np.float64)
    came_from = np.zeros((states, frames), dtype=np.int16)
    stay = np.arange(states)
    for i in range(1, frames):
        leader = int(np.argmax(best))
        jump = best[leader] - change_cost
        take = jump > best
        came_from[:, i] = np.where(take, leader, stay)
        best = np.where(take, jump, best) + score[:, i]
    path = np.zeros(frames, dtype=np.int64)
    path[-1] = int(np.argmax(best))
    for i in range(frames - 1, 0, -1):
        path[i - 1] = came_from[path[i], i]
    return path


class ChordDetector:
    """CPU-bound harmonic chord progression detector using STFT and Chroma filterbank."""

    def __init__(
        self,
        sample_rate: int = 22050,
        nperseg: int = 4096,
        hop_length: int = 2048,
        f_min: float = 65.0,
        f_max: float = 2100.0,
        energy_threshold: float = 0.005,
        chroma_flatness_threshold: float = 0.20,
        confidence_cutoff: float = 0.35,
        min_duration: float = 0.5,
        sigma: float = 0.5,
        change_cost: float = 0.6,
        seventh_weight: float = 0.87,
        bass_bonus: float = 0.25,
        harmonic_only: bool = True,
    ) -> None:
        self.sample_rate = sample_rate
        self.nperseg = nperseg
        self.hop_length = hop_length
        self.f_min = f_min
        self.f_max = f_max
        self.energy_threshold = energy_threshold
        self.chroma_flatness_threshold = chroma_flatness_threshold
        self.confidence_cutoff = confidence_cutoff
        self.min_duration = min_duration
        self.sigma = sigma
        # What it costs the path to change chord between two frames (in units of a
        # template match, which is at most 1): the higher, the steadier the chords
        self.change_cost = change_cost
        # A seventh chord's match counts for this much of itself, so its seventh must be
        # about three quarters as loud as a chord note before it beats the plain triad.
        # At 1.0 the note a bass leaks into the semitone below it reads as a major seventh
        self.seventh_weight = seventh_weight
        # How much the bass note adds to the chords built on it
        self.bass_bonus = bass_bonus
        # Read the chroma from the harmonic part of the sound, without the drums
        self.harmonic_only = harmonic_only

        self._init_chroma_filterbank()
        self._init_chord_templates()

    def _init_chroma_filterbank(self) -> None:
        freqs = np.fft.rfftfreq(self.nperseg, 1.0 / self.sample_rate)
        valid_mask = (freqs >= self.f_min) & (freqs <= self.f_max)
        valid_freqs = freqs[valid_mask]
        valid_indices = np.where(valid_mask)[0]
        midi_pitches = 69.0 + 12.0 * np.log2(valid_freqs / 440.0)

        chroma_filters = np.zeros((12, len(freqs)), dtype=np.float32)
        for pc in range(12):
            diff = (midi_pitches - pc + 6.0) % 12.0 - 6.0
            weights = np.exp(-0.5 * (diff / self.sigma) ** 2)
            octave_weight = np.exp(-0.5 * ((midi_pitches - 60.0) / 24.0) ** 2)
            chroma_filters[pc, valid_indices] = weights * octave_weight

        row_norms = np.linalg.norm(chroma_filters, axis=1, keepdims=True)
        row_norms[row_norms == 0] = 1.0
        self.chroma_filters = (chroma_filters / row_norms).astype(np.float32)

    def _init_chord_templates(self) -> None:
        template_names = []
        template_matrix = []
        for root_idx, root_name in enumerate(SHARP_SCALE):
            for q_name, intervals in CHORD_QUALITIES.items():
                vec = np.zeros(12, dtype=np.float32)
                pcs = [(root_idx + iv) % 12 for iv in intervals]
                vec[pcs] = 1.0
                vec_zm = vec - np.mean(vec)
                norm = float(np.linalg.norm(vec_zm))
                if norm > 1e-9:
                    vec_zm /= norm
                template_matrix.append(vec_zm)
                template_names.append(f"{root_name}{q_name}")

        self.template_matrix = np.array(template_matrix, dtype=np.float32)
        self.template_names = template_names
        qualities = list(CHORD_QUALITIES)
        self._sevenths = np.array(
            [
                len(CHORD_QUALITIES[qualities[i % len(qualities)]]) > 3
                for i in range(len(template_names))
            ]
        )
        self._template_roots = np.array([i // len(qualities) for i in range(len(template_names))])

    def _load_audio(
        self, audio_input: str | Path | np.ndarray, sr: int | None = None
    ) -> tuple[np.ndarray, int]:
        """Loads audio file or formats numpy array, downmixing to mono and scrubbing non-finites."""
        if isinstance(audio_input, (str, Path)):
            p = Path(audio_input)
            if not p.is_file():
                raise FileNotFoundError(f"Audio file not found: {p}")
            if p.stat().st_size == 0:
                return np.array([], dtype=np.float32), self.sample_rate
            data, in_sr = sf.read(str(p), dtype="float32")
        else:
            data = audio_input
            in_sr = sr or self.sample_rate

        if data is None or data.size == 0:
            return np.array([], dtype=np.float32), self.sample_rate

        mono = np.mean(data, axis=1) if data.ndim > 1 else data.astype(np.float32, copy=False)
        mono = np.nan_to_num(mono, nan=0.0, posinf=0.0, neginf=0.0)

        if in_sr != self.sample_rate and len(mono) > 0:
            gcd = math.gcd(in_sr, self.sample_rate)
            up = self.sample_rate // gcd
            down = in_sr // gcd
            mono = scipy.signal.resample_poly(mono, up, down).astype(np.float32)

        return mono, self.sample_rate

    def _stft(self, mono: np.ndarray, nperseg: int) -> np.ndarray:
        """Magnitudes of the recording's frames, one column every hop."""
        _f, _t, zxx = scipy.signal.stft(
            mono,
            fs=self.sample_rate,
            window="hann",
            nperseg=nperseg,
            noverlap=nperseg - self.hop_length,
            boundary="zeros",
        )
        return np.abs(zxx).astype(np.float32)

    def _harmonic(self, mag: np.ndarray, bin_hz: float, across_hz: float) -> np.ndarray:
        """The harmonic part of a spectrogram: what holds still along time (a note) kept,
        what spreads across frequency (a drum hit) turned down. Median filters, soft mask."""
        hop_sec = self.hop_length / self.sample_rate
        along_time = max(3, round(0.65 / hop_sec) | 1)
        along_freq = max(3, round(across_hz / bin_hz) | 1)
        held = scipy.ndimage.median_filter(mag, size=(1, along_time), mode="nearest")
        hit = scipy.ndimage.median_filter(mag, size=(along_freq, 1), mode="nearest")
        return mag * (held**2 / (held**2 + hit**2 + 1e-12))

    def _harmonic_chroma(self, mag: np.ndarray) -> np.ndarray:
        """The chroma of the harmonic part. Only the rows the chroma reads are filtered:
        over the whole spectrum the filters cost four times as long for the same answer."""
        freqs = np.fft.rfftfreq(self.nperseg, 1.0 / self.sample_rate)
        rows = np.where((freqs >= self.f_min - 15.0) & (freqs <= self.f_max + 200.0))[0]
        if len(rows) < 3 or mag.shape[1] < 3:
            return self.chroma_filters @ mag
        first, last = int(rows[0]), int(rows[-1]) + 1
        bin_hz = self.sample_rate / self.nperseg
        harmonic = self._harmonic(mag[first:last], bin_hz, across_hz=90.0)
        return self.chroma_filters[:, first:last] @ harmonic

    def _bass_chroma(self, mono: np.ndarray, n_frames: int) -> np.ndarray | None:
        """Pitch classes of the lowest notes, a column per frame (zero mean, unit length):
        a window twice as long, so that notes a semitone apart are told apart down to 55 Hz,
        read over 55 to 262 Hz. None for a recording shorter than that window.

        The band is all under 300 Hz, so the recording is first brought down to an eighth
        of its sample rate: the same frames and the same bins for an eighth of the work."""
        if len(mono) < self.nperseg * 2:
            return None
        step = 8 if self.hop_length % 8 == 0 and self.nperseg % 4 == 0 else 1
        low = mono
        if step > 1:
            # A short low-pass is enough to keep what lies above the new rate out of a band
            # that ends at 262 Hz, and costs a third of resample_poly's own filter
            taps = scipy.signal.firwin(65, 0.8 / step)
            low = scipy.signal.resample_poly(mono, 1, step, window=taps).astype(np.float32)
        rate = self.sample_rate / step
        nperseg = self.nperseg * 2 // step
        hop = self.hop_length // step
        freqs = np.fft.rfftfreq(nperseg, 1.0 / rate)
        band = (freqs >= 55.0) & (freqs <= 262.0)
        if int(band.sum()) < 3:
            return None
        _f, _t, zxx = scipy.signal.stft(
            low, fs=rate, window="hann", nperseg=nperseg, noverlap=nperseg - hop, boundary="zeros"
        )
        mag = np.abs(zxx[band]).astype(np.float32)
        mag = self._harmonic(mag, rate / nperseg, across_hz=45.0)
        midi = 69.0 + 12.0 * np.log2(freqs[band] / 440.0)
        filters = np.zeros((12, int(band.sum())), dtype=np.float32)
        for pc in range(12):
            diff = (midi - pc + 6.0) % 12.0 - 6.0
            filters[pc] = np.exp(-0.5 * (diff / 0.5) ** 2)
        chroma = filters @ mag
        if chroma.shape[1] < n_frames:
            chroma = np.pad(chroma, ((0, 0), (0, n_frames - chroma.shape[1])))
        return _unit_columns(chroma[:, :n_frames])

    def detect_chords(
        self,
        audio_input: str | Path | np.ndarray,
        sr: int | None = None,
        filter_no_chord: bool = False,
    ) -> ChordList:
        """Detect time-aligned chord segments from audio input.

        Every frame scores the 60 chords (how well its chroma matches each template, a
        seventh counting for a little less than its match, plus the bass note's word for
        the chords built on it), and the chords are the best path through those scores
        when changing chord costs something. A frame with nothing to say (a drum hit, a
        flat spectrum) scores every chord alike, so the path carries the chord through
        it; only silence is "no chord"."""
        mono, _ = self._load_audio(audio_input, sr=sr)
        total_samples = len(mono)
        if total_samples < self.nperseg:
            return ChordList([])

        total_dur = total_samples / self.sample_rate
        mag = self._stft(mono, self.nperseg)
        n_frames = mag.shape[1]
        hop_sec = self.hop_length / self.sample_rate
        frame_times = [
            (max(0.0, i * hop_sec - hop_sec / 2.0), min(total_dur, i * hop_sec + hop_sec / 2.0))
            for i in range(n_frames)
        ]

        # Silent frames, and frames whose spectrum is too flat to name a chord from
        whole = self.chroma_filters @ mag
        spread = np.std(whole, axis=0)
        level = np.mean(whole, axis=0)
        # Each frame's loudness (RMS over its window), from one running sum of squares
        energy = np.concatenate(([0.0], np.cumsum(mono.astype(np.float64) ** 2)))
        starts = np.maximum(0, np.arange(n_frames) * self.hop_length - self.nperseg // 2)
        starts = np.minimum(starts, total_samples)
        ends = np.minimum(total_samples, starts + self.nperseg)
        rms = np.sqrt((energy[ends] - energy[starts]) / np.maximum(1, ends - starts))
        silent = (rms < self.energy_threshold) | (spread < 1e-6)
        flat = ~silent & ((spread / (level + 1e-9)) < self.chroma_flatness_threshold)

        chroma = self._harmonic_chroma(mag) if self.harmonic_only else whole
        match = self.template_matrix @ _unit_columns(chroma)
        match[self._sevenths] *= self.seventh_weight
        if self.bass_bonus:
            bass = self._bass_chroma(mono, n_frames)
            if bass is not None:
                match = match + self.bass_bonus * bass[self._template_roots, :]

        # One more state for "no chord", which wins where no chord reaches the cutoff
        no_chord = len(self.template_names)
        score = np.vstack([match, np.full((1, n_frames), self.confidence_cutoff)])
        score[:no_chord, flat] = 0.0
        score[no_chord, flat] = 0.2
        score[:no_chord, silent] = -1.0
        score[no_chord, silent] = 1.0
        path = _steadiest_path(score, self.change_cost)

        labels = ["N" if k == no_chord else self.template_names[k] for k in path]
        confidences = [
            0.0 if k == no_chord else round(float(min(1.0, max(0.0, match[k, i]))), 3)
            for i, k in enumerate(path)
        ]

        return self.smooth_segments(
            labels,
            confidences,
            frame_times,
            total_dur,
            min_duration=self.min_duration,
            filter_no_chord=filter_no_chord,
        )

    def smooth_segments(
        self,
        labels: list[str],
        confidences: list[float],
        frame_times: list[tuple[float, float]],
        total_duration: float,
        min_duration: float = 0.30,
        filter_no_chord: bool = False,
    ) -> ChordList:
        """Applies modal filter, run-length grouping, flicker pruning, and monotonic interval clamping."""
        n = len(labels)
        if n == 0:
            return ChordList([])

        # 1. 3-frame modal smoothing
        smoothed = list(labels)
        for i in range(n):
            window = labels[max(0, i - 1) : min(n, i + 2)]
            counts = Counter(window)
            smoothed[i] = counts.most_common(1)[0][0]

        # 2. Run-length grouping
        raw_segments: list[dict[str, Any]] = []
        cur_chord = smoothed[0]
        cur_start = frame_times[0][0]
        cur_end = frame_times[0][1]
        cur_confs = [confidences[0]]

        for i in range(1, n):
            if smoothed[i] == cur_chord:
                cur_end = frame_times[i][1]
                cur_confs.append(confidences[i])
            else:
                raw_segments.append(
                    {
                        "start": round(float(cur_start), 3),
                        "end": round(float(cur_end), 3),
                        "chord": cur_chord,
                        "confidence": round(float(np.mean(cur_confs)), 3),
                    }
                )
                cur_chord = smoothed[i]
                cur_start = frame_times[i][0]
                cur_end = frame_times[i][1]
                cur_confs = [confidences[i]]

        raw_segments.append(
            {
                "start": round(float(cur_start), 3),
                "end": round(float(cur_end), 3),
                "chord": cur_chord,
                "confidence": round(float(np.mean(cur_confs)), 3),
            }
        )

        # 3. Iterative flicker pruning (< min_duration)
        changed = True
        while changed and len(raw_segments) > 1:
            changed = False
            for idx, seg in enumerate(raw_segments):
                if (seg["end"] - seg["start"]) < min_duration:
                    changed = True
                    if idx == 0:
                        raw_segments[1]["start"] = seg["start"]
                        raw_segments.pop(0)
                    elif idx == len(raw_segments) - 1:
                        raw_segments[idx - 1]["end"] = seg["end"]
                        raw_segments.pop(idx)
                    else:
                        prev_s = raw_segments[idx - 1]
                        next_s = raw_segments[idx + 1]
                        if prev_s["chord"] == next_s["chord"]:
                            prev_s["end"] = next_s["end"]
                            raw_segments.pop(idx + 1)
                            raw_segments.pop(idx)
                        elif (prev_s["end"] - prev_s["start"]) >= (next_s["end"] - next_s["start"]):
                            prev_s["end"] = seg["end"]
                            raw_segments.pop(idx)
                        else:
                            next_s["start"] = seg["start"]
                            raw_segments.pop(idx)
                    break

        # 4. Consolidate adjacent identical chords resulting from mergers
        merged: list[dict[str, Any]] = []
        for s in raw_segments:
            if merged and merged[-1]["chord"] == s["chord"]:
                merged[-1]["end"] = s["end"]
                merged[-1]["confidence"] = round(
                    (merged[-1]["confidence"] + s["confidence"]) / 2.0, 3
                )
            else:
                merged.append(s)

        # 5. Boundary clamping
        if merged:
            merged[0]["start"] = 0.0
            merged[-1]["end"] = round(total_duration, 3)

        # 6. Monotonicity enforcement and ID assignment
        for i in range(len(merged)):
            merged[i]["id"] = f"chord-{i}"
            if i > 0 and merged[i]["start"] < merged[i - 1]["end"]:
                merged[i]["start"] = merged[i - 1]["end"]
            if merged[i]["end"] <= merged[i]["start"]:
                merged[i]["end"] = round(merged[i]["start"] + 0.01, 3)

        if filter_no_chord:
            merged = [s for s in merged if s["chord"] != "N"]
            # Re-index IDs if filtered
            for i, s in enumerate(merged):
                s["id"] = f"chord-{i}"

        return ChordList(merged)
