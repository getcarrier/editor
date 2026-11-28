/**
 * A small terminal emulator for previews: it plays the exact bytes Carrier sends and resolves
 * colours the way a caller's terminal would (its own palette, bold-as-bright, CTerm's ESC[?33h).
 */

export interface TerminalProfile {
  id: string;
  label: string;
  /** 16 colours in ANSI order: black, red, green, yellow, blue, magenta, cyan, white, then bright. */
  palette: string[];
  fg: string;
  bg: string;
}

const VGA_ANSI = ['#000000', '#aa0000', '#00aa00', '#aa5500', '#0000aa', '#aa00aa', '#00aaaa', '#aaaaaa', '#555555', '#ff5555', '#55ff55', '#ffff55', '#5555ff', '#ff55ff', '#55ffff', '#ffffff'];

export const PROFILES: TerminalProfile[] = [
  { id: 'vga', label: 'VGA (Carrier web terminal, SyncTERM)', palette: VGA_ANSI, fg: '#aaaaaa', bg: '#000000' },
  { id: 'xterm', label: 'xterm', palette: ['#000000', '#cd0000', '#00cd00', '#cdcd00', '#0000ee', '#cd00cd', '#00cdcd', '#e5e5e5', '#7f7f7f', '#ff0000', '#00ff00', '#ffff00', '#5c5cff', '#ff00ff', '#00ffff', '#ffffff'], fg: '#e5e5e5', bg: '#000000' },
  { id: 'campbell', label: 'Windows Terminal (Campbell)', palette: ['#0c0c0c', '#c50f1f', '#13a10e', '#c19c00', '#0037da', '#881798', '#3a96dd', '#cccccc', '#767676', '#e74856', '#16c60c', '#f9f1a5', '#3b78ff', '#b4009e', '#61d6d6', '#f2f2f2'], fg: '#cccccc', bg: '#0c0c0c' },
  { id: 'macos', label: 'macOS Terminal (Pro)', palette: ['#000000', '#990000', '#00a600', '#999900', '#0000b2', '#b200b2', '#00a6b2', '#bfbfbf', '#666666', '#e50000', '#00d900', '#e5e500', '#0000ff', '#e500e5', '#00e5e5', '#e5e5e5'], fg: '#f2f2f2', bg: '#000000' },
  { id: 'solarized', label: 'Solarized Dark', palette: ['#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5', '#002b36', '#cb4b16', '#586e75', '#657b83', '#839496', '#6c71c4', '#93a1a1', '#fdf6e3'], fg: '#839496', bg: '#002b36' },
];

export const profile = (id: string): TerminalProfile => PROFILES.find((p) => p.id === id) ?? PROFILES[0];

type Color = { k: 'd' } | { k: 'i'; i: number } | { k: 'rgb'; hex: string };

export interface TermCell {
  ch: string;
  fg: string;
  bg: string;
  blink: boolean;
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

export function xterm256(i: number): string {
  if (i >= 232) {
    const v = 8 + 10 * (i - 232);
    return '#' + hex2(v) + hex2(v) + hex2(v);
  }
  const levels = [0, 95, 135, 175, 215, 255];
  const n = i - 16;
  return '#' + hex2(levels[Math.floor(n / 36)]) + hex2(levels[Math.floor(n / 6) % 6]) + hex2(levels[n % 6]);
}

export class Term {
  cells: TermCell[];
  x = 0;
  y = 0;
  private fg: Color = { k: 'd' };
  private bg: Color = { k: 'd' };
  private bold = false;
  private blink = false;
  private autowrap = true;
  private pending = false;
  private ice = false;
  private saved: [number, number] = [0, 0];

  constructor(public cols: number, public rows: number, public profile: TerminalProfile, private boldIsBright = true) {
    this.cells = [];
    this.clear();
  }

  private blank(): TermCell {
    return { ch: ' ', fg: this.resolveFg(), bg: this.resolveBg(), blink: false };
  }

  clear(): void {
    this.cells = Array.from({ length: this.cols * this.rows }, () => ({ ch: ' ', fg: this.profile.fg, bg: this.resolveBg(), blink: false }));
  }

  private resolveFg(): string {
    const p = this.profile.palette;
    const c = this.fg;
    if (c.k === 'd') return this.profile.fg;
    if (c.k === 'rgb') return c.hex;
    if (c.i < 8 && this.bold && this.boldIsBright) return p[c.i + 8];
    return c.i < 16 ? p[c.i] : xterm256(c.i);
  }

  private resolveBg(): string {
    const p = this.profile.palette;
    const c = this.bg;
    if (c.k === 'd') return this.profile.bg;
    if (c.k === 'rgb') return c.hex;
    if (c.i < 8 && this.blink && this.ice) return p[c.i + 8];
    return c.i < 16 ? p[c.i] : xterm256(c.i);
  }

