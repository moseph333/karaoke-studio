"""The Modal GPU image must install faster-whisper's tokenizer stack at the server's pins.

The image installs faster-whisper with --no-deps, so pip never applies that
package's tokenizers<1 constraint. An unpinned tokenizers install now resolves
to 1.x, which removed Tokenizer.token_to_id; faster-whisper 1.2.1 still calls
it, and the cloud transcript dies with AttributeError. The server's working
set is the one in backend/constraints.txt.
"""

from backend.services.process_watchdog import PROJECT_ROOT
from backend.tools import cloud_app

MODAL_APP = (PROJECT_ROOT / "gpu" / "modal_app.py").read_text(encoding="utf-8")
CONSTRAINTS = PROJECT_ROOT / "backend" / "constraints.txt"
LISTEN_PACKAGES = (
    "faster-whisper",
    "tokenizers",
    "ctranslate2",
    "huggingface-hub",
    "av",
    "tqdm",
    "scipy",
)


def _pins() -> dict[str, str]:
    pins = {}
    for line in CONSTRAINTS.read_text(encoding="utf-8").splitlines():
        clean = line.split("#", 1)[0].strip()
        if "==" not in clean:
            continue
        name, _, version = clean.partition("==")
        pins[name.strip()] = version.strip()
    return pins


def test_the_server_pins_the_listening_packages():
    pins = _pins()
    missing = [name for name in LISTEN_PACKAGES if name not in pins]
    assert missing == []
    assert pins["tokenizers"].startswith("0.")
    assert pins["faster-whisper"] == "1.2.1"


def test_the_cloud_image_reads_the_server_constraints():
    """A hardcoded pin would drift the next time constraints.txt is refreshed."""
    assert "constraints.txt" in MODAL_APP
    assert '.pip_install("ctranslate2>=4.5", "tokenizers"' not in MODAL_APP
    assert "pip install --no-deps 'faster-whisper>=1.1'" not in MODAL_APP


def test_the_cloud_image_fails_to_build_when_the_tokenizer_cannot_be_constructed():
    """tokenizers 1.x loads, then faster-whisper dies on token_to_id."""
    image = MODAL_APP[MODAL_APP.index("image =") : MODAL_APP.index("render_image =")]
    assert "_TOKENIZER_CHECK" in image
    assert "faster_whisper.tokenizer" in MODAL_APP
    assert "token_to_id" in MODAL_APP


def test_a_constraints_change_raises_the_cloud_app_version():
    names = {path.relative_to(PROJECT_ROOT).as_posix() for path in cloud_app.input_files()}
    assert "backend/constraints.txt" in names


def test_the_listen_requirements_are_the_server_pins():
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "karaoke_modal_app", PROJECT_ROOT / "gpu" / "modal_app.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    pins = _pins()
    expected = [f"{name}=={pins[name]}" for name in module.LISTEN_PACKAGES]
    assert module._listen_requirements() == expected
    assert module._pinned("faster-whisper") == f"faster-whisper=={pins['faster-whisper']}"
    assert module._pinned("tokenizers") == f"tokenizers=={pins['tokenizers']}"
    assert module._pinned("ctranslate2") == f"ctranslate2=={pins['ctranslate2']}"
