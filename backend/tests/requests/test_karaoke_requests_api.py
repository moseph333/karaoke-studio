"""The karaoke request API: resolve, queue, poll, reuse, idempotency, callbacks."""

import hashlib
import hmac
import json
import time
import warnings

from backend import api_tokens
from backend.services import karaoke_requests, song_search
from backend.services.song_search import SearchOutcome, Song


def _song(title, artist, score, track="3135556"):
    return Song(
        title=title,
        artist=artist,
        duration=220.0,
        links={"deezer": f"https://www.deezer.com/track/{track}"},
        track_ids=[f"deezer-{track}"],
        score=score,
    )


def _auth():
    made = api_tokens.create_token("bot")
    return made, {"Authorization": f"Bearer {made['token']}"}


def test_plain_language_queues_the_pipeline(unauth_client, monkeypatch):
    monkeypatch.setattr(
        song_search,
        "search_songs",
        lambda query, sources=None: SearchOutcome(
            results=[_song("Mr. Brightside", "The Killers", 90.0)],
            sources=("deezer",),
        ),
    )
    started = []

    def fake_pipeline(project_id, url_or_id, custom_lyrics=None):
        started.append((project_id, url_or_id))
        import backend.main as main_mod

        proj = main_mod.projects[project_id]
        proj["status"] = "ready"
        proj["progress"] = 100
        proj["title"] = "Mr. Brightside"
        proj["artist"] = "The Killers"

    monkeypatch.setattr("backend.main.run_pipeline", fake_pipeline)
    _, headers = _auth()
    created = unauth_client.post(
        "/api/karaoke-requests",
        json={
            "text": "Mr. Brightside by the Killers, down a whole step",
            "make_video": False,
        },
        headers=headers,
    )
    assert created.status_code == 202, created.text
    body = created.json()
    assert body["id"].startswith("req_")
    assert body["semitones"] == -2
    assert body["resolved"]["title"] == "Mr. Brightside"
    assert started, "the normal pipeline should have been queued"

    polled = unauth_client.get(f"/api/karaoke-requests/{body['id']}", headers=headers)
    assert polled.status_code == 200
    done = polled.json()
    assert done["status"] == "ready"
    assert done["links"]["app"].startswith("/?project=")
    assert done["links"]["lrc"].endswith("/export/lrc")
    assert done["project_id"]

    import backend.main as main_mod

    proj = main_mod.projects[done["project_id"]]
    assert proj.get("created_via") == "api"


def test_idempotency_key_returns_the_same_request(unauth_client, monkeypatch):
    monkeypatch.setattr(
        song_search,
        "search_songs",
        lambda query, sources=None: SearchOutcome(
            results=[_song("Dancing Queen", "ABBA", 88.0, track="111")],
            sources=("deezer",),
        ),
    )
    monkeypatch.setattr("backend.main.run_pipeline", lambda *a, **k: None)
    _, headers = _auth()
    headers = {**headers, "Idempotency-Key": "same-once"}
    first = unauth_client.post(
        "/api/karaoke-requests",
        json={"text": "Dancing Queen", "make_video": False},
        headers=headers,
    )
    second = unauth_client.post(
        "/api/karaoke-requests",
        json={"text": "Dancing Queen", "make_video": False},
        headers=headers,
    )
    assert first.status_code == 202
    assert second.status_code == 202
    assert first.json()["id"] == second.json()["id"]


def test_ambiguous_ask_returns_candidates(unauth_client, monkeypatch):
    monkeypatch.setattr(
        song_search,
        "search_songs",
        lambda query, sources=None: SearchOutcome(
            results=[
                _song("Hello", "Adele", 80.0, track="1"),
                _song("Hello", "Lionel Richie", 78.0, track="2"),
            ],
            sources=("deezer",),
        ),
    )
    _, headers = _auth()
    created = unauth_client.post(
        "/api/karaoke-requests",
        json={"text": "Hello", "on_ambiguous": "ask", "make_video": False},
        headers=headers,
    )
    assert created.status_code == 202
    body = created.json()
    assert body["status"] == "needs_choice"
    assert len(body["candidates"]) == 2
    assert body["project_id"] is None


