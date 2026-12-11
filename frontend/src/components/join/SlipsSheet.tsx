/**
 * A sheet of sign-up slips to print (`/?slips=CODE`): the paper a venue hands out, with the
 * venue's code on each.
 *
 * Every slip is the same, so a printed sheet can be photocopied as a venue copies its own
 * slips today. A guest with a phone scans the code, picks their song and hands the slip to
 * the host; a guest without one writes their name, the artist and the song on it as before.
 * The page is black on white whatever the app's colours, and prints without its own header.
 *
 * Along the foot of each slip is the address to type, for a phone that scans nothing: the
 * place on one line and the venue's code beside it in large letters. Paper is read at
 * arm's length under a bar's lights, so neither is small print.
 */

import React, { useEffect } from 'react';
import { Printer } from 'lucide-react';
import { Button } from '../ui';
import { QrCode } from '../ui/QrCode';
import { joinUrl, joinUrlParts } from '../../utils/showJoin';
import { SLIP_ADDRESS_GAP_MM, SLIP_ADDRESS_SAYS, slipAddressSizes } from '../../utils/slipAddress';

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
  const typed = joinUrlParts(address);
  const sizes = slipAddressSizes(typed.place, typed.code);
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
              flexDirection: 'column',
              padding: '5mm',
              height: '66mm',
              boxSizing: 'border-box',
              borderRight: index % 2 === 0 ? CUT : undefined,
              borderBottom: index < SLIPS_PER_SHEET - 2 ? CUT : undefined,
              breakInside: 'avoid',
              overflow: 'hidden',
            }}
          >
            <div
              style={{ display: 'flex', gap: '4mm', alignItems: 'stretch', flex: 1, minHeight: 0 }}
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
              <div style={{ width: '32mm', flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                <QrCode value={address} label="The sign-up code" className="block h-auto w-full" />
              </div>
            </div>
            {/* The address to type: the place, then the code, on the one line they are read in */}
            <p
              data-testid="slip-address"
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                gap: `${SLIP_ADDRESS_GAP_MM}mm`,
                margin: '2.5mm 0 0',
                lineHeight: 1.1,
              }}
            >
              <span
                style={{
                  fontSize: `${sizes.place}pt`,
                  minWidth: 0,
                  whiteSpace: sizes.breaks ? 'normal' : 'nowrap',
                  wordBreak: sizes.breaks ? 'break-all' : undefined,
                }}
              >
                {sizes.says && `${SLIP_ADDRESS_SAYS} `}
                <span data-testid="slip-place" style={{ fontWeight: 700 }}>
                  {typed.place}
                </span>
              </span>
              <span
                data-testid="slip-code"
                style={{
                  fontSize: `${sizes.code}pt`,
                  fontWeight: 800,
                  letterSpacing: '0.04em',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {typed.code}
              </span>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
};
