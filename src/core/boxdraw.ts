/**
 * Box-drawing glyphs as connections: up, right, down, left, each 0 (none), 1 (single) or 2 (double).
 * Drawing a line through a cell adds connections and picks the glyph that has them, so lines
 * join into corners, tees and crosses.
 */
export type Links = [number, number, number, number];

const GLYPHS: Record<string, Links> = {
  '─': [0, 1, 0, 1], '│': [1, 0, 1, 0], '┌': [0, 1, 1, 0], '┐': [0, 0, 1, 1], '└': [1, 1, 0, 0], '┘': [1, 0, 0, 1],
  '├': [1, 1, 1, 0], '┤': [1, 0, 1, 1], '┬': [0, 1, 1, 1], '┴': [1, 1, 0, 1], '┼': [1, 1, 1, 1],
  '═': [0, 2, 0, 2], '║': [2, 0, 2, 0], '╔': [0, 2, 2, 0], '╗': [0, 0, 2, 2], '╚': [2, 2, 0, 0], '╝': [2, 0, 0, 2],
  '╠': [2, 2, 2, 0], '╣': [2, 0, 2, 2], '╦': [0, 2, 2, 2], '╩': [2, 2, 0, 2], '╬': [2, 2, 2, 2],
  '╒': [0, 2, 1, 0], '╕': [0, 0, 1, 2], '╘': [1, 2, 0, 0], '╛': [1, 0, 0, 2], '╞': [1, 2, 1, 0], '╡': [1, 0, 1, 2],
  '╤': [0, 2, 1, 2], '╧': [1, 2, 0, 2], '╪': [1, 2, 1, 2],
  '╓': [0, 1, 2, 0], '╖': [0, 0, 2, 1], '╙': [2, 1, 0, 0], '╜': [2, 0, 0, 1], '╟': [2, 1, 2, 0], '╢': [2, 0, 2, 1],
  '╥': [0, 1, 2, 1], '╨': [2, 1, 0, 1], '╫': [2, 1, 2, 1],
};

const BY_LINKS = new Map<string, string>(Object.entries(GLYPHS).map(([g, l]) => [l.join(''), g]));

export function linksOf(ch: string): Links {
  return GLYPHS[ch] ? [...GLYPHS[ch]] as Links : [0, 0, 0, 0];
}

export const isBoxGlyph = (ch: string): boolean => ch in GLYPHS;

/** The glyph for a set of connections, normalising combinations CP437 lacks. */
export function glyphFor(links: Links): string {
  const [u, r, d, l] = links;
  // A lone stub is drawn as the full line through the cell.
  const v = Math.max(u, d);
  const h = Math.max(r, l);
  let key = links.join('');
  if (BY_LINKS.has(key)) return BY_LINKS.get(key)!;
  // Mixed weights on one axis do not exist: use the heavier weight for the whole axis.
  const norm: Links = [u && v, r && h, d && v, l && h];
  key = norm.join('');
  if (BY_LINKS.has(key)) return BY_LINKS.get(key)!;
  if (!u && !d) return h === 2 ? '═' : '─';
  if (!r && !l) return v === 2 ? '║' : '│';
  // Single and double crossing a corner: fall back to one weight.
  const w = Math.max(v, h);
  return BY_LINKS.get(norm.map((n) => (n ? w : 0)).join('')) ?? '┼';
}

/** Connections a straight segment adds to a cell, from the direction it leaves in. */
export function addLink(links: Links, dir: 0 | 1 | 2 | 3, weight: 1 | 2): Links {
  const next = [...links] as Links;
  next[dir] = weight;
  return next;
}

/** Glyph for a cell on a segment with neighbours in the given directions. */
export function mergeGlyph(existing: string, dirs: (0 | 1 | 2 | 3)[], weight: 1 | 2): string {
  let links = linksOf(existing);
  for (const d of dirs) links = addLink(links, d, weight);
  if (dirs.length === 1) {
    // An end of a line: also extend through the cell so a single stroke shows.
    const opposite = ((dirs[0] + 2) % 4) as 0 | 1 | 2 | 3;
    if (!isBoxGlyph(existing)) links = addLink(links, opposite, weight);
  }
  return glyphFor(links);
}

/** Mirror a glyph left-right or top-bottom (for flipping a selection). */
const MIRROR_X: Record<string, string> = { '▌': '▐', '▐': '▌', '◄': '►', '►': '◄', '«': '»', '»': '«', '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '/': '\\', '\\': '/', '←': '→', '→': '←', '⌐': '¬', '¬': '⌐' };
const MIRROR_Y: Record<string, string> = { '▀': '▄', '▄': '▀', '▲': '▼', '▼': '▲', '↑': '↓', '↓': '↑', '/': '\\', '\\': '/', '⌠': '⌡', '⌡': '⌠' };

export function mirror(ch: string, axis: 'x' | 'y'): string {
  if (isBoxGlyph(ch)) {
    const [u, r, d, l] = linksOf(ch);
    return glyphFor(axis === 'x' ? [u, l, d, r] : [d, r, u, l]);
  }
  return (axis === 'x' ? MIRROR_X : MIRROR_Y)[ch] ?? ch;
}
