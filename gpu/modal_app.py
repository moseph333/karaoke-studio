"""Karaoke Studio's cloud workers on Modal: Balanced and Best stem separation on a GPU,
video export on a CPU, and song loops (a background video made from a song's lyrics) on a GPU.

Deploy once from the repository root (needs `pip install modal` and `modal setup`):

    modal deploy gpu/modal_app.py

then let the server use them with SEPARATION_REMOTE=modal, RENDER_REMOTE=modal and/or
SONG_LOOP_REMOTE=modal and a Modal token in .env (MODAL_TOKEN_ID and MODAL_TOKEN_SECRET; see
.env.example). Deploy again after changing the RoFormer, CTC, Stem Fission, de-reverb
or song loop worker,
backend/requirements-ml.txt, backend/requirements-stem-fission.txt,
backend/constraints.txt or backend/assets/fonts, or the transcribe worker.

The app has a version, the number in backend/assets/cloud_app.json, which
`python -m backend.tools.cloud_app` raises when one of those files (or this one) changes.
A deploy builds the number into every image and each function returns it as `app_version`,
so the server can tell a deployment that is older than its own code
(backend/services/cloud_app.py) and the owner's Server stats page says to deploy again.

`separate` runs backend.workers.roformer_worker unchanged on the first free GPU from
SEPARATION_REMOTE_GPUS, or backend.workers.stem_fission_worker when the server asks for
Stem Fission (`engine="stem_fission"`), and sends the worker's stderr back through the queue
it is handed, for backend.services.remote_separation to read. The default GPUs all have more
than the ~7 GB v1-Large needs at bf16 (T4 is 16 GB). Once the stems are made it also runs
backend.workers.ctc_align_worker in emission-only mode on the new vocals and returns that
emission too (backend.services.emission_cache), so the server's lyric alignment does not have
to run the MMS model on its CPU, and backend.workers.transcribe_worker, which writes down the
words it hears (backend.services.transcript_cache), so the server can check a song's lyrics
against the recording; if either step fails the stems still come back. `dereverb` runs
backend.workers.dereverb_worker on an already separated vocal (Stem Fission
dereverb-v1-Large, or anvuew's Mel-Band RoFormer) and then the same emission and transcript
steps on the dry vocal, for the alignment benchmark; the production `separate` path is
unchanged. Model weights (RoFormer, Stem Fission, de-reverb, MMS and Whisper) live in the
Modal volume named by SEPARATION_REMOTE_VOLUME (karaoke-models unless that is set), so each
downloads once.
A second app, for staging, uses its own name and volume:

    SEPARATION_REMOTE_APP=karaoke-studio-staging \\
    SEPARATION_REMOTE_VOLUME=karaoke-models-staging \\
    modal deploy gpu/modal_app.py To hear what the listening model makes of a few vocal stems, without touching the
deployed app:

    modal run gpu/modal_app.py::transcribe_trial --vocals a.wav,b.wav --out /tmp/heard

`render` runs FFmpeg with the arguments
backend.services.video_renderer builds, on RENDER_REMOTE_CPUS cores with the app's fonts, and
sends FFmpeg's -progress lines back the same way. Called with warmup=True, either function
only starts a container: `separate` when a song's intake begins (while the audio downloads),
`render` when the Export dialog opens. Billing is per second while a container runs; an
idle GPU container stops after SEPARATION_REMOTE_SCALEDOWN_SEC and an idle render container
after RENDER_REMOTE_SCALEDOWN_SEC, long enough for the job that follows a warm-up.

`song_loop` runs backend.workers.song_loop_worker on the first free GPU from
SONG_LOOP_REMOTE_GPUS (48 GB cards by default) in an image of its own, with
the video and language model weights in the same volume (/models/loops, tens of gigabytes on
the first run), and returns the loop with the scene text it was drawn from. To compare the
video models on a few songs before choosing one, without touching the deployed app:

    modal run gpu/modal_app.py::song_loop_trial --lyrics a.txt,b.txt --out /tmp/loops
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import modal

ROOT = Path(__file__).resolve().parents[1]
APP_NAME = os.environ.get("SEPARATION_REMOTE_APP", "").strip() or "karaoke-studio-gpu"
# Prod keeps karaoke-models. A staging deploy sets SEPARATION_REMOTE_VOLUME to its own volume.
VOLUME_NAME = os.environ.get("SEPARATION_REMOTE_VOLUME", "").strip() or "karaoke-models"
# Faster GPUs first: billing is per second, so a quicker GPU usually costs less per song
# (Best on a 3-minute song: about 1 minute on an A10G, more than 2 on an L4)
GPUS = [
    gpu.strip()
    for gpu in os.environ.get("SEPARATION_REMOTE_GPUS", "A10G,L40S,L4,T4").split(",")
    if gpu.strip()
]
SCALEDOWN_SECONDS = int(os.environ.get("SEPARATION_REMOTE_SCALEDOWN_SEC", "30"))
# Modal stops a separation (the emission step included) after this long. It is fixed when the
# app is deployed, so the server's SEPARATION_TIMEOUT_SEC can only stop a job sooner: raise
# this and deploy again to let a very long song run longer
SEPARATE_TIMEOUT_SECONDS = int(os.environ.get("SEPARATION_REMOTE_TIMEOUT_SEC", "1800"))
# Physical cores for an export; libx264 at 1080p60 keeps about 16 busy
RENDER_CPUS = float(os.environ.get("RENDER_REMOTE_CPUS", "16"))
RENDER_SCALEDOWN_SECONDS = int(os.environ.get("RENDER_REMOTE_SCALEDOWN_SEC", "120"))
# Cards a song loop is known to fit on. LTX-Video keeps all its parts on the GPU and needs
# about 44 GB (it ran out of memory on a 40 GB A100); Wan 2.2 moves its parts on and off and
# also ran on that A100, so SONG_LOOP_REMOTE_GPUS can add "A100" when only Wan is used
LOOP_GPUS = [
    gpu.strip()
    for gpu in os.environ.get("SONG_LOOP_REMOTE_GPUS", "L40S,A100-80GB").split(",")
    if gpu.strip()
]
LOOP_SCALEDOWN_SECONDS = int(os.environ.get("SONG_LOOP_REMOTE_SCALEDOWN_SEC", "30"))
# Fixed at deploy time like SEPARATE_TIMEOUT_SECONDS; the first run also downloads the weights
LOOP_TIMEOUT_SECONDS = int(os.environ.get("SONG_LOOP_REMOTE_TIMEOUT_SEC", "2400"))
LOOP_MODEL_DIR = "/models/loops"
MODEL_DIR = "/models/audio-separator"
STEM_FISSION_MODEL_DIR = "/models/stem-fission"
ALIGN_MODEL_DIR = "/models/mms_fa"
# The emission takes seconds on a GPU (plus a one-time 1.2 GB download); never let it hold
# the stems back for long
EMISSION_TIMEOUT_SECONDS = 300
# The Whisper model that writes down the words (fixed at deploy time). large-v3 takes well
# under a minute a song on these GPUs, plus a one-time 3 GB download
LISTEN_MODEL = os.environ.get("LISTEN_MODEL", "").strip() or "large-v3"
LISTEN_MODEL_DIR = "/models/whisper"
TRANSCRIPT_TIMEOUT_SECONDS = 300
FONTS_DIR = "/fonts"  # same path as backend/services/remote_render.py
# This deployment's version reaches its containers as this variable: only the separation
# image holds the repository's backend folder
VERSION_ENV = "KARAOKE_CLOUD_APP_VERSION"
# CTranslate2 opens libcublas.so.12 by name on the first GPU pass. Current PyTorch wheels
# ship CUDA 13 (libcublas.so.13 under nvidia/cu13/lib), and this slim image has no CUDA
# toolkit, so the build fails here rather than losing every transcript at run time.
_CUBLAS_CHECK = r"""python - <<'PY'
import ctypes
import os
import sysconfig

