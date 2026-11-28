import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Attr } from '../src/core/attr';
import { glyphFor, mergeGlyph, mirror } from '../src/core/boxdraw';
import { CHARSETS } from '../src/core/charsets';
import { decode, encode, encodeCell, isFileSafe } from '../src/core/cp437';
import { ArtDocument } from '../src/core/document';
import { artCanvas, fileName, loadArt, parseFileName, saveArt } from '../src/core/formats';
import { cellFor, getPixel, imageToCells, setPixel } from '../src/core/halfblock';
import { render } from '../src/core/interpreter';
import { fieldAt, fillCanvas, findCodes, substitute } from '../src/core/mci';
import { pad, strip } from '../src/core/pipecodes';
import { buildPreview } from '../src/core/preview';
import { newSauce, readSauce, sauceToBytes, stripSauce } from '../src/core/sauce';
import { BUILD_SAUCE, TEMPLATES, templateDocument } from '../src/core/templates';
import { Term, profile } from '../src/core/term';
import { check } from '../src/core/validate';
import { extractViews } from '../src/core/views';
import { bytesOf, references, samples } from './helpers';

const stock = references().filter((r) => !r.name.startsWith('synthetic-'));

describe('templates', () => {
  it.each(stock.map((r) => [r.name, r.ref] as const))('%s is drawn byte for byte like tools/art/build.php', (name, ref) => {
    const [theme, screen] = name.split('-') as ['default' | 'amber', string];
    const t = TEMPLATES.find((t) => t.name === screen)!;
    const doc = templateDocument(t, theme, { ...BUILD_SAUCE, date: ref.sauce!.date as string });
    expect(Buffer.from(doc.save()).equals(Buffer.from(bytesOf(ref.bytes)))).toBe(true);
  });

  it('has a template for every screen the board uses', () => {
    const names = TEMPLATES.map((t) => t.name);
    for (const n of ['connect', 'matrix', 'login', 'newuser', 'logon', 'main', 'doors', 'doorbusy', 'logoff', 'areas', 'bulletins', 'lastcallers', 'mail', 'oneliners', 'settings', 'sysinfo', 'userlist', 'voting', 'whosonline']) expect(names).toContain(n);
  });

  it('places the views the board reads', () => {
    const views = (name: string) => [...extractViews(artCanvas(loadArt(templateDocument(TEMPLATES.find((t) => t.name === name)!, 'default').save(), 'ans'))).keys()];
    expect(views('login')).toEqual(['ET1', 'ET2']);
    expect(views('matrix')).toEqual(['VM1']);
    expect(views('oneliners')).toEqual(['TL1']);
  });

  it('draws every new template without check errors', () => {
    for (const t of TEMPLATES) {
      const report = check(templateDocument(t, 'amber'));
      expect(report.issues.filter((i) => i.level === 'error'), t.name).toEqual([]);
      expect(report.rows, t.name).toBeLessThanOrEqual(24);
    }
  });
});

describe('SAUCE', () => {
  it('round-trips every field including comments', () => {
    const sauce = newSauce({ title: 'Ãrt títle', author: 'Me', group: 'Grp', date: '19961231', fileSize: 1234, tinfo1: 132, tinfo2: 50, tinfo3: 7, tinfo4: 9, flags: 3, font: 'IBM VGA50', comments: ['one', 'two ✓'] });
    const art = new Uint8Array([0x41, 0x42]);
    const file = new Uint8Array([...art, ...sauceToBytes(sauce)]);
    const read = readSauce(file)!;
    expect(read).toEqual({ ...sauce, title: 'Art títle', comments: ['one', 'two √'] });
    expect([...stripSauce(file)]).toEqual([0x41, 0x42]);
  });

  it('writes today when the date is empty', () => {
    const bytes = sauceToBytes(newSauce());
    expect(/^\d{8}$/.test(String.fromCharCode(...bytes.subarray(83, 91)))).toBe(true);
  });

  it('ignores a record without the SAUCE00 id', () => {
    expect(readSauce(new Uint8Array(200))).toBeNull();
  });
});

