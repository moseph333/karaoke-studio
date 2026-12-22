"""A package source the studio takes nothing from cannot fail a CI run.

GitHub's runners list other package sources beside Ubuntu's. One of them answered 403 for a
few minutes, `apt-get update` exited 100 though Ubuntu's own lists had been read, and the
backend's check failed on a pull request that changed nothing it tests. ci.yml is the run the
host's updater waits for, so the same minutes on main would have held a deploy back and told
the owner CI had failed. The workflows go on with the lists they have; if FFmpeg cannot be
installed from them, the install on the next line fails and says why.
"""

from pathlib import Path

WORKFLOWS = Path(__file__).resolve().parents[3] / ".github" / "workflows"


def _commands(text: str) -> list[str]:
    return [line.strip() for line in text.splitlines() if not line.strip().startswith("#")]


def test_no_workflow_stops_at_a_package_list_update_that_did_not_finish():
    updates = 0
    for workflow in sorted(WORKFLOWS.glob("*.yml")):
        for command in _commands(workflow.read_text()):
            if "apt-get update" in command:
                updates += 1
                assert "apt-get update ||" in command, f"{workflow.name}: {command}"
    # ci.yml, browser.yml and perf.yml install FFmpeg
    assert updates >= 3


def test_the_install_after_it_is_still_held_to():
    for workflow in sorted(WORKFLOWS.glob("*.yml")):
        for command in _commands(workflow.read_text()):
            if "apt-get install" in command:
                assert "||" not in command, f"{workflow.name}: {command}"
