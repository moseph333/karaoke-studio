"""While a show is on, song-making runs one job at a time, and heavy work waits for memory."""

import threading

from backend import job_slots
from backend.services import show_night


def test_a_show_that_is_on_leaves_one_job_slot(monkeypatch):
    monkeypatch.setattr(show_night, "active", lambda: True)
    assert job_slots.slots_now() == 1
    monkeypatch.setattr(show_night, "active", lambda: False)
    assert job_slots.slots_now() >= 1


def test_heavy_work_waits_while_memory_is_low(monkeypatch):
    monkeypatch.setattr(job_slots, "available_mb", lambda: 200)
    assert job_slots.memory_ready() is False
    monkeypatch.setattr(job_slots, "available_mb", lambda: job_slots.HEAVY_MIN_FREE_MB)
    assert job_slots.memory_ready() is True
    monkeypatch.setattr(job_slots, "available_mb", lambda: None)
    assert job_slots.memory_ready() is True


def test_a_second_slot_is_not_taken_while_a_show_is_on(monkeypatch):
    monkeypatch.setattr(show_night, "active", lambda: True)
    monkeypatch.setattr(job_slots, "memory_ready", lambda: True)
    sem = threading.Semaphore(2)
    assert job_slots.acquire(sem, 0.1) is True
    assert job_slots.acquire(sem, 0.1) is False
    sem.release()
    assert job_slots.acquire(sem, 0.1) is True
