"""Time budgets are held outside the run that gates a deploy.

A test that says "under two seconds" measures the machine too. In ci.yml, whose pass the
updater waits for before it deploys, a busy runner failed such a test with nothing wrong
and held a fix back. A budget is now stated with helpers/budgets.within: a warning in the
ordinary run, a failure with --perf-budgets, which only perf.yml passes.
"""

import ast
import re
import warnings
from pathlib import Path

import pytest

from backend.tests.helpers import budgets

ROOT = Path(__file__).resolve().parents[3]
TESTS = ROOT / "backend" / "tests"
WORKFLOWS = ROOT / ".github" / "workflows"
# An assert that compares a measured time with a number: what `within` is for
TIMED_ASSERT = re.compile(
    r"^\s*assert \(?(elapsed|t_elapsed|cpu_time|wall_time|avg_runtime|t_wall_total|t1 - t0"
    r"|time\.perf_counter\(\) - \w+)\)? *<=? *[0-9.]+",
    re.MULTILINE,
)
# Not budgets: these ask whether something stopped at all (a pipe that stalls would wait
# forever), with a limit far above what the work takes
NOT_BUDGETS = {"media/test_subprocess_pipes_and_cancellation.py"}


@pytest.fixture
def enforced(monkeypatch):
    def set_to(value: bool) -> None:
        monkeypatch.setattr(budgets, "ENFORCED", value)

    return set_to


def test_a_time_inside_its_budget_says_nothing(enforced):
    for value in (False, True):
        enforced(value)
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            budgets.within(0.4, 2.0, "aligning a song")


def test_an_overrun_is_a_warning_in_the_run_that_gates_a_deploy(enforced):
    enforced(False)

    with pytest.warns(
        budgets.OverBudget, match=r"aligning a song took 3\.250s, over its 2s budget"
    ):
        budgets.within(3.25, 2.0, "aligning a song")


def test_an_overrun_fails_where_budgets_are_held(enforced):
    enforced(True)

    with pytest.raises(pytest.fail.Exception, match=r"aligning a song took 3\.250s"):
        budgets.within(3.25, 2.0, "aligning a song")


def test_the_ordinary_run_does_not_hold_budgets(request):
    # Whatever this run was started with, the switch follows the option and nothing else
    assert budgets.ENFORCED is bool(request.config.getoption("--perf-budgets"))


def _test_files() -> list[Path]:
    return sorted(path for path in TESTS.rglob("test_*.py") if path.name != Path(__file__).name)


def test_no_test_compares_a_measured_time_with_a_number_by_itself():
    found = {
        str(path.relative_to(TESTS)): match.group(0).strip()
        for path in _test_files()
        if str(path.relative_to(TESTS)) not in NOT_BUDGETS
        and (match := TIMED_ASSERT.search(path.read_text()))
    }

    assert not found, f"state these with helpers/budgets.within: {found}"


def _is_perf_mark(decorator: ast.expr) -> bool:
    return ast.unparse(decorator) == "pytest.mark.perf"


def test_every_test_that_holds_a_budget_is_marked_perf():
    """So `pytest -m perf` runs them all, and a new budget is not left out of perf.yml."""
    holders = []
    unmarked = []
    for path in _test_files():
        text = path.read_text()
        if "within(" not in text:
            continue
        for node in ast.walk(ast.parse(text)):
            if not isinstance(node, ast.FunctionDef) or not node.name.startswith("test_"):
                continue
            calls = (inner for inner in ast.walk(node) if isinstance(inner, ast.Call))
            if not any(ast.unparse(call.func) == "within" for call in calls):
                continue
            holders.append(node.name)
            if not any(_is_perf_mark(decorator) for decorator in node.decorator_list):
                unmarked.append(f"{path.relative_to(TESTS)}::{node.name}")

    assert len(holders) >= 19
    assert not unmarked, unmarked


def test_the_gate_runs_them_without_holding_budgets():
    ci = (WORKFLOWS / "ci.yml").read_text()

    assert "--perf-budgets" not in ci
    # Nothing is left out of the gate: the whole suite runs, and only the budgets do not fail
    assert re.search(r"^\s*run: pytest\s*$", ci, re.MULTILINE)


def test_a_workflow_of_its_own_holds_them_and_gates_nothing():
    perf = (WORKFLOWS / "perf.yml").read_text()
    updater = (ROOT / "scripts" / "update_when_idle.sh").read_text()

    assert "pytest -m perf --perf-budgets" in perf
    # The updater waits for one workflow, and it is not this one
    assert "UPDATE_CI_WORKFLOW:-ci.yml" in updater
    assert "perf.yml" not in updater
