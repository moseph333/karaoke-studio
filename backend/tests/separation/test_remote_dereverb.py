"""The cloud de-reverb client: spawn, save the dry vocal, keep emission and transcript."""

import queue
import sys
import types
from contextlib import contextmanager

import pytest

from backend.services import remote_dereverb as remote
from backend.services.modal_jobs import STARTED


class FakeQueue:
    def __init__(self, items):
        self.items = list(items)

    def get_many(self, n_values, block=True, timeout=None):
        if not self.items:
            if block:
                raise queue.Empty
            return []
        taken, self.items = self.items[:n_values], self.items[n_values:]
        return taken


class FakeCall:
    def __init__(self, result=None):
        self.result = result
        self.polls_left = 1

    def get(self, timeout=None):
        if self.polls_left > 0:
            self.polls_left -= 1
            raise TimeoutError
        return self.result

    def cancel(self):
        pass


@pytest.fixture
def fake_modal(monkeypatch):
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
    state = types.SimpleNamespace(call=FakeCall(), items=[], kwargs=None, target=None)

    def from_name(app_name, name):
        state.target = (app_name, name)

        def spawn(**kwargs):
            state.kwargs = kwargs
            return state.call

        return types.SimpleNamespace(spawn=spawn)

    @contextmanager
    def ephemeral():
        yield FakeQueue(state.items)

    module = types.ModuleType("modal")
    module.Function = types.SimpleNamespace(from_name=from_name)
    module.Queue = types.SimpleNamespace(ephemeral=ephemeral)
    module.exception = errors
    monkeypatch.setitem(sys.modules, "modal", module)
    monkeypatch.setitem(sys.modules, "modal.exception", errors)
    return state


def test_the_dry_vocal_and_its_listening_passes_are_kept(tmp_path, fake_modal):
    from backend.services import emission_cache, transcript_cache

    vocals = tmp_path / "wet.wav"
    vocals.write_bytes(b"RIFF-wet")
    dry = b"RIFF-dry-vocal-bytes"
    emission = b"\x93NUMPY-fake"
    transcript = (
        b'{"version": 1, "model": "large-v3", "language": "en", "segments": '
        b'[{"start": 0, "end": 1, "text": "hi", "words": []}]}'
    )
    fake_modal.items = [STARTED]
    fake_modal.call = FakeCall(
        {
            "returncode": 0,
            "vocals": dry,
            "emission": emission,
            "transcript": transcript,
            "gpu": "T4",
        }
    )

    outcome = remote.run_remote(
        vocals,
        tmp_path / "out",
        "stem-fission",
        lambda _line: None,
        None,
        timeout_s=30,
        stall_s=30,
        queue_s=30,
    )
    assert outcome.returncode == 0
    assert (tmp_path / "out" / "vocals.wav").read_bytes() == dry
    assert fake_modal.target[1] == "dereverb"
    assert fake_modal.kwargs["engine"] == "stem-fission"
    assert emission_cache.path_for(tmp_path / "out" / "vocals.wav").is_file()
    assert transcript_cache.load(tmp_path / "out" / "vocals.wav")["language"] == "en"
