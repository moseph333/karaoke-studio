"""Cover-art backdrop endpoint: the stage preview is served the still that exports draw."""

import io
import os
import subprocess
from pathlib import Path

import pytest
from PIL import Image

import backend.main as main_mod
from backend.main import projects
from backend.services import video_renderer as vr
from backend.services import web_images
from backend.tests.helpers.media import png_bytes

STILL = png_bytes(32, 18, color=(20, 40, 60))


@pytest.fixture
def ffmpeg_runs(monkeypatch):
    """Stands in for the one-off FFmpeg still step, writing a PNG and recording each command."""
    calls: list[list[str]] = []

    def run(cmd, *args, **kwargs):
        calls.append(list(cmd))
        Path(cmd[-1]).write_bytes(STILL)
        return subprocess.CompletedProcess(cmd, 0, "", "")

    monkeypatch.setattr(vr.subprocess, "run", run)
    return calls


@pytest.fixture
def art_project():
    pid = "art01"
    thumbnail = main_mod.DOWNLOADS_DIR / "art01.jpg"
    thumbnail.write_bytes(b"jpeg cover")
    projects[pid] = {
        "id": pid,
        "title": "Cover",
        "status": "ready",
        "thumbnail_path": str(thumbnail),
    }
    yield projects[pid]
    projects.pop(pid, None)


def _backdrops() -> list[str]:
    return sorted(p.name for p in main_mod.OUTPUT_DIR.glob("art01_backdrop_*"))


def test_the_backdrop_is_the_export_still_rendered_once(client, art_project, ffmpeg_runs):
    res = client.get(f"/api/project/{art_project['id']}/backdrop")

    assert res.status_code == 200
    assert res.headers["content-type"] == "image/webp"
    assert res.headers["cache-control"] == "no-cache"
    served = Image.open(io.BytesIO(res.content))
    assert (served.format, served.size) == ("WEBP", (32, 18))
    assert len(ffmpeg_runs) == 1
    _, _, chain = vr.artwork_still(1920, 1080)
    assert ffmpeg_runs[0][ffmpeg_runs[0].index("-vf") + 1] == chain
    assert ffmpeg_runs[0][ffmpeg_runs[0].index("-i") + 1] == art_project["thumbnail_path"]

    assert client.get(f"/api/project/{art_project['id']}/backdrop").status_code == 200
    assert len(ffmpeg_runs) == 1  # served from the cache
    # A browser asks every time (no-cache) and is not sent the picture it already holds
    held = {"If-None-Match": res.headers["etag"]}
    again = client.get(f"/api/project/{art_project['id']}/backdrop", headers=held)
    assert (again.status_code, again.content) == (304, b"")
    # Only the WebP is kept: FFmpeg's PNG is gone once it has been turned into one
    [name] = _backdrops()
    assert name.startswith("art01_backdrop_1920x1080_") and name.endswith(".webp")


def test_the_backdrop_is_a_fraction_of_the_size_of_ffmpegs_png(client, art_project, monkeypatch):
    # A frame of noise, which no lossless format can pack: the PNG is megabytes
    noise = Image.frombytes("RGB", (640, 360), os.urandom(640 * 360 * 3))
    buffer = io.BytesIO()
    noise.save(buffer, format="PNG")

    def run(cmd, *args, **kwargs):
        Path(cmd[-1]).write_bytes(buffer.getvalue())
        return subprocess.CompletedProcess(cmd, 0, "", "")

    monkeypatch.setattr(vr.subprocess, "run", run)
    res = client.get(f"/api/project/{art_project['id']}/backdrop")

    assert res.headers["content-type"] == "image/webp"
    assert len(res.content) < len(buffer.getvalue()) / 2


def test_a_png_kept_by_an_older_version_is_turned_into_webp_without_ffmpeg(
    client, art_project, ffmpeg_runs
):
    pid = art_project["id"]
    client.get(f"/api/project/{pid}/backdrop")
    [name] = _backdrops()
    kept = main_mod.OUTPUT_DIR / name
    kept.with_suffix(".png").write_bytes(STILL)
    kept.unlink()

    res = client.get(f"/api/project/{pid}/backdrop")

    assert res.headers["content-type"] == "image/webp"
    assert len(ffmpeg_runs) == 1
    assert _backdrops() == [name]


def test_the_png_is_served_where_it_cannot_be_turned_into_webp(
    client, art_project, ffmpeg_runs, monkeypatch
):
    def refuse(source, target, quality=0):
        raise web_images.ImageUnavailable("no WebP in this Pillow")

    monkeypatch.setattr(web_images, "as_webp", refuse)
    pid = art_project["id"]

    for _ in range(2):
        res = client.get(f"/api/project/{pid}/backdrop")
        assert res.status_code == 200
        assert res.headers["content-type"] == "image/png"
        assert res.content == STILL
    assert len(ffmpeg_runs) == 1  # the PNG is kept and served again


