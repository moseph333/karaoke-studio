/**
 * A QR code, drawn as one SVG path of flat squares (`utils/qr`).
 *
 * Always dark on white with a quiet margin, whatever the app's colours: a phone's camera
 * needs that contrast, and a code drawn light on black is not read by every scanner.
 */

import React, { useMemo } from 'react';
import { QR_QUIET, qrModules, qrPath } from '../../utils/qr';

export interface QrCodeProps {
  /** What the code says, usually an address. */
  value: string;
  /** What it is for, said to somebody who cannot see it. */
  label: string;
  className?: string;
  testId?: string;
}

export const QrCode: React.FC<QrCodeProps> = ({ value, label, className, testId }) => {
  const { path, side } = useMemo(() => {
    const modules = qrModules(value);
    return { path: qrPath(modules), side: modules.length + QR_QUIET * 2 };
  }, [value]);
  return (
    <svg
      role="img"
      aria-label={label}
      data-testid={testId}
      data-qr-value={value}
      viewBox={`0 0 ${side} ${side}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={side} height={side} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
};
