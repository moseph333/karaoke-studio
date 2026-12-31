"""The pins in backend/constraints.txt are chosen together, by pip, never raised one at a time.

Dependabot raised each line of the file by itself: mpmath past what sympy accepts, pydantic
without the pydantic-core it names, audio-separator past the range the requirements give it.
No install could be made from what it proposed, so every check on its pull requests failed.
backend/tools/pin_packages.py asks pip for one install of both requirements files and writes
down what pip chose. These tests stand in for pip; none reaches the network.
"""

import re
from pathlib import Path

import pytest

from backend.tools import pin_packages

HEADER = "# What the file is for.\n#\n# A second line.\n"
FILE = HEADER + "fastapi==0.163.2\npydantic==2.14.3\npydantic-core==2.50.4\ntorch==2.15.0\n"


def _report(**versions: str) -> dict:
    return {
        "install": [
            {"metadata": {"name": name.replace("__", "."), "version": version}}
            for name, version in versions.items()
        ]
    }


@pytest.fixture
def pip(monkeypatch, tmp_path):
    """A stand-in for pip that answers with `answer` and remembers what it was held to."""
    calls = []

    class Pip:
        answer = _report(
            fastapi="0.163.2", pydantic="2.14.3", pydantic_core="2.50.4", torch="2.15.0+cpu"
        )
        held = calls

    def run_pip(constraints):
        calls.append(None if constraints is None else constraints.read_text())
        if isinstance(Pip.answer, Exception):
            raise Pip.answer
        return Pip.answer

    monkeypatch.setattr(pin_packages, "run_pip", run_pip)
    monkeypatch.setattr(pin_packages, "wrong_place", lambda: None)
    Pip.file = tmp_path / "constraints.txt"
    Pip.file.write_text(FILE)
    return Pip


def _run(pip, *args: str) -> int:
    return pin_packages.main([*args, "--file", str(pip.file)])


def test_it_writes_what_pip_chose_for_the_whole_install(pip, capsys):
    pip.answer = _report(
        fastapi="0.168.4", pydantic="2.14.4", pydantic_core="2.50.5", torch="2.15.0+cpu"
    )

    assert _run(pip, "--upgrade") == 0

    assert pip.file.read_text() == (
        HEADER + "fastapi==0.168.4\npydantic==2.14.4\npydantic-core==2.50.5\ntorch==2.15.0\n"
    )
    said = capsys.readouterr().out
    assert "pydantic 2.14.3 -> 2.14.4" in said
    assert "pydantic-core 2.50.4 -> 2.50.5" in said


def test_an_upgrade_of_everything_holds_pip_to_the_held_packages(pip):
    _run(pip, "--upgrade")

    assert pip.held == ["torch==2.15.0\n"]


def test_a_held_package_cannot_be_named_for_upgrade(pip, capsys):
    assert _run(pip, "--upgrade", "torch") == 2

    assert "torch is held at 2.15.0" in capsys.readouterr().err
    assert pip.held == []
    assert pip.file.read_text() == FILE


def test_pip_raising_a_held_package_writes_nothing(pip, capsys):
    pip.answer = _report(
        fastapi="0.163.2", pydantic="2.14.3", pydantic_core="2.50.4", torch="2.16.0+cpu"
    )

    assert _run(pip, "--upgrade") == 2

    assert pip.file.read_text() == FILE
    assert "torch is held at 2.15.0, and pip chose 2.16.0" in capsys.readouterr().err


def test_without_upgrade_every_version_is_kept(pip):
    assert _run(pip) == 0

    assert pip.held == [
        "fastapi==0.163.2\npydantic==2.14.3\npydantic-core==2.50.4\ntorch==2.15.0\n"
    ]
    assert pip.file.read_text() == FILE


def test_named_packages_alone_are_let_go(pip):
    _run(pip, "--upgrade", "Pydantic", "pydantic_core")

    assert pip.held == ["fastapi==0.163.2\ntorch==2.15.0\n"]


def test_a_named_package_that_cannot_move_is_said_so(pip, capsys):
    # pip answers the old pydantic: the pydantic-core that was kept allows no other
    assert _run(pip, "--upgrade", "pydantic") == 0

    assert "pydantic stays at 2.14.3" in capsys.readouterr().out
    assert pip.file.read_text() == FILE


