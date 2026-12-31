"""The cloud GPU client: spawning the Modal job, following its queue, giving up and cancelling.

A stand-in `modal` module replaces the real client, so nothing leaves the machine.
"""

import ast
import json
import queue
import sys
import threading
import time
import types
from contextlib import contextmanager

import pytest

from backend.services import remote_separation as remote
from backend.services import separation_presets as presets
from backend.services import still_going
from backend.services.process_watchdog import PROJECT_ROOT


class FakeQueue:
    def __init__(self, items, error=None):
        self.items = list(items)
        self.error = error

    def get_many(self, n_values, block=True, timeout=None):
        if self.error is not None:
            raise self.error
        if not self.items:
            if block:
                raise queue.Empty
            return []
        taken, self.items = self.items[:n_values], self.items[n_values:]
        return taken


class FakeCall:
    def __init__(self, result=None, polls_before_done=1, error=None):
        self.result = result
        self.polls_left = polls_before_done
        self.error = error
        self.cancelled = False

    def get(self, timeout=None):
        if self.polls_left > 0:
            self.polls_left -= 1
            raise TimeoutError
        if self.error is not None:
            raise self.error
        return self.result

    def cancel(self):
        self.cancelled = True


@pytest.fixture
def fake_modal(monkeypatch):
    """Installs a stand-in modal client; set .call, .items, .spawn_error and .queue_error
    before running. Its errors share the base class the real client's do."""
    errors = types.ModuleType("modal.exception")
    errors.Error = type("Error", (Exception,), {})
    for name in (
        "NotFoundError",
        "AuthError",
        "ConnectionError",
        "InternalFailure",
        "ResourceExhaustedError",
        "ServiceError",
        "RequestSizeError",
    ):
        setattr(errors, name, type(name, (errors.Error,), {}))
    errors.FunctionTimeoutError = type("FunctionTimeoutError", (errors.Error,), {})
    state = types.SimpleNamespace(
        errors=errors, call=FakeCall(), items=[], spawn_error=None, queue_error=None
    )

    def from_name(app_name, name):
        state.target = (app_name, name)

        def spawn(**kwargs):
            if state.spawn_error is not None:
                raise state.spawn_error
            state.kwargs = kwargs
            return state.call

        return types.SimpleNamespace(spawn=spawn)

    @contextmanager
    def ephemeral():
        state.queue = FakeQueue(state.items, state.queue_error)
        yield state.queue

    module = types.ModuleType("modal")
    module.Function = types.SimpleNamespace(from_name=from_name)
    module.Queue = types.SimpleNamespace(ephemeral=ephemeral)
    module.exception = errors
    monkeypatch.setitem(sys.modules, "modal", module)
    monkeypatch.setitem(sys.modules, "modal.exception", errors)
    return state


def modal_jobs_module():
    """The stand-in modal client that is installed."""
    return sys.modules["modal"]


def _run(tmp_path, plan=None, cancel_event=None, **limits):
    song = tmp_path / "song.wav"
    song.write_bytes(b"RIFF-song")
    lines: list[str] = []
    started: list[bool] = []
    settings = {"timeout_s": 60.0, "stall_s": 60.0, "queue_s": 60.0, **limits}
    outcome = remote.run_remote(
        plan or presets.preset_plan("balanced"),
        song,
        tmp_path / "out",
        lines.append,
        cancel_event,
        on_started=lambda: started.append(True),
        **settings,
    )
    return outcome, lines, started


