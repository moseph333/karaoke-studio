"""AI stem separation: isolates the vocals and the instrumental of a song.

Engines (see separation_presets): Demucs (`python -m demucs`) for the Fast preset, RoFormer
models through backend.workers.roformer_worker for Balanced and Best, and optionally Stem
Fission through backend.workers.stem_fission_worker when SEPARATION_STEM_FISSION names those
presets. Each runs as a child
process whose stderr is parsed for progress, while a watchdog thread stops it on cancel, on
the overall timeout or after a long silence. When a preset cannot run, or fails, the next
cheaper one is tried (best -> balanced -> fast) and the reason is recorded in the returned
provenance.

That provenance is also kept next to the stems as separation.json. Cached stems are reused
only for requests at or below the quality they were made at (stems without a record count as
Fast, unless adopt_provenance gives them the record their song kept); otherwise only the
better presets are tried, and if none of them works the cached stems are kept rather than
replaced by a cheaper fallback.

With SEPARATION_REMOTE set, Balanced and Best run the same worker on a cloud GPU instead
(remote_separation) and its stderr arrives through a queue. If the GPU service is
unreachable or no GPU is free in time, the other cloud presets are skipped and Fast runs here.
"""

import json
import logging
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

from backend.config import STEMS_DIR
from backend.services import cloud_ceiling, remote_separation, song_eta, vocal_parts
from backend.services.modal_jobs import CloudCeilingReached
from backend.services.process_watchdog import (
    ProcessWatchdog,
    duration_text,
    quietly,
    worker_env,
)
from backend.services.remote_separation import RemoteUnavailable
from backend.services.separation_presets import (
    SeparationPlan,
    demucs_supports_quality_flags,
    downloads_allowed,
    fallback_chain,
    model_dir,
    model_label,
    plan_status,
    preset_rank,
    remote_backend,
    remote_queue_seconds,
    resolve_plan,
    separation_stall_seconds,
    separation_timeout_seconds,
    stem_fission_model_dir,
)
from backend.services.separation_progress import ProgressTracker

logger = logging.getLogger(__name__)

ROFORMER_WORK_DIR = "roformer"
STEM_FISSION_WORK_DIR = "stem_fission"
PROVENANCE_FILENAME = "separation.json"
_REASON_CHARS = 300


# How long a cloud job that was refused waits before it is sent once more
REMOTE_RETRY_AFTER_SEC = 5.0


class SeparationCancelled(RuntimeError):
    """The user cancelled while separation was running."""


