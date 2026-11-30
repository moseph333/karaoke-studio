/**
 * QR codes as data: which modules are dark, and the SVG path that draws them. The drawing
 * itself is `components/ui/QrCode`.
 */

import qrcode from 'qrcode-generator';

/** The margin a QR code needs around it, in modules. */
export const QR_QUIET = 4;

/** The dark modules of a code, row by row. */
export function qrModules(value: string): boolean[][] {
  // Medium error correction: readable off a TV across a room or a photocopied slip
  const code = qrcode(0, 'M');
  code.addData(value);
  code.make();
  const count = code.getModuleCount();
  return Array.from({ length: count }, (_, row) =>
    Array.from({ length: count }, (_, column) => code.isDark(row, column))
  );
}

/** The modules as a path inside the quiet margin: each run of dark modules in a row is one
 *  rectangle. */
export function qrPath(modules: boolean[][]): string {
  const parts: string[] = [];
  modules.forEach((row, y) => {
    let from = -1;
    for (let x = 0; x <= row.length; x += 1) {
      const dark = x < row.length && row[x];
      if (dark && from < 0) from = x;
      if (!dark && from >= 0) {
        parts.push(`M${from + QR_QUIET} ${y + QR_QUIET}h${x - from}v1h${from - x}z`);
        from = -1;
      }
    }
  });
  return parts.join('');
}
