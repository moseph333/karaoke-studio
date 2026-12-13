/**
 * A singer's setlist: the songs they sang on one night, in the order they sang them, to be
 * drawn as a picture they keep or share (`utils/setlistPoster`, `setlist/SetlistPicture`).
 *
 * A guest's phone asks the venue for its own (`utils/showJoin.readSetlist`): the songs sung
 * from this phone's sign-ups tonight and, for somebody who signed up on a paper slip, the
 * ones sung under the name the host called. The host screen makes one for any singer of a
 * past night from that night's songs (`singersOfNight`).
 *
 * A karaoke video's title says what kind of video it is ("ABBA - Dancing Queen (Karaoke
 * Version)", "Dancing Queen - ABBA | Karaoke Version | KaraFun"), and a setlist names the
 * song. `songLine` takes those parts off and leaves the rest as it was written: it never
 * guesses which side of a dash is the artist, since channels write it both ways, and names
 * an artist only where the title does ("in the style of ABBA").
 *
 * The phone keeps the last setlist it was given (`keepSetlist`): a venue's code opens
 * nothing once the host closes sign-up, which is when a singer wants their picture.
 */

import rule from '@shared/show_blocklist_rule.json';

export interface SetlistSong {
  title: string;
  /** A library song's artist; a karaoke video's channel. */
  artist: string;
  kind: 'library' | 'youtube';
  /** When it ended, in seconds since 1970; 0 where the venue does not say. */
  at: number;
  /** How many people loved it while it was sung, once somebody did. Said under the
   *  picture, not on it. */
  loves?: number;
}

export interface SetlistNight {
  title: string;
  startedAt: number;
  endedAt: number;
}

export interface Setlist {
  /** The night the songs were sung on; null when nothing has been sung tonight. */
  night: SetlistNight | null;
  /** The name the last of the songs was sung under. */
  singer: string;
  /** How many of the night's songs were sung under the name asked by; 0 without one, and
   *  when nobody was called that. */
  byName: number;
  songs: SetlistSong[];
}

export const NO_SETLIST: Setlist = { night: null, singer: '', byName: 0, songs: [] };

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

function asSong(value: unknown): SetlistSong | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const title = text(raw.title).trim();
  if (!title) return null;
  return {
    title,
    artist: text(raw.artist),
    kind: raw.kind === 'library' ? 'library' : 'youtube',
    at: count(raw.at),
    ...(count(raw.loves) ? { loves: Math.round(count(raw.loves)) } : {}),
  };
}

/** The setlist in a server's answer. A venue whose server is from before setlists, or an
 *  answer that is not one, is no setlist. */
export function parseSetlist(body: unknown): Setlist {
  const raw = (body ?? {}) as Record<string, unknown>;
  const night = raw.night as Record<string, unknown> | null | undefined;
  if (!night || typeof night !== 'object') return NO_SETLIST;
  const songs = (Array.isArray(raw.songs) ? raw.songs : [])
    .map(asSong)
    .filter((song): song is SetlistSong => song !== null);
  return {
    night: {
      title: text(night.title).trim() || 'Karaoke night',
      startedAt: count(night.started_at),
      endedAt: count(night.ended_at),
    },
    singer: text(raw.singer).trim(),
    byName: count(raw.by_name),
    songs,
  };
}

// --- A song's line ---------------------------------------------------------------------------

/** A song as a setlist names it. */
export interface SetlistLine {
  title: string;
  /** Named only where it is known: a library song's, or the one a video's title gives. */
  artist: string;
}

/** Words that say a part of a title is about the video, wherever they stand. */
const STRONG_WORDS = new Set([
  'karaoke',
  'videoke',
  'ktv',
  'lyrics',
  'lyric',
  'instrumental',
  'singalong',
]);
const STRONG_PHRASE =
  /(?:^|[^\p{L}\p{N}])(?:karaoke|videoke|ktv|lyrics?|instrumental|sing[- ]?along|minus one|backing track|no (?:lead )?vocals?)(?:$|[^\p{L}\p{N}])/iu;
/** Words that say so only beside one of those, or alone in brackets ("(Lower Key)"). */
const WEAK_WORDS = new Set([
  ...rule.version_words,
  '4k',
  'key',
  'lower',
  'higher',
  'original',
  'male',
  'female',
  'songs',
  'guide',
  'melody',
  'vocal',
  'vocals',
  'lead',
]);