describe('CP437', () => {
  it('maps every byte to a glyph and back', () => {
    for (let b = 0x20; b < 0x100; b++) {
      const ch = decode(new Uint8Array([b]), true);
      if (b === 0x7f) expect(ch).toBe('⌂');
      expect(encodeCell(ch)).toEqual([b]);
    }
  });

  it('keeps file control bytes out of saved art', () => {
    for (const ch of ['→', '←', '◘', '○', '◙', '♪']) {
      expect(isFileSafe(ch)).toBe(false);
      expect(encodeCell(ch)).not.toContain(0x1a);
    }
    expect(encode('→')).toEqual(new Uint8Array([0x1a])); // what Carrier's encode() does
    expect(encodeCell('•')).toEqual([0xf9]);
    expect(isFileSafe('☺')).toBe(true);
  });

  it('transliterates text with no CP437 form', () => {
    expect([...encode('“x” — ok')].map((b) => String.fromCharCode(b)).join('')).toBe('"x" - ok');
  });
});

describe('pipe codes', () => {
  it('pads like PipeCodes::pad', () => {
    expect(pad('abc', 'R', 6)).toBe('abc   ');
    expect(pad('abc', 'L', 6)).toBe('   abc');
    expect(pad('abc', 'C', 6)).toBe(' abc  ');
    expect(pad('abcdef', 'C', 3)).toBe('abc');
    expect(pad('日本', 'R', 3)).toBe('日'); // mb_strimwidth cuts, it does not pad
  });

  it('strips colour and control codes but keeps display codes and literal pipes', () => {
    expect(strip('|15Hi |UN|07 || |CL|[X10|$R20x')).toBe('Hi |UN | x');
  });

  it('reads pipe colours in art: |00-|15 fg, |16-|23 bg, |24-|31 bright bg, |32+ printed', () => {
    const c = render('|14|17A|28B|32C');
    expect([c.char(0, 0), c.attr(0, 0)]).toEqual(['A', 0x1e]);
    expect([c.char(1, 0), c.attr(1, 0)]).toEqual(['B', 0xce]);
    expect(c.text(0).slice(2, 6)).toBe('|32C');
  });

  it('substitutes display codes with padding in UTF-8 art', () => {
    const r = (c: string) => samples[c] ?? null;
    expect(substitute('|$R12%UN|x %ZZ %ET1 |BN', r)).toBe('Phosphor    |x %ZZ %ET1 The Neon Basement');
    expect(substitute('%RR', () => 'a|b')).toBe('a||b');
  });
});

describe('display codes in CP437 art', () => {
  it('decides inline, left and centred fields like Mci::place', () => {
    const c = render('%UN.... %UN. ..%BN.. %TL_');
    const found = findCodes(c);
    expect(found.map((f) => f.code)).toEqual(['UN', 'UN', 'BN', 'TL']);
    expect(fieldAt(c, found[0].x, 0)).toEqual({ start: 0, width: 7, align: 'left' });
    expect(fieldAt(c, found[1].x, 0).align).toBe('inline');
    expect(fieldAt(c, found[2].x, 0)).toEqual({ start: 13, width: 7, align: 'centre' });
    expect(fieldAt(c, found[3].x, 0).align).toBe('inline');
    fillCanvas(c, (code) => ({ UN: 'Ada', BN: 'Neon', TL: '9' })[code] ?? null);
    expect(c.text(0).trimEnd()).toBe('Ada     Ada. ' + ' Neon  ' + ' 9_');
  });
});

describe('views', () => {
  it('measure fill runs and take the focus colour from a repeated marker', () => {
    const c = render('\x1b[37m%ET1____\x1b[1;33;41m%ET1 %VM1░░▒');
    const v = extractViews(c);
    expect(v.get('ET1')).toMatchObject({ col: 1, row: 1, width: 12, fill: '_' });
    expect(v.get('ET1')!.focusAttr!.pack()).toBe(new Attr(14, 4).pack());
    expect(v.get('VM1')).toMatchObject({ col: 14, width: 6, fill: '░' });
    // _ fill is blanked; a ░ marker is blanked with ░ and its fill stays.
    expect(c.text(0).slice(0, 20)).toBe('            ' + ' ' + '░░░░░░▒');
  });
});

