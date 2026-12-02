"""What a karaoke video's title says about the version it is (``show_search.describe``).

A search for one song lists a dozen uploads that are not the same thing to sing to: a lower
key, a piano arrangement, one half of a duet, the record itself. The titles here are the
ones YouTube listed for the songs named, with the words that were typed to find them.
"""

import pytest

from backend.services.show_search import MAX_NOTES, describe


@pytest.mark.parametrize(
    ("typed", "title", "channel", "notes"),
    [
        # The plain version says nothing: no notes
        ("dancing queen", "ABBA - Dancing Queen (Karaoke Version)", "Sing King", []),
        (
            "dancing queen",
            "Dancing Queen - ABBA | Karaoke Version | KaraFun",
            "KaraFun Karaoke",
            [],
        ),
        # Keys
        (
            "shallow",
            "Lady Gaga, Bradley Cooper - Shallow (LOWER Key Karaoke Instrumental) A Star Is Born",
            "Mega Karaoke Songs",
            ["Lower key"],
        ),
        (
            "piano man",
            "Billy Joel - Piano Man (Piano Karaoke Version) (LOWER -3)",
            "Piano Karaoke",
            ["Lower key", "Piano"],
        ),
        (
            "slow hands",
            "Niall Horan - Slow Hands (Higher Key) Karaoke Piano",
            "Sing2Piano | Piano Karaoke Instrumentals",
            ["Higher key", "Piano"],
        ),
        (
            "dancing queen",
            "Dancing Queen - ABBA (Full Band Karaoke) Female Key - Instrumental",
            "KB Arrangements Ph",
            ["Female key"],
        ),
        (
            "shallow",
            "Shallow - Lady Gaga & Bradley Cooper (Male Key - Piano Karaoke)",
            "KaraoKeysPH | Piano Karaoke Instrumentals",
            ["Male key", "Piano"],
        ),
        (
            "bohemian rhapsody",
            "Bohemian Rhapsody  Karaoke Version Female Version",
            "Videoke Lovers",
            ["Female key"],
        ),
        (
            "live and let die",
            "Live & Let Die Karaoke - Original Key + Background Vocal Guns N Roses",
            "Juhaimi Majid",
            ["Original key", "Backing vocals"],
        ),
        (
            "piano man",
            "Billy Joel - Piano Man Karaoke Instrumental Lower Higher Female & Original Key",
            "Karaoke All Keys",
            ["Several keys"],
        ),
        # One key said in two words is not several keys
        (
            "dancing queen",
            "Dancing Queen - ABBA (Full Band Karaoke) Lower Female Key - Instrumental",
            "KB Arrangements Ph",
            ["Lower key", "Female key"],
        ),
        (
            "shallow",
            "Shallow (Karaoke) Higher Male Key",
            "Karaoke Keys",
            ["Higher key", "Male key"],
        ),
        (
            "shallow",
            "Lady Gaga, Bradley Cooper - Shallow Karaoke Instrumental Lower Higher Male Female "
            "& Original Key",
            "Karaoke All Keys",
            ["Several keys"],
        ),
        ("halo", "Beyoncé - Halo (Karaoke) Key -2", "Karaoke Keys", ["Lower key"]),
        ("halo", "Beyoncé - Halo (Karaoke +3 semitones)", "Karaoke Keys", ["Higher key"]),
        # Duets
        (
            "shallow",
            "Shallow (Karaoke Duet) - Lady Gaga & Bradley Cooper",
            "karaoke SESH",
            ["Duet"],
        ),
        (
            "shallow",
            "Shallow (Bradley Cooper Part Only - Karaoke) - A Star Is Born",
            "Clark On Stage",
            ["One part of a duet"],
        ),
        (
            "love shack",
            "Love Shack B-52s Karaoke - Male Vocals Only - You sing Female Vocals",
            "Isabella Ferrari",
            ["One part of a duet"],
        ),
        (
            "love shack",
            "B-52's - Love Shack (Female Only Karaoke)",
            "FT Karaoke",
            ["One part of a duet"],
        ),
        # Backing vocals and guides
        (
            "bohemian rhapsody",
            "Bohemian Rhapsody (Instrumental Karaoke) | With Backing Vocals",
            "My Karaoke",
            ["Backing vocals"],
        ),
        (
            "bohemian rhapsody",
            "Queen - Bohemian Rhapsody (Karaoke Studio Version) (Without Backing Vocals) "
            "with Lyrics On Screen",
            "Vocal Star Karaoke",
            ["No backing vocals"],
        ),
        (
            "sweet caroline",
            "Neil Diamond -  Sweet Caroline - Karaoke w/Backup Vocals",
            "Classic Hits Karaoke",
            ["Backing vocals"],
        ),
        (
            "shallow",
            "Shallow - Lady Gaga, Bradley Cooper Karaoke 【No Guide Melody】 Instrumental",
            "EdKara",
            ["No guide melody"],
        ),
        (
            "i will always love you",
            "I Will Always Love You - Whitney Houston Karaoke【Guide Melody】",
            "EdKara",
            ["Guide melody"],
        ),
        (
            "piano man",
            "Billy Joel - Piano Man (Karaoke Studio Version) (Vocal Guide) with Lyrics On Screen",
            "Vocal Star Karaoke",
            ["Guide vocal"],
        ),
        # Arrangements and edits
        ("shallow", "Shallow - Acoustic karaoke", "Acoustic Lounge", ["Acoustic"]),
        (
            "dancing queen",
            "Dancing Queen - ABBA (Slow Piano Karaoke)",
            "Sing2Piano",
            ["Piano", "Slow"],
        ),
        (
            "i will always love you",
            "I Will Always Love You - Whitney Houston | Smooth Jazz KARAOKE",
            "Kopa Kopi Karaoke",
            ["Jazz"],
        ),
        (
            "sweet caroline",
            "Sweet Caroline (live) - Elvis Presley | Karaoke Version | KaraFun",
            "KaraFun Karaoke",
            ["Live"],
        ),
        (
            "bohemian rhapsody",
            "Queen - Bohemian Rhapsody (Live Aid) (Melody) (Karaoke Version)",
            "ZZang KARAOKE",
            ["Guide melody", "Live"],
        ),
        (
            "love shack",
            "Love Shack (Album Version) - The B-52's | Karaoke Version | KaraFun",
            "KaraFun Karaoke",
            ["Album version"],
        ),
        (
            "love shack",
            "Love Shack (single edit) - The B-52's | Karaoke Version | KaraFun",
            "KaraFun Karaoke",
            ["Single version"],
        ),
    ],
)
def test_a_title_says_which_version_the_video_is(typed, title, channel, notes):
    said = describe(title, channel, typed)

    assert said == {"karaoke": True, "notes": notes}


