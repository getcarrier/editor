import { DEFAULT_ATTR } from './attr';

/**
 * A grid of character cells, each a glyph plus a packed attribute. A port of Carrier\Art\Canvas:
 * rows are sparse, and height() counts every row that was ever written, as PHP's array keys do.
 */
export class Canvas {
  chars: (string[] | undefined)[] = [];
  attrs: (number[] | undefined)[] = [];

  constructor(public readonly width = 80) {}

  put(x: number, y: number, char: string, attr: number): void {
    if (x < 0 || x >= this.width || y < 0) return;
    (this.chars[y] ??= [])[x] = char;
    (this.attrs[y] ??= [])[x] = attr;
  }

  char(x: number, y: number): string {
    return this.chars[y]?.[x] ?? ' ';
  }

  attr(x: number, y: number): number {
    return this.attrs[y]?.[x] ?? DEFAULT_ATTR;
  }

  height(): number {
    for (let y = this.chars.length - 1; y >= 0; y--) if (this.chars[y] !== undefined) return y + 1;
    return 0;
  }

  /** Cells used in row y: up to the last cell that is not a plain blank. */
  rowLength(y: number): number {
    const row = this.chars[y];
    if (!row || row.length === 0) return 0;
    for (let x = row.length - 1; x >= 0; x--) {
      const char = row[x] ?? ' ';
      const attr = this.attrs[y]?.[x] ?? DEFAULT_ATTR;
      if (char !== ' ' || (attr & 0xf0) !== 0) return x + 1;
    }
    return 0;
  }

  /** Plain text of a row segment, as a list of cells. */
  cells(y: number, from = 0, length?: number): string[] {
    length ??= this.width - from;
    const out: string[] = [];
    for (let x = from; x < from + length && x < this.width; x++) out.push(this.chars[y]?.[x] ?? ' ');
    return out;
  }

  text(y: number, from = 0, length?: number): string {
    return this.cells(y, from, length).join('');
  }

  clear(): void {
    this.chars = [];
    this.attrs = [];
  }

  clearLine(y: number, fromX: number, attr: number): void {
    for (let x = fromX; x < this.width; x++) {
      (this.chars[y] ??= [])[x] = ' ';
      (this.attrs[y] ??= [])[x] = (attr & 0xf0) | 0x07;
    }
  }

  /** Trim trailing blank rows. */
  trim(): void {
    for (let y = this.height() - 1; y >= 0 && this.rowLength(y) === 0; y--) {
      this.chars[y] = undefined;
      this.attrs[y] = undefined;
    }
    this.chars.length = this.height();
    this.attrs.length = this.chars.length;
  }

  clone(): Canvas {
    const c = new Canvas(this.width);
    c.chars = this.chars.map((r) => (r ? [...r] : undefined));
    c.attrs = this.attrs.map((r) => (r ? [...r] : undefined));
    return c;
  }
}
