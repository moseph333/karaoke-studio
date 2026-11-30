/**
 * A sheet of sign-up slips to print (`/?slips=CODE`): the paper a venue hands out, with the
 * venue's code on each.
 *
 * Every slip is the same, so a printed sheet can be photocopied as a venue copies its own
 * slips today. A guest with a phone scans the code, picks their song and hands the slip to
 * the host; a guest without one writes their name, the artist and the song on it as before.
 * The page is black on white whatever the app's colours, and prints without its own header.
 */

import React, { useEffect } from 'react';
import { Printer } from 'lucide-react';
import { Button } from '../ui';
import { QrCode } from '../ui/QrCode';
import { joinUrl, joinUrlShown } from '../../utils/showJoin';

/** Slips on one sheet: two across, four down, on A4 and Letter alike. */
export const SLIPS_PER_SHEET = 8;

// Paper is white: these are the sheet's own colours, not the app's
const PAPER = { background: '#ffffff', color: '#000000' } as const;
const RULE = '1px solid #000000';
const CUT = '1px dashed #666666';

export interface SlipsSheetProps {
  code: string;
}

const WriteLine: React.FC<{ label: string }> = ({ label }) => (
  <p style={{ display: 'flex', alignItems: 'flex-end', gap: '2mm', fontSize: '10pt', margin: 0 }}>
    <span style={{ flexShrink: 0 }}>{label}</span>
    <span style={{ flex: 1, borderBottom: RULE, height: '6.5mm' }} />
  </p>
);

export const SlipsSheet: React.FC<SlipsSheetProps> = ({ code }) => {
  const address = joinUrl(code, window.location);
  useEffect(() => {
    document.title = 'Karaoke sign-up slips';
  }, []);

  return (
    <div style={{ ...PAPER, minHeight: '100vh' }} className="font-theme-body">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b-2 border-theme-border bg-theme-bg px-4 py-3 text-theme-text print:hidden sm:px-8">
        <div className="min-w-0 flex-1">
          <h1 className="ks-display text-[28px] font-black">Sign-up slips</h1>
          <p className="text-sm text-theme-text-muted">
            Print this sheet and cut it along the dashes. Every slip is the same, so it can be
            photocopied. The code works whenever the host has sign-up open.
          </p>
        </div>
        <Button
          variant="primary"
          className="min-h-[44px]"
          leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
          onClick={() => window.print()}
        >
          Print
        </Button>
      </header>

      <div
        data-testid="slips-sheet"
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          width: '190mm',
          maxWidth: '100%',
          margin: '0 auto',
          padding: '4mm 0',
        }}
      >
        {Array.from({ length: SLIPS_PER_SHEET }, (_, index) => (
          <div
            key={index}
            data-testid="slip"
            style={{
              display: 'flex',
              gap: '4mm',
              alignItems: 'stretch',
              padding: '5mm',
              height: '66mm',
              boxSizing: 'border-box',
              borderRight: index % 2 === 0 ? CUT : undefined,
              borderBottom: index < SLIPS_PER_SHEET - 2 ? CUT : undefined,
              breakInside: 'avoid',
            }}
          >
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              <p style={{ fontSize: '15pt', fontWeight: 800, margin: 0, lineHeight: 1.1 }}>
                Karaoke sign-up
              </p>
              <p style={{ fontSize: '8.5pt', margin: '1.5mm 0 0', lineHeight: 1.25 }}>
                Scan the code to pick your song on your phone, then hand this slip to the host. No
                phone? Write below.
              </p>
              <div style={{ marginTop: 'auto', display: 'grid', gap: '1mm' }}>
                <WriteLine label="Name" />
                <WriteLine label="Artist" />
                <WriteLine label="Song" />
              </div>
            </div>
            <div
              style={{
                width: '34mm',
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '1mm',
              }}
            >
              <QrCode value={address} label="The sign-up code" className="block h-auto w-full" />
              <p
                style={{
                  fontSize: '6pt',
                  margin: 0,
                  textAlign: 'center',
                  wordBreak: 'break-all',
                  lineHeight: 1.2,
                }}
              >
                {joinUrlShown(address)}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
