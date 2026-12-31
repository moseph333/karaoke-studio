"""How long is left of a song being made: one figure for the whole song.

A song is made in steps (``STEPS``: the download, the stems, the lyrics, their timing, the
first mix), and the processing screen shows one "About m:ss left". That figure is the time
left of the step the song is in plus the usual time of every step still to come, so it
covers the stem separation while the audio is still downloading.

- ``Facts`` is what is known of the song so far: its length, which stems preset runs and
  whether on the cloud GPU, whether this server listens to the vocals, which engine times
  the lyrics. The pipeline corrects them as it learns more (``SongEstimate.know``).
- ``SongEstimate.expected`` is the usual time of a step for such a song. It starts from a
  built-in figure (``_builtin``; for the stems the factors of ``separation_presets``) and
  multiplies it by how this server's own recent songs compared with that figure
  (``History``): the median over the last ``RECENT`` songs that ran the step the same way,
  once there are ``ENOUGH`` of them. Until then the built-in figure stands.
- ``SongClock`` follows one song through its steps. A step that knows how long it has left
  says so (yt-dlp's download figure, the separation's progress bar) and is counted down
  from there; a step that says nothing is counted down from its usual time. No step leaves
  the step before's figure standing.
- ``record`` writes down what each step of a finished song took, as a ``steps`` event in
  ``services/activity_log``, which is what ``History`` reads.

A progress bar leaves out what comes after it (on the cloud GPU: listening to the new
vocals and sending the stems back). That is the separation's ``TAIL``: learned like a step,
and added to the bar's figure by the separator.

Nothing here raises into the job that asks: an estimate is never worth failing a song for.
"""

from __future__ import annotations

import logging
import statistics
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, fields, replace
from typing import Any

from backend.services import activity_log, remote_separation
from backend.services import separation_presets as presets

logger = logging.getLogger("karaoke_backend")

# The steps of a song, in order, by the status the project has during each
STEPS = ("downloading", "separating", "fetching_lyrics", "aligning", "mixing")
# An upload is prepared ("processing") where a link is downloaded
_STEP_OF_STATUS = {**{step: step for step in STEPS}, "processing": "downloading"}
# What a separation's progress bar leaves out: not a status, but learned like a step
TAIL = "tail"

EVENT = "steps"
# A step's seconds in an event
_FIELDS = {
    "downloading": "download",
    "separating": "separate",
    TAIL: "tail",
    "fetching_lyrics": "lyrics",
    "aligning": "align",
    "mixing": "mix",
}

# How many of the latest songs a step is estimated from, and how few are too few
RECENT = 20
ENOUGH = 3
# A song whose length is not known yet is taken for a usual one
DEFAULT_LENGTH = 210.0
# A correction outside this is a broken clock, not a slow server
_CORRECTION_RANGE = (0.05, 40.0)

VIAS = ("link", "upload", "album")


@dataclass(frozen=True)
class Facts:
    """What is known of a song being made, as far as it decides how long the steps take."""

    length: float | None = None  # seconds of audio; None until the download says
    via: str = "link"  # link | upload | album (a song cut out of an album)
    preset: str = "fast"  # the stems preset that runs
    cloud: bool = False  # the stems are separated on the cloud GPU
    cached: bool = False  # the stems are there already: nothing is separated
    listens: bool = False  # this server writes down what is sung (local_listening)
    engine: str = "dsp"  # the lyric timing engine: ctc (neural) | dsp
    emission: bool = False  # the neural model's pass over the vocals came with the stems
    album: bool = False  # the link is a whole album: it is downloaded and listed, no more


def _builtin(step: str, facts: Facts, length: float) -> float:
    """A step's seconds for a song of this length, before this server has songs of its own
    to go by. Only the stems' figures were measured (separation_presets); the others are
    rough, and what matters of them is their shape: what a step costs whatever the song,
    and what it costs per second of audio."""
    if step == "downloading":
        if facts.via == "upload":
            return 3.0 + 0.01 * length
        if facts.via == "album":
            return 4.0 + 0.01 * length
        return 8.0 + 0.03 * length
    if step == "separating":
        if facts.cloud:
            return float(presets.estimate_remote_seconds(facts.preset, length))
        return float(presets.estimate_cpu_seconds(facts.preset, length))
    if step == TAIL:
        return 10.0 + 0.05 * length if facts.cloud else 3.0
    if step == "fetching_lyrics":
        return 4.0 + (0.2 * length if facts.listens else 0.0)
    if step == "aligning":
        if facts.engine != "ctc":
            return 4.0 + 0.02 * length
        return 8.0 + 0.05 * length if facts.emission else 10.0 + 0.25 * length
    if step == "mixing":
        return 3.0 + 0.01 * length
    return 0.0


