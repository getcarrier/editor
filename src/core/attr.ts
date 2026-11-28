/**
 * Text attributes in DOS/CGA terms, ported from Carrier\Terminal\Attr and ColorMode.
 * Packed as Carrier packs them: fg in bits 0-3, bg in bits 4-7 (8-15 = iCE), blink 0x100.
 */

export const CGA_TO_SGR = [0, 4, 2, 6, 1, 5, 3, 7];
export const SGR_TO_CGA = [0, 4, 2, 6, 1, 5, 3, 7];

export const DEFAULT_ATTR = 0x07;

export type ColorMode = 'bold' | 'cterm' | 'aixterm' | '256' | 'rgb';

export const COLOR_MODES: { id: ColorMode; label: string }[] = [
  { id: 'bold', label: '16-colour bold' },
  { id: 'cterm', label: 'CTerm' },
  { id: 'aixterm', label: 'Terminal theme' },
  { id: '256', label: 'VGA 256-colour' },
  { id: 'rgb', label: 'VGA 24-bit' },
];

/** VGA colour => xterm 256-colour index, in CGA order. */
export const XTERM_256 = [16, 19, 34, 37, 124, 127, 130, 248, 240, 63, 83, 87, 203, 207, 227, 231];

/** VGA palette in CGA order. */
export const VGA: [number, number, number][] = [
  [0x00, 0x00, 0x00], [0x00, 0x00, 0xaa], [0x00, 0xaa, 0x00], [0x00, 0xaa, 0xaa],
  [0xaa, 0x00, 0x00], [0xaa, 0x00, 0xaa], [0xaa, 0x55, 0x00], [0xaa, 0xaa, 0xaa],
  [0x55, 0x55, 0x55], [0x55, 0x55, 0xff], [0x55, 0xff, 0x55], [0x55, 0xff, 0xff],
  [0xff, 0x55, 0x55], [0xff, 0x55, 0xff], [0xff, 0xff, 0x55], [0xff, 0xff, 0xff],
];

export const PALETTE_HEX = VGA.map(([r, g, b]) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''));

export const COLOR_NAMES = [
  'black', 'blue', 'green', 'cyan', 'red', 'magenta', 'brown', 'light gray',
  'dark gray', 'light blue', 'light green', 'light cyan', 'light red', 'light magenta', 'yellow', 'white',
];

export class Attr {
  constructor(public fg = 7, public bg = 0, public blink = false) {}

  static fromPacked(packed: number): Attr {
    return new Attr(packed & 0x0f, (packed >> 4) & 0x0f, (packed & 0x100) !== 0);
  }

  pack(): number {
    return (this.fg & 0x0f) | ((this.bg & 0x0f) << 4) | (this.blink ? 0x100 : 0);
  }

  reset(): void {
    this.fg = 7;
    this.bg = 0;
    this.blink = false;
  }

  /** Apply SGR parameters, exactly as Carrier's Attr::applySgr(). */
  applySgr(params: number[]): void {
    if (params.length === 0) params = [0];
    const count = params.length;
    for (let i = 0; i < count; i++) {
      const p = params[i];
      if (p === 0) this.reset();
      else if (p === 1) this.fg |= 8;
      else if (p === 2 || p === 22) this.fg &= 7;
      else if (p === 5 || p === 6) this.blink = true;
      else if (p === 25) this.blink = false;
      else if (p === 7) [this.fg, this.bg] = [this.bg & 7, this.fg & 7];
      else if (p >= 30 && p <= 37) this.fg = (this.fg & 8) | SGR_TO_CGA[p - 30];
      else if (p === 39) this.fg = (this.fg & 8) | 7;
      else if (p >= 40 && p <= 47) this.bg = (this.bg & 8) | SGR_TO_CGA[p - 40];
      else if (p === 49) this.bg = 0;
      else if (p >= 90 && p <= 97) this.fg = 8 | SGR_TO_CGA[p - 90];
      else if (p >= 100 && p <= 107) this.bg = 8 | SGR_TO_CGA[p - 100];
      else if ((p === 38 || p === 48) && params[i + 1] === 5) {
        const index = params[i + 2] ?? 0;
        i += 2;
        if (index < 16) {
          const cga = SGR_TO_CGA[index & 7] | (index & 8);
          if (p === 38) this.fg = cga;
          else this.bg = cga;
        }
      }
    }
  }

  /** The SGR sequence that selects this attribute from any state (Attr::sgr()). */
  sgr(mode: ColorMode = 'aixterm'): string {
    const codes: string[] = ['0'];
    const fg = this.fg & 0x0f;
    const bg = this.bg & 0x0f;

    if (mode === '256') codes.push('38;5;' + XTERM_256[fg]);
    else if (mode === 'rgb') codes.push('38;2;' + VGA[fg].join(';'));
    else if (mode === 'aixterm') codes.push(String((fg & 8 ? 90 : 30) + CGA_TO_SGR[fg & 7]));
    else codes.push(...(fg & 8 ? ['1'] : []), String(30 + CGA_TO_SGR[fg & 7]));

    if (bg !== 0) {
      if (mode === '256') codes.push('48;5;' + XTERM_256[bg]);
      else if (mode === 'rgb') codes.push('48;2;' + VGA[bg].join(';'));
      else if (mode === 'aixterm') codes.push(String((bg & 8 ? 100 : 40) + CGA_TO_SGR[bg & 7]));
      else if (mode === 'cterm') codes.push(...(bg & 8 ? ['5'] : []), String(40 + CGA_TO_SGR[bg & 7]));
      else codes.push(String(40 + CGA_TO_SGR[bg & 7]));
    }

    if (this.blink && mode !== 'cterm') codes.push('5');

    return '\x1b[' + codes.join(';') + 'm';
  }
}

export const pack = (fg: number, bg: number, blink = false): number => (fg & 0x0f) | ((bg & 0x0f) << 4) | (blink ? 0x100 : 0);
export const fgOf = (a: number): number => a & 0x0f;
export const bgOf = (a: number): number => (a >> 4) & 0x0f;
export const blinkOf = (a: number): boolean => (a & 0x100) !== 0;
