/**
 * The Server stats page's talk with the server: whether the page is on, unlocking it with
 * the admin passphrase (`useAdminPage`, shared with Server settings) and reading the
 * numbers, by this browser's clock.
 */

import { isServerStats, type ServerStats } from '../utils/serverStats';
import { clockMinutes } from '../utils/statsFormat';
import { useAdminPage, type AdminPageSource } from './useAdminPage';

const STATS: AdminPageSource<ServerStats> = {
  path: () => `/api/admin/stats?tz=${clockMinutes()}`,
  isValid: isServerStats,
  notRead: 'The stats could not be read',
};

export function useServerStats(open: boolean) {
  const { phase, data, error, busy, unlock, refresh, reload } = useAdminPage(open, STATS);
  return { phase, stats: data, error, busy, unlock, refresh, reload };
}
