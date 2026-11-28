import { DEFAULT_ATTR } from './attr';
import { Canvas } from './canvas';
import { MAX_ROWS } from './interpreter';
import { ArtName, Format, artCanvas, isCp437, loadArt, parseFileName, saveArt } from './formats';
import { Sauce, iceColors, newSauce, today } from './sauce';

/** A layer of cells. Upper layers use '' for a transparent cell; the base layer is always opaque. */
export interface Layer {
  name: string;
  visible: boolean;
  chars: string[];
  attrs: Uint16Array;
}

/** A picture shown over the canvas to trace; kept in project files, never in the art. */
export interface Reference {
  src: string;
  name: string;
  visible: boolean;
  opacity: number;
  /** Offset in cells. */
  x: number;
  y: number;
  /** Width of the picture in cells. */
  width: number;
}

export interface DocumentJSON {
  width: number;
  height: number;
  layers: { name: string; visible: boolean; chars: string; attrs: number[] }[];
  active: number;
  name: ArtName;
  ice: boolean;
  sauce: Sauce | null;
  reference?: Reference | null;
}

export const DEFAULT_WIDTH = 80;
export const DEFAULT_HEIGHT = 25;

export function blankLayer(name: string, width: number, height: number, transparent: boolean): Layer {
  return {
    name,
    visible: true,
    chars: new Array(width * height).fill(transparent ? '' : ' '),
    attrs: new Uint16Array(width * height).fill(DEFAULT_ATTR),
  };
}

export class ArtDocument {
  layers: Layer[];
  active = 0;
  reference: Reference | null = null;

  constructor(
    public width = DEFAULT_WIDTH,
    public height = DEFAULT_HEIGHT,
    public name: ArtName = { name: 'untitled', variant: '', widthTag: '', format: 'ans' },
    public ice = true,
    public sauce: Sauce | null = newSauce({ date: today(), tinfo2: DEFAULT_HEIGHT, flags: 1 }),
  ) {
    this.layers = [blankLayer('Background', width, height, false)];
  }

  get format(): Format {
    return this.name.format;
  }

  get layer(): Layer {
    return this.layers[this.active];
  }

  index(x: number, y: number): number {
    return y * this.width + x;
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** The visible cell at (x, y): the topmost visible layer that is not transparent there. */
  cell(x: number, y: number): [string, number] {
    const i = this.index(x, y);
    for (let l = this.layers.length - 1; l >= 0; l--) {
      const layer = this.layers[l];
      if (!layer.visible) continue;
      const ch = layer.chars[i];
      if (ch !== '') return [ch, layer.attrs[i]];
    }
    return [' ', DEFAULT_ATTR];
  }

  /** Flatten the visible layers into a Carrier canvas, every row set. */
  toCanvas(trim = true): Canvas {
    const canvas = new Canvas(this.width);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const [ch, a] = this.cell(x, y);
        canvas.put(x, y, ch, a);
      }
    }
    if (trim) canvas.trim();
    return canvas;
  }

  /** Rows in use: up to the last row that is not blank. */
  usedHeight(): number {
    return this.toCanvas(true).height();
  }

  save(): Uint8Array {
    const canvas = this.toCanvas(true);
    const sauce = this.sauce ? { ...this.sauce, date: this.sauce.date || today() } : null;
    return saveArt(canvas, { format: this.format, ice: this.ice, sauce });
  }

  static fromCanvas(canvas: Canvas, name: ArtName, ice: boolean, sauce: Sauce | null, minHeight = DEFAULT_HEIGHT): ArtDocument {
    const height = Math.min(MAX_ROWS, Math.max(minHeight, canvas.height(), 1));
    const doc = new ArtDocument(canvas.width, height, name, ice, sauce);
    const layer = doc.layers[0];
    for (let y = 0; y < Math.min(height, canvas.height()); y++) {
      for (let x = 0; x < canvas.width; x++) {
        const i = y * canvas.width + x;
        layer.chars[i] = canvas.char(x, y);
        layer.attrs[i] = canvas.attr(x, y);
      }
    }
    return doc;
  }

  /** Open a file the way Carrier loads it. */
  static open(bytes: Uint8Array, fileName: string): ArtDocument {
    const name = parseFileName(fileName);
    const file = loadArt(bytes, name.format);
    const canvas = artCanvas(file);
    return ArtDocument.fromCanvas(canvas, name, iceColors(file.sauce), file.sauce);
  }

  resize(width: number, height: number): void {
    width = Math.max(1, Math.min(1000, Math.floor(width)));
    height = Math.max(1, Math.min(MAX_ROWS, Math.floor(height)));
    this.layers = this.layers.map((layer, l) => {
      const next = blankLayer(layer.name, width, height, l > 0);
      next.visible = layer.visible;
      for (let y = 0; y < Math.min(height, this.height); y++) {
        for (let x = 0; x < Math.min(width, this.width); x++) {
          next.chars[y * width + x] = layer.chars[y * this.width + x];
          next.attrs[y * width + x] = layer.attrs[y * this.width + x];
        }
      }
      return next;
    });
    this.width = width;
    this.height = height;
  }

  /** Switch iCE colours: the same bytes read the other way (blink <-> bright background). */
  setIce(ice: boolean): void {
    if (ice === this.ice) return;
    for (const layer of this.layers) {
      for (let i = 0; i < layer.attrs.length; i++) {
        const a = layer.attrs[i];
        layer.attrs[i] = ice
          ? a & 0x100 ? (a & ~0x100) | 0x80 : a
          : a & 0x80 ? (a & ~0x80) | 0x100 : a;
      }
    }
    this.ice = ice;
  }

  clone(): ArtDocument {
    return ArtDocument.fromJSON(this.toJSON());
  }

  toJSON(): DocumentJSON {
    return {
      width: this.width,
      height: this.height,
      layers: this.layers.map((l) => ({ name: l.name, visible: l.visible, chars: JSON.stringify(l.chars), attrs: [...l.attrs] })),
      active: this.active,
      name: { ...this.name },
      ice: this.ice,
      sauce: this.sauce ? { ...this.sauce, comments: [...this.sauce.comments] } : null,
      reference: this.reference ? { ...this.reference } : null,
    };
  }

  static fromJSON(j: DocumentJSON): ArtDocument {
    const doc = new ArtDocument(j.width, j.height, j.name, j.ice, j.sauce);
    doc.layers = j.layers.map((l) => ({ name: l.name, visible: l.visible, chars: JSON.parse(l.chars), attrs: Uint16Array.from(l.attrs) }));
    doc.active = Math.min(j.active, doc.layers.length - 1);
    doc.reference = j.reference ?? null;
    return doc;
  }

  /** Whether glyphs in this format are stored as CP437. */
  get cp437(): boolean {
    return isCp437(this.format);
  }
}
