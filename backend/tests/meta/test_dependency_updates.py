"""Newer versions are proposed by themselves, once a week, a few pull requests at a time.

Nothing looked for them before: the frontend's packages, the Actions and the base images
stayed where they were until somebody thought of it, and the Python ones moved on their own
with every build. .github/dependabot.yml asks for them weekly and grouped, for every place
the repository installs something from.
"""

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


def test_updates_come_grouped_and_never_one_pull_request_a_package():
    for entry in UPDATES:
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
    # A range in a requirements file stays a range while the new release fits it
    assert pip["versioning-strategy"] == "increase-if-necessary"


def test_a_new_python_or_node_line_is_not_proposed_for_the_image():
    (docker,) = [entry for entry in UPDATES if entry["package-ecosystem"] == "docker"]
    rules = {rule["dependency-name"]: rule["update-types"] for rule in docker["ignore"]}

    assert "version-update:semver-minor" in rules["python"]
    assert "version-update:semver-major" in rules["python"]
    assert "version-update:semver-major" in rules["node"]
