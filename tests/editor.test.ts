import { describe, expect, it } from 'vitest';
import { ArtDocument } from '../src/core/document';
import { getPixel } from '../src/core/halfblock';
import { Editor } from '../src/ui/editor';

const row = (e: Editor, y: number, w = 12) => Array.from({ length: w }, (_, x) => e.doc.cell(x, y)[0]).join('');

describe('editor', () => {
  it('draws double boxes with closed corners', () => {
    const e = new Editor(new ArtDocument(20, 6));
    e.stroke = 'double';
    e.begin('Rectangle');
    e.rect({ x: 1, y: 1, w: 5, h: 3 });
    e.end();
    expect([row(e, 1), row(e, 2), row(e, 3)].map((r) => r.slice(0, 7))).toEqual([' ╔═══╗ ', ' ║   ║ ', ' ╚═══╝ ']);
  });

  it('joins a brush stroke drawn in segments into a corner, and crosses a line', () => {
    const e = new Editor(new ArtDocument(20, 6));
    e.stroke = 'single';
    e.begin('Brush');
    e.beginStroke();
    e.brushTo(null, null, 1, 1);
    e.brushTo(1, 1, 3, 1);
    e.brushTo(3, 1, 4, 1);
    e.brushTo(4, 1, 4, 3);
    e.endStroke();
    e.end();
    e.begin('Line');
    e.line(2, 0, 2, 2);
    e.end();
    expect([row(e, 0), row(e, 1), row(e, 2), row(e, 3)].map((r) => r.slice(0, 6))).toEqual(['  │   ', ' ─┼─┐ ', '  │ │ ', '    │ ']);
  });

  it('undoes and redoes cell edits and structural edits', () => {
    const e = new Editor(new ArtDocument(10, 3));
    e.type('A');
    e.type('B');
    e.insertRow(0);
    expect(row(e, 1, 2)).toBe('AB');
    e.undo();
    expect(row(e, 0, 2)).toBe('AB');
    e.undo();
    expect(row(e, 0, 2)).toBe('A ');
    e.redo();
    e.redo();
    expect(row(e, 1, 2)).toBe('AB');
  });

  it('types in insert mode, flips with mirrored glyphs, moves a selection', () => {
    const e = new Editor(new ArtDocument(10, 3));
    for (const ch of '▌ab') e.type(ch);
    e.setCursor(0, 0);
    e.insert = true;
    e.type('>');
    expect(row(e, 0, 5)).toBe('>▌ab ');
    e.select({ x: 0, y: 0, w: 4, h: 1 });
    e.flip('x');
    expect(row(e, 0, 5)).toBe('ba▐< ');
    e.lift();
    e.moveFloating(1, 1);
    e.stamp();
    expect(row(e, 0, 5)).toBe('     ');
    expect(row(e, 1, 5)).toBe(' ba▐<');
    e.undo();
    expect(row(e, 0, 5)).toBe('ba▐< ');
  });

  it('paints half blocks and fills half-block regions', () => {
    const e = new Editor(new ArtDocument(4, 2));
    e.begin('Half');
    e.halfPixel(0, 0, 12);
    e.end();
    expect(e.doc.cell(0, 0)).toEqual(['▀', 0x0c]);
    e.halfFill(1, 1, 9);
    const px = (x: number, y: number) => getPixel(...e.doc.cell(x, Math.floor(y / 2)), (y % 2) as 0 | 1);
    expect([0, 1, 2, 3].map((y) => [0, 1, 2, 3].map((x) => px(x, y)))).toEqual([[12, 9, 9, 9], [9, 9, 9, 9], [9, 9, 9, 9], [9, 9, 9, 9]]);
  });

  it('erases to transparent on upper layers and merges down', () => {
    const e = new Editor(new ArtDocument(4, 1));
    e.type('X');
    e.addLayer();
    e.setCursor(1, 0);
    e.type('Y');
    expect(row(e, 0, 3)).toBe('XY ');
    e.erase({ x: 0, y: 0, w: 4, h: 1 });
    expect(row(e, 0, 3)).toBe('X  ');
    e.undo();
    e.mergeDown();
    expect(e.doc.layers).toHaveLength(1);
    expect(row(e, 0, 3)).toBe('XY ');
  });
});
