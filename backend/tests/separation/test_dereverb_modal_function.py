"""The cloud function that dries a vocal stem, read from gpu/modal_app.py."""

import ast

from backend.services.process_watchdog import PROJECT_ROOT
from backend.workers import dereverb_worker

MODAL_APP = (PROJECT_ROOT / "gpu" / "modal_app.py").read_text(encoding="utf-8")


def _function(name: str) -> ast.FunctionDef:
    tree = ast.parse(MODAL_APP)
    return next(
        node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name
    )


def test_every_argument_has_a_default():
    args = _function("dereverb").args
    names = [arg.arg for arg in args.args]
    assert names == ["vocals", "filename", "engine", "quality", "lines", "warmup"]
    assert len(args.defaults) == len(names)


def test_a_warm_up_returns_before_anything_runs():
    body = ast.unparse(_function("dereverb"))
    assert body.index("if warmup:") < body.index("lines.put(STARTED)")
    assert body.index("_dereverb(") < body.index("_emission(")
    assert body.index("_emission(") < body.index("_transcript(")


def test_it_runs_the_dereverb_worker_and_returns_the_dry_vocal():
    body = ast.unparse(_function("_dereverb"))
    assert "'backend.workers.dereverb_worker'" in body
    for flag in ("--audio", "--out", "--engine", "--model-dir"):
        assert f"'{flag}'" in body
        assert flag in _worker_flags()
    assert "STEM_FISSION_MODEL_DIR" in body and "MODEL_DIR" in body
    outer = ast.unparse(_function("dereverb"))
    assert "result['vocals']" in outer
    assert "weights.commit()" in outer


def _worker_flags() -> set[str]:
    source = (PROJECT_ROOT / "backend" / "workers" / "dereverb_worker.py").read_text()
    return {
        node.value
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Constant)
        and isinstance(node.value, str)
        and node.value.startswith("--")
    }


def test_the_worker_defaults_match_the_models_the_benchmark_asks_for():
    assert dereverb_worker.STEM_FISSION_MODEL == "dereverb-v1-Large"
    assert "noreverb" in dereverb_worker.ROFORMER_FIRST_TAGS
    assert dereverb_worker.ROFORMER_MODEL.startswith("dereverb_mel_band_roformer_anvuew")


def test_production_separate_does_not_call_dereverb():
    body = ast.unparse(_function("separate"))
    assert "dereverb" not in body
