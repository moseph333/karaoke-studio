"""1080p60 MP4 karaoke video rendering engine orchestrating FFmpeg filters, background scaling, and progressive subtitle burn-in.

Every background feeds the filter graph at a genuine RENDER_FPS, so the lyric sweep is drawn for
each output frame. Still images (a custom image, or the song's blurred thumbnail) are processed
once before the render instead of on every frame. The generated styles (drifting art, aurora,
spectrum) are built in stage_backgrounds. With RENDER_REMOTE set, FFmpeg runs on a cloud CPU
(remote_render) and a failed or unavailable cloud render falls back to a local one. Every render
writes a sibling `<name>.part.mp4` that replaces the video only once the render succeeds, so a
failed or cancelled render leaves the previous video in place.
"""

import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

from backend.config import OUTPUT_DIR
from backend.services import look_backgrounds, remote_render, stage_backgrounds
from backend.services.ass_generator import (
    escape_ass_text,
    format_ass_time,
    generate_ass_content,
    generate_ass_subtitles,
    safe_time,
)
from backend.services.process_watchdog import ProcessWatchdog, duration_text

logger = logging.getLogger(__name__)


DEFAULT_BACKGROUND_COLOR = "0x0f111a"
# A local render is stopped when it runs longer than RENDER_TIMEOUT_SEC or reports no
# progress for RENDER_STALL_SEC (FFmpeg reports about twice a second while it encodes), so a
# hung FFmpeg gives its job slot back. 0 switches a limit off
RENDER_TIMEOUT_SEC = 14400.0
RENDER_STALL_SEC = 600.0


def _render_limit(name: str, default: float) -> float:
    try:
        value = float(os.getenv(name, ""))
    except ValueError:
        return default
    if value < 0:
        return default
    return value if value > 0 else float("inf")


def render_timeout_seconds() -> float:
    return _render_limit("RENDER_TIMEOUT_SEC", RENDER_TIMEOUT_SEC)


def render_stall_seconds() -> float:
    return _render_limit("RENDER_STALL_SEC", RENDER_STALL_SEC)


# Theme fonts shipped with the app (e.g. Sora for Afterglow) so renders match the stage
FONTS_DIR = Path(__file__).resolve().parents[1] / "assets" / "fonts"


def _escape_filter_path(path: str | Path) -> str:
    """A path escaped for an FFmpeg filter option value that the caller wraps in '...'.

    FFmpeg unescapes twice: the filter graph first, where nothing can be escaped inside
    quotes, so an apostrophe has to close them, stand outside as \\' and reopen them; then the
    option's value, where the colon and the apostrophe each need a backslash."""
    value = str(path).replace("\\", "/").replace(":", "\\:")
    return value.replace("'", "\\'\\''")


def ffmpeg_color(value: Any, default: str = DEFAULT_BACKGROUND_COLOR) -> str:
    """Converts a CSS hex color (#RRGGBB or RRGGBB) to FFmpeg's 0xRRGGBB form.

    Anything else falls back to ``default`` so user input never reaches the filter graph.
    """
    if not isinstance(value, str):
        return default
    hex_part = value.strip().lstrip("#")
    if re.fullmatch(r"[0-9a-fA-F]{6}", hex_part):
        return f"0x{hex_part.lower()}"
    return default


RENDER_FPS = 60
VIDEO_BACKGROUND_EXTS = frozenset({".mp4", ".webm"})
# The song's thumbnail as a background: blurred and darkened so the lyrics stand out
THUMBNAIL_LOOK = look_backgrounds.BLUR_LOOK


def encoder_preset() -> str:
    """libx264 preset: FFMPEG_PRESET, else veryfast (ultrafast under pytest)."""
    return os.environ.get(
        "FFMPEG_PRESET", "ultrafast" if "PYTEST_CURRENT_TEST" in os.environ else "veryfast"
    )


