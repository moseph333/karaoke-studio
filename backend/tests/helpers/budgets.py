"""Time budgets: how long something may take, held outside the run that gates a deploy.

A test that says "a full song aligns in under two seconds" measures the machine as much as
the code. On a busy runner it fails with nothing wrong, and since the updater deploys a commit
only once ci.yml has passed, a slow minute on GitHub held a fix back.

A test states its budget with `within`. In the ordinary run an overrun is a warning (pytest
lists it under "warnings summary") and the test goes on to everything else it checks. With
`--perf-budgets`, which .github/workflows/perf.yml passes and ci.yml does not, an overrun
fails. Tests that hold a budget carry the `perf` marker, so that workflow runs them alone.
"""

import warnings

import pytest

# Set by conftest.py from --perf-budgets
ENFORCED = False


class OverBudget(UserWarning):
    """Something took longer than its budget, in a run that does not hold budgets."""


def within(seconds: float, limit: float, what: str) -> None:
    """Hold `seconds` to `limit`: a failure with --perf-budgets, a warning without."""
    if seconds < limit:
        return
    message = f"{what} took {seconds:.3f}s, over its {limit:g}s budget"
    if ENFORCED:
        pytest.fail(message, pytrace=False)
    warnings.warn(OverBudget(message), stacklevel=2)