libdir = os.path.join(sysconfig.get_path("purelib"), "nvidia", "cublas", "lib")
for name in ("libcublasLt.so.12", "libcublas.so.12"):
    path = os.path.join(libdir, name)
    if not os.path.isfile(path):
        raise SystemExit(
            name + " is not in " + libdir + ": install nvidia-cublas-cu12 so "
            "the listening model can use the GPU"
        )
    ctypes.CDLL(path, mode=ctypes.RTLD_GLOBAL)
ctypes.CDLL("libcublas.so.12")
print("CUDA 12 cuBLAS loads")
PY"""
# faster-whisper 1.2.1 still calls Tokenizer.token_to_id. tokenizers 1.x removed
# that method, and --no-deps means pip never applies faster-whisper's tokenizers<1.
_TOKENIZER_CHECK = r"""python - <<'PY'
from tokenizers import Tokenizer, models
from faster_whisper.tokenizer import Tokenizer as WhisperTokenizer

tok = Tokenizer(models.WordLevel({"<unk>": 0}, unk_token="<unk>"))
tok.add_tokens(
    [
        "<|startoftranscript|>",
        "<|endoftext|>",
        "<|transcribe|>",
        "<|translate|>",
        "<|en|>",
        "<|notimestamps|>",
        "<|nospeech|>",
        "<|startoflm|>",
        "<|startofprev|>",
    ]
)
wrapped = WhisperTokenizer(tok, multilingual=True, task="transcribe", language="en")
if wrapped.language_code != "en" or wrapped.tokenizer.token_to_id("<|en|>") is None:
    raise SystemExit("faster-whisper could not read the tokenizer")
