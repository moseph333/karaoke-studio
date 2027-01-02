"""The cloud app's version (backend/assets/cloud_app.json, python -m backend.tools.cloud_app):
the file is current with what the app is made of, the app builds the number into its images
and returns it from every function, and the tool raises it when an input changes."""

import ast
import json

from backend.services import cloud_app as server_side
from backend.services.process_watchdog import PROJECT_ROOT
from backend.tools import cloud_app

MODAL_APP = (PROJECT_ROOT / "gpu" / "modal_app.py").read_text(encoding="utf-8")
FUNCTIONS = ("separate", "listen", "dereverb", "render", "song_loop")


def test_the_committed_version_is_current_with_what_the_cloud_app_holds():
    """Fails after a change to gpu/modal_app.py, a worker, requirements-ml.txt or a font
    until the number is raised: run python -m backend.tools.cloud_app, and deploy the app
    again once the change is merged (modal deploy gpu/modal_app.py)."""
    assert cloud_app.is_current(), (
        "backend/assets/cloud_app.json is stale: run python -m backend.tools.cloud_app"
    )
    assert cloud_app.version_of(cloud_app.read()) >= 1


def test_the_inputs_are_the_files_a_deploy_uploads_or_installs_from():
    names = {path.relative_to(PROJECT_ROOT).as_posix() for path in cloud_app.input_files()}

    assert "gpu/modal_app.py" in names
    assert "backend/requirements-ml.txt" in names
    assert "backend/requirements-stem-fission.txt" in names
    assert "backend/constraints.txt" in names
    for worker in ("roformer", "ctc_align", "transcribe", "song_loop", "dereverb"):
        assert f"backend/workers/{worker}_worker.py" in names
    assert any(name.startswith("backend/assets/fonts/") and name.endswith(".ttf") for name in names)
    # Its own file is not one of them, or writing the number would make it stale
    assert "backend/assets/cloud_app.json" not in names


def _tree(tmp_path):
    for name, text in (
        ("gpu/modal_app.py", "app = 1\n"),
        ("backend/workers/roformer_worker.py", "work = 1\n"),
        ("backend/requirements-ml.txt", "audio-separator\n"),
        ("backend/assets/fonts/Face.ttf", "font"),
    ):
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    return tmp_path, tmp_path / "cloud_app.json"


def test_the_tool_raises_the_number_only_when_an_input_changed(tmp_path):
    root, kept = _tree(tmp_path)

    assert cloud_app.update(root, kept) == (1, True)
    assert cloud_app.update(root, kept) == (1, False)
    assert cloud_app.is_current(root, kept)

    (root / "backend/workers/roformer_worker.py").write_text("work = 2\n")
    assert not cloud_app.is_current(root, kept)
    assert cloud_app.update(root, kept) == (2, True)
    assert json.loads(kept.read_text())["version"] == 2

    (root / "backend/assets/fonts/New.ttf").write_text("another font")
    assert cloud_app.update(root, kept) == (3, True)

    # Raised by hand, for a change the inputs do not show
    assert cloud_app.update(root, kept, bump=True) == (4, True)
    assert cloud_app.is_current(root, kept)


def test_line_endings_do_not_change_the_digest(tmp_path):
    root, _ = _tree(tmp_path)
    before = cloud_app.digest(root)

    (root / "gpu/modal_app.py").write_bytes(b"app = 1\r\n")

    assert cloud_app.digest(root) == before


def test_check_says_when_the_file_is_stale(tmp_path, monkeypatch, capsys):
    root, kept = _tree(tmp_path)
    monkeypatch.setattr(cloud_app, "ROOT", root)
    monkeypatch.setattr(cloud_app, "VERSION_FILE", kept)
    monkeypatch.setattr(cloud_app.is_current, "__defaults__", (root, kept))
    monkeypatch.setattr(cloud_app.read, "__defaults__", (kept,))

    assert cloud_app.main(["--check"]) == 1
    assert "python -m backend.tools.cloud_app" in capsys.readouterr().out

    cloud_app.update(root, kept)
    assert cloud_app.main(["--check"]) == 0


# --- gpu/modal_app.py, read as text: importing it needs the modal package ---


def _function(name: str) -> ast.FunctionDef:
    tree = ast.parse(MODAL_APP)
    return next(
        node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name
    )


def test_every_deployed_function_returns_its_version_with_every_result():
    """Also from a warm-up and from a refused render: whatever comes back says which
    deployment answered."""
    for name in FUNCTIONS:
        returns = [node for node in ast.walk(_function(name)) if isinstance(node, ast.Return)]
        assert returns, name
        for node in returns:
            call = node.value
            assert isinstance(call, ast.Call) and getattr(call.func, "id", "") == "_stamped", (
                f"{name} returns a result without its version (line {node.lineno})"
            )


def test_the_stamp_is_the_key_the_server_reads():
    body = ast.unparse(_function("_stamped"))
    assert f"'{server_side.RESULT_KEY}': APP_VERSION" in body


def test_the_number_is_read_from_the_file_at_deploy_time_and_built_into_every_image():
    body = ast.unparse(_function("_app_version"))
    assert "cloud_app.json" in body and "modal.is_local()" in body
    assert "os.environ.get(VERSION_ENV" in body
    # Three images, three environments: only one of them holds the backend folder
    assert MODAL_APP.count("VERSION_ENV: str(APP_VERSION)") == 3


def test_the_server_expects_the_committed_number():
    assert server_side.expected() == cloud_app.version_of(cloud_app.read())