def test_a_package_the_requirements_now_bring_gets_a_line_and_one_they_dropped_loses_its(
    pip, capsys
):
    pip.answer = _report(
        fastapi="0.163.2", pydantic="2.14.3", pydantic_core="2.50.4", Typing__Extensions="4.9.0"
    )

    assert _run(pip) == 0

    assert pip.file.read_text() == (
        HEADER
        + "fastapi==0.163.2\npydantic==2.14.3\npydantic-core==2.50.4\ntyping-extensions==4.9.0\n"
    )
    said = capsys.readouterr().out
    assert "typing-extensions 4.9.0 (new)" in said
    assert "torch 2.15.0 (no longer needed)" in said


def test_yt_dlp_and_the_installer_are_never_written(pip):
    pip.answer = _report(
        fastapi="0.163.2",
        yt_dlp="2026.12.12",
        yt_dlp_ejs="0.9.0",
        deno="2.8.1",
        pip="26.3.1",
        wheel="0.50.0",
    )

    _run(pip, "--upgrade")

    assert pip.file.read_text() == HEADER + "fastapi==0.163.2\n"


def test_setuptools_is_pinned_because_torch_asks_for_it():
    """It was left out as "the installer's own", but torch requires it by name, so CI and
    the image each installed whichever was newest that day: the one package of which "the
    image holds what CI tested" was not true."""
    report = _report(torch="2.15.0+cpu", setuptools="84.2.1")

    assert pin_packages.chosen(report) == {"torch": "2.15.0", "setuptools": "84.2.1"}
    assert "setuptools" in pin_packages.read(pin_packages.CONSTRAINTS.read_text())[1]


def test_a_torch_from_pypi_is_refused_and_nothing_is_written(pip, capsys):
    """pip treats an index that does not answer as one without the package. With PyTorch's
    index down it resolved torch from PyPI, the CUDA build, and exited 0: the pins would
    have named a version the CPU index may not hold, and the packages that build brings."""
    pip.answer = _report(fastapi="0.163.2", torch="2.16.0", nvidia_cudnn_cu12="9.1.0.70")

    assert _run(pip, "--upgrade") == 2

    assert pip.file.read_text() == FILE
    assert "torch 2.16.0 did not come from PyTorch's index" in capsys.readouterr().err

    pip.answer = _report(fastapi="0.163.2", torch="2.16.0+cu126")
    assert _run(pip, "--upgrade") == 2


def test_check_writes_nothing_and_says_whether_it_would(pip):
    assert _run(pip, "--check") == 0

    pip.answer = _report(fastapi="0.168.4", torch="2.15.0+cpu")
    assert _run(pip, "--check", "--upgrade") == 1
    assert pip.file.read_text() == FILE


def test_versions_that_do_not_fit_leave_the_file_alone(pip, capsys):
    pip.answer = pin_packages.CannotResolve("pydantic 2.14.4 depends on pydantic-core==2.50.5")

    assert _run(pip, "--upgrade", "pydantic") == 2

    assert pip.file.read_text() == FILE
    said = capsys.readouterr().err
    assert "pydantic-core==2.50.5" in said
    assert "--upgrade <package> <the one in its way>" in said


# What pip 26 writes for a real conflict: two errors to stderr, the explanation to stdout
PIP_STDERR = """\
ERROR: Cannot install -r backend/requirements.txt (line 4) because these package versions \
have conflicting dependencies.
ERROR: ResolutionImpossible: for help visit https://pip.pypa.io/en/latest/topics/dependency-resolution/
"""
PIP_STDOUT = """\
Collecting fastapi==0.163.2
  Using cached fastapi-0.163.2-py3-none-any.whl

The conflict is caused by:
    pydantic 2.14.3 depends on pydantic-core==2.50.4
    The user requested (constraint) pydantic-core==2.50.5

To fix this you could try to:
1. loosen the range of package versions you've specified
2. remove package versions to allow pip to attempt to solve the dependency conflict
"""


def _pip_that(monkeypatch, returncode: int, stdout: str = "", stderr: str = "") -> dict:
    """Stand in for the pip process; returns what it was called with."""
    seen = {}

    def run(command, **_):
        seen["command"] = command
        if returncode == 0:
            Path(command[command.index("--report") + 1]).write_text('{"install": []}')

        class Done:
            pass

        Done.returncode, Done.stdout, Done.stderr = returncode, stdout, stderr
        return Done()

    monkeypatch.setattr(pin_packages.subprocess, "run", run)
    return seen


