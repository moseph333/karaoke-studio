/**
 * Project Library Component
 *
 * The song library below the intake band, laid out as a setlist: "My Songs" / "Favorites" /
 * "Community Library" tabs, search, status filter and sort, and one row per song with its
 * number, cover, title, artist and length. A song that is still being made, or failed, says
 * so in place of its length; a finished song says nothing. Shows skeleton rows while the
 * library loads.
 *
 * The heart on a row keeps the song among the current nickname's favourites
 * (`utils/favorites`): it answers at once and goes back if the server does not save it.
 */

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Clock,
  XCircle,
  Disc3,
  Heart,
  type LucideIcon,
  Music,
  Pencil,
  RefreshCw,
  Search,
  SearchX,
  Trash2,
  X,
} from 'lucide-react';
import { ProjectState } from '../../types';
import { apiFetch, readApiError } from '../../api';
import { DeleteConfirmModal } from '../DeleteConfirmModal';
import { canChangeSong } from '../../utils/songOwner';
import { EditMetadataModal } from '../EditMetadataModal';
import { FavoriteButton } from '../FavoriteButton';
import { IconButton } from '../ui/IconButton';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { Skeleton } from '../ui/Skeleton';
import { Spinner } from '../ui/Spinner';
import { fieldFocus, focusRing } from '../ui/variants';
import { cn } from '../../utils/cn';
import { coverArt } from '../../utils/coverArt';
import { isFavorite, saveFavorite } from '../../utils/favorites';
import { noteLibrary } from '../../utils/achievementLog';
import { LIBRARY_CHANGED_EVENT } from '../../utils/songBin';
import { SONG_FINISHED_EVENT, stillBeingMade } from '../../utils/readyNotice';
import { formatTime } from '../../utils/format';
import { useToast } from '../../hooks/useToast';
import { focusQuietly } from '../../utils/focusIntent';

/** How many songs the library holds, reported after each successful load. */
export interface LibraryCounts {
  /** Songs made by the current user. */
  mine: number;
  /** Every song on the server. */
  total: number;
}

export interface ProjectLibraryProps {
  currentUser?: string;
  authToken?: string;
  onOpenProject?: (project: ProjectState) => void;
  /** Called when the library has loaded (and when the user's own count changes). */
  onCounts?: (counts: LibraryCounts) => void;
  /** The song being fetched in full after its card was chosen; its card shows a spinner. */
  openingProjectId?: string | null;
  /** Opens the demo song; offered where the library has no songs to show. */
  onTryDemo?: () => void;
  isOpeningDemo?: boolean;
}

type LibraryTab = 'my' | 'favorites' | 'community';
type StatusFilter = 'all' | 'ready' | 'in_progress_error';
type SortKey = 'recent' | 'title_asc' | 'artist_asc';

const TAB_ORDER: LibraryTab[] = ['my', 'favorites', 'community'];
const TAB_IDS: Record<LibraryTab, string> = {
  my: 'library-tab-my',
  favorites: 'library-tab-favorites',
  community: 'library-tab-community',
};
const TAB_HEADINGS: Record<LibraryTab, string> = {
  my: 'My Songs',
  favorites: 'Favorites',
  community: 'Community Library',
};

/** How often the library is read again while one of its songs is being made. */
export const LIBRARY_REFRESH_MS = 5000;

const controlCls = `min-h-[44px] border border-theme-border bg-theme-bg text-base mouse:min-h-[36px] mouse:text-sm text-theme-text ${fieldFocus}`;

const statusLabel = (status: string) => status.replace(/_/g, ' ');

interface SongState {
  label: string;
  Icon: LucideIcon;
  tone: string;
  /** Percent done while the song is being made, else null. */
  progress: number | null;
}

/**
 * What a row says in place of the song's length. A finished song says nothing (null): only
 * a song that is still being made, failed, was cancelled or is a whole album is labelled.
 */
