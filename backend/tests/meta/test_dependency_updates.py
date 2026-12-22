"""Newer versions are proposed by themselves, once a week, a few pull requests at a time.

Nothing looked for them before: the frontend's packages, the Actions and the base images
stayed where they were until somebody thought of it, and the Python ones moved on their own
with every build. .github/dependabot.yml asks for them weekly and grouped, for every place
the repository installs something from but one: the pinned Python packages have to be chosen
together, which Dependabot does not do, so .github/workflows/pins.yml proposes those.
"""

import json
import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
CONFIG = yaml.safe_load((ROOT / ".github" / "dependabot.yml").read_text())
UPDATES = CONFIG["updates"]


def _watched(ecosystem: str) -> set[str]:
    return {entry["directory"] for entry in UPDATES if entry["package-ecosystem"] == ecosystem}


def _tracked(name: str) -> set[str]:
    skip = {"node_modules", "venv", ".venv", ".claude", "workspace_data", "dist"}
    found = set()
    for path in ROOT.rglob(name):
        parts = path.relative_to(ROOT).parts
        if not skip & set(parts):
            found.add("/" + "/".join(parts[:-1]))
    return found


def test_every_place_python_packages_are_named_is_watched():
    assert _watched("pip") == _tracked("requirements.txt") == {"/backend"}
    # The file that holds the exact versions is in the folder that is watched
    assert (ROOT / "backend" / "constraints.txt").is_file()


def test_every_package_json_is_watched():
    assert _watched("npm") == _tracked("package.json") == {"/frontend", "/browser-tests"}


def test_the_workflows_and_the_image_are_watched():
    assert _watched("github-actions") == {"/"}
    assert _watched("docker") == _tracked("Dockerfile") == {"/"}


def test_each_is_asked_for_once_a_week():
    for entry in UPDATES:
        assert entry["schedule"]["interval"] == "weekly", entry["package-ecosystem"]


def _version_updates() -> list[dict]:
    return [entry for entry in UPDATES if entry["open-pull-requests-limit"] > 0]


def _held(entry: dict) -> dict[str, tuple[int, ...]]:
    """The packages an entry keeps below a version, with that version."""
    held = {}
    for rule in entry.get("ignore", []):
        for version in rule.get("versions", []):
            assert version.startswith(">="), f"{rule['dependency-name']}: {version}"
            held[rule["dependency-name"]] = _numbers(version)
    return held


def _numbers(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in re.findall(r"\d+", version.split("-")[0])[:3])


def _in_use(directory: str) -> dict[str, tuple[int, ...]]:
    """The version each package of a folder's package.json asks for."""
    package = json.loads((ROOT / directory.strip("/") / "package.json").read_text())
    named = {**package.get("dependencies", {}), **package.get("devDependencies", {})}
    return {name: _numbers(asked) for name, asked in named.items()}


def test_a_held_package_is_one_the_folder_still_uses_below_the_version_it_is_held_at():
    """A hold is written as the first version kept out (">=19"), so fixes inside the line
    in use are still proposed. Once package.json has moved past it the migration is done,
    and a hold left behind would keep the next one out without anybody having chosen that:
    this fails until its line is taken out of dependabot.yml."""
    for entry in UPDATES:
        if entry["package-ecosystem"] != "npm":
            continue
        in_use = _in_use(entry["directory"])
        for name, first_kept_out in _held(entry).items():
            assert name in in_use, f"{name} is held in {entry['directory']} and not used there"
            assert in_use[name] < first_kept_out, f"{name} has moved: take its hold out"


def test_the_lint_plugin_that_needs_eslint_9_is_held_while_eslint_is_8():
    """eslint-plugin-react-refresh 0.5 asks for ESLint 9. It is a "minor" update only
    because a 0.x package has no majors, so it came with the minor and patch updates and
    `npm ci` refused the whole pull request."""
    (frontend,) = [entry for entry in UPDATES if entry.get("directory") == "/frontend"]

    if _in_use("/frontend")["eslint"] < (9,):
        assert _held(frontend)["eslint-plugin-react-refresh"] == (0, 5, 0)


def test_updates_come_grouped_and_never_one_pull_request_a_package():
    for entry in _version_updates():
        groups = entry["groups"]
        covered = set()
        for group in groups.values():
            covered |= set(group.get("update-types", ["major", "minor", "patch"]))
            # A group takes every package: none is left to a pull request of its own
            assert group.get("patterns", ["*"]) == ["*"]
        assert covered == {"major", "minor", "patch"}, entry["package-ecosystem"]
        assert entry["open-pull-requests-limit"] <= 5


def test_their_commits_release_nothing():
    # release-please reads the subjects on main: "chore" alone cuts no release
    for entry in UPDATES:
        assert entry["commit-message"] == {"prefix": "chore", "include": "scope"}


def test_yt_dlp_is_not_theirs_to_pin():
    (pip,) = [entry for entry in UPDATES if entry["package-ecosystem"] == "pip"]

    assert {"yt-dlp", "yt-dlp-ejs", "deno"} <= {rule["dependency-name"] for rule in pip["ignore"]}


