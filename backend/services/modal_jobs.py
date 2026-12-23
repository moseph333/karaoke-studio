"""Jobs on the deployed Modal app (gpu/modal_app.py), followed through an ephemeral queue.

Shared by remote_separation (RoFormer on a GPU) and remote_render (video export on a CPU).
The function is spawned rather than awaited so the job can be cancelled. It puts STARTED on
the queue once it runs, then its own output lines; the result comes back as the call's
return value. RemoteUnavailable means the service could not be reached, refused or lost the
call, or nothing started the job in time, so the caller should fall back to running locally.
"""

import logging
import queue
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from backend.services import cloud_app, cloud_ceiling
from backend.services.process_watchdog import duration_text
from backend.services.separation_presets import remote_app_name
from backend.services.still_going import ticking

logger = logging.getLogger(__name__)

# First item a Modal function puts on the queue once it runs (same value in gpu/modal_app.py)
STARTED = "\x00karaoke-gpu-started"
_POLL_SECONDS = 1.0
_BATCH = 500
_WAITING_REPORT_SECONDS = 5.0


class RemoteUnavailable(RuntimeError):
    """The cloud service cannot take the job: not deployed, bad credentials, nothing free, or
    any other error from the Modal client that is not the job's own failure.

    ``again`` says the refusal may pass by itself and came without a long wait (a dropped
    connection, a server error, a rate limit), so the job is worth sending once more
    before the caller falls back. It is false where a second try would say the same (the
    app is not deployed, the credentials are wrong, the package is missing) or cost the
    person minutes more (no machine started the job in the time allowed)."""

    def __init__(self, message: str, *, again: bool = False) -> None:
        super().__init__(message)
        self.again = again


class CloudCeilingReached(RemoteUnavailable):
    """The cloud has run as long as the owner lets it in a day (``services/cloud_ceiling``):
    the job was not sent. Its text is the reason."""


@dataclass
class RemoteOutcome:
    returncode: int | None
    reason: str | None = None  # "cancelled", "timeout" or "stalled" when the job was stopped
    # A "timeout" that was the deployed function's own limit, not the server's timeout_s
    remote_limit: bool = False


def _cancel(call: Any) -> None:
    try:
        call.cancel()
    except Exception as exc:  # the call may already be over; nothing more to do
        logger.warning(f"Could not cancel the cloud job: {exc}")


def run_modal_job(
    function_name: str,
    kwargs: dict[str, Any],
    on_line: Callable[[str], None],
    cancel_event: Any | None,
    *,
    timeout_s: float,
    stall_s: float,
    queue_s: float,
    on_started: Callable[[], None] | None = None,
    on_waiting: Callable[[float], None] | None = None,
    on_alive: Callable[[], None] | None = None,
    resource: str = "GPU",
    queue_setting: str = "SEPARATION_REMOTE_QUEUE_SEC",
) -> tuple[RemoteOutcome, dict | None]:
    """Spawn function_name(**kwargs, lines=queue) and follow it until it ends.

    on_line receives each line the function puts on the queue; on_started fires once it
    runs, and until then on_waiting gets the seconds waited so far, about every 5 seconds.
    on_alive is called every few seconds from the moment the job is sent until it is over
    (still_going.ticking, on a thread of its own): while the arguments go up, while no
    machine has started, while the function works without a line, while the result comes
    back. It is for the caller's heartbeat; what it raises is dropped.
    Returns the outcome and, when the function returned a dict, that dict (also on a
    non-zero returncode). Any exception while following, including one raised by on_line,
    cancels the remote call before it propagates. Every error of the Modal client itself
    (modal.exception.Error: looking the function up, spawning it, reading the queue) is
    raised as RemoteUnavailable; an exception the remote function raised is a failed job.
    With a daily ceiling on cloud time that is reached (CLOUD_DAILY_MINUTES), nothing is
    sent and CloudCeilingReached, a RemoteUnavailable, is raised.
    """
    over = cloud_ceiling.reason()
    if over:
        raise CloudCeilingReached(over)
    try:
        import modal
        from modal import exception as modal_errors
    except ImportError as exc:
        raise RemoteUnavailable("the modal package is not installed") from exc

    unavailable = (
        modal_errors.NotFoundError,
        modal_errors.AuthError,
        modal_errors.ConnectionError,
        modal_errors.InternalFailure,
    )
    # For the owner's stats page: how long a cloud machine worked on the job, from when it
    # started it to when this server let go of it, however that came about
    ran_from: list[float] = []
    ended_well = False

    def started() -> None:
        ran_from.append(time.monotonic())
        if on_started:
            on_started()

    try:
        function = modal.Function.from_name(remote_app_name(), function_name)
        with modal.Queue.ephemeral() as lines, ticking(on_alive):
            call = function.spawn(**kwargs, lines=lines)
            try:
                outcome, result = _follow(
                    call,
                    lines,
                    on_line,
                    cancel_event,
                    timeout_s=timeout_s,
                    stall_s=stall_s,
                    queue_s=queue_s,
                    on_started=started,
                    on_waiting=on_waiting,
                    job_timeout=modal_errors.FunctionTimeoutError,
                    unavailable=unavailable,
                    resource=resource,
                    queue_setting=queue_setting,
                )
                ended_well = outcome.returncode == 0
                # Which version of the app answered, for the owner's stats page
                cloud_app.note(function_name, result)
                return outcome, result
            except BaseException:
                _cancel(call)
                raise
            finally:
                if ran_from:
                    from backend.services import server_stats

                    server_stats.cloud_job(
                        function_name, time.monotonic() - ran_from[0], ended_well
                    )
    except modal_errors.Error as exc:
        # Not only the four above: a spending limit, a rate limit, a request too large or a
        # server error would otherwise pass the callers' fallbacks and fail the whole job
        # A missing app and wrong credentials say the same a second time
        lasting = isinstance(exc, (modal_errors.NotFoundError, modal_errors.AuthError))
        raise RemoteUnavailable(
            f"the cloud {resource} is unavailable ({type(exc).__name__}: {exc})",
            again=not lasting,
        ) from exc


