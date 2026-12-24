"""Show API router: the YouTube karaoke videos a host screen queues for the stage window
(see ``services/show_videos``) and the search that finds them (``services/show_search``),
the roulette's draw (``services/show_roulette``), the requests for songs the host could not
find (see ``services/show_requests``), and the night itself (see ``services/show_night``):
the copy of the queue the host screen saves, which screen is the host, and what guests do
from their phones with the venue's code (see ``show_join``): sign up, take a sign-up back,
sing another song in the place they hold or let the next singer go first (both done by the
host screen, as a song taken back is), read roughly how long their wait is
(``services/show_wait``), and ask for a song that could not be found. A venue's do-not-play list (see ``services/show_blocklist``) is
kept by the host and holds for its guests: what is on it they are not offered, and cannot
sign up or ask for. What the room's shows have sung, night by night, is read back from
``services/show_history``: all of it by the host, and by a guest only the songs their own
phone signed up for and the room's most sung, with no names, and the songs they sang
tonight, which their phone draws as a setlist to keep. A host runs the show from a phone
through ``services/show_remote``: the phone reads the night and leaves commands, which the
host screen collects with its heartbeat. While somebody sings, guests cheer from their
phones (``services/show_cheers``): the host screen collects the cheers for the stage window.
A guest loves the song on stage and finds it again later; its singer is told how many people
loved it, never who (``services/show_loves``)."""

import logging
import re
import shutil
import threading

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Path, Query, Request
from fastapi.responses import FileResponse, JSONResponse

from backend import config, show_join
from backend.auth import get_client_ip
from backend.background_jobs import run_job
from backend.project_store import (
    DATA_DIR,
    PROJECTS_LOCK,
    SAVE_FAILED_DETAIL,
    ensure_free_space,
    find_project,
)
from backend.schemas import (
    ShowBlockCreate,
    ShowCheers,
    ShowCheersCollect,
    ShowGuestRequest,
    ShowGuestSearch,
    ShowHostBeat,
    ShowLove,
    ShowMusicAdd,
    ShowMusicAddAll,
    ShowMusicClosing,
    ShowMusicSearch,
    ShowNightSave,
    ShowRemoteCommand,
    ShowRouletteDraw,
    ShowSignUp,
    ShowSignUpLater,
    ShowSignupsTaken,
    ShowSongChange,
    ShowSongSource,
    ShowVideoMark,
    ShowVideoSearch,
    ShowWalkUpSet,
    SongRequestCreate,
)
from backend.services import (
    show_blocklist,
    show_cheers,
    show_history,
    show_loves,
    show_music,
    show_night,
    show_playlists,
    show_remote,
    show_requests,
    show_roulette,
    show_search,
    show_singers,
    show_stats,
    show_video_memory,
    show_videos,
    song_search,
    youtube_health,
)
from backend.services.downloader import TrackDownloader
from backend.update_drain import ensure_not_draining

logger = logging.getLogger("karaoke_backend")

router = APIRouter(tags=["show"])

DOWNLOADS_OFF_DETAIL = "This server does not keep copies of videos."
NO_SONG_DETAIL = "Type the song to ask for."
NO_WORDS_DETAIL = "Type the song to look for."
SEARCH_FAILED_DETAIL = "The search did not answer. Try again in a moment."
# When YouTube has refused search after search (``youtube_health``), trying again is no
# advice: the answer says whose fault it is and what still works tonight
YOUTUBE_REFUSING_DETAIL = (
    "YouTube is not answering this server right now, so videos cannot be searched. "
    "Songs from the Library still play, and so does a pasted YouTube link."
)
YOUTUBE_REFUSING_GUEST_DETAIL = (
    "YouTube is not answering this server right now, so videos cannot be searched. "
    "Pick one of the songs made here instead, or tell the host what you want to sing."
)


def _video_id(raw: str) -> str:
    """The id itself, nothing else: it names a file in the data folder."""
    video_id = TrackDownloader.extract_video_id(raw)
    if not video_id or video_id != raw:
        raise HTTPException(status_code=404, detail="That is not a YouTube video id.")
    return video_id


SEARCH_BUSY_DETAIL = "A lot of people are searching just now. Try again in a moment."


def _karaoke_videos(typed: str, more: bool, *, guest: bool = False) -> dict:
    """What both searches answer: the karaoke videos YouTube lists for the typed song. A
    guest is not shown the ones a host disliked, and is answered 429 when too many guests
    are searching YouTube at once."""
    words = show_requests.clean(typed, 120)
    if len(words) < 2:
        raise HTTPException(status_code=422, detail=NO_WORDS_DETAIL)
    try:
        found: dict = {"results": show_search.find(words, more=more, guest=guest)}
        if not guest:
            # The host is told while picking, not one failed singer at a time
            found["copies_failing"] = youtube_health.is_failing("video")
        return found
    except show_search.Busy as e:
        raise HTTPException(
            status_code=429, detail=SEARCH_BUSY_DETAIL, headers={"Retry-After": "5"}
        ) from e
    except Exception as e:
        logger.exception("A show's video search failed")
        detail = SEARCH_FAILED_DETAIL
        if youtube_health.is_failing("search"):
            detail = YOUTUBE_REFUSING_GUEST_DETAIL if guest else YOUTUBE_REFUSING_DETAIL
        raise HTTPException(status_code=502, detail=detail) from e


@router.post("/api/show/videos/search", summary="Karaoke videos for a typed song")
def search_show_videos(req: ShowVideoSearch):
    """Karaoke videos on YouTube for the typed song ("karaoke" is added to the words), for
    the host screen's Add a singer: `results`, each an `id`, `title`, `artist` (the channel,
    "" when YouTube did not name it), `duration`, `thumbnail`, `views`, whether its title or
    channel calls it `karaoke`, and `notes`, the few words its title says about the version
    ("Lower key", "Piano", "One part of a duet"). Videos not called karaoke come last;
    recordings over twenty minutes are left out. `more` lists twice as many. 502 when
    YouTube could not be searched."""
    return _karaoke_videos(req.query, req.more)


NOTHING_TO_DRAW_DETAIL = (
    "The wheel has no song left: every one is in the queue already or on the do-not-play list."
)
NO_LIBRARY_SONG_DETAIL = (
    "The wheel holds the library alone, and has no song left: the library has no finished "
    "song that is not in the queue already or on the do-not-play list."
)
NO_SONG_DRAWN_DETAIL = "The wheel found no song this time. Try again in a moment."


@router.post("/api/show/roulette", summary="Draw a song for a singer who lets the wheel pick")
def draw_roulette_song(req: ShowRouletteDraw):
    """Karaoke roulette: draws a song for a singer of the room's night, for the host screen
    to queue without telling anybody which (see `services/show_roulette`). The wheel holds
    what `wheel` says: the studio's list of songs everybody knows, each sung to a karaoke
    video found on YouTube (`videos`, and what it holds when `wheel` is left out), the
    library's finished songs (`library`), or `both` with even odds between the two; never a
    song or an artist on the room's do-not-play list, and never one of `exclude`, the keys
    of what tonight's queue already holds. Answers the song's `key`, the `song` as the wheel
    names it (`title`, `artist`), the queue `source` that sings it and the `reel`, a few
    songs the wheel passes before it stops. It changes nothing on the server. 409 when no
    song is left to draw; 502 when no karaoke video was found for the songs tried and the
    wheel has no library song to draw instead."""
    try:
        return show_roulette.draw(req.room, frozenset(req.exclude), wheel=req.wheel)
    except show_roulette.NothingToDraw as e:
        detail = (
            NO_LIBRARY_SONG_DETAIL if req.wheel == show_roulette.LIBRARY else NOTHING_TO_DRAW_DETAIL
        )
        raise HTTPException(status_code=409, detail=detail) from e
    except show_roulette.SearchAway as e:
        raise HTTPException(status_code=502, detail=NO_SONG_DRAWN_DETAIL) from e


