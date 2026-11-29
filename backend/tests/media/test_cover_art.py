"""The cover route: a song's cover art as the small square that lists and headers show."""

import io
import os
from pathlib import Path

import pytest
from PIL import Image

import backend.main as main_mod
from backend.main import projects
from backend.services import web_images


@pytest.fixture
def cover_project():
    pid = "cover01"
    thumbnail = main_mod.DOWNLOADS_DIR / "cover01.jpg"
    # A wide picture, as a YouTube upload's is: red on the left, green in the middle
    picture = Image.new("RGB", (640, 360), (200, 0, 0))
    picture.paste((0, 160, 0), (140, 0, 500, 360))
    picture.save(thumbnail, format="JPEG", quality=95)
    projects[pid] = {
        "id": pid,
        "title": "Cover",
        "status": "ready",
        "thumbnail_path": str(thumbnail),
        "thumbnail_url": "/static/downloads/cover01.jpg",
    }
    yield projects[pid]
    projects.pop(pid, None)
    thumbnail.unlink(missing_ok=True)
    for leftover in main_mod.OUTPUT_DIR.glob("cover01_cover_*"):
        leftover.unlink(missing_ok=True)


def _covers() -> list[str]:
    return sorted(p.name for p in main_mod.OUTPUT_DIR.glob("cover01_cover_*"))


def _picture(res) -> Image.Image:
    return Image.open(io.BytesIO(res.content))


def test_a_cover_is_the_middle_square_of_the_picture_as_a_small_webp(client, cover_project):
    res = client.get("/api/project/cover01/cover")

    assert res.status_code == 200
    assert res.headers["content-type"] == "image/webp"
    picture = _picture(res)
    assert (picture.format, picture.size) == ("WEBP", (96, 96))
    # The red sides of the wide picture are cut away, as `object-cover` cut them on screen
    red, green, _ = picture.convert("RGB").getpixel((2, 48))
    assert green > 120 and red < 60
    assert len(res.content) < os.path.getsize(cover_project["thumbnail_path"]) / 2


def test_a_dense_screen_asks_for_the_larger_square(client, cover_project):
    res = client.get("/api/project/cover01/cover", params={"size": 192})

    assert _picture(res).size == (192, 192)
    assert [name.split("_")[2] for name in _covers()] == ["192"]


def test_a_small_picture_is_never_enlarged(client, cover_project):
    Image.new("RGB", (80, 60), (10, 20, 30)).save(cover_project["thumbnail_path"], format="JPEG")

    assert _picture(client.get("/api/project/cover01/cover", params={"size": 192})).size == (60, 60)


def test_a_cover_is_made_once_and_kept_by_the_browser_for_a_day(client, cover_project, monkeypatch):
    made: list[int] = []
    real = web_images.square_cover

    def counting(source, side, target):
        made.append(side)
        real(source, side, target)

    monkeypatch.setattr(web_images, "square_cover", counting)

    first = client.get("/api/project/cover01/cover")
    second = client.get("/api/project/cover01/cover")

    assert made == [96]
    assert first.content == second.content
    assert first.headers["cache-control"] == "private, max-age=86400"
    # After the day the browser asks again and is told its copy is still the one
    held = {"If-None-Match": first.headers["etag"]}
    again = client.get("/api/project/cover01/cover", headers=held)
    assert (again.status_code, again.content) == (304, b"")
    assert again.headers["cache-control"] == "private, max-age=86400"


def test_a_new_picture_replaces_the_kept_cover(client, cover_project):
    client.get("/api/project/cover01/cover")
    [first] = _covers()

    thumbnail = Path(cover_project["thumbnail_path"])
    Image.new("RGB", (300, 300), (0, 0, 220)).save(thumbnail, format="JPEG")
    later = thumbnail.stat().st_mtime + 5
    os.utime(thumbnail, (later, later))
    res = client.get("/api/project/cover01/cover")

    [second] = _covers()
    assert second != first
    red, _, blue = _picture(res).convert("RGB").getpixel((48, 48))
    assert blue > 180 and red < 40


def test_a_picture_pillow_cannot_read_is_sent_as_it_is(client, cover_project):
    Path(cover_project["thumbnail_path"]).write_bytes(b"not a picture at all")

    res = client.get("/api/project/cover01/cover")

    assert res.status_code == 200
    assert res.content == b"not a picture at all"
    assert _covers() == []


def test_songs_without_cover_art_and_bad_requests(client, cover_project):
    assert client.get("/api/project/cover01/cover", params={"size": 500}).status_code == 422
    assert client.get("/api/project/does-not-exist/cover").status_code == 404

    # A picture on another site is not one this server can cut down
    cover_project["thumbnail_path"] = str(main_mod.DOWNLOADS_DIR / "gone.jpg")
    cover_project["thumbnail_url"] = "https://i.ytimg.com/vi/x/hqdefault.jpg"
    assert client.get("/api/project/cover01/cover").status_code == 404
    cover_project["thumbnail_url"] = "/static/downloads/gone.jpg"
    assert client.get("/api/project/cover01/cover").status_code == 404
    cover_project.pop("thumbnail_path")
    cover_project.pop("thumbnail_url")
    assert client.get("/api/project/cover01/cover").status_code == 404


@pytest.mark.parametrize("recorded", [None, "/data/before/the/move/cover01.jpg"])
def test_a_song_that_records_only_its_pictures_address_keeps_its_cover(
    client, cover_project, recorded
):
    # The lists drew the cover from the address alone before there were small covers
    cover_project.pop("thumbnail_path")
    if recorded:
        cover_project["thumbnail_path"] = recorded

    res = client.get("/api/project/cover01/cover")

    assert res.status_code == 200
    assert _picture(res).size == (96, 96)


def test_an_address_cannot_name_a_file_outside_the_downloads_folder(client, cover_project):
    outside = main_mod.OUTPUT_DIR / "cover01_secret.jpg"
    Image.new("RGB", (100, 100), (1, 2, 3)).save(outside, format="JPEG")
    cover_project.pop("thumbnail_path")
    cover_project["thumbnail_url"] = "/static/downloads/../output/cover01_secret.jpg"
    try:
        assert client.get("/api/project/cover01/cover").status_code == 404
    finally:
        outside.unlink(missing_ok=True)


def test_a_cover_needs_a_session(unauth_client, cover_project):
    assert unauth_client.get("/api/project/cover01/cover").status_code == 401
    assert _covers() == []


def test_a_cover_is_not_compressed_again(client, cover_project):
    res = client.get("/api/project/cover01/cover", headers={"Accept-Encoding": "gzip"})

    assert "content-encoding" not in res.headers


def test_deleting_the_song_removes_its_covers(client, cover_project):
    client.get("/api/project/cover01/cover")
    client.get("/api/project/cover01/cover", params={"size": 192})
    assert len(_covers()) == 2

    assert client.delete("/api/project/cover01").status_code == 200
    assert _covers() == []
