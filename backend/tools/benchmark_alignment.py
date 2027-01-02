"""Compare lyric timing on three vocal stems of the same song.

    python -m backend.tools.benchmark_alignment --project SONG_ID --out /tmp/align-bench
    python -m backend.tools.benchmark_alignment --mix song.wav --lyrics lyrics.lrc --out DIR
    python -m backend.tools.benchmark_alignment --mix song.wav --lyrics lyrics.txt \\
        --dereverb stem-fission --json /tmp/align.json

A listening test found Balanced (Mel-Band RoFormer) the cleaner instrumental and Stem
Fission Small the cleaner vocal. This tool keeps that question measurable: it separates
the mix twice, optionally dries the Stem Fission vocal, then runs the same transcript and
alignment steps on each vocal.

    A  balanced                 Mel-Band RoFormer vocal (today's Balanced)
    B  stem-fission             Stem Fission v1-Small vocal
    C  stem-fission-dereverb    B after a de-reverb pass (the instrumental is never dried)

--dereverb picks the de-reverb model: stem-fission (dereverb-v1-Large, the default),
roformer (anvuew Mel-Band through audio-separator) or both (C twice). Heavy steps run on
Modal when SEPARATION_REMOTE=modal, as a song's intake does, and locally only when Modal
is off. A cloud failure is reported; it does not fall back to Fast or to this CPU.

Each variant reports the aligner's mean confidence and how many lines sit under the
studio's "Needs review" mark, how well the lyrics match what was heard sung, and the
seconds each step took. The dry and wet vocals are saved under --out for ear checks.
Nothing is written to the library.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from backend.services.lyrics import LyricsService
from backend.services.separation_presets import (
    SeparationPlan,
    balanced_model,
    downloads_allowed,
    model_dir,
    remote_backend,
    remote_queue_seconds,
    separation_stall_seconds,
    separation_timeout_seconds,
    stem_fission_model_dir,
    stem_fission_quality,
)
from backend.workers.dereverb_worker import ENGINES as DEREVERB_ENGINES

VARIANT_A = "balanced"
VARIANT_B = "stem-fission"
VARIANT_C = "stem-fission-dereverb"


def load_lyrics(path: Path) -> list[dict[str, Any]]:
    """Lines to time: an LRC, a JSON list of lines, or plain text (one line a row)."""
    text = path.read_text(encoding="utf-8")
    suffix = path.suffix.lower()
    if suffix == ".json":
        data = json.loads(text)
        lines = data.get("lines", data) if isinstance(data, dict) else data
        usable = [x for x in lines if isinstance(x, dict) and (x.get("text") or x.get("words"))]
    elif suffix == ".lrc" or "[" in text[:80]:
        usable = LyricsService.parse_lrc(text)
    else:
        usable = LyricsService().process_custom_lyrics(text).get("lines") or []
    if not usable:
        raise SystemExit(f"{path} has no lyric lines to time")
    return aligner_input(usable)


def aligner_input(lines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The same lyric text, with line timing when the source had it, and no word timing."""
    prepared = []
    for i, line in enumerate(lines):
        words = line.get("words") or []
        text = str(line.get("text") or " ".join(str(w.get("word", "")) for w in words)).strip()
        if not text:
            continue
        item: dict[str, Any] = {"id": i, "text": text}
        start = float(line.get("start_time") or 0.0)
        end = float(line.get("end_time") or start)
        item["start_time"] = start
        item["end_time"] = end
        prepared.append(item)
    if not prepared:
        raise SystemExit("no lyric lines to time")
    return prepared


def load_project(project_id: str) -> tuple[Path, list[dict[str, Any]], str]:
    """The mix, the lines to re-time, and a title, from a library song."""
    from backend.config import DOWNLOADS_DIR
    from backend.project_store import projects

    proj = projects.get(project_id)
    if proj is None:
        raise SystemExit(f"No such song: {project_id}")
    audio = Path(str(proj.get("audio_path") or ""))
    if not audio.is_file():
        audio = DOWNLOADS_DIR / f"{project_id}.wav"
    if not audio.is_file():
        raise SystemExit(f"{project_id} has no mix on disk to separate")
    lines = proj.get("lines") or []
    if not lines:
        raise SystemExit(f"{project_id} has no lyrics to time")
    title = str(proj.get("title") or project_id)
    return audio, aligner_input(lines), title


def _plan_balanced() -> SeparationPlan:
    return SeparationPlan(
        preset="balanced",
        engine="roformer",
        models=(balanced_model(),),
        params={"overlap": 2},
        label="Balanced · Mel-Band RoFormer",
    )


def _plan_stem_fission() -> SeparationPlan:
    return SeparationPlan(
        preset="balanced",
        engine="stem_fission",
        models=("v1-Small",),
        params={"quality": stem_fission_quality("v1-Small")},
        label="Balanced · Stem Fission Small",
    )


