import { decode, encode } from './cp437';

/**
 * SAUCE 00 records, ported from Carrier\Art\Sauce.
 * Layout: [content][0x1A]["COMNT" + N*64 bytes][128-byte record].
 */
export const DATATYPE_CHARACTER = 1;
export const FILETYPE_ASCII = 0;
export const FILETYPE_ANSI = 1;
export const FLAG_ICE = 0x01;

export interface Sauce {
  title: string;
  author: string;
  group: string;
  date: string;
  fileSize: number;
  dataType: number;
  fileType: number;
  tinfo1: number;
  tinfo2: number;
  tinfo3: number;
  tinfo4: number;
  flags: number;
  font: string;
  comments: string[];
}

export function newSauce(fields: Partial<Sauce> = {}): Sauce {
  return {
    title: '', author: '', group: '', date: '', fileSize: 0,
    dataType: DATATYPE_CHARACTER, fileType: FILETYPE_ANSI,
    tinfo1: 80, tinfo2: 0, tinfo3: 0, tinfo4: 0, flags: 0, font: 'IBM VGA', comments: [],
    ...fields,
  };
}

const ascii = (bytes: Uint8Array): string => String.fromCharCode(...bytes);

const rtrim = (s: string, chars: string): string => {
  let end = s.length;
  while (end > 0 && chars.includes(s[end - 1])) end--;
  return s.slice(0, end);
};

export function readSauce(bytes: Uint8Array): Sauce | null {
  const length = bytes.length;
  if (length < 128 || ascii(bytes.subarray(length - 128, length - 121)) !== 'SAUCE00') return null;

  const record = bytes.subarray(length - 128);
  const view = new DataView(record.buffer, record.byteOffset, 128);
  const text = (offset: number, size: number): string => {
    const field = record.subarray(offset, offset + size);
    const nul = field.indexOf(0);
    return rtrim(decode(nul === -1 ? field : field.subarray(0, nul)), ' ');
  };

  const commentCount = record[104];
  const comments: string[] = [];
  if (commentCount > 0) {
    const start = length - 128 - 5 - commentCount * 64;
    if (start >= 0 && ascii(bytes.subarray(start, start + 5)) === 'COMNT') {
      for (let i = 0; i < commentCount; i++) {
        const line = bytes.subarray(start + 5 + i * 64, start + 5 + (i + 1) * 64);
        comments.push(rtrim(decode(line), ' \0'));
      }
    }
  }

  return {
    title: text(7, 35),
    author: text(42, 20),
    group: text(62, 20),
    date: text(82, 8),
    fileSize: view.getUint32(90, true),
    dataType: record[94],
    fileType: record[95],
    tinfo1: view.getUint16(96, true),
    tinfo2: view.getUint16(98, true),
    tinfo3: view.getUint16(100, true),
    tinfo4: view.getUint16(102, true),
    flags: record[105],
    font: rtrim(ascii(record.subarray(106, 128)), '\0 '),
    comments,
  };
}

/** The art itself: everything before the SAUCE block and the EOF marker. */
export function stripSauce(bytes: Uint8Array): Uint8Array {
  const sauce = readSauce(bytes);
  if (sauce) {
    const cut = bytes.length - 128 - (sauce.comments.length > 0 ? 5 + sauce.comments.length * 64 : 0);
    bytes = bytes.subarray(0, Math.max(0, cut));
  }
  const eof = bytes.indexOf(0x1a);
  return eof === -1 ? bytes : bytes.subarray(0, eof);
}

export function sauceWidth(s: Sauce | null): number {
  return s && s.dataType === DATATYPE_CHARACTER && s.tinfo1 > 0 ? s.tinfo1 : 80;
}

export function iceColors(s: Sauce | null): boolean {
  return !!s && (s.flags & FLAG_ICE) !== 0;
}

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

/** Serialize, including the EOF marker and comment block, for appending to art (Sauce::toBytes()). */
export function sauceToBytes(s: Sauce): Uint8Array {
  const out: number[] = [];
  const push = (...b: number[]) => out.push(...b);
  const field = (value: string, size: number) => {
    const b = [...encode(value)].slice(0, size);
    while (b.length < size) b.push(0x20);
    push(...b);
  };
  push(0x1a);
  if (s.comments.length > 0) {
    push(...[...'COMNT'].map((c) => c.charCodeAt(0)));
    for (const line of s.comments.slice(0, 255)) field(line, 64);
  }
  push(...[...'SAUCE00'].map((c) => c.charCodeAt(0)));
  field(s.title, 35);
  field(s.author, 20);
  field(s.group, 20);
  const date = (s.date || today()).slice(0, 8).padEnd(8, ' ');
  push(...[...date].map((c) => c.charCodeAt(0) & 0xff));
  const nums = new DataView(new ArrayBuffer(16));
  nums.setUint32(0, s.fileSize >>> 0, true);
  nums.setUint8(4, s.dataType & 0xff);
  nums.setUint8(5, s.fileType & 0xff);
  nums.setUint16(6, s.tinfo1 & 0xffff, true);
  nums.setUint16(8, s.tinfo2 & 0xffff, true);
  nums.setUint16(10, s.tinfo3 & 0xffff, true);
  nums.setUint16(12, s.tinfo4 & 0xffff, true);
  nums.setUint8(14, s.comments.length & 0xff);
  nums.setUint8(15, s.flags & 0xff);
  push(...new Uint8Array(nums.buffer));
  const font = [...s.font.slice(0, 22)].map((c) => c.charCodeAt(0) & 0xff);
  while (font.length < 22) font.push(0);
  push(...font);
  return Uint8Array.from(out);
}
