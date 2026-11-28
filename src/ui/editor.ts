import { DEFAULT_ATTR, bgOf, blinkOf, fgOf, pack } from '../core/attr';
import { addLink, linksOf, glyphFor, mirror, Links } from '../core/boxdraw';
import { CHARSETS, SHADES } from '../core/charsets';
import { ArtDocument, DocumentJSON, Layer, blankLayer } from '../core/document';
import { getPixel, setPixel } from '../core/halfblock';

export type Tool = 'type' | 'select' | 'brush' | 'half' | 'shade' | 'line' | 'rect' | 'ellipse' | 'fill' | 'pick';
export type Stroke = 'char' | 'half' | 'single' | 'double';
export type FillMode = 'both' | 'char' | 'colour';

export const TOOLS: { id: Tool; label: string; key: string }[] = [
  { id: 'type', label: 'Type', key: 'T' },
  { id: 'select', label: 'Select', key: 'S' },
  { id: 'brush', label: 'Brush', key: 'B' },
  { id: 'half', label: 'Half blocks', key: 'H' },
  { id: 'shade', label: 'Shade', key: 'D' },
  { id: 'line', label: 'Line', key: 'L' },
  { id: 'rect', label: 'Rectangle', key: 'R' },
  { id: 'ellipse', label: 'Ellipse', key: 'O' },
  { id: 'fill', label: 'Fill', key: 'F' },
  { id: 'pick', label: 'Eyedropper', key: 'E' },
];

export interface Rect { x: number; y: number; w: number; h: number }
export interface Clip { w: number; h: number; chars: string[]; attrs: number[] }
export interface Floating extends Clip { x: number; y: number }

type Entry =
  | { kind: 'cells'; label: string; layer: number; idx: number[]; before: [string, number][]; after: [string, number][] }
  | { kind: 'doc'; label: string; before: DocumentJSON; after: DocumentJSON };

export type ChangeKind = 'cells' | 'doc' | 'state';
export interface Change { kind: ChangeKind; rect?: Rect }

export const normRect = (x0: number, y0: number, x1: number, y1: number): Rect => ({
  x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0) + 1, h: Math.abs(y1 - y0) + 1,
});

const HISTORY_LIMIT = 500;

export const DEFAULT_STROKES: Partial<Record<Tool, Stroke>> = { brush: 'char', line: 'char', rect: 'single', ellipse: 'char', fill: 'char' };

export class Editor {
  doc: ArtDocument;
  cursor = { x: 0, y: 0 };
  fg = 7;
  bg = 0;
  blink = false;
  tool: Tool = 'type';
  /** Stroke style per tool, remembered separately: a rectangle is a single-line box by default. */
  strokes: Partial<Record<Tool, Stroke>> = { ...DEFAULT_STROKES };
  /** Draw mirrored across the vertical (x) and horizontal (y) centre lines. */
  mirrorX = false;
  mirrorY = false;
  rectFilled = false;
  fillMode: FillMode = 'both';
  /** The current character: what brushes, lines and fills draw. Typing and picking a glyph set it. */
  brushChar = '░';
  insert = false;
  charset = 0;
  selection: Rect | null = null;
  floating: Floating | null = null;
  clipboard: Clip | null = null;
  /** Changes since the last save to disk. */
  modified = false;

  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private op: { label: string; layer: number; before: Map<number, [string, number]> } | null = null;
  private dirty: Rect | null = null;
  private listeners = new Set<(c: Change) => void>();

  constructor(doc: ArtDocument) {
    this.doc = doc;
  }