def read_provenance(stem_dir: Path) -> dict | None:
    """How the stems in stem_dir were made, or None when there is no readable record."""
    try:
        record = json.loads((Path(stem_dir) / PROVENANCE_FILENAME).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return record if isinstance(record, dict) else None


def write_provenance(stem_dir: Path, separation: dict | None) -> None:
    """Records how the stems in stem_dir were made; None removes the record.

    Never raises: stems without a record count as Fast, so a failed write costs at most one
    extra separation later.
    """
    path = Path(stem_dir) / PROVENANCE_FILENAME
    staged = path.with_name(f"{PROVENANCE_FILENAME}.tmp")
    try:
        if separation is None:
            path.unlink(missing_ok=True)
            return
        staged.write_text(json.dumps(separation, indent=1), encoding="utf-8")
        os.replace(staged, path)
    except (OSError, TypeError, ValueError) as exc:
        logger.warning(f"Could not record how the stems in {stem_dir} were made: {exc}")
        quietly(lambda: staged.unlink(missing_ok=True))


def adopt_provenance(stem_dir: Path, separation: object) -> None:
    """Writes separation as the record of the valid stems in stem_dir when they have none.

    For stems made before records were kept whose song still knows how they were made: without
    a record they count as Fast and would be separated again. A readable record is never
    replaced. Never raises.
    """
    if not isinstance(separation, dict):
        return
    stem_dir = Path(stem_dir)
    stems = (stem_dir / "vocals.wav", stem_dir / "instrumental.wav")
    if not all(AudioSeparator._is_valid_stem(stem) for stem in stems):
        return
    if read_provenance(stem_dir) is not None:
        return
    logger.info(f"Recording the stems in {stem_dir} as {separation.get('preset')}, from their song")
    write_provenance(stem_dir, dict(separation))


class _ProgressReporter:
    """Forwards progress updates, dropping exact repeats that arrive in quick succession.

    The figure sent with an update is the time left of the whole separation. A plan gives
    its usual time as it starts (``starts``); an engine's own progress bar (``engine``)
    counts only up to the bar's end, so the usual time after it (``tail``) is added."""

    def __init__(self, callback, min_interval: float = 1.0):
        self.callback = callback
        self.min_interval = min_interval
        self.last: tuple[float | None, str] | None = None
        self.last_time = 0.0
        # again() is called from a thread of its own
        self._lock = threading.RLock()
        self.whole: int | None = None
        self.tail = 0
        # When the engine's bar last said how long it had left, and what it said
        self.bar: tuple[float, float] | None = None

    def __call__(self, pct: float | None, detail: str, eta: int | None) -> None:
        if not self.callback:
            return
        with self._lock:
            now = time.monotonic()
            if (pct, detail) == self.last and now - self.last_time < self.min_interval:
                return
            self.last, self.last_time = (pct, detail), now
            self.callback(pct, detail, eta)

    def again(self) -> None:
        """Sends the last update once more, for the song's heartbeat alone: a cloud job
        waiting for a GPU, sending the audio up or loading its model has nothing new to
        say, and a song that says nothing looks stuck. No figure goes with it, so the time
        left goes on counting down from the last one."""
        if not self.callback:
            return
        with self._lock:
            if self.last is None:
                return
            self.last_time = time.monotonic()
            self.callback(self.last[0], self.last[1], None)

    def starts(self, whole: int | None, tail: int | None) -> None:
        """A plan starts: the seconds it usually takes, and how many of them come after its
        progress bar."""
        self.whole, self.tail, self.bar = whole, tail or 0, None

    def engine(self, pct: float | None, detail: str, eta: int | None) -> None:
        """An update read from the engine's own output."""
        if eta is not None and pct is None:
            # A bar of the model weights downloading: the separation has yet to start
            eta = eta + self.whole if self.whole is not None else None
        elif eta is not None:
            self.bar = (time.monotonic(), float(eta))
            eta = eta + self.tail
        self(pct, detail, eta)

    def after_bar(self, ended: float) -> float | None:
        """The seconds the plan went on after its bar's last figure ran out; None when the
        engine showed no bar."""
        if self.bar is None:
            return None
        at, left = self.bar
        return round(max(0.0, ended - at - left), 1)


def _engine_name(plan: SeparationPlan) -> str:
    if plan.engine == "demucs":
        return "Demucs"
    if plan.engine == "stem_fission":
        return "Stem Fission separation"
    return "RoFormer separation"


def _failure_hint(plan: SeparationPlan, returncode: Any, text: str) -> str | None:
    lower = text.lower()
    code = returncode if isinstance(returncode, int) else None
    if code in (137, -9) or any(
        s in lower for s in ("out of memory", "memoryerror", "cannot allocate memory")
    ):
        if plan.engine == "demucs" or plan.params.get("split"):
            # A vocal split has no cheaper preset to suggest
            return "it ran out of memory. Close other heavy jobs or give the server more RAM"
        return "it ran out of memory. Try the Fast preset or give the server more RAM"
    if "no space left on device" in lower:
        return "the disk is full. Tell the person who runs this server"
    if plan.engine in ("roformer", "stem_fission") and code == 3:
        return "the model weights are not downloaded and automatic download is disabled"
    if (plan.engine in ("roformer", "stem_fission") and code == 4) or "no module named" in lower:
        return "a required package is not installed"
    if code is not None and code < 0:
        return f"the process was stopped by signal {-code}"
    return None


def _failure_message(
    plan: SeparationPlan,
    returncode: Any,
    tracker: ProgressTracker,
    reason: str | None = None,
    remote_limit: bool = False,
) -> str:
    lines = [line for line in tracker.tail if line != tracker.error_detail]
    text = "\n".join([*lines, tracker.error_detail or ""])
    name = _engine_name(plan)
    if reason == "timeout" and remote_limit:
        # Not SEPARATION_TIMEOUT_SEC: the limit the Modal function was deployed with
        head = (
            f"{name} failed: the cloud GPU stopped it at its own time limit "
            "(SEPARATION_REMOTE_TIMEOUT_SEC when gpu/modal_app.py was deployed)"
        )
    elif reason == "timeout":
        head = (
            f"{name} failed: stopped after {duration_text(separation_timeout_seconds())} "
            "(SEPARATION_TIMEOUT_SEC)"
        )
    elif reason == "stalled":
        head = (
            f"{name} failed: no output for {duration_text(separation_stall_seconds())} "
            "(SEPARATION_STALL_SEC)"
        )
    else:
        # Lead with the most useful sentence: a known cause, the worker's own error, or
        # the engine's last words
        summary = _failure_hint(plan, returncode, text) or tracker.error_detail
        if not summary and lines:
            summary = lines.pop()
        head = f"{name} failed (exit {returncode})" + (f": {summary}" if summary else "")
    return "\n".join([head, *lines])


def _short_reason(plan: SeparationPlan, detail: str) -> str:
    first = detail.strip().splitlines()[0] if detail.strip() else "unavailable"
    if len(first) > _REASON_CHARS:
        first = first[:_REASON_CHARS] + "…"
    return f"{plan.label}: {first}"


class AudioSeparator:
    def __init__(self, output_base_dir: Path = STEMS_DIR):
        self.output_base_dir = output_base_dir
        self.output_base_dir.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def _is_valid_stem(stem_path: Path) -> bool:
        """Verify that a stem file exists, is a regular file, and contains audio data."""
        try:
            return stem_path.is_file() and stem_path.stat().st_size > 44
        except OSError:
            return False

    @staticmethod
    def _purge_work_dirs(target_dir: Path) -> None:
        """Remove engine scratch folders; target_dir keeps only files (the two standard stems
        and their separation.json record)."""
        try:
            children = list(target_dir.iterdir())
        except OSError:
            return
        for child in children:
            if child.is_dir():
                shutil.rmtree(child, ignore_errors=True)

    def has_cached_stems(self, track_id: str, model_name: str | None) -> bool:
        """Whether valid stems for track_id already serve a request at model_name, so
        separate_stems() would run nothing (see the cache rule there)."""
        target_dir = self.output_base_dir / track_id
        if not (
            self._is_valid_stem(target_dir / "vocals.wav")
            and self._is_valid_stem(target_dir / "instrumental.wav")
        ):
            return False
        cached = read_provenance(target_dir)
        return preset_rank((cached or {}).get("preset")) >= preset_rank(
            resolve_plan(model_name).preset
        )

    def separate_stems(
        self,
        audio_path: str,
        track_id: str,
        model_name: str = "htdemucs",
        duration: float | None = None,
        progress_callback: Any | None = None,
        cancel_event: Any | None = None,
    ) -> dict[str, Any]:
        """Separate a song into vocals.wav and instrumental.wav under output_base_dir/track_id.

        model_name is a preset id (fast | balanced | best) or a Demucs model name such as
        "htdemucs". Returns the stem paths plus a "separation" dict describing what produced
        them, which is also written to separation.json beside the stems (cached stems without
        a record return no "separation").

        Valid cached stems are reused without running anything when their recorded preset
        ranks at or above the requested one; stems without a record count as Fast. Below
        that, only the presets that beat the cache are tried, and if none of them works the
        cached stems are kept (with the reasons as fallback_reason) instead of being replaced
        by a cheaper fallback. Raises SeparationCancelled (a RuntimeError) on cancel and
        RuntimeError on failure.
        """
        if not audio_path or not str(audio_path).strip():
            raise ValueError("Input audio path cannot be empty")

        audio_file = Path(audio_path)
        if not audio_file.exists():
            raise FileNotFoundError(f"Input audio file not found: {audio_path}")
        if not audio_file.is_file() or audio_file.stat().st_size == 0:
            raise ValueError(f"Input audio file is empty (0 bytes): {audio_path}")

        target_dir = self.output_base_dir / track_id
        target_dir.mkdir(parents=True, exist_ok=True)

        vocals_target = target_dir / "vocals.wav"
        instrumental_target = target_dir / "instrumental.wav"
        requested = resolve_plan(model_name)

        # Valid cached stems serve any request at or below the quality they were made at;
        # stems without a record (made before records were kept) count as Fast
        has_cache = self._is_valid_stem(vocals_target) and self._is_valid_stem(instrumental_target)
        cached = read_provenance(target_dir) if has_cache else None
        cached_rank = preset_rank((cached or {}).get("preset")) if has_cache else -1
        if cached_rank >= preset_rank(requested.preset):
            logger.info(f"Stems already exist and valid for track {track_id}")
            if progress_callback:
                progress_callback(100.0, "Found cached vocal stems", 0)
            return self._cached_result(target_dir, cached, requested, None)

        # Purge any 0-byte or corrupt leftovers before separation
        if vocals_target.exists() and not self._is_valid_stem(vocals_target):
            vocals_target.unlink(missing_ok=True)
        if instrumental_target.exists() and not self._is_valid_stem(instrumental_target):
            instrumental_target.unlink(missing_ok=True)

        # Below the request, only the presets that beat the cached stems are worth running
        chain = [p for p in fallback_chain(requested) if preset_rank(p.preset) > cached_rank]
        reasons: list[str] = []
        started = time.monotonic()
        report = _ProgressReporter(progress_callback)
        remote_down = False
        # A cloud GPU that did not take a job lately is skipped, unless it is all that is left
        remembered_down = remote_separation.down_reason() if remote_backend() else None

        for plan in chain:
            if cancel_event is not None and cancel_event.is_set():
                raise SeparationCancelled("Stem separation cancelled by user")
            # With cached stems to keep, running out of plans is not a failure
            is_last = plan is chain[-1] and not has_cache
            if remote_down and plan.engine == "roformer" and remote_backend():
                reasons.append(_short_reason(plan, "skipped, the cloud GPU is unavailable"))
                if is_last:
                    raise RuntimeError(f"No separation engine can run: {'; '.join(reasons)}")
                continue
            if remembered_down and not is_last and plan.engine == "roformer" and remote_backend():
                logger.info(f"Skipping {plan.label} for {track_id}: {remembered_down}")
                # The ceiling's own words, where that is why: the check-up says them
                over = cloud_ceiling.reason()
                reasons.append(
                    _short_reason(
                        plan,
                        f"skipped, {over}"
                        if over
                        else "skipped, the cloud GPU did not answer a song just before",
                    )
                )
                remote_down = True
                continue
            ready, why = plan_status(plan)
            if not ready:
                logger.info(f"Skipping {plan.label} for {track_id}: {why}")
                reasons.append(_short_reason(plan, why or "unavailable"))
                if is_last:
                    raise RuntimeError(f"No separation engine can run: {'; '.join(reasons)}")
                continue

            self._purge_work_dirs(target_dir)
            # What this server's own songs took, once it has made a few (song_eta)
            on_cloud = plan.engine == "roformer" and bool(remote_backend())
            eta, tail = (
                song_eta.separation_seconds(plan.preset, on_cloud, duration)
                if duration
                else (None, None)
            )
            report.starts(eta, tail)
            plan_started = time.monotonic()
            if reasons:
                report(5.0, f"Using {plan.label} instead", eta)
            elif plan.engine == "demucs":
                report(5.0, "Initializing Demucs AI neural network...", eta)
            else:
                report(5.0, f"Starting {plan.label}…", eta)
            logger.info(f"Separating {audio_file.name} for {track_id} with {plan.label}")

            try:
                self._run_plan_again_if_refused(plan, audio_file, target_dir, report, cancel_event)
                found_vocals, found_instrumental = self._find_outputs(
                    target_dir, vocals_target, instrumental_target
                )
            except SeparationCancelled:
                self._purge_work_dirs(target_dir)
                raise
            except RemoteUnavailable as exc:
                self._purge_work_dirs(target_dir)
                if cancel_event is not None and cancel_event.is_set():
                    raise
                if not isinstance(exc, CloudCeilingReached):  # the GPU itself is not away
                    remote_separation.mark_down(str(exc))
                if is_last:
                    raise
                logger.warning(f"{plan.label} could not run on the cloud GPU for {track_id}: {exc}")
                reasons.append(_short_reason(plan, str(exc)))
                remote_down = True
                continue
            except (RuntimeError, OSError) as exc:
                self._purge_work_dirs(target_dir)
                if (cancel_event is not None and cancel_event.is_set()) or is_last:
                    raise
                logger.warning(f"{plan.label} failed for {track_id}; falling back: {exc}")
                reasons.append(_short_reason(plan, str(exc)))
                continue
            except BaseException:  # e.g. a progress callback aborting the job
                self._purge_work_dirs(target_dir)
                raise
            break
        else:
            if not has_cache:  # every plan was skipped or failed without raising (not expected)
                raise RuntimeError(f"Stem separation failed: {'; '.join(reasons)}")
            # No better preset could run: the cached stems still beat a cheaper fallback
            logger.warning(f"Kept the earlier stems for {track_id}: {'; '.join(reasons)}")
            report(100.0, "Kept the earlier stems", 0)
            return self._cached_result(target_dir, cached, requested, "; ".join(reasons) or None)

        # Move the stems to their standard paths directly under track_id. The old record goes
        # first, so a crash part-way leaves stems that count as Fast rather than over-claimed
        write_provenance(target_dir, None)
        # Parts split from the vocals being replaced describe a stem that is gone
        vocal_parts.drop_parts(target_dir)
        os.replace(found_vocals, vocals_target)
        os.replace(found_instrumental, instrumental_target)
        self._purge_work_dirs(target_dir)

        if not self._is_valid_stem(vocals_target) or not self._is_valid_stem(instrumental_target):
            raise RuntimeError("Separated stem output files are invalid or empty")

        ended = time.monotonic()
        elapsed = ended - started
        logger.info(f"Separated {track_id} with {plan.label} in {elapsed:.0f}s")
        if plan.engine == "roformer" and remote_backend():
            remote_separation.mark_up()
        separation = {
            "preset": plan.preset,
            "engine": plan.engine,
            "models": list(plan.models),
            "label": plan.label,
            "requested": requested.preset,
            "fallback_reason": "; ".join(reasons) or None,
            "elapsed_seconds": round(elapsed, 1),
            "separated_at": int(time.time()),
        }
        write_provenance(target_dir, separation)
        return {
            "vocals_path": str(vocals_target),
            "instrumental_path": str(instrumental_target),
            "separation": separation,
            # What the plan that ran took by itself, for the estimates of later songs
            # (song_eta.record); the record above counts the plans tried before it too
            "timing": {
                "seconds": round(ended - plan_started, 1),
                "tail": report.after_bar(ended),
                "cloud": on_cloud,
            },
        }

    @staticmethod
    def _cached_result(
        target_dir: Path,
        cached: dict | None,
        requested: SeparationPlan,
        fallback_reason: str | None,
    ) -> dict[str, Any]:
        """The cached stems' paths, plus their record (when there is one) answering this
        request."""
        result: dict[str, Any] = {
            "vocals_path": str(target_dir / "vocals.wav"),
            "instrumental_path": str(target_dir / "instrumental.wav"),
        }
        if cached is not None:
            result["separation"] = {
                **cached,
                "requested": requested.preset,
                "fallback_reason": fallback_reason,
            }
        return result

    @staticmethod
    def _find_outputs(
        target_dir: Path, vocals_target: Path, instrumental_target: Path
    ) -> tuple[Path, Path]:
        """The engine's vocals.wav / no_vocals.wav, wherever under target_dir it wrote them."""
        found_vocals = next((p for p in target_dir.rglob("vocals.wav") if p != vocals_target), None)
        found_instrumental = next(
            (p for p in target_dir.rglob("no_vocals.wav") if p != instrumental_target), None
        )
        if not found_vocals or not found_instrumental:
            raise RuntimeError(f"Could not locate separated stem outputs in {target_dir}")
        return found_vocals, found_instrumental

    def _command(self, plan: SeparationPlan, audio_file: Path, target_dir: Path) -> list[str]:
        if plan.engine == "demucs":
            cmd = [sys.executable, "-u", "-m", "demucs", "--two-stems=vocals", "-n", plan.models[0]]
            if demucs_supports_quality_flags():
                cmd += [
                    "--shifts",
                    str(plan.params.get("shifts", 1)),
                    "--overlap",
                    str(plan.params.get("overlap", 0.25)),
                    "--int24",
                    # Clip the rare overs instead of rescaling each stem by a different amount
                    "--clip-mode",
                    "clamp",
                ]
            return [*cmd, "-o", str(target_dir), str(audio_file)]

        if plan.engine == "stem_fission":
            return [
                sys.executable,
                "-u",
                "-m",
                "backend.workers.stem_fission_worker",
                "--audio",
                str(audio_file.resolve()),
                "--out",
                str((target_dir / STEM_FISSION_WORK_DIR).resolve()),
                "--model",
                plan.models[0],
                "--quality",
                str(plan.params.get("quality", "medium")),
                "--model-dir",
                str(stem_fission_model_dir().resolve()),
                "--allow-download",
                "1" if downloads_allowed() else "0",
            ]

        cmd = [
            sys.executable,
            "-u",
            "-m",
            "backend.workers.roformer_worker",
            "--audio",
            str(audio_file.resolve()),
            "--out",
            str((target_dir / ROFORMER_WORK_DIR).resolve()),
            "--models",
            *plan.models,
            "--overlap",
            str(plan.params.get("overlap", 2)),
            "--model-dir",
            str(model_dir().resolve()),
            "--allow-download",
            "1" if downloads_allowed() else "0",
        ]
        if len(plan.models) > 1:
            cmd += ["--ensemble", str(plan.params.get("ensemble", "avg_wave"))]
        first_tags, second_tags = plan.params.get("first_tags"), plan.params.get("second_tags")
        if first_tags and second_tags:
            # A model whose two outputs are not "vocals" and "instrumental" (see the worker)
            cmd += ["--first-tags", *first_tags, "--second-tags", *second_tags]
        return cmd

    def _run_plan_again_if_refused(
        self,
        plan: SeparationPlan,
        audio_file: Path,
        target_dir: Path,
        report: _ProgressReporter,
        cancel_event: Any | None,
    ) -> None:
        """Runs the plan, and once more when the cloud refused it in a way that may pass
        (RemoteUnavailable.again): one dropped connection used to send the song, and every
        song of the next half hour, to Fast. What the second try raises stands."""
        try:
            self._run_plan(plan, audio_file, target_dir, report, cancel_event)
            return
        except RemoteUnavailable as exc:
            if not exc.again or (cancel_event is not None and cancel_event.is_set()):
                raise
            logger.warning(f"The cloud GPU refused {plan.label} ({exc}); sending it once more")
        self._purge_work_dirs(target_dir)
        report(5.0, "The cloud GPU did not take the song. Trying once more…", None)
        waited = 0.0
        while waited < REMOTE_RETRY_AFTER_SEC:
            if cancel_event is not None and cancel_event.is_set():
                raise SeparationCancelled("Processing cancelled by user")
            time.sleep(min(0.25, REMOTE_RETRY_AFTER_SEC - waited))
            waited += 0.25
        self._run_plan(plan, audio_file, target_dir, report, cancel_event)

    def _run_plan(
        self,
        plan: SeparationPlan,
        audio_file: Path,
        target_dir: Path,
        report: _ProgressReporter,
        cancel_event: Any | None,
    ) -> None:
        if plan.engine == "roformer" and remote_backend():
            self._run_remote_plan(plan, audio_file, target_dir, report, cancel_event)
            return
        if plan.engine == "demucs":
            tracker = ProgressTracker(engine_label="Demucs AI", count_unit="seconds")
            extra: dict[str, Any] = {}
        else:
            label = model_label(plan.models[0]) if len(plan.models) == 1 else "RoFormer"
            tracker = ProgressTracker(plan.passes, engine_label=label, count_unit="chunks")
            extra = {"env": worker_env()}

        # stdout goes to DEVNULL so an unread pipe can never fill up and deadlock the child
        process = subprocess.Popen(
            self._command(plan, audio_file, target_dir),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            **extra,
        )
        watchdog = ProcessWatchdog(
            process,
            cancel_event,
            separation_timeout_seconds(),
            separation_stall_seconds(),
            label="stem separation",
        )
        watchdog.start()
        engine = {"demucs": "Demucs", "stem_fission": "Stem Fission"}.get(plan.engine, "RoFormer")
        cancelled_message = f"{engine} separation cancelled by user"

        try:
            if process.stderr:
                for line in process.stderr:
                    watchdog.touch()
                    if cancel_event and cancel_event.is_set():
                        logger.warning(f"{plan.label} cancelled by user")
                        raise SeparationCancelled(cancelled_message)
                    update = tracker.feed(line)
                    if update is not None:
                        report.engine(*update)
            process.wait()
        finally:
            watchdog.halt()
            # Guaranteed subprocess termination in all cases (cancellation, exceptions, or failure)
            if process.poll() is None:
                logger.warning(f"Terminating lingering {plan.label} subprocess")
                process.terminate()
                try:
                    process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    logger.warning(f"Force killing {plan.label} subprocess")
                    process.kill()
                    try:
                        process.wait(timeout=1)
                    except subprocess.TimeoutExpired:
                        pass
            if process.stderr and hasattr(process.stderr, "close"):
                quietly(process.stderr.close)
            watchdog.join(timeout=1)

        if (cancel_event is not None and cancel_event.is_set()) or watchdog.reason == "cancelled":
            raise SeparationCancelled(cancelled_message)
        if watchdog.reason in ("timeout", "stalled"):
            message = _failure_message(plan, process.returncode, tracker, watchdog.reason)
            logger.error(message)
            raise RuntimeError(message)
        if process.returncode != 0:
            message = _failure_message(plan, process.returncode, tracker)
            logger.error(message)
            raise RuntimeError(message)

    def _run_remote_plan(
        self,
        plan: SeparationPlan,
        audio_file: Path,
        target_dir: Path,
        report: _ProgressReporter,
        cancel_event: Any | None,
    ) -> None:
        """A RoFormer plan on the cloud GPU: the worker's own stderr, read through a queue."""
        label = model_label(plan.models[0]) if len(plan.models) == 1 else "RoFormer"
        tracker = ProgressTracker(plan.passes, engine_label=label, count_unit="chunks")
        report(5.0, f"Waiting for a cloud GPU for {plan.label}…", None)

        def on_line(line: str) -> None:
            update = tracker.feed(line)
            if update is not None:
                report.engine(*update)

        outcome = remote_separation.run_remote(
            plan,
            audio_file,
            target_dir / ROFORMER_WORK_DIR,
            on_line,
            cancel_event,
            timeout_s=separation_timeout_seconds(),
            stall_s=separation_stall_seconds(),
            queue_s=remote_queue_seconds(),
            on_started=lambda: report(5.0, f"{plan.label} is running on a cloud GPU…", None),
            on_alive=report.again,
            # A split's "vocals" are one part of the song's: lyrics are never timed on them
            **({"keep_emission": False} if plan.params.get("split") else {}),
        )
        if (cancel_event is not None and cancel_event.is_set()) or outcome.reason == "cancelled":
            raise SeparationCancelled("RoFormer separation cancelled by user")
        if outcome.reason in ("timeout", "stalled"):
            message = _failure_message(
                plan, outcome.returncode, tracker, outcome.reason, outcome.remote_limit
            )
            logger.error(message)
            raise RuntimeError(message)
        if outcome.returncode != 0:
            message = _failure_message(plan, outcome.returncode, tracker)
            logger.error(message)
            raise RuntimeError(message)

    def split_vocals(
        self,
        source_path: str,
        work_id: str,
        plan: SeparationPlan,
        progress_callback: Any | None = None,
        cancel_event: Any | None = None,
    ) -> tuple[Path, Path]:
        """Run a vocal split plan (see vocal_parts.split_plan) over a vocal stem.

        Returns the model's two outputs, still inside output_base_dir/work_id: its "vocals"
        (for a lead/backing split, the lead) and the rest of what it was given. The caller
        moves them into place and removes the work folder. Unlike separate_stems there is no
        cache and no cheaper plan to fall back to: raises SeparationCancelled on cancel,
        RemoteUnavailable when the cloud GPU cannot be reached, RuntimeError otherwise.
        """
        source = Path(source_path)
        if not self._is_valid_stem(source):
            raise FileNotFoundError(f"Vocal stem not found or empty: {source_path}")
        ready, why = plan_status(plan)
        if not ready:
            raise RuntimeError(f"{plan.label} cannot run: {why or 'RoFormer is unavailable'}")

        work_dir = self.output_base_dir / work_id
        work_dir.mkdir(parents=True, exist_ok=True)
        self._purge_work_dirs(work_dir)
        report = _ProgressReporter(progress_callback)
        report(5.0, f"Starting {plan.label}…", None)
        logger.info(f"Splitting {source.name} in {work_id} with {plan.label}")
        try:
            self._run_plan(plan, source, work_dir, report, cancel_event)
            # The work folder holds no finished stems of its own to tell the outputs from
            first, second = self._find_outputs(
                work_dir, work_dir / "vocals.wav", work_dir / "instrumental.wav"
            )
        except BaseException:
            self._purge_work_dirs(work_dir)
            raise
        if not self._is_valid_stem(first) or not self._is_valid_stem(second):
            self._purge_work_dirs(work_dir)
            raise RuntimeError(f"{plan.label} wrote invalid or empty stems")
        return first, second

    def set_custom_instrumental(self, track_id: str, custom_file_path: str) -> str:
        """Override the instrumental stem with a user-supplied audio file."""
        if not track_id or not str(track_id).strip():
            raise ValueError("track_id cannot be empty")
        src_path = Path(custom_file_path)
        if not src_path.exists():
            raise FileNotFoundError(f"Custom instrumental file not found: {custom_file_path}")

        target_dir = self.output_base_dir / track_id
        target_dir.mkdir(parents=True, exist_ok=True)
        instrumental_target = target_dir / "instrumental.wav"
        shutil.copy2(src_path, instrumental_target)
        return str(instrumental_target)
