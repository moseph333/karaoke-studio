"""Writes backend/constraints.txt: the exact version of every Python package, chosen together.

The requirements files say what the studio needs ("fastapi>=0.110"); the constraints file says
which release of each, and of everything they bring, an install gets. Its lines depend on each
other (pydantic names the one pydantic-core it works with, sympy the mpmath it accepts), so a
line cannot be raised by itself: this asks pip to resolve both requirements files as one
install, without installing anything, and writes down what pip chose. A version that does not
fit the rest is therefore never written::

    python -m backend.tools.pin_packages                    # the versions as they are; lines
                                                            # added and dropped for what the
                                                            # requirements files bring now
    python -m backend.tools.pin_packages --upgrade          # the newest of everything that fits
                                                            # (a package in HELD stays)
    python -m backend.tools.pin_packages --upgrade fastapi  # the newest of these, the rest kept
    python -m backend.tools.pin_packages --check            # write nothing; exit 1 if it would

Run it after changing a requirements file. .github/workflows/pins.yml runs it with --upgrade
once a week and proposes the result as a pull request.

What pip chooses depends on the Python and the computer asking, so it runs only where the
studio is built: the Python line CI and the image use, on 64-bit Linux. It needs the network
(PyPI and PyTorch's index) and nothing from the app.
"""

import argparse
import json
import platform
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONSTRAINTS = ROOT / "backend" / "constraints.txt"
REQUIREMENT_FILES = ("backend/requirements.txt", "backend/requirements-ml.txt")
# Beside PyPI, never alone: it holds torch's CPU build and only some of what torch needs
TORCH_INDEX = "https://download.pytorch.org/whl/cpu"
# The Python line of CI, the image and the cloud image (tests/tools/test_pin_packages.py)
PYTHON = (3, 12)
# What PyTorch's index holds a CPU build of, each marked "+cpu" there and nowhere else
FROM_TORCH_INDEX = frozenset({"torch", "torchaudio", "torchvision"})
# Never pinned: yt-dlp keeps up with YouTube, and the two that come with a yt-dlp release
ALWAYS_NEWEST = frozenset({"yt-dlp", "yt-dlp-ejs", "deno"})
# The installer's own, which no install of the studio asks for by name. setuptools is not
# one of them: torch names it, so it is installed with the rest and pinned like the rest
INSTALLERS = frozenset({"pip", "wheel"})
# Packages --upgrade may not raise, each at the version it is held to. torch 2.16.0 made
# local Fast separation (Demucs htdemucs) about 14 times slower on an Intel Xeon without
# AVX2: 2.3 s of audio a minute, against 32.1 s a minute on 2.15.0, with the same song,
# hardware and load. 2.16 bundles MKL 2026.2 and oneDNN 3.14.1, where 2.15 has 2024.2 and
# 3.13.3, and NNPACK is not listed. Take the hold out only after measuring Fast on that
# kind of processor again.
HELD = {"torch": "2.15.0"}


class CannotResolve(Exception):
    """pip found no set of versions that fits; the message is pip's own."""


def why(stdout: str, stderr: str) -> str:
    """What pip said went wrong, with the versions it names as being in each other's way.

    pip writes its errors to stderr and the explanation ("pydantic 2.14.3 depends on
    pydantic-core==2.50.4; the user requested (constraint) pydantic-core==2.50.5") to stdout,
    as ordinary output, which its quiet switch drops. That explanation is the part that says
    which package to name after --upgrade.
    """
    start = stdout.find("The conflict is caused by:")
    cause = stdout[start:].split("To fix this you could try")[0].strip() if start != -1 else ""
    return "\n".join(part for part in (stderr.strip(), cause) if part) or "pip failed"


def canonical(name: str) -> str:
    """A package's name as the file writes it: "Typing_Extensions" is "typing-extensions"."""
    return re.sub(r"[-_.]+", "-", name).lower()


def read(text: str) -> tuple[str, dict[str, str]]:
    """The file's opening comment, kept as it is, and its pins."""
    lines = text.splitlines(keepends=True)
    first = next(
        (i for i, line in enumerate(lines) if line.strip() and not line.startswith("#")),
        len(lines),
    )
    pins = {}
    for line in lines[first:]:
        pin = line.split("#", 1)[0].strip()
        if pin:
            name, _, version = pin.partition("==")
            pins[canonical(name)] = version
    return "".join(lines[:first]), pins


def chosen(report: dict) -> dict[str, str]:
    """What pip would install, as pins: no yt-dlp, no installer, no build tag.

    torch comes from PyTorch's index as "2.15.0+cpu"; written as "2.15.0" the pin holds for
    the CPU build and for a CUDA one from another TORCH_INDEX_URL alike.
    """
    pins = {}
    for item in report["install"]:
        name = canonical(item["metadata"]["name"])
        version, _, build = item["metadata"]["version"].partition("+")
        if name in FROM_TORCH_INDEX and build != "cpu":
            # pip takes an index that does not answer for one that lacks the package, and
            # goes on with PyPI, whose torch is the CUDA build and brings 6 GB with it
            raise CannotResolve(
                f"{name} {item['metadata']['version']} did not come from PyTorch's index "
                f"({TORCH_INDEX}), which may not have answered. Nothing was written: run it again."
            )
        if name not in ALWAYS_NEWEST | INSTALLERS:
            pins[name] = version
    return pins


