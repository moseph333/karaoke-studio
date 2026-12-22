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
        fastapi="0.168.4", pydantic="2.14.4", pydantic_core="2.50.5", torch="2.16.0+cpu"
    )

    assert _run(pip, "--upgrade") == 0

    assert pip.file.read_text() == (
        HEADER + "fastapi==0.168.4\npydantic==2.14.4\npydantic-core==2.50.5\ntorch==2.16.0\n"
    )
    said = capsys.readouterr().out
    assert "pydantic 2.14.3 -> 2.14.4" in said
    assert "pydantic-core 2.50.4 -> 2.50.5" in said


def test_an_upgrade_of_everything_holds_pip_to_nothing(pip):
    _run(pip, "--upgrade")

    assert pip.held == [None]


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
        setuptools="90.0.0",
        pip="26.3.1",
        wheel="0.50.0",
    )

    _run(pip, "--upgrade")

    assert pip.file.read_text() == HEADER + "fastapi==0.163.2\n"


def test_check_writes_nothing_and_says_whether_it_would(pip):
    assert _run(pip, "--check") == 0

    pip.answer = _report(fastapi="0.168.4")
    assert _run(pip, "--check", "--upgrade") == 1
    assert pip.file.read_text() == FILE


def test_versions_that_do_not_fit_leave_the_file_alone(pip, capsys):
    pip.answer = pin_packages.CannotResolve("sympy 1.14.0 depends on mpmath<1.4 and >=1.1.0")

    assert _run(pip, "--upgrade", "mpmath") == 2

    assert pip.file.read_text() == FILE
    assert "mpmath<1.4" in capsys.readouterr().err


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
