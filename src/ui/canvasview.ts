import { PALETTE_HEX, bgOf, blinkOf, fgOf } from '../core/attr';
import { MENU_OPTIONS } from '../core/codes';
import { strwidth } from '../core/pipecodes';
import type { TermCell } from '../core/term';
import type { CodeUse } from '../core/validate';
import type { View } from '../core/views';
import { CELL_H, CELL_W, drawCell } from '../render/glyphs';
import { Editor, Rect, normRect } from './editor';
import { MAX_ZOOM, MIN_ZOOM, fitZoom, stepZoom } from './zoom';

export interface Overlay {
  codes: CodeUse[];
  views: View[];
}

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The drawing surface: a 1x bitmap of the art scaled by whole steps (pixels stay square), and an
 * overlay at device resolution for the grid, cursor, selection and code highlights.
 */
export class CanvasView {
  readonly el: HTMLElement;
  private board: HTMLElement;
  private base: HTMLCanvasElement;
  private over: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private octx: CanvasRenderingContext2D;
  zoom = 2;
  grid = false;
  showCodes = true;
  overlay: Overlay = { codes: [], views: [] };
  /** When set, the view shows a caller's terminal instead of the document. */
  preview: { cells: TermCell[]; cols: number; rows: number } | null = null;
  hover: { x: number; y: number; half: number } | null = null;
  rubber: Rect | null = null;
  private blinkOn = true;
  private lastFloat: Rect | null = null;
  private refImg: HTMLImageElement;
  /** Active touch/pen pointers, for two-finger pan and pinch zoom. */
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: { dist: number; zoom: number; cx: number; cy: number; sl: number; st: number } | null = null;
  private pan: { x: number; y: number; sl: number; st: number } | null = null;
  /** Called when the user zooms by hand (fit turns off). */
  onManualZoom: () => void = () => {};
  private drag: { button: number; x: number; y: number; px: number; py: number; half: number; startX: number; startY: number; startHalf: number; moved: boolean; inSelection: boolean } | null = null;
  onHover: (x: number, y: number) => void = () => {};