@router.put("/api/show/videos/{video_id}/mark", summary="Like or dislike a karaoke video")
def mark_show_video(video_id: str, req: ShowVideoMark):
    """A host's verdict on a video, for this studio: `mark` is `like` (it is listed first
    the next time its song is searched for), `dislike` (listed last on the host screen, and
    not shown to guests) or null, which takes the mark off. `title` and `channel` are kept
    with it. Answers `here`, what is now remembered of the video (`plays`, `last_played`,
    `mark`), or null when that is nothing. 409 when as many videos are marked as are kept,
    507 on a full disk."""
    vid = _video_id(video_id)
    try:
        return {"here": show_video_memory.mark(vid, req.mark, req.title, req.channel)}
    except show_video_memory.MarksFull as e:
        raise HTTPException(status_code=409, detail=show_video_memory.FULL_DETAIL) from e
    except OSError as e:
        logger.error(f"Could not save a show video's mark: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e


@router.get("/api/show/videos/{video_id}", summary="Whether a karaoke video can play on stage")
def show_video(video_id: str):
    """Whether YouTube's embedded player plays the video (`embeddable`: true, false when its
    uploader turned embedding off, null when YouTube could not be asked), and where the
    server's own copy of it stands: `status` is `none`, `fetching` (with `progress`),
    `ready` (with the `url` to play) or `failed` (with `error`). `downloads` says whether
    this server keeps copies at all."""
    return show_videos.status(_video_id(video_id))


@router.post(
    "/api/show/videos/{video_id}/fetch",
    summary="Keep a copy of a karaoke video that cannot be embedded",
)
def fetch_show_video(video_id: str, bg_tasks: BackgroundTasks):
    """Downloads the video in the background so the stage can play it as a file. Answers like
    `GET /api/show/videos/{video_id}`; poll that until `status` is `ready` or `failed`. A
    video that has a copy, or is being fetched, starts nothing."""
    import backend.main as main_mod

    vid = _video_id(video_id)
    if not show_videos.downloads_enabled():
        raise HTTPException(status_code=409, detail=DOWNLOADS_OFF_DETAIL)
    if not show_videos.has_copy(vid):
        ensure_free_space()
        # An update that is waiting for a night to end must not stop the night's own videos
        if not show_night.active():
            ensure_not_draining()
        if show_videos.claim_fetch(vid):
            with PROJECTS_LOCK:
                main_mod.active_cancellations[f"{vid}{show_videos.CANCEL_SUFFIX}"] = (
                    threading.Event()
                )
            bg_tasks.add_task(run_job, show_videos.run_fetch, vid)
    return show_videos.status(vid, check_embed=False)


@router.get("/api/show/videos/{video_id}/file", summary="The server's copy of a karaoke video")
def show_video_file(video_id: str):
    """The MP4 kept for a video (ranges are served, so the stage can seek). 404 until
    `status` is `ready`."""
    vid = _video_id(video_id)
    if not show_videos.has_copy(vid):
        raise HTTPException(status_code=404, detail="There is no copy of that video.")
    show_videos.touch(vid)
    return FileResponse(
        show_videos.video_file(vid), media_type="video/mp4", headers={"Cache-Control": "no-cache"}
    )


@router.get("/api/show/requests", summary="The songs a show asked for")
def song_requests():
    """The songs hosts could not find, waiting for the owner to make them, the latest asked
    for first: each has an `id`, the `song` as typed, the `singers` who asked, the `show` it
    was last asked at, how many times it was asked for (`count`) and when it last was
    (`requested_at`, seconds since 1970)."""
    return {"requests": show_requests.listing()}


@router.post("/api/show/requests", summary="Ask for a song the show could not find")
def request_song(req: SongRequestCreate):
    """Files a request for a song, for the owner to make later; nothing is made by itself.
    A song already asked for is counted once more. Answers the `request` and the whole list
    (`requests`). 422 without a song, 409 when the list is full, 507 on a full disk."""
    song = show_requests.clean(req.song, show_requests.SONG_MAX)
    if not song:
        raise HTTPException(status_code=422, detail=NO_SONG_DETAIL)
    try:
        entry = show_requests.add(song, req.singer or "", req.show or "")
    except show_requests.RequestsFull as e:
        raise HTTPException(status_code=409, detail=show_requests.FULL_DETAIL) from e
    except OSError as e:
        logger.error(f"Could not save a song request: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    return {"request": entry, "requests": show_requests.listing()}


@router.delete("/api/show/requests/{request_id}", summary="Take a song off the request list")
def remove_song_request(request_id: str):
    """Removes a request, once its song is made or will not be. The studio's own: a show
    sign-in cannot. Answers the list that is left. 404 for a request that is not there."""
    try:
        removed = show_requests.remove(request_id)
    except OSError as e:
        logger.error(f"Could not save the song requests: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    if not removed:
        raise HTTPException(status_code=404, detail="That request is not on the list.")
    return {"requests": show_requests.listing()}


ROOM = Query("main", pattern=show_night.ROOM_PATTERN, description="The show's room")

# --- The venue's do-not-play list ----------------------------------------------------------

NO_WORDS_TO_BLOCK_DETAIL = "Type the artist or the song."


@router.get("/api/show/blocklist", summary="The artists and songs a venue does not take")
def read_blocklist(room: str = ROOM):
    """The room's do-not-play list (`blocked`), by its words: each entry has an `id`, a
    `kind` (`artist` or `song`), the `words` as typed and when it was added (`added_at`,
    seconds since 1970). `limit` is how many entries a list takes. Guests never read it:
    what is on it is left out of what they are offered."""
    return {"blocked": show_blocklist.listing(room), "limit": show_blocklist.MAX_ENTRIES}


@router.post("/api/show/blocklist", summary="Put an artist or a song on the do-not-play list")
def add_to_blocklist(req: ShowBlockCreate):
    """Adds an artist or a song to the room's list. From then on a guest is not offered a
    karaoke video or a library song that matches it, cannot sign up for one and cannot ask
    for one; the host screen marks them and still takes them. One that is on the list
    already is answered as it is. Answers the `entry` and the whole list (`blocked`). 422
    for words with no letter or digit, 409 when the list is full, 507 on a full disk."""
    try:
        entry = show_blocklist.add(req.kind, req.words, req.room)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=NO_WORDS_TO_BLOCK_DETAIL) from e
    except show_blocklist.ListFull as e:
        raise HTTPException(status_code=409, detail=show_blocklist.FULL_DETAIL) from e
    except OSError as e:
        logger.error(f"Could not save the do-not-play list: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    return {"entry": entry, "blocked": show_blocklist.listing(req.room)}


@router.delete(
    "/api/show/blocklist/{entry_id}", summary="Take an artist or a song off the do-not-play list"
)
def remove_from_blocklist(entry_id: str, room: str = ROOM):
    """Removes an entry: guests are offered what it named again. Answers the list that is
    left (`blocked`). 404 for an entry that is not on the room's list, 507 on a full disk."""
    try:
        removed = show_blocklist.remove(entry_id, room)
    except OSError as e:
        logger.error(f"Could not save the do-not-play list: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    if not removed:
        raise HTTPException(status_code=404, detail="That is not on the list.")
    return {"blocked": show_blocklist.listing(room)}


# --- The venue's house music ---------------------------------------------------------------

NO_TITLE_DETAIL = "Pick a song to add."
TOO_LONG_DETAIL = "That recording is too long for the list. Pick the song itself."
NOT_ON_MUSIC_LIST_DETAIL = "That song is not on the list."
NO_COPIES_DETAIL = "This server keeps no copies, so it has no house music."
NO_RECORDING_DETAIL = "That song has no recording yet."
NO_WALKUP_DETAIL = "Name the singer and pick a song."
NOT_A_WALKUP_DETAIL = "That walk-up song is not there any more."
TRACK_ID = show_music.TRACK_ID_PATTERN
# Songs a search for the house music lists
MUSIC_RESULTS = 8


def _music(room: str) -> dict:
    return {
        **show_music.listing(room),
        "limit": show_music.MAX_TRACKS,
        "downloads": show_videos.downloads_enabled(),
    }


def _start_music_fetch(room: str, track_ids: list[str], bg_tasks: BackgroundTasks) -> None:
    """Queues the songs whose recordings are to be found, and starts the job that works
    through the queue unless one runs."""
    import backend.main as main_mod

    for track_id in track_ids:
        show_music.claim_fetch(room, track_id)
    if not show_music.claim_worker():
        return
    with PROJECTS_LOCK:
        main_mod.active_cancellations[show_music.WORKER_KEY] = threading.Event()
    bg_tasks.add_task(run_job, show_music.run_queue)


def _found(room: str, songs: list[dict]) -> list[dict]:
    """Songs to add, each with whether the room's list has it already."""
    have = show_music.listed(room)
    return [
        {**song, "listed": show_music.on_list(have, song["title"], song["artist"])}
        for song in songs
    ]


def _playlist_songs(spotify_id: str) -> tuple[dict, list[dict]]:
    """A pasted playlist as the search answers it: what it is, and its songs."""
    try:
        playlist = show_playlists.read(spotify_id)
    except show_playlists.PlaylistUnreadable as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    except show_playlists.PlaylistNotAnswering as e:
        logger.warning(f"Spotify playlist {spotify_id} could not be read: {e}")
        raise HTTPException(status_code=502, detail=show_playlists.NO_ANSWER_DETAIL) from e
    songs = [
        {
            "title": song.title,
            "artist": song.artist,
            "album": "",
            "year": None,
            "duration": song.duration,
            "explicit": song.explicit,
        }
        for song in playlist.songs[: show_music.MAX_TRACKS]
    ]
    return {"name": playlist.name, "more": playlist.more}, songs


def _ensure_music_can_fetch() -> None:
    if not show_videos.downloads_enabled():
        raise HTTPException(status_code=409, detail=NO_COPIES_DETAIL)
    ensure_free_space()
    # An update that is waiting for a night to end must not stop the night's own music
    if not show_night.active():
        ensure_not_draining()


@router.get("/api/show/music", summary="A room's house music")
def read_show_music(room: str = ROOM):
    """The songs the room plays while nobody is singing (`tracks`, in the order they were
    added): each has an `id`, a `title`, an `artist`, a `duration` in seconds or null, and
    where its copy stands: `status` is `ready` (with the `url` to play), `fetching` (with
    `progress`), `failed` (with `error`) or `missing`. `closing` is the id of the song played
    when the credits roll, or null. `walkups` are the songs singers walk up to, one a
    singer: each is a song like those of the list, with the `singer` it is for. `limit` is
    how many songs a list takes, and `downloads` whether this server keeps copies at all."""
    return _music(room)


@router.post("/api/show/music/search", summary="Songs to add to the house music")
def search_show_music(req: ShowMusicSearch):
    """Songs for the typed words, best first, from the music catalogs the studio's own song
    search asks: each has a `title`, an `artist`, an `album`, a `year`, a `duration`, whether
    it is `explicit`, and `listed` when the room's list has it already. `sources` lists the
    catalogs that answered; when it is empty there are no `results`. `playlist` is null.

    The link of a public Spotify playlist instead of words lists that playlist's songs, in
    its order (Spotify gives its first hundred): `playlist` is then `{name, more}`, `more`
    when the playlist may hold songs past the ones listed, and `sources` is `["spotify"]`.

    422 without a letter or digit and for a link that is not a playlist's, 404 for a
    playlist that cannot be read (a private one), 502 when the search itself fails or
    Spotify does not answer."""
    typed = " ".join(req.query.split())
    if not any(char.isalnum() for char in typed):
        raise HTTPException(status_code=422, detail=NO_WORDS_DETAIL)
    spotify_id = show_playlists.playlist_id(typed)
    if spotify_id:
        playlist, songs = _playlist_songs(spotify_id)
        return {
            "query": typed,
            "sources": ["spotify"],
            "playlist": playlist,
            "results": _found(req.room, songs),
        }
    if show_playlists.looks_like_link(typed):
        raise HTTPException(status_code=422, detail=show_playlists.NOT_A_PLAYLIST_DETAIL)
    try:
        outcome = song_search.search_songs(typed)
    except Exception as e:
        logger.exception("House music search failed")
        raise HTTPException(status_code=502, detail=SEARCH_FAILED_DETAIL) from e
    songs = [
        {
            "title": song.title,
            "artist": song.artist,
            "album": song.album,
            "year": song.year,
            "duration": song.duration,
            "explicit": song.explicit,
        }
        for song in outcome.results[:MUSIC_RESULTS]
    ]
    return {
        "query": typed,
        "sources": list(outcome.sources),
        "playlist": None,
        "results": _found(req.room, songs),
    }


@router.post("/api/show/music", summary="Add a song to the house music")
def add_show_music(req: ShowMusicAdd, bg_tasks: BackgroundTasks):
    """Puts a song on the room's list and starts finding its recording in the background:
    read `GET /api/show/music` until its `status` is `ready` or `failed`. A song that is on
    the list already is answered as it is. Answers the `track` and the whole list. 422
    without a title or for a recording over twenty minutes, 409 when the list is full or
    this server keeps no copies, 507 on a full disk."""
    _ensure_music_can_fetch()
    try:
        track = show_music.add(req.title, req.artist, req.duration, req.room)
    except ValueError as e:
        too_long = req.duration is not None and req.duration > show_music.MAX_TRACK_SEC
        raise HTTPException(
            status_code=422, detail=TOO_LONG_DETAIL if too_long else NO_TITLE_DETAIL
        ) from e
    except show_music.ListFull as e:
        raise HTTPException(status_code=409, detail=show_music.FULL_DETAIL) from e
    except OSError as e:
        logger.error(f"Could not save the house music: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    _start_music_fetch(req.room, [track["id"]], bg_tasks)
    listed = _music(req.room)
    return {"track": next(t for t in listed["tracks"] if t["id"] == track["id"]), **listed}


@router.post("/api/show/music/all", summary="Add a playlist's songs to the house music")
def add_all_show_music(req: ShowMusicAddAll, bg_tasks: BackgroundTasks):
    """Puts up to 200 songs on the room's list in one go, in their order, and starts
    finding their recordings, one after another: read `GET /api/show/music` to see them
    arrive. Answers how many were `added`, how many the list had `already`, how many were
    `left_out` (the list was full, or the entry is longer than twenty minutes), and the
    whole list. 409 when this server keeps no copies, 507 on a full disk."""
    _ensure_music_can_fetch()
    try:
        outcome = show_music.add_many(
            [(song.title, song.artist, song.duration) for song in req.songs], req.room
        )
    except OSError as e:
        logger.error(f"Could not save the house music: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    _start_music_fetch(req.room, [track["id"] for track in outcome["added"]], bg_tasks)
    return {
        "added": len(outcome["added"]),
        "already": outcome["already"],
        "left_out": outcome["left_out"],
        **_music(req.room),
    }


@router.put("/api/show/music/closing", summary="Choose the song the credits roll to")
def set_show_music_closing(req: ShowMusicClosing):
    """Makes a song of the room's list its closing song, which the host screen plays from the
    top when the credits roll; `track` null leaves the room without one. Answers the list.
    404 for a song that is not on the room's list, 507 on a full disk."""
    try:
        found = show_music.set_closing(req.track, req.room)
    except OSError as e:
        logger.error(f"Could not save the house music: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    if not found:
        raise HTTPException(status_code=404, detail=NOT_ON_MUSIC_LIST_DETAIL)
    return _music(req.room)


@router.put("/api/show/music/walkups", summary="Choose a singer's walk-up song")
def set_show_walkup(req: ShowWalkUpSet, bg_tasks: BackgroundTasks):
    """Makes a song the walk-up song of a singer in the room (`{room, singer, title, artist,
    duration?}`), in place of the one they had, and starts finding its recording: the host
    screen plays it while that singer comes up. A singer is known by name, capitals and
    spacing aside, as the queue knows them. Answers the list, whose `walkups` have the song
    with its `singer` and where its copy stands, like a song of the list. 422 without a
    singer or a title and for a recording over twenty minutes, 409 when this server keeps
    no copies, 507 on a full disk."""
    _ensure_music_can_fetch()
    try:
        walkup = show_music.set_walkup(req.singer, req.title, req.artist, req.duration, req.room)
    except ValueError as e:
        too_long = req.duration is not None and req.duration > show_music.MAX_TRACK_SEC
        raise HTTPException(
            status_code=422, detail=TOO_LONG_DETAIL if too_long else NO_WALKUP_DETAIL
        ) from e
    except OSError as e:
        logger.error(f"Could not save the house music: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    _start_music_fetch(req.room, [walkup["id"]], bg_tasks)
    return _music(req.room)


@router.delete("/api/show/music/walkups/{track_id}", summary="Take a singer's walk-up song away")
def remove_show_walkup(track_id: str = Path(..., pattern=TRACK_ID), room: str = ROOM):
    """Leaves the singer without a walk-up song, and removes the server's copy of it.
    Answers the list. 404 for a walk-up song the room does not have, 507 on a full disk."""
    try:
        removed = show_music.remove_walkup(track_id, room)
    except OSError as e:
        logger.error(f"Could not save the house music: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    if not removed:
        raise HTTPException(status_code=404, detail=NOT_A_WALKUP_DETAIL)
    return _music(room)


@router.post("/api/show/music/{track_id}/fetch", summary="Fetch a house music song again")
def fetch_show_music(
    bg_tasks: BackgroundTasks, track_id: str = Path(..., pattern=TRACK_ID), room: str = ROOM
):
    """Looks for the song's recording again, after a fetch that failed or one the server did
    not finish. A song that has its copy, or is being fetched, starts nothing. Answers the
    list. 404 for a song that is not on the room's list, 409 when this server keeps no
    copies."""
    if show_music.find(track_id, room) is None:
        raise HTTPException(status_code=404, detail=NOT_ON_MUSIC_LIST_DETAIL)
    _ensure_music_can_fetch()
    _start_music_fetch(room, [track_id], bg_tasks)
    return _music(room)


@router.post(
    "/api/show/music/{track_id}/another", summary="Find another recording of a house music song"
)
def another_show_music(
    bg_tasks: BackgroundTasks, track_id: str = Path(..., pattern=TRACK_ID), room: str = ROOM
):
    """Turns down the recording the song has (the wrong version of it) and looks for
    another: the copy goes, and the song is `fetching` until the next one is kept. When
    there is no other it is `failed`, and fetching it again brings the first one back.
    Answers the list. 404 for a song that is not on the room's list, 409 for a song that
    has no recording yet and when this server keeps no copies, 507 on a full disk."""
    if show_music.find(track_id, room) is None:
        raise HTTPException(status_code=404, detail=NOT_ON_MUSIC_LIST_DETAIL)
    _ensure_music_can_fetch()
    try:
        turned_down = show_music.another(track_id, room)
    except OSError as e:
        logger.error(f"Could not save the house music: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    if turned_down is None:
        raise HTTPException(status_code=404, detail=NOT_ON_MUSIC_LIST_DETAIL)
    if not turned_down:
        raise HTTPException(status_code=409, detail=NO_RECORDING_DETAIL)
    _start_music_fetch(room, [track_id], bg_tasks)
    return _music(room)


@router.delete("/api/show/music/{track_id}", summary="Take a song off the house music")
def remove_show_music(track_id: str = Path(..., pattern=TRACK_ID), room: str = ROOM):
    """Removes a song, and the server's copy of it. Answers the list that is left. 404 for a
    song that is not on the room's list, 507 on a full disk."""
    try:
        removed = show_music.remove(track_id, room)
    except OSError as e:
        logger.error(f"Could not save the house music: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    if not removed:
        raise HTTPException(status_code=404, detail=NOT_ON_MUSIC_LIST_DETAIL)
    return _music(room)


@router.get("/api/show/music/audio/{video_id}", summary="The server's copy of a house music song")
def show_music_audio(video_id: str):
    """The sound kept for a song of a house music list, as the `url` of a `ready` track names
    it (ranges are served, so the player can pick up part-way). 404 when there is none."""
    vid = _video_id(video_id)
    if not show_music.has_audio(vid):
        raise HTTPException(status_code=404, detail="There is no copy of that song.")
    return FileResponse(
        show_music.audio_file(vid), media_type="audio/mp4", headers={"Cache-Control": "no-cache"}
    )


# --- What the room's shows have sung -------------------------------------------------------

NO_NIGHT_DETAIL = "That night is not in the history."
NIGHT_ID = show_history.NIGHT_ID_PATTERN


def _sung_before(song: dict, marks: dict[str, dict]) -> dict:
    """One of a singer's songs as the host screen is told of it: a library song as the
    library has it now (`gone` when it has left it), a video with YouTube's picture of it and
    the host's `mark` on it."""
    source = dict(song["source"])
    told = {"source": source, "times": song["times"], "last_at": song["last_at"]}
    if source["kind"] == "library":
        proj = find_project(source["projectId"])
        if not proj or proj.get("status") != "ready":
            return {**told, "gone": True}
        source["title"] = str(proj.get("title") or source["title"])[:300]
        source["artist"] = str(proj.get("artist") or "")[:300]
        if isinstance(proj.get("duration"), int | float):
            source["duration"] = proj["duration"]
        if isinstance(proj.get("thumbnail_url"), str):
            source["thumbnail"] = proj["thumbnail_url"]
        return told
    source["thumbnail"] = f"{YOUTUBE_THUMBNAIL}vi/{source['videoId']}/mqdefault.jpg"
    mark = (marks.get(source["videoId"]) or {}).get("mark")
    return {**told, "mark": mark} if mark else told


def _most_sung(room: str) -> list[dict]:
    """The room's most sung as the host screen lists them: each named as the video or the
    library song it was sung to most (a library song with its `artist`)."""
    listed = []
    for song in show_history.most_sung(room):
        top = song["sources"][0]["source"]
        listed.append(
            {
                "title": top["title"],
                "artist": top["artist"] if top["kind"] == "library" else "",
                "kind": top["kind"],
                "times": song["times"],
                "singers": song["singers"],
                "last_at": song["last_at"],
            }
        )
    return listed


def _history(room: str) -> dict:
    return {
        "nights": show_history.nights(room),
        "singers": show_history.singers(room),
        "most_sung": _most_sung(room),
    }


@router.get("/api/show/history", summary="The nights a room's shows have sung")
def read_show_history(room: str = ROOM):
    """What the room's shows have sung, written down song by song as the host screen's saves
    say each was sung. `nights`, the latest first: each an `id`, the night's `title`, when
    its first and last songs ended (`started_at`, `ended_at`, seconds since 1970) and how
    many `songs` and `singers` it had. `singers`, whoever sang last first: each a `name`, how
    many `songs` they have sung here and when last (`last_at`). `most_sung`, the songs sung
    twice or more, the most sung first, twenty at most: each a `title` (and a library song's
    `artist`), its `kind`, how many `times` it was sung, by how many `singers`, and when last
    (`last_at`); karaoke videos of one song count as that song, and it is named as the one
    sung to most. Guests never read this (see `GET /api/show/sung-here`)."""
    return _history(room)


@router.get("/api/show/history/singer", summary="What a singer has sung here before")
def read_singer_history(
    name: str = Query(..., min_length=1, max_length=80, description="The singer's name"),
    room: str = ROOM,
):
    """The songs somebody of this name has sung in the room, each once, the one sung last
    first (capitals and spacing of the name do not count): `singer` is the name as last
    written, "" for somebody who has not sung here, and `songs` are each a `source` (what a
    queue entry sings, ready to be added again), how many `times` and when last (`last_at`).
    A library song is told as the library has it now, and is `gone` when it has left it; a
    video carries the host's `mark` (`like` or `dislike`) when it has one."""
    found = show_history.singer_songs(name, room)
    videos = [s["source"]["videoId"] for s in found["songs"] if s["source"]["kind"] == "youtube"]
    marks = show_video_memory.known(videos)
    return {
        "singer": found["singer"],
        "songs": [_sung_before(song, marks) for song in found["songs"]],
    }


@router.get("/api/show/history/nights/{night_id}", summary="The songs of one night")
def read_show_history_night(night_id: str, room: str = ROOM):
    """One night of the room's history (`night`): what `GET /api/show/history` says of it,
    and its `songs` in the order they were sung, each a `singer`, the song's `title` and
    `artist`, its `kind` (`library` or `youtube`) and when it ended (`at`). 404 for a night
    the room does not have."""
    found = show_history.night(night_id, room) if re.fullmatch(NIGHT_ID, night_id) else None
    if not found:
        raise HTTPException(status_code=404, detail=NO_NIGHT_DETAIL)
    return {"night": found}


@router.delete("/api/show/history/nights/{night_id}", summary="Take a night out of the history")
def remove_show_history_night(night_id: str, room: str = ROOM):
    """Removes a night and its songs from the room's history: a trial run, or one somebody
    asks not to be kept. The studio's own: a show sign-in cannot. Answers what is left, as
    `GET /api/show/history` does. 404 for a night the room does not have, 507 on a full
    disk."""
    try:
        removed = bool(re.fullmatch(NIGHT_ID, night_id)) and show_history.remove_night(
            night_id, room
        )
    except OSError as e:
        logger.error(f"Could not save the shows' history: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    if not removed:
        raise HTTPException(status_code=404, detail=NO_NIGHT_DETAIL)
    return _history(room)


# --- A venue's numbers: what its shows have sung --------------------------------------------


@router.get("/api/show/stats", summary="What a room's shows have sung")
def read_show_stats(
    room: str = ROOM,
    days: int = Query(
        1,
        ge=0,
        le=show_stats.DAYS_MAX,
        description="How many nights back, tonight included: 1 is tonight, 0 is everything",
    ),
    tz: int = Query(
        0,
        ge=-show_stats.TZ_MAX_MINUTES,
        le=show_stats.TZ_MAX_MINUTES,
        description="How many minutes the asker's clock is ahead of UTC",
    ),
):
    """The room's numbers for the host screen's stats page, over the last `days` nights: how
    many `songs` were sung by how many `singers` on how many `nights`, how many were signed
    up for `from_phones`, how many were `library` songs and how many karaoke `videos`, the
    songs sung most (`top_songs`: `title`, `artist`, `count`, `singers`), the singers who
    sang most (`top_singers`: `singer`, `songs`, `nights`), the songs guests loved most
    (`top_loved`: `singer`, `title`, `artist`, `loves`, `sung_at`) and each night by itself
    (`by_night`: `day`, `name`, `songs`, `singers`, the latest first). `since` is when the
    first song was counted here, null when none has been. A night is a day that starts at
    six in the morning by the asker's clock (`tz`), so a show that runs past midnight is
    one night. A song counts once its singer has finished it; one that was skipped does
    not. Guests never read it."""
    return show_stats.summary(room, days=days, tz_minutes=tz)


# --- The night: the host screen's copy of the queue, and which screen is the host ----------

HOST_ELSEWHERE_DETAIL = "The show is being run from another screen."
STALE_NIGHT_DETAIL = "The queue was changed from another screen."

NO_ROOM_DETAIL = (
    "This server is running as many shows as it can. Close one that is not in use, "
    "or run this one in the main room."
)


def _night_conflict(reason: str, host: str, room: str) -> JSONResponse:
    """409 with why (`reason`: `host` or `revision`) and the night as it is now, so the
    screen that was refused can show it without asking again."""
    detail = HOST_ELSEWHERE_DETAIL if reason == "host" else STALE_NIGHT_DETAIL
    return JSONResponse(
        status_code=409,
        content={"detail": detail, "reason": reason, "night": show_night.snapshot(host, room)},
    )


@router.get("/api/show/ready", summary="What a host can check before the doors open")
def show_ready(request: Request):
    """Disk room, whether copies of videos are kept, and the address this request came
    from, for the host screen's check before a night. A show sign-in may ask."""
    try:
        free_mb = shutil.disk_usage(DATA_DIR).free // (1024 * 1024)
    except OSError:
        free_mb = None
    return {
        "disk_free_mb": free_mb,
        "disk_ok": free_mb is None or free_mb >= config.DISK_MIN_FREE_MB,
        "downloads": show_videos.downloads_enabled(),
        "address": get_client_ip(request),
    }


@router.get("/api/show/night", summary="The night as the host screen last saved it")
def read_show_night(
    host: str = Query("", max_length=64, description="The screen asking"), room: str = ROOM
):
    """The queue, the night's name, its `theme` ("" for none), whether singers take
    turns, what the roulette's `wheel` holds and the sign-up settings, with the revision they were saved at (`rev`), the sign-ups waiting to be collected (`inbox`),
    whether a host screen is there (`host_on`) and whether it is the one asking
    (`host_here`)."""
    return show_night.snapshot(host or None, room)


@router.put("/api/show/night", summary="Save the night from the host screen")
def save_show_night(req: ShowNightSave):
    """Saves the queue, the night's name, its `theme` and its settings on top of revision
    `rev`, and answers the night with its new revision. 409 with `reason: "host"` when another screen
    runs the show and `reason: "revision"` when `rev` is not the latest, each with the night
    as it is; 507 on a full disk."""
    try:
        return show_night.save(
            req.host,
            req.rev,
            title=req.title,
            turns=req.turns,
            queue=[entry.stored() for entry in req.queue],
            theme=req.theme,
            wheel=req.wheel,
            signup=req.signup.model_dump(exclude_none=True) if req.signup else None,
            new_night=req.new_night,
            new_code=req.new_code,
            put_back=req.put_back,
            room=req.room,
        )
    except show_night.NotHost:
        return _night_conflict("host", req.host, req.room)
    except show_night.StaleRevision:
        return _night_conflict("revision", req.host, req.room)
    except show_night.TooManyRooms as e:
        raise HTTPException(status_code=409, detail=NO_ROOM_DETAIL) from e
    except OSError as e:
        logger.error(f"Could not save the show's night: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e


@router.post("/api/show/host", summary="A host screen says it is there")
def show_host(req: ShowHostBeat):
    """Sent every few seconds by the screen that runs the show. It is the host while it keeps
    saying so; `take` takes the show from the screen that has it. Answers whether this
    screen is the host (`host_here`), the night's revision, the sign-up settings, the
    sign-ups waiting to be collected (`inbox`), the ids of the ones their singers took
    back (`cancels`), which the host screen takes off its queue, and what singers asked to
    change about their own songs from their phones (`changes`: each an `id`, the queue
    `entry` it is for and its `kind`, `song` with the new `source` or `later` for one place
    back), which the host screen does to its queue.

    It is also how a phone runs the show (`GET /api/show/remote`). The host screen says what
    its player is doing (`status`) and which of the phone's commands it has carried out
    (`ran`); the answer says whether a remote is there (`remote`: the screen then says it is
    there every second) and hands over the `commands` still to carry out, the oldest first.
    A screen that is not the host is handed none."""
    beat = show_night.heartbeat(req.host, playing=req.playing, take=req.take, room=req.room)
    if beat["host_here"]:
        status = req.status.model_dump() if req.status else None
        beat.update(show_remote.host_beat(req.room, req.host, status, req.ran))
    else:
        beat.update({"remote": False, "commands": []})
    return beat


@router.post("/api/show/signups/taken", summary="Sign-ups the host has dealt with")
def take_show_signups(req: ShowSignupsTaken):
    """The host screen has put these sign-ups in its queue or turned them away (`ids`: they
    leave the inbox), and has learned that these were taken back by their singer (`heard`:
    they leave `cancels`; the ids of the `changes` it has dealt with go there too). Answers
    the `inbox` that is left. `away` names the ones of `ids` the host turned away: the
    phone each came from is told so in its line (`gone`), as it is of a song the host takes
    off the queue or that a new night clears. 409 when another screen runs the show."""
    try:
        return {"inbox": show_night.take(req.host, req.ids, req.room, req.heard, req.away)}
    except show_night.NotHost:
        return _night_conflict("host", req.host, req.room)
    except show_night.TooManyRooms as e:
        raise HTTPException(status_code=409, detail=NO_ROOM_DETAIL) from e
    except OSError as e:
        logger.error(f"Could not save the show's night: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e


# --- The host's phone: a remote for the host screen -----------------------------------------

NO_HOST_SCREEN_DETAIL = (
    "No host screen is running the show. Open it on the karaoke computer, then try again."
)
NOT_COLLECTING_DETAIL = "The host screen is not answering. Look at the karaoke computer."


@router.get("/api/show/remote", summary="The night and its player, for the host's phone")
def read_show_remote(room: str = ROOM):
    """What a remote shows (`/?remote=1`, the host's phone at the bar): the night as the host
    screen last saved it (`title`, `theme`, `turns`, `wheel`, `queue`, `signup`, the `inbox` of
    sign-ups waiting, `rev`), whether a host screen is there (`host_on`), what that screen
    last said of its player (`status`: the `entry` on stage, whether it is `playing`,
    `loading` or being counted in (`counting`), its `time` and `duration`, the `volume`,
    whether a `stage` window is open, what stands in the song's way (`trouble`), the place a
    cut-off song would `resume` from, the `shout`-out that is up, and the `age` of all that
    in seconds; null when no host screen has said anything lately) and the ids of this
    room's commands the host screen has not carried out yet (`waiting`). Reading it is what
    tells the host screen a remote is there. It changes nothing of the night."""
    night = show_night.snapshot(room=room)
    night.pop("host_here", None)
    return {**night, **show_remote.watch(room, show_night.host_id(room))}


@router.post("/api/show/remote/commands", summary="Ask the host screen to do something")
def send_show_remote_command(req: ShowRemoteCommand):
    """Leaves a command for the room's host screen, which collects it with its next
    heartbeat (within about a second while a remote is there) and carries it out as if its
    own button had been pressed: `play`, `pause`, `restart`, `retry`; `start` an `entry`
    (with `resume`, from where its song was cut off), `end` or `skip` the one on stage,
    `spin` the roulette's wheel for the singer who is up; `add` a singer (`entry` is the new
    entry's id, with the `singer`, the `source` and a `roulette` when the wheel drew it),
    `take-off`, `recall` (with `head`, as the next to sing), `again`, `move` an `entry`
    beside an `anchor` (`after` it, else ahead of it), `hold` (`on`: a waiting singer who
    is not there keeps their place, or is back), `clear-finished`; `signup-add` and
    `signup-turn-away` a sign-up from the inbox; `volume`; `signup` and `turns` (`on`);
    `wheel` (what the roulette's `wheel` holds: `videos`, `library` or `both`);
    `shout` (`text`, `confetti`) and `shout-down`. The server checks only that a command is
    well formed: the host screen decides, and one that no longer fits (a singer who has
    been started meanwhile) does nothing. `id` is the remote's name for the command: sent
    twice, it is carried out once. Answers the ids `waiting`. 409 when no host screen is
    there, or when the one that is has stopped collecting; 422 for a command that lacks what
    its name needs."""
    if show_night.host_id(req.room) is None:
        raise HTTPException(status_code=409, detail=NO_HOST_SCREEN_DETAIL)
    try:
        waiting = show_remote.send(req.room, req.stored())
    except show_remote.TooMany as e:
        raise HTTPException(status_code=409, detail=NOT_COLLECTING_DETAIL) from e
    return {"id": req.id, "waiting": waiting}


# --- Cheers from the room: the host screen's side -------------------------------------------


@router.post("/api/show/cheers/collect", summary="The cheers guests sent since the last ask")
def collect_show_cheers(req: ShowCheersCollect):
    """Asked by the room's host screen every second or two while a song is on stage. Answers
    the `cheers` guests tapped on their phones since it last asked, by kind (`heart`,
    `star`, `fire`, `note`; a kind nobody tapped is left out), and takes them off the
    server: the host screen passes them to the stage window. Asking is also what tells
    guests' phones that cheers are shown (`cheers` in `GET /api/show/line`). A screen that
    is not the room's host is answered none, and its asking counts for nothing."""
    if show_night.host_id(req.room) != req.host:
        return {"cheers": {}}
    return {"cheers": show_cheers.collect(req.room)}


# --- Guests: signing up from a phone with the venue's code ----------------------------------

CLOSED_DETAIL = "Sign-up is closed at the moment. Ask the host."


def _too_many(limit: int) -> str:
    songs = "1 song" if limit == 1 else f"{limit} songs"
    return f"You have {songs} waiting already. Sign up for another once you have sung one."


def _too_many_detail(room: str) -> str:
    """What a phone is told when it has as many songs waiting as the room's host allows."""
    return _too_many(show_night.snapshot(room=room)["signup"]["limit"])


# A night whose host has not changed how many songs one phone may have waiting
TOO_MANY_DETAIL = _too_many(show_night.WAITING_PER_DEVICE)
LAST_CALL_DETAIL = (
    "Last call has passed: the host is not taking more songs tonight. "
    "The songs already in the line will be sung."
)
INBOX_FULL_DETAIL = "A lot of sign-ups are waiting for the host. Try again in a few minutes."
NO_NAME_DETAIL = "Type your name."
NAME_TAKEN_DETAIL = (
    "Somebody else is already singing as {name} tonight. Add something to your name, "
    "like an initial, so the host can tell you apart."
)
SONG_GONE_DETAIL = "That song is not here any more. Pick another."
YOUTUBE_THUMBNAIL = "https://i.ytimg.com/"
SEARCHES_PER_PHONE = 12
# Forty phones each searching twice as the doors open
SEARCHES_PER_ADDRESS = 160
SIGNUPS_PER_PHONE = 6
# A scripted night of forty phones behind one address: thirty turned ten of them away
SIGNUPS_PER_ADDRESS = 80
NOT_THEIRS_DETAIL = "That song is not waiting in the line any more."
ON_STAGE_DETAIL = "That song is on now. Tell the host."
TAKE_BACKS_PER_PHONE = 12
TAKE_BACKS_PER_ADDRESS = 90
NOBODY_BEHIND_DETAIL = "Nobody is waiting behind you."
# Another song for a sign-up, or a place later: a phone has no need of many
CHANGES_PER_PHONE = 12
CHANGES_PER_ADDRESS = 90
GUESTS_FULL_DETAIL = "The venue's list of songs asked for is full for now. Tell the host."
# A request is a few words kept for the owner: a phone has no need of many
REQUESTS_WINDOW_SEC = 600.0
REQUESTS_PER_PHONE = 4
REQUESTS_PER_ADDRESS = 40
SUNG_HERE_PER_PHONE = 20
SUNG_HERE_PER_ADDRESS = 120
# How many of the room's most sung a phone is offered
MOST_SUNG_OFFERED = 10
# A page asks for its setlist again each time the song on stage changes
SETLIST_PER_PHONE = 20
SETLIST_PER_ADDRESS = 120

# A guest's routes: the code is checked, and says which show's room the request is for
guest = Depends(show_join.guest_room)


CANNOT_PLAY_DETAIL = "That video cannot play here. Pick another upload of the song."


def _guest_source(source: ShowSongSource) -> dict:
    """The song a guest picked, as a queue entry holds it. A library song is read from the
    library, not from what the phone sent; a video keeps the phone's title, cleaned, and a
    picture only when it is YouTube's own. 409 for a video known not to play here."""
    if source.kind == "library":
        proj = find_project(source.project_id or "")
        if not proj or proj.get("status") != "ready":
            raise HTTPException(status_code=404, detail=SONG_GONE_DETAIL)
        return ShowSongSource(
            kind="library",
            projectId=str(proj.get("id") or source.project_id),
            title=str(proj.get("title") or "Song")[:300],
            artist=str(proj.get("artist") or "")[:300],
            duration=proj.get("duration")
            if isinstance(proj.get("duration"), int | float)
            else None,
            thumbnail=proj.get("thumbnail_url")
            if isinstance(proj.get("thumbnail_url"), str)
            else None,
        ).stored()
    video_id = _video_id(source.video_id or "")
    # Known not to play here: refused now, where another video is one press away, and not
    # at the microphone. Only what the server remembers is read; YouTube is not asked
    if show_videos.known_unplayable(video_id):
        raise HTTPException(status_code=409, detail=CANNOT_PLAY_DETAIL)
    title = show_requests.clean(source.title, 300)
    if not title:
        raise HTTPException(status_code=422, detail="That video has no title.")
    picture = source.thumbnail if (source.thumbnail or "").startswith(YOUTUBE_THUMBNAIL) else None
    return ShowSongSource(
        kind="youtube",
        videoId=video_id,
        title=title,
        artist=show_requests.clean(source.artist, 300),
        duration=source.duration,
        thumbnail=picture,
        song=show_requests.clean(source.song or "", 300) or None,
        by=show_requests.clean(source.by or "", 300) or None,
    ).stored()


def _line(device: str, room: str) -> dict:
    """The line as a guest's phone is answered it: the night's own (`show_night.line`),
    whether a cheer tapped now would be shown (`cheers`: somebody is on, and the host screen
    is collecting them), and of the song on stage whether this phone loves it (`now.loved`,
    there only when it does) or, for the phone whose song it is, how many people do
    (`now.loves`, there once somebody does), and of the phone's own waiting songs which have
    a video that is known not to play here (`trouble`)."""
    line = show_night.line(device, room)
    line["cheers"] = line["now"] is not None and show_cheers.listening(room)
    stage = show_night.on_stage(room) if line["now"] is not None else None
    if stage is not None:
        count, loved = show_loves.loves(room, stage[0], device)
        if line["now"].get("yours"):
            # The singer is told how many, never who: once there is somebody to tell of
            if count:
                line["now"]["loves"] = count
        elif loved:
            line["now"]["loved"] = True
    # A song of this phone's whose video is known not to play here: said while there is
    # time to pick another, not when its singer is called
    videos = show_night.own_videos(device, room)
    for entry in line["waiting"]:
        video = videos.get(entry.get("id") or "")
        if video and not entry.get("leaving") and show_videos.known_unplayable(video):
            entry["trouble"] = True
    return line


@router.get("/api/show/line", summary="The line, as a guest sees it")
def show_line(
    device: str = Query("", max_length=64, description="The phone asking"), room: str = guest
):
    """The night's name and `theme`, whether sign-up is `open`, who is on (`now`), who is `waiting` in
    order (each a `singer` and a song `title`; `yours` for this phone's own, which carry
    their `id`, whether they are `leaving`, the song they are `changing` to, whether they
    move one place `later`, and while the show is moving a rough `wait` in seconds), this phone's
    sign-ups the host has not collected yet (`pending`), how many songs a phone may have
    waiting (`limit`), whether it is a first-timers night (`first_timers`: a sign-up may then
    say `first`), how many songs of the queue have been sung (`sung`), whether the
    phone may cheer the singer who is on (`cheers`, see `POST /api/show/cheers`), and
    whether it loves the song on stage (`now.loved`) or, when the song is its own, how many
    people do (`now.loves`; see `POST /api/show/loves`). Needs the venue's code in
    `X-Join-Code`."""
    return _line(device, room)


@router.get("/api/show/songs", summary="The venue's own songs, for a guest")
def show_songs(room: str = guest):
    """The finished songs of the library: `id`, `title`, `artist` and `duration` of each, by
    title. Nothing else of a song, and nothing about who made it. A song on the venue's
    do-not-play list, or by an artist on it, is left out."""
    import backend.main as main_mod

    blocked = show_blocklist.listing(room)
    with PROJECTS_LOCK:
        songs = [
            {
                "id": str(proj.get("id") or key),
                "title": str(proj.get("title") or "Song"),
                "artist": str(proj.get("artist") or ""),
                "duration": proj.get("duration"),
            }
            for key, proj in main_mod.projects.items()
            if proj.get("status") == "ready"
        ]
    songs = [
        song
        for song in songs
        if not show_blocklist.blocked_by(blocked, song["title"], song["artist"])
    ]
    return {"songs": sorted(songs, key=lambda song: (song["title"].casefold(), song["id"]))}


def _offered(song: dict, marks: dict[str, dict], blocked: list[dict]) -> dict | None:
    """A song of the history as a guest is offered it (its `source`, ready to sign up for),
    or None for one a guest is not offered: a library song that has left the library, a
    video a host disliked since, and what the venue does not take."""
    told = _sung_before(song, marks)
    if told.get("gone") or told.get("mark") == "dislike":
        return None
    source = told["source"]
    if show_blocklist.blocked_by(blocked, source["title"], source.get("artist", "")):
        return None
    return source


@router.get("/api/show/sung-here", summary="What a guest's phone, and the room, sang before")
def guest_sung_here(
    request: Request,
    device: str = Query("", max_length=64, description="The phone asking"),
    room: str = guest,
):
    """Songs to sign up for without a search. `yours`: what was sung here from this phone's
    sign-ups on other nights and this one, each song once, the one sung last first, with its
    `source` (what a sign-up sends), how many `times` and when last (`last_at`). `most`: the
    songs this room sings most, the most sung first, ten at most, each a `source` (the video
    or library song it was sung to most) and how many `times`; never who sang them, and
    without the songs in `yours`. Neither lists a library song that has left the library, a
    video a host disliked, or what the venue does not take (its do-not-play list). Nothing of
    what the host typed in is in `yours`: a phone is shown its own sign-ups only."""
    if device:
        show_join.throttle(f"sung-here|phone|{device}", SUNG_HERE_PER_PHONE)
    show_join.throttle(f"sung-here|address|{get_client_ip(request)}", SUNG_HERE_PER_ADDRESS)
    theirs = show_history.phone_songs(device, room)
    most = show_history.most_sung(room)
    videos = [
        song["source"]["videoId"]
        for song in (*theirs, *(source for group in most for source in group["sources"]))
        if song["source"]["kind"] == "youtube"
    ]
    marks = show_video_memory.known(videos)
    blocked = show_blocklist.listing(room)

    def song_id(source: dict) -> tuple[str, str]:
        return source["kind"], source.get("projectId") or source.get("videoId") or ""

    own = {song_id(song["source"]) for song in theirs}
    yours = []
    for song in theirs:
        source = _offered(song, marks, blocked)
        if source:
            yours.append({"source": source, "times": song["times"], "last_at": song["last_at"]})
    favourites = []
    for group in most:
        if any(song_id(song["source"]) in own for song in group["sources"]):
            continue
        # The video it was sung to most, unless a guest is not offered that one
        source = next(filter(None, (_offered(s, marks, blocked) for s in group["sources"])), None)
        if source:
            favourites.append({"source": source, "times": group["times"]})
    return {"yours": yours, "most": favourites[:MOST_SUNG_OFFERED]}


@router.get("/api/show/setlist", summary="What a guest sang tonight, for their setlist")
def guest_setlist(
    request: Request,
    device: str = Query("", max_length=64, description="The phone asking"),
    name: str = Query("", max_length=80, description="The name the host called them by"),
    room: str = guest,
):
    """The songs one singer sang tonight, in the order they sang them: what a guest's phone
    draws their setlist from, a picture to keep or share. `night` is null when nothing has
    been sung tonight, else the night's `title` and when its first and last songs ended
    (`started_at`, `ended_at`, seconds since 1970). `songs` are the ones sung from this
    phone's sign-ups and, with `name`, the ones sung under that name (capitals and spacing do
    not count: a singer who signed up on a paper slip has no phone to be found by), each a
    `title`, an `artist` (a video's is its channel), its `kind`, when it ended (`at`) and how
    many people loved it (`loves`, see `POST /api/show/loves`). `singer` is the name the
    last of them was sung under, and `by_name` how many of tonight's songs were sung under
    `name` (0: nobody was called that tonight).

    Tonight is the night the host screen is running, until it starts a new one or twelve
    hours pass without a song. A name finds nothing of another night: what it finds was sung
    to the room and stood in the line every phone is shown. A phone and an address may each
    ask only so often."""
    if device:
        show_join.throttle(f"setlist|phone|{device}", SETLIST_PER_PHONE)
    show_join.throttle(f"setlist|address|{get_client_ip(request)}", SETLIST_PER_ADDRESS)
    return show_history.setlist(
        show_night.night_id(room),
        device=device,
        name=name,
        room=room,
        loves={entry: n for (_, entry), n in show_loves.counts(room).items()},
    )


@router.post("/api/show/search", summary="Karaoke videos for a guest")
def guest_search(req: ShowGuestSearch, request: Request, room: str = guest):
    """Karaoke videos on YouTube for the typed song, as the host screen finds them (see
    `POST /api/show/videos/search`, which answers the same `results`); `more` lists twice as
    many. Videos of what the venue does not take (its do-not-play list) are left out, and
    `blocked` names what the search ran into, each a `kind` (`artist` or `song`) and its
    `words`: the entries those videos, or the typed words, matched. A phone and an address
    may each search only so often."""
    if len(show_requests.clean(req.query, 120)) < 2:
        raise HTTPException(status_code=422, detail=NO_WORDS_DETAIL)
    show_join.throttle(f"search|phone|{req.device}", SEARCHES_PER_PHONE)
    show_join.throttle(f"search|address|{get_client_ip(request)}", SEARCHES_PER_ADDRESS)
    found = _karaoke_videos(req.query, req.more, guest=True)["results"]
    blocked = show_blocklist.listing(room)
    typed = show_blocklist.blocked_by(blocked, req.query)
    met: dict[str, dict] = {typed["id"]: typed} if typed else {}
    results = []
    for video in found:
        entry = show_blocklist.blocked_by(blocked, video["title"], video["artist"])
        if entry:
            met[entry["id"]] = entry
        else:
            results.append(video)
    return {
        "results": results,
        "blocked": [{"kind": entry["kind"], "words": entry["words"]} for entry in met.values()],
    }


@router.post("/api/show/signups", summary="Sign up for a song from a phone")
def guest_sign_up(req: ShowSignUp, request: Request, room: str = guest):
    """Leaves a guest's name and song for the host screen to collect; the host adds it to
    the queue. On a first-timers night `first: true` says it is their first time singing
    here. Answers the `signup` (its `id`, `singer` and song `title`) and the `line` as
    it stands for this phone. `request` is the phone's own name for the sign-up: sent again
    while that sign-up stands, it answers the same one and adds nothing. 403 while sign-up is
    closed, 409 when this phone has its share of songs waiting, too many sign-ups wait for the
    host, or the song is one the venue does not take (its do-not-play list; the detail names
    the artist or the song), 404 for a song that is gone. Also 409 when somebody else sings
    under the name tonight (the host's queue, another phone, a song already sung): the body
    then holds `name_taken`, the name as tonight writes it, and nothing is saved; `same:
    true` says it is this guest."""
    show_join.throttle(f"signup|phone|{req.device}", SIGNUPS_PER_PHONE)
    show_join.throttle(f"signup|address|{get_client_ip(request)}", SIGNUPS_PER_ADDRESS)
    source = _guest_source(req.source)
    refused = show_blocklist.blocked_by(
        show_blocklist.listing(room), source["title"], source.get("artist", "")
    )
    if refused:
        raise HTTPException(status_code=409, detail=show_blocklist.refusal(refused))
    try:
        signup = show_night.sign_up(
            req.singer,
            source,
            req.device,
            room,
            address=get_client_ip(request),
            partners=req.partners,
            first=req.first is True,
            request=req.request or "",
            same=req.same is True,
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=NO_NAME_DETAIL) from e
    except show_night.NameTaken as e:
        return JSONResponse(
            status_code=409,
            content={"detail": NAME_TAKEN_DETAIL.format(name=e.name), "name_taken": e.name},
        )
    except show_night.SignUpClosed as e:
        raise HTTPException(status_code=403, detail=CLOSED_DETAIL) from e
    except show_night.LastCallPassed as e:
        raise HTTPException(status_code=409, detail=LAST_CALL_DETAIL) from e
    except show_night.TooManyWaiting as e:
        raise HTTPException(status_code=409, detail=_too_many_detail(room)) from e
    except show_night.InboxFull as e:
        raise HTTPException(status_code=409, detail=INBOX_FULL_DETAIL) from e
    except show_night.TooManyRooms as e:
        raise HTTPException(status_code=409, detail=NO_ROOM_DETAIL) from e
    except OSError as e:
        logger.error(f"Could not save a sign-up: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    logger.info(f"A guest signed up: {signup['singer']} for {signup['source']['title']}")
    return {
        "signup": {
            "id": signup["id"],
            # A duet or a group by all its names, as the line lists it
            "singer": show_singers.billed(signup),
            "title": signup["source"]["title"],
        },
        "line": _line(req.device, room),
    }


@router.delete("/api/show/signups/{signup_id}", summary="Take a sign-up back, from the phone")
def guest_take_back(
    signup_id: str,
    request: Request,
    device: str = Query(..., min_length=8, max_length=64, description="The phone asking"),
    room: str = guest,
):
    """A guest takes back a song of their own. One the host has not collected is gone at
    once; one in the queue is taken off by the host screen within seconds, and is `leaving`
    in the line until then (the host can put it back). Answers the `line` as it stands for
    this phone. 404 for a song this phone has not got waiting, 409 for the one being sung."""
    show_join.throttle(f"take-back|phone|{device}", TAKE_BACKS_PER_PHONE)
    show_join.throttle(f"take-back|address|{get_client_ip(request)}", TAKE_BACKS_PER_ADDRESS)
    try:
        show_night.take_back(signup_id, device, room)
    except show_night.NotTheirs as e:
        raise HTTPException(status_code=404, detail=NOT_THEIRS_DETAIL) from e
    except show_night.OnStage as e:
        raise HTTPException(status_code=409, detail=ON_STAGE_DETAIL) from e
    except show_night.TooManyRooms as e:
        raise HTTPException(status_code=409, detail=NO_ROOM_DETAIL) from e
    except OSError as e:
        logger.error(f"Could not save a sign-up taken back: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    return {"line": _line(device, room)}


def _change(asked, what: str) -> None:
    """Does what a guest asked of a song of their own, with the answers a refusal gets."""
    try:
        asked()
    except show_night.NotTheirs as e:
        raise HTTPException(status_code=404, detail=NOT_THEIRS_DETAIL) from e
    except show_night.OnStage as e:
        raise HTTPException(status_code=409, detail=ON_STAGE_DETAIL) from e
    except show_night.NobodyBehind as e:
        raise HTTPException(status_code=409, detail=NOBODY_BEHIND_DETAIL) from e
    except show_night.TooManyRooms as e:
        raise HTTPException(status_code=409, detail=NO_ROOM_DETAIL) from e
    except OSError as e:
        logger.error(f"Could not save {what}: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e


@router.put("/api/show/signups/{signup_id}", summary="Sing another song, from the phone")
def guest_change_song(signup_id: str, req: ShowSongChange, request: Request, room: str = guest):
    """A guest sings another song in the place a sign-up of their own holds. One the host has
    not collected gets the song at once; one in the queue is changed by the host screen
    within seconds, and names the song it is `changing` to in the line until then (the host
    can put the old song back). Answers the `line` as it stands for this phone. 404 for a
    song this phone has not got waiting or a song that is gone, 409 for the one being sung
    and for a song the venue does not take (its do-not-play list)."""
    show_join.throttle(f"change|phone|{req.device}", CHANGES_PER_PHONE)
    show_join.throttle(f"change|address|{get_client_ip(request)}", CHANGES_PER_ADDRESS)
    source = _guest_source(req.source)
    refused = show_blocklist.blocked_by(
        show_blocklist.listing(room), source["title"], source.get("artist", "")
    )
    if refused:
        raise HTTPException(status_code=409, detail=show_blocklist.refusal(refused))
    _change(
        lambda: show_night.change_song(signup_id, source, req.device, room),
        "a sign-up's new song",
    )
    return {"line": _line(req.device, room)}


@router.post("/api/show/signups/{signup_id}/later", summary="Let the next singer go first")
def guest_go_later(signup_id: str, req: ShowSignUpLater, request: Request, room: str = guest):
    """A guest who is not ready lets the singer behind them go first: their song moves one
    place back, once the host screen has moved it (within seconds; `later` in the line
    until then, and the host can move it back). Answers the `line` as it stands for this
    phone. 404 for a song this phone has not got in the line, 409 for the one being sung
    and for the last song in the line."""
    show_join.throttle(f"change|phone|{req.device}", CHANGES_PER_PHONE)
    show_join.throttle(f"change|address|{get_client_ip(request)}", CHANGES_PER_ADDRESS)
    _change(lambda: show_night.go_later(signup_id, req.device, room), "a sign-up moved back")
    return {"line": _line(req.device, room)}


@router.post("/api/show/guest-requests", summary="Ask for a song, from the phone")
def guest_request_song(req: ShowGuestRequest, request: Request, room: str = guest):
    """A guest asks for a song they could not find. It joins the list the host files to
    (`GET /api/show/requests`), under the night's name, for the owner to make later; nothing
    is made by itself and nothing joins the queue. Answers the `song` as it was kept and how
    many times it has been asked for (`count`). 422 without a song, 409 when the list has no
    room left for guests or the song is one the venue does not take (its do-not-play list),
    429 past a phone's or an address's share, 507 on a full disk."""
    song = show_requests.clean(req.song, show_requests.SONG_MAX)
    if not song:
        raise HTTPException(status_code=422, detail=NO_SONG_DETAIL)
    refused = show_blocklist.blocked_by(show_blocklist.listing(room), song)
    if refused:
        raise HTTPException(status_code=409, detail=show_blocklist.refusal(refused))
    show_join.throttle(f"request|phone|{req.device}", REQUESTS_PER_PHONE, REQUESTS_WINDOW_SEC)
    show_join.throttle(
        f"request|address|{get_client_ip(request)}", REQUESTS_PER_ADDRESS, REQUESTS_WINDOW_SEC
    )
    show = show_night.snapshot(room=room)["title"]
    try:
        entry = show_requests.add(song, req.singer, show, guest=True)
    except show_requests.RequestsFull as e:
        raise HTTPException(status_code=409, detail=GUESTS_FULL_DETAIL) from e
    except OSError as e:
        logger.error(f"Could not save a guest's song request: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    logger.info(f"A guest asked for a song: {entry['song']}")
    return {"song": entry["song"], "count": entry["count"]}


# --- Guests: cheering the singer who is on ---------------------------------------------------

CHEER_SENDS_PER_ADDRESS = 600


@router.post("/api/show/cheers", summary="Cheer the singer who is on, from the phone")
def guest_cheers(req: ShowCheers, request: Request, room: str = guest):
    """A guest's phone sends the cheers tapped since it last did: `cheers` is how many of
    each kind (`heart`, `star`, `fire`, `note`), at most twelve in one request. They wait
    for the host screen, which shows them on the stage window; no name goes with them and
    nothing is kept. Answers how many were `taken`: 0 while the host screen is not
    collecting cheers (nobody is singing, or the host turned them off), and fewer than sent
    past a phone's share (fifteen in five seconds). 429 past an address's share of
    requests."""
    show_join.throttle(f"cheer|address|{get_client_ip(request)}", CHEER_SENDS_PER_ADDRESS)
    return {"taken": show_cheers.send(room, req.device, req.cheers)}


# --- Guests: loving somebody else's song ------------------------------------------------------

LOVES_WINDOW_SEC = 600.0
LOVES_PER_PHONE = 60
LOVES_PER_ADDRESS = 600
LOVED_READS_PER_PHONE = 30
LOVED_READS_PER_ADDRESS = 300
NOBODY_ON_DETAIL = "Nobody is singing right now."
OWN_SONG_DETAIL = "This is your own song."


@router.post("/api/show/loves", summary="Love the song on stage, from the phone")
def guest_love(req: ShowLove, request: Request, room: str = guest):
    """This phone loves the song somebody is singing now, or takes its love back
    (`loved: false`). A phone loves a song once; the singer is told how many people loved
    it (`now.loves` in the line their phone reads, and `loves` in their setlist), never who.
    Answers the line, as `GET /api/show/line` does, whose `now.loved` says whether this phone
    loves the song on stage. 409 while nobody is singing, and for the phone that signed the
    song up. 429 past a phone's or an address's share, 507 on a full disk."""
    show_join.throttle(f"love|phone|{req.device}", LOVES_PER_PHONE, LOVES_WINDOW_SEC)
    show_join.throttle(
        f"love|address|{get_client_ip(request)}", LOVES_PER_ADDRESS, LOVES_WINDOW_SEC
    )
    stage = show_night.on_stage(room)
    if stage is None:
        raise HTTPException(status_code=409, detail=NOBODY_ON_DETAIL)
    entry, signed_up_by = stage
    if signed_up_by and signed_up_by == req.device:
        raise HTTPException(status_code=409, detail=OWN_SONG_DETAIL)
    try:
        show_loves.love(room, entry, req.device, req.loved)
    except OSError as e:
        logger.error(f"Could not save a love: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    return _line(req.device, room)


@router.get("/api/show/loves", summary="The songs a guest loved")
def guest_loves(
    request: Request,
    device: str = Query(..., min_length=8, max_length=64, description="The phone asking"),
    room: str = guest,
):
    """The songs this phone loved in the room, tonight's and other nights', once they were
    sung: `songs`, the one sung last first, fifty at most, each its `id` (what
    `DELETE /api/show/loves/{id}` takes the love back by), the `singer` (a duet or a group by
    all its names), the song's `title`, `artist` and `kind` (`library` or `youtube`), when
    it ended (`at`) and the name of the `night` it was sung on. 429 past a phone's or an address's share."""
    show_join.throttle(f"loved|phone|{device}", LOVED_READS_PER_PHONE, LOVES_WINDOW_SEC)
    show_join.throttle(
        f"loved|address|{get_client_ip(request)}", LOVED_READS_PER_ADDRESS, LOVES_WINDOW_SEC
    )
    return {"songs": show_loves.phone_loves(device, room)}


@router.delete("/api/show/loves/{love_id}", summary="Take a love back, from the phone")
def guest_unlove(
    request: Request,
    love_id: str = Path(..., pattern=show_loves.LOVE_ID_PATTERN),
    device: str = Query(..., min_length=8, max_length=64, description="The phone asking"),
    room: str = guest,
):
    """Takes back this phone's love of a song its list names (`GET /api/show/loves`).
    Answers the list as it is now. Taking back a love the phone does not have changes
    nothing. 429 past a phone's or an address's share, 507 on a full disk."""
    show_join.throttle(f"love|phone|{device}", LOVES_PER_PHONE, LOVES_WINDOW_SEC)
    show_join.throttle(
        f"love|address|{get_client_ip(request)}", LOVES_PER_ADDRESS, LOVES_WINDOW_SEC
    )
    try:
        show_loves.take_back(love_id, device, room)
    except OSError as e:
        logger.error(f"Could not take a love back: {e}")
        raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
    return {"songs": show_loves.phone_loves(device, room)}