@dataclass(frozen=True)
class RenderBackground:
    """The filter graph's first input (a still image looped at RENDER_FPS, a looping video, a
    still decoded once for the drift, or a generated colour) and the chain that turns it into [bg]."""

    kind: str  # image | video | drift | color | generated
    path: Path | None = None
    graph: str = "[0:v]null[bg];"
    color: str = DEFAULT_BACKGROUND_COLOR
    # Size of the colour source when it differs from the output (generated styles draw small)
    size: tuple[int, int] | None = None

    def input_args(self, path_arg: str | None, width: int, height: int) -> list[str]:
        if self.kind == "image":
            return ["-loop", "1", "-framerate", str(RENDER_FPS), "-i", str(path_arg)]
        if self.kind == "video":
            return ["-stream_loop", "-1", "-i", str(path_arg)]
        if self.kind == "drift":
            # One frame: the graph's loop filter repeats it instead of decoding it every frame
            return ["-framerate", str(RENDER_FPS), "-i", str(path_arg)]
        w, h = self.size or (width, height)
        return ["-f", "lavfi", "-i", f"color=c={self.color}:s={w}x{h}:r={RENDER_FPS}"]


@dataclass(frozen=True)
class RenderJob:
    background: RenderBackground
    audio_path: Path
    ass_path: Path
    output_path: Path
    width: int
    height: int
    duration: float
    include_visualizer: bool = False
    # Where the look frames the picture (x, y, width, height), when it does
    picture: tuple[int, int, int, int] | None = None
    # The font files the subtitles need, which a cloud render must hold
    fonts: tuple[str, ...] = ()
    # A video in a look: its lyrics are drawn on frames already in the video's own colour
    # format, which costs FFmpeg less than drawing them on RGB frames and converting after
    look: bool = False
    # The visualizer's bars in the look's own colour (#rrggbb); without one, the cyan and
    # magenta they had before the looks
    visualizer_color: str | None = None


def _hex_color(value: Any) -> str | None:
    """A #rrggbb colour, or None for anything else."""
    text = str(value or "")
    return text.lower() if re.fullmatch(r"#[0-9a-fA-F]{6}", text) else None


def _fill(width: int, height: int) -> str:
    return f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height}"


def artwork_still(
    width: int, height: int, drift: bool = False, look_id: Any = None
) -> tuple[int, int, str]:
    """Size and chain that turn the song's thumbnail into its backdrop still: filled and treated
    the way the look treats cover art (blurred and darkened without one) at the output size,
    or at the larger overscan size the drift pans across. A look that frames its picture gets
    it set into the black frame (the drift's larger still is the picture alone, framed after
    the pan). The stage preview is served this same still (the backdrop route), so the two
    cannot look different."""
    look = look_backgrounds.look_for(look_id)
    rect = look_backgrounds.picture_rect(look, width, height)
    out_width, out_height = (rect[2], rect[3]) if rect else (width, height)
    if drift:
        out_width, out_height = stage_backgrounds.overscan_size(out_width, out_height)
    treatment = look_backgrounds.cover_chain(look) if look else THUMBNAIL_LOOK
    chain = ",".join(part for part in (_fill(out_width, out_height), treatment) if part)
    if rect and not drift:
        chain += "," + look_backgrounds.pad_to_frame(rect, width, height)
        out_width, out_height = width, height
    return out_width, out_height, chain


def render_still(source: Path, chain: str, target: Path) -> None:
    """Runs chain over one still image into target; raises RuntimeError when that fails."""
    cmd = ["ffmpeg", "-nostdin", "-y", "-loglevel", "error", "-i", str(source)]
    cmd += ["-vf", chain, "-frames:v", "1", str(target)]
    done = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if done.returncode != 0 or not target.is_file() or target.stat().st_size == 0:
        raise RuntimeError((done.stderr or "").strip()[-200:] or f"exit {done.returncode}")


