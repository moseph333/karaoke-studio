"""yt-dlp is installed with Deno and the YouTube challenge solver of its own release.

Without a JavaScript runtime yt-dlp reads YouTube with one client only, a way of reading
it calls deprecated. The solver (yt-dlp-ejs) is pinned by each yt-dlp release, so every
place that upgrades yt-dlp has to name the extras too, or a new yt-dlp runs an old solver."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
WITH_EXTRAS = re.compile(r"yt-dlp\[default,deno\]")


def test_the_requirements_install_yt_dlp_with_deno_and_the_solver():
    text = (ROOT / "backend" / "requirements.txt").read_text()
    assert WITH_EXTRAS.search(text)


def test_the_images_yt_dlp_upgrade_keeps_the_extras():
    text = (ROOT / "Dockerfile").read_text()
    upgrades = [line for line in text.splitlines() if "pip install" in line and "yt-dlp" in line]
    assert upgrades
    assert all(WITH_EXTRAS.search(line) for line in upgrades)
    # The build stops if Deno did not install
    assert "deno --version" in text


def test_run_sh_upgrades_yt_dlp_with_the_extras():
    text = (ROOT / "run.sh").read_text()
    upgrades = [line for line in text.splitlines() if "pip install" in line and "yt-dlp" in line]
    assert upgrades
    assert all(WITH_EXTRAS.search(line) for line in upgrades)
