/**
 * Which screen the app is showing. The library, the studio and a song being made are three,
 * but a song being made is itself one of four screens with a heading of its own: its
 * progress, the songs of the album it turned out to be, or how it ended (failed, cancelled).
 * Each change of screen takes away the controls the keyboard was on, so the app moves the
 * focus to the new screen's heading on every one of them.
 */
import type { ProjectState } from '../types';

export type AppScreen = 'library' | 'studio' | 'processing' | 'album' | 'failed' | 'cancelled';

export function appScreen(project: Pick<ProjectState, 'status'> | null | undefined): AppScreen {
  if (!project) return 'library';
  switch (project.status) {
    case 'ready':
      return 'studio';
    case 'album':
      return 'album';
    case 'error':
      return 'failed';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'processing';
  }
}
