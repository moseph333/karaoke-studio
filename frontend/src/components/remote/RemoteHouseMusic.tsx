/**
 * The house music, from the remote: whether it plays between singers, and how loud.
 *
 * The music plays from the karaoke computer, and its songs are chosen there. What a host
 * across the room needs is to turn it down for an announcement or off for the night, so
 * this is the switch and the volume, with what the room hears now. Shown only when the
 * host screen says something of its house music (`HostStatus.house`).
 */

import React, { useState } from 'react';
import { Volume2 } from 'lucide-react';
import type { HostHouse, RemoteCommand } from '../../utils/showRemote';
import { Slider, Switch } from '../ui';

export interface RemoteHouseMusicProps {
  house: HostHouse;
  onCommand: (command: RemoteCommand) => void;
}

export const RemoteHouseMusic: React.FC<RemoteHouseMusicProps> = ({ house, onCommand }) => {
  // While the thumb is held the slider shows where it is, not what the room hears yet
  const [held, setHeld] = useState<number | null>(null);
  return (
    <section aria-labelledby="remote-house-heading" data-testid="remote-house">
      <h2 id="remote-house-heading" className="ks-display text-[28px] font-black text-theme-text">
        House music
      </h2>
      <p className="text-sm text-theme-text-muted">
        What the room hears while nobody is singing. Its songs are chosen on the karaoke computer.
      </p>
      <Switch
        className="mt-3"
        checked={house.on}
        onChange={(on) => onCommand({ name: 'house', on })}
        label="Play house music"
        testId="remote-house-on"
      />
      <div className="mt-2 flex items-center gap-3">
        <Volume2 className="h-4 w-4 shrink-0 text-theme-text-muted" aria-hidden="true" />
        <Slider
          label="House music volume"
          testId="remote-house-volume"
          className="min-w-0 flex-1"
          min={0}
          max={1}
          step={0.05}
          value={held ?? house.volume}
          valueText={(value) => `${Math.round(value * 100)}%`}
          onChange={setHeld}
          onChangeEnd={(value) => {
            setHeld(null);
            if (Math.abs(value - house.volume) > 0.001) {
              onCommand({ name: 'house-volume', volume: value });
            }
          }}
        />
      </div>
      <p role="status" data-testid="remote-house-state" className="mt-2 text-sm text-theme-text">
        {!house.on
          ? 'The music is off.'
          : house.playing
            ? `Playing ${house.playing}.`
            : 'It plays while nobody is singing.'}
      </p>
    </section>
  );
};