def test_dependabot_proposes_no_python_versions_only_security_fixes():
    """It raised each line of backend/constraints.txt by itself: mpmath past what sympy
    accepts, pydantic without its pydantic-core, audio-separator past the range the
    requirements give it. No install could be made from either of its pull requests. A limit
    of 0 is how Dependabot is told to keep an entry for security updates alone."""
    (pip,) = [entry for entry in UPDATES if entry["package-ecosystem"] == "pip"]

    assert pip["open-pull-requests-limit"] == 0
    assert "groups" not in pip and "versioning-strategy" not in pip
    assert [entry["package-ecosystem"] for entry in _version_updates()] == [
        "npm",
        "npm",
        "github-actions",
        "docker",
    ]


PINS = yaml.safe_load((ROOT / ".github" / "workflows" / "pins.yml").read_text())


def _steps(job: str) -> list[dict]:
    return PINS["jobs"][job]["steps"]


def _commands(job: str) -> str:
    return "\n".join(step.get("run", "") for step in _steps(job))


def test_the_python_versions_are_proposed_weekly_as_one_set_pip_chose():
    # PyYAML reads the key "on" as True
    triggers = PINS[True]

    (weekly,) = triggers["schedule"]
    assert weekly["cron"].split()[2:] == ["*", "*", "1"]
    assert "workflow_dispatch" in triggers
    assert "python -m backend.tools.pin_packages --upgrade" in _commands("choose")
    # A newer FastAPI can write the schema another way, and both suites fail on a stale one
    assert "npm run gen:api" in _commands("choose")
    assert "gh pr create" in _commands("propose")
    assert "chore(deps): refresh the pinned Python packages" in _commands("propose")


def test_the_job_that_runs_this_week_s_packages_holds_no_token_that_can_write():
    assert PINS["permissions"] == {"contents": "read"}
    # What every job is given, the first included: no secret among it
    assert "secrets." not in str(PINS["env"])
    assert "permissions" not in PINS["jobs"]["choose"]
    (checkout,) = [s for s in _steps("choose") if "actions/checkout" in s.get("uses", "")]
    assert checkout["with"]["persist-credentials"] is False
    assert "secrets." not in str(PINS["jobs"]["choose"])


def test_the_job_that_can_write_runs_nothing_from_those_packages():
    propose = PINS["jobs"]["propose"]

    assert propose["needs"] == "choose"
    assert propose["permissions"] == {"contents": "write", "pull-requests": "write"}
    # No line of it starts an interpreter or an installer (its words name one, in an echo)
    assert not re.findall(r"^\s*(?:python\S*|pip\S*|npm|node|npx)\s", _commands("propose"), re.M)
    assert not [s for s in _steps("propose") if "setup-" in s.get("uses", "")]
    # It takes the three files by name, whatever else the first job left beside them
    files = PINS["env"]["FILES"].split()
    assert files == [
        "backend/constraints.txt",
        "frontend/src/generated/openapi.json",
        "frontend/src/generated/api.ts",
    ]
    assert "for file in $FILES" in _commands("propose")


def test_what_the_first_job_made_is_read_before_it_is_proposed():
    """The first job ran that week's packages, so the second takes nothing on its word."""
    commands = _commands("propose")
    (check,) = re.findall(r"grep -n -v -E '(.+)' backend/constraints\.txt", commands)

    # Every line of the file as it is committed is a comment or a pin...
    lines = (ROOT / "backend" / "constraints.txt").read_text().splitlines()
    assert all(re.fullmatch(check, line) for line in lines)
    # ...and a line that installs from somewhere else is not
    for line in (
        "--extra-index-url https://example.com/simple",
        "-r other.txt",
        "fastapi @ https://example.com/fastapi.whl",
        "fastapi>=0.1",
        "FastAPI==0.1",
    ):
        assert not re.fullmatch(check, line), line
    # The pull request lists its changes from the diff, not from a file the first job wrote
    assert "git diff -U0 -- backend/constraints.txt" in commands
    assert "pins/changes.txt" not in commands + _commands("choose")


def test_it_proposes_only_from_main_and_leaves_somebody_else_s_commit_alone():
    propose = PINS["jobs"]["propose"]

    assert "github.ref == 'refs/heads/main'" in propose["if"]
    commands = _commands("propose")
    # The branch is rewritten only while its last commit is the workflow's own
    assert '"$(git log -1 --format=%an FETCH_HEAD)" != "github-actions[bot]"' in commands
    assert commands.index("git log -1 --format=%an FETCH_HEAD") < commands.index("git push --force")
    assert 'git config user.name "github-actions[bot]"' in commands


def test_a_new_python_or_node_line_is_not_proposed_for_the_image():
    (docker,) = [entry for entry in UPDATES if entry["package-ecosystem"] == "docker"]
    rules = {rule["dependency-name"]: rule["update-types"] for rule in docker["ignore"]}

    assert "version-update:semver-minor" in rules["python"]
    assert "version-update:semver-major" in rules["python"]
    assert "version-update:semver-major" in rules["node"]