  constructor(private editor: Editor) {
    this.el = document.createElement('div');
    this.el.className = 'stage';
    this.el.tabIndex = 0;
    this.el.setAttribute('aria-label', 'Canvas');
    this.board = document.createElement('div');
    this.board.className = 'board';
    this.base = document.createElement('canvas');
    this.base.className = 'art';
    this.over = document.createElement('canvas');
    this.over.className = 'overlay';
    this.refImg = document.createElement('img');
    this.refImg.className = 'reference';
    this.refImg.alt = '';
    this.refImg.draggable = false;
    this.board.append(this.base, this.refImg, this.over);
    this.el.append(this.board);
    this.ctx = this.base.getContext('2d')!;
    this.octx = this.over.getContext('2d')!;

    editor.on((c) => {
      if (this.preview) return;
      if (c.kind === 'doc') this.layout();
      else if (c.kind === 'cells' && c.rect) this.paint(c.rect);
      else if (c.kind === 'state') {
        const f = editor.floating;
        const now = f ? { x: f.x, y: f.y, w: f.w, h: f.h } : null;
        if (this.lastFloat) this.paint(this.lastFloat);
        if (now) this.paint(now);
        this.lastFloat = now;
        this.drawOverlay();
      }
    });

    this.over.addEventListener('pointerdown', (e) => this.down(e));
    this.over.addEventListener('pointermove', (e) => this.move(e));
    this.over.addEventListener('pointerup', (e) => this.up(e));
    this.over.addEventListener('pointercancel', (e) => this.up(e));
    this.over.addEventListener('pointerleave', () => { this.hover = null; this.drawOverlay(); });
    this.over.addEventListener('contextmenu', (e) => e.preventDefault());
    this.el.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      this.zoomBy(e.deltaY < 0 ? 1 : -1, e.clientX, e.clientY);
    }, { passive: false });
    // Middle button drags the view, anywhere on the stage.
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      this.pan = { x: e.clientX, y: e.clientY, sl: this.el.scrollLeft, st: this.el.scrollTop };
      this.el.setPointerCapture(e.pointerId);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!this.pan) return;
      this.el.scrollLeft = this.pan.sl - (e.clientX - this.pan.x);
      this.el.scrollTop = this.pan.st - (e.clientY - this.pan.y);
    });
    this.el.addEventListener('pointerup', () => (this.pan = null));
    setInterval(() => {
      this.blinkOn = !this.blinkOn;
      if (reduceMotion()) { this.blinkOn = true; return; }
      this.repaintBlink();
    }, 530);
  }

  get cols(): number { return this.preview ? this.preview.cols : this.editor.doc.width; }
  get rows(): number { return this.preview ? this.preview.rows : this.editor.doc.height; }

  private get dpr(): number {
    return window.devicePixelRatio || 1;
  }

  /** The largest whole-device-pixel zoom at which the canvas fits the stage. */
  fit(): void {
    const pad = 2 * parseFloat(getComputedStyle(this.el).paddingLeft || '24');
    this.setZoom(fitZoom(this.el.clientWidth - pad, this.el.clientHeight - pad, this.cols, this.rows, this.dpr));
  }

  setZoom(z: number): void {
    const d = Math.max(1, Math.round(this.dpr));
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(z * d) / d));
    this.layout(false);
  }

  /** Zoom one step, keeping the point under (cx, cy) in place. Turns fit off. */
  zoomBy(dir: 1 | -1, cx?: number, cy?: number): void {
    this.zoomTo(stepZoom(this.zoom, dir, this.dpr), cx, cy);
  }

  zoomTo(z: number, cx?: number, cy?: number): void {
    const r = this.board.getBoundingClientRect();
    const fx = cx === undefined ? 0.5 : (cx - r.left) / r.width;
    const fy = cy === undefined ? 0.5 : (cy - r.top) / r.height;
    const before = { x: r.left + fx * r.width, y: r.top + fy * r.height };
    this.setZoom(z);
    const after = this.board.getBoundingClientRect();
    this.el.scrollLeft += after.left + fx * after.width - before.x;
    this.el.scrollTop += after.top + fy * after.height - before.y;
    this.onManualZoom();
  }

  /** Place the reference picture (or hide it). */
  showReference(): void {
    const ref = this.preview ? null : this.editor.doc.reference;
    const img = this.refImg;
    if (!ref || !ref.visible) {
      img.hidden = true;
      return;
    }
    if (img.getAttribute('src') !== ref.src) img.src = ref.src;
    img.hidden = false;
    img.style.opacity = String(ref.opacity);
    img.style.left = `${ref.x * CELL_W * this.zoom}px`;
    img.style.top = `${ref.y * CELL_H * this.zoom}px`;
    img.style.width = `${ref.width * CELL_W * this.zoom}px`;
  }

  /** Size the canvases and repaint everything. */
  layout(repaint = true): void {
    const w = this.cols * CELL_W, h = this.rows * CELL_H;
    if (this.base.width !== w || this.base.height !== h) {
      this.base.width = w;
      this.base.height = h;
      repaint = true;
    }
    this.board.style.width = `${w * this.zoom}px`;
    this.board.style.height = `${h * this.zoom}px`;
    const dpr = window.devicePixelRatio || 1;
    this.over.width = Math.round(w * this.zoom * dpr);
    this.over.height = Math.round(h * this.zoom * dpr);
    if (repaint) this.paint({ x: 0, y: 0, w: this.cols, h: this.rows });
    this.showReference();
    this.drawOverlay();
  }

  paint(r: Rect): void {
    const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y);
    const x1 = Math.min(this.cols, r.x + r.w), y1 = Math.min(this.rows, r.y + r.h);
    if (this.preview) {
      const p = this.preview;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const c = p.cells[y * p.cols + x];
        drawCell(this.ctx, x, y, c.ch, c.fg, c.bg, !c.blink || this.blinkOn);
      }
      return;
    }
    const doc = this.editor.doc;
    const f = this.editor.floating;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        let [ch, a] = doc.cell(x, y);
        if (f && x >= f.x && y >= f.y && x < f.x + f.w && y < f.y + f.h) {
          const i = (y - f.y) * f.w + (x - f.x);
          if (f.chars[i] !== '') [ch, a] = [f.chars[i], f.attrs[i]];
        }
        const blink = !doc.ice && blinkOf(a);
        drawCell(this.ctx, x, y, ch, PALETTE_HEX[fgOf(a)], PALETTE_HEX[bgOf(a)], !blink || this.blinkOn);
      }
    }
  }

  private repaintBlink(): void {
    if (this.preview) {
      const p = this.preview;
      p.cells.forEach((c, i) => c.blink && this.paint({ x: i % p.cols, y: Math.floor(i / p.cols), w: 1, h: 1 }));
      return;
    }
    const doc = this.editor.doc;
    if (doc.ice) return;
    for (let y = 0; y < doc.height; y++) for (let x = 0; x < doc.width; x++) if (blinkOf(doc.cell(x, y)[1])) this.paint({ x, y, w: 1, h: 1 });
  }

  /** The 1x bitmap, for PNG export. */
  bitmap(): HTMLCanvasElement {
    return this.base;
  }

  // ---- overlay -------------------------------------------------------------------------------

  drawOverlay(): void {
    const dpr = window.devicePixelRatio || 1;
    const ctx = this.octx;
    const s = this.zoom * dpr;
    const cw = CELL_W * s, ch = CELL_H * s;
    ctx.clearRect(0, 0, this.over.width, this.over.height);

    if (this.grid) {
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 1; x < this.cols; x++) { const px = Math.round(x * cw) + 0.5; ctx.moveTo(px, 0); ctx.lineTo(px, this.over.height); }
      for (let y = 1; y < this.rows; y++) { const py = Math.round(y * ch) + 0.5; ctx.moveTo(0, py); ctx.lineTo(this.over.width, py); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      for (let x = 10; x < this.cols; x += 10) { const px = Math.round(x * cw) + 0.5; ctx.moveTo(px, 0); ctx.lineTo(px, this.over.height); }
      ctx.stroke();
    }

    // Bottom of a 25-row screen.
    if (this.rows > 25) {
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.strokeStyle = 'rgba(255,255,85,0.45)';
      ctx.beginPath();
      ctx.moveTo(0, Math.round(25 * ch) + 0.5);
      ctx.lineTo(this.over.width, Math.round(25 * ch) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (this.preview) return;
    const e = this.editor;

    if (this.showCodes) {
      for (const c of this.overlay.codes) {
        const colour = c.known ? '#55ffff' : '#ff5555';
        this.box(c.start, c.y, c.width, 1, colour, s);
        if (c.align === 'left' || c.align === 'centre') this.tag(c.start, c.y, c.align === 'left' ? `${c.code} ${c.width}` : `${c.code} ${c.width} centred`, colour, s);
      }
      for (const v of this.overlay.views) {
        const x = v.col - 1, y = v.row - 1;
        let w = v.width, h = 1;
        if (v.type === 'VM' || v.type === 'HM') {
          const opts = MENU_OPTIONS[e.doc.name.name.toLowerCase()] ?? MENU_OPTIONS.matrix;
          const width = Math.max(v.width, ...opts.map((o) => strwidth(o.label) + 2));
          if (v.type === 'VM') { w = width; h = opts.length; }
          else w = opts.reduce((n, o) => n + strwidth(o.label) + 3, -1);
          this.box(x, y, w, h, 'rgba(255,255,85,0.5)', s, true);
        }
        if (v.type === 'TL') this.box(x, y, 50, 4, 'rgba(255,255,85,0.5)', s, true);
        this.box(x, y, v.width, 1, '#ffff55', s);
        this.tag(x, y, `${v.id} ${v.width}`, '#ffff55', s);
      }
    }

    // Mirror lines for the tools that draw mirrored.
    if ((e.mirrorX || e.mirrorY) && ['brush', 'half', 'shade', 'fill'].includes(e.tool)) {
      ctx.setLineDash([6 * dpr, 4 * dpr]);
      ctx.strokeStyle = 'rgba(255,85,255,0.75)';
      ctx.lineWidth = Math.max(1, dpr);
      ctx.beginPath();
      if (e.mirrorX) { const px = Math.round((this.cols / 2) * cw) + 0.5; ctx.moveTo(px, 0); ctx.lineTo(px, this.over.height); }
      if (e.mirrorY) { const py = Math.round((this.rows / 2) * ch) + 0.5; ctx.moveTo(0, py); ctx.lineTo(this.over.width, py); }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const sel = e.selection;
    if (sel) this.ants(sel, s);
    if (e.floating) this.ants({ x: e.floating.x, y: e.floating.y, w: e.floating.w, h: e.floating.h }, s, true);
    if (this.rubber) this.ants(this.rubber, s);

    const signal = '#ffff55';
    if (e.tool === 'type' && !e.floating) {
      const { x, y } = e.cursor;
      ctx.fillStyle = signal;
      if (e.insert) ctx.fillRect(Math.round(x * cw), Math.round(y * ch), Math.max(2, Math.round(2 * s)), Math.round(ch));
      else ctx.fillRect(Math.round(x * cw), Math.round((y + 1) * ch - 2 * s), Math.round(cw), Math.max(2, Math.round(2 * s)));
    }
    if (this.hover && e.tool !== 'type') {
      ctx.strokeStyle = signal;
      ctx.lineWidth = Math.max(1, dpr);
      const hh = e.tool === 'half' ? ch / 2 : ch;
      const hy = e.tool === 'half' ? this.hover.half * hh : this.hover.y * ch;
      ctx.strokeRect(Math.round(this.hover.x * cw) + 0.5, Math.round(hy) + 0.5, Math.round(cw) - 1, Math.round(hh) - 1);
    }
  }

  private box(x: number, y: number, w: number, h: number, colour: string, s: number, dashed = false): void {
    const ctx = this.octx;
    const cw = CELL_W * s, ch = CELL_H * s;
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(1, Math.round(s / 2));
    if (dashed) ctx.setLineDash([3 * s, 2 * s]);
    ctx.strokeRect(Math.round(x * cw) + 0.5, Math.round(y * ch) + 0.5, Math.round(w * cw) - 1, Math.round(h * ch) - 1);
    ctx.setLineDash([]);
  }

  private tag(x: number, y: number, text: string, colour: string, s: number): void {
    if (this.zoom < 2) return;
    const ctx = this.octx;
    const dpr = window.devicePixelRatio || 1;
    ctx.font = `600 ${10 * dpr}px 'Inter Variable', Inter, ui-sans-serif, system-ui, sans-serif`;
    const tw = ctx.measureText(text).width + 6 * dpr;
    const th = 13 * dpr;
    const px = Math.round(x * CELL_W * s), py = Math.max(0, Math.round(y * CELL_H * s) - th);
    ctx.fillStyle = colour;
    ctx.fillRect(px, py, tw, th);
    ctx.fillStyle = '#000';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, px + 3 * dpr, py + th / 2 + dpr / 2);
  }

  private ants(r: Rect, s: number, solid = false): void {
    const ctx = this.octx;
    const cw = CELL_W * s, ch = CELL_H * s;
    const rect = [Math.round(r.x * cw) + 0.5, Math.round(r.y * ch) + 0.5, Math.round(r.w * cw) - 1, Math.round(r.h * ch) - 1] as const;
    ctx.lineWidth = Math.max(1, Math.round(s / 2));
    ctx.setLineDash([]);
    ctx.strokeStyle = '#000';
    ctx.strokeRect(...rect);
    ctx.setLineDash(solid ? [] : [4 * s, 4 * s]);
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(...rect);
    ctx.setLineDash([]);
  }

  // ---- pointer -------------------------------------------------------------------------------

  private cellAt(e: PointerEvent): { x: number; y: number; half: number } {
    const r = this.over.getBoundingClientRect();
    const px = (e.clientX - r.left) / this.zoom, py = (e.clientY - r.top) / this.zoom;
    const x = Math.max(0, Math.min(this.cols - 1, Math.floor(px / CELL_W)));
    const y = Math.max(0, Math.min(this.rows - 1, Math.floor(py / CELL_H)));
    const half = Math.max(0, Math.min(this.rows * 2 - 1, Math.floor(py / (CELL_H / 2))));
    return { x, y, half };
  }

  private inSelection(x: number, y: number): boolean {
    const s = this.editor.selection;
    return !!s && x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h;
  }

  private inFloating(x: number, y: number): boolean {
    const f = this.editor.floating;
    return !!f && x >= f.x && y >= f.y && x < f.x + f.w && y < f.y + f.h;
  }

  /** Two fingers on the canvas pan and pinch-zoom; one finger or a pen draws. */
  private touchDown(ev: PointerEvent): boolean {
    if (ev.pointerType !== 'touch') return false;
    this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (this.pointers.size === 2) {
      // The second finger turns a stroke that just started into a gesture.
      const e = this.editor;
      if (this.drag) {
        if (e.busy && !e.floating) { e.revertOp(); e.end(); }
        e.endStroke();
        this.drag = null;
      }
      const [a, b] = [...this.pointers.values()];
      this.gesture = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: this.zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, sl: this.el.scrollLeft, st: this.el.scrollTop };
      return true;
    }
    return this.pointers.size > 2 || this.gesture !== null;
  }

  private touchMove(ev: PointerEvent): boolean {
    if (ev.pointerType !== 'touch' || !this.pointers.has(ev.pointerId)) return false;
    this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const g = this.gesture;
    if (!g || this.pointers.size < 2) return g !== null;
    const [a, b] = [...this.pointers.values()];
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const target = g.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / g.dist);
    const d = Math.max(1, Math.round(this.dpr));
    const snapped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(target * d) / d));
    if (snapped !== this.zoom) this.zoomTo(snapped, cx, cy);
    this.el.scrollLeft -= cx - g.cx;
    this.el.scrollTop -= cy - g.cy;
    g.cx = cx;
    g.cy = cy;
    return true;
  }

  private touchUp(ev: PointerEvent): boolean {
    if (ev.pointerType !== 'touch') return false;
    this.pointers.delete(ev.pointerId);
    if (this.gesture) {
      if (this.pointers.size === 0) this.gesture = null;
      return true;
    }
    return false;
  }

  private down(ev: PointerEvent): void {
    if (this.preview) return;
    this.el.focus({ preventScroll: true });
    if (ev.button > 2 || ev.button === 1) return;
    if (this.touchDown(ev)) return;
    this.over.setPointerCapture(ev.pointerId);
    const { x, y, half } = this.cellAt(ev);
    const e = this.editor;
    const right = ev.button === 2;
    this.drag = { button: ev.button, x, y, px: x, py: y, half, startX: x, startY: y, startHalf: half, moved: false, inSelection: this.inSelection(x, y) };

    if (e.floating) {
      if (!this.inFloating(x, y)) { e.stamp(); this.drag = null; }
      return;
    }

    switch (e.tool) {
      case 'type':
      case 'select':
        if (this.drag.inSelection && e.tool === 'select') {
          // Dragging moves the selection (Alt drags a copy); a click without moving deselects.
        } else {
          e.select(null);
          if (e.tool === 'type') e.setCursor(x, y);
        }
        break;
      case 'brush':
        e.begin('Brush');
        e.beginStroke();
        e.brushTo(null, null, x, y, right);
        e.flush();
        break;
      case 'half':
        e.begin('Half blocks');
        e.halfStroke(null, null, x, half, right ? e.bg : e.fg);
        e.flush();
        break;
      case 'shade':
        e.begin('Shade');
        e.shadeAt(x, y, !right);
        e.flush();
        break;
      case 'line':
      case 'rect':
      case 'ellipse':
        e.begin(e.tool === 'line' ? 'Line' : e.tool === 'rect' ? 'Rectangle' : 'Ellipse');
        this.shape(x, y, half, right);
        break;
      case 'fill':
        if (e.stroke === 'half') e.halfFill(x, half, right ? e.bg : e.fg);
        else e.floodFill(x, y, e.fillMode, right);
        break;
      case 'pick':
        e.pickAt(x, y, ev.shiftKey ? 'char' : right ? 'bg' : 'both');
        break;
    }
  }

  private shape(x: number, y: number, half: number, right: boolean): void {
    const e = this.editor;
    const d = this.drag!;
    e.revertOp();
    if (e.stroke === 'half') {
      const colour = right ? e.bg : e.fg;
      if (e.tool === 'line') e.halfLine(d.startX, d.startHalf, x, half, colour);
      else if (e.tool === 'ellipse') e.ellipse(normRect(d.startX, d.startHalf, x, half), colour);
      else e.halfRect(normRect(d.startX, d.startHalf, x, half), colour, e.rectFilled);
    } else if (e.tool === 'line') e.line(d.startX, d.startY, x, y);
    else if (e.tool === 'ellipse') e.ellipse(normRect(d.startX, d.startY, x, y));
    else e.rect(normRect(d.startX, d.startY, x, y));
    e.flush();
  }

  private move(ev: PointerEvent): void {
    if (this.preview) return;
    if (this.touchMove(ev)) return;
    const { x, y, half } = this.cellAt(ev);
    if (!this.hover || this.hover.x !== x || this.hover.y !== y || this.hover.half !== half) {
      this.hover = { x, y, half };
      this.onHover(x, y);
      if (!this.drag) this.drawOverlay();
    }
    const d = this.drag;
    if (!d) return;
    if (x === d.x && y === d.y && half === d.half) return;
    const e = this.editor;
    const right = d.button === 2;
    d.moved = true;

    if (!e.floating && d.inSelection && e.tool === 'select' && e.selection) {
      if (ev.altKey) e.float(e.copy(), e.selection);
      else e.lift();
    }
    if (e.floating) {
      e.moveFloating(x - d.x, y - d.y);
    } else {
      switch (e.tool) {
        case 'type':
        case 'select':
          e.select(normRect(d.startX, d.startY, x, y));
          break;
        case 'brush':
          e.brushTo(d.x, d.y, x, y, right);
          e.flush();
          break;
        case 'half':
          e.halfStroke(d.x, d.half, x, half, right ? e.bg : e.fg);
          e.flush();
          break;
        case 'shade':
          if (x !== d.x || y !== d.y) { e.shadeAt(x, y, !right); e.flush(); }
          break;
        case 'line':
        case 'rect':
        case 'ellipse':
          this.shape(x, y, half, right);
          break;
        case 'pick':
          e.pickAt(x, y, ev.shiftKey ? 'char' : right ? 'bg' : 'both');
          break;
      }
    }
    d.x = x;
    d.y = y;
    d.half = half;
    this.drawOverlay();
  }

  private up(ev: PointerEvent): void {
    if (this.touchUp(ev)) return;
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (this.over.hasPointerCapture(ev.pointerId)) this.over.releasePointerCapture(ev.pointerId);
    const e = this.editor;
    e.endStroke();
    if (e.busy && !e.floating) e.end();
    if ((e.tool === 'select' || e.tool === 'type') && !d.moved && !e.floating) e.select(null);
    this.drawOverlay();
  }

  /** Scroll so the cell is visible. */
  reveal(x: number, y: number): void {
    const cw = CELL_W * this.zoom, ch = CELL_H * this.zoom;
    const left = x * cw, top = y * ch;
    const el = this.el;
    const pad = 2 * ch;
    if (left < el.scrollLeft) el.scrollLeft = left - pad;
    else if (left + cw > el.scrollLeft + el.clientWidth) el.scrollLeft = left + cw - el.clientWidth + pad;
    if (top < el.scrollTop) el.scrollTop = top - pad;
    else if (top + ch > el.scrollTop + el.clientHeight) el.scrollTop = top + ch - el.clientHeight + pad;
  }
}