def test_tempo_other_than_one_is_refused(unauth_client):
    _, headers = _auth()
    refused = unauth_client.post(
        "/api/karaoke-requests",
        json={"text": "Halo", "tempo": 1.2, "make_video": False},
        headers=headers,
    )
    assert refused.status_code == 422
    assert "tempo" in refused.json()["detail"].lower()


def test_reuse_a_ready_song_with_the_same_key(unauth_client, monkeypatch):
    import backend.main as main_mod

    monkeypatch.setattr(
        song_search,
        "search_songs",
        lambda query, sources=None: SearchOutcome(
            results=[_song("Dancing Queen", "ABBA", 88.0, track="999")],
            sources=("deezer",),
        ),
    )
    main_mod.projects["deezer-999"] = {
        "id": "deezer-999",
        "track_id": "deezer-999",
        "status": "ready",
        "progress": 100,
        "title": "Dancing Queen",
        "artist": "ABBA",
        "semitones": 0,
        "lines": [{"text": "You can dance"}],
    }
    started = []
    monkeypatch.setattr("backend.main.run_pipeline", lambda *a, **k: started.append(a))
    _, headers = _auth()
    created = unauth_client.post(
        "/api/karaoke-requests",
        json={"text": "Dancing Queen by ABBA", "make_video": False},
        headers=headers,
    )
    assert created.status_code == 202, created.text
    body = created.json()
    assert body["reused"] is True
    assert body["project_id"] == "deezer-999"
    assert started == []


def test_callback_is_signed(unauth_client, monkeypatch):
    monkeypatch.setattr(
        song_search,
        "search_songs",
        lambda query, sources=None: SearchOutcome(
            results=[_song("Halo", "Beyonce", 91.0, track="555")],
            sources=("deezer",),
        ),
    )

    def fake_pipeline(project_id, url_or_id, custom_lyrics=None):
        import backend.main as main_mod

        proj = main_mod.projects[project_id]
        proj["status"] = "ready"
        proj["progress"] = 100

    monkeypatch.setattr("backend.main.run_pipeline", fake_pipeline)
    posted = []

    class FakeResponse:
        status_code = 204

    def fake_post(url, data=None, headers=None, timeout=None):
        posted.append({"url": url, "data": data, "headers": headers})
        return FakeResponse()

    monkeypatch.setattr(karaoke_requests.requests, "post", fake_post)
    monkeypatch.setattr(karaoke_requests, "WATCH_EVERY_SEC", 0.05)
    made, headers = _auth()
    created = unauth_client.post(
        "/api/karaoke-requests",
        json={
            "text": "Halo by Beyonce",
            "make_video": False,
            "callback_url": "https://example.test/karaoke",
        },
        headers=headers,
    )
    assert created.status_code == 202, created.text
    request_id = created.json()["id"]
    deadline = time.time() + 3
    while time.time() < deadline and not posted:
        unauth_client.get(f"/api/karaoke-requests/{request_id}", headers=headers)
        time.sleep(0.05)
    assert posted, "the callback should have been POSTed"
    call = posted[0]
    timestamp = call["headers"]["X-Karaoke-Timestamp"]
    expected = karaoke_requests.sign_callback(made["callback_secret"], timestamp, call["data"])
    assert call["headers"]["X-Karaoke-Signature"] == expected
    payload = json.loads(call["data"])
    assert payload["id"] == request_id
    # A receiver can check the same way
    digest = hmac.new(
        made["callback_secret"].encode(),
        f"{timestamp}.".encode() + call["data"],
        hashlib.sha256,
    ).hexdigest()
    assert call["headers"]["X-Karaoke-Signature"] == "v1=" + digest


def test_failed_song_is_plain_language(unauth_client, monkeypatch):
    monkeypatch.setattr(
        song_search,
        "search_songs",
        lambda query, sources=None: SearchOutcome(
            results=[_song("Halo", "Beyonce", 91.0, track="777")],
            sources=("deezer",),
        ),
    )

    def fake_pipeline(project_id, url_or_id, custom_lyrics=None):
        import backend.main as main_mod

        proj = main_mod.projects[project_id]
        proj["status"] = "error"
        proj["error"] = "This video is private"

    monkeypatch.setattr("backend.main.run_pipeline", fake_pipeline)
    _, headers = _auth()
    created = unauth_client.post(
        "/api/karaoke-requests",
        json={"text": "Halo", "make_video": False},
        headers=headers,
    )
    request_id = created.json()["id"]
    polled = unauth_client.get(f"/api/karaoke-requests/{request_id}", headers=headers)
    assert polled.json()["status"] == "failed"
    assert "private" in polled.json()["error"].lower()