def test_a_failure_names_the_versions_that_are_in_each_other_s_way(monkeypatch):
    """pip explains a conflict on stdout, and only when it is not asked to be quiet."""
    seen = _pip_that(monkeypatch, 1, PIP_STDOUT, PIP_STDERR)

    with pytest.raises(pin_packages.CannotResolve) as failure:
        pin_packages.run_pip(None)

    said = str(failure.value)
    assert "ResolutionImpossible" in said
    assert "pydantic 2.14.3 depends on pydantic-core==2.50.4" in said
    assert "The user requested (constraint) pydantic-core==2.50.5" in said
    assert "Collecting" not in said and "loosen the range" not in said
    assert "--quiet" not in seen["command"] and "-q" not in seen["command"]


def test_a_package_that_has_no_line_is_refused_before_pip_is_asked(pip, capsys):
    """A misspelt name held every pin and answered "Nothing to change"."""
    assert _run(pip, "--upgrade", "fastpi") == 2
    assert "fastpi has no line" in capsys.readouterr().err

    assert _run(pip, "--upgrade", "yt_dlp") == 2
    assert "yt-dlp is never pinned" in capsys.readouterr().err

    assert pip.held == []
    assert pip.file.read_text() == FILE


def test_the_pins_that_are_kept_are_handed_to_pip_as_constraints(monkeypatch, tmp_path):
    held = tmp_path / "held.txt"
    held.write_text("fastapi==0.163.2\n")
    seen = _pip_that(monkeypatch, 0)

    pin_packages.run_pip(held)

    command = seen["command"]
    assert command[command.index("-c") + 1] == str(held)


@pytest.mark.parametrize(
    ("version", "system", "machine", "refused"),
    [
        ((3, 12, 16), "linux", "x86_64", False),
        ((3, 15, 3), "linux", "x86_64", True),
        ((3, 12, 16), "darwin", "arm64", True),
        ((3, 12, 16), "linux", "aarch64", True),
    ],
)
def test_only_the_build_s_python_and_platform_may_choose(
    monkeypatch, version, system, machine, refused
):
    monkeypatch.setattr(pin_packages.sys, "version_info", version)
    monkeypatch.setattr(pin_packages.sys, "platform", system)
    monkeypatch.setattr(pin_packages.platform, "machine", lambda: machine)

    assert bool(pin_packages.wrong_place()) is refused


def test_it_refuses_where_pip_would_choose_for_another_python(pip, monkeypatch, capsys):
    monkeypatch.setattr(pin_packages, "wrong_place", lambda: "This is Python 3.15.")

    assert _run(pip, "--upgrade") == 2

    assert pip.held == []
    assert "Python 3.15" in capsys.readouterr().err


def test_the_committed_file_is_written_the_way_the_tool_writes_it():
    text = pin_packages.CONSTRAINTS.read_text()
    header, pins = pin_packages.read(text)

    assert pin_packages.render(header, pins) == text
    assert header.startswith("#") and len(pins) > 100


def test_the_committed_pins_keep_every_hold():
    _, pins = pin_packages.read(pin_packages.CONSTRAINTS.read_text())

    for name, version in pin_packages.HELD.items():
        assert pins[name] == version


def test_it_asks_for_one_install_of_both_requirements_files_beside_pytorch_s_index(monkeypatch):
    seen = {}

    def run(command, **_):
        seen["command"] = command
        report = Path(command[command.index("--report") + 1])
        report.write_text('{"install": []}')

        class Done:
            returncode = 0
            stdout = stderr = ""

        return Done()

    monkeypatch.setattr(pin_packages.subprocess, "run", run)

    assert pin_packages.run_pip(None) == {"install": []}

    command = " ".join(seen["command"])
    assert "--dry-run" in command and "--ignore-installed" in command
    assert f"--extra-index-url {pin_packages.TORCH_INDEX}" in command
    assert not re.search(r"(?<!extra-)index-url", command)
    for file in pin_packages.REQUIREMENT_FILES:
        assert f"-r {pin_packages.ROOT / file}" in command
    assert " -c " not in command


def test_it_resolves_for_the_python_the_studio_is_built_with():
    line = ".".join(map(str, pin_packages.PYTHON))

    for workflow in ("ci.yml", "browser.yml", "perf.yml", "pins.yml"):
        text = (pin_packages.ROOT / ".github" / "workflows" / workflow).read_text()
        assert f'python-version: "{line}"' in text, workflow
    assert f"FROM python:{line}-" in (pin_packages.ROOT / "Dockerfile").read_text()
