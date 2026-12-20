#!/usr/bin/env bash
set -e

# YouTube Karaoke Studio Launcher Script
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

echo "=================================================="
echo "    🎤 Launching YouTube Karaoke Studio           "
echo "=================================================="

# Load local .env if present
if [ -f "$PROJECT_DIR/.env" ]; then
    echo "🔑 Loading environment from .env..."
    set -a
    source "$PROJECT_DIR/.env"
    set +a
fi

# 1. Verify FFmpeg installation
if ! command -v ffmpeg &> /dev/null; then
    echo "❌ Error: ffmpeg is not installed on this system."
    echo "Please install ffmpeg (e.g., sudo dnf install ffmpeg or sudo apt install ffmpeg)"
    exit 1
fi
echo "✅ FFmpeg detected: $(ffmpeg -version | head -n 1)"

# 2. Check Python environment
if [ -d "$PROJECT_DIR/venv" ]; then
    PYTHON="$PROJECT_DIR/venv/bin/python"
elif command -v python3.12 &> /dev/null; then
    echo "Creating virtual environment using python3.12..."
    python3.12 -m venv venv
    PYTHON="$PROJECT_DIR/venv/bin/python"
elif command -v python3 &> /dev/null; then
    echo "Creating virtual environment using python3..."
    python3 -m venv venv
    PYTHON="$PROJECT_DIR/venv/bin/python"
else
    echo "❌ Error: Python 3 is required."
    exit 1
fi

echo "✅ Using Python: $($PYTHON --version)"

# 3. Install Python dependencies on first run (and the optional ML extras when asked)
TORCH_INDEX_URL="${TORCH_INDEX_URL:-https://download.pytorch.org/whl/cpu}"

# Installs a requirements file at the versions the studio is tested with
# (backend/constraints.txt, made on Python 3.12). Where those cannot be installed (another
# Python, a platform a pinned release has no build for) it says so and installs the newest
# versions that fit instead, as it did before the file existed. PINNED_VERSIONS=0 skips the
# pinned try.
install_requirements() {
    if [ "${PINNED_VERSIONS:-1}" = "1" ]; then
        if "$PYTHON" -m pip install --extra-index-url "$TORCH_INDEX_URL" \
            -c backend/constraints.txt -r "$1"; then
            return 0
        fi
        echo "⚠️  The tested versions (backend/constraints.txt) could not be installed here;"
        echo "    installing the newest versions that fit instead."
    fi
    "$PYTHON" -m pip install --extra-index-url "$TORCH_INDEX_URL" -r "$1"
}

if ! "$PYTHON" -c "import fastapi, uvicorn, soundfile, demucs" &> /dev/null; then
    echo "📦 Installing Python dependencies (first run, this can take a while)..."
    "$PYTHON" -m pip install --upgrade pip
    install_requirements backend/requirements.txt
fi
if [ "${INSTALL_ML_EXTRAS:-0}" = "1" ] && ! "$PYTHON" -c "import audio_separator" &> /dev/null; then
    echo "📦 Installing optional ML extras for RoFormer separation..."
    install_requirements backend/requirements-ml.txt
fi

# 3b. yt-dlp has to keep up with YouTube: a copy a few months old stops downloading. Its
# version is the day it was released, so one more than a month old is upgraded here
# (YTDLP_UPGRADE=0 leaves it alone), with Deno and the challenge solver of the same release
# (see backend/requirements.txt). Without a network the installed copy stays
if [ "${YTDLP_UPGRADE:-1}" = "1" ] && "$PYTHON" -c "
import datetime, sys
from yt_dlp.version import __version__ as version
year, month, day = (int(part) for part in version.split('.')[:3])
sys.exit(0 if (datetime.date.today() - datetime.date(year, month, day)).days > 30 else 1)
" &> /dev/null; then
    echo "📦 Updating yt-dlp (the installed copy is over a month old, and YouTube changes often)..."
    "$PYTHON" -m pip install --quiet --upgrade "yt-dlp[default,deno]" \
        || echo "⚠️  Could not update yt-dlp; keeping the installed copy."
fi

# 4. Check and build frontend if needed
if [ ! -d "$PROJECT_DIR/frontend/dist" ] || [ "$PROJECT_DIR/frontend/src" -nt "$PROJECT_DIR/frontend/dist" ]; then
    echo "📦 Building frontend UI..."
    if command -v npm &> /dev/null; then
        (cd "$PROJECT_DIR/frontend" && npm install && npm run build)
    else
        echo "⚠️ Warning: npm not found. Frontend dist not built."
    fi
fi


# 5. Start FastAPI server
echo "🚀 Starting server at http://localhost:8000 ..."

# Attempt to open browser in background after 1.5 seconds
(sleep 2 && ($PYTHON -m webbrowser "http://localhost:8000" 2>/dev/null || xdg-open "http://localhost:8000" 2>/dev/null || true)) &

exec $PYTHON -m uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload --reload-dir "$PROJECT_DIR/backend"
