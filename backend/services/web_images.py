"""Images as the browser is sent them: small WebP copies made with Pillow.

A song's cover art is kept as downloaded (a 1280x720 picture of 60 to 120 kB for a YouTube
upload), which is what exports draw. Lists and headers show it in a square of 48 to 96 px, so
`square_cover` makes the square they need, a few kB. `as_webp` turns the stage's backdrop
still, which FFmpeg writes as a PNG of the full frame, into a WebP a tenth of its size.

Both write beside their target and rename, so a request never reads a half-written file, and
both raise `ImageUnavailable` when Pillow cannot read the picture or was built without WebP;
the routes then send the file they started from.
"""

import os
import uuid
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

# The cover route offers two sides, 96 and 192 px: what a square of 48 to 96 px needs on an
# ordinary screen and on a dense one (the frontend names them in `utils/coverArt.ts`)
COVER_QUALITY = 80
# High enough that the stage preview and the exported frame cannot be told apart
STILL_QUALITY = 90
WEBP_EFFORT = 4


class ImageUnavailable(Exception):
    """The picture could not be read or written as WebP."""


def _save_webp(image: Image.Image, target: Path, quality: int) -> None:
    scratch = target.with_name(f"{target.stem}.{uuid.uuid4().hex[:8]}.tmp.webp")
    try:
        image.save(scratch, "WEBP", quality=quality, method=WEBP_EFFORT)
        os.replace(scratch, target)
    finally:
        scratch.unlink(missing_ok=True)


def square_cover(source: Path, side: int, target: Path) -> None:
    """Writes the middle square of the picture at source to target, `side` pixels a side (the
    picture's own short side when that is smaller: a cover is never enlarged). The middle
    square is what the lists show of a wide picture anyway (`object-cover`)."""
    try:
        with Image.open(source) as opened:
            image = ImageOps.exif_transpose(opened).convert("RGB")
            side = max(1, min(side, *image.size))
            square = ImageOps.fit(image, (side, side), Image.Resampling.LANCZOS)
            _save_webp(square, target, COVER_QUALITY)
    except (UnidentifiedImageError, OSError, ValueError, KeyError) as exc:
        raise ImageUnavailable(str(exc)) from exc


def as_webp(source: Path, target: Path, quality: int = STILL_QUALITY) -> None:
    """Writes the picture at source to target as WebP at its own size."""
    try:
        with Image.open(source) as opened:
            _save_webp(opened.convert("RGB"), target, quality)
    except (UnidentifiedImageError, OSError, ValueError, KeyError) as exc:
        raise ImageUnavailable(str(exc)) from exc
