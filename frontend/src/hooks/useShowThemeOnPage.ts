/**
 * Puts a show's holiday theme on the whole page: the theme's colours in place of the app's
 * tokens on the root element, so everything the page draws takes them, dialogs and toasts
 * included. The host screen and a guest's sign-up page wear the night's theme this way; the
 * stage window does not (only its cards are dressed, and a song keeps its own look).
 *
 * The root is given back as it was when the theme goes or the page's owner unmounts.
 */

import { useEffect } from 'react';
import { showTheme, themeVariables } from '../utils/showThemes';

export function useShowThemeOnPage(themeId: string | null | undefined): void {
  const theme = showTheme(themeId);
  useEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    const variables = themeVariables(theme);
    for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
    root.setAttribute('data-show-theme', theme.id);
    return () => {
      for (const name of Object.keys(variables)) root.style.removeProperty(name);
      root.removeAttribute('data-show-theme');
    };
  }, [theme]);
}