def test_a_job_streams_worker_lines_and_saves_both_stems(tmp_path, fake_modal):
    fake_modal.items = [remote.STARTED, "Loading model 1\n", '{"event": "stage"}\n']
    fake_modal.call = FakeCall({"returncode": 0, "vocals": b"RIFFv", "no_vocals": b"RIFFn"})

    outcome, lines, started = _run(tmp_path, plan=presets.preset_plan("best"))

    assert outcome == remote.RemoteOutcome(0)
    assert lines == ["Loading model 1\n", '{"event": "stage"}\n']
    assert started == [True]
    assert (tmp_path / "out" / "vocals.wav").read_bytes() == b"RIFFv"
    assert (tmp_path / "out" / "no_vocals.wav").read_bytes() == b"RIFFn"
    assert fake_modal.target == ("karaoke-studio-gpu", "separate")
    kwargs = fake_modal.kwargs
    assert kwargs["audio"] == b"RIFF-song"
    assert kwargs["filename"] == "song.wav"
    assert kwargs["models"] == list(presets.DEFAULT_BEST_MODELS)
    assert (kwargs["overlap"], kwargs["ensemble"]) == (4, "avg_wave")
    assert kwargs["lines"] is fake_modal.queue


class SlowCall(FakeCall):
    """A job that takes a moment each time it is asked whether it is done."""

    def get(self, timeout=None):
        time.sleep(0.02)
        return super().get(timeout)


def _run_alive(tmp_path, on_alive):
    song = tmp_path / "song.wav"
    song.write_bytes(b"RIFF-song")
    return remote.run_remote(
        presets.preset_plan("balanced"),
        song,
        tmp_path / "out",
        lambda line: None,
        None,
        timeout_s=60.0,
        stall_s=60.0,
        queue_s=60.0,
        on_alive=on_alive,
    )


def test_a_job_waiting_for_a_gpu_keeps_saying_it_is_still_going(tmp_path, fake_modal, monkeypatch):
    """Nothing comes back from a job no GPU has started; the song's heartbeat stopped."""
    monkeypatch.setattr(still_going, "EVERY_SECONDS", 0.03)
    fake_modal.call = SlowCall({"returncode": 0}, polls_before_done=12)  # about a quarter second
    ticks: list[float] = []

    outcome = _run_alive(tmp_path, lambda: ticks.append(time.monotonic()))

    assert outcome == remote.RemoteOutcome(0)
    assert len(ticks) >= 3
    said = len(ticks)
    time.sleep(0.1)
    assert len(ticks) == said  # and stops with the job


def test_it_says_so_while_the_audio_is_sent_up_too(tmp_path, fake_modal, monkeypatch):
    monkeypatch.setattr(still_going, "EVERY_SECONDS", 0.03)
    ticks: list[str] = []
    spawn = modal_jobs_module().Function.from_name

    def slow_from_name(app_name, name):
        function = spawn(app_name, name)

        def slow_spawn(**kwargs):
            time.sleep(0.2)  # the song's audio going up
            ticks.append("sent")
            return function.spawn(**kwargs)

        return types.SimpleNamespace(spawn=slow_spawn)

    monkeypatch.setattr(modal_jobs_module().Function, "from_name", slow_from_name)
    fake_modal.call = FakeCall({"returncode": 0})

    _run_alive(tmp_path, lambda: ticks.append("alive"))

    assert ticks.index("sent") >= 3  # said several times before the upload was through


def test_a_tick_that_raises_does_not_fail_the_job(tmp_path, fake_modal, monkeypatch):
    monkeypatch.setattr(still_going, "EVERY_SECONDS", 0.03)
    fake_modal.call = SlowCall({"returncode": 0}, polls_before_done=6)

    def broken():
        raise RuntimeError("Processing cancelled by user")

    assert _run_alive(tmp_path, broken) == remote.RemoteOutcome(0)


def test_no_gpu_in_time_cancels_the_job_and_reports_unavailable(tmp_path, fake_modal):
    fake_modal.call = FakeCall(polls_before_done=10**9)

    with pytest.raises(remote.RemoteUnavailable, match="no cloud GPU started the job"):
        _run(tmp_path, queue_s=0.01)
    assert fake_modal.call.cancelled