  on(fn: (c: Change) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(kind: ChangeKind, rect?: Rect): void {
    for (const fn of this.listeners) fn({ kind, rect });
  }

  get stroke(): Stroke {
    return this.strokes[this.tool] ?? 'char';
  }

  set stroke(v: Stroke) {
    this.strokes[this.tool] = v;
  }

  get attr(): number {
    return pack(this.fg, this.bg, this.blink && !this.doc.ice);
  }

  get brightBg(): boolean {
    return this.doc.ice || !this.doc.cp437;
  }

  // ---- history -------------------------------------------------------------------------------

  begin(label: string): void {
    if (this.op) this.end();
    this.op = { label, layer: this.doc.active, before: new Map() };
  }

  end(): void {
    const op = this.op;
    this.op = null;
    if (op && op.before.size > 0) {
      const layer = this.doc.layers[op.layer];
      const idx = [...op.before.keys()];
      const before = idx.map((i) => op.before.get(i)!);
      const after = idx.map((i) => [layer.chars[i], layer.attrs[i]] as [string, number]);
      if (before.some((b, i) => b[0] !== after[i][0] || b[1] !== after[i][1])) {
        this.push({ kind: 'cells', label: op.label, layer: op.layer, idx, before, after });
      }
    }
    this.flush();
  }

  /** Undo the cells changed so far in the current step, keeping the step open (rubber-band previews). */
  revertOp(): void {
    const op = this.op;
    if (!op) return;
    const layer = this.doc.layers[op.layer];
    for (const [i, [c, a]] of op.before) {
      layer.chars[i] = c;
      layer.attrs[i] = a;
      this.mark(i % this.doc.width, Math.floor(i / this.doc.width));
    }
    op.before.clear();
  }

  get busy(): boolean {
    return this.op !== null;
  }

  private push(e: Entry): void {
    this.undoStack.push(e);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    this.modified = true;
  }

  /** Run a structural change (resize, rows, layers) as one undo step. */
  structural(label: string, fn: () => void): void {
    if (this.op) this.end();
    const before = this.doc.toJSON();
    fn();
    this.push({ kind: 'doc', label, before, after: this.doc.toJSON() });
    this.clampCursor();
    this.emit('doc');
  }

  canUndo(): boolean { return this.undoStack.length > 0; }
  canRedo(): boolean { return this.redoStack.length > 0; }

  undo(): void {
    if (this.op) this.end();
    const e = this.undoStack.pop();
    if (!e) return;
    this.apply(e, 'before');
    this.redoStack.push(e);
    this.modified = true;
  }

  redo(): void {
    const e = this.redoStack.pop();
    if (!e) return;
    this.apply(e, 'after');
    this.undoStack.push(e);
    this.modified = true;
  }

  private apply(e: Entry, side: 'before' | 'after'): void {
    if (e.kind === 'doc') {
      const active = this.doc.active;
      this.doc = ArtDocument.fromJSON(e[side]);
      this.doc.active = Math.min(active, this.doc.layers.length - 1);
      this.clampCursor();
      this.emit('doc');
      return;
    }
    const layer = this.doc.layers[e.layer];
    if (!layer) return;
    e.idx.forEach((i, n) => {
      layer.chars[i] = e[side][n][0];
      layer.attrs[i] = e[side][n][1];
      this.mark(i % this.doc.width, Math.floor(i / this.doc.width));
    });
    this.flush();
  }

  clearHistory(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  // ---- cells ---------------------------------------------------------------------------------

  private mark(x: number, y: number, w = 1, h = 1): void {
    if (!this.dirty) this.dirty = { x, y, w, h };
    else {
      const x0 = Math.min(this.dirty.x, x), y0 = Math.min(this.dirty.y, y);
      const x1 = Math.max(this.dirty.x + this.dirty.w, x + w), y1 = Math.max(this.dirty.y + this.dirty.h, y + h);
      this.dirty = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
  }

  flush(): void {
    if (this.dirty) {
      const r = this.dirty;
      this.dirty = null;
      this.emit('cells', r);
    }
  }

  get layer(): Layer {
    return this.doc.layers[this.doc.active];
  }

  /** The blank an erase leaves: transparent on upper layers. */
  get blank(): [string, number] {
    return this.doc.active > 0 ? ['', DEFAULT_ATTR] : [' ', DEFAULT_ATTR];
  }

  /** Cell of the active layer (transparent cells read as what shows through). */
  get(x: number, y: number): [string, number] {
    const i = this.doc.index(x, y);
    const ch = this.layer.chars[i];
    return ch === '' ? this.doc.cell(x, y) : [ch, this.layer.attrs[i]];
  }

  set(x: number, y: number, ch: string, attr: number): void {
    if (!this.doc.inside(x, y)) return;
    if (!this.op) this.begin('Edit');
    const i = this.doc.index(x, y);
    const layer = this.layer;
    if (!this.op!.before.has(i)) this.op!.before.set(i, [layer.chars[i], layer.attrs[i]]);
    layer.chars[i] = ch;
    layer.attrs[i] = attr;
    this.mark(x, y);
  }

  // ---- cursor and typing ---------------------------------------------------------------------

  clampCursor(): void {
    this.cursor.x = Math.max(0, Math.min(this.doc.width - 1, this.cursor.x));
    this.cursor.y = Math.max(0, Math.min(this.doc.height - 1, this.cursor.y));
  }

  moveCursor(dx: number, dy: number): void {
    this.cursor.x += dx;
    this.cursor.y += dy;
    this.clampCursor();
    this.emit('state');
  }

  setCursor(x: number, y: number): void {
    this.cursor = { x, y };
    this.clampCursor();
    this.emit('state');
  }

  /** Type one character at the cursor, as in PabloDraw: insert or overwrite, then step right. */
  type(ch: string): void {
    const { x, y } = this.cursor;
    this.begin('Type');
    if (this.insert) {
      for (let i = this.doc.width - 1; i > x; i--) {
        const [c, a] = this.get(i - 1, y);
        this.set(i, y, c, a);
      }
    }
    this.set(x, y, ch, this.attr);
    this.end();
    if (ch !== ' ') this.brushChar = ch;
    if (x < this.doc.width - 1) this.cursor.x++;
    this.emit('state');
  }

  backspace(): void {
    const { x, y } = this.cursor;
    if (x === 0) return;
    this.begin('Delete');
    if (this.insert) {
      for (let i = x - 1; i < this.doc.width - 1; i++) {
        const [c, a] = this.get(i + 1, y);
        this.set(i, y, c, a);
      }
      this.set(this.doc.width - 1, y, ...this.blank);
    } else this.set(x - 1, y, ...this.blank);
    this.end();
    this.cursor.x--;
    this.emit('state');
  }

  deleteChar(): void {
    const { x, y } = this.cursor;
    this.begin('Delete');
    for (let i = x; i < this.doc.width - 1; i++) {
      const [c, a] = this.get(i + 1, y);
      this.set(i, y, c, a);
    }
    this.set(this.doc.width - 1, y, ...this.blank);
    this.end();
  }

  newline(): void {
    this.cursor.x = 0;
    this.cursor.y = Math.min(this.doc.height - 1, this.cursor.y + 1);
    this.emit('state');
  }

  /** Last used column of the cursor row. */
  rowEnd(y: number): number {
    for (let x = this.doc.width - 1; x >= 0; x--) {
      const [c, a] = this.doc.cell(x, y);
      if (c !== ' ' || bgOf(a) !== 0) return Math.min(this.doc.width - 1, x + 1);
    }
    return 0;
  }

  // ---- colours -------------------------------------------------------------------------------

  setFg(c: number): void {
    this.fg = ((c % 16) + 16) % 16;
    this.emit('state');
  }

  setBg(c: number): void {
    const max = this.brightBg ? 16 : 8;
    this.bg = ((c % max) + max) % max;
    this.emit('state');
  }

  pickAt(x: number, y: number, what: 'both' | 'bg' | 'char' = 'both'): void {
    const [ch, a] = this.doc.cell(x, y);
    if (what === 'char') this.brushChar = ch === '' ? ' ' : ch;
    else {
      if (what === 'both') this.fg = fgOf(a);
      this.bg = this.brightBg ? bgOf(a) : bgOf(a) & 7;
      if (!this.doc.ice) this.blink = blinkOf(a);
    }
    this.emit('state');
  }

  setIce(ice: boolean): void {
    this.structural(ice ? 'iCE colours on' : 'iCE colours off', () => this.doc.setIce(ice));
    if (!this.brightBg) this.bg &= 7;
    if (this.doc.ice) this.blink = false;
    this.emit('state');
  }

  // ---- selection and clipboard ---------------------------------------------------------------

  select(r: Rect | null): void {
    this.selection = r ? this.clip(r) : null;
    this.emit('state');
  }

  private clip(r: Rect): Rect {
    const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y);
    const x1 = Math.min(this.doc.width, r.x + r.w), y1 = Math.min(this.doc.height, r.y + r.h);
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  }

  copy(r: Rect | null = this.selection): Clip | null {
    if (!r) return null;
    const clip: Clip = { w: r.w, h: r.h, chars: [], attrs: [] };
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const [c, a] = this.doc.cell(x, y);
        clip.chars.push(c);
        clip.attrs.push(a);
      }
    }
    this.clipboard = clip;
    return clip;
  }

