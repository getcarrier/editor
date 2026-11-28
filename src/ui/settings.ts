import type { ColorMode } from '../core/attr';
import { DISPLAY_CODES } from '../core/codes';
import { ArtDocument, DocumentJSON } from '../core/document';
import type { Screen } from '../core/preview';
import type { FillMode, Stroke, Tool } from './editor';

export interface Settings {
  theme: 'light' | 'dark';
  zoom: number;
  grid: boolean;
  showCodes: boolean;
  fg: number;
  bg: number;
  tool: Tool;
  stroke: Stroke;
  fillMode: FillMode;
  rectFilled: boolean;
  charset: number;
  tab: string;
  codeStyle: 'inline' | 'left' | 'centre';
  codeWidth: number;
  preview: { mode: ColorMode; terminal: string; theme: 'default' | 'amber'; cols: number; rows: number; screen: Screen; baud: number };
  values: Record<string, string>;
}

const KEY = 'carrier-editor/settings';
const DOC = 'carrier-editor/document';

export function defaults(): Settings {
  return {
    theme: window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
    zoom: 2,
    grid: false,
    showCodes: true,
    fg: 7,
    bg: 0,
    tool: 'type',
    stroke: 'char',
    fillMode: 'both',
    rectFilled: false,
    charset: 0,
    tab: 'file',
    codeStyle: 'inline',
    codeWidth: 20,
    preview: { mode: 'rgb', terminal: 'vga', theme: 'default', cols: 80, rows: 25, screen: 'auto', baud: 0 },
    values: Object.fromEntries(DISPLAY_CODES.map((c) => [c.code, c.sample])),
  };
}

export function loadSettings(): Settings {
  const d = defaults();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { ...d, ...s, preview: { ...d.preview, ...(s.preview ?? {}) }, values: { ...d.values, ...(s.values ?? {}) } };
  } catch {
    return d;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked: settings are not essential */
  }
}

export function loadAutosave(): { doc: ArtDocument; modified: boolean } | null {
  try {
    const raw = localStorage.getItem(DOC);
    if (!raw) return null;
    const j = JSON.parse(raw) as { doc: DocumentJSON; modified: boolean };
    return { doc: ArtDocument.fromJSON(j.doc), modified: j.modified };
  } catch {
    return null;
  }
}

/** Returns false when local storage refused the document (too large or blocked). */
export function autosave(doc: ArtDocument, modified: boolean): boolean {
  try {
    localStorage.setItem(DOC, JSON.stringify({ doc: doc.toJSON(), modified }));
    return true;
  } catch {
    return false;
  }
}