def test_a_job_that_goes_silent_is_stopped(tmp_path, fake_modal):
    fake_modal.items = [remote.STARTED]
    fake_modal.call = FakeCall(polls_before_done=10**9)

    outcome, _, started = _run(tmp_path, stall_s=0.01)

    assert outcome == remote.RemoteOutcome(None, "stalled")
    assert started == [True]
    assert fake_modal.call.cancelled


def test_the_overall_time_limit_stops_the_job(tmp_path, fake_modal):
    fake_modal.items = [remote.STARTED]
    fake_modal.call = FakeCall(polls_before_done=10**9)

    outcome, _, _ = _run(tmp_path, timeout_s=0.01)

    assert outcome == remote.RemoteOutcome(None, "timeout")
    assert fake_modal.call.cancelled


def test_cancel_stops_the_job(tmp_path, fake_modal):
    fake_modal.call = FakeCall(polls_before_done=10**9)
    cancel = threading.Event()
    cancel.set()

    outcome, _, _ = _run(tmp_path, cancel_event=cancel)

    assert outcome == remote.RemoteOutcome(None, "cancelled")
    assert fake_modal.call.cancelled


def test_a_missing_app_or_bad_credentials_mean_unavailable(tmp_path, fake_modal):
    fake_modal.spawn_error = fake_modal.errors.NotFoundError("App 'karaoke-studio-gpu' not found")

    with pytest.raises(remote.RemoteUnavailable, match="NotFoundError"):
        _run(tmp_path)


@pytest.mark.parametrize("name", ["ResourceExhaustedError", "ServiceError", "RequestSizeError"])
def test_any_other_error_of_the_modal_client_means_unavailable_too(tmp_path, fake_modal, name):
    fake_modal.spawn_error = getattr(fake_modal.errors, name)("the workspace is over its limit")

    with pytest.raises(remote.RemoteUnavailable, match=f"{name}: the workspace is over"):
        _run(tmp_path)


def _refusal(tmp_path, **limits):
    with pytest.raises(remote.RemoteUnavailable) as refused:
        _run(tmp_path, **limits)
    return refused.value


@pytest.mark.parametrize(
    "name", ["ConnectionError", "ResourceExhaustedError", "ServiceError", "RequestSizeError"]
)
def test_a_refusal_that_may_pass_is_worth_sending_once_more(tmp_path, fake_modal, name):
    fake_modal.spawn_error = getattr(fake_modal.errors, name)("try later")

    assert _refusal(tmp_path).again is True


@pytest.mark.parametrize("name", ["NotFoundError", "AuthError"])
def test_a_missing_app_or_bad_credentials_say_the_same_a_second_time(tmp_path, fake_modal, name):
    fake_modal.spawn_error = getattr(fake_modal.errors, name)("no")

    assert _refusal(tmp_path).again is False


def test_a_job_no_gpu_started_is_not_sent_again_to_wait_as_long(tmp_path, fake_modal):
    fake_modal.call = FakeCall(polls_before_done=10**9)

    assert _refusal(tmp_path, queue_s=0.01).again is False


def test_losing_the_queue_while_the_job_runs_cancels_it_and_means_unavailable(tmp_path, fake_modal):
    fake_modal.call = FakeCall(polls_before_done=10**9)
    fake_modal.queue_error = fake_modal.errors.ServiceError("503")

    with pytest.raises(remote.RemoteUnavailable, match="ServiceError"):
        _run(tmp_path)
    assert fake_modal.call.cancelled


def test_a_modal_error_raised_by_the_job_itself_is_a_failed_job(tmp_path, fake_modal):
    fake_modal.items = [remote.STARTED]
    fake_modal.call = FakeCall(
        polls_before_done=0, error=fake_modal.errors.RequestSizeError("result too large")
    )

    outcome, lines, _ = _run(tmp_path)

    assert outcome == remote.RemoteOutcome(1)
    assert lines == ["The cloud GPU job failed: RequestSizeError: result too large"]


