import { describe, expect, it } from 'vitest';
import { ansiToCells, cellsToAnsi, cellsToText, looksLikeAnsi } from '../src/core/clipboard';
import { ArtDocument } from '../src/core/document';
import { getPixel } from '../src/core/halfblock';
import { DEFAULT_STROKES, Editor, ellipseCells } from '../src/ui/editor';
import { fitZoom, stepZoom } from '../src/ui/zoom';

const row = (e: Editor, y: number, w = e.doc.width) => Array.from({ length: w }, (_, x) => e.doc.cell(x, y)[0]).join('');

describe('zoom', () => {
  it('fits in whole device pixels', () => {
    // 1440x900 window with the side panel: about 980 x 680 for the canvas.
    expect(fitZoom(980, 680, 80, 25, 2)).toBe(1.5);
    expect(fitZoom(980, 680, 80, 25, 1)).toBe(1);
    // Side panel hidden.
    expect(fitZoom(1300, 680, 80, 25, 2)).toBe(1.5);
    expect(fitZoom(1300, 820, 80, 25, 2)).toBe(2);
    // Tall art fits one 25-row screen in height and scrolls.
    expect(fitZoom(1300, 820, 80, 500, 1)).toBe(2);
    // Never below 1x or above 8x.
    expect(fitZoom(300, 200, 80, 25, 2)).toBe(1);
    expect(fitZoom(20000, 20000, 80, 25, 1)).toBe(8);
  });

  it('steps by one device pixel', () => {
    expect(stepZoom(1, 1, 2)).toBe(1.5);
    expect(stepZoom(1.5, -1, 2)).toBe(1);
    expect(stepZoom(2, 1, 1)).toBe(3);
    expect(stepZoom(1, -1, 1)).toBe(1);
  });
});

describe('tool defaults', () => {
  it('draws a single-line box with the rectangle and the current character with the brush', () => {
    expect(DEFAULT_STROKES.rect).toBe('single');
    expect(DEFAULT_STROKES.brush).toBe('char');
    const e = new Editor(new ArtDocument(10, 4));
    e.tool = 'rect';
    e.begin('Rectangle');
    e.rect({ x: 0, y: 0, w: 3, h: 3 });
    e.end();
    expect(row(e, 0, 3)).toBe('┌─┐');
    e.type('x'); // typing sets the current character
    e.tool = 'brush';
    expect(e.stroke).toBe('char');
    e.begin('Brush');
    e.brushTo(null, null, 5, 3);
    e.end();
    expect(e.doc.cell(5, 3)[0]).toBe('x');
  });

  it('remembers the stroke per tool', () => {
    const e = new Editor(new ArtDocument(10, 4));
    e.tool = 'line';
    e.stroke = 'double';
    e.tool = 'rect';
    expect(e.stroke).toBe('single');
    e.tool = 'line';
    expect(e.stroke).toBe('double');
  });
});

describe('ellipse', () => {
  it('outlines and fills the box it fits in', () => {
    const outline = ellipseCells({ x: 0, y: 0, w: 7, h: 5 }, false).map(([x, y]) => `${x},${y}`);
    expect(outline).toContain('3,0');
    expect(outline).toContain('0,2');
    expect(outline).toContain('6,2');
    expect(outline).toContain('3,4');
    expect(outline).not.toContain('3,2');
    const filled = ellipseCells({ x: 0, y: 0, w: 7, h: 5 }, true);
    expect(filled.length).toBeGreaterThan(outline.length);
    expect(filled.map(([x, y]) => `${x},${y}`)).toContain('3,2');
    expect(ellipseCells({ x: 2, y: 2, w: 1, h: 1 }, false)).toEqual([[2, 2]]);
  });

  it('draws in characters and in half blocks', () => {
    const e = new Editor(new ArtDocument(9, 5));
    e.tool = 'ellipse';
    e.brushChar = 'o';
    e.begin('Ellipse');
    e.ellipse({ x: 0, y: 0, w: 9, h: 5 });
    e.end();
    expect(row(e, 0)).toBe('  ooooo  ');
    expect(row(e, 2)).toBe('o       o');
    e.stroke = 'half';
    e.begin('Ellipse');
    e.ellipse({ x: 0, y: 0, w: 9, h: 10 }, 12);
    e.end();
    expect(getPixel(...e.doc.cell(4, 0), 0)).toBe(12);
  });
});

describe('mirror drawing', () => {
  it('mirrors brush strokes and glyphs across the centre lines', () => {
    const e = new Editor(new ArtDocument(10, 4));
    e.mirrorX = true;
    e.mirrorY = true;
    e.brushChar = '▌';
    e.begin('Brush');
    e.brushTo(null, null, 1, 0);
    e.end();
    expect(row(e, 0)).toBe(' ▌      ▐ ');
    expect(row(e, 3)).toBe(' ▌      ▐ ');
  });

  it('mirrors half blocks, shade and fill', () => {
    const e = new Editor(new ArtDocument(6, 2));
    e.mirrorX = true;
    e.begin('Half');
    e.halfStroke(null, null, 0, 0, 14);
    e.end();
    expect(getPixel(...e.doc.cell(5, 0), 0)).toBe(14);
    e.begin('Shade');
    e.shadeAt(1, 1, true);
    e.end();
    expect(row(e, 1)).toBe(' ░  ░ ');
    e.brushChar = '#';
    e.floodFill(2, 0);
    expect(row(e, 0)).toBe('▀####▀');
    e.undo(); // one undo step for the fill and its mirror image
    expect(row(e, 0)).toBe('▀    ▀');
  });
});

describe('clipboard', () => {
  const cells = { w: 3, h: 2, chars: ['A', '▀', ' ', '', 'b', ' '], attrs: [0x0e, 0x1c, 0x07, 0x07, 0x9f, 0x07] };

  it('copies as ANSI and pastes it back with its colours', () => {
    const ansi = cellsToAnsi(cells, true, true);
    expect(ansi).toContain('\x1b[0;1;33mA');
    expect(looksLikeAnsi(ansi)).toBe(true);
    const back = ansiToCells(ansi, 80, true);
    expect(back.w).toBe(2);
    expect(back.chars).toEqual(['A', '▀', ' ', 'b']);
    expect(back.attrs).toEqual([0x0e, 0x1c, 0x07, 0x9f]);
    const utf = ansiToCells(cellsToAnsi(cells, false, false), 80, false);
    expect(utf.attrs).toEqual([0x0e, 0x1c, 0x07, 0x9f]);
  });

  it('copies as plain text', () => {
    expect(cellsToText(cells)).toBe('A▀\n b');
    expect(looksLikeAnsi('plain | text 12')).toBe(false);
    expect(looksLikeAnsi('|14yellow')).toBe(true);
  });

  it('reads pipe codes in pasted text', () => {
    const c = ansiToCells('|12red|17blue', 80, false);
    expect(c.chars.join('')).toBe('redblue');
    expect(c.attrs[0]).toBe(0x0c);
    expect(c.attrs[3]).toBe(0x1c);
  });
});

describe('reference image', () => {
  it('lives in project files, not in the art', () => {
    const doc = new ArtDocument(10, 2);
    doc.layers[0].chars[0] = 'x';
    const plain = doc.save();
    doc.reference = { src: 'data:image/png;base64,AAAA', name: 'ref.png', visible: true, opacity: 0.4, x: 1, y: 2, width: 10 };
    expect(doc.save()).toEqual(plain);
    expect(ArtDocument.fromJSON(JSON.parse(JSON.stringify(doc.toJSON()))).reference).toEqual(doc.reference);
  });
});