print("faster-whisper tokenizer loads")
PY"""
# Put on the queue when the job starts (same value in backend/services/modal_jobs.py)
STARTED = "\x00karaoke-gpu-started"


def _app_version() -> int:
    """The app's version: read from backend/assets/cloud_app.json where the repository is
    (deploy time), and from the image's environment inside a container. 0 when neither says."""
    try:
        if modal.is_local():
            kept = json.loads((ROOT / "backend" / "assets" / "cloud_app.json").read_text())
            return int(kept["version"])
        return int(os.environ.get(VERSION_ENV, "0"))
    except (OSError, ValueError, KeyError, TypeError):
        return 0


APP_VERSION = _app_version()


def _stamped(result: dict) -> dict:
    """A function's result with the version it was deployed with (`app_version`, the same
    key in backend/services/cloud_app.py)."""
    return {**result, "app_version": APP_VERSION}


def _gpu_name() -> str:
    try:
        done = subprocess.run(
            ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
            capture_output=True,
            text=True,
            timeout=10,
        )
        return done.stdout.strip().splitlines()[0]
    except (OSError, subprocess.SubprocessError, IndexError):
        return ""


def _emission(vocals: Path, work: Path) -> bytes | None:
    """The MMS aligner's emission for the new vocals as .npy bytes, or None when it could not
    be made (the separation still succeeds)."""
    target = work / "emission.npy"
    cmd = [
        sys.executable,
        "-u",
        "-m",
        "backend.workers.ctc_align_worker",
        "--emission",
        str(vocals),
        "--out",
        str(target),
        "--model-dir",
        ALIGN_MODEL_DIR,
        "--allow-download",
        "1",
        "--device",
        "auto",
    ]
    try:
        done = subprocess.run(
            cmd,
            cwd="/app",
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=EMISSION_TIMEOUT_SECONDS,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        print(f"No neural listening pass: {exc}", file=sys.stderr)
        return None
    if done.returncode != 0 or not target.is_file():
        tail = "\n".join(done.stderr.strip().splitlines()[-5:])
        print(f"No neural listening pass (exit {done.returncode}): {tail}", file=sys.stderr)
        return None
    return target.read_bytes()


def _transcript(vocals: Path, work: Path, model: str = "") -> bytes | None:
    """What is sung in the vocals, as the transcribe worker's JSON, or None when it could not
    be written down (the separation still succeeds)."""
    target = work / "transcript.json"
    cmd = [
        sys.executable,
        "-u",
        "-m",
        "backend.workers.transcribe_worker",
        "--audio",
        str(vocals),
        "--out",
        str(target),
        "--model-dir",
        LISTEN_MODEL_DIR,
        "--model",
        model or LISTEN_MODEL,
        "--allow-download",
        "1",
        "--device",
        "auto",
    ]
    try:
        done = subprocess.run(
            cmd,
            cwd="/app",
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=TRANSCRIPT_TIMEOUT_SECONDS,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        print(f"No transcript: {exc}", file=sys.stderr)
        return None
    if done.returncode != 0 or not target.is_file():
        tail = "\n".join(done.stderr.strip().splitlines()[-5:])
        print(f"No transcript (exit {done.returncode}): {tail}", file=sys.stderr)
        return None
    return target.read_bytes()


def _stem_fission_requirement() -> str:
    """The pinned Stem Fission install from backend/requirements-stem-fission.txt.

    Read where the repository is (deploy time); inside the container the image already exists.
    """
    path = ROOT / "backend" / "requirements-stem-fission.txt"
    if not path.is_file():
        return ""
    for line in path.read_text().splitlines():
        clean = line.split("#", 1)[0].strip()
        if clean:
            return clean
    return ""


def _ml_requirements() -> list[str]:
    """backend/requirements-ml.txt with the GPU build of audio-separator, and without
    faster-whisper, which the image installs on its own below.

    Read where the repository is (deploy time); inside the container the image already exists.
    """
    path = ROOT / "backend" / "requirements-ml.txt"
    if not path.is_file():
        return []
    packages = [line.split("#", 1)[0].strip() for line in path.read_text().splitlines()]
    return [
        p.replace("audio-separator[cpu]", "audio-separator[gpu]")
        for p in packages
        if p and not p.startswith("faster-whisper")
    ]


# faster-whisper's own dependencies, named here because the image installs it with --no-deps
# (its list asks for the CPU build of onnxruntime). Versions come from the server's pins.
LISTEN_PACKAGES = (
    "ctranslate2",
    "tokenizers",
    "huggingface-hub",
    "av",
    "tqdm",
    "scipy",
)


def _constraint_pins() -> dict[str, str]:
    """backend/constraints.txt as name -> version. Empty inside the container, where the
    image is already built and the file is not uploaded."""
    path = ROOT / "backend" / "constraints.txt"
    if not path.is_file():
        return {}
    pins = {}
    for line in path.read_text().splitlines():
        clean = line.split("#", 1)[0].strip()
        if "==" not in clean:
            continue
        name, _, version = clean.partition("==")
        pins[name.strip()] = version.strip()
    return pins


def _pinned(name: str) -> str:
    """``name==version`` from the server constraints, or the bare name if the file is absent."""
    version = _constraint_pins().get(name)
    return f"{name}=={version}" if version else name


def _listen_requirements() -> list[str]:
    """The listening stack at the versions backend/constraints.txt pins for the server."""
    return [_pinned(name) for name in LISTEN_PACKAGES]


image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "git")
    .pip_install(*_ml_requirements(), "torchaudio>=2.10.0", "soundfile")
    # The transcribe worker's library, without its dependencies: it asks for the CPU build of
    # onnxruntime (for a voice filter the worker does not use), which would overwrite the GPU
    # build audio-separator installed. What it does need is named here, at the server's pins
    .pip_install(*_listen_requirements())
    .run_commands("pip install --no-deps " + repr(_pinned("faster-whisper")))
    .run_commands(_TOKENIZER_CHECK)
    # faster-whisper / CTranslate2 need CUDA 12 cuBLAS; PyTorch's wheels no longer ship it
    .pip_install("nvidia-cublas-cu12")
    .run_commands(_CUBLAS_CHECK)
    # Stem Fission without its own torch pin, so the GPU build already installed stays
    .run_commands(
        "pip install --no-deps "
        + repr(
            _stem_fission_requirement()
            or "stem-fission @ git+https://github.com/facebookresearch/stem-fission"
        )
    )
    .env({"PYTHONPATH": "/app", VERSION_ENV: str(APP_VERSION)})
)
if modal.is_local():  # the worker code is uploaded at deploy time
    image = image.add_local_dir(
        ROOT / "backend", "/app/backend", ignore=["tests", "**/__pycache__"]
    )