const songState = (project: ProjectState): SongState | null => {
  const { status } = project;
  if (status === 'ready') return null;
  if (status === 'error')
    return { label: 'Failed', Icon: AlertCircle, tone: 'text-theme-danger', progress: null };
  if (status === 'cancelled')
    return { label: 'Cancelled', Icon: XCircle, tone: 'text-theme-text-muted', progress: null };
  if (status === 'album')
    return { label: 'Album', Icon: Disc3, tone: 'text-theme-text', progress: null };
  // A song that has not started says so: "queued 0%" read as a song that was stuck
  if (status === 'queued')
    return { label: 'Waiting to start', Icon: Clock, tone: 'text-theme-accent', progress: 0 };
  const progress = Math.max(0, Math.min(100, Math.round(project.progress || 0)));
  return {
    label: `${statusLabel(status)} ${progress}%`,
    Icon: Clock,
    tone: 'text-theme-accent',
    progress,
  };
};

export const ProjectLibrary: React.FC<ProjectLibraryProps> = ({
  currentUser = 'Friend',
  authToken = '',
  onOpenProject,
  onCounts,
  openingProjectId = null,
  onTryDemo,
  isOpeningDemo = false,
}) => {
  const { toast } = useToast();
  const [libraryProjects, setLibraryProjects] = useState<ProjectState[]>([]);
  const [activeTab, setActiveTab] = useState<LibraryTab>('my');
  // Until the visitor picks a tab, the library chooses one for them (see below)
  const tabChosenRef = useRef(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [deletingProject, setDeletingProject] = useState<ProjectState | null>(null);
  const [editingProject, setEditingProject] = useState<ProjectState | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('recent');
  const tabRefs = useRef<Record<LibraryTab, HTMLButtonElement | null>>({
    my: null,
    favorites: null,
    community: null,
  });

  // The heart: lit or put out at once, and put back if the server did not save it
  const toggleFavorite = (project: ProjectState) => {
    const apply = (names: string[]) =>
      setLibraryProjects((prev) =>
        prev.map((p) => (p.id === project.id ? { ...p, favorited_by: names } : p))
      );
    saveFavorite(project, currentUser, !isFavorite(project, currentUser), apply).catch((err) =>
      toast.error(err instanceof Error ? err.message : 'Could not save your favorites')
    );
  };

  // A deleted song takes its row and the button that opened the question with it. The focus
  // goes to the song that takes its place in the list (the next one, else the one before),
  // so the keyboard and the page stay where they were, and a notice says what was deleted.
  const focusAfterDelete = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = focusAfterDelete.current;
    if (id === null) return;
    focusAfterDelete.current = null;
    const row = [...document.querySelectorAll<HTMLElement>('[data-song-row]')].find(
      (el) => el.dataset.songRow === id
    );
    focusQuietly(row?.querySelector<HTMLElement>('h4 button'));
  });

  const handleProjectDeleted = (deletedId: string) => {
    const rows = [...document.querySelectorAll<HTMLElement>('[data-song-row]')];
    const at = rows.findIndex((el) => el.dataset.songRow === deletedId);
    const neighbour = at < 0 ? undefined : (rows[at + 1] ?? rows[at - 1]);
    focusAfterDelete.current = neighbour?.dataset.songRow ?? null;
    const deleted = libraryProjects.find((p) => p.id === deletedId);
    toast.success(deleted?.title ? `Deleted ${deleted.title}` : 'Song deleted');
    setLibraryProjects((prev) => prev.filter((p) => p.id !== deletedId));
    setDeletingProject(null);
  };

  const handleMetadataSaved = (updated: { id: string; title: string; artist: string }) => {
    setLibraryProjects((prev) =>
      prev.map((p) =>
        p.id === updated.id ? { ...p, title: updated.title, artist: updated.artist } : p
      )
    );
    setEditingProject(null);
  };

  // `quiet`: the list is brought up to date behind what is shown, with no placeholder rows
  // and no error in place of the songs when the server does not answer
  const fetchLibrary = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!quiet) {
      setLoadingLibrary(true);
      setLibraryError(null);
    }
    try {
      // Card-sized entries only; a song is fetched in full when it is opened
      const res = await apiFetch('/api/projects?scope=all&summary=1');
      if (!res.ok) {
        if (!quiet) {
          setLibraryError(await readApiError(res, 'The server could not list your songs.'));
        }
      } else {
        const data: Record<string, ProjectState> = await res.json();
        // Deduplicate projects by ID
        const uniqueMap = new Map<string, ProjectState>();
        Object.values(data).forEach((p) => {
          if (p && p.id && !uniqueMap.has(p.id)) {
            uniqueMap.set(p.id, p);
          }
        });
        setLibraryProjects(Array.from(uniqueMap.values()).reverse());
        setLoadedOnce(true);
      }
    } catch (e) {
      if (quiet) return;
      console.error('Failed to load project library', e);
      setLibraryError('Could not reach the server to load your songs.');
    } finally {
      if (!quiet) setLoadingLibrary(false);
    }
  };

  useEffect(() => {
    fetchLibrary();
  }, [authToken]);

  // A song that is still being made moves along in its row by itself, and turns into a
  // finished song there, instead of holding the percent it had when the library loaded
  const anyBeingMade = libraryProjects.some((p) => stillBeingMade(p.status));
  useEffect(() => {
    if (!anyBeingMade) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void fetchLibrary({ quiet: true });
    }, LIBRARY_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [anyBeingMade]);
  // A song this browser was waiting for has ended: show it as it is now
  useEffect(() => {
    const refresh = () => void fetchLibrary({ quiet: true });
    window.addEventListener(SONG_FINISHED_EVENT, refresh);
    // The owner put a deleted song back from the Server stats page
    window.addEventListener(LIBRARY_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener(SONG_FINISHED_EVENT, refresh);
      window.removeEventListener(LIBRARY_CHANGED_EVENT, refresh);
    };
  }, []);

  const myProjects = useMemo(
    () =>
      libraryProjects.filter(
        (p) => p.created_by && p.created_by.toLowerCase() === currentUser.toLowerCase()
      ),
    [libraryProjects, currentUser]
  );
  const favoriteProjects = useMemo(
    () => libraryProjects.filter((p) => isFavorite(p, currentUser)),
    [libraryProjects, currentUser]
  );
  const baseProjects =
    activeTab === 'my'
      ? myProjects
      : activeTab === 'favorites'
        ? favoriteProjects
        : libraryProjects;

  // The songs this nickname made and keeps count towards its achievements
  useEffect(() => {
    if (loadedOnce) noteLibrary(libraryProjects, currentUser);
  }, [loadedOnce, libraryProjects, currentUser]);

  const myCount = myProjects.length;
  const totalCount = libraryProjects.length;
  useEffect(() => {
    if (!loadedOnce) return;
    onCounts?.({ mine: myCount, total: totalCount });
    // A visitor with no songs of their own lands on the songs that are there, not on an
    // empty "My Songs"
    if (!tabChosenRef.current && myCount === 0 && totalCount > 0) setActiveTab('community');
    // onCounts is left out: a new callback identity is not a new count
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedOnce, myCount, totalCount]);

  const selectTab = (tab: LibraryTab) => {
    tabChosenRef.current = true;
    setActiveTab(tab);
  };

  const filteredProjects = useMemo(() => {
    let result = [...baseProjects];

    if (statusFilter === 'ready') {
      result = result.filter((p) => p.status === 'ready');
    } else if (statusFilter === 'in_progress_error') {
      result = result.filter((p) => p.status !== 'ready');
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      result = result.filter((p) => {
        const titleMatch = (p.title || '').toLowerCase().includes(q);
        const artistMatch = (p.artist || '').toLowerCase().includes(q);
        const creatorMatch = (p.created_by || '').toLowerCase().includes(q);
        return titleMatch || artistMatch || creatorMatch;
      });
    }

    if (sortBy === 'title_asc') {
      result.sort((a, b) => {
        const titleA = (a.title || a.id || '').toLowerCase();
        const titleB = (b.title || b.id || '').toLowerCase();
        return titleA.localeCompare(titleB);
      });
    } else if (sortBy === 'artist_asc') {
      result.sort((a, b) => {
        const artistA = (a.artist || '').toLowerCase();
        const artistB = (b.artist || '').toLowerCase();
        return artistA.localeCompare(artistB);
      });
    } else {
      result.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    }

    return result;
  }, [baseProjects, statusFilter, searchQuery, sortBy]);

  // What a search or a filter left, said aloud as it changes and shown while one is on
  const filtering = Boolean(searchQuery.trim()) || statusFilter !== 'all';
  const [hasFiltered, setHasFiltered] = useState(false);
  useEffect(() => {
    if (filtering) setHasFiltered(true);
  }, [filtering]);
  const shown = (() => {
    const total = baseProjects.length;
    if (loadingLibrary || libraryError || total === 0) return '';
    const songs = total === 1 ? 'song' : 'songs';
    if (filtering) return `Showing ${filteredProjects.length} of ${total} ${songs}`;
    return hasFiltered ? `Showing all ${total} ${songs}` : '';
  })();

  // The buttons that clear a search or a filter go away as they are pressed: the keyboard
  // goes on from the search field, not from the top of the page
  const searchRef = useRef<HTMLInputElement>(null);
  const clearSearch = () => {
    setSearchQuery('');
    searchRef.current?.focus();
  };
  const clearFilters = () => {
    setStatusFilter('all');
    clearSearch();
  };

  const onTabKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End')
      return;
    e.preventDefault();
    const last = TAB_ORDER.length - 1;
    const at = TAB_ORDER.indexOf(activeTab);
    // The arrows go round: past the last tab is the first
    const index =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? last
          : e.key === 'ArrowRight'
            ? (at + 1) % TAB_ORDER.length
            : (at + last) % TAB_ORDER.length;
    const next = TAB_ORDER[index];
    selectTab(next);
    tabRefs.current[next]?.focus();
  };

  // `text` is what a tab shows; `rest` finishes its name for someone who cannot see the row
  // ("Community" is the Community Library)
  const tabs: Array<{ id: LibraryTab; text: string; rest: string; count: number }> = [
    { id: 'my', text: 'My Songs', rest: '', count: myProjects.length },
    { id: 'favorites', text: 'Favorites', rest: '', count: favoriteProjects.length },
    { id: 'community', text: 'Community', rest: ' Library', count: libraryProjects.length },
  ];

  // A song's number is the order it was made in within this tab (the oldest is 01)
  const songNumbers = useMemo(() => {
    const oldestFirst = [...baseProjects].sort(
      (a, b) => (a.created_at ?? 0) - (b.created_at ?? 0) || a.id.localeCompare(b.id)
    );
    return new Map(oldestFirst.map((project, index) => [project.id, index + 1]));
  }, [baseProjects]);

  return (
    <div className="mt-10 space-y-4 border-t-2 border-theme-border pt-5 font-theme-body sm:mt-14 sm:pt-6">
      <div
        data-guide="setlist"
        className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2"
      >
        <h2 className="ks-display text-[36px] font-black text-theme-text sm:text-[64px] sm:leading-[0.9]">
          Setlist
        </h2>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <div
            className="flex flex-wrap items-center gap-x-5"
            role="tablist"
            aria-label="Song library filters"
          >
            {tabs.map(({ id, text, rest, count }) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  ref={(el) => {
                    tabRefs.current[id] = el;
                  }}
                  id={TAB_IDS[id]}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="library-panel"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => selectTab(id)}
                  onKeyDown={onTabKeyDown}
                  className={cn(
                    'ks-display flex min-h-[44px] items-center gap-2 border-b-[3px] text-[22px] transition-colors mouse:min-h-[38px]',
                    selected
                      ? 'border-theme-accent text-theme-text'
                      : 'border-transparent text-theme-text-muted hover:text-theme-text',
                    focusRing
                  )}
                >
                  {/* Named by what it shows, "My Songs 7 songs": the words and the count as
                      drawn, then what is counted */}
                  <span>{text}</span>
                  {rest && <span className="sr-only">{rest}</span>}{' '}
                  <span className="tabular-nums text-theme-text-muted">{count}</span>
                  <span className="sr-only"> {count === 1 ? 'song' : 'songs'}</span>
                </button>
              );
            })}
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void fetchLibrary()}
            leftIcon={
              <RefreshCw
                className={cn('h-4 w-4', loadingLibrary && 'animate-spin')}
                aria-hidden="true"
              />
            }
            className="mouse:min-h-[36px]"
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-theme-text-muted"
            aria-hidden="true"
          />
          <input
            ref={searchRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search library by title, artist, or creator..."
            aria-label="Search project library"
            className={cn(
              controlCls,
              // Room for the clear button, which is wider for a finger
              'w-full py-2 pl-9 pr-11 placeholder:text-theme-text-muted mouse:pr-9'
            )}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={clearSearch}
              // Not the song search's name: both buttons can be on the home screen at once
              aria-label="Clear library search"
              className={cn(
                // A fingertip's 44 px, flush with the field's end; smaller under a mouse
                'absolute right-0 top-1/2 flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center p-1 text-theme-text-muted transition-colors hover:text-theme-text mouse:right-1.5 mouse:min-h-[28px] mouse:min-w-[28px]',
                focusRing
              )}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            aria-label="Filter projects by status"
            className={cn(controlCls, 'flex-1 cursor-pointer px-2.5 py-1.5 sm:flex-initial')}
          >
            <option value="all">All Statuses</option>
            <option value="ready">Ready</option>
            <option value="in_progress_error">In Progress / Error</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            aria-label="Sort projects"
            className={cn(controlCls, 'flex-1 cursor-pointer px-2.5 py-1.5 sm:flex-initial')}
          >
            <option value="recent">Recent (Newest)</option>
            <option value="title_asc">Title (A–Z)</option>
            <option value="artist_asc">Artist (A–Z)</option>
          </select>

          {(searchQuery || statusFilter !== 'all') && (
            <Button variant="ghost" size="sm" onClick={clearFilters} className="mouse:min-h-[36px]">
              Clear Filters
            </Button>
          )}
        </div>
      </div>

      <div id="library-panel" role="tabpanel" aria-labelledby={TAB_IDS[activeTab]}>
        {/* A live region without the status role: the song search above has the page's status */}
        <p
          aria-live="polite"
          aria-atomic="true"
          data-testid="library-shown"
          className={
            filtering && shown ? 'pb-2 text-sm tabular-nums text-theme-text-muted' : 'sr-only'
          }
        >
          {shown}
        </p>
        {loadingLibrary ? (
          <>
            <p className="sr-only">Loading library tracks...</p>
            <div className="border-t border-theme-border-subtle" aria-hidden="true">
              {Array.from({ length: 8 }, (_, i) => (
                <div
                  key={i}
                  className="flex items-center gap-3 border-b border-theme-border-subtle py-2 sm:gap-5"
                >
                  <Skeleton className="aspect-square h-12 w-12 shrink-0 rounded-none" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-5 w-2/5" />
                    <Skeleton className="h-3 w-1/4" />
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : libraryError && baseProjects.length === 0 ? (
          // A failed load is not an empty library: say so and offer to try again
          <EmptyState
            icon={<AlertCircle className="h-6 w-6" />}
            title="Your songs could not be loaded"
            description={libraryError}
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void fetchLibrary()}
                leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                className="min-h-[44px]"
              >
                Retry loading library
              </Button>
            }
          />
        ) : baseProjects.length === 0 ? (
          activeTab === 'favorites' ? (
            <EmptyState
              icon={<Heart className="h-6 w-6" />}
              title="No favorites yet"
              description={`Press the heart on a song to keep it here. Favorites are kept under your nickname, "${currentUser}", so they are here on any device you use it on.`}
            />
          ) : (
            <EmptyState
              icon={<Music className="h-6 w-6" />}
              title={activeTab === 'my' ? 'No songs yet' : 'The library is empty'}
              description={
                activeTab === 'my'
                  ? `No songs created yet by "${currentUser}". Search a song above to generate your first track!`
                  : 'No tracks in the studio library yet.'
              }
              // With no song anywhere, the demo song is one to open now
              action={
                onTryDemo && libraryProjects.length === 0 ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid="library-try-demo-song"
                    onClick={onTryDemo}
                    loading={isOpeningDemo}
                    className="min-h-[44px]"
                  >
                    Open the demo song
                  </Button>
                ) : undefined
              }
            />
          )
        ) : filteredProjects.length === 0 ? (
          <EmptyState
            icon={<SearchX className="h-6 w-6" />}
            title="No matching songs"
            description="No matching songs found for your search or filter."
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={clearFilters}
                aria-label="Clear filters and restore tracks"
                className="mouse:min-h-[36px]"
              >
                Clear Filters
              </Button>
            }
          />
        ) : (
          <>
            {/* Keeps heading levels in order: Setlist (h2) › this tab › songs (h4) */}
            <h3 id="library-list-heading" className="sr-only">
              {TAB_HEADINGS[activeTab]}
            </h3>
            {/* A list, so a screen reader says how many songs there are and where it is */}
            <ul
              aria-labelledby="library-list-heading"
              data-testid="library-list"
              className="border-t border-theme-border-subtle"
            >
              {filteredProjects.map((p) => {
                const state = songState(p);
                const title = p.title || `Track ${p.id}`;
                const opening = openingProjectId === p.id;
                return (
                  <li
                    key={p.id}
                    data-song-row={p.id}
                    aria-busy={opening || undefined}
                    onClick={() => onOpenProject && onOpenProject(p)}
                    // On a phone a song's state drops to a line of its own under the title
                    className="group flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 border-b border-theme-border-subtle py-2 transition-colors hover:bg-theme-surface-subtle sm:flex-nowrap sm:gap-x-5"
                  >
                    {/* The order the song was made in, so sorting and filtering never renumber */}
                    <span
                      aria-hidden="true"
                      className="ks-display hidden w-10 shrink-0 text-[30px] tabular-nums text-theme-text-muted sm:block"
                    >
                      {opening ? (
                        <Spinner className="h-5 w-5" />
                      ) : (
                        String(songNumbers.get(p.id) ?? 0).padStart(2, '0')
                      )}
                    </span>
                    <span className="relative block aspect-square h-12 w-12 shrink-0 overflow-hidden bg-theme-surface-raised">
                      {p.thumbnail_url ? (
                        <img
                          // Before the address, see tests/intake/lazyPictureOrder.test.ts
                          alt=""
                          loading="lazy"
                          decoding="async"
                          {...coverArt(p)}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center">
                          <Music className="h-5 w-5 text-theme-text-muted" aria-hidden="true" />
                        </span>
                      )}
                    </span>

                    <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-5">
                      {/* On a phone the row leaves a title about a dozen capitals, and one line
                          cut there had no way to be read: it takes two lines. Wider screens
                          keep one. */}
                      <h4 className="ks-display min-w-0 text-[26px] text-theme-text sm:flex-[1.2] sm:truncate sm:text-[36px]">
                        <button
                          type="button"
                          className={cn('max-w-full text-left uppercase sm:truncate', focusRing)}
                        >
                          <span className="line-clamp-2 break-words sm:line-clamp-none sm:inline">
                            {title}
                          </span>
                        </button>
                      </h4>
                      <p className="flex min-w-0 items-baseline gap-2 text-sm text-theme-text-muted sm:flex-1 sm:text-base">
                        <span className="min-w-0 truncate">
                          {p.artist || 'Karaoke'}
                          {activeTab !== 'my' && p.created_by && <span> by {p.created_by}</span>}
                        </span>
                        {p.created_via === 'api' && <Badge tone="neutral">Requested</Badge>}
                      </p>
                    </div>

                    <span
                      data-status={p.status}
                      className={cn(
                        'shrink-0 flex-col gap-1 text-sm tabular-nums sm:w-44 sm:items-end sm:text-right',
                        state
                          ? cn(
                              'order-last flex w-full items-start pl-[3.75rem] sm:order-none sm:pl-0',
                              state.tone
                            )
                          : 'hidden text-theme-text sm:flex'
                      )}
                    >
                      {state ? (
                        <>
                          <span className="ks-display flex items-center gap-1.5 text-[20px]">
                            <state.Icon className="h-4 w-4" aria-hidden="true" />
                            {state.label}
                          </span>
                          {state.progress !== null && (
                            <span
                              aria-hidden="true"
                              className="block h-1 w-24 bg-theme-surface-raised"
                            >
                              <span
                                className="block h-1 bg-theme-accent"
                                style={{ width: `${state.progress}%` }}
                              />
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <span className="sr-only">Ready</span>
                          {p.duration ? formatTime(p.duration) : null}
                        </>
                      )}
                    </span>

                    {/* The heart is always there (lit on a favourite); the pencil and the bin
                      wait for the pointer, and are only on a song this nickname made (or
                      every song, for the server's owner) */}
                    <FavoriteButton
                      title={p.title || p.id}
                      favorite={isFavorite(p, currentUser)}
                      onToggle={() => toggleFavorite(p)}
                      size="sm"
                      className="shrink-0"
                    />
                    {canChangeSong(p, currentUser) ? (
                      <div className="flex shrink-0 transition-opacity [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                        <IconButton
                          variant="ghost"
                          size="sm"
                          label={`Edit metadata for ${p.title || p.id}`}
                          tooltip="Edit song title and artist"
                          icon={<Pencil className="h-4 w-4" />}
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingProject(p);
                          }}
                        />
                        <IconButton
                          variant="ghost"
                          size="sm"
                          label={`Delete project ${p.title || p.id}`}
                          tooltip="Delete project and media files"
                          icon={<Trash2 className="h-4 w-4" />}
                          className="hover:text-theme-danger"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeletingProject(p);
                          }}
                        />
                      </div>
                    ) : (
                      // Somebody else's song keeps the two buttons' room, so the hearts of
                      // a list stay in one column
                      <div aria-hidden="true" className="w-[88px] shrink-0 mouse:w-[64px]" />
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      <DeleteConfirmModal
        isOpen={Boolean(deletingProject)}
        projectId={deletingProject?.id || ''}
        projectTitle={deletingProject?.title || ''}
        projectArtist={deletingProject?.artist}
        madeBy={deletingProject?.created_by}
        status={deletingProject?.status}
        user={currentUser}
        onClose={() => setDeletingProject(null)}
        onDeleted={handleProjectDeleted}
      />

      <EditMetadataModal
        isOpen={Boolean(editingProject)}
        project={
          editingProject
            ? {
                id: editingProject.id,
                title: editingProject.title || '',
                artist: editingProject.artist || '',
                created_by: editingProject.created_by,
              }
            : null
        }
        user={currentUser}
        onClose={() => setEditingProject(null)}
        onSaved={handleMetadataSaved}
      />
    </div>
  );
};
