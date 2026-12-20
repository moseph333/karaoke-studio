"""The server's log is also kept in the data folder, where an update leaves it."""

import logging

import pytest

from backend import logging_setup
from backend.logging_setup import (
    LOG_FILE_KEPT,
    log_file_path,
    start_log_file,
    stop_log_file,
)


@pytest.fixture
def log_file(tmp_path, monkeypatch):
    """A data folder for the log file, which is stopped again afterwards. conftest switches
    ``logging_setup.start_log_file`` off; the name imported above is the real one."""
    monkeypatch.delenv("LOG_FILE", raising=False)
    yield tmp_path
    stop_log_file()


def test_the_apps_lines_go_to_a_file_in_the_data_folder(log_file):
    path = start_log_file(log_file)

    assert path == log_file / "logs" / "server.log"
    logging.getLogger("karaoke_backend").warning("The song could not be made")
    logging.getLogger("backend.pipeline").error("yt-dlp said no")
    text = path.read_text(encoding="utf-8")
    assert "WARNING karaoke_backend: The song could not be made" in text
    assert "ERROR backend.pipeline: yt-dlp said no" in text


def test_a_traceback_is_kept_with_its_line(log_file):
    path = start_log_file(log_file)

    try:
        raise RuntimeError("the disk went away")
    except RuntimeError:
        logging.getLogger("karaoke_backend").exception("Could not save the song")

    text = path.read_text(encoding="utf-8")
    assert "Could not save the song" in text
    assert "RuntimeError: the disk went away" in text


def test_uvicorns_errors_are_kept_but_not_its_line_per_request(log_file):
    path = start_log_file(log_file)

    logging.getLogger("uvicorn.error").error("Application startup failed")
    logging.getLogger("uvicorn.access").warning("GET /api/projects 200")

    text = path.read_text(encoding="utf-8")
    assert "Application startup failed" in text
    assert "GET /api/projects" not in text


def test_text_from_a_request_cannot_start_a_line_of_its_own(log_file):
    path = start_log_file(log_file)

    logging.getLogger("karaoke_backend").warning("Wrong passphrase from x\n2026 ERROR forged")

    lines = path.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 1
    assert "\\n2026 ERROR forged" in lines[0]


def test_a_full_file_is_set_aside_and_only_a_few_are_kept(log_file, monkeypatch):
    monkeypatch.setattr(logging_setup, "LOG_FILE_BYTES", 400)
    path = start_log_file(log_file)

    for n in range(200):
        logging.getLogger("karaoke_backend").warning(f"line {n} " + "x" * 60)

    kept = sorted(p.name for p in path.parent.iterdir())
    assert kept == ["server.log", *(f"server.log.{n}" for n in range(1, LOG_FILE_KEPT + 1))]
    assert "line 199" in path.read_text(encoding="utf-8")


def test_starting_twice_writes_each_line_once(log_file):
    start_log_file(log_file)
    path = start_log_file(log_file)

    logging.getLogger("karaoke_backend").warning("only once")

    assert path.read_text(encoding="utf-8").count("only once") == 1


@pytest.mark.parametrize("value", ["off", "0", "no", "false", "none", " OFF "])
def test_log_file_off_writes_no_file(log_file, monkeypatch, value):
    monkeypatch.setenv("LOG_FILE", value)

    assert start_log_file(log_file) is None
    logging.getLogger("karaoke_backend").warning("nowhere but stderr")
    assert not log_file_path(log_file).exists()


def test_a_folder_that_cannot_be_written_does_not_stop_the_server(log_file, caplog):
    blocker = log_file / "logs"
    blocker.write_text("a file where the folder should be")

    with caplog.at_level(logging.WARNING, logger="karaoke_backend"):
        assert start_log_file(log_file) is None

    assert "Could not keep a log file" in caplog.text


def test_the_server_starts_its_log_file_in_the_data_folder(log_file, monkeypatch):
    from fastapi.testclient import TestClient

    from backend import config
    from backend.main import app

    monkeypatch.setattr(config, "DATA_DIR", log_file)
    monkeypatch.setattr(logging_setup, "start_log_file", start_log_file)

    with TestClient(app):
        pass

    assert "its log is also kept in" in log_file_path(log_file).read_text(encoding="utf-8")