@pytest.mark.parametrize(
    ("typed", "title", "channel"),
    [
        # The song's own name is not a version
        ("piano man", "Billy Joel - Piano Man (Karaoke Version)", "Sing King"),
        ("piano man", "Billy Joel - Piano Man KARAOKE", "KEEP THE BEST ALIVE"),
        ("piano man", "Billy Joel | Piano Man | Karaoke", "Reekies Karaoke"),
        # Nor is it when only the artist was typed
        ("billy joel", "Billy Joel - Piano Man KARAOKE", "KEEP THE BEST ALIVE"),
        ("billy joel", "Billy Joel | Piano Man | Karaoke", "Reekies Karaoke"),
        ("wings", "Wings - Live And Let Die - Karaoke Version from Zoom Karaoke", "Zoom Karaoke"),
        ("mccartney", "Live and Let Die - Paul McCartney (KARAOKE)", "MrEntertainerKaraoke"),
        ("niall horan", "Niall Horan - Slow Hands KARAOKE", "MeowMelody"),
        ("conway twitty", "Slow Hand - Conway Twitty | Karaoke Version | KaraFun", "KaraFun"),
        # A song whose name is in brackets, typed
        ("live", "Some Band - Forever (Live) (Karaoke Version)", "Sing King"),
    ],
)
def test_a_word_of_the_songs_name_is_not_read_as_a_version(typed, title, channel):
    assert describe(title, channel, typed)["notes"] == []


