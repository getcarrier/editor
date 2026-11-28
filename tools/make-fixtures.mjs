// Writes tests/fixtures/synthetic/*: small art files that exercise the edge cases of Carrier's
// interpreter, SAUCE reader, display codes and views. `php tools/reference.php` then records how
// Carrier itself renders them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'synthetic');
mkdirSync(dir, { recursive: true });

const E = '\x1b';
const bytes = (...parts) =>
  Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));
const utf8 = (s) => Buffer.from(s, 'utf8');

function sauce({ title = '', author = '', group = '', date = '20261128', size = 0, t1 = 80, t2 = 0, flags = 0, font = 'IBM VGA', comments = [] } = {}) {
  const field = (s, n) => Buffer.from(s.padEnd(n, ' ').slice(0, n), 'latin1');
  const parts = [Buffer.from([0x1a])];
  if (comments.length) {
    parts.push(Buffer.from('COMNT'));
    for (const c of comments) parts.push(field(c, 64));
  }
  const nums = Buffer.alloc(16);
  nums.writeUInt32LE(size, 0);
  nums[4] = 1;
  nums[5] = 1;
  nums.writeUInt16LE(t1, 6);
  nums.writeUInt16LE(t2, 8);
  nums[14] = comments.length;
  nums[15] = flags;
  parts.push(Buffer.from('SAUCE00'), field(title, 35), field(author, 20), field(group, 20), field(date, 8), nums, Buffer.from(font.padEnd(22, '\0')));
  return Buffer.concat(parts);
}

const files = {
  'cursor.ans': bytes(
    `${E}[2J${E}[1;33mHello${E}[0m ${E}[5;10HAt 10,5${E}[2A${E}[3Cup${E}[B${E}[2Ddown`,
    `${E}[20Gcol20${E}[7dline7${E}[s${E}[9;1Hsaved?${E}[uback`,
    `\r\n${E}[1;31;44mred on blue${E}[K${E}[0m\r\n`,
    `tab\tstop\tend\x08X\r\n`,
    `${E}[7mrev${E}[0m ${E}[38;5;12mfg12${E}[48;5;3mbg3${E}[0m ${E}[92mbright${E}[103mbg${E}[39;49m plain${E}[22m${E}[25m\r\n`,
    `|04red|17on blue|07|16 |32 literal |CLafter clear\r\n`,
    `${E}[?25l${E}[=7h${E}[?33hhidden${E}[1K!\r\n`,
    `${E}[3;31m${E}[2;37mdim${E}[0m${E}[6mfast${E}[0m\r\n`,
    `${E}(Bcharset${E}[0m\r\n`,
    '\x1a',
    'ignored after SUB',
  ),
  'ice.ans': (() => {
    const art = bytes(
      `${E}[0;5;44;1;33mbright bg${E}[0m `,
      `${E}[5mblink black${E}[0m\r\n`,
      'X'.repeat(80),
      '\r\nafter full row\r\n',
      'Y'.repeat(85),
      `\r\n${E}[0m`,
    );
    return Buffer.concat([art, sauce({ title: 'iCE test', author: 'Tester', group: 'Carrier', size: art.length, t2: 6, flags: 1 })]);
  })(),
  'noice.ans': bytes(`${E}[0;5;44;1;33mbright bg${E}[0m ${E}[5mblink${E}[0m\r\n`, 'Z'.repeat(80), `\r\nend${E}[0m`),
  'wide.c132.ans': (() => {
    const art = bytes('W'.repeat(132), 'next row\r\n', `${E}[1;130Hedge`);
    return Buffer.concat([art, sauce({ title: 'Wide', t1: 132, t2: 3 })]);
  })(),
  'codes.ans': (() => {
    const art = bytes(
      `${E}[0;36mHello %UN, welcome to ${E}[1;37m%BN${E}[0;36m!\r\n`,
      `${E}[0;37mField: ${E}[1;33m%UN..........${E}[0;37m| end\r\n`,
      `${E}[0;35m......%BT......${E}[0m\r\n`,
      `Prose ends with %UN. Next %ZZ unknown |SN pipe sigil %TL\r\n`,
      `Under %LO__________ then %UC_\r\n`,
      `${E}[0;1;37;44m%ET1${E}[0;34;44m____________${E}[0m\r\n`,
      `${E}[0;1;37;46m%ET2${E}[0;36m`, Buffer.alloc(10, 0xb0), `${E}[0m\r\n`,
      `   ${E}[0;37m%VM1${E}[1;37;41m%VM1${E}[0m      \r\n`,
      '%HM1   %TL1', Buffer.alloc(5, 0xfa), '  %ET10 %AB123 %CD1234\r\n',
      `Inline long: %RR tail of the row that will be pushed off the edge eventually yes\r\n`,
      `Short %ND| and %AN| and %MN|${E}[0m`,
    );
    return Buffer.concat([
      art,
      sauce({ title: 'Codes and views', author: 'Tester', group: 'Carrier BBS', size: art.length, t2: 11, flags: 1, comments: ['First comment line', 'Second line with \x81mlaut', ''] }),
    ]);
  })(),
  'deferred.utf8ans': utf8(
    `${E}[1;36m${'═'.repeat(80)}\r\n${E}[0mrow two ∞ 日本 wide${E}[K\r\n${E}[93;104m%UN${E}[0m and |$R12%BN| and %ET1____\r\n${'─'.repeat(82)}\r\n|11pipe |27ice bg|16 done\r\n`,
  ),
  'bulletin.pipe': utf8(
    'Title: Synthetic bulletin\n|CL|15  Heading|08\n  ────────────\n|07  Welcome |15|BN|07, %UN.\n|$R20%UN| and |$L20%SN| and |$C20%BT|\n  |[X10 literal move |PA pause |BE bell || pipes |PI\n|12red |28bright bg|16 |99 and |CR new line\n%ET1________ %VM1\n',
  ),
  'latin1.txt': bytes('Plain text with CP437 bytes: ', Buffer.from([0xc9, 0xcd, 0xbb, 0x20, 0xb0, 0xb1, 0xb2, 0xdb, 0x20, 0x81, 0x94]), '\r\n|10green|07 again\r\n'),
  'controls.ans': bytes(Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x0b, 0x0c, 0x0e, 0x0f, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1c, 0x1d, 0x1e, 0x1f, 0x7f, 0x00, 0xff, 0x20, 0x41]), '\r\n'),
  'comments.asc': (() => {
    const art = bytes('Plain ASCII art\r\n', Buffer.from([0xda, 0xc4, 0xbf]), '\r\n', Buffer.from([0xc0, 0xc4, 0xd9]), '\r\n');
    return Buffer.concat([art, sauce({ title: 'Caf\x82 r\x82sum\x82', author: 'Somebody with a long name', group: 'Group', date: '19940101', size: art.length, t2: 3, font: 'IBM VGA50', comments: ['one', 'two'] })]);
  })(),
  'plain.nfo': bytes('  RELEASE INFO\r\n  ', Buffer.from([0xdc, 0xdf, 0xdb]), '\r\n'),
  'tall.diz': bytes(`top${E}[2100;5Hbottom${E}[2200;1Hgone\r\n`),
};

for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
console.log(`wrote ${Object.keys(files).length} fixtures to ${dir}`);