def _same_way(step: str, facts: Facts) -> tuple[Any, ...]:
    """What must be the same about two songs for a step of one to say how long the step of
    the other takes."""
    if step == "downloading":
        return (facts.via,)
    if step in ("separating", TAIL):
        return (facts.preset, facts.cloud)
    if step == "fetching_lyrics":
        return (facts.listens,)
    if step == "aligning":
        return (facts.engine, facts.engine == "ctc" and facts.emission)
    return ()


def _seconds(value: Any) -> float | None:
    """A number of seconds an event holds, or None."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value) if value >= 0 and value == value else None


class History:
    """What the steps of the songs made on this server took, newest first."""

    def __init__(self, events: Iterable[dict[str, Any]] | None = None):
        if events is None:
            events = activity_log.events((EVENT,))
        self._songs: list[tuple[Facts, dict[str, float]]] = []
        for event in events:
            song = self._song(event)
            if song is not None:
                self._songs.append(song)
        self._songs.reverse()
        self._corrections: dict[tuple[Any, ...], float] = {}

    @staticmethod
    def _song(event: dict[str, Any]) -> tuple[Facts, dict[str, float]] | None:
        length = _seconds(event.get("length"))
        if not length:
            return None
        facts = Facts(
            length=length,
            via=event.get("via") if event.get("via") in VIAS else "link",
            preset=str(event.get("preset") or "fast"),
            cloud=event.get("cloud") is True,
            listens=event.get("listened") is True,
            engine=str(event.get("engine") or "dsp"),
            emission=event.get("emission") is True,
        )
        took = {step: _seconds(event.get(name)) for step, name in _FIELDS.items()}
        return facts, {step: seconds for step, seconds in took.items() if seconds is not None}

    def usual_length(self) -> float:
        """The length to take a song for while its own is not known."""
        lengths = [facts.length for facts, _ in self._songs[:RECENT] if facts.length]
        return statistics.median(lengths) if len(lengths) >= ENOUGH else DEFAULT_LENGTH

    def correction(self, step: str, facts: Facts) -> float:
        """How many times the built-in figure this step took for the latest songs that ran
        it the way this song will: their median, or 1 while there are too few."""
        way = (step, *_same_way(step, facts))
        if way not in self._corrections:
            self._corrections[way] = self._correction(step, way)
        return self._corrections[way]

    def _correction(self, step: str, way: tuple[Any, ...]) -> float:
        ratios: list[float] = []
        for past, took in self._songs:
            if step not in took or (step, *_same_way(step, past)) != way:
                continue
            builtin = _builtin(step, past, past.length or DEFAULT_LENGTH)
            if builtin > 0:
                ratios.append(took[step] / builtin)
            if len(ratios) >= RECENT:
                break
        if len(ratios) < ENOUGH:
            return 1.0
        low, high = _CORRECTION_RANGE
        return min(high, max(low, statistics.median(ratios)))


class SongEstimate:
    """The usual time of each step of one song, on this server."""

    def __init__(self, facts: Facts | None = None, history: History | None = None):
        self.facts = facts or Facts()
        self._history = history

    @property
    def history(self) -> History:
        # Read when first asked: once per song, since the log is a file
        if self._history is None:
            try:
                self._history = History()
            except Exception:
                logger.debug("Could not read how long songs took here", exc_info=True)
                self._history = History(())
        return self._history

    def know(self, **facts: Any) -> None:
        """Corrects what is known of the song. Names that are no fact, and facts given as
        None, are left out."""
        names = {f.name for f in fields(Facts)}
        known = {k: v for k, v in facts.items() if k in names and v is not None}
        self.facts = replace(self.facts, **known)

    def length(self) -> float:
        known = _seconds(self.facts.length)
        return known if known else self.history.usual_length()

    def expected(self, step: str) -> float:
        """The seconds this step usually takes for this song."""
        facts = self.facts
        if facts.album:
            # An album is downloaded compressed and its songs are listed; nothing is learned
            return 10.0 + 0.02 * self.length() if step == "downloading" else 0.0
        if step in ("separating", TAIL) and facts.cached:
            return 0.0
        return _builtin(step, facts, self.length()) * self.history.correction(step, facts)

    def rest(self, step: str) -> float:
        """The seconds of every step after this one."""
        if step not in STEPS:
            return 0.0
        return sum(self.expected(later) for later in STEPS[STEPS.index(step) + 1 :])

    def whole(self) -> float:
        return sum(self.expected(step) for step in STEPS)


class SongClock:
    """Follows a song through its steps and says how long is left of the whole song.

    ``left(status, figure)`` is asked on every progress update, with the seconds the step
    itself says it has left when it knows. Between figures a step is counted down: from its
    last figure, or from its usual time when it has given none."""

    def __init__(self, estimate: SongEstimate, now: Callable[[], float] = time.monotonic):
        self.estimate = estimate
        self._now = now
        self._step: str | None = None
        self._started = 0.0
        self._figure = 0.0
        self._figure_at = 0.0
        self._took: dict[str, float] = {}

    def left(self, status: str, figure: float | None = None) -> int | None:
        """Seconds left of the song now that it is in this status; None for a status that is
        no step of a song (its figure is then not this clock's to give)."""
        now = self._now()
        if status == "ready":
            self._close(now)
            return 0
        step = _STEP_OF_STATUS.get(status)
        if step is None:
            return None
        if step != self._step:
            self._close(now)
            self._step, self._started = step, now
            self._figure, self._figure_at = self.estimate.expected(step), now
        given = _seconds(figure)
        if given is not None:
            self._figure, self._figure_at = given, now
        step_left = max(0.0, self._figure - (now - self._figure_at))
        return round(step_left + self.estimate.rest(step))

    def _close(self, now: float) -> None:
        if self._step is not None:
            spent = max(0.0, now - self._started)
            self._took[self._step] = self._took.get(self._step, 0.0) + spent
        self._step = None

    def took(self) -> dict[str, float]:
        """The seconds each finished step took."""
        return dict(self._took)


def plan_ahead(preset: str) -> tuple[str, bool]:
    """The stems preset that will most likely run for a song that asks for this one, and
    whether on the cloud GPU: the first of its fallback chain that can run now, as the
    separator picks it."""
    remote = bool(presets.remote_backend())
    chain = presets.fallback_chain(presets.resolve_plan(preset))
    down = remote and remote_separation.down_reason()
    for plan in chain:
        on_cloud = remote and plan.engine in ("roformer", "stem_fission")
        if on_cloud and down and plan is not chain[-1]:
            continue
        if presets.plan_status(plan)[0]:
            return plan.preset, on_cloud
    return chain[-1].preset, False


def separation_seconds(preset: str, cloud: bool, length: float) -> tuple[int, int]:
    """For the separator, as a plan starts: the seconds the separation usually takes for a
    song of this length, and the seconds of it that come after the progress bar. The
    built-in figures when the history cannot be read."""
    facts = Facts(length=max(1.0, float(length)), preset=preset, cloud=cloud)
    try:
        estimate = SongEstimate(facts)
        return round(estimate.expected("separating")), round(estimate.expected(TAIL))
    except Exception:
        logger.debug("Could not estimate a separation from the songs made here", exc_info=True)
        return (
            round(_builtin("separating", facts, facts.length or DEFAULT_LENGTH)),
            round(_builtin(TAIL, facts, facts.length or DEFAULT_LENGTH)),
        )


def tell(progress: Any, **facts: Any) -> None:
    """Tells a pipeline's progress callback something it has learned of its song, when the
    callback is one that keeps an estimate (a test's stand-in need not be). Never raises."""
    know = getattr(progress, "know", None)
    if not callable(know):
        return
    try:
        know(**facts)
    except Exception:
        logger.debug("Could not correct a song's estimate", exc_info=True)


def record(
    song_id: str,
    facts: Facts,
    took: dict[str, float],
    separation: dict[str, Any] | None = None,
) -> None:
    """Writes down what the steps of a finished song took. ``separation`` is what the
    separator timed of the plan that ran (``seconds``, ``tail``, ``cloud``); without it no
    stems were made for this song (they were there already) and none are counted. Never
    raises."""
    try:
        length = _seconds(facts.length)
        if not length:
            return
        ran = separation if isinstance(separation, dict) else {}
        activity_log.record(
            EVENT,
            id=song_id,
            length=length,
            via=facts.via,
            download=_seconds(took.get("downloading")),
            preset=facts.preset if ran else None,
            cloud=bool(ran.get("cloud")) if ran else None,
            separate=_seconds(ran.get("seconds")),
            tail=_seconds(ran.get("tail")),
            lyrics=_seconds(took.get("fetching_lyrics")),
            listened=facts.listens,
            align=_seconds(took.get("aligning")),
            engine=facts.engine,
            emission=facts.emission,
            mix=_seconds(took.get("mixing")),
        )
    except Exception:
        logger.debug(f"Could not write down how long the steps of {song_id} took", exc_info=True)
