"""Pydantic request and response schemas, validation models, and timestamp integrity validators for the Karaoke Studio API."""

import math
import re
from typing import Annotated, Any, Literal

from pydantic import (
    AliasChoices,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_serializer,
    model_validator,
)

from backend.services.media_links import UnusableLink, parse_media_link, supported_sites_sentence
from backend.services.separation_presets import normalize_preset, offered_presets
from backend.services.show_singers import clean_partners
from backend.services.vocal_mix import normalize_levels
from backend.shared_assets import load

# How long a song's title and artist, a singer's name and pasted lyrics may be, in
# characters. The studio stops typing at the same lengths (@shared/text_limits.json)
TEXT_LIMITS: dict[str, int] = load("text_limits")


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    password: str = Field(..., description="Studio password")
    username: str | None = Field(default="Friend", max_length=TEXT_LIMITS["singer"])


class ShowLoginRequest(BaseModel):
    password: str = Field(..., max_length=256, description="The server's show passphrase")


class SongRequestCreate(BaseModel):
    song: str = Field(
        ...,
        max_length=500,
        description="The song asked for, as the host typed it (title, with the artist if known)",
    )
    singer: str | None = Field(None, max_length=200, description="Who asked for it")
    show: str | None = Field(None, max_length=200, description="The name of the night")


# --- A show's night, kept on the server (services/show_night) ---------------------------

SHOW_QUEUE_MAX = 500
# A show's room: a server can run more than one show, each with a night of its own
SHOW_ROOM = r"^[a-z0-9-]{1,32}$"


def _show_room() -> Any:
    return Field(default="main", pattern=SHOW_ROOM, description="The show's room")


class ShowSongSource(BaseModel):
    """What a queue entry sings: a song from the library or a karaoke video on YouTube. The
    names are the host screen's own (`projectId`, `videoId`): the queue is its data."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)
    kind: Literal["library", "youtube"]
    project_id: str | None = Field(default=None, alias="projectId", max_length=200)
    video_id: str | None = Field(default=None, alias="videoId", max_length=20)
    title: str = Field(..., max_length=TEXT_LIMITS["title"])
    artist: str = Field(default="", max_length=TEXT_LIMITS["artist"])
    duration: float | None = Field(default=None, ge=0, le=86400)
    thumbnail: str | None = Field(default=None, max_length=1000)
    # The recording a karaoke video follows, as the search that found it named it: what the
    # show's stats count the video as (services/show_stats)
    song: str | None = Field(default=None, max_length=TEXT_LIMITS["title"])
    by: str | None = Field(default=None, max_length=TEXT_LIMITS["artist"])

    @model_validator(mode="after")
    def _names_its_song(self) -> "ShowSongSource":
        if self.kind == "library" and not self.project_id:
            raise ValueError("A library song needs its projectId")
        if self.kind == "youtube" and not self.video_id:
            raise ValueError("A karaoke video needs its videoId")
        return self

    def stored(self) -> dict:
        """As a queue entry holds it: only the id of its own kind."""
        source = self.model_dump(by_alias=True, exclude_none=True)
        source.pop("videoId" if self.kind == "library" else "projectId", None)
        if self.kind == "library" or not (source.get("song") or "").strip():
            # A library song is its own recording, and an artist alone names none
            source.pop("song", None)
            source.pop("by", None)
        return source


# The songs a roulette's wheel passes before it stops, and the longest key of a drawn song
SHOW_ROULETTE_REEL_MAX = 12
SHOW_ROULETTE_KEY_MAX = 700
# What a roulette's wheel may hold: the karaoke videos alone, the library alone or both
# lists (backend/assets/shared/show_roulette.json names the same three, and which of them
# a night starts with)
ShowWheel = Literal["videos", "library", "both"]
SHOW_WHEEL_DEFAULT: ShowWheel = load("show_roulette")["default"]


class ShowRouletteSong(BaseModel):
    """A song as a roulette's wheel names it."""

    model_config = ConfigDict(extra="ignore")
    title: str = Field(..., min_length=1, max_length=TEXT_LIMITS["title"])
    artist: str = Field(default="", max_length=TEXT_LIMITS["artist"])


class ShowRoulette(BaseModel):
    """That an entry's song was drawn by the roulette (`services/show_roulette`): whether the
    wheel has been spun for the room (`shown`; until then nobody is told the song), the song
    as the wheel names it, and the songs it passes before it stops."""

    model_config = ConfigDict(extra="ignore")
    shown: bool = False
    key: str = Field(default="", max_length=SHOW_ROULETTE_KEY_MAX)
    song: ShowRouletteSong
    reel: list[ShowRouletteSong] = Field(default_factory=list, max_length=SHOW_ROULETTE_REEL_MAX)


def _partners(value: Any, singer: str | None) -> dict:
    """The partners of a duet or a group as they are stored: the names among whatever was
    sent (never a reason to refuse the request), and no field for a song sung alone."""
    partners = clean_partners(value, singer or "")
    return {"partners": partners} if partners else {}


