import { Attr } from './attr';
import { Canvas } from './canvas';

/**
 * View markers (%TL1, %ET2, %VM1 ...), ported from Carrier\Art\ViewExtractor and View.
 * Coordinates are 1-based screen positions.
 */
export interface View {
  id: string;
  type: string;
  number: number;
  col: number;
  row: number;
  width: number;
  attr: Attr;
  focusAttr: Attr | null;
  fill: string;
  /** Every marker cell run that made up this view, 0-based, for highlighting. */
  markers: { x: number; y: number; length: number }[];
}

const FILL = '_.░▒·';
const MARKER = /%([A-Z]{2})([0-9]{1,3})/gu;

export function viewColor(view: View, focus = false): string {
  const a = focus ? (view.focusAttr ?? view.attr) : view.attr;
  return `|${String(a.fg).padStart(2, '0')}|${String(16 + (a.bg & 7)).padStart(2, '0')}`;
}

/** Find, record and blank view markers. Pass blank=false to leave the canvas untouched. */
export function extractViews(canvas: Canvas, offsetRow = 0, blank = true): Map<string, View> {
  const views = new Map<string, View>();
  const height = canvas.height();

  for (let y = 0; y < height; y++) {
    const text = canvas.text(y);
    if (!text.includes('%')) continue;

    for (const m of text.matchAll(MARKER)) {
      const x = [...text.slice(0, m.index)].length;
      const markerLength = [...m[0]].length;
      const id = m[1] + parseInt(m[2], 10);
      const attr = Attr.fromPacked(canvas.attr(x, y));
      const first = views.get(id);

      if (first) {
        views.set(id, { ...first, width: first.width + markerLength, focusAttr: attr, markers: [...first.markers, { x, y, length: markerLength }] });
        if (blank) blankCells(canvas, x, y, markerLength, first.fill, first.attr.pack());
        continue;
      }

      let fill = ' ';
      let width = markerLength;
      const next = canvas.char(x + markerLength, y);
      if (FILL.includes(next)) {
        fill = next;
        while (x + width < canvas.width && canvas.char(x + width, y) === fill) width++;
      }

      // Placeholder fill (_ .) is cleared with the marker; visual fill (░ ▒) stays.
      if (blank) blankCells(canvas, x, y, fill === '_' || fill === '.' ? width : markerLength, fill, attr.pack());
      views.set(id, {
        id, type: m[1], number: parseInt(m[2], 10), col: x + 1, row: y + 1 + offsetRow, width, attr,
        focusAttr: null, fill, markers: [{ x, y, length: markerLength }],
      });
    }
  }

  return views;
}

function blankCells(canvas: Canvas, x: number, y: number, length: number, fill: string, attr: number): void {
  for (let i = 0; i < length; i++) canvas.put(x + i, y, fill === '_' || fill === '.' ? ' ' : fill, attr);
}
