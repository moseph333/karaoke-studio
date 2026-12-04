/**
 * The owner's two pages (Server settings, Server stats), re-exported from one module so they
 * build into one chunk that deferredScreens.ts loads the first time either opens.
 */

export { ServerSettingsDialog } from './ServerSettingsDialog';
export { ServerStatsDialog } from './ServerStatsDialog';