/** "(In the Style of ABBA)", "originally performed by ABBA": the one way a title says
 *  who the song is by. */
const STYLE_OF =
  /[([]?\s*(?:in the style of|(?:as )?made famous by|originally (?:performed |recorded |sung )?by|as performed by)\s+([^()[\]|｜•]+?)\s*[)\]]?(?=\s*(?:$|[([|｜•]))/iu;
const BRACKETED = /[([{【]([^()[\]{}【】]*)[)\]}】]/gu;
const BETWEEN_CHUNKS = /\s*[|｜•]\s*/u;
const BETWEEN_PIECES = /\s+[-–—]\s+/u;

const wordKey = (token: string): string => token.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const wordsOf = (part: string): string[] => part.split(/\s+/u).map(wordKey).filter(Boolean);
const isAboutVideo = (word: string): boolean => STRONG_WORDS.has(word) || WEAK_WORDS.has(word);

/** Whether a whole part says nothing of the song: only what kind of video it is, or the
 *  channel that made it. */
function saysNothing(part: string, channel: Set<string>): boolean {
  const words = wordsOf(part);
  return words.every((word) => isAboutVideo(word) || channel.has(word));
}

/** A part without the words about the video at its ends: "Dancing Queen Karaoke Version"
 *  is "Dancing Queen". A word like "on" or "with" goes only from the karaoke word on, so
 *  a song that ends in one keeps it. */
function withoutVideoWords(part: string): string {
  let tokens = part.split(/\s+/u).filter(Boolean);
  const about = (token: string) => {
    const word = wordKey(token);
    return !word || isAboutVideo(word);
  };
  let from = tokens.length;
  while (from > 0 && about(tokens[from - 1])) from -= 1;
  const strongAfter = tokens.findIndex(
    (token, index) => index >= from && STRONG_WORDS.has(wordKey(token))
  );
  if (strongAfter >= 0) tokens = tokens.slice(0, strongAfter);
  let to = 0;
  while (to < tokens.length && about(tokens[to])) to += 1;
  let strongBefore = -1;
  for (let index = 0; index < to; index += 1) {
    if (STRONG_WORDS.has(wordKey(tokens[index]))) strongBefore = index;
  }
  if (strongBefore >= 0) tokens = tokens.slice(strongBefore + 1);
  return tokens.join(' ');
}

function withoutVideoParts(written: string, channel: Set<string>): string {
  const bare = written.replace(BRACKETED, (whole, inner: string) =>
    STRONG_PHRASE.test(inner) || saysNothing(inner, channel) ? ' ' : whole
  );
  const chunks = bare
    .split(BETWEEN_CHUNKS)
    .filter((chunk) => !saysNothing(chunk, channel))
    .map((chunk) =>
      chunk
        .split(BETWEEN_PIECES)
        .filter((piece) => !saysNothing(piece, channel))
        .map(withoutVideoWords)
        .filter(Boolean)
        .join(' - ')
    )
    .filter(Boolean);
  return chunks
    .join(' - ')
    .replace(/\s+/gu, ' ')
    .replace(/^[\s\-–—:,]+|[\s\-–—:,]+$/gu, '');
}

/** A song as a setlist names it: a library song by its title and artist, a karaoke video
 *  by its title without the parts that are about the video. */
export function songLine(song: Pick<SetlistSong, 'title' | 'artist' | 'kind'>): SetlistLine {
  const written = song.title.replace(/\s+/gu, ' ').trim();
  if (song.kind === 'library') return { title: written, artist: song.artist.trim() };
  const channel = new Set(wordsOf(song.artist));
  const styled = STYLE_OF.exec(written);
  const rest = styled
    ? `${written.slice(0, styled.index)} ${written.slice(styled.index + styled[0].length)}`
    : written;
  const title = withoutVideoParts(rest, channel);
  const artist = styled ? withoutVideoParts(styled[1], channel) : '';
  // A title that was nothing but those parts stays as it was written
  return title ? { title, artist } : { title: written, artist: '' };
}

// --- In words --------------------------------------------------------------------------------

/** The day a setlist is of, with its year: the picture is kept. */
export function setlistDay(at: number): string {
  return new Date(at * 1000).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/** "3 songs". */
export function songCount(songs: number): string {
  return `${songs} ${songs === 1 ? 'song' : 'songs'}`;
}

/** What the picture is called as a file: "setlist-dana-2026-11-27.png". */
export function setlistFileName(singer: string, at: number): string {
  const name = singer
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/[^A-Za-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
    .slice(0, 40);
  const day = new Date((at || Date.now() / 1000) * 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const date = `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
  return `setlist${name ? `-${name}` : ''}-${date}.png`;
}

/** What the picture says, for somebody who cannot see it. */
export function setlistInWords(setlist: Setlist): string {
  const songs = setlist.songs
    .map((song) => {
      const line = songLine(song);
      return line.artist ? `${line.title} by ${line.artist}` : line.title;
    })
    .join('; ');
  const night = setlist.night;
  const where = night
    ? `, ${night.title}${night.endedAt ? `, ${setlistDay(night.endedAt)}` : ''}`
    : '';
  return `Setlist of ${setlist.singer || 'tonight'}${where}: ${songs}`;
}

// --- The singers of a night, for the host screen ------------------------------------------------

/** What makes two names one singer: the name, whatever its capitals and spacing (the rule
 *  the queue takes turns by, and the history keeps singers by). */
export const singerKey = (name: string): string =>
  name.replace(/\s+/gu, ' ').trim().toLocaleLowerCase();

export interface NightSinger {
  /** The name as it was last written that night. */
  name: string;
  songs: SetlistSong[];
}

/** A night's songs, in the order they were sung, as each singer's own: whoever sang first
 *  comes first. A duet or a group is a song of each of its singers. */
export function singersOfNight(
  songs: Array<SetlistSong & { singer: string; partners?: readonly string[] }>
): NightSinger[] {
  const found = new Map<string, NightSinger>();
  for (const song of songs) {
    for (const name of [song.singer, ...(song.partners ?? [])]) {
      const key = singerKey(name);
      if (!key) continue;
      const singer = found.get(key) ?? { name, songs: [] };
      singer.name = name;
      singer.songs.push({ title: song.title, artist: song.artist, kind: song.kind, at: song.at });
      found.set(key, singer);
    }
  }
  return [...found.values()];
}

// --- Kept on the phone -----------------------------------------------------------------------

export const KEPT_SETLIST_STORAGE_KEY = 'karaoke_join_setlist';
export const SETLIST_NAME_STORAGE_KEY = 'karaoke_join_setlist_name';
/** How long after a night's last song the phone still shows the setlist it kept: through
 *  the morning after, and gone before the venue's next night. */
export const KEPT_SETLIST_SEC = 18 * 3600;

/** Keeps the setlist this phone was given under the venue's code, or forgets the one kept
 *  when there is none to keep. */
export function keepSetlist(code: string, setlist: Setlist): void {
  try {
    if (setlist.night && setlist.songs.length > 0) {
      localStorage.setItem(KEPT_SETLIST_STORAGE_KEY, JSON.stringify({ code, setlist }));
    } else {
      localStorage.removeItem(KEPT_SETLIST_STORAGE_KEY);
    }
  } catch {
    // Shown while the page is open
  }
}

/** The setlist kept for this code, while its night is recent enough to be tonight's. */
export function keptSetlist(code: string, now: number = Date.now()): Setlist {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEPT_SETLIST_STORAGE_KEY) ?? 'null');
    const raw = (stored ?? {}) as { code?: unknown; setlist?: Setlist };
    const night = raw.setlist?.night;
    if (raw.code !== code || !night || !Array.isArray(raw.setlist?.songs)) return NO_SETLIST;
    if (now / 1000 - count(night.endedAt) >= KEPT_SETLIST_SEC) return NO_SETLIST;
    const songs = raw.setlist.songs
      .map(asSong)
      .filter((song): song is SetlistSong => song !== null);
    if (songs.length === 0) return NO_SETLIST;
    return {
      night: {
        title: text(night.title) || 'Karaoke night',
        startedAt: count(night.startedAt),
        endedAt: count(night.endedAt),
      },
      singer: text(raw.setlist.singer),
      byName: 0,
      songs,
    };
  } catch {
    return NO_SETLIST;
  }
}

/** The name a singer who signed up on paper gave this phone to find their songs by. */
export function loadSetlistName(): string {
  try {
    return localStorage.getItem(SETLIST_NAME_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveSetlistName(name: string): void {
  try {
    if (name) localStorage.setItem(SETLIST_NAME_STORAGE_KEY, name);
    else localStorage.removeItem(SETLIST_NAME_STORAGE_KEY);
  } catch {
    // Typed again next time
  }
}