  private scroll(): void {
    this.cells.splice(0, this.cols);
    for (let i = 0; i < this.cols; i++) this.cells.push({ ch: ' ', fg: this.profile.fg, bg: this.profile.bg, blink: false });
    this.y = this.rows - 1;
  }

  private lineFeed(): void {
    this.y++;
    if (this.y >= this.rows) this.scroll();
  }

  private put(ch: string): void {
    if (this.pending) {
      this.x = 0;
      this.lineFeed();
      this.pending = false;
    }
    this.cells[this.y * this.cols + this.x] = { ch, fg: this.resolveFg(), bg: this.resolveBg(), blink: this.blink && !this.ice };
    if (this.x < this.cols - 1) this.x++;
    else if (this.autowrap) this.pending = true;
  }

  private sgr(params: number[]): void {
    if (params.length === 0) params = [0];
    for (let i = 0; i < params.length; i++) {
      const p = params[i];
      if (p === 0) {
        this.fg = { k: 'd' };
        this.bg = { k: 'd' };
        this.bold = this.blink = false;
      } else if (p === 1) this.bold = true;
      else if (p === 2 || p === 22) this.bold = false;
      else if (p === 5 || p === 6) this.blink = true;
      else if (p === 25) this.blink = false;
      else if (p >= 30 && p <= 37) this.fg = { k: 'i', i: p - 30 };
      else if (p === 39) this.fg = { k: 'd' };
      else if (p >= 40 && p <= 47) this.bg = { k: 'i', i: p - 40 };
      else if (p === 49) this.bg = { k: 'd' };
      else if (p >= 90 && p <= 97) this.fg = { k: 'i', i: p - 90 + 8 };
      else if (p >= 100 && p <= 107) this.bg = { k: 'i', i: p - 100 + 8 };
      else if (p === 38 || p === 48) {
        let c: Color | null = null;
        if (params[i + 1] === 5) {
          c = { k: 'i', i: params[i + 2] ?? 0 };
          i += 2;
        } else if (params[i + 1] === 2) {
          c = { k: 'rgb', hex: '#' + [params[i + 2], params[i + 3], params[i + 4]].map((v) => hex2((v ?? 0) & 255)).join('') };
          i += 4;
        }
        if (c) {
          if (p === 38) this.fg = c;
          else this.bg = c;
        }
      }
    }
  }

  write(data: string): void {
    const re = /\x1b\[([0-9;?]*)([@-~])|\x1b[^]|[^]/gu;
    let m: RegExpExecArray | null;
    while ((m = re.exec(data)) !== null) {
      if (m[2] !== undefined) {
        const raw = m[1];
        const priv = raw.startsWith('?');
        const params = (priv ? raw.slice(1) : raw).split(';').filter((s) => s !== '').map((s) => parseInt(s, 10));
        const p1 = params[0] ?? 0;
        this.pending = false;
        switch (m[2]) {
          case 'm':
            if (!priv) this.sgr(params);
            break;
          case 'h':
          case 'l':
            if (priv && params.includes(7)) this.autowrap = m[2] === 'h';
            if (priv && params.includes(33)) this.ice = m[2] === 'h';
            break;
          case 'H':
          case 'f':
            this.y = Math.min(this.rows - 1, Math.max(1, p1) - 1);
            this.x = Math.min(this.cols - 1, Math.max(1, params[1] ?? 1) - 1);
            break;
          case 'J':
            if (p1 === 2) this.clear();
            break;
          case 'K':
            for (let x = p1 >= 1 ? 0 : this.x; x < (p1 === 1 ? this.x + 1 : this.cols); x++) this.cells[this.y * this.cols + x] = this.blank();
            break;
          case 'A': this.y = Math.max(0, this.y - Math.max(1, p1)); break;
          case 'B': this.y = Math.min(this.rows - 1, this.y + Math.max(1, p1)); break;
          case 'C': this.x = Math.min(this.cols - 1, this.x + Math.max(1, p1)); break;
          case 'D': this.x = Math.max(0, this.x - Math.max(1, p1)); break;
          case 'G': this.x = Math.min(this.cols - 1, Math.max(1, p1) - 1); break;
          case 's': this.saved = [this.x, this.y]; break;
          case 'u': [this.x, this.y] = this.saved; break;
        }
        continue;
      }
      const ch = m[0];
      if (ch[0] === '\x1b') continue;
      if (ch === '\r') {
        this.x = 0;
        this.pending = false;
      } else if (ch === '\n') {
        this.pending = false;
        this.lineFeed();
      } else if (ch === '\x07' || ch === '\0') continue;
      else if (ch === '\x08') this.x = Math.max(0, this.x - 1);
      else this.put(ch);
    }
  }
}
