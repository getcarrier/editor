/**
 * Zoom levels are whole device pixels per art pixel (steps of 1 / devicePixelRatio), so the VGA
 * font stays sharp: 1, 1.5, 2 ... on a 2x screen; 1, 2, 3 ... on a 1x screen.
 */
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;

const snap = (z: number, dpr: number) => Math.floor(z * dpr + 1e-6) / dpr;
const clamp = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

/**
 * The largest zoom at which the canvas fits the area: the full width, and the height of one
 * 25-row screen (taller art scrolls).
 */
export function fitZoom(availW: number, availH: number, cols: number, rows: number, dpr: number): number {
  const byW = availW / (cols * 8);
  const byH = availH / (Math.min(rows, 25) * 16);
  return clamp(snap(Math.min(byW, byH), Math.max(1, Math.round(dpr))));
}

/** The next zoom level up (dir 1) or down (dir -1). */
export function stepZoom(z: number, dir: 1 | -1, dpr: number): number {
  const d = Math.max(1, Math.round(dpr));
  const k = Math.round(z * d) + dir;
  return clamp(k / d);
}
