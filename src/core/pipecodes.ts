/** Helpers ported from Carrier\Terminal\PipeCodes. */

/** Display width of one code point, as mb_strwidth() counts it (East Asian wide = 2). */
export function charWidth(ch: string): number {
  const cp = ch.codePointAt(0)!;
  if (
    (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x20000 && cp <= 0x3fffd)
  ) return 2;
  return 1;
}

export function strwidth(s: string): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch);
  return w;
}

function strimwidth(s: string, width: number): string {
  let out = '';
  let w = 0;
  for (const ch of s) {
    const cw = charWidth(ch);
    if (w + cw > width) break;
    out += ch;
    w += cw;
  }
  return out;
}

export function pad(value: string, mode: string, width: number): string {
  const len = strwidth(value);
  if (len >= width) return strimwidth(value, width);
  const gap = width - len;
  if (mode === 'R') return value + ' '.repeat(gap);
  if (mode === 'L') return ' '.repeat(gap) + value;
  const left = Math.floor(gap / 2);
  return ' '.repeat(left) + value + ' '.repeat(gap - left);
}

/** Make user-supplied text safe to embed in a pipe-coded string. */
export function escape(text: string): string {
  return text.replace(/\|/g, '||').replace(/\x1b/g, '');
}

/** Remove pipe colour and control codes, leaving MCI codes untouched. */
export function strip(text: string): string {
  return text
    .replace(/\|\|/g, '\0')
    .replace(/\|([0-9][0-9]|CL|CR|BE|PA|PN|PE|DE|SA|RA|SS|RS|\[[XYABCD][0-9][0-9]|\[[K01]|\$[RLC][0-9][0-9])/g, '')
    .replace(/\0/g, '|');
}

/** Pipe codes for a colour pair, e.g. "|15|17". */
export function colorCodes(fg: number, bg: number): string {
  return `|${String(fg).padStart(2, '0')}|${String(16 + bg).padStart(2, '0')}`;
}

/** Parse "|15|17"-style codes to [fg, bg] (unset parts are null). */
export function parseColorCodes(codes: string): { fg: number | null; bg: number | null } {
  let fg: number | null = null;
  let bg: number | null = null;
  for (const m of codes.matchAll(/\|([0-9][0-9])/g)) {
    const n = parseInt(m[1], 10);
    if (n < 16) fg = n;
    else if (n < 32) bg = n - 16;
  }
  return { fg, bg };
}