def test_a_version_named_like_the_song_is_still_that_version():
    # "Piano Man" as a piano arrangement: the part in brackets calls itself a version
    said = describe(
        "Billy Joel - Piano Man (Karaoke Piano) | Sing2Piano | Piano Karaoke Instrumentals",
        "Sing2Piano | Piano Karaoke Instrumentals",
        "piano man",
    )

    assert said["notes"] == ["Piano"]


@pytest.mark.parametrize(
    ("title", "channel"),
    [
        ("Queen - Bohemian Rhapsody (Lyrics)", "7clouds Rock"),
        ("Queen – Bohemian Rhapsody (Official Video Remastered)", "Queen Official"),
        ("Paul McCartney & Wings - Live And Let Die (Audio)", "PAUL McCARTNEY"),
        ("Niall Horan - Slow Hands (Official Lyric Video)", "Niall Horan"),
        ("Mark Ronson, Amy Winehouse - Valerie (Traducida al Español)", "Aureal"),
        (
            "A Star is Born - Shallow Sing-Along (Lady Gaga & Bradley Cooper) | Netflix",
            "Still Watching Netflix",
        ),
        # Called karaoke, and somebody singing it
        (
            'Girl Sings "I Will Always Love You" Karaoke at Supermarket AMAZING!',
            "Gaming Together (Ian & Viv)",
        ),
        # The record, on a channel with karaoke in its name
        ("ABBA - Dancing Queen (Official Music Video)", "Karaoke Hits Daily"),
    ],
)
def test_the_record_and_performances_are_not_called_karaoke(title, channel):
    assert describe(title, channel, "whatever")["karaoke"] is False


@pytest.mark.parametrize(
    ("title", "channel"),
    [
        # The channel says what the title does not
        (
            'Love Shack (Duet) in the Style of "The B-52\'s" with lyrics (no lead vocal)',
            "Stingray Karaoke",
        ),
        ("ABBA - Dancing Queen (Instrumental)", "ABBA"),
        ("Dancing Queen - ABBA (Backing Track)", "Guitar Tracks"),
        ("【カラオケ】Dancing Queen / ABBA", "歌っちゃ王"),
        ("Sweet Caroline - KARAOKE VERSION - as popularized by Neil Diamond", "Pinoy Videoke"),
    ],
)
def test_a_karaoke_video_is_known_by_its_title_or_its_channel(title, channel):
    assert describe(title, channel, "whatever")["karaoke"] is True


def test_a_song_called_singing_is_still_karaoke():
    said = describe(
        "Singing In The Rain - Gene Kelly (Karaoke Version)", "Sing King", "singing in the rain"
    )

    assert said["karaoke"] is True


def test_only_a_few_notes_are_given():
    said = describe(
        "Song (Lower Key) (Duet) (With Backing Vocals) (Guide Melody) (Slow Piano Karaoke) (Live)",
        "Karaoke",
        "song",
    )

    assert len(said["notes"]) == MAX_NOTES
    assert said["notes"] == ["Lower key", "Duet", "Backing vocals", "Guide melody"]


# --- The start of the description, which the search gives too --------------------------------


