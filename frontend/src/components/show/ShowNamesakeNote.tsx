/**
 * The line under Add a singer's Singer field when the typed name is already in tonight's
 * show. It only says so: adding is never blocked. It has no role, because the field it
 * describes points at it with `aria-describedby`.
 */
import React from 'react';
import { namesakeNote, type Namesake } from '../../utils/showNamesake';

export const ShowNamesakeNote: React.FC<{ id: string; found: Namesake }> = ({ id, found }) => (
  <p id={id} data-testid="show-add-namesake" className="-mt-2 text-base text-theme-text-muted">
    {namesakeNote(found)}
  </p>
);
