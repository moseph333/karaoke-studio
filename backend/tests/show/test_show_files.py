"""A venue's show files are read and written with a way back (``services/show_files``):
a backup beside each, a damaged file set aside and read from its backup, and a file the disk
would not hand over left as it is rather than written over by a list that starts again."""

import errno
import json
from pathlib import Path

import pytest

from backend import config
from backend.services import (
    show_blocklist,
    show_files,
    show_history,
    show_loves,
    show_music,
    show_night,
    show_requests,
    show_video_memory,
)

VIDEO = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen"}


@pytest.fixture(autouse=True)
def nothing_remembered():
    show_files.forget()
    yield
    show_files.forget()


@pytest.fixture
def kept() -> Path:
    return Path(config.DATA_DIR) / "show_history.json"


def _refuse_reads_of(monkeypatch, *refused: Path) -> None:
    """The disk will not hand these files over (too many open files, a disk error)."""
    real = Path.read_text

    def read_text(self, *args, **kwargs):
        if self in refused:
            raise OSError(errno.EMFILE, "Too many open files")
        return real(self, *args, **kwargs)

    monkeypatch.setattr(Path, "read_text", read_text)


def _open_night(title: str = "Friday") -> str:
    """A host opens sign-up; the venue's code."""
    show_night.heartbeat("bar")
    rev = show_night.snapshot()["rev"]
    saved = show_night.save("bar", rev, title=title, turns=True, queue=[], signup={"open": True})
    return saved["signup"]["code"]


# --- The module itself ----------------------------------------------------------------------


def test_every_show_file_is_one_of_the_names():
    """The names are what gives a file its daily copy: an eighth must not be left out."""
    files = {
        show_night.STATE_FILE_NAME,
        show_history.HISTORY_FILE_NAME,
        show_music.MUSIC_FILE_NAME,
        show_blocklist.BLOCKLIST_FILE_NAME,
        show_requests.REQUESTS_FILE_NAME,
        show_video_memory.MEMORY_FILE_NAME,
        show_loves.LOVES_FILE_NAME,
    }

    assert set(show_files.NAMES) == files


def test_a_file_that_is_not_there_holds_nothing(kept):
    assert show_files.read(kept) is None
    assert not show_files.unread(kept)


def test_a_write_keeps_what_it_replaces_as_the_backup(kept):
    show_files.write(kept, json.dumps({"n": 1}))
    assert not show_files.backup_of(kept).exists()

    show_files.write(kept, json.dumps({"n": 2}))
    show_files.write(kept, json.dumps({"n": 3}))

    assert show_files.read(kept) == {"n": 3}
    assert json.loads(show_files.backup_of(kept).read_text()) == {"n": 2}


def test_a_damaged_file_is_set_aside_and_read_from_its_backup(kept, caplog):
    show_files.write(kept, json.dumps({"n": 1}))
    show_files.write(kept, json.dumps({"n": 2}))
    kept.write_text('{"n": 2, "cut off')

    with caplog.at_level("WARNING", logger="karaoke_backend"):
        assert show_files.read(kept) == {"n": 1}
        assert show_files.read(kept) == {"n": 1}

    aside = [p for p in kept.parent.iterdir() if p.name.startswith("show_history.json.damaged-")]
    assert len(aside) == 1
    assert aside[0].read_text() == '{"n": 2, "cut off'
    # Said once, however often the file is read before it is written again
    said = [r for r in caplog.records if "going on from show_history.json.bak" in r.getMessage()]
    assert len(said) == 1


def test_the_write_after_a_damaged_read_does_not_put_the_damage_in_the_backup(kept):
    show_files.write(kept, json.dumps({"n": 1}))
    show_files.write(kept, json.dumps({"n": 2}))
    kept.write_text("not json")
    assert show_files.read(kept) == {"n": 1}

    show_files.write(kept, json.dumps({"n": 5}))

    assert show_files.read(kept) == {"n": 5}
    assert json.loads(show_files.backup_of(kept).read_text()) == {"n": 1}
    # From then on the backup follows the file again
    show_files.write(kept, json.dumps({"n": 6}))
    assert json.loads(show_files.backup_of(kept).read_text()) == {"n": 5}


def test_a_damaged_file_with_no_backup_starts_again_and_is_still_set_aside(kept):
    kept.write_text("not json")

    assert show_files.read(kept) is None
    assert not show_files.unread(kept)
    show_files.write(kept, json.dumps({"n": 1}))

    assert show_files.read(kept) == {"n": 1}
    aside = [p for p in kept.parent.iterdir() if p.name.startswith("show_history.json.damaged-")]
    assert [p.read_text() for p in aside] == ["not json"]
    assert not show_files.backup_of(kept).exists()


