/**
 * The heart that keeps a song among your favourites: an outline while it is not one, filled
 * and lit while it is. Its name stays the same and its pressed state says which, so a screen
 * reader hears "Favorite: Neon Skyline, pressed".
 */

import React from 'react';
import { Heart } from 'lucide-react';
import { IconButton, type IconButtonProps } from './ui/IconButton';
import { cn } from '../utils/cn';

export interface FavoriteButtonProps {
  /** The song's title, which tells this heart from the next song's. */
  title: string;
  favorite: boolean;
  onToggle: () => void;
  size?: IconButtonProps['size'];
  className?: string;
}

export const FavoriteButton: React.FC<FavoriteButtonProps> = ({
  title,
  favorite,
  onToggle,
  size,
  className,
}) => (
  <IconButton
    variant="ghost"
    size={size}
    // Pressed, but drawn as a lit heart rather than the button's yellow block: a setlist of
    // favourites would otherwise be a column of blocks
    aria-pressed={favorite}
    data-favorite={favorite ? 'on' : 'off'}
    label={`Favorite: ${title}`}
    tooltip={favorite ? 'Take out of your favorites' : 'Keep in your favorites'}
    icon={<Heart className={cn('h-4 w-4', favorite && 'fill-current')} aria-hidden="true" />}
    className={cn(favorite && 'text-theme-accent hover:text-theme-accent', className)}
    onClick={(e) => {
      e.stopPropagation();
      onToggle();
    }}
  />
);
