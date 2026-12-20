"""scripts/update_when_idle.sh looks at the free disk space before it builds: with too little
it removes Docker's unused build cache, and with still too little it leaves the build for a
later run and tells the owner, instead of filling the disk under the running server."""

import pytest

from backend.tests.helpers.updater_install import NEEDS_BASH_AND_GIT, FakeAlerts, Install

pytestmark = NEEDS_BASH_AND_GIT

BUILT = ["build marker=absent", "up -d marker=present"]


@pytest.fixture
def install(tmp_path):
    return Install(tmp_path)


def _pruned(install) -> list[str]:
    return [call for call in install.docker_calls() if "prune" in call]


def test_with_room_to_spare_it_builds_and_removes_nothing(install):
    install.push_new_commit()
    disk = install.with_disk(free_mb=15000)

    res = install.run(**disk)

    assert res.returncode == 0, res.stderr
    assert install.compose_calls() == BUILT
    assert _pruned(install) == []


def test_with_too_little_room_it_removes_unused_build_cache_and_then_builds(install):
    install.push_new_commit()
    disk = install.with_disk(free_mb=3000, after_prune=9000)

    res = install.run(**disk)

    assert res.returncode == 0, res.stderr
    assert "3000 MB free, and a build wants 6144 MB" in res.stdout
    assert "9000 MB free now; building" in res.stdout
    assert _pruned(install) == ["builder prune --force", "image prune --force"]
    assert install.compose_calls() == BUILT


def test_it_removes_all_build_cache_only_when_the_unused_cache_was_not_enough(install):
    install.push_new_commit()
    disk = install.with_disk(free_mb=3000, after_prune=4000, after_all=8000)

    res = install.run(**disk)

    assert res.returncode == 0, res.stderr
    assert _pruned(install) == [
        "builder prune --force",
        "image prune --force",
        "builder prune --all --force",
    ]
    assert install.compose_calls() == BUILT


def test_with_still_too_little_room_it_does_not_build_and_tells_the_owner_once(install):
    sha = install.push_new_commit()
    disk = install.with_disk(free_mb=3000, after_prune=3500, after_all=4000)

    with FakeAlerts() as alerts:
        first = install.run(ALERT_WEBHOOK_URL=alerts.url, **disk)
        second = install.run(ALERT_WEBHOOK_URL=alerts.url, **disk)

    assert first.returncode == 1 and second.returncode == 1
    assert "4000 MB free is too little to build" in first.stdout
    # Nothing was built, paused or restarted, and the commit is not marked as failed
    assert install.compose_calls() == []
    assert not (install.data / ".update_draining").exists()
    assert not (install.data / ".update_failed").exists()
    assert len(alerts.texts()) == 1
    assert alerts.texts()[0].startswith(
        "Karaoke Studio: The disk has 4000 MB free, too little to build an update (6144 MB"
    )
    # The next call with room goes ahead with the same commit
    disk = install.with_disk(free_mb=20000)
    third = install.run(**disk)
    assert third.returncode == 0, third.stderr
    assert (install.data / ".update_deployed").read_text().strip() == sha


def test_the_owner_is_told_again_after_there_was_room_in_between(install):
    install.push_new_commit("v2")
    low = install.with_disk(free_mb=3000)

    with FakeAlerts() as alerts:
        install.run(ALERT_WEBHOOK_URL=alerts.url, **low)
        install.run(ALERT_WEBHOOK_URL=alerts.url, **install.with_disk(free_mb=20000))
        install.push_new_commit("v3")
        install.run(ALERT_WEBHOOK_URL=alerts.url, **install.with_disk(free_mb=3000))

    assert len(alerts.texts()) == 2


def test_the_level_is_a_setting_and_zero_never_looks(install):
    install.push_new_commit()
    disk = install.with_disk(free_mb=100)

    res = install.run(**{**disk, "UPDATE_BUILD_MIN_FREE_MB": "0"})

    assert res.returncode == 0, res.stderr
    assert install.compose_calls() == BUILT
    assert not (install.docker_state / "df.log").exists()

    install.push_new_commit("v3")
    res = install.run(**{**disk, "UPDATE_BUILD_MIN_FREE_MB": "50"})

    assert res.returncode == 0, res.stderr
    assert _pruned(install) == []


def test_a_disk_that_cannot_be_read_does_not_hold_the_build_back(install):
    install.push_new_commit()

    res = install.run(UPDATE_DF_CMD="false", UPDATE_BUILD_MIN_FREE_MB="6144")

    assert res.returncode == 0, res.stderr
    assert "Could not read the free disk space" in res.stdout
    assert install.compose_calls() == BUILT


def test_a_run_with_nothing_to_build_never_looks_at_the_disk(install):
    disk = install.with_disk(free_mb=100)

    res = install.run(**disk)

    assert res.returncode == 0, res.stderr
    assert "nothing to update" in res.stdout
    assert not (install.docker_state / "df.log").exists()