  erase(r: Rect | null = this.selection): void {
    if (!r) return;
    this.begin('Erase');
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) this.set(x, y, ...this.blank);
    this.end();
  }

  cut(): void {
    if (!this.selection) return;
    this.copy();
    this.erase();
  }

  fillRect(r: Rect | null = this.selection, ch = this.brushChar): void {
    if (!r) return;
    this.begin('Fill');
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) this.set(x, y, ch, this.attr);
    this.end();
  }

  /** Recolour without changing characters. */
  colourRect(r: Rect | null = this.selection): void {
    if (!r) return;
    this.begin('Colour');
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) this.set(x, y, this.get(x, y)[0], this.attr);
    this.end();
  }

  flip(axis: 'x' | 'y', r: Rect | null = this.selection): void {
    if (this.floating) {
      this.floating = flipClip(this.floating, axis) as Floating;
      this.emit('state');
      return;
    }
    if (!r) return;
    const clip = this.copyRaw(r);
    const flipped = flipClip(clip, axis);
    this.begin(axis === 'x' ? 'Flip horizontally' : 'Flip vertically');
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) this.set(r.x + x, r.y + y, flipped.chars[y * r.w + x], flipped.attrs[y * r.w + x]);
    this.end();
  }

  private copyRaw(r: Rect): Clip {
    const clip: Clip = { w: r.w, h: r.h, chars: [], attrs: [] };
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const i = this.doc.index(x, y);
        clip.chars.push(this.layer.chars[i]);
        clip.attrs.push(this.layer.attrs[i]);
      }
    }
    return clip;
  }

  /** Lift the selection off the layer so it can be moved. */
  lift(): void {
    const r = this.selection;
    if (!r || this.floating) return;
    const clip = this.copyRaw(r);
    this.begin('Move');
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) this.set(x, y, ...this.blank);
    this.flush();
    this.floating = { ...clip, x: r.x, y: r.y };
    this.selection = null;
    this.emit('state');
  }

  /** Duplicate the selection as a floating copy. */
  float(clip: Clip | null = this.clipboard, at = this.selection ?? { x: this.cursor.x, y: this.cursor.y }): void {
    if (!clip) return;
    if (this.floating) this.stamp();
    this.floating = { ...clip, chars: [...clip.chars], attrs: [...clip.attrs], x: at.x, y: at.y };
    this.selection = null;
    this.emit('state');
  }

  moveFloating(dx: number, dy: number): void {
    if (!this.floating) return;
    this.floating.x += dx;
    this.floating.y += dy;
    this.emit('state');
  }

  /** Put the floating block down. Transparent cells ('') leave what is below. */
  stamp(): void {
    const f = this.floating;
    if (!f) return;
    if (!this.op) this.begin('Paste');
    for (let y = 0; y < f.h; y++) {
      for (let x = 0; x < f.w; x++) {
        const ch = f.chars[y * f.w + x];
        if (ch !== '') this.set(f.x + x, f.y + y, ch, f.attrs[y * f.w + x]);
      }
    }
    this.end();
    this.floating = null;
    this.selection = this.clip({ x: f.x, y: f.y, w: f.w, h: f.h });
    this.emit('state');
  }

  cancelFloating(): void {
    if (!this.floating) return;
    this.floating = null;
    if (this.op) {
      // A move in progress: put the lifted cells back.
      this.end();
      this.undo();
      this.redoStack.pop();
    }
    this.emit('state');
  }

  // ---- drawing tools -------------------------------------------------------------------------

  /** The mirror images of a cell (itself first), across the canvas centre lines. */
  mirrors(x: number, y: number, w = this.doc.width, h = this.doc.height): [number, number, boolean, boolean][] {
    const out: [number, number, boolean, boolean][] = [[x, y, false, false]];
    if (this.mirrorX) out.push([w - 1 - x, y, true, false]);
    if (this.mirrorY) out.push([x, h - 1 - y, false, true]);
    if (this.mirrorX && this.mirrorY) out.push([w - 1 - x, h - 1 - y, true, true]);
    return out.filter((m, i) => out.findIndex((o) => o[0] === m[0] && o[1] === m[1]) === i);
  }

  /** Brush or box-line stroke from the previous cell to (x, y), mirrored when mirroring is on. */
  brushTo(px: number | null, py: number | null, x: number, y: number, erase = false): void {
    const w = this.doc.width, h = this.doc.height;
    const flip = (v: number, size: number, on: boolean) => (on ? size - 1 - v : v);
    for (const [, , fx, fy] of this.mirrors(x, y)) {
      const ch = fy ? mirror(fx ? mirror(this.brushChar, 'x') : this.brushChar, 'y') : fx ? mirror(this.brushChar, 'x') : this.brushChar;
      this.brushSegment(px === null ? null : flip(px, w, fx), py === null ? null : flip(py, h, fy), flip(x, w, fx), flip(y, h, fy), erase, ch);
    }
  }

  private brushSegment(px: number | null, py: number | null, x: number, y: number, erase: boolean, ch: string): void {
    const cells = px === null || py === null ? [[x, y]] : lineCells(px, py, x, y);
    if (erase) {
      for (const [cx, cy] of cells) this.set(cx, cy, ...this.blank);
      return;
    }
    if (this.stroke === 'single' || this.stroke === 'double') {
      this.boxPath(cells, this.stroke === 'double' ? 2 : 1);
      return;
    }
    for (const [cx, cy] of cells) this.set(cx, cy, ch, this.attr);
  }

  /** Half-block stroke in pixel coordinates, mirrored when mirroring is on. */
  halfStroke(px: number | null, py: number | null, x: number, y: number, color: number): void {
    const w = this.doc.width, h = this.doc.height * 2;
    for (const [mx, my, fx, fy] of this.mirrors(x, y, w, h)) {
      if (px === null || py === null) this.halfPixel(mx, my, color);
      else this.halfLine(fx ? w - 1 - px : px, fy ? h - 1 - py : py, mx, my, color);
    }
  }

  /** Shade a cell (and its mirror images). */
  shadeAt(x: number, y: number, darker: boolean): void {
    for (const [mx, my] of this.mirrors(x, y)) this.shade(mx, my, darker);
  }

  /** Links each cell has gained in the current brush stroke (so a stroke's ends stay ends). */
  private strokeLinks: Map<number, Links> | null = null;

  beginStroke(): void {
    this.strokeLinks = new Map();
  }

  endStroke(): void {
    this.strokeLinks = null;
  }

  /** Box-drawing along a path of adjacent cells, joining with what is already there. */
  boxPath(cells: number[][], weight: 1 | 2, links: Map<number, Links> = this.strokeLinks ?? new Map()): void {
    const dirTo = (a: number[], b: number[]): 0 | 1 | 2 | 3 | null =>
      b[1] < a[1] ? 0 : b[0] > a[0] ? 1 : b[1] > a[1] ? 2 : b[0] < a[0] ? 3 : null;
    const pts = cells.filter((c, i) => i === 0 || c[0] !== cells[i - 1][0] || c[1] !== cells[i - 1][1]);
    // Diagonal steps become an L so every cell connects to the next.
    const path: number[][] = [];
    for (const p of pts) {
      const last = path[path.length - 1];
      if (last && last[0] !== p[0] && last[1] !== p[1]) path.push([p[0], last[1]]);
      path.push(p);
    }
    const linksAt = (x: number, y: number): Links => {
      const i = this.doc.index(x, y);
      if (!links.has(i)) links.set(i, linksOf(this.get(x, y)[0]));
      return links.get(i)!;
    };
    path.forEach((p, i) => {
      if (!this.doc.inside(p[0], p[1])) return;
      let l = linksAt(p[0], p[1]);
      for (const n of [path[i - 1], path[i + 1]]) {
        const d = n ? dirTo(p, n) : null;
        if (d !== null) l = addLink(l, d, weight);
      }
      links.set(this.doc.index(p[0], p[1]), l);
      this.set(p[0], p[1], l.some((v) => v) ? glyphFor(l) : weight === 2 ? '═' : '─', this.attr);
    });
  }

  halfPixel(px: number, py: number, color: number): void {
    const x = px, y = Math.floor(py / 2);
    if (!this.doc.inside(x, y)) return;
    const [c, a] = this.get(x, y);
    const [nc, na] = setPixel(c, a, (py % 2) as 0 | 1, color, this.brightBg);
    this.set(x, y, nc, na);
  }

  halfLine(x0: number, y0: number, x1: number, y1: number, color: number): void {
    for (const [x, y] of lineCells(x0, y0, x1, y1)) this.halfPixel(x, y, color);
  }

  halfRect(r: Rect, color: number, filled: boolean): void {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (filled || y === r.y || y === r.y + r.h - 1 || x === r.x || x === r.x + r.w - 1) this.halfPixel(x, y, color);
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number): void {
    if (this.stroke === 'single' || this.stroke === 'double') {
      // Box lines go straight: along the longer axis.
      if (Math.abs(x1 - x0) >= Math.abs(y1 - y0)) y1 = y0;
      else x1 = x0;
      this.boxPath(lineCells(x0, y0, x1, y1), this.stroke === 'double' ? 2 : 1, new Map());
      return;
    }
    for (const [x, y] of lineCells(x0, y0, x1, y1)) this.set(x, y, this.brushChar, this.attr);
  }

  rect(r: Rect): void {
    if (this.stroke === 'single' || this.stroke === 'double') {
      const w = this.stroke === 'double' ? 2 : 1;
      const x1 = r.x + r.w - 1, y1 = r.y + r.h - 1;
      if (this.rectFilled) for (let y = r.y + 1; y < y1; y++) for (let x = r.x + 1; x < x1; x++) this.set(x, y, ' ', this.attr);
      if (r.w === 1 || r.h === 1) { this.boxPath(lineCells(r.x, r.y, x1, y1), w as 1 | 2, new Map()); return; }
      const path = [...lineCells(r.x, r.y, x1, r.y), ...lineCells(x1, r.y, x1, y1).slice(1), ...lineCells(x1, y1, r.x, y1).slice(1), ...lineCells(r.x, y1, r.x, r.y).slice(1)];
      this.boxPath(path, w as 1 | 2, new Map());
      return;
    }
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (this.rectFilled || y === r.y || y === r.y + r.h - 1 || x === r.x || x === r.x + r.w - 1) this.set(x, y, this.brushChar, this.attr);
      }
    }
  }

  /** Ellipse in the box r: cells, half-block pixels or (filled) solid. */
  ellipse(r: Rect, color = this.fg): void {
    if (this.stroke === 'half') {
      for (const [x, y] of ellipseCells(r, this.rectFilled)) this.halfPixel(x, y, color);
      return;
    }
    for (const [x, y] of ellipseCells(r, this.rectFilled)) this.set(x, y, this.brushChar, this.attr);
  }

  shade(x: number, y: number, darker: boolean): void {
    const [c, a] = this.get(x, y);
    let i = SHADES.indexOf(c);
    if (i === -1) i = darker ? 0 : SHADES.length - 1;
    else i = Math.max(0, Math.min(SHADES.length - 1, i + (darker ? 1 : -1)));
    const ch = SHADES[i];
    this.set(x, y, ch, ch === ' ' ? pack(fgOf(a), this.bg) : this.attr);
  }

  /** Flood fill from (x, y) over cells that match the start cell, and from its mirror images. */
  floodFill(x: number, y: number, mode: FillMode = this.fillMode, useBg = false): void {
    this.begin('Fill');
    for (const [mx, my] of this.mirrors(x, y)) this.flood(mx, my, mode, useBg);
    this.end();
  }

  private flood(x: number, y: number, mode: FillMode, useBg: boolean): void {
    if (!this.doc.inside(x, y)) return;
    const [sc, sa] = this.get(x, y);
    const attr = useBg ? pack(this.bg, this.bg) : this.attr;
    const same = (c: string, a: number) => (mode === 'colour' ? a === sa : mode === 'char' ? c === sc : c === sc && a === sa);
    const result = (c: string, a: number): [string, number] =>
      mode === 'colour' ? [c, attr] : mode === 'char' ? [this.brushChar, a] : [useBg ? ' ' : this.brushChar, attr];
    const [rc, ra] = result(sc, sa);
    if (rc === sc && ra === sa) return;
    const seen = new Uint8Array(this.doc.width * this.doc.height);
    const stack = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop()!;
      if (!this.doc.inside(cx, cy) || seen[this.doc.index(cx, cy)]) continue;
      seen[this.doc.index(cx, cy)] = 1;
      const [c, a] = this.get(cx, cy);
      if (!same(c, a)) continue;
      this.set(cx, cy, ...result(c, a));
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  }

  /** Flood fill in half-block pixels, and from the mirror images of the start. */
  halfFill(px: number, py: number, color: number): void {
    this.begin('Fill');
    for (const [mx, my] of this.mirrors(px, py, this.doc.width, this.doc.height * 2)) this.halfFlood(mx, my, color);
    this.end();
  }

  private halfFlood(px: number, py: number, color: number): void {
    const W = this.doc.width, H = this.doc.height * 2;
    const read = (x: number, y: number) => {
      const [c, a] = this.get(x, Math.floor(y / 2));
      return getPixel(c, a, (y % 2) as 0 | 1);
    };
    if (px < 0 || py < 0 || px >= W || py >= H) return;
    const start = read(px, py);
    if (start === color) return;
    const seen = new Uint8Array(W * H);
    const stack = [[px, py]];
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (x < 0 || y < 0 || x >= W || y >= H || seen[y * W + x]) continue;
      seen[y * W + x] = 1;
      if (read(x, y) !== start) continue;
      this.halfPixel(x, y, color);
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
  }

  charsetChar(i: number): string {
    return CHARSETS[this.charset][i];
  }

  // ---- rows and columns ----------------------------------------------------------------------

  private shiftCells(fn: (layer: Layer, w: number, h: number) => void): void {
    for (const layer of this.doc.layers) fn(layer, this.doc.width, this.doc.height);
  }

  insertRow(at = this.cursor.y): void {
    this.structural('Insert row', () => this.shiftCells((l, w, h) => {
      for (let y = h - 1; y > at; y--) for (let x = 0; x < w; x++) { l.chars[y * w + x] = l.chars[(y - 1) * w + x]; l.attrs[y * w + x] = l.attrs[(y - 1) * w + x]; }
      for (let x = 0; x < w; x++) { l.chars[at * w + x] = l === this.doc.layers[0] ? ' ' : ''; l.attrs[at * w + x] = DEFAULT_ATTR; }
    }));
  }

  deleteRow(at = this.cursor.y): void {
    this.structural('Delete row', () => this.shiftCells((l, w, h) => {
      for (let y = at; y < h - 1; y++) for (let x = 0; x < w; x++) { l.chars[y * w + x] = l.chars[(y + 1) * w + x]; l.attrs[y * w + x] = l.attrs[(y + 1) * w + x]; }
      for (let x = 0; x < w; x++) { l.chars[(h - 1) * w + x] = l === this.doc.layers[0] ? ' ' : ''; l.attrs[(h - 1) * w + x] = DEFAULT_ATTR; }
    }));
  }

  insertColumn(at = this.cursor.x): void {
    this.structural('Insert column', () => this.shiftCells((l, w, h) => {
      for (let y = 0; y < h; y++) {
        for (let x = w - 1; x > at; x--) { l.chars[y * w + x] = l.chars[y * w + x - 1]; l.attrs[y * w + x] = l.attrs[y * w + x - 1]; }
        l.chars[y * w + at] = l === this.doc.layers[0] ? ' ' : '';
        l.attrs[y * w + at] = DEFAULT_ATTR;
      }
    }));
  }

  deleteColumn(at = this.cursor.x): void {
    this.structural('Delete column', () => this.shiftCells((l, w, h) => {
      for (let y = 0; y < h; y++) {
        for (let x = at; x < w - 1; x++) { l.chars[y * w + x] = l.chars[y * w + x + 1]; l.attrs[y * w + x] = l.attrs[y * w + x + 1]; }
        l.chars[y * w + w - 1] = l === this.doc.layers[0] ? ' ' : '';
        l.attrs[y * w + w - 1] = DEFAULT_ATTR;
      }
    }));
  }

  resize(w: number, h: number): void {
    this.structural('Resize', () => this.doc.resize(w, h));
  }

  crop(r: Rect | null = this.selection): void {
    if (!r) return;
    this.structural('Crop', () => {
      const old = this.doc.clone();
      this.doc.resize(r.w, r.h);
      this.doc.layers.forEach((l, li) => {
        for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
          const i = (r.y + y) * old.width + r.x + x;
          l.chars[y * r.w + x] = old.layers[li].chars[i];
          l.attrs[y * r.w + x] = old.layers[li].attrs[i];
        }
      });
    });
    this.selection = null;
  }

  // ---- layers --------------------------------------------------------------------------------

  addLayer(): void {
    this.structural('Add layer', () => {
      this.doc.layers.splice(this.doc.active + 1, 0, blankLayer(`Layer ${this.doc.layers.length + 1}`, this.doc.width, this.doc.height, true));
      this.doc.active++;
    });
  }

  duplicateLayer(): void {
    this.structural('Duplicate layer', () => {
      const l = this.layer;
      const copy: Layer = { name: l.name + ' copy', visible: true, chars: [...l.chars], attrs: Uint16Array.from(l.attrs) };
      if (this.doc.active === 0) copy.chars = copy.chars.map((c) => c);
      this.doc.layers.splice(this.doc.active + 1, 0, copy);
      this.doc.active++;
    });
  }

  deleteLayer(): void {
    if (this.doc.layers.length < 2) return;
    this.structural('Delete layer', () => {
      this.doc.layers.splice(this.doc.active, 1);
      if (this.doc.active === 0) this.doc.layers[0].chars = this.doc.layers[0].chars.map((c) => (c === '' ? ' ' : c));
      this.doc.active = Math.max(0, this.doc.active - 1);
    });
  }

  moveLayer(dir: -1 | 1): void {
    const from = this.doc.active, to = from + dir;
    if (to < 0 || to >= this.doc.layers.length) return;
    this.structural('Move layer', () => {
      const ls = this.doc.layers;
      [ls[from], ls[to]] = [ls[to], ls[from]];
      // The bottom layer is opaque.
      ls[0].chars = ls[0].chars.map((c) => (c === '' ? ' ' : c));
      this.doc.active = to;
    });
  }

  mergeDown(): void {
    const i = this.doc.active;
    if (i === 0) return;
    this.structural('Merge down', () => {
      const top = this.doc.layers[i], below = this.doc.layers[i - 1];
      for (let n = 0; n < top.chars.length; n++) if (top.chars[n] !== '') { below.chars[n] = top.chars[n]; below.attrs[n] = top.attrs[n]; }
      this.doc.layers.splice(i, 1);
      this.doc.active = i - 1;
    });
  }

  setLayerVisible(i: number, visible: boolean): void {
    this.doc.layers[i].visible = visible;
    this.emit('doc');
  }

  renameLayer(i: number, name: string): void {
    this.doc.layers[i].name = name;
    this.emit('state');
  }

  selectLayer(i: number): void {
    this.doc.active = i;
    this.emit('state');
  }

  // ---- documents -----------------------------------------------------------------------------

  load(doc: ArtDocument, modified = false): void {
    if (this.op) this.end();
    this.doc = doc;
    this.cursor = { x: 0, y: 0 };
    this.selection = null;
    this.floating = null;
    this.clearHistory();
    this.modified = modified;
    if (!this.brightBg) this.bg &= 7;
    if (doc.ice) this.blink = false;
    this.emit('doc');
  }
}

