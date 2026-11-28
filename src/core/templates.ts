import { pack } from './attr';
import { Canvas } from './canvas';
import { ArtDocument } from './document';
import { Sauce, newSauce, today } from './sauce';

/**
 * Templates for every screen the board draws, ported from Carrier's tools/art/build.php: the
 * same pixel font, palettes and layout, so the seven stock screens come out byte for byte.
 */

/** 5x6 pixel font; pairs of pixel rows become half-block characters. build.php's letters first. */
export const FONT: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#'],
  B: ['####.', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '####.', '#....', '#....', '#####'],
  G: ['.####', '#....', '#..##', '#...#', '#...#', '.####'],
  I: ['###', '.#.', '.#.', '.#.', '.#.', '###'],
  L: ['#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '.###.'],
  R: ['####.', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '##.##', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..'],
  ' ': ['..', '..', '..', '..', '..', '..'],
  // Added here, in the same style, so every board screen and custom lettering can be spelt.
  F: ['#####', '#....', '####.', '#....', '#....', '#....'],
  H: ['#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  J: ['....#', '....#', '....#', '....#', '#...#', '.###.'],
  K: ['#...#', '#..#.', '###..', '#..#.', '#...#', '#...#'],
  P: ['####.', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  V: ['#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  X: ['#...#', '.#.#.', '..#..', '..#..', '.#.#.', '#...#'],
  Z: ['#####', '...#.', '..#..', '.#...', '#....', '#####'],
  '0': ['.###.', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['.#.', '##.', '.#.', '.#.', '.#.', '###'],
  '2': ['.###.', '#...#', '...#.', '..#..', '.#...', '#####'],
  '3': ['####.', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['#...#', '#...#', '#####', '....#', '....#', '....#'],
  '5': ['#####', '#....', '####.', '....#', '....#', '####.'],
  '6': ['.###.', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '..#..', '..#..'],
  '8': ['.###.', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '.###.'],
  "'": ['#', '#', '.', '.', '.', '.'],
  '-': ['...', '...', '###', '...', '...', '...'],
  '.': ['.', '.', '.', '.', '.', '#'],
  '!': ['#', '#', '#', '#', '.', '#'],
  '?': ['.###.', '#...#', '...#.', '..#..', '.....', '..#..'],
  ':': ['.', '#', '.', '.', '#', '.'],
};

export type Role =
  | 'text' | 'dim' | 'hi' | 'accent' | 'accent2' | 'frame' | 'title' | 'logo1' | 'logo2' | 'logo3'
  | 'bar1' | 'bar2' | 'field' | 'fill' | 'menu' | 'tag' | 'warn';

export type Palette = Record<Role, [number, number]>;

export const PALETTES: Record<'default' | 'amber', Palette> = {
  default: {
    text: [7, 0], dim: [8, 0], hi: [15, 0], accent: [11, 0], accent2: [3, 0],
    frame: [3, 0], title: [15, 0], logo1: [15, 0], logo2: [11, 0], logo3: [3, 0],
    bar1: [3, 0], bar2: [1, 0], field: [15, 1], fill: [9, 1], menu: [7, 0],
    tag: [13, 0], warn: [14, 0],
  },
  amber: {
    text: [6, 0], dim: [8, 0], hi: [14, 0], accent: [14, 0], accent2: [6, 0],
    frame: [6, 0], title: [14, 0], logo1: [15, 0], logo2: [14, 0], logo3: [6, 0],
    bar1: [6, 0], bar2: [4, 0], field: [0, 6], fill: [8, 6], menu: [6, 0],
    tag: [12, 0], warn: [15, 0],
  },
};

const chars = (s: string): string[] => [...s];

export class Art {
  canvas: Canvas;

  constructor(public palette: Palette, public width = 80) {
    this.canvas = new Canvas(width);
  }

  attr(role: Role): number {
    const [fg, bg] = this.palette[role];
    return pack(fg, bg);
  }

  text(col: number, row: number, text: string, role: Role | number = 'text'): this {
    const attr = typeof role === 'number' ? role : this.attr(role);
    chars(text).forEach((ch, i) => this.canvas.put(col - 1 + i, row - 1, ch, attr));
    return this;
  }

  center(row: number, text: string, role: Role = 'text'): this {
    return this.text(Math.max(1, Math.floor((this.width - chars(text).length) / 2) + 1), row, text, role);
  }

  fill(col: number, row: number, width: number, char: string, role: Role): this {
    return this.text(col, row, char.repeat(width), role);
  }

  box(col: number, row: number, width: number, height: number, role: Role = 'frame', title = ''): this {
    this.text(col, row, '╔' + '═'.repeat(width - 2) + '╗', role);
    for (let y = 1; y < height - 1; y++) this.text(col, row + y, '║', role).text(col + width - 1, row + y, '║', role);
    this.text(col, row + height - 1, '╚' + '═'.repeat(width - 2) + '╝', role);
    if (title !== '') this.text(col + 2, row, `╡ ${title} ╞`, role).text(col + 4, row, title, 'title');
    return this;
  }

  static logoWidth(word: string): number {
    const glyphs = chars(word.toUpperCase()).map((c) => FONT[c] ?? FONT[' ']);
    return glyphs.reduce((w, g) => w + g[0].length + 1, 0) - 1;
  }

  /** Big half-block lettering with a top-to-bottom gradient (build.php's logo()). */
  logo(row: number, word: string, col?: number, roles: [Role | number, Role | number, Role | number] = ['logo1', 'logo2', 'logo3']): this {
    const glyphs = chars(word.toUpperCase()).map((c) => FONT[c] ?? FONT[' ']);
    const width = Art.logoWidth(word);
    let x = col ?? Math.max(1, Math.floor((this.width - width) / 2) + 1);
    for (const glyph of glyphs) {
      const w = glyph[0].length;
      for (let line = 0; line < 3; line++) {
        for (let i = 0; i < w; i++) {
          const top = glyph[line * 2][i] === '#';
          const bottom = glyph[line * 2 + 1][i] === '#';
          const char = top && bottom ? '█' : top ? '▀' : bottom ? '▄' : null;
          if (char !== null) this.text(x + i, row + line, char, roles[line]);
          else if (line === 2 && glyph[4][i] === '#') this.text(x + i, row + line, ' ', roles[2]);
        }
      }
      x += w + 1;
    }
    return this;
  }

  gradientBar(row: number, role1: Role = 'bar1', role2: Role = 'bar2'): this {
    const pattern = chars('░░▒▒▓▓██▓▓▒▒░░');
    for (let x = 1; x <= this.width; x++) this.text(x, row, pattern[(x - 1) % pattern.length], x % 20 < 10 ? role1 : role2);
    return this;
  }
}

export interface TemplateSauce {
  author?: string;
  group?: string;
  date?: string;
  comments?: string[];
}

export interface Template {
  name: string;
  title: string;
  /** Height recorded in SAUCE by build.php. */
  height: number;
  /** Stock art shipped by Carrier (the rest are drawn here in the same style). */
  stock: boolean;
  draw: (a: Art) => void;
}

const field = (code: string, width = 17): string => code + '.'.repeat(width - 3);

/** A module header: bars, lettering at the left, a status line. */
const header = (word: string, info: (a: Art) => void) => (a: Art) => {
  a.gradientBar(1).logo(2, word, 3).gradientBar(5, 'bar2', 'bar1');
  info(a);
};

export const TEMPLATES: Template[] = [
  {
    name: 'connect', title: 'Carrier connect', height: 14, stock: true,
    draw: (a) => {
      a.gradientBar(1).logo(3, 'CARRIER').gradientBar(7, 'bar2', 'bar1');
      a.center(9, 'bulletin board software for the modern internet', 'accent');
      a.center(11, 'telnet · ssh · rlogin · web', 'dim');
      a.text(1, 13, '.'.repeat(30) + '%VL' + '.'.repeat(47), 'dim');
    },
  },
  {
    name: 'matrix', title: 'Matrix', height: 23, stock: true,
    draw: (a) => {
      a.gradientBar(1).logo(3, 'NEON BASEMENT').gradientBar(7, 'bar2', 'bar1');
      a.text(1, 8, '.'.repeat(38) + '%BT' + '.'.repeat(39), 'tag');
      a.box(25, 10, 31, 8, 'frame', 'Welcome');
      a.text(29, 12, '%VM1', 'menu').text(33, 12, ' '.repeat(20), 'menu');
      a.text(4, 20, 'Node   ', 'dim').text(11, 20, '%ND', 'hi').text(15, 20, 'of', 'dim').text(18, 20, '%MN', 'hi');
      a.text(4, 21, 'Online ', 'dim').text(11, 21, '%AN', 'hi').text(15, 21, 'callers', 'dim');
      a.text(52, 20, 'Sysop  ', 'dim').text(59, 20, '%SN' + '.'.repeat(15), 'accent');
      a.text(52, 21, 'Uptime ', 'dim').text(59, 21, '%UP' + '.'.repeat(15), 'hi');
      a.center(23, 'New here? Choose Apply. Already a member? SSH in as your handle.', 'dim');
    },
  },
  {
    name: 'login', title: 'Login', height: 17, stock: true,
    draw: (a) => {
      a.gradientBar(1).logo(3, 'LOGIN').gradientBar(7, 'bar2', 'bar1');
      a.box(16, 9, 49, 9, 'frame', 'Identify yourself');
      a.text(20, 12, 'Handle', 'accent').text(29, 12, '%ET1', 'field').fill(33, 12, 26, '░', 'fill');
      a.text(20, 14, 'Password', 'accent').text(29, 14, '%ET2', 'field').fill(33, 14, 26, '░', 'fill');
      a.center(16, 'Type NEW as your handle to apply', 'dim');
    },
  },
  {
    name: 'newuser', title: 'New user', height: 12, stock: false,
    draw: (a) => {
      a.gradientBar(1).logo(3, 'NEW USER').gradientBar(7, 'bar2', 'bar1');
      a.center(9, 'Welcome to %BN', 'hi');
      a.center(11, 'Pick a handle and a password. Your handle is shown to other callers.', 'dim');
    },
  },
  {
    name: 'logon', title: 'Logon', height: 20, stock: true,
    draw: (a) => {
      a.gradientBar(1).logo(3, 'WELCOME').gradientBar(7, 'bar2', 'bar1');
      a.text(5, 9, 'Welcome back, ', 'text').text(19, 9, '%UN', 'hi').text(22, 9, '!', 'text').text(50, 9, 'Level  ', 'dim').text(57, 9, '%SD' + '.'.repeat(17), 'accent');
      a.box(4, 11, 74, 8, 'frame', 'Your call');
      a.text(7, 13, 'Call number   ', 'dim').text(21, 13, '%UC' + '.'.repeat(15), 'hi');
      a.text(7, 14, 'Last on       ', 'dim').text(21, 14, '%LD' + '.'.repeat(15), 'hi');
      a.text(7, 15, 'New mail      ', 'dim').text(21, 15, '%NM' + '.'.repeat(15), 'warn');
      a.text(7, 16, 'Minutes left  ', 'dim').text(21, 16, '%TL' + '.'.repeat(15), 'hi');
      a.text(42, 13, 'Terminal  ', 'dim').text(52, 13, '%TE' + '.'.repeat(21), 'hi');
      a.text(42, 14, 'Screen    ', 'dim').text(52, 14, '%SZ' + '.'.repeat(21), 'hi');
      a.text(42, 15, 'Charset   ', 'dim').text(52, 15, '%EN' + '.'.repeat(21), 'hi');
      a.text(42, 16, 'Via       ', 'dim').text(52, 16, '%PR' + '.'.repeat(21), 'hi');
      a.text(5, 20, 'Overheard: ', 'dim').text(16, 20, '%RR', 'tag');
    },
  },
  {
    name: 'main', title: 'Main menu', height: 23, stock: true,
    draw: (a) => {
      a.gradientBar(1).logo(2, 'MAIN MENU', 3).gradientBar(5, 'bar2', 'bar1');
      a.text(4, 7, '%VM1', 'menu').text(8, 7, ' '.repeat(24), 'menu');
      a.box(44, 7, 35, 15, 'frame', '%UN' + '.'.repeat(13));
      a.text(47, 9, 'Time left  ', 'dim').text(59, 9, field('%TL'), 'hi');
      a.text(47, 10, 'New mail   ', 'dim').text(59, 10, field('%NM'), 'warn');
      a.text(47, 11, 'Calls      ', 'dim').text(59, 11, field('%UC'), 'hi');
      a.text(47, 12, 'Posts      ', 'dim').text(59, 12, field('%PS'), 'hi');
      a.text(47, 14, 'Online now ', 'dim').text(59, 14, field('%AN'), 'hi');
      a.text(47, 15, 'Last caller', 'dim').text(59, 15, field('%LC'), 'accent');
      a.text(47, 16, 'Users      ', 'dim').text(59, 16, field('%TU'), 'hi');
      a.text(47, 17, 'Messages   ', 'dim').text(59, 17, field('%TM'), 'hi');
      a.text(47, 19, 'Node ', 'dim').text(52, 19, field('%ND', 5), 'hi').text(58, 19, 'Time ', 'dim').text(63, 19, field('%CT', 6), 'hi');
      a.text(44, 23, 'Arrows + Enter, or press a hotkey', 'dim');
    },
  },
  {
    name: 'doors', title: 'Doors', height: 21, stock: true,
    draw: (a) => {
      a.gradientBar(1).logo(3, 'DOORS').gradientBar(7, 'bar2', 'bar1');
      a.center(9, 'Games run inside the board. High scores are shared by every caller.', 'dim');
      a.box(20, 11, 41, 10, 'frame', 'Choose your poison');
      a.text(23, 13, '%VM1', 'menu').text(27, 13, ' '.repeat(32), 'menu');
    },
  },
  {
    name: 'doorbusy', title: 'Door busy', height: 14, stock: false,
    draw: (a) => {
      a.gradientBar(1).logo(3, 'BUSY').gradientBar(7, 'bar2', 'bar1');
      a.box(18, 9, 45, 6, 'frame', 'Door in use');
      a.center(11, 'Every seat at this door is taken.', 'hi');
      a.center(12, 'Try again in a few minutes.', 'text');
    },
  },
  {
    name: 'logoff', title: 'Logoff', height: 15, stock: true,
    draw: (a) => {
      a.gradientBar(1).logo(3, 'GOODBYE').gradientBar(7, 'bar2', 'bar1');
      a.center(10, 'Thanks for calling %BN, %UN.', 'hi');
      a.center(12, 'You were online %ON minutes. Call again soon!', 'text');
      a.center(15, 'NO CARRIER', 'dim');
    },
  },
  {
    name: 'areas', title: 'Message areas', height: 6, stock: false,
    draw: header('AREAS', (a) => a.text(50, 3, 'Area  ', 'dim').text(56, 3, field('%MA', 22), 'accent')),
  },
  {
    name: 'bulletins', title: 'Bulletins', height: 6, stock: false,
    draw: header('BULLETINS', (a) => a.text(66, 3, '%BN', 'dim')),
  },
  {
    name: 'lastcallers', title: 'Last callers', height: 6, stock: false,
    draw: header('LAST CALLERS', (a) => a.text(3, 6, 'Calls so far ', 'dim').text(16, 6, field('%TC', 10), 'hi')),
  },
  {
    name: 'mail', title: 'E-mail', height: 6, stock: false,
    draw: header('MAIL', (a) => a.text(50, 3, 'Unread  ', 'dim').text(58, 3, field('%NM', 8), 'warn')),
  },
  {
    name: 'oneliners', title: 'Oneliners', height: 7, stock: false,
    draw: header('ONELINERS', (a) => a.text(3, 7, '%TL1', 'text')),
  },
  {
    name: 'settings', title: 'Your settings', height: 6, stock: false,
    draw: header('SETTINGS', (a) => a.text(60, 3, field('%UN', 18), 'hi')),
  },
  {
    name: 'sysinfo', title: 'System information', height: 6, stock: false,
    draw: header('SYSTEM INFO', (a) => a.text(3, 6, '%BN', 'hi').text(40, 6, 'Up ', 'dim').text(43, 6, field('%UP', 10), 'hi')),
  },
  {
    name: 'userlist', title: 'User list', height: 6, stock: false,
    draw: header('USERS', (a) => a.text(50, 3, 'Members  ', 'dim').text(59, 3, field('%TU', 8), 'hi')),
  },
  {
    name: 'voting', title: 'Voting booth', height: 6, stock: false,
    draw: header('VOTING', (a) => a.text(50, 3, 'Your say on %BN', 'dim')),
  },
  {
    name: 'whosonline', title: "Who's online", height: 6, stock: false,
    draw: header("WHO'S ONLINE", (a) => a.text(3, 6, 'Online ', 'dim').text(10, 6, '%AN', 'hi').text(14, 6, 'of', 'dim').text(17, 6, '%MN', 'hi').text(21, 6, 'nodes', 'dim')),
  },
];

/** The SAUCE build.php writes. */
export const BUILD_SAUCE: TemplateSauce = { author: 'Carrier', group: 'Carrier BBS', comments: ['Generated by tools/art/build.php. Edit freely.'] };

export function drawTemplate(t: Template, theme: 'default' | 'amber', width = 80): Canvas {
  const art = new Art(PALETTES[theme], width);
  t.draw(art);
  return art.canvas;
}

export function templateDocument(t: Template, theme: 'default' | 'amber', meta: TemplateSauce = {}): ArtDocument {
  const canvas = drawTemplate(t, theme);
  const sauce: Sauce = newSauce({
    title: t.title,
    author: meta.author ?? '',
    group: meta.group ?? '',
    date: meta.date ?? today(),
    tinfo1: 80,
    tinfo2: t.height,
    flags: 1,
    font: 'IBM VGA',
    comments: meta.comments ?? [],
  });
  return ArtDocument.fromCanvas(canvas, { name: t.name, variant: '', widthTag: '', format: 'ans' }, true, sauce);
}
