"""One file says which version of every Python package an install gets.

The requirements files only say what the studio needs ("fastapi>=0.110"), so CI, the image
and a new install each took whatever was newest that day: the image that was deployed could
hold packages no test had run against, and a release published an hour before could break a
deploy that changed nothing. backend/constraints.txt pins them, and CI, the Dockerfile and
run.sh install with it. yt-dlp alone stays free, because it has to keep up with YouTube.
"""

import os
import re
from pathlib import Path

import pytest
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name
from packaging.version import Version

ROOT = Path(__file__).resolve().parents[3]
CONSTRAINTS = ROOT / "backend" / "constraints.txt"
REQUIREMENT_FILES = ("backend/requirements.txt", "backend/requirements-ml.txt")
# Never pinned: yt-dlp keeps up with YouTube, and the two that come with a yt-dlp release
ALWAYS_NEWEST = {"yt-dlp", "yt-dlp-ejs", "deno"}
INSTALL = "-c backend/constraints.txt -r backend/requirements.txt"


def _lines(path: Path) -> list[str]:
    stripped = (line.split("#", 1)[0].strip() for line in path.read_text().splitlines())
    return [line for line in stripped if line]


def _pins() -> dict[str, Version]:
    pins = {}
    for line in _lines(CONSTRAINTS):
        name, _, version = line.partition("==")
        pins[name] = Version(version)
    return pins


def _required() -> list[Requirement]:
    return [Requirement(line) for file in REQUIREMENT_FILES for line in _lines(ROOT / file)]


def test_every_line_is_one_package_at_one_version():
    for line in _lines(CONSTRAINTS):
        assert re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*==[0-9][A-Za-z0-9.!]*", line), line


def test_names_are_written_one_way_and_once_in_order():
    names = [line.partition("==")[0] for line in _lines(CONSTRAINTS)]

    assert names == [canonicalize_name(name) for name in names]
    assert names == sorted(set(names))


@pytest.mark.parametrize("requirement", _required(), ids=lambda r: r.name)
def test_every_requirement_is_pinned_to_a_version_it_accepts(requirement):
    name = canonicalize_name(requirement.name)
    if name in ALWAYS_NEWEST:
        return
    pins = _pins()

    assert name in pins, f"{name} is in a requirements file and not in backend/constraints.txt"
    assert requirement.specifier.contains(pins[name], prereleases=True), (
        f"{name}=={pins[name]} is pinned, and the requirements ask for {requirement.specifier}"
    )


def test_yt_dlp_is_left_free_to_keep_up_with_youtube():
    assert not ALWAYS_NEWEST & set(_pins())


def test_no_build_is_named_so_one_pin_holds_for_every_torch_index():
    # "torch==2.15.0+cpu" would refuse the CUDA build a TORCH_INDEX_URL of somebody's asks for
    assert "+" not in "".join(_lines(CONSTRAINTS))
    assert {"torch", "torchaudio"} <= set(_pins())


def test_ci_installs_with_it():
    for workflow in ("ci.yml", "browser.yml"):
        text = (ROOT / ".github" / "workflows" / workflow).read_text()
        assert INSTALL in text, workflow
        # A changed pin must not be answered from the cache of the old ones
        assert "backend/constraints.txt" in text.split("cache-dependency-path:", 1)[1][:120]


def test_the_image_installs_with_it_and_is_built_when_it_changes():
    dockerfile = (ROOT / "Dockerfile").read_text()
    installs = [
        command
        for command in re.split(r"\n(?=RUN |COPY |ARG |ENV )", dockerfile)
        if command.startswith("RUN") and "pip install" in command
    ]
    refresh = [command for command in installs if "yt-dlp[default,deno]" in command]
    pinned = [command for command in installs if command not in refresh]

    assert len(refresh) == 1 and "constraints" not in refresh[0]
    assert len(pinned) == 2
    for command in pinned:
        # Every pip install of the layer, the ML extras' one included
        assert command.count("pip install") == command.count("-c /app/backend/constraints.txt")
    assert dockerfile.index("COPY backend/constraints.txt") < dockerfile.index("pip install")
    assert "backend/constraints.txt" in (ROOT / ".github/workflows/image.yml").read_text()


def test_no_pinned_install_looks_at_pytorch_s_index_alone():
    """PyTorch's index holds torch and a few versions of what torch needs, not the ones
    pinned here: an install told to look only there ("--index-url") cannot be resolved,
    which failed the image's build. Beside PyPI ("--extra-index-url") it can, and the CPU
    build is still the one taken as long as torch itself is pinned."""
    texts = {
        name: (ROOT / name).read_text()
        for name in ("Dockerfile", "run.sh", ".github/workflows/ci.yml")
    }
    for name, text in texts.items():
        commands = re.split(r"\n(?=\s*(?:RUN |COPY |ARG |ENV |- name:|pip install))", text)
        for command in commands:
            if "constraints.txt" in command and "pip install" in command:
                assert not re.search(r"(?<!extra-)index-url", command), f"{name}: {command}"
    assert {"torch", "torchaudio"} <= set(_pins())


def test_run_sh_installs_with_it_and_can_do_without():
    script = (ROOT / "run.sh").read_text()

    assert '-c backend/constraints.txt -r "$1"' in script
    assert "install_requirements backend/requirements.txt" in script
    assert "install_requirements backend/requirements-ml.txt" in script
    # The newest yt-dlp is still taken, past the pins
    upgrade = script[script.index('--upgrade "yt-dlp[default,deno]"') - 80 :]
    assert "constraints" not in upgrade.split("\n", 1)[0]


def test_what_is_installed_here_is_what_is_pinned():
    """The suite runs against the pinned versions: this is what makes "tested with" true.

    Asked in CI only. A developer's venv from last month is theirs to refresh when they like.
    """
    from importlib import metadata

    if not os.environ.get("CI"):
        pytest.skip("only CI is held to the pinned versions")

    off = {}
    for name, pinned in _pins().items():
        try:
            installed = Version(metadata.version(name))
        except metadata.PackageNotFoundError:
            continue  # the ML extras, where they are not installed
        if installed.public != pinned.public:
            off[name] = f"{installed} installed, {pinned} pinned"

    assert not off, off
