from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend import config
from backend.main import active_cancellations, app, clear_all_login_failures, projects
from backend.tests.helpers import budgets


def pytest_addoption(parser):
    parser.addoption(
        "--perf-budgets",
        action="store_true",
        default=False,
        help="fail a test that goes over a time budget (helpers/budgets.py); "
        "without it an overrun is a warning, so a slow machine cannot fail the run",
    )


def pytest_configure(config):
    budgets.ENFORCED = bool(config.getoption("--perf-budgets"))


@pytest.fixture(autouse=True)
def isolate_test_environment(tmp_path: Path, monkeypatch):
    """
    Isolates each test run in a temporary data directory so workspace_data is never touched.
    """
    test_data_dir = tmp_path / "workspace_data"
    test_downloads = test_data_dir / "downloads"
    test_stems = test_data_dir / "stems"
    test_output = test_data_dir / "output"
    test_assets = test_data_dir / "assets"
    test_backgrounds = test_data_dir / "backgrounds"
    test_store = test_data_dir / "projects.json"

    for d in [
        test_data_dir,
        test_downloads,
        test_stems,
        test_output,
        test_assets,
        test_backgrounds,
    ]:
        d.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr(config, "DATA_DIR", test_data_dir)
    monkeypatch.setattr(config, "DOWNLOADS_DIR", test_downloads)
    monkeypatch.setattr(config, "STEMS_DIR", test_stems)
    monkeypatch.setattr(config, "OUTPUT_DIR", test_output)
    monkeypatch.setattr(config, "ASSETS_DIR", test_assets)
    monkeypatch.setattr(config, "BACKGROUNDS_DIR", test_backgrounds)

    import backend.main as main_mod

    monkeypatch.setattr(main_mod, "DATA_DIR", test_data_dir)
    monkeypatch.setattr(main_mod, "DOWNLOADS_DIR", test_downloads)
    monkeypatch.setattr(main_mod, "STEMS_DIR", test_stems)
    monkeypatch.setattr(main_mod, "OUTPUT_DIR", test_output)
    monkeypatch.setattr(main_mod, "BACKGROUNDS_DIR", test_backgrounds)
    monkeypatch.setattr(main_mod, "PROJECTS_STORE_FILE", test_store)
    monkeypatch.setattr(main_mod, "PROJECTS_BACKUP_FILE", test_data_dir / "projects.json.bak")
    # The service singletons took the real folders when they were created: point them at the
    # test folders too, or mixes and renders made by tests land in workspace_data
    monkeypatch.setattr(main_mod.audio_mixer, "output_dir", test_output)
    monkeypatch.setattr(main_mod.video_renderer, "output_dir", test_output)
    monkeypatch.setattr(main_mod.separator, "output_base_dir", test_stems)
    monkeypatch.setattr(main_mod.downloader, "output_dir", test_downloads)

    # Set default test passphrase if unset so auth-gated fixtures and routes work in CI
    if not config.APP_PASSWORD:
        monkeypatch.setattr(config, "APP_PASSWORD", "sluggos")
    # No server setting can be changed from the studio unless a test sets an admin passphrase
    monkeypatch.setattr(config, "ADMIN_PASSWORD", "")
    # Nor is there a show-only sign-in unless a test sets a show passphrase
    monkeypatch.setattr(config, "SHOW_PASSWORD", "")
    # The studio streams the WAV master unless a test switches the AAC preview on
    monkeypatch.setattr(config, "PREVIEW_AUDIO_FORMAT", "wav")
    # The free-space guard is off, so results never depend on the host's disk; tests that
    # cover it switch it on themselves
    monkeypatch.setattr(config, "DISK_MIN_FREE_MB", 0)
    monkeypatch.setattr(config, "DISK_WARN_FREE_MB", 0)
    # Links download recordings of up to an hour, the default, whatever a developer's .env says
    monkeypatch.setattr(config, "MAX_SONG_MINUTES", 60)
    # A lyric lookup the sites did not answer asks once more at once, without its pause
    from backend.services import lyrics as lyrics_service_module

    monkeypatch.setattr(lyrics_service_module, "ANOTHER_ROUND_AFTER_SEC", 0.0)
    # The song search asks every catalog in the US store, remembers nothing between tests
    # and never reaches the network: a test that searches stubs song_search._get_json
    from backend.services import song_search

    def no_network(url, params):
        raise ConnectionError(f"tests do not reach {url}")

    monkeypatch.setattr(config, "SONG_SEARCH_SOURCES", ("deezer", "itunes", "suggest"))
    monkeypatch.setattr(config, "SONG_SEARCH_COUNTRY", "us")
    monkeypatch.setattr(song_search, "_get_json", no_network)
    song_search.reset()
    # Nor do the songs offered to start with remember what Deezer answered
    from backend.services import song_picks

    song_picks.reset()
    # What git said about the checkout is kept per server process: each test asks afresh
    monkeypatch.setattr(config, "_LOCAL_GIT", {})
    # The mix cache keeps its default size whatever a developer's .env says
    monkeypatch.setattr(config, "MIX_CACHE_PER_SONG", 6)
    # So do the login limits and the proxy hops the rate limit trusts: one proxy in front,
    # five failures a minute (backend.auth reads them from config on every call)
    monkeypatch.setattr(config, "FORWARDED_TRUSTED_HOPS", 1)
    # No list of trusted proxies: the forwarded header is believed from the test client
    monkeypatch.setattr(config, "FORWARDED_TRUSTED_PROXIES", None)
    monkeypatch.setattr(config, "LOGIN_RATE_LIMIT_MAX_ATTEMPTS", 5)
    monkeypatch.setattr(config, "LOGIN_RATE_LIMIT_WINDOW_SECONDS", 60.0)
    # Any Host header is answered (TestClient sends "testserver"), whatever .env says
    monkeypatch.setattr(config, "ALLOWED_HOSTS", [])

    # Hermetic ML settings: the bundled engines only, no model downloads, models under tmp
    monkeypatch.setenv("SEPARATION_QUALITY", "fast")
    monkeypatch.setenv("SEPARATION_ALLOW_DOWNLOAD", "0")
    monkeypatch.setenv("AUDIO_SEPARATOR_MODEL_DIR", str(test_data_dir / "models" / "separator"))
    monkeypatch.setenv("HF_HUB_OFFLINE", "1")
    # Session tokens are signed with a secret kept in the test's data folder, not a developer's
    monkeypatch.delenv("SESSION_SECRET", raising=False)
    monkeypatch.setenv("ALIGNMENT_ENGINE", "dsp")
    monkeypatch.setenv("ALIGNMENT_ALLOW_DOWNLOAD", "0")
    monkeypatch.setenv("ALIGNMENT_MODEL_DIR", str(test_data_dir / "models" / "mms_fa"))
    # Nothing listens to the vocals on this machine's CPU unless a test turns it on
    monkeypatch.setenv("LISTEN_ON_SERVER", "off")
    monkeypatch.setenv("LISTEN_ALLOW_DOWNLOAD", "0")
    monkeypatch.setenv("LISTEN_MODEL_DIR", str(test_data_dir / "models" / "whisper"))
    for name in (
        "SEPARATION_TIMEOUT_SEC",
        "SEPARATION_STALL_SEC",
        "ALIGNMENT_TIMEOUT_SEC",
        "ALIGNMENT_STALL_SEC",
        "ALIGNMENT_MIN_CONFIDENCE",
        "ALIGN_REFINE_PLAIN",
        "ALIGNMENT_SONG_PASS",
        "SEPARATION_REMOTE",
        "SEPARATION_REMOTE_APP",
        "SEPARATION_REMOTE_QUEUE_SEC",
        "SEPARATION_REMOTE_PREWARM",
        "SEPARATION_PRESETS",
        "SEPARATION_STEM_FISSION",
        "SEPARATION_STEM_FISSION_BALANCED",
        "SEPARATION_STEM_FISSION_BEST",
        "SEPARATION_STEM_FISSION_QUALITY",
        "STEM_FISSION_MODEL_DIR",
        "MODAL_TOKEN_ID",
        "MODAL_TOKEN_SECRET",
        "RENDER_REMOTE",
        "RENDER_REMOTE_QUEUE_SEC",
        "RENDER_REMOTE_TIMEOUT_SEC",
        "SONG_LOOP_REMOTE",
        "SONG_LOOP_REMOTE_QUEUE_SEC",
        "SONG_LOOP_TIMEOUT_SEC",
        "SONG_LOOP_STALL_SEC",
        "SONG_LOOP_MODEL",
        "SONG_LOOP_MODELS",
        "CLOUD_DAILY_MINUTES",
        "FFMPEG_PRESET",
        "SELF_UPDATE",
        "UPDATE_DRAIN_MAX_SEC",
        "LIBRARY_SNAPSHOT_DAYS",
        "PAGE_CONTENT_SECURITY_POLICY",
        "TIMING_DEREVERB",
    ):
        monkeypatch.delenv(name, raising=False)
    from backend import library_snapshots, project_store, server_settings, update_drain

    # No test starts with another's saved server settings (they are kept in memory per
    # data folder, and every test has its own)
    server_settings.reset_cache()
    # Tests that run the app's lifespan must not leave a thread writing .jobs_active into
    # later tests' folders
    monkeypatch.setattr(update_drain, "start_jobs_heartbeat", lambda: None)
    # Nor a thread copying a library; tests of the snapshots call take_snapshot themselves
    monkeypatch.setattr(library_snapshots, "start", lambda: None)
    # Nor a log file that goes on being written after the test's folder is gone; the tests
    # of the log file start one themselves
    from backend import logging_setup

    monkeypatch.setattr(logging_setup, "start_log_file", lambda data_dir: None)
    # Nor a thread that checks a later test's disk; the tests of the checks run them
    from backend.services import owner_watch

    monkeypatch.setattr(owner_watch, "start", lambda: None)
    from backend.services import separator as separator_service
    from backend.services import sync_confidence, uploaded_backgrounds
    from backend.services.audio_mixer import reset_ffmpeg_probe

    sync_confidence.clear_cache()
    # A render a test only queued never ends, so its hold on an uploaded background would
    # stay for the tests after it
    uploaded_backgrounds.forget_holds()
    # FFmpeg filter and encoder probes are remembered; a faked FFmpeg must not leak into
    # later tests
    reset_ffmpeg_probe()
    # Progress saves are throttled against the previous write; start every test unthrottled
    monkeypatch.setattr(project_store, "_last_save_at", 0.0)
    monkeypatch.setattr(project_store, "_merged", None)
    monkeypatch.setattr(project_store, "_unread", None)
    # Demucs commands must not depend on which Demucs version is installed; tests that cover
    # the 4.1 quality flags switch them on themselves
    monkeypatch.setattr(separator_service, "demucs_supports_quality_flags", lambda: False)
    # No test starts with places another test kept in the line for a job slot
    from backend import intake_queue

    intake_queue.forget()
    # A cloud job that was refused is sent once more at once, without its pause
    monkeypatch.setattr(separator_service, "REMOTE_RETRY_AFTER_SEC", 0.0)
    # Show videos: no test asks YouTube whether a video can be embedded (a test that needs an
    # answer replaces this), and none starts with another's fetches or answers
    from backend.services import show_videos

    show_videos.reset()
    monkeypatch.setattr(show_videos, "_oembed", lambda video_id: (None, {}))
    for name in ("SHOW_VIDEO_DOWNLOADS", "SHOW_VIDEO_CACHE_GB"):
        monkeypatch.delenv(name, raising=False)
    # House music: no test starts with another's fetches
    from backend.services import show_music, show_playlists

    show_music.reset()

    def no_spotify(url):
        raise ConnectionError(f"tests do not reach {url}")

    monkeypatch.setattr(show_playlists, "_get_page", no_spotify)

    # Re-target mounted Starlette StaticFiles directories to isolated test directories
    for route in app.routes:
        if hasattr(route, "name") and hasattr(route, "app"):
            if route.name == "downloads":
                monkeypatch.setattr(route.app, "directory", str(test_downloads))
                monkeypatch.setattr(route.app, "all_directories", [str(test_downloads)])
            elif route.name == "stems":
                monkeypatch.setattr(route.app, "directory", str(test_stems))
                monkeypatch.setattr(route.app, "all_directories", [str(test_stems)])
            elif route.name == "output":
                monkeypatch.setattr(route.app, "directory", str(test_output))
                monkeypatch.setattr(route.app, "all_directories", [str(test_output)])
            elif route.name == "backgrounds":
                monkeypatch.setattr(route.app, "directory", str(test_backgrounds))
                monkeypatch.setattr(route.app, "all_directories", [str(test_backgrounds)])

    # Who hosts a show, and what guests have asked for lately, are kept in memory
    from backend import api_tokens, show_join
    from backend.services import (
        alerts,
        client_reports,
        cloud_app,
        cloud_ceiling,
        karaoke_requests,
        remote_separation,
        show_cheers,
        show_files,
        show_night,
        show_remote,
        show_search,
        youtube_health,
        youtube_pace,
    )

    projects.clear()
    active_cancellations.clear()
    clear_all_login_failures()
    show_night.forget_hosts()
    show_files.forget()
    show_remote.forget()
    show_cheers.forget()
    show_search.forget()
    youtube_health.forget()
    # Downloads from YouTube start without the gap between them, and none was refused
    monkeypatch.setattr(youtube_pace, "DEFAULT_GAP_SEC", 0.0)
    youtube_pace.forget()
    show_join.forget()
    api_tokens.forget()
    karaoke_requests.forget()
    # A webhook in the shell running the tests must not get their alerts
    monkeypatch.delenv("ALERT_WEBHOOK_URL", raising=False)
    alerts.forget()
    client_reports.forget()
    remote_separation.forget_down()
    cloud_app.forget()
    cloud_ceiling.forget()

    yield

    projects.clear()
    active_cancellations.clear()
    clear_all_login_failures()
    show_night.forget_hosts()
    show_files.forget()
    show_remote.forget()
    show_cheers.forget()
    show_search.forget()
    youtube_health.forget()
    youtube_pace.forget()
    show_join.forget()
    api_tokens.forget()
    karaoke_requests.forget()
    alerts.forget()
    client_reports.forget()
    remote_separation.forget_down()


@pytest.fixture
def auth_headers():
    pwd = config.APP_PASSWORD or "sluggos"
    return {"X-App-Password": pwd}


@pytest.fixture
def auth_cookies():
    pwd = config.APP_PASSWORD or "sluggos"
    return {"karaoke_token": pwd}


@pytest.fixture
def client(auth_headers, auth_cookies):
    return TestClient(app, headers=auth_headers, cookies=auth_cookies)


@pytest.fixture
def unauth_client():
    return TestClient(app)