def prepare_background(
    work_dir: Path,
    width: int,
    height: int,
    thumbnail_path: str | None,
    custom_bg_path: str | None,
    background_color: Any = None,
    background_style: Any = None,
    background_palette: Any = None,
    background_tone: Any = None,
    look_id: Any = None,
) -> RenderBackground:
    """A custom video loops and is resampled to RENDER_FPS; a custom image is processed once into
    work_dir. Otherwise the style decides: aurora and spectrum are generated over the stage
    colour, the song's thumbnail (treated the look's way, processed once) is still or drifting,
    and a song without one, or the plain style, gets the colour. With a look, an upload gets
    the look's dim or wash, and a look that frames its picture (Cinema) has every kind of
    picture set into its frame."""
    look = look_backgrounds.look_for(look_id)
    rect = look_backgrounds.picture_rect(look, width, height)
    inner_width, inner_height = (rect[2], rect[3]) if rect else (width, height)
    framed = "," + look_backgrounds.pad_to_frame(rect, width, height) if rect else ""
    fill = _fill(inner_width, inner_height)
    if custom_bg_path and os.path.exists(custom_bg_path):
        source = Path(custom_bg_path)
        treated = look_backgrounds.upload_chain(look) if look else ""
        treated = f",{treated}" if treated else ""
        if source.suffix.lower() in VIDEO_BACKGROUND_EXTS:
            return RenderBackground(
                "video", source, f"[0:v]{fill},fps={RENDER_FPS}{treated}{framed}[bg];"
            )
        return _still_background(source, f"{fill}{treated}{framed}", work_dir)
    style = stage_backgrounds.normalize_style(background_style)
    color = ffmpeg_color(background_color)
    if style in stage_backgrounds.GENERATED_STYLES:
        generated = _generated_background(
            style, inner_width, inner_height, color, background_palette, background_tone
        )
        return _framed_graph(generated, framed)
    if style != "color" and thumbnail_path and os.path.exists(thumbnail_path):
        if style == "drift":
            drifting = _drift_background(
                Path(thumbnail_path), inner_width, inner_height, work_dir, look_id
            )
            return _framed_graph(drifting, framed)
        _, _, chain = artwork_still(width, height, look_id=look_id)
        return _still_background(Path(thumbnail_path), chain, work_dir)
    return RenderBackground("color", color=color)


def _framed_graph(background: RenderBackground, framed: str) -> RenderBackground:
    """The background with its picture set into the look's frame (unchanged without one)."""
    if not framed or not background.graph.endswith("[bg];"):
        return background
    graph = background.graph.removesuffix("[bg];")
    graph = graph.removesuffix("null") if graph.endswith("]null") else graph + ","
    return replace(background, graph=f"{graph}{framed.lstrip(',')}[bg];")


def _generated_background(
    style: str, width: int, height: int, color: str, palette: Any, tone: Any
) -> RenderBackground:
    colours = stage_backgrounds.normalize_palette(palette)
    light = stage_backgrounds.is_light_tone(tone)
    if style == "aurora":
        graph = stage_backgrounds.aurora_graph(width, height, colours, light)
    else:
        graph = stage_backgrounds.spectrum_graph(width, height, color, colours, light, RENDER_FPS)
    size = stage_backgrounds.low_res_size(width, height)
    return RenderBackground("generated", graph=graph, color=color, size=size)


def _still_background(source: Path, chain: str, work_dir: Path) -> RenderBackground:
    """Runs chain over a still image once instead of on every frame; when that fails the
    image is processed per frame instead."""
    target = work_dir / "background.png"
    try:
        render_still(source, chain, target)
        return RenderBackground("image", target)
    except Exception as exc:  # only an optimisation: fall back to the per-frame chain
        reason = str(exc)
    logger.warning(f"Could not prepare the background once ({reason}); processing it per frame")
    return RenderBackground("image", source, f"[0:v]{chain}[bg];")


def _drift_background(
    source: Path, width: int, height: int, work_dir: Path, look_id: Any = None
) -> RenderBackground:
    """The thumbnail processed once at the overscan size, then panned each frame; when that step
    fails the thumbnail is processed per frame before the pan. ``width`` and ``height`` are the
    picture's (the whole frame unless the look frames it)."""
    look = look_backgrounds.look_for(look_id)
    over_width, over_height = stage_backgrounds.overscan_size(width, height)
    treatment = look_backgrounds.cover_chain(look) if look else THUMBNAIL_LOOK
    chain = ",".join(part for part in (_fill(over_width, over_height), treatment) if part)
    target = work_dir / "background.png"
    try:
        render_still(source, chain, target)
        graph = stage_backgrounds.drift_graph(width, height, RENDER_FPS)
        return RenderBackground("drift", target, graph)
    except Exception as exc:  # only an optimisation: fall back to the per-frame chain
        reason = str(exc)
    logger.warning(f"Could not prepare the drifting background ({reason}); processing it per frame")
    crop = stage_backgrounds.drift_crop(width, height)
    return RenderBackground("image", source, f"[0:v]{chain},{crop}[bg];")