class ShowQueueEntry(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(..., min_length=1, max_length=64)
    singer: str = Field(..., min_length=1, max_length=TEXT_LIMITS["singer"])
    source: ShowSongSource
    status: Literal["waiting", "playing", "done", "skipped"]
    roulette: ShowRoulette | None = None
    hold: bool | None = Field(
        default=None,
        description="A waiting singer who is not there: they keep their place, uncalled",
    )
    partners: Any = Field(
        default=None,
        description="Who else sings it, for a duet or a group: names (`show_singers`)",
    )
    first: bool | None = Field(
        default=None,
        description=(
            "Whether it is the singer's first time singing here, as the guest or the host "
            "said; left out when nobody said"
        ),
    )

    @field_validator("roulette", "hold", "first", mode="wrap")
    @classmethod
    def _as_meant_or_none(cls, value: Any, handler: Any) -> Any:
        """Something that is not a roulette, or not a yes or no, is left out: a night's save
        never fails over it."""
        try:
            return handler(value)
        except ValueError:
            return None

    def stored(self) -> dict:
        return {
            "id": self.id,
            "singer": self.singer,
            "source": self.source.stored(),
            "status": self.status,
            **({"roulette": self.roulette.model_dump()} if self.roulette else {}),
            # Only somebody waiting is on hold
            **({"hold": True} if self.hold and self.status == "waiting" else {}),
            **_partners(self.partners, self.singer),
            **({} if self.first is None else {"first": self.first}),
        }


class ShowSignupSettings(BaseModel):
    model_config = ConfigDict(extra="ignore")
    open: bool | None = Field(default=None, description="Guests can sign up from their phones")
    auto: bool | None = Field(
        default=None,
        description="Sign-ups join the queue by themselves, without the host adding each",
    )
    on_stage: bool | None = Field(
        default=None, description="The stage window shows the sign-up code between singers"
    )
    limit: Any = Field(
        default=None, description="How many songs one phone may have waiting at once"
    )
    first_timers: bool | None = Field(
        default=None,
        description=(
            "A first-timers night: a phone asks whether it is its singer's first time "
            "singing here, and the stage window welcomes a first-timer"
        ),
    )
    last_call: Any = Field(
        default=None,
        description=(
            "Last call: the seconds until sign-up takes no new songs (0 for now), or a "
            "negative number for no last call"
        ),
    )


class ShowNightSave(BaseModel):
    model_config = ConfigDict(extra="ignore")
    host: str = Field(..., min_length=1, max_length=64, description="The host screen saving")
    room: str = _show_room()
    rev: int = Field(..., ge=0, description="The revision this save was made from")
    title: str = Field(default="", max_length=200)
    theme: str | None = Field(
        default=None,
        max_length=40,
        description='The night\'s theme, "" for none; left out, it stays as it is',
    )
    turns: bool = True
    wheel: str | None = Field(
        default=None,
        max_length=20,
        description=(
            "What the roulette's wheel holds: `videos`, `library` or `both` (anything else "
            "is `videos`); left out, it stays as it is"
        ),
    )
    queue: list[ShowQueueEntry] = Field(default_factory=list, max_length=SHOW_QUEUE_MAX)
    signup: ShowSignupSettings | None = None
    new_night: bool = Field(default=False, description="Start another night with this save")
    new_code: bool = Field(default=False, description="Replace the sign-up code")
    put_back: list[str] | None = Field(
        default=None,
        max_length=SHOW_QUEUE_MAX,
        description="Queue entries the host put back with Undo, so they are not counted as sung",
    )


# --- A show run from a phone (services/show_remote) -------------------------------------

# A shout-out is a line the room reads from the back (utils/showShout's SHOUT_MAX)
SHOW_SHOUT_MAX = 60
# The commands of a remote that name one queue entry (or one sign-up) and nothing else
SHOW_REMOTE_OF_ENTRY = (
    "end",
    "skip",
    "start",
    "spin",
    "take-off",
    "recall",
    "again",
    "signup-add",
    "signup-turn-away",
    "call-up",
)
# The longest last call a remote may ask for (utils/showRemote's LAST_CALL_MAX_SEC)
SHOW_REMOTE_LAST_CALL_MAX = 6 * 60 * 60
SHOW_REMOTE_ID = r"^[A-Za-z0-9_-]{6,40}$"


class ShowHostTrouble(BaseModel):
    """Why the song on stage is not playing, as the host screen says it."""

    model_config = ConfigDict(extra="ignore")
    kind: Literal["no-stage", "blocked", "fetching", "failed"]
    message: str = Field(default="", max_length=300)
    progress: float = Field(default=0, ge=0, le=100)


class ShowHostResume(BaseModel):
    """The singer whose song was cut off, and where it would be picked up."""

    model_config = ConfigDict(extra="ignore")
    entry: str = Field(..., min_length=1, max_length=64)
    at: float = Field(..., ge=0, le=86400)


class ShowHostShout(BaseModel):
    model_config = ConfigDict(extra="ignore")
    text: str = Field(..., min_length=1, max_length=SHOW_SHOUT_MAX)
    confetti: bool = False


class ShowHostHouse(BaseModel):
    """The house music as the host screen has it."""

    model_config = ConfigDict(extra="ignore")
    on: bool = False
    volume: float = Field(default=0, ge=0, le=1)
    playing: str = Field(
        default="", max_length=300, description="What the room hears of it now, or nothing"
    )


class ShowHostWalkUp(BaseModel):
    """The walk-up song of the singer who is called next."""

    model_config = ConfigDict(extra="ignore")
    entry: str = Field(..., min_length=1, max_length=64)
    song: str = Field(..., min_length=1, max_length=300)
    ready: bool = Field(default=False, description="Its copy is there to play")
    playing: bool = Field(default=False, description="It has the room now")


class ShowHostStatus(BaseModel):
    """What the host screen's player is doing, for a remote to show: who is on, whether
    their song plays, where it is, and what stands in its way. Kept in memory only."""

    model_config = ConfigDict(extra="ignore")
    entry: str | None = Field(default=None, max_length=64, description="The entry on stage")
    playing: bool = False
    loading: bool = Field(default=False, description="The song is being loaded or is starting")
    counting: bool = Field(default=False, description="The stage window is counting the singer in")
    time: float = Field(default=0, ge=0, le=86400)
    duration: float = Field(default=0, ge=0, le=86400)
    volume: float = Field(default=1, ge=0, le=1)
    stage: bool = Field(default=False, description="A stage window is open")
    trouble: ShowHostTrouble | None = None
    resume: ShowHostResume | None = None
    shout: ShowHostShout | None = None
    house: ShowHostHouse | None = Field(
        default=None, description="The house music; nothing where the screen has none"
    )
    # The host screen writes it `walkUp`; a remote reads `walkup`
    walkup: ShowHostWalkUp | None = Field(
        default=None,
        validation_alias=AliasChoices("walkup", "walkUp"),
        description="The walk-up song of the singer who is up",
    )


class ShowHostBeat(BaseModel):
    model_config = ConfigDict(extra="ignore")
    host: str = Field(..., min_length=1, max_length=64)
    room: str = _show_room()
    playing: bool = Field(default=False, description="A song is on stage now")
    take: bool = Field(default=False, description="Take the show from the screen that has it")
    status: ShowHostStatus | None = Field(
        default=None, description="What the player is doing, for a remote to show"
    )
    ran: list[Annotated[str, StringConstraints(max_length=40)]] = Field(
        default_factory=list,
        max_length=200,
        description="The remote's commands this screen has carried out",
    )

    @field_validator("status", mode="wrap")
    @classmethod
    def _a_status_or_none(cls, value: Any, handler: Any) -> Any:
        """A status that is not one is left out: a heartbeat never fails over it, since the
        heartbeat is also how the host screen stays the host and collects its sign-ups."""
        try:
            return handler(value)
        except ValueError:
            return None


class ShowRemoteCommand(BaseModel):
    """One thing a remote asks the host screen to do (`services/show_remote`). `id` is the
    remote's own name for it: sent twice, a command is carried out once."""

    model_config = ConfigDict(extra="ignore")
    room: str = _show_room()
    id: str = Field(..., pattern=SHOW_REMOTE_ID)
    name: Literal[
        "play",
        "pause",
        "restart",
        "retry",
        "clear-finished",
        "shout-down",
        "end",
        "skip",
        "start",
        "spin",
        "take-off",
        "recall",
        "again",
        "signup-add",
        "signup-turn-away",
        "add",
        "move",
        "hold",
        "rename",
        "volume",
        "signup",
        "turns",
        "wheel",
        "shout",
        "call-up",
        "call-up-stop",
        "house",
        "house-volume",
        "last-call",
        "swap",
    ]
    entry: str | None = Field(
        default=None, min_length=1, max_length=64, description="The queue entry or the sign-up"
    )
    resume: bool = Field(default=False, description="`start`: from where the song was cut off")
    head: bool = Field(default=False, description="`recall`: as the next to sing")
    singer: str | None = Field(default=None, min_length=1, max_length=TEXT_LIMITS["singer"])
    partners: Any = Field(default=None, description="`add`: who else sings it")
    source: ShowSongSource | None = None
    roulette: ShowRoulette | None = None
    anchor: str | None = Field(
        default=None, min_length=1, max_length=64, description="`move`: the entry to stand beside"
    )
    after: bool = Field(default=False, description="`move`: behind the anchor, not ahead of it")
    volume: float | None = Field(
        default=None, ge=0, le=1, description="`volume`: the song's. `house-volume`: the music's"
    )
    on: bool | None = Field(
        default=None,
        description="`signup`, `turns` and `house`: the switch. `hold`: on hold, or back",
    )
    seconds: float | None = Field(
        default=None,
        ge=0,
        le=SHOW_REMOTE_LAST_CALL_MAX,
        description="`last-call`: phones take no new songs once this long has passed",
    )
    off: bool = Field(default=False, description="`last-call`: no last call any more")
    wheel: ShowWheel | None = Field(
        default=None, description="`wheel`: what the roulette's wheel holds from now on"
    )
    text: str | None = Field(default=None, max_length=SHOW_SHOUT_MAX)
    confetti: bool = False

    @model_validator(mode="after")
    def _says_what_it_needs(self) -> "ShowRemoteCommand":
        name = self.name
        if name in SHOW_REMOTE_OF_ENTRY and not self.entry:
            raise ValueError(f"`{name}` names an entry")
        if name == "add" and not (self.entry and self.singer and self.source):
            raise ValueError("`add` needs the entry's id, the singer and the song")
        if name == "swap" and not (self.entry and self.source):
            raise ValueError("`swap` needs the entry and the song")
        if name == "move" and not (self.entry and self.anchor):
            raise ValueError("`move` names an entry and the one it goes beside")
        if name in ("volume", "house-volume") and self.volume is None:
            raise ValueError(f"`{name}` needs the volume")
        if name in ("signup", "turns", "house") and self.on is None:
            raise ValueError(f"`{name}` needs `on`")
        if name == "last-call" and not self.off and self.seconds is None:
            raise ValueError("`last-call` says how long is left, or that it is off")
        if name == "hold" and not (self.entry and self.on is not None):
            raise ValueError("`hold` names an entry and says `on`")
        if name == "rename" and not (self.entry and (self.singer or "").strip()):
            raise ValueError("`rename` names an entry and the new name")
        if name == "wheel" and self.wheel is None:
            raise ValueError("`wheel` needs what the wheel holds")
        if name == "shout" and not (self.text or "").strip():
            raise ValueError("`shout` needs its words")
        return self

    def stored(self) -> dict:
        """As the host screen is handed it: its id, its name and only what that name reads."""
        name = self.name
        told: dict[str, Any] = {"id": self.id, "name": name}
        if name in SHOW_REMOTE_OF_ENTRY or name in ("add", "move", "hold", "rename", "swap"):
            told["entry"] = self.entry
        if name == "start" and self.resume:
            told["resume"] = True
        if name == "recall" and self.head:
            told["head"] = True
        if name == "add" and self.source:
            told["singer"] = self.singer
            told.update(_partners(self.partners, self.singer))
            told["source"] = self.source.stored()
            if self.roulette:
                told["roulette"] = self.roulette.model_dump()
        if name == "swap" and self.source:
            told["source"] = self.source.stored()
        if name == "rename":
            told["singer"] = " ".join((self.singer or "").split())
        if name == "move":
            told["anchor"] = self.anchor
            told["after"] = self.after
        if name in ("volume", "house-volume"):
            told["volume"] = self.volume
        if name in ("signup", "turns", "hold", "house"):
            told["on"] = self.on
        if name == "last-call":
            told.update({"off": True} if self.off else {"seconds": self.seconds})
        if name == "wheel":
            told["wheel"] = self.wheel
        if name == "shout":
            told["text"] = (self.text or "").strip()
            told["confetti"] = self.confetti
        return told


class ShowSignupsTaken(BaseModel):
    model_config = ConfigDict(extra="ignore")
    host: str = Field(..., min_length=1, max_length=64)
    room: str = _show_room()
    ids: list[str] = Field(default_factory=list, max_length=200)
    heard: list[str] = Field(
        default_factory=list,
        max_length=200,
        description="Sign-ups the host has learned were taken back by their singer",
    )
    away: list[str] = Field(
        default_factory=list,
        max_length=200,
        description="The ones of `ids` the host turned away: their phones are told so",
    )


class ShowSignUp(BaseModel):
    model_config = ConfigDict(extra="ignore")
    singer: str = Field(..., max_length=TEXT_LIMITS["singer"])
    partners: Any = Field(
        default=None, description="Who sings it with them, for a duet or a group: names"
    )
    device: str = Field(..., min_length=8, max_length=64, description="The phone signing up")
    source: ShowSongSource
    first: Any = Field(
        default=None,
        description="`true`: it is their first time singing here (a first-timers night)",
    )
    request: str | None = Field(
        default=None,
        min_length=8,
        max_length=64,
        description="The phone's own name for this sign-up: sent again, it signs up once",
    )
    same: Any = Field(
        default=None,
        description="`true`: the singer tonight already has under this name is this guest",
    )


class ShowSongChange(BaseModel):
    """Another song for a sign-up of the phone's own, sung in the place it holds."""

    model_config = ConfigDict(extra="ignore")
    device: str = Field(..., min_length=8, max_length=64, description="The phone asking")
    source: ShowSongSource


class ShowSignUpLater(BaseModel):
    model_config = ConfigDict(extra="ignore")
    device: str = Field(..., min_length=8, max_length=64, description="The phone asking")


class ShowGuestRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    song: str = Field(..., max_length=500, description="The song asked for, as the guest typed it")
    singer: str = Field(default="", max_length=200, description="Who asked for it")
    device: str = Field(..., min_length=8, max_length=64, description="The phone asking")


class ShowCheers(BaseModel):
    """What a guest's phone tapped while somebody sang (`services/show_cheers`)."""

    model_config = ConfigDict(extra="ignore")
    device: str = Field(..., min_length=8, max_length=64, description="The phone cheering")
    cheers: dict[Annotated[str, StringConstraints(max_length=16)], int] = Field(
        ..., max_length=16, description="How many of each kind were tapped since the last send"
    )


class ShowLove(BaseModel):
    """A guest's love for the song on stage, or their love taken back (`services/show_loves`)."""

    model_config = ConfigDict(extra="ignore")
    device: str = Field(..., min_length=8, max_length=64, description="The phone loving it")
    loved: bool = Field(True, description="False takes this phone's love back")


class ShowCheersCollect(BaseModel):
    model_config = ConfigDict(extra="ignore")
    host: str = Field(..., min_length=1, max_length=64, description="The screen collecting")
    room: str = _show_room()


class ShowGuestSearch(BaseModel):
    model_config = ConfigDict(extra="ignore")
    query: str = Field(..., max_length=120)
    device: str = Field(..., min_length=8, max_length=64)
    more: bool = Field(False, description="List more videos than a first search does")


class ShowBlockCreate(BaseModel):
    model_config = ConfigDict(extra="ignore")
    room: str = _show_room()
    kind: Literal["artist", "song"] = Field(..., description="What the words name")
    words: str = Field(
        ..., max_length=200, description="The artist or the song the venue does not take"
    )


class ShowMusicSearch(BaseModel):
    model_config = ConfigDict(extra="ignore")
    room: str = _show_room()
    query: str = Field(
        ...,
        max_length=300,
        description="The song to find for the house music, or the link of a Spotify playlist",
    )


class ShowMusicAdd(BaseModel):
    """A song for a room's house music, as a music catalog names it."""

    model_config = ConfigDict(extra="ignore")
    room: str = _show_room()
    title: str = Field(..., max_length=200, description="The song's title")
    artist: str = Field(default="", max_length=200, description="Who recorded it")
    duration: float | None = Field(
        default=None, gt=0, description="The recording's length in seconds, when it is known"
    )


class ShowMusicSong(BaseModel):
    model_config = ConfigDict(extra="ignore")
    title: str = Field(..., max_length=200, description="The song's title")
    artist: str = Field(default="", max_length=200, description="Who recorded it")
    duration: float | None = Field(
        default=None, gt=0, description="The recording's length in seconds, when it is known"
    )


class ShowMusicAddAll(BaseModel):
    """A playlist's songs for a room's house music."""

    model_config = ConfigDict(extra="ignore")
    room: str = _show_room()
    songs: list[ShowMusicSong] = Field(..., min_length=1, max_length=200)


class ShowWalkUpSet(BaseModel):
    """The song a singer walks up to, as a music catalog names it."""

    model_config = ConfigDict(extra="ignore")
    room: str = _show_room()
    singer: str = Field(..., min_length=1, max_length=TEXT_LIMITS["singer"])
    title: str = Field(..., max_length=200, description="The song's title")
    artist: str = Field(default="", max_length=200, description="Who recorded it")
    duration: float | None = Field(
        default=None, gt=0, description="The recording's length in seconds, when it is known"
    )


class ShowMusicClosing(BaseModel):
    model_config = ConfigDict(extra="ignore")
    room: str = _show_room()
    track: str | None = Field(
        default=None,
        pattern=r"^[0-9a-f]{1,32}$",
        description="The song played when the credits roll; null for none",
    )


class ShowVideoSearch(BaseModel):
    model_config = ConfigDict(extra="ignore")
    query: str = Field(..., max_length=120, description="The song to find karaoke videos of")
    more: bool = Field(False, description="List more videos than a first search does")


class ShowRouletteDraw(BaseModel):
    model_config = ConfigDict(extra="ignore")
    room: str = _show_room()
    exclude: list[Annotated[str, StringConstraints(max_length=SHOW_ROULETTE_KEY_MAX)]] = Field(
        default_factory=list,
        max_length=SHOW_QUEUE_MAX * 2,
        description="The keys of what tonight's queue already holds, which are not drawn",
    )
    wheel: ShowWheel = Field(
        default=SHOW_WHEEL_DEFAULT,
        description=(
            "What the wheel holds: the `videos` alone (the songs everybody knows, each sung "
            "to a karaoke video; what a night starts with, and what is drawn from when this "
            "is left out), the `library`'s finished songs alone, or `both`"
        ),
    )


class ShowVideoMark(BaseModel):
    model_config = ConfigDict(extra="ignore")
    mark: Literal["like", "dislike"] | None = Field(
        ..., description="The host's verdict on the video here; null takes it off"
    )
    title: str = Field("", max_length=300)
    channel: str = Field("", max_length=300)


class FeedbackRequest(BaseModel):
    """A note somebody sends from Help or a failure notice."""

    model_config = ConfigDict(extra="ignore")
    kind: Literal["feedback", "problem"] = "feedback"
    message: str = Field(..., min_length=1, max_length=2000)
    screen: str = Field("studio", max_length=20)
    version: str = Field("", max_length=80)
    browser: str = Field("", max_length=80)
    note: str = Field("", max_length=500)

    @field_validator("message")
    @classmethod
    def message_not_blank(cls, value: str) -> str:
        text = " ".join(value.split())
        if not text:
            raise ValueError("Write a short note before sending.")
        return text


class ClientErrorRequest(BaseModel):
    """A browser-side failure the page reports. No cookies and no personal data."""

    model_config = ConfigDict(extra="ignore")
    kind: Literal["error", "rejection", "boundary", "video"]
    message: str = Field(..., min_length=1, max_length=2000)
    screen: str = Field("studio", max_length=20)
    version: str = Field("", max_length=80)
    browser: str = Field("", max_length=80)

    @field_validator("message")
    @classmethod
    def error_not_blank(cls, value: str) -> str:
        text = " ".join(value.split())
        if not text:
            raise ValueError("The report needs a message.")
        return text


class AdminLoginRequest(BaseModel):
    password: str = Field(..., max_length=256, description="The server's admin passphrase")


class AdminSettingsUpdate(BaseModel):
    values: dict[str, Any] = Field(
        ...,
        max_length=64,
        description="Changes by setting id: the value to save, or null to forget the saved one",
    )


class SearchRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    query: str = Field(..., max_length=300, description="Search query")
    limit: int | None = Field(default=5, ge=1, le=50, description="Max results to return")


class SongSearchRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    query: str = Field(
        ...,
        max_length=200,
        description="A song title, an artist, or both; misspellings are tolerated",
    )
    limit: int | None = Field(default=8, ge=1, le=25, description="Max songs to return")


def parse_separation_quality(value: Any, optional: bool = False) -> str | None:
    """A preset id from user input such as " Best ", or a ValueError listing the choices:
    the presets this server offers (SEPARATION_PRESETS)."""
    offered = offered_presets()
    if value is None or (isinstance(value, str) and not value.strip()):
        if optional:
            return None
        raise ValueError("Choose a separation quality: " + ", ".join(offered))
    preset = normalize_preset(value)
    if preset is None:
        raise ValueError("Separation quality must be one of: " + ", ".join(offered))
    if preset not in offered:
        raise ValueError(
            f"This server does not offer {preset.capitalize()} stems. "
            "Choose one of: " + ", ".join(offered)
        )
    return preset


class AlbumSongPick(BaseModel):
    model_config = ConfigDict(extra="ignore")
    number: int = Field(..., ge=1, le=999, description="The song's number on the album")
    title: str | None = Field(
        default=None,
        max_length=TEXT_LIMITS["title"],
        description="The song's name, when the one found is wrong or a stand-in (Track 3)",
    )


class AlbumSongsRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    songs: list[AlbumSongPick] = Field(
        ..., min_length=1, max_length=99, description="The songs of the album to make"
    )
    artist: str | None = Field(
        default=None,
        max_length=TEXT_LIMITS["artist"],
        description="The album's artist, when the one found is wrong",
    )
    created_by: str | None = Field(default=None, max_length=TEXT_LIMITS["singer"])
    separation_quality: str | None = Field(
        default=None,
        description="Stem separation preset for the songs (the album's, else the server default)",
    )

    @field_validator("separation_quality", mode="before")
    @classmethod
    def validate_separation_quality(cls, v: Any) -> str | None:
        return parse_separation_quality(v, optional=True)


class AlbumWholeRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    separation_quality: str | None = Field(default=None)

    @field_validator("separation_quality", mode="before")
    @classmethod
    def validate_separation_quality(cls, v: Any) -> str | None:
        return parse_separation_quality(v, optional=True)


class UploadRetryRequest(BaseModel):
    """Starts a failed or cancelled song from an uploaded file again."""

    model_config = ConfigDict(extra="ignore")
    separation_quality: str | None = Field(
        default=None,
        description="Stem separation preset for this try; the song's own when unset",
    )

    @field_validator("separation_quality", mode="before")
    @classmethod
    def validate_separation_quality(cls, v: Any) -> str | None:
        return parse_separation_quality(v, optional=True)


class ProcessRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    url_or_id: str = Field(
        ...,
        description=(
            "A song link (YouTube, SoundCloud, Bandcamp, Vimeo, Internet Archive, or Spotify, "
            "Apple Music, TIDAL or Deezer, matched to YouTube) or an 11-character YouTube video ID"
        ),
    )
    custom_lyrics: str | None = Field(
        default=None,
        max_length=TEXT_LIMITS["lyrics"],
        description="Optional custom plain or LRC lyrics text",
    )
    retry: bool = Field(
        default=False,
        description=(
            "Start a failed or cancelled song again as it was first asked for: the lyrics "
            "pasted for it then are used, unless custom_lyrics brings others"
        ),
    )
    created_by: str | None = Field(
        default=None,
        max_length=TEXT_LIMITS["singer"],
        description="Optional creator username or nickname",
    )
    separation_quality: str | None = Field(
        default=None,
        description="Stem separation preset: 'fast', 'balanced' or 'best' (server default if unset)",
    )
    title: str | None = Field(
        default=None,
        max_length=TEXT_LIMITS["title"],
        description=(
            "The song's title where the asker knows it (a song picked from the search), so "
            "the song has a name before its download says one"
        ),
    )
    artist: str | None = Field(
        default=None,
        max_length=TEXT_LIMITS["artist"],
        description="The song's artist, as title",
    )

    @field_validator("separation_quality", mode="before")
    @classmethod
    def validate_separation_quality(cls, v: Any) -> str | None:
        return parse_separation_quality(v, optional=True)

    @field_validator("url_or_id")
    @classmethod
    def validate_url_or_id(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("URL or video ID cannot be empty or whitespace")
        clean = v.strip()

        # A link: one song on a supported site
        if clean.startswith(("http://", "https://")) or "/" in clean or "." in clean:
            try:
                link = parse_media_link(clean)
            except UnusableLink as e:
                raise ValueError(str(e)) from e
            if link is None:
                raise ValueError(
                    f"Unsupported link. Paste a song link from {supported_sites_sentence()}. "
                    "For another site, download the audio and add it as a local file."
                )
            return clean

        # Bare ID: check for valid YouTube video ID (Option B: 11-32 chars to accommodate synthetic test IDs like pair_lyr_pitch1)
        if not re.fullmatch(r"^[0-9A-Za-z_-]{11,32}$", clean):
            raise ValueError(
                f"Invalid YouTube video ID '{clean}'. Must be a valid identifier (11-32 characters)."
            )
        return clean


class KaraokeRequestCreate(BaseModel):
    """A song asked for in plain language, for a bot or a hotkey."""

    model_config = ConfigDict(extra="ignore")
    text: str | None = Field(
        default=None,
        max_length=500,
        description=(
            "The request as spoken or typed, e.g. "
            '"Mr. Brightside by the Killers, down a whole step" or "make me Dancing Queen"'
        ),
    )
    title: str | None = Field(
        default=None, max_length=TEXT_LIMITS["title"], description="Song title, if known"
    )
    artist: str | None = Field(
        default=None, max_length=TEXT_LIMITS["artist"], description="Artist, if known"
    )
    source_url: str | None = Field(
        default=None,
        max_length=2000,
        description="A song link to use instead of searching",
    )
    lyrics: str | None = Field(
        default=None, max_length=TEXT_LIMITS["lyrics"], description="Optional plain or LRC lyrics"
    )
    semitones: int | None = Field(
        default=None,
        ge=-12,
        le=12,
        description="Key shift in semitones, applied when the song is ready",
    )
    key_shift: int | None = Field(default=None, ge=-12, le=12, description="Same as semitones")
    tempo: float | None = Field(
        default=None,
        description="Must be 1 or unset: the studio changes key without changing tempo",
    )
    duet: bool | None = Field(
        default=None,
        description="Noted on the request. Split the voices in the studio after the song is ready",
    )
    separation_quality: str | None = Field(
        default=None, description="fast, balanced or best; the server default if unset"
    )
    callback_url: str | None = Field(
        default=None,
        max_length=2000,
        description="http(s) address POSTed when the request finishes or fails",
    )
    on_ambiguous: Literal["pick", "ask"] = Field(
        default="pick",
        description="pick takes the best match; ask returns candidates when two songs are close",
    )
    make_video: bool = Field(
        default=True,
        description="When true, render a 16:9 video after the song is ready so the MP4 link works",
    )
    created_by: str | None = Field(default=None, max_length=TEXT_LIMITS["singer"])

    @field_validator("separation_quality", mode="before")
    @classmethod
    def validate_separation_quality(cls, v: Any) -> str | None:
        return parse_separation_quality(v, optional=True)


class KaraokeRequestChoice(BaseModel):
    model_config = ConfigDict(extra="ignore")
    url: str | None = Field(default=None, description="The candidate's source url")
    index: int | None = Field(
        default=None, ge=0, description="The candidate's place in the list, from 0"
    )


class ApiTokenCreate(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(
        ..., min_length=1, max_length=80, description="Who the token is for, e.g. tesla"
    )
    scopes: list[str] | None = Field(
        default=None, description="requests:write and requests:read; both if unset"
    )


class WordTimingSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")
    word: str = Field(..., description="Word text")
    start_time: float = Field(
        ...,
        ge=0.0,
        le=86400.0,
        allow_inf_nan=False,
        description="Word start time in seconds (non-negative)",
    )
    end_time: float = Field(
        ...,
        ge=0.0,
        le=86400.0,
        allow_inf_nan=False,
        description="Word end time in seconds (non-negative)",
    )

    @model_validator(mode="after")
    def validate_word_timestamps(self) -> "WordTimingSchema":
        if not math.isfinite(self.start_time) or not math.isfinite(self.end_time):
            raise ValueError(f"Word '{self.word}' timestamps must be finite numbers")
        if self.end_time < self.start_time:
            raise ValueError(
                f"Word '{self.word}' end_time ({self.end_time}s) cannot be earlier than start_time ({self.start_time}s)"
            )
        return self


# The longest name a singer part may be given (the stage shows it in a badge)
PART_NAME_MAX = 40

# Every singer label a line may carry, mapped to its part (shared with the studio's stage)
SINGER_ALIASES: dict[str, str] = load("singer_aliases")


class LyricLineSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: int | None = Field(default=None, description="Optional line ID")
    text: str = Field(default="", description="Line text")
    start_time: float = Field(
        ...,
        ge=0.0,
        le=86400.0,
        allow_inf_nan=False,
        description="Line start time in seconds (non-negative)",
    )
    end_time: float = Field(
        ...,
        ge=0.0,
        le=86400.0,
        allow_inf_nan=False,
        description="Line end time in seconds (non-negative)",
    )
    words: list[WordTimingSchema] = Field(
        default_factory=list,
        description="Word-level timing tokens",
    )
    singer: Literal["singer1", "singer2", "both"] = Field(
        default="singer1",
        description="Singer part assignment: 'singer1' (Singer 1 / Lead), 'singer2' (Singer 2 / Partner), or 'both' (Both / Unison)",
    )
    confidence: float | None = Field(
        default=None,
        ge=0.0,
        le=1.0,
        allow_inf_nan=False,
        description="How well the vocal stem supports this line's timing (0-1), when measured",
    )
    align_method: Literal["ctc", "dsp", "lrc", "fallback", "manual"] | None = Field(
        default=None,
        description="How the line was timed (neural, DSP, from the lyrics, fallback, by hand)",
    )
    romaji: str | None = Field(
        default=None,
        max_length=1000,
        description="The romanization of a CJK line, shown under it and used to time it",
    )
    added: Literal["repeat", "heard"] | None = Field(
        default=None,
        description=(
            "Set on a line the server added: 'repeat' for one of the song's own lines the "
            "lyric file left out where it is sung again, 'heard' for words the lyrics never "
            "held, written as they were heard"
        ),
    )
    reviewed: str | None = Field(
        default=None,
        max_length=64,
        description=(
            "Set when somebody marked a flagged line as looking right: the studio's signature "
            "of the line as it was then (utils/lineReview). Its review flags stay off while "
            "the line still matches; any change to its words or timing brings them back"
        ),
    )

    @model_serializer(mode="wrap")
    def _drop_unset_timing_metadata(self, handler):
        data = handler(self)
        for key in ("confidence", "align_method", "added", "romaji", "reviewed"):
            if data.get(key) is None:
                data.pop(key, None)
        return data

    @field_validator("singer", mode="before")
    @classmethod
    def validate_singer_role(cls, v: Any) -> str:
        if v is None:
            return "singer1"
        s = str(v).strip().lower()
        if not s:
            return "singer1"
        if s in SINGER_ALIASES:
            return SINGER_ALIASES[s]
        raise ValueError(
            f"Invalid singer role '{v}'. Expected 'singer1' (lead), 'singer2' (partner), or 'both' (unison)."
        )

    @model_validator(mode="after")
    def validate_line_and_words(self) -> "LyricLineSchema":
        if not math.isfinite(self.start_time) or not math.isfinite(self.end_time):
            raise ValueError("Line timestamps must be finite numbers")
        if self.end_time < self.start_time:
            raise ValueError(
                f"Line end_time ({self.end_time}s) cannot be earlier than start_time ({self.start_time}s)"
            )
        # Enforce non-decreasing monotonic word timestamps
        for i in range(1, len(self.words)):
            if self.words[i].start_time < self.words[i - 1].start_time:
                raise ValueError(
                    f"Non-monotonic word timing: word '{self.words[i].word}' start_time ({self.words[i].start_time}s) "
                    f"is earlier than preceding word '{self.words[i - 1].word}' start_time ({self.words[i - 1].start_time}s)"
                )
        return self


class LyricsUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    lines: list[LyricLineSchema] = Field(..., description="List of lyric line timing models")
    rev: int | None = Field(
        default=None,
        ge=0,
        description="The lyrics revision this save was made from. A stale revision is refused",
    )


class ChordSegmentSchema(BaseModel):
    """Timecoded musical chord segment with interval boundary validation."""

    model_config = ConfigDict(extra="ignore")

    id: str | None = Field(
        default=None,
        description="Optional unique identifier for the chord cue (e.g. 'c1', 'chord-0')",
    )
    start: float = Field(
        ...,
        ge=0.0,
        le=86400.0,
        allow_inf_nan=False,
        description="Chord segment start time in seconds (non-negative finite float)",
    )
    end: float = Field(
        ...,
        ge=0.0,
        le=86400.0,
        allow_inf_nan=False,
        description="Chord segment end time in seconds (strictly greater than start)",
    )
    chord: str = Field(
        ...,
        min_length=1,
        max_length=32,
        description="Chord symbol: root + quality (e.g. 'C', 'Am', 'G7', 'Cmaj7', 'Dm7', 'N', 'C/G')",
    )
    confidence: float | None = Field(
        default=None,
        ge=0.0,
        le=1.0,
        allow_inf_nan=False,
        description="Optional detection confidence score between 0.0 and 1.0",
    )

    @field_validator("chord")
    @classmethod
    def validate_chord_symbol(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("Chord symbol cannot be empty or whitespace")
        return v.strip()

    @model_validator(mode="after")
    def validate_segment_bounds(self) -> "ChordSegmentSchema":
        if not math.isfinite(self.start) or not math.isfinite(self.end):
            raise ValueError("Chord timestamps must be finite numbers")
        if self.start >= self.end:
            raise ValueError(
                f"Invalid chord interval: start ({self.start}s) must be strictly less than end ({self.end}s)"
            )
        return self


class ChordsUpdateRequest(BaseModel):
    """Request payload for updating project chord progression segments."""

    model_config = ConfigDict(extra="ignore")

    chords: list[ChordSegmentSchema] = Field(
        default_factory=list,
        description="List of timecoded chord segments to persist",
    )
    rev: int | None = Field(
        default=None,
        ge=0,
        description="The chords revision this save was made from. A stale revision is refused",
    )

    @field_validator("chords")
    @classmethod
    def validate_monotonicity_and_intervals(
        cls, chords: list[ChordSegmentSchema]
    ) -> list[ChordSegmentSchema]:
        """Enforces strict monotonicity (start < end) and non-overlapping intervals (end_i <= start_{i+1})."""
        for i in range(len(chords) - 1):
            curr = chords[i]
            nxt = chords[i + 1]
            if nxt.start < curr.end:
                raise ValueError(
                    f"Overlapping or non-monotonic chord intervals at indices {i} and {i + 1}: "
                    f"chord '{curr.chord}' ends at {curr.end}s, but next chord '{nxt.chord}' starts at {nxt.start}s "
                    f"(requires end_{i} <= start_{i + 1})"
                )
        return chords


class ProjectChordsResponse(BaseModel):
    """Result payload for project chord queries."""

    # Every field is in the response, so the schema lists them all as required
    model_config = ConfigDict(extra="ignore", json_schema_serialization_defaults_required=True)

    project_id: str = Field(..., description="Unique project identifier")
    chords: list[ChordSegmentSchema] = Field(
        default_factory=list,
        description="Timecoded harmonic chord segments",
    )
    estimated_key: str | None = Field(
        default=None,
        description="Estimated musical key of the track",
    )
    detected: bool = Field(
        default=True,
        description="Whether chords were successfully detected or populated",
    )
    chords_rev: int = Field(
        default=0,
        ge=0,
        description="The revision of the saved chords",
    )


def _part_level(description: str) -> Any:
    return Field(default=None, ge=0.0, le=1.0, allow_inf_nan=False, description=description)


class VocalLevels(BaseModel):
    """Which of a song's vocals stay in the mix (see backend.services.vocal_mix). A level
    that is not set takes the guide vocal's."""

    model_config = ConfigDict(extra="ignore")
    backing: float | None = _part_level(
        "Level of the backing vocals, once the vocals are split into lead and backing"
    )
    by: Literal["lines", "voices"] | None = Field(
        default=None,
        description=(
            "'lines': the lead takes each singer's level during that singer's lines; "
            "'voices': the lead is its male and female voice, each at its level"
        ),
    )
    singer1: float | None = _part_level("Level of the lead during Singer 1's lines")
    singer2: float | None = _part_level("Level of the lead during Singer 2's lines")
    both: float | None = _part_level("Level of the lead during lines sung together")
    male: float | None = _part_level("Level of the male voice, once the voices are split")
    female: float | None = _part_level("Level of the female voice, once the voices are split")

    def stored(self) -> dict[str, Any]:
        """What a song keeps: only what was set, rounded as the mix names it."""
        return normalize_levels(self.model_dump(exclude_none=True))


class MelodyResponse(BaseModel):
    # Every field is in the response, so the schema lists them all as required
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    project_id: str
    version: int = Field(description="The version of the melody analysis that made this")
    source: Literal["lead", "vocals"] = Field(
        description="What the melody was read from: the lead part of split vocals, or the "
        "whole vocal stem"
    )
    detected: bool = Field(description="False when no sung pitch was found")
    start: float = Field(description="Seconds from the start of the song to the first frame")
    hop: float = Field(description="Seconds between frames")
    low: float | None = Field(
        default=None, description="The low end of the sung range, as a MIDI note number"
    )
    high: float | None = Field(
        default=None, description="The high end of the sung range, as a MIDI note number"
    )
    midi: list[float | None] = Field(
        description="One MIDI note number per frame, in the song's original key; null where "
        "nothing is sung"
    )


class PracticeVocalRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    semitones: int = Field(
        default=0,
        ge=-12,
        le=12,
        description="The key the master plays in, in semitones from the original (-12 to +12)",
    )


class PracticeVocalResponse(BaseModel):
    # Every field is in the response, so the schema lists them all as required
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    status: str = Field(description='"ok"')
    url: str = Field(description="Where the song's vocals alone, at that key, are served")
    semitones: int = Field(description="The key of that file, in semitones from the original")


class MixRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    semitones: int = Field(
        default=0,
        ge=-12,
        le=12,
        description="Pitch shift in semitones (-12 to +12)",
    )
    guide_volume: float = Field(
        default=0.0,
        ge=0.0,
        le=1.0,
        allow_inf_nan=False,
        description="Guide vocal blend level (0.0 to 1.0)",
    )
    vocal_levels: VocalLevels | None = Field(
        default=None,
        description="Which vocal parts stay in the mix, and each singer's level",
    )
    seq: int | None = Field(
        default=None,
        ge=0,
        description=(
            "The mix request's place in this song's sequence. A request that finishes after "
            "a later one does not store its key"
        ),
    )


class RenderRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    semitones: int = Field(
        default=0,
        ge=-12,
        le=12,
        description="Pitch shift in semitones (-12 to +12)",
    )
    guide_volume: float = Field(
        default=0.0,
        ge=0.0,
        le=1.0,
        allow_inf_nan=False,
        description="Guide vocal blend level (0.0 to 1.0)",
    )
    vocal_levels: VocalLevels | None = Field(
        default=None,
        description="Which vocal parts stay in the mix, and each singer's level",
    )
    aspect_ratio: Literal["16:9", "9:16"] = Field(
        default="16:9",
        description="Canvas aspect ratio: strictly '16:9' or '9:16'",
    )
    style_config: dict[str, Any] | None = Field(
        default=None,
        description="Visual theme styling options",
    )
    custom_bg_id: str | None = Field(
        default=None,
        description="Optional custom background image ID",
    )
    include_visualizer: bool = Field(
        default=False,
        description="Composite beat-reactive audio visualizer into MP4",
    )
    include_countdown: bool = Field(
        default=True,
        description="Include instrumental gap countdown cues in subtitles",
    )
    include_chords: bool = Field(
        default=False,
        description="Include transposed chord progression cues in subtitles/video overlay",
    )
    sync_mode: Literal["word", "line"] = Field(
        default="word",
        description="Lyric synchronization display mode: 'word' (progressive \\kf sweep) or 'line' (instant solid line highlight)",
    )


class SheetChord(BaseModel):
    """A chord on the sheet, and the stored chords it stands for."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    name: str = Field(..., description="The chord as the sheet writes it")
    indexes: list[int] = Field(
        default_factory=list,
        description="Indexes into the song's stored chords of the chords this one stands for",
    )
    carried: bool = Field(
        default=False, description="It began before the line it opens (still sounding)"
    )


class SheetWord(BaseModel):
    """A word of a line, with the chords that start on it."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    text: str
    space: bool = Field(..., description="Whether a space follows the word in the line")
    start: float = Field(..., description="When the word is sung, in seconds")
    chords: list[SheetChord] = Field(default_factory=list)


class SheetLine(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    text: str
    start: float
    words: list[SheetWord] = Field(default_factory=list)
    part: str | None = Field(
        default=None, description="Who sings from this line on, where the singer changes"
    )
    romaji: str | None = None
    added: str | None = Field(
        default=None, description="'repeat' or 'heard' for a line the studio added"
    )


class SheetSection(BaseModel):
    """A stanza ("lines"), the music around the singing ("intro", "break", "outro") or, for
    a song without lyrics, a row of its chords ("chords")."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    kind: Literal["lines", "intro", "break", "outro", "chords"]
    lines: list[SheetLine] = Field(default_factory=list)
    chords: list[SheetChord] = Field(default_factory=list)
    start: float | None = None
    seconds: int | None = Field(default=None, description="How long an intro, break or outro is")


class SheetKey(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    name: str = Field(..., description="The key the sheet is written in")
    own: str = Field(..., description="The song's own key")
    source: Literal["chosen", "chords", "vocals"]
    sure: bool
    shapes: str | None = Field(
        default=None, description="With a capo: the key of the shapes the hands play"
    )


class SheetCapo(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    capo: int
    key: str | None = None
    chords: list[str] = Field(default_factory=list)


class SheetResponse(BaseModel):
    """A song's chord and lyric sheet (`services/sheet.build`)."""

    model_config = ConfigDict(extra="ignore", json_schema_serialization_defaults_required=True)

    id: str | None = None
    title: str
    artist: str = ""
    mode: Literal["plain", "full", "none"]
    semitones: int = Field(..., description="How far the sheet is moved from the song's own key")
    song_semitones: int = Field(default=0, description="The key set in Audio mix")
    capo: int = 0
    key: SheetKey | None = None
    about: str | None = Field(default=None, description="The key, the move and the capo in words")
    has_chords: bool = False
    capo_suggestion: SheetCapo | None = None
    sections: list[SheetSection] = Field(default_factory=list)


class ProjectMetadataUpdate(BaseModel):
    model_config = ConfigDict(extra="ignore")
    title: str | None = Field(
        default=None,
        max_length=TEXT_LIMITS["title"],
        description="Optional updated track title (max 300 chars)",
    )
    artist: str | None = Field(
        default=None,
        max_length=TEXT_LIMITS["artist"],
        description="Optional updated artist name (max 300 chars)",
    )
    part_names: dict[Literal["singer1", "singer2", "both"], str] | None = Field(
        default=None,
        description="Names for the singer parts shown on the stage (e.g. {'singer2': 'Miho'}); "
        "an empty name goes back to the default label",
    )

    key: str | None = Field(
        default=None,
        max_length=24,
        description="The key the song is in, set by hand (e.g. 'Bb Major', 'F# Minor'); it "
        "wins over the key read from the chords. An empty value takes the choice back",
    )
    user: str | None = Field(
        default=None,
        max_length=TEXT_LIMITS["singer"],
        description="The nickname the change comes from. A new title or artist is taken only "
        "from the nickname that made the song, or from the server's owner",
    )

    @field_validator("key")
    @classmethod
    def _a_key_or_nothing(cls, v: str | None) -> str | None:
        from backend.services.chord_detector import spell_key

        if v is None or not v.strip():
            return v if v is None else ""
        named = spell_key(v)
        if named is None:
            raise ValueError("That is not a key. Write it like 'Bb Major' or 'F# Minor'")
        return named

    @field_validator("part_names")
    @classmethod
    def _clean_part_names(cls, v: dict[str, str] | None) -> dict[str, str] | None:
        if v is None:
            return None
        cleaned = {role: " ".join(str(name).split()) for role, name in v.items()}
        if any(len(name) > PART_NAME_MAX for name in cleaned.values()):
            raise ValueError(f"A part name can be at most {PART_NAME_MAX} characters")
        return cleaned


# The most people one song's favourites list holds: far more than share any one studio, and
# a bound on what a script can write into projects.json through this route
FAVORITES_MAX = 500


class FavoriteRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    user: str = Field(
        ...,
        max_length=TEXT_LIMITS["singer"],
        description="The nickname whose favourites change (the one songs are made under)",
    )
    favorite: bool = Field(
        default=True, description="True keeps the song among the favourites, false drops it"
    )

    @field_validator("user")
    @classmethod
    def _clean_user(cls, v: str) -> str:
        cleaned = " ".join(str(v).split())
        if not cleaned:
            raise ValueError("A nickname is needed to keep favourites under")
        return cleaned


class LyricsReviewedRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    reviewed: bool = Field(
        default=True,
        description=(
            "True marks the song's lyrics as right as they are now, so the lyric check's "
            "warning stays off until the words change; false takes the mark off"
        ),
    )


class RealignLyricsRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    custom_lyrics: str | None = Field(
        default=None,
        max_length=TEXT_LIMITS["lyrics"],
        description="Optional custom plain or LRC lyrics text",
    )
    fetch_lrclib: bool = Field(
        default=False,
        description="Re-query LRCLIB using project title and artist",
    )
    lines: list[LyricLineSchema] | None = Field(
        default=None,
        max_length=5000,
        description="Re-time these lines (the studio's current lyrics) instead of new lyrics",
    )
    background: bool = Field(
        default=False,
        description="Queue the alignment as a background job (202) that may use the neural aligner",
    )
    keep_manual: bool = Field(
        default=False,
        description="Keep the word timing of lines timed by hand (align_method 'manual')",
    )
    lyric_source_id: int | str | None = Field(
        default=None,
        description="The LRCLIB listing that custom_lyrics were taken from, if any",
    )


class RealignLineRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    line: LyricLineSchema = Field(..., description="The line as it is now in the studio")
    prev_end: float | None = Field(
        default=None,
        ge=0.0,
        le=86400.0,
        allow_inf_nan=False,
        description="End of the line before it: the line will not move earlier than this",
    )
    next_start: float | None = Field(
        default=None,
        ge=0.0,
        le=86400.0,
        allow_inf_nan=False,
        description="Start of the line after it: the line will not move later than this",
    )
    engine: Literal["auto", "ctc", "dsp"] | None = Field(
        default=None,
        description="Aligner to try (server setting if unset; 'dsp' for the fast one only)",
    )
    search_window: float = Field(
        default=1.5,
        gt=0.0,
        le=3.0,
        allow_inf_nan=False,
        description="How far (seconds) to look either side of the line's current timing",
    )

    @model_validator(mode="after")
    def validate_neighbours(self) -> "RealignLineRequest":
        if (
            self.prev_end is not None
            and self.next_start is not None
            and self.next_start < self.prev_end
        ):
            raise ValueError("next_start cannot be earlier than prev_end")
        return self


class ReseparateRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    quality: str = Field(..., description="Stem separation preset: 'fast', 'balanced' or 'best'")
    realign_lyrics: bool = Field(
        default=False, description="Re-time the words against the new vocal stem afterwards"
    )
    redetect_chords: bool = Field(
        default=False, description="Replace the chords with a fresh detection afterwards"
    )
    keep_manual: bool = Field(
        default=False,
        description="When re-timing, keep the word timing of lines timed by hand",
    )

    @field_validator("quality", mode="before")
    @classmethod
    def validate_quality(cls, v: Any) -> str:
        return parse_separation_quality(v)


class VocalSplitRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    kind: Literal["lead_backing", "male_female"] = Field(
        default="lead_backing",
        description="Which split of the vocal stem to make: 'lead_backing' or 'male_female'",
    )


class SongLoopRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    prompt: str | None = Field(
        default=None,
        max_length=600,
        description="What the loop shows, in words; leave out to have it written from the lyrics",
    )
    model: str | None = Field(
        default=None,
        max_length=20,
        description="The video model, one of those GET /api/capabilities offers under "
        "song_loop.models; leave out for the server's default",
    )

    @field_validator("prompt", mode="before")
    @classmethod
    def tidy_prompt(cls, v: Any) -> Any:
        """One line of text; an empty one means none was typed."""
        if isinstance(v, str):
            return " ".join(v.split()) or None
        return v

    @field_validator("model", mode="before")
    @classmethod
    def tidy_model(cls, v: Any) -> Any:
        if isinstance(v, str):
            return v.strip().lower() or None
        return v


# ==============================================================================
# Vocal Range & Smart Key Recommendation Schemas
# ==============================================================================

VOICE_PRESETS: set[str] = {
    "Bass",
    "Baritone",
    "Tenor",
    "Alto",
    "Mezzo-Soprano",
    "Soprano",
}

VOICE_PRESET_ALIASES: dict[str, str] = {
    "bass": "Bass",
    "baritone": "Baritone",
    "tenor": "Tenor",
    "alto": "Alto",
    "mezzo-soprano": "Mezzo-Soprano",
    "mezzosoprano": "Mezzo-Soprano",
    "mezzo_soprano": "Mezzo-Soprano",
    "mezzo": "Mezzo-Soprano",
    "soprano": "Soprano",
}

SPN_NOTE_REGEX = re.compile(r"^[A-Ga-g][#b]?[0-9]$")


class VocalRangeData(BaseModel):
    """Acoustic vocal range and key estimation metadata for an isolated vocal track."""

    # Every field is in the response, so the schema lists them all as required
    model_config = ConfigDict(extra="ignore", json_schema_serialization_defaults_required=True)

    is_voiced: bool = Field(
        default=False,
        description="Whether voiced singing frames were detected in the vocal track",
    )
    lowest_note: str | None = Field(
        default=None,
        description="Lowest sung note in Scientific Pitch Notation (e.g. 'C#3')",
    )
    highest_note: str | None = Field(
        default=None,
        description="Highest sung note in Scientific Pitch Notation (e.g. 'E4')",
    )
    lowest_hz: float | None = Field(
        default=None,
        description="Fundamental frequency of lowest sung note in Hertz",
    )
    highest_hz: float | None = Field(
        default=None,
        description="Fundamental frequency of highest sung note in Hertz",
    )
    tessitura_low_note: str | None = Field(
        default=None,
        description="Comfortable tessitura lower bound note (15th percentile)",
    )
    tessitura_high_note: str | None = Field(
        default=None,
        description="Comfortable tessitura upper bound note (85th percentile)",
    )
    tessitura_low_hz: float | None = Field(
        default=None,
        description="Comfortable tessitura lower bound frequency in Hertz",
    )
    tessitura_high_hz: float | None = Field(
        default=None,
        description="Comfortable tessitura upper bound frequency in Hertz",
    )
    median_note: str | None = Field(
        default=None,
        description="Median sung note (50th percentile)",
    )
    median_hz: float | None = Field(
        default=None,
        description="Median fundamental frequency in Hertz",
    )
    estimated_key: str = Field(
        default="Unknown",
        description="Estimated musical key (e.g. 'G Major', 'C# Minor', or 'Unknown')",
    )
    key_confidence: float = Field(
        default=0.0,
        ge=0.0,
        le=1.0,
        description="Confidence score of key estimation between 0.0 and 1.0",
    )
    voiced_frames_count: int = Field(
        default=0,
        ge=0,
        description="Total count of voiced audio frames detected",
    )
    total_frames_count: int = Field(
        default=0,
        ge=0,
        description="Total count of audio frames evaluated",
    )


class KeyRecommendationRequest(BaseModel):
    """Request payload for smart key recommendation."""

    model_config = ConfigDict(extra="ignore")

    target_voice_preset: str | None = Field(
        default=None,
        description="Target voice type preset ('Bass', 'Baritone', 'Tenor', 'Alto', 'Mezzo-Soprano', 'Soprano')",
    )
    custom_low_note: str | None = Field(
        default=None,
        description="Optional custom lowest note in Scientific Pitch Notation (e.g. 'C3', 'F#2')",
    )
    custom_high_note: str | None = Field(
        default=None,
        description="Optional custom highest note in Scientific Pitch Notation (e.g. 'C5', 'A4')",
    )

    @field_validator("target_voice_preset")
    @classmethod
    def validate_preset(cls, v: str | None) -> str | None:
        if v is None:
            return None
        stripped = v.strip()
        if not stripped:
            return None
        canonical = VOICE_PRESET_ALIASES.get(stripped.lower()) or stripped
        if canonical not in VOICE_PRESETS:
            raise ValueError(
                f"Invalid voice preset '{v}'. Must be one of: {', '.join(sorted(VOICE_PRESETS))}"
            )
        return canonical

    @field_validator("custom_low_note", "custom_high_note")
    @classmethod
    def validate_spn_note(cls, v: str | None) -> str | None:
        if v is None:
            return None
        stripped = v.strip()
        if not stripped:
            return None
        if not SPN_NOTE_REGEX.match(stripped):
            raise ValueError(
                f"Invalid scientific pitch notation '{v}'. Expected format like 'C3', 'F#4', 'Bb2'."
            )
        return stripped[0].upper() + stripped[1:]

    @model_validator(mode="after")
    def validate_target_range(self) -> "KeyRecommendationRequest":
        has_preset = bool(self.target_voice_preset)
        has_custom_low = bool(self.custom_low_note)
        has_custom_high = bool(self.custom_high_note)

        if not has_preset and not (has_custom_low and has_custom_high):
            raise ValueError(
                "Must provide either 'target_voice_preset' or both 'custom_low_note' and 'custom_high_note'"
            )
        return self


class KeyRecommendationResponse(BaseModel):
    """Result payload from the smart key recommendation optimizer."""

    # Every field is in the response, so the schema lists them all as required
    model_config = ConfigDict(extra="ignore", json_schema_serialization_defaults_required=True)

    recommended_semitones: int = Field(
        ...,
        ge=-12,
        le=12,
        description="Recommended pitch shift in semitones (-12 to +12)",
    )
    projected_key: str = Field(
        ...,
        description="Projected musical key after semitone transposition",
    )
    projected_low_note: str | None = Field(
        default=None,
        description="Projected lowest note in SPN after transposition",
    )
    projected_high_note: str | None = Field(
        default=None,
        description="Projected highest note in SPN after transposition",
    )
    cost: float = Field(
        default=0.0,
        description="Optimization cost penalty score (lower is better, 0 is ideal fit)",
    )
    is_in_range: bool = Field(
        default=True,
        description="True if transposed vocal range fits within target singer bounds",
    )
    target_preset: str | None = Field(
        default=None,
        description="Echoed voice preset used for recommendation, if applicable",
    )
    original_key: str | None = Field(
        default=None,
        description="Original detected musical key of the vocal track",
    )


class KaraokeProject(BaseModel):
    """Fully typed project model with backward compatibility for existing projects."""

    model_config = ConfigDict(extra="allow")

    id: str = Field(..., description="Unique project identifier")
    track_id: str | None = Field(
        default=None,
        description=(
            "Audio track identifier: a YouTube video ID, or '<site>-<id>' for a link from "
            "another site; uploads have none"
        ),
    )
    url: str | None = Field(
        default=None,
        description="The link the song was made from (a Spotify, Apple Music, TIDAL or Deezer link "
        "for a matched song); uploads have none",
    )
    song_match: dict | None = Field(
        default=None,
        description=(
            "For a Spotify, Apple Music, TIDAL or Deezer link: the song read from the service (site, "
            "title, artist, duration) and the YouTube upload it was matched to (youtube_id, "
            "youtube_title, youtube_url)"
        ),
    )
    status: str = Field(
        default="queued",
        description="Lifecycle status: 'queued', 'downloading', 'separating', 'fetching_lyrics', 'aligning', 'mixing', 'ready', 'error', 'cancelled'",
    )
    progress: int = Field(default=0, ge=0, le=100, description="Pipeline progress percentage")
    status_detail: str | None = Field(default=None, description="Human-readable status description")
    title: str | None = Field(default=None, description="Track title")
    artist: str | None = Field(default=None, description="Artist name")
    duration: float | None = Field(default=None, description="Track duration in seconds")
    semitones: int = Field(default=0, ge=-12, le=12, description="Pitch shift in semitones")
    guide_volume: float = Field(default=0.0, ge=0.0, le=1.0, description="Guide vocal blend level")
    audio_path: str | None = Field(default=None, description="Local path to source WAV audio")
    audio_url: str | None = Field(default=None, description="Static URL to source audio")
    thumbnail_path: str | None = Field(default=None, description="Local path to thumbnail image")
    thumbnail_url: str | None = Field(default=None, description="Static URL to thumbnail image")
    vocals_path: str | None = Field(default=None, description="Local path to isolated vocals stem")
    instrumental_path: str | None = Field(
        default=None, description="Local path to isolated instrumental stem"
    )
    vocals_url: str | None = Field(default=None, description="Static URL to vocals stem")
    instrumental_url: str | None = Field(
        default=None, description="Static URL to instrumental stem"
    )
    master_audio_path: str | None = Field(
        default=None, description="Local path to mixed master audio"
    )
    master_audio_url: str | None = Field(
        default=None, description="Static URL to mixed master audio"
    )
    lines: list[LyricLineSchema] = Field(default_factory=list, description="Timed lyric lines")
    lyric_source: str | None = Field(
        default=None,
        description=(
            "Source of lyrics ('lrclib', 'netease', 'custom', ...; 'heard' for lyrics the "
            "server wrote down from the singing when no listing was found; 'none')"
        ),
    )
    lyric_source_id: int | str | None = Field(
        default=None, description="The LRCLIB listing the lyrics came from, when known"
    )
    lyrics_reviewed: str | None = Field(
        default=None,
        description=(
            "Set when somebody marked the lyrics as right: a fingerprint of their words "
            "(services/lyrics_review). The lyric check's warning stays off while it matches"
        ),
    )
    lyrics_rev: int = Field(
        default=0,
        ge=0,
        description="The revision of the saved lyrics. A save carries the revision it was made from",
    )
    chords_rev: int = Field(
        default=0,
        ge=0,
        description="The revision of the saved chords. A save carries the revision it was made from",
    )
    heard_lyrics: bool = Field(
        default=False,
        description="Whether the singing was written down, so the words as heard can replace a wrong listing",
    )
    part_names: dict[str, str] | None = Field(
        default=None, description="Names given to the singer parts, shown on the stage"
    )
    voice_parts: dict[str, Any] | None = Field(
        default=None,
        description="Whether two voices were heard on the vocal stem when the song was "
        "processed, how clearly, and how many lines the second voice sings. ``applied`` is "
        "false when the lines were left as they were, for the studio to offer the split",
    )
    is_synced: bool = Field(default=True, description="Whether lyrics are time-synchronized")
    created_by: str | None = Field(default="Friend", description="Creator username")
    created_at: int | None = Field(default=None, description="Creation epoch timestamp in seconds")
    vocal_range: VocalRangeData | None = Field(
        default=None,
        description="Acoustic vocal range and key estimation metadata",
    )
    chords: list[ChordSegmentSchema] | None = Field(
        default=None,
        description="Timecoded harmonic chord segments",
    )


class YouTubeStatus(BaseModel):
    """Whether YouTube is answering this server now (GET /api/youtube/status). A kind is
    failing after several failures in a row for different songs, with none working since."""

    downloads_failing: bool = Field(
        description="Song downloads from YouTube are failing: a pasted YouTube link will not work"
    )
    search_failing: bool = Field(description="YouTube searches are failing")


class WhatsNewItem(BaseModel):
    """One feature or fix on the What's new page, already worded for a singer."""

    text: str = Field(description="The change, without commit hashes or changelog markup")


class WhatsNewRelease(BaseModel):
    """One released version on the What's new page."""

    version: str = Field(description="The release, as 2.38.0")
    date: str = Field(description="The day it was released, as 2026-12-31")
    features: list[WhatsNewItem] = Field(description="What the release added")
    fixes: list[WhatsNewItem] = Field(description="What the release fixed")


class WhatsNewNotes(BaseModel):
    """GET /api/whats-new: every release CHANGELOG.md holds that has a feature or a fix."""

    releases: list[WhatsNewRelease] = Field(description="Newest first")
