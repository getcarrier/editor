/**
 * VGA glyphs as 1-bit 8x16 masks, cut from the Web437 IBM VGA 8x16 font (VileR, CC BY-SA 4.0),
 * then tinted per colour and cached. Cells are drawn by blitting, so the canvas stays pixel-exact.
 */
export const CELL_W = 8;
export const CELL_H = 16;
export const FONT_FAMILY = 'Web437 IBM VGA 8x16';

const masks = new Map<string, HTMLCanvasElement>();
const tinted = new Map<string, HTMLCanvasElement>();
let ascent = 12;

export async function loadFont(): Promise<void> {
  await document.fonts.load(`16px "${FONT_FAMILY}"`, '█');
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = `16px "${FONT_FAMILY}"`;
  const m = probe.measureText('█');
  if (m.fontBoundingBoxAscent && m.fontBoundingBoxDescent) {
    const total = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
    ascent = Math.round(m.fontBoundingBoxAscent * (CELL_H / total));
  }
}

function mask(ch: string): HTMLCanvasElement {
  let c = masks.get(ch);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = CELL_W;
  c.height = CELL_H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  if (ch !== ' ' && ch !== ' ' && ch !== '') {
    ctx.font = `16px "${FONT_FAMILY}", monospace`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    ctx.fillText(ch, 0, ascent);
    const data = ctx.getImageData(0, 0, CELL_W, CELL_H);
    for (let i = 3; i < data.data.length; i += 4) {
      const on = data.data[i] >= 128;
      data.data[i - 3] = data.data[i - 2] = data.data[i - 1] = 255;
      data.data[i] = on ? 255 : 0;
    }
    ctx.putImageData(data, 0, 0);
  }
  masks.set(ch, c);
  return c;
}

/** The glyph drawn in one colour, on a transparent ground. */
export function glyph(ch: string, color: string): HTMLCanvasElement {
  const key = color + ch;
  let c = tinted.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = CELL_W;
  c.height = CELL_H;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(mask(ch), 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, CELL_W, CELL_H);
  if (tinted.size > 20000) tinted.clear();
  tinted.set(key, c);
  return c;
}

/** Draw one cell at 1x into a 2D context. */
export function drawCell(ctx: CanvasRenderingContext2D, x: number, y: number, ch: string, fg: string, bg: string, showFg = true): void {
  ctx.fillStyle = bg;
  ctx.fillRect(x * CELL_W, y * CELL_H, CELL_W, CELL_H);
  if (showFg && ch !== ' ' && ch !== '' && ch !== ' ') ctx.drawImage(glyph(ch, fg), x * CELL_W, y * CELL_H);
}