def ffmpeg_args(
    job: RenderJob,
    bg_arg: str | None,
    audio_arg: str,
    ass_arg: str,
    fonts_dir: str | Path | None,
    output_arg: str,
) -> list[str]:
    """FFmpeg arguments (without the program name) for one render. The paths are local ones,
    or the names a cloud render uploads the files under."""
    subtitles = f"subtitles='{_escape_filter_path(ass_arg)}'"
    if fonts_dir:
        subtitles += f":fontsdir='{_escape_filter_path(fonts_dir)}'"
    bg = job.background
    convert = "format=yuv420p," if job.look else ""
    if job.include_visualizer:
        vis_h = 240
        bar = job.visualizer_color
        colors = f"0x{bar[1:]}|0x{bar[1:]}" if bar else "cyan|magenta"
        # The bars sit on the bottom edge of the picture (of the frame, unless the look
        # frames its picture)
        bottom = f"{job.picture[1] + job.picture[3]}" if job.picture else "H"
        graph = (
            f"{bg.graph}"
            f"[1:a]showfreqs=s={job.width}x{vis_h}:mode=bar:fscale=log:colors={colors}[vis];"
            f"[bg][vis]overlay=0:{bottom}-{vis_h}:format=auto[bgvis];"
            f"[bgvis]{convert}{subtitles}[v]"
        )
    else:
        graph = f"{bg.graph}[bg]{convert}{subtitles}[v]"
    return [
        "-y",
        "-loglevel",
        "warning",
        "-progress",
        "pipe:1",
        "-nostats",
        *bg.input_args(bg_arg, job.width, job.height),
        "-i",
        audio_arg,
        "-filter_complex",
        graph,
        "-map",
        "[v]",
        "-map",
        "1:a",
        "-c:v",
        "libx264",
        "-preset",
        encoder_preset(),
        "-crf",
        "18",
        "-r",
        str(RENDER_FPS),
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "320k",
        "-shortest",
        *(["-t", str(job.duration)] if job.duration and job.duration > 0 else []),
        output_arg,
    ]


class RenderProgress:
    """Turns FFmpeg -progress key=value lines into throttled (percent, detail, eta) updates."""

    def __init__(self, duration: float, callback: Any | None, where: str = ""):
        self.duration = duration
        self.callback = callback
        self.where = where
        self.frame = 0
        self.fps = 0.0
        self.speed = 1.0
        self.out_time = 0.0
        self.last_callback = 0.0

    def feed(self, line: str) -> None:
        line = line.strip()
        if not line or "=" not in line:
            return
        key, _, val = line.partition("=")
        key = key.strip()
        val = val.strip()

        if key == "frame":
            try:
                self.frame = int(val)
            except ValueError:
                pass
        elif key == "fps":
            try:
                self.fps = float(val)
            except ValueError:
                pass
        elif key == "speed":
            try:
                self.speed = float(val.replace("x", "").strip())
            except ValueError:
                pass
        elif key in ("out_time_us", "out_time_ms"):
            try:
                # In FFmpeg -progress output, both out_time_us and out_time_ms are in microseconds
                self.out_time = float(val) / 1_000_000
            except ValueError:
                pass
        elif key == "progress" and val in ("continue", "end"):
            now = time.time()
            if now - self.last_callback >= 0.25 or val == "end":
                self.last_callback = now
                eff_time = self.out_time if self.out_time > 0 else (self.frame / RENDER_FPS)
                pct = (
                    100.0
                    if val == "end"
                    else min(99.0, max(0.0, (eff_time / self.duration) * 100.0))
                )
                eta_sec = None
                if val != "end" and self.speed > 0.05 and self.duration > eff_time:
                    eta_sec = max(0, int((self.duration - eff_time) / self.speed))
                detail = (
                    f"Encoding 1080p60{self.where}: frame {self.frame} "
                    f"({self.fps:.0f} fps, {self.speed:.1f}x speed)"
                )
                if self.callback:
                    self.callback(pct, detail, eta_sec)