# The same Debian FFmpeg and system fonts as the app image (Noto CJK draws Japanese, Chinese
# and Korean lyrics, which the theme fonts lack), plus the theme fonts the subtitles ask for
render_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "fontconfig", "fonts-noto-cjk", "fonts-dejavu-core")
    .env({VERSION_ENV: str(APP_VERSION)})
)
if modal.is_local():  # the fonts are uploaded at deploy time
    render_image = render_image.add_local_dir(ROOT / "backend" / "assets" / "fonts", FONTS_DIR)

# The song loop worker's own image: the video and language models' packages, kept apart from
# the separation image so neither set of pins constrains the other
loop_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg")
    .pip_install(
        "torch>=2.4",
        "diffusers>=0.35",
        "transformers>=4.51",
        "accelerate",
        "safetensors",
        "sentencepiece",
        "protobuf",
        "ftfy",
        "numpy",
        "pillow",
    )
    .env({"PYTHONPATH": "/app", VERSION_ENV: str(APP_VERSION)})
)
if modal.is_local():  # the worker is uploaded at deploy time
    loop_image = loop_image.add_local_file(
        ROOT / "backend" / "workers" / "song_loop_worker.py",
        "/app/backend/workers/song_loop_worker.py",
    )

weights = modal.Volume.from_name(VOLUME_NAME, create_if_missing=True)
app = modal.App(APP_NAME, image=image)