def test_the_real_modal_clients_errors_share_the_base_class_the_fallback_catches():
    modal_errors = pytest.importorskip("modal.exception")

    for name in ("NotFoundError", "AuthError", "ConnectionError", "InternalFailure"):
        assert issubclass(getattr(modal_errors, name), modal_errors.Error)
    assert issubclass(modal_errors.FunctionTimeoutError, modal_errors.Error)
    # The callers' own fallbacks catch RuntimeError and OSError, which these are not
    assert not issubclass(modal_errors.Error, (RuntimeError, OSError))


def test_a_job_that_raises_counts_as_a_failure(tmp_path, fake_modal, caplog):
    fake_modal.items = [remote.STARTED]
    fake_modal.call = FakeCall(polls_before_done=0, error=RuntimeError("boom"))

    outcome, lines, _ = _run(tmp_path)

    assert outcome == remote.RemoteOutcome(1)
    assert lines == ["The cloud GPU job failed: RuntimeError: boom"]
    # The log keeps the traceback the progress line leaves out
    (record,) = [r for r in caplog.records if "cloud GPU job raised" in r.getMessage()]
    assert record.exc_info and record.exc_info[0] is RuntimeError


def test_the_gpu_functions_own_time_limit_is_a_timeout(tmp_path, fake_modal):
    fake_modal.items = [remote.STARTED]
    fake_modal.call = FakeCall(polls_before_done=0, error=fake_modal.errors.FunctionTimeoutError())

    outcome, _, _ = _run(tmp_path)

    assert outcome == remote.RemoteOutcome(None, "timeout", remote_limit=True)


def test_a_failed_worker_returns_its_exit_code_without_stems(tmp_path, fake_modal):
    fake_modal.items = [remote.STARTED, '{"event": "error", "code": "failed"}\n']
    fake_modal.call = FakeCall({"returncode": 5})

    outcome, lines, _ = _run(tmp_path)

    assert outcome == remote.RemoteOutcome(5)
    assert lines == ['{"event": "error", "code": "failed"}\n']
    assert not (tmp_path / "out").exists()


def test_without_the_modal_package_the_gpu_is_unavailable(tmp_path, monkeypatch):
    monkeypatch.setitem(sys.modules, "modal", None)

    with pytest.raises(remote.RemoteUnavailable, match="modal package is not installed"):
        _run(tmp_path)


def test_stem_tags_are_sent_only_by_the_plans_that_have_them(tmp_path, fake_modal):
    """A cloud app deployed before it knew the tags must keep serving everything else."""
    fake_modal.items = [remote.STARTED]
    fake_modal.call = FakeCall({"returncode": 0, "vocals": b"RIFFv", "no_vocals": b"RIFFn"})
    usual = {"audio", "filename", "models", "overlap", "ensemble", "lines"}

    _run(tmp_path)
    assert set(fake_modal.kwargs) == usual
    _run(tmp_path, plan=presets.preset_plan("best"))
    assert set(fake_modal.kwargs) == usual

    tagged = presets.SeparationPlan(
        preset="male_female",
        engine="roformer",
        models=("duet.ckpt",),
        params={"overlap": 2, "first_tags": ("male",), "second_tags": ("female",)},
    )
    _run(tmp_path, plan=tagged, keep_emission=False)
    assert set(fake_modal.kwargs) == usual | {"first_tags", "second_tags"}
    assert (fake_modal.kwargs["first_tags"], fake_modal.kwargs["second_tags"]) == (
        ["male"],
        ["female"],
    )


