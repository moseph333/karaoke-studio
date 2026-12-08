/**
 * How the stats pages (a venue's on the host screen, the owner's Server stats) write their
 * numbers: counts, lengths of time, sizes and days, in plain words.
 */

/** How many minutes this browser's clock is ahead of UTC: the server counts days by it. */
export function clockMinutes(now: Date = new Date()): number {
  const minutes = -now.getTimezoneOffset();
  return Number.isFinite(minutes) ? minutes : 0;
}

export function countWords(n: number): string {
  return Math.round(n).toLocaleString();
}

/** "1 song", "3 songs", "1,204 songs". */
export function plural(n: number, one: string, many: string = `${one}s`): string {
  return `${countWords(n)} ${Math.round(n) === 1 ? one : many}`;
}

/** A length of time in its two largest units: "45 s", "12 min", "3 h 5 min", "2 d 4 h". */
export function durationWords(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} d ${hours % 24} h` : `${days} d`;
}

const SIZES = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** A size on disk: "0 B", "512 KB", "1.4 GB". */
export function sizeWords(bytes: number): string {
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < SIZES.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const shown = unit < 3 || value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${shown.toLocaleString()} ${SIZES[unit]}`;
}

/** The day a server date ("2025-12-05") names, here: no clock moves it. */
function localDay(day: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** "Fri 5 Dec" for a list of days; the year too once it is not this one. */
export function dayWords(day: string, now: Date = new Date()): string {
  const date = localDay(day);
  if (!date) return day;
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** "5 December 2025", for a moment in seconds since 1970. */
export function dateWords(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/** "5 December, 21:14", for a moment in seconds since 1970: the day and the time of
 *  something recent. */
export function momentWords(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString(undefined, {
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** How much of `whole` a part is, as a bar's width: 0 to 100. */
export function share(part: number, whole: number): number {
  if (!(whole > 0) || !(part > 0)) return 0;
  return Math.min(100, (part / whole) * 100);
}