describe('file names', () => {
  it('reads variants and width tags', () => {
    expect(parseFileName('matrix2.c132.ans')).toEqual({ name: 'matrix', variant: '2', widthTag: 'c132', format: 'ans' });
    expect(parseFileName('main.c132x50.utf8ans')).toEqual({ name: 'main', variant: '', widthTag: 'c132x50', format: 'utf8ans' });
    expect(parseFileName('01-house-rules.pipe')).toEqual({ name: '01-house-rules', variant: '', widthTag: '', format: 'pipe' });
    expect(fileName({ name: 'matrix', variant: '3', widthTag: 'c132', format: 'ans' })).toBe('matrix3.c132.ans');
  });
});

describe('saving every format', () => {
  const doc = new ArtDocument(80, 25);
  const put = (x: number, y: number, ch: string, a: number) => {
    doc.layers[0].chars[y * 80 + x] = ch;
    doc.layers[0].attrs[y * 80 + x] = a;
  };
  for (let x = 0; x < 80; x++) put(x, 0, '▀', new Attr(x % 16, (x >> 4) % 16).pack());
  'Hello %UN'.split('').forEach((ch, i) => put(i + 2, 2, ch, 0x0e));
  put(0, 4, '█', 0x1f);

  it.each(['ans', 'asc', 'nfo', 'diz', 'utf8ans', 'pipe', 'txt'] as const)('%s keeps the picture', (format) => {
    doc.name = { ...doc.name, format };
    const back = ArtDocument.open(doc.save(), fileName(doc.name));
    expect(back.toCanvas().chars).toEqual(doc.toCanvas().chars);
    expect(back.toCanvas().attrs).toEqual(doc.toCanvas().attrs);
  });

  it('keeps blink without iCE colours and bright backgrounds with them', () => {
    const d = new ArtDocument(80, 2, undefined, false);
    d.layers[0].chars[0] = 'B';
    d.layers[0].attrs[0] = 0x117;
    const back = ArtDocument.open(d.save(), 'x.ans');
    expect(back.ice).toBe(false);
    expect(back.layers[0].attrs[0]).toBe(0x117);
    d.setIce(true);
    expect(d.layers[0].attrs[0]).toBe(0x97);
    expect(ArtDocument.open(d.save(), 'x.ans').layers[0].attrs[0]).toBe(0x97);
  });

  it('writes no SAUCE when there is none', () => {
    const d = new ArtDocument(80, 2, undefined, false, null);
    d.layers[0].chars[0] = 'x';
    expect(readSauce(d.save())).toBeNull();
    expect(new TextDecoder().decode(saveArt(d.toCanvas(), { format: 'txt', ice: false, sauce: null }))).toBe('x\n');
  });
});

describe('half blocks', () => {
  it('paint two pixels per cell', () => {
    let [ch, a] = setPixel(' ', 0x07, 0, 12, true);
    expect([ch, getPixel(ch, a, 0), getPixel(ch, a, 1)]).toEqual(['▀', 12, 0]);
    [ch, a] = setPixel(ch, a, 1, 12, true);
    expect([ch, getPixel(ch, a, 0), getPixel(ch, a, 1)]).toEqual(['█', 12, 12]);
    const [ice, iceAttr] = setPixel(ch, a, 1, 9, true);
    expect([getPixel(ice, iceAttr, 0), getPixel(ice, iceAttr, 1)]).toEqual([12, 9]);
    // Two bright colours need a bright background: without iCE the lower one goes dark.
    const [dos, dosAttr] = setPixel(ch, a, 1, 9, false);
    expect([getPixel(dos, dosAttr, 0), getPixel(dos, dosAttr, 1)]).toEqual([12, 1]);
  });

  it('avoid bright backgrounds without iCE colours', () => {
    expect(cellFor(1, 14, false)).toEqual(['▄', 0x1e]);
    expect(cellFor(14, 1, false)).toEqual(['▀', 0x1e]);
  });

  it('convert images to the VGA palette', () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 170, 255]);
    expect(imageToCells(rgba, 1, 2, true, false)).toEqual({ chars: ['▀'], attrs: [0x1f] });
  });
});