def test_a_stem_fission_plan_asks_the_gpu_for_that_engine(tmp_path, fake_modal, monkeypatch):
    monkeypatch.setenv("SEPARATION_STEM_FISSION", "best")
    fake_modal.items = [remote.STARTED, '{"event": "stage", "pct": 100, "detail": "Stems ready"}\n']
    fake_modal.call = FakeCall({"returncode": 0, "vocals": b"RIFFv", "no_vocals": b"RIFFn"})

    outcome, _, _ = _run(tmp_path, plan=presets.preset_plan("best"))

    assert outcome == remote.RemoteOutcome(0)
    assert (tmp_path / "out" / "vocals.wav").read_bytes() == b"RIFFv"
    assert (tmp_path / "out" / "no_vocals.wav").read_bytes() == b"RIFFn"
    assert fake_modal.kwargs["models"] == ["v1-Large"]
    assert fake_modal.kwargs["engine"] == "stem_fission"
    assert fake_modal.kwargs["quality"] == "highest"
    assert "first_tags" not in fake_modal.kwargs


def test_every_argument_the_server_sends_is_one_the_gpu_function_takes_with_a_default():
    tree = ast.parse((PROJECT_ROOT / "gpu" / "modal_app.py").read_text())
    (separate,) = [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.FunctionDef) and node.name == "separate"
    ]
    names = [arg.arg for arg in separate.args.args]
    # Every parameter has a default, so an older server's call still works
    assert len(separate.args.defaults) == len(names)
    assert {"audio", "filename", "models", "overlap", "ensemble", "lines", "warmup"} <= set(names)
    assert {"first_tags", "second_tags", "engine", "quality"} <= set(names)
    # ... and the tags reach the worker under the flags it reads
    source = ast.unparse(separate)
    assert "'--first-tags', *first_tags, '--second-tags', *second_tags" in source


def test_the_model_volume_defaults_to_karaoke_models_and_can_be_named():
    """Prod keeps karaoke-models. A staging deploy sets SEPARATION_REMOTE_VOLUME."""
    source = (PROJECT_ROOT / "gpu" / "modal_app.py").read_text()
    assert 'os.environ.get("SEPARATION_REMOTE_VOLUME", "").strip() or "karaoke-models"' in source
    assert "modal.Volume.from_name(VOLUME_NAME, create_if_missing=True)" in source
    assert 'modal.Volume.from_name("karaoke-models"' not in source
    assert 'os.environ.get("SEPARATION_REMOTE_APP", "").strip() or "karaoke-studio-gpu"' in source


def test_the_gpu_app_uses_the_same_start_marker():
    tree = ast.parse((PROJECT_ROOT / "gpu" / "modal_app.py").read_text())
    markers = [
        ast.literal_eval(node.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Assign)
        and any(isinstance(t, ast.Name) and t.id == "STARTED" for t in node.targets)
    ]
    assert markers == [remote.STARTED]


def test_the_gpu_functions_time_limit_is_read_at_deploy_time_and_defaults_to_30_minutes():
    tree = ast.parse((PROJECT_ROOT / "gpu" / "modal_app.py").read_text())
    (limit,) = [
        ast.unparse(node.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Assign)
        and any(
            isinstance(t, ast.Name) and t.id == "SEPARATE_TIMEOUT_SECONDS" for t in node.targets
        )
    ]
    assert limit == "int(os.environ.get('SEPARATION_REMOTE_TIMEOUT_SEC', '1800'))"

    (separate,) = [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.FunctionDef) and node.name == "separate"
    ]
    (decorator,) = separate.decorator_list
    options = {keyword.arg: ast.unparse(keyword.value) for keyword in decorator.keywords}
    assert options["timeout"] == "SEPARATE_TIMEOUT_SECONDS"


def test_an_aborting_progress_callback_cancels_the_cloud_job(tmp_path, fake_modal):
    fake_modal.items = [remote.STARTED, "Loading model 1\n"]
    fake_modal.call = FakeCall(polls_before_done=10**9)
    song = tmp_path / "song.wav"
    song.write_bytes(b"RIFF-song")

    def abort(line):
        raise RuntimeError("Separation was cancelled by the job")

    with pytest.raises(RuntimeError, match="cancelled by the job"):
        remote.run_remote(
            presets.preset_plan("balanced"),
            song,
            tmp_path / "out",
            abort,
            None,
            timeout_s=60.0,
            stall_s=60.0,
            queue_s=60.0,
        )
    assert fake_modal.call.cancelled


