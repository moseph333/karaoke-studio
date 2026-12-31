"""Keeps the cloud app's version, backend/assets/cloud_app.json, in step with what the
cloud app is made of.

    python -m backend.tools.cloud_app           # after changing a file the cloud app holds
    python -m backend.tools.cloud_app --check   # exit 1 when the file is stale; writes nothing

The cloud workers (gpu/modal_app.py) are deployed by hand, and nothing said whether the
deployment still matched the server: a server updated with a new worker went on calling the
old one on Modal, which fails in ways that look like something else (a render refused for a
font, a vocal split with the wrong parts).

So the app has a version, a number in backend/assets/cloud_app.json. ``modal deploy`` reads
it and builds it into every image, each deployed function returns it with its result, and
the server compares it with the number in its own copy of the file
(``services/cloud_app.py``).

The number goes up when what the app is made of changes. That is INPUTS: the app's own
file, the workers it runs, the packages its GPU image installs (including the pins in
backend/constraints.txt) and the fonts its render image holds. The file also keeps a digest of them; this tool works the digest out again and,
when it differs, writes it with the next number. ``tests/tools/test_cloud_app_version.py``
fails while the file is stale, so a change to an input cannot be merged without its number,
and the number in turn tells the owner that ``modal deploy gpu/modal_app.py`` is due.

The workers import little of the backend (``services/separation_presets``, and through it
``server_settings``); those are left out, since they change for reasons the cloud never
sees. A change there that the cloud must have is a reason to raise the number by hand:
``--bump`` does, whatever the digest says.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VERSION_FILE = ROOT / "backend" / "assets" / "cloud_app.json"
# What the deployed app is made of, as paths and patterns from the repository's root
INPUTS = (
    "gpu/modal_app.py",
    "backend/workers/*.py",
    "backend/requirements-ml.txt",
    "backend/requirements-stem-fission.txt",
    "backend/constraints.txt",
    "backend/assets/fonts/*",
)


def input_files(root: Path = ROOT) -> list[Path]:
    files = {path for pattern in INPUTS for path in root.glob(pattern) if path.is_file()}
    return sorted(files, key=lambda path: path.relative_to(root).as_posix())


def digest(root: Path = ROOT) -> str:
    """A digest of every input's name and contents. Line endings are not part of it, so a
    checkout on Windows gives the same answer."""
    total = hashlib.sha256()
    for path in input_files(root):
        data = path.read_bytes()
        if path.suffix in (".py", ".txt"):
            data = data.replace(b"\r\n", b"\n")
        total.update(path.relative_to(root).as_posix().encode())
        total.update(b"\0")
        total.update(hashlib.sha256(data).digest())
    return total.hexdigest()[:16]


def read(path: Path = VERSION_FILE) -> dict:
    try:
        kept = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return kept if isinstance(kept, dict) else {}


def version_of(kept: dict) -> int:
    value = kept.get("version")
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else 0


def is_current(root: Path = ROOT, path: Path = VERSION_FILE) -> bool:
    kept = read(path)
    return version_of(kept) > 0 and kept.get("digest") == digest(root)


def update(root: Path = ROOT, path: Path = VERSION_FILE, *, bump: bool = False) -> tuple[int, bool]:
    """Writes the file when the inputs changed (or ``bump``). Returns the version and
    whether it went up."""
    kept = read(path)
    now = digest(root)
    version = version_of(kept)
    if version and kept.get("digest") == now and not bump:
        return version, False
    version += 1
    path.write_text(
        json.dumps({"version": version, "digest": now}, indent=2) + "\n", encoding="utf-8"
    )
    return version, True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Keep the cloud app's version current.")
    parser.add_argument("--check", action="store_true", help="only say whether it is current")
    parser.add_argument(
        "--bump", action="store_true", help="raise the version though no input changed"
    )
    args = parser.parse_args(argv)
    if args.check:
        if is_current():
            print(f"The cloud app's version is current ({version_of(read())}).")
            return 0
        print(
            "backend/assets/cloud_app.json is stale: a file the cloud app holds changed. "
            "Run python -m backend.tools.cloud_app"
        )
        return 1
    version, raised = update(bump=args.bump)
    if raised:
        print(
            f"The cloud app is now version {version}. After this is merged, deploy it: "
            "modal deploy gpu/modal_app.py"
        )
    else:
        print(f"Nothing the cloud app holds changed; it stays version {version}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