def _ready_with_stems(project_id, tmp_path, **extra):
    import backend.main as main_mod

    inst = tmp_path / f"{project_id}-inst.wav"
    inst.write_bytes(b"RIFF")
    proj = main_mod.projects[project_id]
    proj["status"] = "ready"
    proj["progress"] = 100
    proj["instrumental_path"] = str(inst)
    proj.update(extra)
    return proj


def test_make_video_renders_and_finishes(unauth_client, monkeypatch, tmp_path):
    monkeypatch.setattr(
        song_search,
        "search_songs",
        lambda query, sources=None: SearchOutcome(
            results=[_song("Halo", "Beyonce", 91.0, track="888")],
            sources=("deezer",),
        ),
    )
    renders = []

    def fake_pipeline(project_id, url_or_id, custom_lyrics=None):
        _ready_with_stems(
            project_id,
            tmp_path,
            title="Halo",
            artist="Beyonce",
            song_match={
                "site": "deezer",
                "youtube_url": "https://www.youtube.com/watch?v=halo1234567",
                "youtube_id": "halo1234567",
            },
        )

    def fake_render(project_id, req):
        import backend.main as main_mod

        renders.append(project_id)
        proj = main_mod.projects[project_id]
        proj["render_status"] = "completed"
        proj["video_url"] = f"/static/output/{project_id}_karaoke.mp4"
        key = f"{project_id}_render"
        main_mod.active_cancellations.pop(key, None)

    monkeypatch.setattr("backend.main.run_pipeline", fake_pipeline)
    monkeypatch.setattr("backend.main.run_video_render", fake_render)
    monkeypatch.setattr(karaoke_requests, "WATCH_EVERY_SEC", 0.05)
    posted = []

    class FakeResponse:
        status_code = 204

    monkeypatch.setattr(
        karaoke_requests.requests,
        "post",
        lambda url, data=None, headers=None, timeout=None: posted.append(data) or FakeResponse(),
    )
    _, headers = _auth()
    with warnings.catch_warnings():
        warnings.simplefilter("error", RuntimeWarning)
        created = unauth_client.post(
            "/api/karaoke-requests",
            json={
                "text": "Halo by Beyonce",
                "make_video": True,
                "callback_url": "https://example.test/karaoke",
            },
            headers=headers,
        )
        assert created.status_code == 202, created.text
        request_id = created.json()["id"]
        done = None
        deadline = time.time() + 4
        while time.time() < deadline:
            polled = unauth_client.get(f"/api/karaoke-requests/{request_id}", headers=headers)
            done = polled.json()
            if done["status"] == "ready":
                break
            time.sleep(0.05)
    assert done is not None
    assert done["status"] == "ready", done
    assert done["links"]["mp4"]
    assert renders, "the video render should have started"
    deadline = time.time() + 2
    while time.time() < deadline and not posted:
        time.sleep(0.05)
    assert posted, "the callback should fire once the video is ready"
    payload = json.loads(posted[0])
    assert payload["status"] == "ready"
    assert payload["links"]["mp4"]


def test_a_finished_video_is_not_rendered_again(unauth_client, monkeypatch, tmp_path):
    import backend.main as main_mod

    monkeypatch.setattr(
        song_search,
        "search_songs",
        lambda query, sources=None: SearchOutcome(
            results=[_song("Dancing Queen", "ABBA", 88.0, track="321")],
            sources=("deezer",),
        ),
    )
    inst = tmp_path / "inst.wav"
    inst.write_bytes(b"RIFF")
    main_mod.projects["deezer-321"] = {
        "id": "deezer-321",
        "track_id": "deezer-321",
        "status": "ready",
        "progress": 100,
        "title": "Dancing Queen",
        "artist": "ABBA",
        "semitones": 0,
        "instrumental_path": str(inst),
        "video_url": "/static/output/deezer-321_karaoke.mp4",
        "render_status": "completed",
        "lines": [{"text": "You can dance"}],
    }
    renders = []
    monkeypatch.setattr("backend.main.run_pipeline", lambda *a, **k: None)
    monkeypatch.setattr(
        "backend.main.run_video_render", lambda project_id, req: renders.append(project_id)
    )
    _, headers = _auth()
    created = unauth_client.post(
        "/api/karaoke-requests",
        json={"text": "Dancing Queen by ABBA", "make_video": True},
        headers=headers,
    )
    assert created.status_code == 202, created.text
    request_id = created.json()["id"]
    done = None
    deadline = time.time() + 3
    while time.time() < deadline:
        done = unauth_client.get(f"/api/karaoke-requests/{request_id}", headers=headers).json()
        if done["status"] == "ready":
            break
        time.sleep(0.05)
    assert done["status"] == "ready"
    assert done["links"]["mp4"] == "/static/output/deezer-321_karaoke.mp4"
    assert renders == []