def render(header: str, pins: dict[str, str]) -> str:
    return header + "".join(f"{name}=={pins[name]}\n" for name in sorted(pins))


def changes(old: dict[str, str], new: dict[str, str]) -> list[str]:
    """One line for every package whose pin moved, came or went."""
    lines = []
    for name in sorted(old.keys() | new.keys()):
        before, after = old.get(name), new.get(name)
        if before == after:
            continue
        if before is None:
            lines.append(f"{name} {after} (new)")
        elif after is None:
            lines.append(f"{name} {before} (no longer needed)")
        else:
            lines.append(f"{name} {before} -> {after}")
    return lines


def run_pip(constraints: Path | None) -> dict:
    """pip's report of the one install both requirements files make, held to `constraints`."""
    with tempfile.TemporaryDirectory() as folder:
        report = Path(folder) / "report.json"
        command = [
            sys.executable,
            "-m",
            "pip",
            "install",
            "--dry-run",
            "--ignore-installed",
            "--disable-pip-version-check",
            "--report",
            str(report),
            "--extra-index-url",
            TORCH_INDEX,
        ]
        if constraints is not None:
            command += ["-c", str(constraints)]
        for file in REQUIREMENT_FILES:
            command += ["-r", str(ROOT / file)]
        done = subprocess.run(command, capture_output=True, text=True, check=False)
        if done.returncode != 0 or not report.is_file():
            raise CannotResolve(why(done.stdout, done.stderr))
        return json.loads(report.read_text(encoding="utf-8"))


def kept_for(pins: dict[str, str], upgrade: list[str] | None) -> dict[str, str]:
    """The pins pip is held to: every HELD package, and the rest that `upgrade` does not name."""
    if upgrade is not None and not upgrade:
        kept: dict[str, str] = {}
    else:
        free = {canonical(name) for name in upgrade or ()}
        kept = {n: v for n, v in pins.items() if n not in free}
    kept.update(HELD)
    return kept


def resolve(pins: dict[str, str], upgrade: list[str] | None) -> dict[str, str]:
    """The pins pip chooses: held to `pins`, but for the packages in `upgrade` (all, if empty).

    A package in HELD is never let go, even when `upgrade` names every other package.
    """
    kept = kept_for(pins, upgrade)
    if not kept:
        new = chosen(run_pip(None))
    else:
        with tempfile.TemporaryDirectory() as folder:
            held = Path(folder) / "constraints.txt"
            held.write_text(render("", kept))
            new = chosen(run_pip(held))
    for name, version in HELD.items():
        if name in new and new[name] != version:
            raise CannotResolve(f"{name} is held at {version}, and pip chose {new[name]}")
    return new


def wrong_place() -> str | None:
    """Why this computer's answer would not be the build's, or None where it would."""
    if sys.version_info[:2] != PYTHON:
        return (
            f"This is Python {sys.version_info[0]}.{sys.version_info[1]}; the studio is built "
            f"with {PYTHON[0]}.{PYTHON[1]}, and pip chooses versions for the Python that asks."
        )
    if sys.platform != "linux" or platform.machine() not in {"x86_64", "AMD64"}:
        return "The studio is built on 64-bit Linux, and pip chooses versions for this computer."
    return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--upgrade",
        nargs="*",
        metavar="PACKAGE",
        help=(
            "Take the newest of these packages "
            "(of every package that is not held, when none is named)"
        ),
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Write nothing; exit 1 if the file would change",
    )
    parser.add_argument("--file", type=Path, default=CONSTRAINTS, help=argparse.SUPPRESS)
    args = parser.parse_args(argv)

    refusal = wrong_place()
    if refusal:
        print(refusal, file=sys.stderr)
        return 2

    text = args.file.read_text(encoding="utf-8")
    header, old = read(text)
    for name in map(canonical, args.upgrade or ()):
        # A misspelt name would hold every pin and say there is nothing to change
        if name in ALWAYS_NEWEST:
            print(f"{name} is never pinned: every install takes the newest.", file=sys.stderr)
            return 2
        if name in HELD:
            print(
                f"{name} is held at {HELD[name]}: --upgrade cannot raise it.",
                file=sys.stderr,
            )
            return 2
        if name not in old:
            print(f"{name} has no line in {args.file.name}: nothing to upgrade.", file=sys.stderr)
            return 2
    try:
        new = resolve(old, args.upgrade)
    except CannotResolve as error:
        print(f"pip found no versions that fit together:\n{error}", file=sys.stderr)
        if args.upgrade is None or args.upgrade:
            print(
                "A package that is held can be let go by naming it too: "
                "--upgrade <package> <the one in its way>.",
                file=sys.stderr,
            )
        return 2

    for line in changes(old, new):
        print(line)
    for name in map(canonical, args.upgrade or ()):
        if name in new and new[name] == old.get(name):
            # pydantic alone cannot move while pydantic-core is held: name both
            print(f"{name} stays at {new[name]}: the newest that fits the pins that were kept.")
    written = render(header, new)
    if written == text:
        print("Nothing to change.")
        return 0
    if args.check:
        return 1
    args.file.write_text(written, encoding="utf-8")
    print(f"Wrote {len(new)} pins.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