@pytest.mark.parametrize(
    ("typed", "title", "description", "notes"),
    [
        # What the title leaves out
        (
            "sweet caroline",
            "Neil Diamond - Sweet Caroline (Karaoke Version) with Lyrics On Screen",
            "Neil Diamond - Sweet Caroline (Karaoke Version with Lyrics) Instrumental in "
            "Original Key. Song Lyrics: (Intro) (Upbeat, brass-led ...",
            ["Original key"],
        ),
        (
            "love shack",
            "Love Shack - The B-52's | Karaoke",
            'Karaoke version of "Love Shack" by The B-52\'s in Original key. Sing along to '
            "this high-quality karaoke instrumental with on-screen ...",
            ["Original key"],
        ),
        (
            "sweet caroline",
            "Sweet Caroline - Neil Diamond (Real Sound Karaoke) @BackingBandkaraoke",
            'Sing "Sweet Caroline" by Neil Diamond with this High-Quality Karaoke Version. '
            "Male Key | No Guide Melody | Lyrics On Screen ...",
            ["Male key", "No guide melody"],
        ),
        # Beside what the title says, in its place among the notes
        (
            "halo",
            "Beyoncé - Halo (Karaoke) with backing vocals",
            "Beyoncé - Halo karaoke in a lower key, for lower voices ...",
            ["Lower key", "Backing vocals"],
        ),
        (
            "shallow",
            "Shallow (Karaoke Version)",
            "Shallow Karaoke Instrumental Lower Higher Male & Original Key Lyrics ...",
            ["Several keys"],
        ),
    ],
)
def test_a_description_adds_what_the_title_does_not_say(typed, title, description, notes):
    assert describe(title, "A Karaoke Channel", typed, description)["notes"] == notes


@pytest.mark.parametrize(
    ("typed", "title", "description", "notes"),
    [
        # It points to the other upload: the title is the one that is right
        (
            "shallow",
            "Shallow - Lady Gaga, Bradley Cooper Karaoke 【No Guide Melody】 Instrumental",
            "With guide melody ver. https://youtu.be/1RWsvuPEoQQ ☆BGM the Greatest Hits ...",
            ["No guide melody"],
        ),
        (
            "valerie",
            "Valerie - Amy Winehouse [Acoustic Karaoke | Male Key]",
            "If you want to use this karaoke ↓ Original Key - https://youtu.be/DYb0VLWx3Q0 "
            "Male Key - https://youtu.be/iOzC3JTXHhg If you ...",
            ["Male key", "Acoustic"],
        ),
        # A list of the song's uploads says nothing of this one, with links or without
        (
            "valerie",
            "Valerie - Amy Winehouse (Karaoke)",
            "Original Key - https://youtu.be/DYb0VLWx3Q0 Male Key - https://youtu.be/iOzC3JTXHhg",
            [],
        ),
        (
            "valerie",
            "Valerie - Amy Winehouse (Karaoke)",
            "Also on this channel: original key, lower key and higher key.",
            [],
        ),
        (
            "valerie",
            "Valerie - Amy Winehouse (Karaoke)",
            "Also on this channel: the original key and a lower key.",
            [],
        ),
        # A key in the title is the video's key, whatever else is named
        (
            "halo",
            "Beyoncé - Halo (Lower Key) Karaoke",
            "Beyoncé - Halo in the original key is here too ...",
            ["Lower key"],
        ),
        # Not a promise
        (
            "piano man",
            "Billy Joel | Piano Man | Karaoke",
            "Karaoke track, with lyrics, made from the original artists audio, with backing "
            "vocals if possible. Piano Man is a song written and ...",
            [],
        ),
        # Single words are read from titles only: this is the channel talking
        (
            "valerie",
            "Valerie - Amy Winehouse (Karaoke)",
            "Don't miss the update of our new Acoustic karaoke videos, live every week ...",
            [],
        ),
        # The song's own words
        (
            "original key",
            "Some Band - Original Key (Karaoke Version)",
            "Some Band - Original Key karaoke with lyrics ...",
            [],
        ),
    ],
)
def test_a_description_is_not_taken_at_its_word(typed, title, description, notes):
    assert describe(title, "A Karaoke Channel", typed, description)["notes"] == notes


def test_a_description_does_not_make_a_video_karaoke():
    said = describe(
        "ABBA - Dancing Queen (Lyrics)",
        "7clouds",
        "dancing queen",
        "Karaoke version in original key",
    )

    assert said["karaoke"] is False