def test_portrait_and_drift_stills_have_their_own_sizes(client, art_project, ffmpeg_runs):
    pid = art_project["id"]
    assert client.get(f"/api/project/{pid}/backdrop", params={"aspect": "9:16"}).status_code == 200
    assert client.get(f"/api/project/{pid}/backdrop", params={"drift": 1}).status_code == 200
    params = {"aspect": "9:16", "drift": "true"}
    assert client.get(f"/api/project/{pid}/backdrop", params=params).status_code == 200

    sizes = {name.split("_")[2] for name in _backdrops()}
    assert sizes == {"1080x1920", "2150x1210", "1210x2150"}
    _, _, drift_chain = vr.artwork_still(1920, 1080, drift=True)
    assert [cmd[cmd.index("-vf") + 1] for cmd in ffmpeg_runs][1] == drift_chain


def test_a_new_thumbnail_replaces_the_cached_still(client, art_project, ffmpeg_runs):
    pid = art_project["id"]
    client.get(f"/api/project/{pid}/backdrop")
    [first] = _backdrops()

    thumbnail = Path(art_project["thumbnail_path"])
    thumbnail.write_bytes(b"a different, longer jpeg cover")
    later = thumbnail.stat().st_mtime + 5
    os.utime(thumbnail, (later, later))
    assert client.get(f"/api/project/{pid}/backdrop").status_code == 200

    assert len(ffmpeg_runs) == 2
    [second] = _backdrops()
    assert second != first
    # The copy a browser holds of the old still is not the one any more
    held = {"If-None-Match": f'"{first}"'}
    assert client.get(f"/api/project/{pid}/backdrop", headers=held).status_code == 200


def test_a_still_a_request_beside_this_one_just_made_is_left_for_it_to_send(
    client, art_project, monkeypatch
):
    """Two first requests for one backdrop render it at once. The one that finishes second
    used to clear the first one's WebP away as "stale" and make it again, cutting off the
    response that was sending it."""
    during_render: list = []

    def run(cmd, *args, **kwargs):
        Path(cmd[-1]).write_bytes(STILL)
        for step in during_render:
            step()
        return subprocess.CompletedProcess(cmd, 0, "", "")

    monkeypatch.setattr(vr.subprocess, "run", run)
    url = f"/api/project/{art_project['id']}/backdrop"
    assert client.get(url).status_code == 200
    [name] = _backdrops()
    target = main_mod.OUTPUT_DIR / name
    picture = target.read_bytes()
    target.unlink()

    # Asked for again with nothing kept. While FFmpeg draws the still, the request beside
    # this one finishes: its WebP is there, and it is being sent
    during_render.append(lambda: target.write_bytes(picture))
    removed: list[str] = []
    real_unlink = Path.unlink

    def unlink(self, *args, **kwargs):
        removed.append(self.name)
        return real_unlink(self, *args, **kwargs)

    monkeypatch.setattr(Path, "unlink", unlink)

    res = client.get(url)

    assert res.status_code == 200
    assert res.content == picture
    assert name not in removed
    assert _backdrops() == [name]


def test_songs_without_cover_art_and_bad_requests(client, art_project, ffmpeg_runs):
    pid = art_project["id"]
    assert client.get(f"/api/project/{pid}/backdrop", params={"aspect": "4:3"}).status_code == 422
    assert client.get("/api/project/does-not-exist/backdrop").status_code == 404

    art_project["thumbnail_path"] = str(main_mod.DOWNLOADS_DIR / "gone.jpg")
    assert client.get(f"/api/project/{pid}/backdrop").status_code == 404
    # A remote thumbnail URL alone is not art the export can draw
    art_project.pop("thumbnail_path")
    art_project["thumbnail_url"] = "https://i.ytimg.com/vi/x/hqdefault.jpg"
    assert client.get(f"/api/project/{pid}/backdrop").status_code == 404
    assert ffmpeg_runs == []


def test_a_failed_still_step_reports_an_error_and_leaves_nothing(client, art_project, monkeypatch):
    def run(cmd, *args, **kwargs):
        Path(cmd[-1]).write_bytes(b"")  # FFmpeg died after creating the file
        return subprocess.CompletedProcess(cmd, 1, "", "Invalid data found")

    monkeypatch.setattr(vr.subprocess, "run", run)
    res = client.get(f"/api/project/{art_project['id']}/backdrop")

    assert res.status_code == 500
    assert list(main_mod.OUTPUT_DIR.glob("art01_*")) == []


def test_the_backdrop_needs_a_session(unauth_client, art_project, ffmpeg_runs):
    assert unauth_client.get(f"/api/project/{art_project['id']}/backdrop").status_code == 401
    assert ffmpeg_runs == []


def test_deleting_the_song_removes_its_backdrops(client, art_project, ffmpeg_runs):
    pid = art_project["id"]
    client.get(f"/api/project/{pid}/backdrop")
    client.get(f"/api/project/{pid}/backdrop", params={"drift": 1})
    assert len(_backdrops()) == 2

    assert client.delete(f"/api/project/{pid}").status_code == 200
    assert _backdrops() == []
