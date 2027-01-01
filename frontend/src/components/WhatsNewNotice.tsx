/**
 * The What's new banner, fetched after the first screen: it asks whether this browser last
 * saw an older release and, if so, names the new one under the header.
 */

import React from 'react';
import { useWhatsNewBanner } from '../hooks/useWhatsNewBanner';
import { urlWithWhatsNew } from '../utils/whatsNewLink';
import { WhatsNewBanner } from './WhatsNewBanner';

export interface WhatsNewNoticeProps {
  enabled: boolean;
  pageOpen: boolean;
  onOpen: () => void;
}

export const WhatsNewNotice: React.FC<WhatsNewNoticeProps> = ({ enabled, pageOpen, onOpen }) => {
  const banner = useWhatsNewBanner(enabled, pageOpen);
  if (!banner.visible || pageOpen) return null;
  return (
    <WhatsNewBanner
      message={banner.message}
      href={urlWithWhatsNew(window.location)}
      onOpen={onOpen}
      onDismiss={banner.dismiss}
    />
  );
};