describe('box drawing', () => {
  it('joins lines into corners and crosses', () => {
    expect(mergeGlyph('─', [2], 1)).toBe('┬');
    expect(mergeGlyph('│', [1, 3], 1)).toBe('┼');
    expect(mergeGlyph('═', [0, 2], 1)).toBe('╪');
    expect(mergeGlyph(' ', [1], 2)).toBe('═');
    expect(glyphFor([1, 0, 2, 0])).toBe('║');
  });

  it('mirrors glyphs for flips', () => {
    expect(mirror('┌', 'x')).toBe('┐');
    expect(mirror('╔', 'y')).toBe('╚');
    expect(mirror('▀', 'y')).toBe('▄');
    expect(mirror('▌', 'x')).toBe('▐');
  });

  it('has F-key sets of ten', () => {
    expect(CHARSETS[0].join('')).toBe('░▒▓█▀▄▌▐■·');
    for (const set of CHARSETS) expect(set).toHaveLength(10);
  });
});

describe('check', () => {
  it('reports like art:info and flags problems', () => {
    const matrix = stock.find((r) => r.name === 'default-matrix')!;
    const report = check(ArtDocument.open(bytesOf(matrix.ref.bytes), 'matrix.ans'));
    expect(report.info).toContain('Rendered 23 rows at 80 columns.');
    expect(report.info).toContain('  VM1   col 29  row 12  width 4');
    expect(report.info[0]).toBe('Title ......... Matrix');
    expect(report.issues.filter((i) => i.level !== 'note')).toEqual([]);

    const bad = ArtDocument.open(new TextEncoder().encode('%ZZ |07x %ET1 %ET1 →'), 'login.utf8ans');
    bad.name = { ...bad.name, format: 'ans', widthTag: 'c132' };
    const messages = check(bad).issues.map((i) => i.message).join('\n');
    expect(messages).toContain('%ZZ is not a Carrier display code');
    expect(messages).toContain('needs both %ET1');
    expect(messages).toContain('cannot be stored in a CP437 file');
    expect(messages).toContain('asks for 132 columns');

    const utf = ArtDocument.open(new TextEncoder().encode('\x1b[104mx'), 'x.utf8ans');
    expect(utf.layers[0].attrs[0] >> 4).toBe(9); // SGR 104: bright blue
    expect(check(utf).issues.some((i) => i.message.includes('bright background'))).toBe(false);
    utf.name = { ...utf.name, format: 'ans' };
    expect(check(utf).issues.some((i) => i.message.includes('bright background'))).toBe(true);
  });
});

describe('preview', () => {
  it('draws the lightbar where %VM1 sits, in the theme focus colour', () => {
    const doc = templateDocument(TEMPLATES.find((t) => t.name === 'matrix')!, 'default');
    const p = buildPreview(doc, { mode: 'rgb', theme: 'default', cols: 80, screen: 'auto', values: samples, focus: 0 });
    const term = new Term(80, 25, profile('vga'));
    term.write(p.stream);
    const row = (y: number) => term.cells.slice(y * 80, y * 80 + 80).map((c) => c.ch).join('');
    expect(row(11).slice(28, 40)).toBe(' Log in     ');
    expect(term.cells[11 * 80 + 29].bg).toBe('#00aaaa'); // |15|19 focus: cyan background
    expect(row(12).slice(28, 50)).toBe(' Apply for an account ');
    expect(row(7)).toContain('Est. 1994. Still online.');
  });

  it('sends default-coloured cells without SGR, so the terminal default colours show', () => {
    const doc = ArtDocument.open(new TextEncoder().encode('plain\x1b[1;37mwhite'), 'x.ans');
    const p = buildPreview(doc, { mode: 'aixterm', theme: 'default', cols: 80, screen: 'none', values: {}, focus: 0 });
    const term = new Term(80, 25, profile('solarized'));
    term.write(p.stream);
    expect(term.cells[0].fg).toBe('#839496');
    expect(term.cells[5].fg).toBe('#fdf6e3');
  });

  it('keeps bright backgrounds only where the colour mode can send them', () => {
    const doc = ArtDocument.open(readFileSync(__dirname + '/fixtures/synthetic/ice.ans'), 'ice.ans');
    const bg = (mode: 'bold' | 'cterm' | 'rgb') => {
      const term = new Term(80, 25, profile('vga'));
      term.write(buildPreview(doc, { mode, theme: 'default', cols: 80, screen: 'none', values: {}, focus: 0 }).stream);
      return term.cells[0].bg;
    };
    expect(bg('bold')).toBe('#0000aa');
    expect(bg('cterm')).toBe('#5555ff');
    expect(bg('rgb')).toBe('#5555ff');
  });
});