/** Cells of an ellipse inscribed in r: every cell inside when filled, else the edge cells. */
export function ellipseCells(r: Rect, filled: boolean): number[][] {
  const cx = r.x + (r.w - 1) / 2, cy = r.y + (r.h - 1) / 2;
  const rx = r.w / 2, ry = r.h / 2;
  const inside = (x: number, y: number) => {
    const dx = (x - cx) / rx, dy = (y - cy) / ry;
    return dx * dx + dy * dy <= 1.0001;
  };
  const cells: number[][] = [];
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      if (!inside(x, y)) continue;
      if (filled || !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) cells.push([x, y]);
    }
  }
  return cells;
}

/** Cells on a line (Bresenham). */
export function lineCells(x0: number, y0: number, x1: number, y1: number): number[][] {
  const cells: number[][] = [];
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    cells.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return cells;
}

export function flipClip(c: Clip, axis: 'x' | 'y'): Clip {
  const out: Clip = { ...c, chars: [...c.chars], attrs: [...c.attrs] };
  for (let y = 0; y < c.h; y++) {
    for (let x = 0; x < c.w; x++) {
      const sx = axis === 'x' ? c.w - 1 - x : x;
      const sy = axis === 'y' ? c.h - 1 - y : y;
      const ch = c.chars[sy * c.w + sx];
      out.chars[y * c.w + x] = ch === '' ? '' : mirror(ch, axis);
      out.attrs[y * c.w + x] = c.attrs[sy * c.w + sx];
    }
  }
  return out;
}