class VideoRenderer:
    _safe_time = staticmethod(safe_time)
    _format_ass_time = staticmethod(format_ass_time)
    _escape_ass_text = staticmethod(escape_ass_text)

    def __init__(self, output_dir: Path = OUTPUT_DIR):
        self.output_dir = output_dir
        self.output_dir.mkdir(parents=True, exist_ok=True)

    def generate_ass_content(
        self,
        lines: list[dict[str, Any]],
        aspect_ratio: str = "16:9",
        theme_id: str | None = None,
        primary_color: str | None = None,
        secondary_color: str | None = None,
        title: str = "",
        style_config: dict[str, Any] | None = None,
        font_size_scale: float = 1.0,
        include_countdown: bool = True,
        chords: list[dict[str, Any]] | None = None,
        include_chords: bool = False,
        semitones: int = 0,
        key: str | None = None,
        sync_mode: str = "word",
        *,
        singer2_color: str | None = None,
        both_color: str | None = None,
        song_duration: float | None = None,
        card_title: str | None = None,
        card_artist: str | None = None,
        part_names: dict[str, str] | None = None,
        frame: str = "video",
    ) -> str:
        """The subtitle file of a song in a stage look (ass_generator.generate_ass_content)."""
        return generate_ass_content(
            lines=lines,
            aspect_ratio=aspect_ratio,
            theme_id=theme_id,
            primary_color=primary_color,
            secondary_color=secondary_color,
            singer2_color=singer2_color,
            both_color=both_color,
            title=title,
            style_config=style_config,
            font_size_scale=font_size_scale,
            include_countdown=include_countdown,
            chords=chords,
            include_chords=include_chords,
            semitones=semitones,
            key=key,
            sync_mode=sync_mode,
            song_duration=song_duration,
            card_title=card_title,
            card_artist=card_artist,
            part_names=part_names,
            frame=frame,
        )

    def generate_ass_subtitles(
        self,
        lines: list[dict[str, Any]],
        output_ass_path: Path,
        style_config: dict[str, Any] | None = None,
        aspect_ratio: str = "16:9",
        theme_id: str | None = None,
        primary_color: str | None = None,
        secondary_color: str | None = None,
        title: str = "",
        include_countdown: bool = True,
        chords: list[dict[str, Any]] | None = None,
        include_chords: bool = False,
        semitones: int = 0,
        key: str | None = None,
        sync_mode: str = "word",
        *,
        singer2_color: str | None = None,
        both_color: str | None = None,
        font_size_scale: float = 1.0,
        song_duration: float | None = None,
        card_title: str | None = None,
        card_artist: str | None = None,
        part_names: dict[str, str] | None = None,
        frame: str = "video",
    ) -> str:
        """Writes that subtitle file to ``output_ass_path``."""
        return generate_ass_subtitles(
            lines=lines,
            output_ass_path=output_ass_path,
            style_config=style_config,
            aspect_ratio=aspect_ratio,
            theme_id=theme_id,
            primary_color=primary_color,
            secondary_color=secondary_color,
            singer2_color=singer2_color,
            both_color=both_color,
            title=title,
            font_size_scale=font_size_scale,
            include_countdown=include_countdown,
            chords=chords,
            include_chords=include_chords,
            semitones=semitones,
            key=key,
            sync_mode=sync_mode,
            song_duration=song_duration,
            card_title=card_title,
            card_artist=card_artist,
            part_names=part_names,
            frame=frame,
        )

    def render_video(
        self,
        audio_path: str,
        ass_subtitles_path: str,
        output_mp4_path: Path,
        thumbnail_path: str | None = None,
        custom_bg_path: str | None = None,
        title: str = "Karaoke Track",
        artist: str = "Artist",
        aspect_ratio: str = "16:9",
        duration: float | None = None,
        progress_callback: Any | None = None,
        cancel_event: Any | None = None,
        include_visualizer: bool = False,
        include_chords: bool = False,
        semitones: int = 0,
        **kwargs: Any,
    ) -> str:
        """Synthesizes final karaoke video using FFmpeg and libass.

        Streams FFmpeg output with -progress pipe:1 to calculate real-time percentage and ETA.
        Supports cancellation via cancel_event and optional beat-reactive audio visualizer.
        Renders on a cloud CPU when RENDER_REMOTE is set, falling back to a local render.
        Both write `<name>.part.mp4` next to output_mp4_path, which is moved into place only
        when the render succeeds and is removed otherwise, so a failed or cancelled render
        keeps the previous video.
        """
        width, height = (1080, 1920) if aspect_ratio == "9:16" else (1920, 1080)

        # If duration was not provided, probe audio file
        if not duration or duration <= 0:
            try:
                import soundfile as sf

                info = sf.info(audio_path)
                duration = float(info.duration)
            except Exception:
                logger.warning(
                    f"Could not read the length of {Path(audio_path).name}; assuming 200 s",
                    exc_info=True,
                )
                duration = 200.0  # safe fallback if probe fails

        output = Path(output_mp4_path)
        # Keeps the .mp4 suffix so FFmpeg still picks the MP4 muxer
        part = output.with_suffix(".part" + output.suffix)
        work_dir = Path(tempfile.mkdtemp(prefix="karaoke-render-"))
        try:
            job = RenderJob(
                background=prepare_background(
                    work_dir,
                    width,
                    height,
                    thumbnail_path,
                    custom_bg_path,
                    kwargs.get("background_color"),
                    kwargs.get("background_style"),
                    kwargs.get("background_palette"),
                    kwargs.get("background_tone"),
                    kwargs.get("look_id"),
                ),
                audio_path=Path(audio_path),
                ass_path=Path(ass_subtitles_path),
                output_path=part,
                width=width,
                height=height,
                picture=look_backgrounds.picture_rect(
                    look_backgrounds.look_for(kwargs.get("look_id")), width, height
                ),
                duration=duration,
                include_visualizer=include_visualizer,
                fonts=tuple(kwargs.get("fonts") or ()),
                look=bool(kwargs.get("look_id")),
                visualizer_color=_hex_color(kwargs.get("visualizer_color")),
            )
            if not (
                remote_render.enabled()
                and self._render_remote(job, progress_callback, cancel_event)
            ):
                self._render_local(job, progress_callback, cancel_event)
            os.replace(part, output)
            return str(output)
        finally:
            try:
                part.unlink(missing_ok=True)
            except OSError:
                # Must not hide the render's own error; a leftover is swept at startup
                pass
            shutil.rmtree(work_dir, ignore_errors=True)

    def _render_remote(self, job: RenderJob, progress_callback, cancel_event) -> bool:
        """Renders on the cloud CPU; False means the caller should render locally instead."""
        files: dict[str, Path] = {}
        bg_arg = None
        if job.background.path is not None:
            bg_arg = f"background{job.background.path.suffix.lower() or '.png'}"
            files[bg_arg] = job.background.path
        audio_arg = f"audio{job.audio_path.suffix.lower() or '.wav'}"
        files[audio_arg] = job.audio_path
        files["subtitles.ass"] = job.ass_path
        args = ffmpeg_args(
            job,
            bg_arg,
            audio_arg,
            "subtitles.ass",
            remote_render.FONTS_DIR,
            remote_render.OUTPUT_NAME,
        )
        progress = RenderProgress(job.duration, progress_callback, where=" on a cloud CPU")

        def report(detail: str) -> None:
            if progress_callback:
                progress_callback(0.0, detail, None)

        report("Waiting for a cloud CPU…")
        try:
            remote_render.render(
                files,
                args,
                job.output_path,
                progress.feed,
                cancel_event,
                on_started=lambda: report("Rendering on a cloud CPU…"),
                fonts=list(job.fonts),
                on_waiting=lambda waited: report(f"Waiting for a cloud CPU… {waited:.0f} s"),
            )
            return True
        except remote_render.RenderCancelled as exc:
            raise RuntimeError("Video rendering was cancelled by user") from exc
        except (RuntimeError, OSError) as exc:
            if cancel_event is not None and cancel_event.is_set():
                raise RuntimeError("Video rendering was cancelled by user") from exc
            logger.warning(f"Cloud render failed, rendering here instead: {exc}")
            report("Cloud render unavailable, rendering here…")
            return False

    def _render_local(self, job: RenderJob, progress_callback, cancel_event) -> None:
        bg_arg = str(job.background.path) if job.background.path is not None else None
        cmd = [
            "ffmpeg",
            *ffmpeg_args(
                job,
                bg_arg,
                str(job.audio_path),
                str(job.ass_path),
                FONTS_DIR if FONTS_DIR.is_dir() else None,
                str(job.output_path),
            ),
        ]

        logger.info(f"Rendering video with FFmpeg: {' '.join(cmd)}")
        # FFmpeg echoes file names and metadata in whatever bytes they hold: decode them
        # leniently, whatever the container's locale, so odd bytes cannot stop the render
        process = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )

        stderr_lines: list[str] = []

        def _drain_stderr():
            if process.stderr:
                try:
                    for err_line in process.stderr:
                        stderr_lines.append(err_line)
                except Exception:
                    pass

        stderr_thread = threading.Thread(target=_drain_stderr, daemon=True)
        stderr_thread.start()
        progress = RenderProgress(job.duration, progress_callback)
        # Stops FFmpeg on a cancel, at the time limit, or when it stops reporting: the loop
        # below only looks at the cancel when FFmpeg prints a line, and a hung one never does
        watchdog = ProcessWatchdog(
            process,
            cancel_event,
            render_timeout_seconds(),
            render_stall_seconds(),
            label="video render",
        )
        watchdog.start()

        try:
            for line in process.stdout:
                watchdog.touch()
                if cancel_event and cancel_event.is_set():
                    logger.warning("Video rendering cancelled by user.")
                    raise RuntimeError("Video rendering was cancelled by user")
                progress.feed(line)

            process.wait()

        finally:
            watchdog.halt()
            # Also on a cancel or a failing progress callback: never leave FFmpeg running
            if process.poll() is None:
                try:
                    process.terminate()
                    process.wait(timeout=2)
                except (subprocess.TimeoutExpired, Exception):
                    try:
                        process.kill()
                        process.wait(timeout=1)
                    except Exception:
                        pass
            if hasattr(process, "stdout") and process.stdout and hasattr(process.stdout, "close"):
                try:
                    process.stdout.close()
                except Exception:
                    pass
            if hasattr(process, "stderr") and process.stderr and hasattr(process.stderr, "close"):
                try:
                    process.stderr.close()
                except Exception:
                    pass
            stderr_thread.join(timeout=1.0)

        if watchdog.reason == "cancelled":
            raise RuntimeError("Video rendering was cancelled by user")
        if watchdog.reason == "timeout":
            limit = duration_text(watchdog.timeout_s)
            raise RuntimeError(f"The video render was stopped after {limit} (RENDER_TIMEOUT_SEC)")
        if watchdog.reason == "stalled":
            limit = duration_text(watchdog.stall_s)
            raise RuntimeError(
                f"The video render was stopped: FFmpeg reported no progress for {limit} "
                "(RENDER_STALL_SEC)"
            )
        if process.returncode != 0:
            stderr_out = "".join(stderr_lines).strip()
            logger.error(f"Video rendering failed: {stderr_out}")
            raise RuntimeError(f"FFmpeg video render error: {stderr_out}")


__all__ = [
    "RENDER_FPS",
    "RenderBackground",
    "RenderJob",
    "RenderProgress",
    "VideoRenderer",
    "artwork_still",
    "encoder_preset",
    "escape_ass_text",
    "ffmpeg_args",
    "format_ass_time",
    "generate_ass_content",
    "generate_ass_subtitles",
    "prepare_background",
    "render_still",
    "safe_time",
]
