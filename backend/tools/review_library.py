"""Run the review a new song gets over songs already in the library, and say what it changes.

    python -m backend.tools.review_library                    # every ready song; changes nothing
    python -m backend.tools.review_library --project ID       # one song (repeatable)
    python -m backend.tools.review_library --add-lines        # also add lines the lyrics leave out
    python -m backend.tools.review_library --apply            # keep the result
    python -m backend.tools.review_library --json out.json

A new song is reviewed right after it is timed (backend.services.sync_review): weak lines are
looked for again, lines heard somewhere else are moved there, sung parts the lyrics leave out
are added. This runs the same review over the library's songs as they are now and prints each
song's figures before and after: lines under the low-confidence mark, mean confidence, seconds
of singing with no line, how well the lyrics match what was heard sung (only for songs the
cloud GPU listened to; "?" marks lyrics in doubt), how many lines moved and how many were
added. It is the way to see what the review does to real songs before trusting its defaults,
and to bring older songs up to what a new one gets.

Only songs the neural aligner timed are reviewed (the others are listed with the reason).
Lines timed by hand are never moved. Without --add-lines nothing is added, so a line somebody
deleted stays deleted. Without --apply nothing is saved, and the tool is safe beside a running
server. --apply writes projects.json, which a running server would overwrite from its memory:
stop the server first (Docker: `docker compose run --rm karaoke-studio python -m
backend.tools.review_library --apply` with the service stopped).
"""

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any

COLUMNS = ("low", "mean", "uncovered_seconds", "match")


def figures(
    report: dict[str, Any], lines: list[dict[str, Any]], check: dict[str, Any] | None
) -> dict[str, Any]:
    """What the review is judged by, for a song's lines as they are. ``check`` is how they
    match what was heard sung (lyric_choice.heard_check), None for a song nobody heard."""
    from backend.services.sync_review import recounted

    now = recounted(report, lines)
    return {
        "lines": len(lines),
        "low": now["low_confidence_lines"],
        "mean": now["mean_confidence"],
        "uncovered_seconds": round(sum(u["end"] - u["start"] for u in now["uncovered_vocals"]), 1),
        "match": check["match"] if check else None,
        "doubt": bool(check and check.get("doubt")),
    }


def skip_reason(proj: dict[str, Any]) -> str | None:
    """Why a song cannot be reviewed, or None."""
    from backend.background_jobs import SYNC_JOB, conflict_reason

    if proj.get("status") != "ready":
        return "not ready"
    if not proj.get("lines"):
        return "no lyrics"
    vocals = proj.get("vocals_path")
    if not vocals or not os.path.isfile(vocals):
        return "no vocal stem"
    report = proj.get("sync_report")
    if not isinstance(report, dict) or report.get("engine") != "ctc":
        return "not timed by the neural aligner"
    return conflict_reason(proj, SYNC_JOB)


def _moved(line: dict[str, Any], before: list[dict[str, Any]]) -> bool:
    """Whether a reviewed line is one of the song's lines with another timing."""
    return not line.get("added") and line not in before


def review_song(proj: dict[str, Any], add_lines: bool) -> dict[str, Any]:
    """One song's figures before and after the review, with the reviewed lines and report."""
    from backend.services.lyric_choice import heard_check
    from backend.services.sync_review import recounted, review

    lines = [dict(line) for line in proj["lines"] if isinstance(line, dict)]
    # The stored report describes the lines as they were timed; they may have been edited since
    report = recounted(proj["sync_report"], lines)
    before = figures(report, lines, heard_check(proj["vocals_path"], lines))
    new_lines, new_report = review(proj["vocals_path"], lines, report, add_lines=add_lines)
    return {
        "id": proj.get("id"),
        "title": proj.get("title") or "",
        "before": before,
        "after": figures(new_report, new_lines, new_report.get("lyrics_check")),
        "retimed": sum(1 for line in new_lines if _moved(line, lines)),
        "added": len(new_lines) - len(lines),
        "lines": new_lines,
        "report": new_report,
        "changed": new_lines != lines,
    }


def keep(project_id: str, lines: list[dict[str, Any]], report: dict[str, Any]) -> bool:
    """Stores a reviewed song. False when the song went or changed while it was reviewed."""
    from backend.project_store import PROJECTS_LOCK, find_project, save_projects
    from backend.realignment import store_aligned_lines

    with PROJECTS_LOCK:
        proj = find_project(project_id)
        if proj is None or skip_reason(proj):
            return False
        store_aligned_lines(proj, lines)
        proj["sync_report"] = report
        return save_projects()


def _cell(figures_now: dict[str, Any], column: str) -> str:
    value = figures_now[column]
    if column != "match":
        return str(value)
    return "-" if value is None else f"{value}{'?' if figures_now['doubt'] else ''}"


def _row(result: dict[str, Any]) -> str:
    cells = [f"{str(result['id'])[:24]:24}", f"{result['title'][:28]:28}"]
    for column in COLUMNS:
        before, after = (_cell(result[when], column) for when in ("before", "after"))
        cells.append(f"{before:>6} -> {after:<6}")
    cells.append(f"{result['retimed']:>7}")
    cells.append(f"{result['added']:>5}")
    return "  ".join(cells)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Review the library's songs as a new song is.")
    parser.add_argument("--project", action="append", default=[], help="A song's id (repeatable)")
    parser.add_argument("--add-lines", action="store_true", help="Also add lines left out")
    parser.add_argument("--apply", action="store_true", help="Keep the result (server stopped)")
    parser.add_argument("--json", type=Path, help="Also write the figures here")
    args = parser.parse_args(argv)

    from backend.project_store import projects

    wanted = args.project or list(projects)
    unknown = [pid for pid in wanted if pid not in projects]
    if unknown:
        print(f"No such song: {', '.join(unknown)}", file=sys.stderr)
        return 2

    header = [f"{'id':24}", f"{'title':28}"]
    names = ("low lines", "mean confidence", "uncovered s", "match heard")
    header += [f"{name:^16}" for name in names]
    header += ["retimed", "added"]
    print("  ".join(header))
    results, skipped, kept = [], [], 0
    for pid in wanted:
        proj = projects[pid]
        reason = skip_reason(proj)
        if reason:
            skipped.append({"id": pid, "reason": reason})
            continue
        result = review_song(proj, args.add_lines)
        print(_row(result))
        if args.apply and result["changed"] and keep(pid, result["lines"], result["report"]):
            kept += 1
        results.append({k: v for k, v in result.items() if k not in ("lines", "report")})

    changed = sum(1 for r in results if r["changed"])
    print(
        f"\n{len(results)} reviewed, {changed} would change"
        if not args.apply
        else f"\n{len(results)} reviewed, {kept} changed and saved"
    )
    for item in skipped:
        print(f"skipped {item['id']}: {item['reason']}")
    if args.json:
        args.json.write_text(
            json.dumps({"reviewed": results, "skipped": skipped}, indent=2), encoding="utf-8"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