@app.function(
    gpu=GPUS,
    volumes={"/models": weights},
    timeout=SEPARATE_TIMEOUT_SECONDS,
    scaledown_window=SCALEDOWN_SECONDS,
)
def separate(
    audio: bytes = b"",
    filename: str = "",
    models: list[str] | None = None,
    overlap: int = 2,
    ensemble: str = "avg_wave",
    lines: modal.Queue | None = None,
    warmup: bool = False,
    first_tags: list[str] | None = None,
    second_tags: list[str] | None = None,
    engine: str = "roformer",
    quality: str = "",
) -> dict:
    """Separate one song: the worker's stderr goes to `lines`, the two stems (and, when they
    could be made, the vocals' MMS emission and the transcript of what is sung) are returned.
    With warmup=True it returns at once: the call only starts a GPU container for a
    separation that is about to follow. first_tags and second_tags go to the worker, for a
    model whose two outputs are not vocals and instrumental (the server sends them only for
    such a model, a vocal split, whose parts are not listened to). engine="stem_fission"
    runs that worker instead; the server sends engine and quality only then, so an older
    server's call still works."""
    if warmup or lines is None or not models:
        return _stamped({"warmup": True})
    lines.put(STARTED)
    work = Path(tempfile.mkdtemp(prefix="karaoke-"))
    try:
        song = work / (Path(filename).name or "song.wav")
        song.write_bytes(audio)
        out = work / "out"
        if engine == "stem_fission":
            cmd = [
                sys.executable,
                "-u",
                "-m",
                "backend.workers.stem_fission_worker",
                "--audio",
                str(song),
                "--out",
                str(out),
                "--model",
                models[0],
                "--model-dir",
                STEM_FISSION_MODEL_DIR,
                "--allow-download",
                "1",
            ]
            if quality:
                cmd += ["--quality", quality]
        else:
            cmd = [
                sys.executable,
                "-u",
                "-m",
                "backend.workers.roformer_worker",
                "--audio",
                str(song),
                "--out",
                str(out),
                "--models",
                *models,
                "--overlap",
                str(overlap),
                "--model-dir",
                MODEL_DIR,
                "--allow-download",
                "1",
            ]
            if len(models) > 1:
                cmd += ["--ensemble", ensemble]
            if first_tags and second_tags:
                cmd += ["--first-tags", *first_tags, "--second-tags", *second_tags]
        process = subprocess.Popen(
            cmd,
            cwd="/app",
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
        try:
            batch: list[str] = []
            sent = time.monotonic()
            for line in process.stderr:
                batch.append(line)
                # Progress bars at most twice a second; worker events straight away
                if line.lstrip().startswith("{") or time.monotonic() - sent >= 0.5:
                    lines.put_many(batch)
                    batch, sent = [], time.monotonic()
            returncode = process.wait()
            if batch:
                lines.put_many(batch)
        finally:
            if process.poll() is None:  # cancelled or failed while the worker ran
                process.kill()
        result: dict = {"returncode": returncode, "gpu": _gpu_name()}
        if returncode == 0:
            result["vocals"] = (out / "vocals.wav").read_bytes()
            result["no_vocals"] = (out / "no_vocals.wav").read_bytes()
            emission = _emission(out / "vocals.wav", work)
            if emission is not None:
                result["emission"] = emission
            # A vocal split's "vocals" are one part of the song's: nobody reads its words
            if not (first_tags and second_tags):
                transcript = _transcript(out / "vocals.wav", work)
                if transcript is not None:
                    result["transcript"] = transcript
        weights.commit()  # keep any weights this run downloaded
        return _stamped(result)
    finally:
        shutil.rmtree(work, ignore_errors=True)


@app.function(
    gpu=GPUS,
    volumes={"/models": weights},
    timeout=TRANSCRIPT_TIMEOUT_SECONDS + 120,
    scaledown_window=SCALEDOWN_SECONDS,
)
def listen(
    vocals: bytes = b"",
    filename: str = "",
    model: str = "",
    lines: modal.Queue | None = None,
) -> dict:
    """Write down what is sung in a vocal stem that is already separated: the transcribe
    worker's JSON as `transcript`, with the GPU's name. For transcribe_trial below; `separate`
    listens to the stems it makes by itself. `lines` is optional: a queued call puts STARTED
    on it so the server can follow the job the same way as a separation."""
    if lines is not None:
        lines.put(STARTED)
    work = Path(tempfile.mkdtemp(prefix="karaoke-"))
    try:
        stem = work / (Path(filename).name or "vocals.wav")
        stem.write_bytes(vocals)
        result: dict = {"returncode": 0, "gpu": _gpu_name()}
        transcript = _transcript(stem, work, model)
        if transcript is not None:
            result["transcript"] = transcript
        else:
            result["returncode"] = 1
        weights.commit()  # keep any weights this run downloaded
        return _stamped(result)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _dereverb(
    vocals: Path,
    work: Path,
    engine: str,
    quality: str = "",
    lines: modal.Queue | None = None,
) -> Path | None:
    """Dry vocals from the de-reverb worker, or None when it could not run."""
    out = work / "dry"
    model_dir = STEM_FISSION_MODEL_DIR if engine == "stem-fission" else MODEL_DIR
    cmd = [
        sys.executable,
        "-u",
        "-m",
        "backend.workers.dereverb_worker",
        "--audio",
        str(vocals),
        "--out",
        str(out),
        "--engine",
        engine,
        "--model-dir",
        model_dir,
        "--allow-download",
        "1",
    ]
    if quality:
        cmd += ["--quality", quality]
    try:
        process = subprocess.Popen(
            cmd,
            cwd="/app",
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
    except OSError as exc:
        print(f"No de-reverb: {exc}", file=sys.stderr)
        return None
    returncode = 1
    try:
        batch: list[str] = []
        sent = time.monotonic()
        if process.stderr is not None:
            for line in process.stderr:
                batch.append(line)
                if lines is not None and (
                    line.lstrip().startswith("{") or time.monotonic() - sent >= 0.5
                ):
                    lines.put_many(batch)
                    batch, sent = [], time.monotonic()
                elif lines is None:
                    sys.stderr.write(line)
        returncode = process.wait()
        if batch and lines is not None:
            lines.put_many(batch)
    finally:
        if process.poll() is None:
            process.kill()
    dry = out / "vocals.wav"
    if returncode != 0 or not dry.is_file():
        print(f"No de-reverb (exit {returncode})", file=sys.stderr)
        return None
    return dry


@app.function(
    gpu=GPUS,
    volumes={"/models": weights},
    timeout=SEPARATE_TIMEOUT_SECONDS,
    scaledown_window=SCALEDOWN_SECONDS,
)
def dereverb(
    vocals: bytes = b"",
    filename: str = "",
    engine: str = "stem-fission",
    quality: str = "",
    lines: modal.Queue | None = None,
    warmup: bool = False,
) -> dict:
    """Dry an already separated vocal stem. The worker's stderr goes to `lines` when one is
    given. On success the dry vocal comes back as `vocals`, with the MMS emission and the
    transcript of what is sung in it when those could be made. engine is "stem-fission"
    (dereverb-v1-Large) or "roformer" (anvuew Mel-Band). With warmup=True it returns at
    once. Production separation does not call this."""
    if warmup:
        return _stamped({"warmup": True})
    if lines is not None:
        lines.put(STARTED)
    work = Path(tempfile.mkdtemp(prefix="karaoke-"))
    try:
        stem = work / (Path(filename).name or "vocals.wav")
        stem.write_bytes(vocals)
        chosen = engine if engine in ("stem-fission", "roformer") else "stem-fission"
        dry = _dereverb(stem, work, chosen, quality, lines)
        result: dict = {"returncode": 0 if dry is not None else 1, "gpu": _gpu_name()}
        if dry is not None:
            result["vocals"] = dry.read_bytes()
            emission = _emission(dry, work)
            if emission is not None:
                result["emission"] = emission
            transcript = _transcript(dry, work)
            if transcript is not None:
                result["transcript"] = transcript
        weights.commit()
        return _stamped(result)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def missing_fonts(names: list[str] | None, fonts_dir: str = FONTS_DIR) -> list[str]:
    """The font files a render names that this deployment does not hold (it was deployed
    before they were added to backend/assets/fonts)."""
    return sorted(
        name for name in (names or []) if not (Path(fonts_dir) / Path(name).name).is_file()
    )


@app.function(
    image=render_image,
    cpu=RENDER_CPUS,
    memory=8192,
    timeout=3600,
    scaledown_window=RENDER_SCALEDOWN_SECONDS,
)
def render(
    files: dict[str, bytes] | None = None,
    args: list[str] | None = None,
    output: str = "",
    lines: modal.Queue | None = None,
    warmup: bool = False,
    fonts: list[str] | None = None,
) -> dict:
    """Run `ffmpeg *args` next to the uploaded files: FFmpeg's -progress lines go to `lines`,
    the finished video (`output`) is returned. With warmup=True it returns at once: the call
    only starts a container for the render that follows. `fonts` names the font files the
    subtitles need: when this deployment lacks one the render is refused (a non-zero result),
    so the server renders locally instead of getting a video drawn in a fallback font."""
    if warmup:
        return _stamped({"warmup": True, "cpus": os.cpu_count()})
    if lines is None or args is None:
        raise ValueError("render needs FFmpeg arguments and a queue for its output")
    lines.put(STARTED)
    lacking = missing_fonts(fonts)
    if lacking:
        return _stamped(
            {
                "returncode": 1,
                "stderr": (
                    f"This cloud renderer has no {', '.join(lacking)}: "
                    "deploy it again (modal deploy gpu/modal_app.py)"
                ),
                "cpus": os.cpu_count(),
            }
        )
    work = Path(tempfile.mkdtemp(prefix="render-"))
    try:
        for name, data in (files or {}).items():
            (work / Path(name).name).write_bytes(data)
        process = subprocess.Popen(
            ["ffmpeg", "-nostdin", *args],
            cwd=work,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
        errors: list[str] = []
        drain = threading.Thread(target=lambda: errors.extend(process.stderr), daemon=True)
        drain.start()
        try:
            batch: list[str] = []
            sent = time.monotonic()
            for line in process.stdout:
                batch.append(line)
                # One block of key=value lines ends with progress=...; send at most twice a second
                if line.startswith("progress=") and time.monotonic() - sent >= 0.5:
                    lines.put_many(batch)
                    batch, sent = [], time.monotonic()
            returncode = process.wait()
            if batch:
                lines.put_many(batch)
        finally:
            if process.poll() is None:  # cancelled while FFmpeg ran
                process.kill()
            drain.join(timeout=5)
        result: dict = {
            "returncode": returncode,
            "stderr": "".join(errors[-20:]).strip(),
            "cpus": os.cpu_count(),
        }
        video = work / Path(output).name
        if returncode == 0 and video.is_file():
            result["video"] = video.read_bytes()
        return _stamped(result)
    finally:
        shutil.rmtree(work, ignore_errors=True)


@app.function(
    image=loop_image,
    gpu=LOOP_GPUS,
    volumes={"/models": weights},
    timeout=LOOP_TIMEOUT_SECONDS,
    scaledown_window=LOOP_SCALEDOWN_SECONDS,
)
def song_loop(
    lyrics: str = "",
    title: str = "",
    artist: str = "",
    prompt: str = "",
    model: str = "",
    seed: int | None = None,
    lines: modal.Queue | None = None,
    warmup: bool = False,
    fade: float = 0.0,
    keep_clip: bool = False,
) -> dict:
    """Make one song's loop: the worker's stderr goes to `lines` (to this container's own
    output without one), and the loop comes back as `video` with what result.json says about
    it (`prompt`, `written_from`, `model`, `seed`, ...). `prompt` is the scene as typed;
    without it the worker writes one from `lyrics`. `model` and `fade` left empty take the
    worker's defaults. keep_clip also returns the clip as drawn, before it was made to loop
    (`clip`). With warmup=True it returns at once."""
    if warmup:
        return _stamped({"warmup": True})
    if not (prompt.strip() or lyrics.strip() or title.strip()):
        raise ValueError("song_loop needs a prompt, lyrics or a title")
    if lines is not None:
        lines.put(STARTED)

    def send(batch: list[str]) -> None:
        if lines is not None:
            lines.put_many(batch)
        else:
            sys.stderr.write("".join(batch))

    started = time.monotonic()
    work = Path(tempfile.mkdtemp(prefix="loop-"))
    try:
        out = work / "out"
        cmd = [
            sys.executable,
            "-u",
            "-m",
            "backend.workers.song_loop_worker",
            "--out",
            str(out),
            "--model-dir",
            LOOP_MODEL_DIR,
            # As one argument each: a title may begin with a dash
            f"--title={title}",
            f"--artist={artist}",
        ]
        if lyrics.strip():
            words = work / "lyrics.txt"
            words.write_text(lyrics, encoding="utf-8")
            cmd += ["--lyrics-file", str(words)]
        if prompt.strip():
            cmd.append(f"--prompt={prompt}")
        if model:
            cmd += ["--model", model]
        if seed is not None:
            cmd += ["--seed", str(seed)]
        if fade > 0:
            cmd += ["--fade", str(fade)]
        if keep_clip:
            cmd.append("--keep-clip")
        process = subprocess.Popen(
            cmd,
            cwd="/app",
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
        try:
            batch: list[str] = []
            sent = time.monotonic()
            for line in process.stderr:
                batch.append(line)
                # Worker events straight away; anything else at most twice a second
                if line.lstrip().startswith("{") or time.monotonic() - sent >= 0.5:
                    send(batch)
                    batch, sent = [], time.monotonic()
            returncode = process.wait()
            if batch:
                send(batch)
        finally:
            if process.poll() is None:  # cancelled or failed while the worker ran
                process.kill()
        result: dict = {"returncode": returncode, "gpu": _gpu_name()}
        if returncode == 0:
            result.update(json.loads((out / "result.json").read_text(encoding="utf-8")))
            result["video"] = (out / "loop.mp4").read_bytes()
            if keep_clip and (out / "clip.mp4").is_file():
                result["clip"] = (out / "clip.mp4").read_bytes()
        result["total_seconds"] = round(time.monotonic() - started, 1)
        weights.commit()  # keep any weights this run downloaded
        return _stamped(result)
    finally:
        shutil.rmtree(work, ignore_errors=True)


@app.local_entrypoint()
def song_loop_trial(
    lyrics: str, out: str = "song-loop-trial", models: str = "wan22,ltx", seed: int = 7
):
    """Make a loop for each lyrics file with each model, to compare them by eye.

    `lyrics` is a comma-separated list of text files; a file's name (without its extension)
    is taken as the song's title. Each run leaves <title>.<model>.loop.mp4, the clip before
    looping (.clip.mp4) and the scene text (.txt) in `out`, and a line with the GPU and the
    seconds each step took. One run at a time, so each model's weights download once.
    """
    target = Path(out).expanduser()
    target.mkdir(parents=True, exist_ok=True)
    report: list[str] = []
    for model in [name.strip() for name in models.split(",") if name.strip()]:
        for name in [item.strip() for item in lyrics.split(",") if item.strip()]:
            source = Path(name).expanduser()
            title = source.stem
            print(f"--- {title}: {model}")
            result = song_loop.remote(
                lyrics=source.read_text(encoding="utf-8"),
                title=title,
                model=model,
                seed=seed,
                keep_clip=True,
            )
            if result.get("returncode") != 0 or "video" not in result:
                report.append(f"{title:<28} {model:<6} FAILED (exit {result.get('returncode')})")
                continue
            stem = f"{title}.{model}"
            (target / f"{stem}.loop.mp4").write_bytes(result["video"])
            if "clip" in result:
                (target / f"{stem}.clip.mp4").write_bytes(result["clip"])
            (target / f"{stem}.txt").write_text(result.get("prompt", "") + "\n", encoding="utf-8")
            took = result.get("seconds", {})
            report.append(
                f"{title:<28} {model:<6} {result.get('gpu', '?'):<22} "
                f"text {took.get('text', 0):>6.1f} s  video {took.get('video', 0):>7.1f} s  "
                f"loop {took.get('loop', 0):>5.1f} s  total {result.get('total_seconds', 0):>7.1f} s"
            )
    print("\n".join(["", *report, "", f"Loops are in {target}"]))


@app.local_entrypoint()
def transcribe_trial(vocals: str, out: str = "transcribe-trial", models: str = ""):
    """Write down what each vocal stem sings with each listening model, to read and compare.

    `vocals` is a comma-separated list of vocal stems (a song's stems/<id>/vocals.wav) and
    `models` of Whisper model names (the deployed LISTEN_MODEL when empty). Each run leaves
    <stem>.<model>.json, the worker's output, and <stem>.<model>.txt, a line per phrase with
    its start time, in `out`, and prints the GPU, the language heard and the seconds it took.
    """
    target = Path(out).expanduser()
    target.mkdir(parents=True, exist_ok=True)
    report: list[str] = []
    for model in [name.strip() for name in models.split(",") if name.strip()] or [LISTEN_MODEL]:
        for name in [item.strip() for item in vocals.split(",") if item.strip()]:
            source = Path(name).expanduser()
            label = source.stem if source.stem != "vocals" else source.parent.name
            print(f"--- {label}: {model}")
            result = listen.remote(vocals=source.read_bytes(), filename=source.name, model=model)
            if "transcript" not in result:
                report.append(f"{label:<28} {model:<10} FAILED")
                continue
            heard = json.loads(result["transcript"])
            stem = f"{label}.{model}"
            (target / f"{stem}.json").write_bytes(result["transcript"])
            phrases = [
                f"[{int(s['start'] // 60):02d}:{s['start'] % 60:05.2f}] {s['text']}"
                for s in heard.get("segments", [])
            ]
            (target / f"{stem}.txt").write_text("\n".join(phrases) + "\n", encoding="utf-8")
            words = sum(len(s.get("words", [])) for s in heard.get("segments", []))
            report.append(
                f"{label:<28} {model:<10} {result.get('gpu', '?'):<22} "
                f"{heard.get('language', '?'):<4} {words:>5} words  "
                f"{heard.get('seconds', 0):>6.1f} s on {heard.get('device', '?')}"
            )
    print("\n".join(["", *report, "", f"Transcripts are in {target}"]))
