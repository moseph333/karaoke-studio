/**
 * The host's choice of the night's theme: none, or one of `SHOW_THEMES`, the occasions
 * apart from the ones for any night. The theme is worn by this screen, by the cards the
 * stage window shows between singers and by the page guests sign up on; the song on stage
 * keeps its own look.
 */

import React, { useId } from 'react';
import { NO_SHOW_THEME, SHOW_THEME_GROUPS } from '../../utils/showThemes';

const selectCls =
  'w-full min-h-[44px] border border-theme-border bg-theme-bg px-3 text-base text-theme-text focus:border-theme-accent focus:outline-none focus:ring-1 focus:ring-theme-focus mouse:text-sm';

export const ShowThemePicker: React.FC<{
  value: string;
  onChange: (theme: string) => void;
  className?: string;
}> = ({ value, onChange, className }) => {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-semibold text-theme-text">
        Theme of the night
      </label>
      <select
        id={id}
        data-testid="show-theme"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={selectCls}
      >
        <option value={NO_SHOW_THEME}>No theme</option>
        {SHOW_THEME_GROUPS.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.themes.map((theme) => (
              <option key={theme.id} value={theme.id}>
                {theme.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
};