def test_the_gpus_emission_is_kept_for_the_new_vocals(tmp_path, fake_modal):
    from backend.services import emission_cache

    emission = b"\x93NUMPY-array-bytes"
    fake_modal.items = [remote.STARTED]
    fake_modal.call = FakeCall(
        {"returncode": 0, "vocals": b"RIFFv", "no_vocals": b"RIFFn", "emission": emission}
    )

    outcome, _, _ = _run(tmp_path)

    assert outcome == remote.RemoteOutcome(0)
    kept = emission_cache.path_for(tmp_path / "out" / "vocals.wav")
    assert kept.read_bytes() == emission


def test_a_vocal_splits_emission_is_not_kept(tmp_path, fake_modal):
    from backend.services import emission_cache, vocal_parts

    fake_modal.items = [remote.STARTED]
    fake_modal.call = FakeCall(
        {"returncode": 0, "vocals": b"RIFFv", "no_vocals": b"RIFFn", "emission": b"\x93NUMPY"}
    )

    outcome, _, _ = _run(tmp_path, plan=vocal_parts.split_plan("lead_backing"), keep_emission=False)

    assert outcome == remote.RemoteOutcome(0)
    assert (tmp_path / "out" / "vocals.wav").read_bytes() == b"RIFFv"
    assert (tmp_path / "out" / "no_vocals.wav").read_bytes() == b"RIFFn"
    assert not emission_cache.path_for(tmp_path / "out" / "vocals.wav").exists()
    # The deployed function is called with exactly the arguments of an ordinary separation
    assert set(fake_modal.kwargs) == {"audio", "filename", "models", "overlap", "ensemble", "lines"}


@pytest.mark.parametrize("emission", [None, b"not an array"])
def test_stems_without_a_usable_emission_still_arrive(tmp_path, fake_modal, emission):
    from backend.services import emission_cache

    fake_modal.items = [remote.STARTED]
    result = {"returncode": 0, "vocals": b"RIFFv", "no_vocals": b"RIFFn"}
    if emission is not None:
        result["emission"] = emission
    fake_modal.call = FakeCall(result)

    outcome, _, _ = _run(tmp_path)

    assert outcome == remote.RemoteOutcome(0)
    assert (tmp_path / "out" / "vocals.wav").read_bytes() == b"RIFFv"
    assert not emission_cache.path_for(tmp_path / "out" / "vocals.wav").exists()


def test_the_gpu_app_calls_the_ctc_workers_emission_mode_correctly():
    from backend.workers import ctc_align_worker

    tree = ast.parse((PROJECT_ROOT / "gpu" / "modal_app.py").read_text())
    function = next(
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.FunctionDef) and node.name == "_emission"
    )
    cmd = next(
        node.value
        for node in ast.walk(function)
        if isinstance(node, ast.Assign) and any(getattr(t, "id", "") == "cmd" for t in node.targets)
    )
    parts = [e.value if isinstance(e, ast.Constant) else "value" for e in cmd.elts]
    assert parts[1:4] == ["-u", "-m", "backend.workers.ctc_align_worker"]
    args = ctc_align_worker.parse_args(parts[4:])
    assert args.emission is not None and args.out is not None and args.model_dir is not None


def _heard() -> bytes:
    return json.dumps({"version": 1, "language": "en", "segments": []}).encode()


def test_what_the_gpu_heard_is_kept_for_the_new_vocals(tmp_path, fake_modal):
    from backend.services import transcript_cache

    fake_modal.items = [remote.STARTED]
    fake_modal.call = FakeCall(
        {"returncode": 0, "vocals": b"RIFFv", "no_vocals": b"RIFFn", "transcript": _heard()}
    )

    outcome, _, _ = _run(tmp_path)

    assert outcome == remote.RemoteOutcome(0)
    assert transcript_cache.load(tmp_path / "out" / "vocals.wav")["language"] == "en"