def test_a_render_already_running_is_not_started_twice(unauth_client, monkeypatch, tmp_path):
    import threading

    import backend.main as main_mod

    monkeypatch.setattr(
        song_search,
        "search_songs",
        lambda query, sources=None: SearchOutcome(
            results=[_song("Halo", "Beyonce", 91.0, track="654")],
            sources=("deezer",),
        ),
    )

    def fake_pipeline(project_id, url_or_id, custom_lyrics=None):
        _ready_with_stems(project_id, tmp_path, render_status="rendering")
        main_mod.active_cancellations[f"{project_id}_render"] = threading.Event()

    renders = []
    monkeypatch.setattr("backend.main.run_pipeline", fake_pipeline)
    monkeypatch.setattr(
        "backend.main.run_video_render", lambda project_id, req: renders.append(project_id)
    )
    monkeypatch.setattr(karaoke_requests, "WATCH_EVERY_SEC", 0.05)
    _, headers = _auth()
    with warnings.catch_warnings():
        warnings.simplefilter("error", RuntimeWarning)
        created = unauth_client.post(
            "/api/karaoke-requests",
            json={"text": "Halo", "make_video": True},
            headers=headers,
        )
        request_id = created.json()["id"]
        time.sleep(0.3)
        body = unauth_client.get(f"/api/karaoke-requests/{request_id}", headers=headers).json()
    assert renders == []
    assert body["status"] == "making"
    proj = main_mod.projects[body["project_id"]]
    assert proj.get("render_status") == "rendering"


def test_resolved_names_the_catalog_match_and_the_audio_source(
    unauth_client, monkeypatch, tmp_path
):
    monkeypatch.setattr(
        song_search,
        "search_songs",
        lambda query, sources=None: SearchOutcome(
            results=[_song("Halo", "Beyonce", 91.0, track="111")],
            sources=("deezer",),
        ),
    )

    def fake_pipeline(project_id, url_or_id, custom_lyrics=None):
        _ready_with_stems(
            project_id,
            tmp_path,
            title="Halo",
            artist="Beyonce",
            url="https://www.deezer.com/track/111",
            song_match={
                "site": "deezer",
                "youtube_url": "https://www.youtube.com/watch?v=abc12345678",
                "youtube_id": "abc12345678",
            },
        )

    monkeypatch.setattr("backend.main.run_pipeline", fake_pipeline)
    _, headers = _auth()
    created = unauth_client.post(
        "/api/karaoke-requests",
        json={"text": "Halo by Beyonce", "make_video": False},
        headers=headers,
    )
    request_id = created.json()["id"]
    done = unauth_client.get(f"/api/karaoke-requests/{request_id}", headers=headers).json()
    resolved = done["resolved"]
    assert resolved["metadata_url"] == "https://www.deezer.com/track/111"
    assert resolved["audio_url"] == "https://www.youtube.com/watch?v=abc12345678"


def test_studio_session_can_also_create_a_request(client, monkeypatch):
    monkeypatch.setattr(
        song_search,
        "search_songs",
        lambda query, sources=None: SearchOutcome(
            results=[_song("Dancing Queen", "ABBA", 88.0, track="42")],
            sources=("deezer",),
        ),
    )
    monkeypatch.setattr("backend.main.run_pipeline", lambda *a, **k: None)
    created = client.post(
        "/api/karaoke-requests",
        json={"text": "Dancing Queen", "make_video": False},
    )
    assert created.status_code == 202, created.text
