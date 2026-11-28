import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ColorMode } from '../src/core/attr';
import { ArtDocument } from '../src/core/document';
import { artCanvas, isCp437, loadArt, parseFileName } from '../src/core/formats';
import { fillCanvas, substitute } from '../src/core/mci';
import { html, lines } from '../src/core/renderer';
import { iceColors, sauceToBytes } from '../src/core/sauce';
import { extractViews } from '../src/core/views';
import { MAX_ROWS } from '../src/core/interpreter';
import { REFERENCE, board, bytesOf, dump, references, samples, viewDump, visible } from './helpers';

const resolve = (code: string): string | null => samples[code] ?? null;

/**
 * Every fixture is compared with Carrier's own rendering, recorded by tools/reference.php:
 * the stock art of both themes plus synthetic files for the edge cases.
 */
describe.each(references())('$name', ({ name, ref }) => {
  const bytes = bytesOf(ref.bytes);
  const format = parseFileName(ref.file).format;
  const file = loadArt(bytes, format);

  it('decodes the file to the same text', () => {
    expect(file.text).toBe(ref.text);
  });

  it('reads and writes SAUCE like Carrier', () => {
    if (!ref.sauce) {
      expect(file.sauce).toBeNull();
      return;
    }
    const { toBytes, ...fields } = ref.sauce;
    expect(file.sauce).toEqual(fields);
    expect(Buffer.from(sauceToBytes(file.sauce!)).toString('base64')).toBe(toBytes);
  });

  it('renders the same cell grid', () => {
    expect(dump(artCanvas(file))).toEqual(ref.raw);
  });

  it('finds the same views as art:info', () => {
    const canvas = artCanvas(file);
    const views = extractViews(canvas);
    expect(viewDump(views)).toEqual(ref.info.views);
    expect(dump(canvas)).toEqual(ref.info.canvas);
  });

  it('fills display codes and extracts views like ArtPresenter', () => {
    const canvas = isCp437(format) ? artCanvas(file) : artCanvas(file, substitute(file.text, resolve));
    if (isCp437(format)) fillCanvas(canvas, resolve);
    canvas.trim();
    expect(dump(canvas)).toEqual(ref.filled);
    const views = extractViews(canvas);
    expect(viewDump(views)).toEqual(ref.shown.views);
    expect(dump(canvas)).toEqual(ref.shown.canvas);
  });

  it('sends the same SGR in every colour mode', () => {
    const canvas = artCanvas(file);
    for (const mode of ['bold', 'cterm', 'aixterm', '256'] as ColorMode[]) expect(lines(canvas, 400, mode)).toEqual(ref.lines[mode]);
    expect(lines(canvas, 80, 'rgb')).toEqual(ref.lines.rgb);
  });

  it('exports the same HTML', () => {
    expect(html(artCanvas(file))).toBe(ref.html);
  });

  if (!name.startsWith('synthetic-')) {
    it('round-trips byte for byte through the editor (open, save)', () => {
      const doc = ArtDocument.open(bytes, ref.file);
      expect(Buffer.from(doc.save()).equals(Buffer.from(bytes))).toBe(true);
    });

    it('matches php carrier art:show --html', () => {
      const canvas = artCanvas(file);
      fillCanvas(canvas, (c) => board[c] ?? null);
      canvas.trim();
      const expected = readFileSync(join(REFERENCE, `${name}.html`), 'utf8');
      expect('<!doctype html><meta charset="utf-8"><style>body{background:#000}pre{font:16px/1 monospace}</style>' + html(canvas)).toBe(expected);
    });
  } else {
    it('keeps the picture through the editor (open, save, open)', () => {
      const doc = ArtDocument.open(bytes, ref.file);
      const saved = doc.save();
      const again = loadArt(saved, format);
      expect(iceColors(again.sauce)).toBe(iceColors(file.sauce));
      const before = artCanvas(file);
      before.trim();
      const after = artCanvas(again);
      after.trim();
      expect(visible(dump(after))).toEqual(visible(dump(before), { unsafe: isCp437(format), maxRows: MAX_ROWS }));
    });
  }
});