@pytest.mark.parametrize("transcript", [None, b"not json", b'{"version": 9}'])
def test_stems_without_a_usable_transcript_still_arrive(tmp_path, fake_modal, transcript):
    """An older cloud app sends none; the stems are what the call is for."""
    from backend.services import transcript_cache

    fake_modal.items = [remote.STARTED]
    result = {"returncode": 0, "vocals": b"RIFFv", "no_vocals": b"RIFFn"}
    if transcript is not None:
        result["transcript"] = transcript
    fake_modal.call = FakeCall(result)

    outcome, _, _ = _run(tmp_path)

    assert outcome == remote.RemoteOutcome(0)
    assert (tmp_path / "out" / "vocals.wav").read_bytes() == b"RIFFv"
    assert transcript_cache.load(tmp_path / "out" / "vocals.wav") is None


def test_a_vocal_splits_transcript_is_not_kept(tmp_path, fake_modal):
    from backend.services import transcript_cache, vocal_parts

    fake_modal.items = [remote.STARTED]
    fake_modal.call = FakeCall(
        {"returncode": 0, "vocals": b"RIFFv", "no_vocals": b"RIFFn", "transcript": _heard()}
    )

    _run(tmp_path, plan=vocal_parts.split_plan("lead_backing"), keep_emission=False)

    assert transcript_cache.load(tmp_path / "out" / "vocals.wav") is None


def _gpu_function(name: str) -> ast.FunctionDef:
    tree = ast.parse((PROJECT_ROOT / "gpu" / "modal_app.py").read_text())
    return next(
        node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef) and node.name == name
    )


def test_the_gpu_app_calls_the_transcribe_worker_correctly():
    from backend.workers import transcribe_worker

    cmd = next(
        node.value
        for node in ast.walk(_gpu_function("_transcript"))
        if isinstance(node, ast.Assign) and any(getattr(t, "id", "") == "cmd" for t in node.targets)
    )
    parts = [e.value if isinstance(e, ast.Constant) else "value" for e in cmd.elts]
    assert parts[1:4] == ["-u", "-m", "backend.workers.transcribe_worker"]
    args = transcribe_worker.parse_args(parts[4:])
    assert args.audio is not None and args.out is not None and args.model_dir is not None
    assert args.model == "value" and args.device == "auto"


def test_the_gpu_app_listens_after_a_separation_but_not_to_a_vocal_split():
    body = ast.unparse(_gpu_function("separate"))
    assert body.index("_emission(") < body.index("_transcript(")
    assert "if not (first_tags and second_tags):" in body
    assert "result['transcript'] = transcript" in body
    # The listening step adds no argument: a server that knows nothing of transcripts calls it as before
    names = [arg.arg for arg in _gpu_function("separate").args.args]
    assert names == [
        "audio",
        "filename",
        "models",
        "overlap",
        "ensemble",
        "lines",
        "warmup",
        "first_tags",
        "second_tags",
        "engine",
        "quality",
    ]
    assert "backend.workers.stem_fission_worker" in body
    assert "STEM_FISSION_MODEL_DIR" in body


def test_the_listening_library_is_installed_without_its_own_onnxruntime():
    """It asks for the CPU build, which would overwrite the GPU build the separation uses."""
    source = (PROJECT_ROOT / "gpu" / "modal_app.py").read_text()
    assert "pip install --no-deps 'faster-whisper" in source
    assert "pip install --no-deps" in source and "stem-fission" in source
    # The ML extras list it too, for servers that listen on their CPU: the image skips it there
    assert 'not p.startswith("faster-whisper")' in source
    rest = source.replace("--no-deps 'faster-whisper", "").replace(
        'startswith("faster-whisper")', ""
    )
    assert '"faster-whisper' not in rest
    for needed in ('"ctranslate2', '"tokenizers"', '"huggingface_hub"', '"av"'):
        assert needed in source