def _on_modal() -> bool:
    return bool(remote_backend())


def _run_worker(cmd: list[str], label: str) -> None:
    done = subprocess.run(
        cmd,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if done.returncode != 0:
        tail = "\n".join(done.stderr.strip().splitlines()[-8:])
        raise RuntimeError(f"{label} failed (exit {done.returncode}): {tail}")


def separate_local(plan: SeparationPlan, mix: Path, out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    allow = "1" if downloads_allowed() else "0"
    if plan.engine == "stem_fission":
        cmd = [
            sys.executable,
            "-u",
            "-m",
            "backend.workers.stem_fission_worker",
            "--audio",
            str(mix),
            "--out",
            str(out_dir),
            "--model",
            plan.models[0],
            "--model-dir",
            str(stem_fission_model_dir()),
            "--allow-download",
            allow,
        ]
        quality = str(plan.params.get("quality") or "")
        if quality:
            cmd += ["--quality", quality]
        _run_worker(cmd, plan.label)
        return
    cmd = [
        sys.executable,
        "-u",
        "-m",
        "backend.workers.roformer_worker",
        "--audio",
        str(mix),
        "--out",
        str(out_dir),
        "--models",
        *plan.models,
        "--overlap",
        str(int(plan.params.get("overlap", 2))),
        "--model-dir",
        str(model_dir()),
        "--allow-download",
        allow,
    ]
    _run_worker(cmd, plan.label)


def separate_vocals(plan: SeparationPlan, mix: Path, out_dir: Path) -> dict[str, Any]:
    """Write out_dir/vocals.wav. On Modal, also keep the emission and transcript."""
    started = time.monotonic()
    if _on_modal():
        from backend.services.remote_separation import run_remote

        lines: list[str] = []
        outcome = run_remote(
            plan,
            mix,
            out_dir,
            lines.append,
            None,
            timeout_s=separation_timeout_seconds(),
            stall_s=separation_stall_seconds(),
            queue_s=remote_queue_seconds(),
        )
        if outcome.returncode != 0 or not (out_dir / "vocals.wav").is_file():
            reason = outcome.reason or f"exit {outcome.returncode}"
            raise RuntimeError(f"{plan.label} on the cloud GPU failed ({reason})")
    else:
        separate_local(plan, mix, out_dir)
        if not (out_dir / "vocals.wav").is_file():
            raise RuntimeError(f"{plan.label} wrote no vocals.wav")
    return {"seconds": round(time.monotonic() - started, 2), "where": _where()}


def dereverb_local(vocals: Path, out_dir: Path, engine: str) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    weights = stem_fission_model_dir() if engine == "stem-fission" else model_dir()
    cmd = [
        sys.executable,
        "-u",
        "-m",
        "backend.workers.dereverb_worker",
        "--audio",
        str(vocals),
        "--out",
        str(out_dir),
        "--engine",
        engine,
        "--model-dir",
        str(weights),
        "--allow-download",
        "1" if downloads_allowed() else "0",
    ]
    _run_worker(cmd, f"de-reverb ({engine})")


def dereverb_vocals(vocals: Path, out_dir: Path, engine: str) -> dict[str, Any]:
    started = time.monotonic()
    if _on_modal():
        from backend.services.remote_dereverb import run_remote
        from backend.services.remote_separation import RemoteUnavailable

        try:
            outcome = run_remote(
                vocals,
                out_dir,
                engine,
                lambda _line: None,
                None,
                timeout_s=separation_timeout_seconds(),
                stall_s=separation_stall_seconds(),
                queue_s=remote_queue_seconds(),
            )
        except RemoteUnavailable as exc:
            raise RuntimeError(f"de-reverb on the cloud GPU failed ({exc})") from exc
        if outcome.returncode != 0 or not (out_dir / "vocals.wav").is_file():
            reason = outcome.reason or f"exit {outcome.returncode}"
            raise RuntimeError(f"de-reverb ({engine}) on the cloud GPU failed ({reason})")
    else:
        dereverb_local(vocals, out_dir, engine)
        if not (out_dir / "vocals.wav").is_file():
            raise RuntimeError(f"de-reverb ({engine}) wrote no vocals.wav")
    return {"seconds": round(time.monotonic() - started, 2), "where": _where()}


def _where() -> str:
    return "modal" if _on_modal() else "local"


def hear_vocals(vocals: Path) -> dict[str, Any]:
    """A transcript of these vocals, from the cache, the cloud, or this CPU."""
    from backend.services import transcript_cache
    from backend.services.local_listening import chosen_model, listen

    started = time.monotonic()
    cached = transcript_cache.load(vocals)
    if cached is not None:
        return {
            "seconds": round(time.monotonic() - started, 2),
            "where": "cache",
            "words": _heard_words(cached),
        }
    if _on_modal():
        _listen_modal(vocals)
    else:
        heard = listen(str(vocals), chosen_model())
        if heard is not None:
            transcript_cache.store(vocals.read_bytes(), heard)
    cached = transcript_cache.load(vocals)
    return {
        "seconds": round(time.monotonic() - started, 2),
        "where": _where() if cached is not None else "none",
        "words": _heard_words(cached) if cached else 0,
        "missing": cached is None,
    }


def _listen_modal(vocals: Path) -> None:
    from backend.services import transcript_cache
    from backend.services.modal_jobs import run_modal_job
    from backend.services.separation_presets import remote_queue_seconds as queue_s

    outcome, result = run_modal_job(
        "listen",
        {"vocals": vocals.read_bytes(), "filename": vocals.name},
        lambda _line: None,
        None,
        timeout_s=420.0,
        stall_s=300.0,
        queue_s=queue_s(),
        resource="GPU",
        queue_setting="SEPARATION_REMOTE_QUEUE_SEC",
    )
    transcript = (result or {}).get("transcript")
    if outcome.returncode not in (0, None) or not isinstance(transcript, bytes):
        return
    transcript_cache.store(vocals.read_bytes(), transcript)


def emit_vocals(vocals: Path) -> dict[str, Any]:
    """The MMS emission of these vocals, from the cache, or computed here."""
    from backend.services import alignment_config, emission_cache

    started = time.monotonic()
    cached = emission_cache.path_for(vocals)
    if cached is not None and cached.is_file():
        return {"seconds": round(time.monotonic() - started, 2), "where": "cache"}
    if cached is None:
        return {"seconds": 0.0, "where": "none", "missing": True}
    cached.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        sys.executable,
        "-u",
        "-m",
        "backend.workers.ctc_align_worker",
        "--emission",
        str(vocals),
        "--out",
        str(cached),
        "--model-dir",
        str(alignment_config.model_dir()),
        "--allow-download",
        "1" if alignment_config.downloads_allowed() else "0",
        "--device",
        "auto",
    ]
    try:
        _run_worker(cmd, "neural listening pass")
    except RuntimeError:
        return {
            "seconds": round(time.monotonic() - started, 2),
            "where": "local",
            "missing": True,
        }
    emission_cache.prune()
    return {"seconds": round(time.monotonic() - started, 2), "where": "local"}


def _heard_words(transcript: dict[str, Any] | None) -> int:
    if not transcript:
        return 0
    return sum(len(segment.get("words") or []) for segment in transcript.get("segments") or [])


def align_vocals(vocals: Path, lines: list[dict[str, Any]]) -> tuple[list[dict], dict, float]:
    from backend.services.aligner import AudioAligner
    from backend.services.lyric_sync import sync_lyrics

    started = time.monotonic()
    result = sync_lyrics(str(vocals), lines, engine="both", aligner=AudioAligner())
    return result.lines, result.report, time.monotonic() - started


def lyrics_agreement(vocals: Path, lines: list[dict[str, Any]]) -> dict[str, Any] | None:
    from backend.services.lyric_choice import heard_check

    return heard_check(str(vocals), lines)


def score_variant(
    name: str,
    vocals: Path,
    lines: list[dict[str, Any]],
    steps: dict[str, Any],
) -> dict[str, Any]:
    aligned, report, align_s = align_vocals(vocals, lines)
    check = lyrics_agreement(vocals, aligned)
    steps = dict(steps)
    steps["align"] = {"seconds": round(align_s, 2), "where": "local"}
    return {
        "variant": name,
        "vocals": str(vocals),
        "engine": report.get("engine"),
        "fallback_reason": report.get("fallback_reason"),
        "mean_confidence": report.get("mean_confidence"),
        "low_confidence_lines": report.get("low_confidence_lines"),
        "lines_total": report.get("lines_total"),
        "lines_ctc": report.get("lines_ctc"),
        "song_pass": report.get("song_pass"),
        "lyrics_check": check,
        "steps": steps,
    }


def markdown_table(results: list[dict[str, Any]]) -> str:
    header = (
        "| variant | mean confidence | needs review | lyrics match | "
        "separate s | dereverb s | transcript s | emission s | align s |"
    )
    rule = "|---|---:|---:|---:|---:|---:|---:|---:|---:|"
    rows = [header, rule]
    for item in results:
        if item.get("error"):
            rows.append(f"| {item['variant']} | failed: {item['error']} | | | | | | | |")
            continue
        check = item.get("lyrics_check") or {}
        steps = item.get("steps") or {}
        match = check.get("match")
        rows.append(
            "| {variant} | {mean} | {low} | {match} | {sep} | {dry} | {heard} | {emit} | {align} |".format(
                variant=item["variant"],
                mean=_cell(item.get("mean_confidence")),
                low=_cell(item.get("low_confidence_lines")),
                match=_cell(match),
                sep=_step(steps, "separate"),
                dry=_step(steps, "dereverb"),
                heard=_step(steps, "transcript"),
                emit=_step(steps, "emission"),
                align=_step(steps, "align"),
            )
        )
    return "\n".join(rows) + "\n"


def _cell(value: Any) -> str:
    return "-" if value is None else str(value)


def _step(steps: dict[str, Any], name: str) -> str:
    step = steps.get(name) or {}
    seconds = step.get("seconds")
    return "-" if seconds is None else str(seconds)


def run_benchmark(
    mix: Path,
    lines: list[dict[str, Any]],
    out_dir: Path,
    dereverb: str,
) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    engines = list(DEREVERB_ENGINES) if dereverb == "both" else [dereverb]
    results: list[dict[str, Any]] = []

    print("→ A: Balanced vocal…", file=sys.stderr, flush=True)
    results.append(_variant_separated(VARIANT_A, _plan_balanced(), mix, out_dir, lines))

    print("→ B: Stem Fission Small vocal…", file=sys.stderr, flush=True)
    b = _variant_separated(VARIANT_B, _plan_stem_fission(), mix, out_dir, lines)
    results.append(b)

    wet = Path(b["vocals"]) if not b.get("error") else None
    for engine in engines:
        name = VARIANT_C if len(engines) == 1 else f"{VARIANT_C}-{engine}"
        print(f"→ C: {name} ({engine})…", file=sys.stderr, flush=True)
        results.append(_variant_dereverb(name, wet, engine, out_dir, lines, b.get("steps")))

    payload = {
        "mix": str(mix),
        "where": _where(),
        "dereverb": dereverb,
        "results": results,
    }
    (out_dir / "results.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    table = markdown_table(results)
    (out_dir / "results.md").write_text(table, encoding="utf-8")
    return payload


def _variant_separated(
    name: str,
    plan: SeparationPlan,
    mix: Path,
    out_dir: Path,
    lines: list[dict[str, Any]],
) -> dict[str, Any]:
    target = out_dir / name
    try:
        separate = separate_vocals(plan, mix, target)
        vocals = target / "vocals.wav"
        transcript = hear_vocals(vocals)
        emission = emit_vocals(vocals)
        return score_variant(
            name,
            vocals,
            lines,
            {"separate": separate, "transcript": transcript, "emission": emission},
        )
    except Exception as exc:
        return {"variant": name, "error": str(exc)}


def _variant_dereverb(
    name: str,
    wet: Path | None,
    engine: str,
    out_dir: Path,
    lines: list[dict[str, Any]],
    b_steps: dict[str, Any] | None,
) -> dict[str, Any]:
    if wet is None or not wet.is_file():
        return {"variant": name, "error": "Stem Fission vocal is missing, so C cannot run"}
    target = out_dir / name
    try:
        dry = dereverb_vocals(wet, target, engine)
        vocals = target / "vocals.wav"
        transcript = hear_vocals(vocals)
        emission = emit_vocals(vocals)
        steps = {
            "separate": (b_steps or {}).get("separate"),
            "dereverb": dry,
            "transcript": transcript,
            "emission": emission,
        }
        scored = score_variant(name, vocals, lines, steps)
        scored["dereverb_engine"] = engine
        return scored
    except Exception as exc:
        return {"variant": name, "error": str(exc), "dereverb_engine": engine}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Compare lyric timing on Balanced, Stem Fission and de-reverbed vocals."
    )
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--project", help="A library song's id")
    source.add_argument("--mix", type=Path, help="The full song, when not using --project")
    parser.add_argument("--lyrics", type=Path, help="LRC, JSON or plain text (needed with --mix)")
    parser.add_argument(
        "--dereverb",
        choices=(*DEREVERB_ENGINES, "both"),
        default="stem-fission",
        help="De-reverb model for variant C (default: stem-fission)",
    )
    parser.add_argument(
        "--out", type=Path, required=True, help="Folder for vocals, JSON and Markdown"
    )
    parser.add_argument("--json", type=Path, help="Also write the results here")
    args = parser.parse_args(argv)

    if args.project:
        mix, lines, title = load_project(args.project)
    else:
        if args.lyrics is None:
            parser.error("--lyrics is required with --mix")
        mix, lines, title = args.mix, load_lyrics(args.lyrics), args.mix.stem

    if not mix.is_file():
        raise SystemExit(f"mix not found: {mix}")

    payload = run_benchmark(mix, lines, args.out, args.dereverb)
    payload["title"] = title
    print(markdown_table(payload["results"]))
    if args.json:
        args.json.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    failed = [r for r in payload["results"] if r.get("error")]
    return 1 if failed and len(failed) == len(payload["results"]) else 0


if __name__ == "__main__":
    sys.exit(main())
