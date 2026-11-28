import { VGA, bgOf, fgOf, pack } from './attr';

/**
 * Half-block pixels: every cell is two pixels tall, drawn with ▀ ▄ █ and space, so art can be
 * painted at 80x50 in a 80x25 grid.
 */

/** Top and bottom pixel colours of a cell, or null when the cell is not made of half blocks. */
export function pixelsOf(ch: string, attr: number): [number, number] | null {
  const fg = fgOf(attr);
  const bg = bgOf(attr);
  switch (ch) {
    case '▀': return [fg, bg];
    case '▄': return [bg, fg];
    case '█': return [fg, fg];
    case ' ': case ' ': return [bg, bg];
    default: return null;
  }
}

/** Encode a pair of pixel colours as a cell. Bright backgrounds need iCE colours. */
export function cellFor(top: number, bottom: number, ice: boolean, keepBg = 0): [string, number] {
  const bgOk = (c: number) => ice || c < 8;
  if (top === bottom) {
    if (bgOk(top) && top === keepBg) return [' ', pack(7, top)];
    return ['█', pack(top, bgOk(keepBg) ? keepBg : 0)];
  }
  if (bgOk(bottom)) return ['▀', pack(top, bottom)];
  if (bgOk(top)) return ['▄', pack(bottom, top)];
  return ['▀', pack(top, bottom & 7)];
}

/** Set one half-block pixel in a cell. */
export function setPixel(ch: string, attr: number, half: 0 | 1, color: number, ice: boolean): [string, number] {
  const pixels = pixelsOf(ch, attr) ?? [bgOf(attr), bgOf(attr)];
  pixels[half] = color;
  return cellFor(pixels[0], pixels[1], ice, bgOf(attr));
}

/** Colour of one half-block pixel (cells that are not half blocks read as their background). */
export function getPixel(ch: string, attr: number, half: 0 | 1): number {
  return (pixelsOf(ch, attr) ?? [bgOf(attr), bgOf(attr)])[half];
}

/** Nearest VGA colour index for an RGB value (perceptual weights). */
export function nearestColor(r: number, g: number, b: number, colors = 16): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < colors; i++) {
    const [vr, vg, vb] = VGA[i];
    const dr = r - vr, dg = g - vg, db = b - vb;
    const rm = (r + vr) / 2;
    const dist = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/**
 * Convert RGBA pixels (width x height, height = 2 x rows) to half-block cells.
 * With dither, Floyd-Steinberg error diffusion is applied in the VGA palette.
 */
export function imageToCells(rgba: Uint8ClampedArray, width: number, height: number, ice: boolean, dither: boolean): { chars: string[]; attrs: number[] } {
  const px = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const a = rgba[i * 4 + 3] / 255;
    px[i * 3] = rgba[i * 4] * a;
    px[i * 3 + 1] = rgba[i * 4 + 1] * a;
    px[i * 3 + 2] = rgba[i * 4 + 2] * a;
  }
  const idx = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const [r, g, b] = [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]].map((v) => Math.max(0, Math.min(255, v)));
      const c = nearestColor(r, g, b);
      idx[i] = c;
      if (!dither) continue;
      const er = r - VGA[c][0], eg = g - VGA[c][1], eb = b - VGA[c][2];
      const spread = (dx: number, dy: number, f: number) => {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= width || ny >= height) return;
        const j = (ny * width + nx) * 3;
        px[j] += er * f;
        px[j + 1] += eg * f;
        px[j + 2] += eb * f;
      };
      spread(1, 0, 7 / 16);
      spread(-1, 1, 3 / 16);
      spread(0, 1, 5 / 16);
      spread(1, 1, 1 / 16);
    }
  }
  const rows = Math.floor(height / 2);
  const chars: string[] = [];
  const attrs: number[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < width; x++) {
      const [ch, a] = cellFor(idx[y * 2 * width + x], idx[(y * 2 + 1) * width + x], ice);
      chars.push(ch);
      attrs.push(a);
    }
  }
  return { chars, attrs };
}