def test_a_file_the_disk_refuses_is_read_from_its_backup(kept, monkeypatch):
    show_files.write(kept, json.dumps({"n": 1}))
    show_files.write(kept, json.dumps({"n": 2}))
    _refuse_reads_of(monkeypatch, kept)

    assert show_files.read(kept) == {"n": 1}
    assert not show_files.unread(kept)


def test_a_file_the_disk_refuses_with_no_backup_is_not_written_over(kept, monkeypatch):
    show_files.write(kept, json.dumps({"n": 1}))
    with monkeypatch.context() as patch:
        _refuse_reads_of(patch, kept)

        assert show_files.read(kept) is None
        assert show_files.unread(kept)
        with pytest.raises(OSError, match="not written over"):
            show_files.write(kept, json.dumps({"n": "starting again"}))

    # The disk hands it over again: nothing was lost, and writing goes on
    assert show_files.read(kept) == {"n": 1}
    assert not show_files.unread(kept)
    show_files.write(kept, json.dumps({"n": 2}))
    assert show_files.read(kept) == {"n": 2}


def test_neither_the_file_nor_its_backup_readable_is_not_written_over(kept, monkeypatch):
    show_files.write(kept, json.dumps({"n": 1}))
    show_files.write(kept, json.dumps({"n": 2}))
    _refuse_reads_of(monkeypatch, kept, show_files.backup_of(kept))

    assert show_files.read(kept) is None
    with pytest.raises(OSError):
        show_files.write(kept, json.dumps({"n": "starting again"}))


# --- What it saves a venue from ---------------------------------------------------------------


def test_the_code_on_the_slips_survives_a_damaged_night_file(client):
    code = _open_night()
    _open_night("Friday, later")  # a second write, so the first is the backup
    show_night.state_file().write_text('{"version": 2, "rooms": {"main": {"sig')

    show_night.forget_hosts()  # the server starts again and reads the file

    assert show_night.room_of_code(code) == "main"
    assert show_night.snapshot()["signup"]["code"] == code


def test_a_night_file_the_disk_refuses_keeps_its_code_for_when_it_can_be_read(client, monkeypatch):
    code = _open_night()
    show_night.forget_hosts()
    with monkeypatch.context() as patch:
        _refuse_reads_of(patch, show_night.state_file())

        # No room is to be found, and a host screen's own copy is not saved over the file
        assert show_night.room_of_code(code) is None
        show_night.heartbeat("bar")
        with pytest.raises(OSError):
            show_night.save("bar", 0, title="Mine", turns=True, queue=[], signup={"open": True})

    assert show_night.room_of_code(code) == "main"
    assert show_night.snapshot()["title"] == "Friday"


def test_what_was_sung_survives_a_damaged_history_file(client):
    def sing(entry_id: str, singer: str, rev: int) -> None:
        entry = {"id": entry_id, "singer": singer, "source": VIDEO}
        show_night.save(
            "bar", rev, title="Friday", turns=True, queue=[{**entry, "status": "playing"}]
        )
        show_night.save(
            "bar", rev + 1, title="Friday", turns=True, queue=[{**entry, "status": "done"}]
        )

    show_night.heartbeat("bar")
    sing("a", "Ana", 0)
    sing("b", "Ben", 2)
    assert show_history.nights()[0]["songs"] == 2
    show_history.history_file().write_text("")

    # One song behind (the backup is the file one write earlier), not a history that is gone
    assert show_history.nights()[0]["songs"] == 1
    assert [singer["name"] for singer in show_history.singers()] == ["Ana"]


def test_a_history_the_disk_refuses_is_not_replaced_by_the_next_song(client, monkeypatch):
    entry = {"id": "a", "singer": "Ana", "source": VIDEO}
    show_night.heartbeat("bar")
    show_night.save("bar", 0, title="Friday", turns=True, queue=[{**entry, "status": "playing"}])
    show_night.save("bar", 1, title="Friday", turns=True, queue=[{**entry, "status": "done"}])
    before = show_history.history_file().read_text()
    assert "Ana" in before

    other = {"id": "b", "singer": "Ben", "source": VIDEO}
    with monkeypatch.context() as patch:
        _refuse_reads_of(patch, show_history.history_file())
        queue = [{**entry, "status": "done"}, {**other, "status": "playing"}]
        show_night.save("bar", 2, title="Friday", turns=True, queue=queue)
        queue = [{**entry, "status": "done"}, {**other, "status": "done"}]
        # The night is saved all the same; the song is not written down, and nothing is lost
        show_night.save("bar", 3, title="Friday", turns=True, queue=queue)

    assert show_history.history_file().read_text() == before