def _follow(
    call: Any,
    lines: Any,
    on_line: Callable[[str], None],
    cancel_event: Any | None,
    *,
    timeout_s: float,
    stall_s: float,
    queue_s: float,
    on_started: Callable[[], None] | None,
    on_waiting: Callable[[float], None] | None,
    job_timeout: type[BaseException],
    unavailable: tuple[type[BaseException], ...],
    resource: str,
    queue_setting: str,
) -> tuple[RemoteOutcome, dict | None]:
    started_at = time.monotonic()
    last_output = started_at
    last_waiting_report = started_at
    running = False

    def deliver(items: list) -> None:
        nonlocal running, last_output
        for item in items:
            if item == STARTED:
                running = True
                waited = time.monotonic() - started_at
                logger.info(f"The cloud {resource} job started after {waited:.0f} s in the queue")
                if on_started:
                    on_started()
            else:
                on_line(str(item))
            last_output = time.monotonic()

    while True:
        if cancel_event is not None and cancel_event.is_set():
            _cancel(call)
            return RemoteOutcome(None, "cancelled"), None
        now = time.monotonic()
        if not running and now - started_at > queue_s:
            _cancel(call)
            raise RemoteUnavailable(
                f"no cloud {resource} started the job within {duration_text(queue_s)} "
                f"({queue_setting})"
            )
        if not running and on_waiting and now - last_waiting_report >= _WAITING_REPORT_SECONDS:
            last_waiting_report = now
            on_waiting(now - started_at)
        if now - started_at > timeout_s:
            _cancel(call)
            return RemoteOutcome(None, "timeout"), None
        if running and now - last_output > stall_s:
            _cancel(call)
            return RemoteOutcome(None, "stalled"), None

        try:
            deliver(lines.get_many(_BATCH, timeout=_POLL_SECONDS))
        except queue.Empty:
            pass
        try:
            result = call.get(timeout=0)
        except job_timeout:  # the function hit its own time limit
            return RemoteOutcome(None, "timeout", remote_limit=True), None
        except TimeoutError:  # still running
            continue
        except unavailable:
            raise
        except Exception as exc:  # the function itself raised
            # The progress line only reaches the job's status; the log keeps the traceback
            logger.warning(f"The cloud {resource} job raised", exc_info=True)
            on_line(f"The cloud {resource} job failed: {type(exc).__name__}: {exc}")
            return RemoteOutcome(1), None

        # Finished: collect the last lines before the queue goes away
        while items := lines.get_many(_BATCH, block=False):
            deliver(items)
        if not isinstance(result, dict):
            on_line(f"The cloud {resource} job returned nothing usable")
            return RemoteOutcome(1), None
        return RemoteOutcome(int(result.get("returncode", 1))), result
