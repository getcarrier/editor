import { COLOR_NAMES, PALETTE_HEX, pack } from '../core/attr';
import { CHARSETS } from '../core/charsets';
import { DISPLAY_CODES, VIEW_INFO, VIEW_TYPES } from '../core/codes';
import { TABLE, isFileSafe } from '../core/cp437';
import { EXTENSIONS, FORMAT_LABELS, Format, fileName, isCp437 } from '../core/formats';
import { newSauce, today } from '../core/sauce';
import type { App } from './app';
import { clear, field, h, select } from './dom';

const rowsLabel = (n: number) => `${n} ${n === 1 ? 'row' : 'rows'} in use`;

const TABS: [string, string][] = [['file', 'File'], ['codes', 'Codes'], ['check', 'Check'], ['layers', 'Layers'], ['glyphs', 'Glyphs']];
const FONTS = ['IBM VGA', 'IBM VGA50', 'IBM EGA', 'IBM EGA43', 'IBM VGA 437', 'Amiga Topaz 1', 'Amiga Topaz 2', 'Amiga P0T-NOoDLE', 'Amiga MicroKnight'];

/** The side panel: file and SAUCE, display codes and views, checks, layers, glyphs. */
export class Sidebar {
  readonly el: HTMLElement;
  private tabs = new Map<string, HTMLButtonElement>();
  private body: HTMLElement;
  private tab: string;

  constructor(private app: App) {
    this.tab = TABS.some(([id]) => id === app.settings.tab) ? app.settings.tab : 'file';
    this.body = h('div.sidebar__body');
    this.el = h('aside.sidebar', { 'aria-label': 'Side panel' },
      h('div.sidebar__tabs', { role: 'tablist' }, ...TABS.map(([id, label]) => {
        const b = h('button.tab', { type: 'button', role: 'tab', onclick: () => this.show(id) }, label);
        this.tabs.set(id, b);
        return b;
      }), h('button.sidebar__close', { type: 'button', title: 'Hide the side panel (Alt+\\)', 'aria-label': 'Hide the side panel', onclick: () => app.toggleSidebar(false) }, 'Hide')),
      this.body,
    );
  }

  show(tab: string): void {
    this.tab = tab;
    this.app.settings.tab = tab;
    this.app.persist();
    this.refresh(true);
  }

  /** Redraw the panel. Panels with inputs redraw only on full refreshes so typing is not lost. */
  refresh(full: boolean): void {
    for (const [id, b] of this.tabs) {
      b.classList.toggle('active', id === this.tab);
      b.setAttribute('aria-selected', String(id === this.tab));
    }
    const editing = this.body.contains(document.activeElement) && document.activeElement !== this.body;
    if (!full && editing) return;
    if (!full && (this.tab === 'file' || this.tab === 'codes') && this.body.dataset.tab === this.tab) {
      this.updateLive();
      return;
    }
    clear(this.body);
    this.body.dataset.tab = this.tab;
    const render = { file: () => this.file(), codes: () => this.codes(), check: () => this.check(), layers: () => this.layers(), glyphs: () => this.glyphs() }[this.tab as 'file'];
    this.body.append(...render());
  }

  /** Rows the art uses, as Carrier reads the saved file. */
  private usedRows(): number {
    return this.app.report?.rows ?? this.app.editor.doc.usedHeight();
  }

  private updateLive(): void {
    const name = this.body.querySelector('[data-live="filename"]');
    if (name) name.textContent = fileName(this.app.editor.doc.name);
    const rows = this.body.querySelector('[data-live="rows"]');
    if (rows) rows.textContent = rowsLabel(this.usedRows());
  }

  // ---- File ----------------------------------------------------------------------------------

  private file(): HTMLElement[] {
    const app = this.app;
    const e = app.editor;
    const doc = e.doc;
    const n = doc.name;
    const setName = (patch: Partial<typeof n>) => {
      doc.name = { ...doc.name, ...patch };
      e.modified = true;
      e.emit('state');
      this.updateLive();
    };
    const input = (value: string, onchange: (v: string) => void, attrs: Record<string, string | number> = {}) =>
      h('input', { type: 'text', value, ...attrs, onchange: (ev: Event) => onchange((ev.target as HTMLInputElement).value) });

    const sauce = doc.sauce;
    const setSauce = (patch: Partial<NonNullable<typeof sauce>>) => {
      if (!doc.sauce) return;
      doc.sauce = { ...doc.sauce, ...patch };
      e.modified = true;
      e.emit('cells', { x: 0, y: 0, w: 0, h: 0 });
    };
    const used = this.usedRows();

    const sizeW = h('input', { type: 'number', min: 1, max: 1000, value: doc.width });
    const sizeH = h('input', { type: 'number', min: 1, max: 2000, value: doc.height });

    const sections: HTMLElement[] = [
      h('section.panel', {},
        h('h3.panel__title', {}, 'File'),
        h('div.filename', { 'data-live': 'filename', title: 'The file name Carrier finds this art by' }, fileName(n)),
        field('Art name', input(n.name, (v) => setName({ name: v.trim().replace(/[\\/]/g, '') || 'untitled' }), { list: 'art-names', spellcheck: 'false' }), 'The name modules ask for: matrix, main, login …'),
        h('datalist#art-names', {}, ...['connect', 'matrix', 'login', 'newuser', 'logon', 'main', 'doors', 'doorbusy', 'logoff', 'areas', 'bulletins', 'lastcallers', 'mail', 'oneliners', 'settings', 'sysinfo', 'userlist', 'voting', 'whosonline'].map((v) => h('option', { value: v }))),
        h('div.row', {},
          field('Variant', input(n.variant, (v) => setName({ variant: v.replace(/\D/g, '') }), { inputmode: 'numeric', placeholder: 'none', size: 4 }), 'A number: matrix1, matrix2 … are picked at random'),
          field('Width variant', select([['', 'Any width'], ['c132', '132 columns'], ['c132x50', '132 × 50'], ['c160', '160 columns']], n.widthTag, (v) => setName({ widthTag: v })), 'Used when the terminal is at least this wide'),
        ),
        field('Format', select(EXTENSIONS.map((x) => [x, `.${x} · ${FORMAT_LABELS[x]}`]), n.format, (v) => {
          setName({ format: v as Format });
          if (!e.brightBg) e.bg &= 7;
          e.emit('doc');
        })),
      ),
      h('section.panel', {},
        h('h3.panel__title', {}, 'Canvas'),
        h('div.row', {}, field('Width', sizeW), field('Height', sizeH),
          h('button.cr-btn.cr-btn--secondary.row__btn', { type: 'button', onclick: () => e.resize(parseInt(sizeW.value, 10) || doc.width, parseInt(sizeH.value, 10) || doc.height) }, 'Resize')),
        h('label.check', { title: 'Bright backgrounds instead of blinking text' }, h('input', { type: 'checkbox', checked: doc.ice, onchange: (ev: Event) => e.setIce((ev.target as HTMLInputElement).checked) }), 'iCE colours'),
        h('p.meta', { 'data-live': 'rows' }, rowsLabel(used)),
      ),
      h('section.panel', {},
        h('h3.panel__title', {}, 'SAUCE'),
        h('label.check', {}, h('input', {
          type: 'checkbox', checked: !!sauce, onchange: (ev: Event) => {
            doc.sauce = (ev.target as HTMLInputElement).checked ? newSauce({ date: today(), tinfo2: Math.max(1, this.usedRows()), flags: doc.ice ? 1 : 0 }) : null;
            e.modified = true;
            e.emit('doc');
          },
        }), 'Write a SAUCE record'),
        ...(sauce ? [
          field('Title', input(sauce.title, (v) => setSauce({ title: v }), { maxlength: 35 })),
          h('div.row', {},
            field('Author', input(sauce.author, (v) => setSauce({ author: v }), { maxlength: 20 })),
            field('Group', input(sauce.group, (v) => setSauce({ group: v }), { maxlength: 20 }))),
          h('div.row', {},
            field('Date', input(sauce.date, (v) => setSauce({ date: v.replace(/\D/g, '').slice(0, 8) }), { maxlength: 8, placeholder: 'YYYYMMDD', inputmode: 'numeric' })),
            field('Height', h('input', { type: 'number', min: 0, max: 65535, value: sauce.tinfo2, onchange: (ev: Event) => setSauce({ tinfo2: parseInt((ev.target as HTMLInputElement).value, 10) || 0 }) }), 'Rows recorded in SAUCE; art:info shows it'),
            h('button.cr-btn.cr-btn--ghost.row__btn', { type: 'button', title: 'Set the height to the rows in use', onclick: () => { setSauce({ tinfo2: this.usedRows() }); this.refresh(true); } }, 'Use rows in use')),
          field('Font', input(sauce.font, (v) => setSauce({ font: v.slice(0, 22) }), { list: 'sauce-fonts', maxlength: 22 })),
          h('datalist#sauce-fonts', {}, ...FONTS.map((f) => h('option', { value: f }))),
          field('Comments', h('textarea', {
            rows: 3, spellcheck: 'true',
            onchange: (ev: Event) => setSauce({ comments: (ev.target as HTMLTextAreaElement).value.split('\n').map((l) => l.slice(0, 64)).filter((l, i, a) => l !== '' || i < a.length - 1).slice(0, 255) }),
          }, sauce.comments.join('\n')), 'Up to 64 characters per line'),
          h('p.meta', {}, `Width ${doc.width} · data type ${sauce.dataType}/${sauce.fileType} · flags ${doc.ice ? 'iCE' : 'none'}`),
        ] : []),
      ),
    ];
    return sections;
  }

  // ---- Codes ---------------------------------------------------------------------------------

  private codes(): HTMLElement[] {
    const app = this.app;
    const e = app.editor;
    const s = app.settings;
    const cp437 = isCp437(e.doc.format);
    const insertCode = (code: string) => {
      const marker = '%' + code;
      if (!cp437) {
        app.insertText(s.codeStyle === 'inline' ? marker : `|$${s.codeStyle === 'centre' ? 'C' : 'R'}${String(s.codeWidth).padStart(2, '0')}${marker}`);
      } else if (s.codeStyle === 'inline') app.insertText(marker);
      else if (s.codeStyle === 'left') app.insertText(marker + '.'.repeat(Math.max(2, s.codeWidth - 3)));
      else {
        const rest = Math.max(4, s.codeWidth - 3);
        const left = Math.max(2, Math.floor(rest / 2));
        app.insertText('.'.repeat(left) + marker + '.'.repeat(Math.max(2, rest - left)));
      }
    };
    const filter = h('input', { type: 'search', placeholder: 'Filter', 'aria-label': 'Filter codes', oninput: () => {
      const q = filter.value.toLowerCase();
      for (const b of list.querySelectorAll<HTMLElement>('[data-code]')) b.hidden = !(b.dataset.code!.toLowerCase().includes(q) || b.textContent!.toLowerCase().includes(q));
    } });
    const groups = ['Caller', 'System', 'Connection', 'Board'] as const;
    const list = h('div.codes', {}, ...groups.map((g) => h('div.codes__group', {},
      h('h4.codes__title', {}, g === 'Board' ? 'Board (BoardCodes)' : g),
      ...DISPLAY_CODES.filter((c) => c.group === g).map((c) => h('button.code', { type: 'button', 'data-code': c.code, title: `Insert %${c.code} at the cursor`, onclick: () => insertCode(c.code) },
        h('span.code__id', {}, '%' + c.code), h('span.code__label', {}, c.label))),
    )));

    // Views.
    const v = { type: 'VM', number: 1, width: 24, fill: ' ', focus: false, ffg: 15, fbg: 1 };
    const fillSel = select([[' ', 'No fill (marker only)'], ['_', '_ placeholder'], ['.', '. placeholder'], ['░', '░ visible'], ['▒', '▒ visible'], ['·', '· visible']], v.fill, (x) => (v.fill = x));
    const typeSel = select(VIEW_TYPES.map((t) => [t.type, `${t.type} · ${t.label}`]), v.type, (x) => {
      v.type = x;
      const t = VIEW_TYPES.find((t) => t.type === x)!;
      widthIn.value = String(t.defaultWidth);
      v.width = t.defaultWidth;
      fillSel.value = v.fill = t.fill || ' ';
    });
    const numIn = h('input', { type: 'number', min: 1, max: 999, value: 1, onchange: () => (v.number = parseInt(numIn.value, 10) || 1) });
    const widthIn = h('input', { type: 'number', min: 4, max: 200, value: 24, onchange: () => (v.width = parseInt(widthIn.value, 10) || 4) });
    const colourSel = (val: number, set: (n: number) => void, max = 16) => select(COLOR_NAMES.slice(0, max).map((c, i) => [String(i), `${i} ${c}`]), String(val), (x) => set(parseInt(x, 10)));
    const insertView = () => {
      const marker = `%${v.type}${v.number}`;
      const fill = v.fill === ' ' ? '' : v.fill.repeat(Math.max(0, v.width - marker.length - (v.focus ? marker.length : 0)));
      const attrs: number[] = [];
      let text = marker;
      for (let i = 0; i < marker.length; i++) attrs.push(e.attr);
      if (v.focus) {
        text += marker;
        for (let i = 0; i < marker.length; i++) attrs.push(pack(v.ffg, v.fbg));
      }
      text += fill;
      for (let i = 0; i < fill.length; i++) attrs.push(e.attr);
      // A marker without fill is only as wide as the marker; pad the lightbar row with spaces in its colour.
      if (v.fill === ' ' && (v.type === 'VM' || v.type === 'ET')) {
        const pad = Math.max(0, v.width - text.length);
        text += ' '.repeat(pad);
        for (let i = 0; i < pad; i++) attrs.push(e.attr);
      }
      app.insertText(text, attrs);
    };

    const sampleRows = DISPLAY_CODES.map((c) => h('label.sample', {},
      h('span.sample__code', {}, '%' + c.code),
      h('input', { type: 'text', value: s.values[c.code] ?? c.sample, 'aria-label': `Sample value for %${c.code}`, onchange: (ev: Event) => { s.values[c.code] = (ev.target as HTMLInputElement).value; app.persist(); if (app.mode === 'preview') app.showPreview(); } })));

    return [
      h('section.panel', {},
        h('h3.panel__title', {}, 'Display codes'),
        h('div.row', {},
          field('Insert as', select(cp437 ? [['inline', 'Inline'], ['left', 'Fixed field'], ['centre', 'Centred field']] : [['inline', 'Inline'], ['left', 'Padded |$R'], ['centre', 'Centred |$C']], s.codeStyle, (x) => { s.codeStyle = x as typeof s.codeStyle; app.persist(); })),
          field('Width', h('input', { type: 'number', min: 4, max: 80, value: s.codeWidth, onchange: (ev: Event) => { s.codeWidth = parseInt((ev.target as HTMLInputElement).value, 10) || 20; app.persist(); } }))),
        filter,
        list,
      ),
      h('section.panel', {},
        h('h3.panel__title', {}, 'Views'),
        h('div.row', {}, field('Type', typeSel), field('Number', numIn)),
        h('div.row', {}, field('Width', widthIn), field('Fill', fillSel)),
        h('label.check', {}, h('input', { type: 'checkbox', onchange: (ev: Event) => (v.focus = (ev.target as HTMLInputElement).checked) }), 'Focus colour'),
        h('div.row', {}, field('Focus fg', colourSel(v.ffg, (n) => (v.ffg = n))), field('Focus bg', colourSel(v.fbg, (n) => (v.fbg = n), 8))),
        h('button.cr-btn.cr-btn--primary', { type: 'button', onclick: insertView }, 'Insert view'),
        h('ul.viewinfo', {}, ...Object.entries(VIEW_INFO).map(([id, text]) => h('li', {}, h('code', {}, '%' + id), ' ', text))),
      ),
      h('section.panel', {},
        h('h3.panel__title', {}, 'Preview values'),
        h('div.samples', {}, ...sampleRows),
      ),
    ];
  }

  // ---- Check ---------------------------------------------------------------------------------

  private check(): HTMLElement[] {
    const app = this.app;
    const r = app.report;
    if (!r) return [h('p.meta', {}, 'Checking …')];
    const order = { error: 0, warning: 1, note: 2 };
    const issues = [...r.issues].sort((a, b) => order[a.level] - order[b.level]);
    return [
      h('section.panel', {},
        h('h3.panel__title', {}, 'art:info'),
        h('pre.info', {}, r.info.join('\n')),
      ),
      h('section.panel', {},
        h('h3.panel__title', {}, issues.length ? `Problems (${issues.length})` : 'Problems'),
        issues.length === 0 ? h('p.meta', {}, 'None found.') : h('ul.issues', {}, ...issues.map((i) => h('li.issue', { class: `issue--${i.level}` },
          h('span.issue__level', {}, i.level === 'error' ? 'Error' : i.level === 'warning' ? 'Warning' : 'Note'),
          h('span.issue__text', {}, i.message),
          i.x !== undefined && i.y !== undefined ? h('button.cr-btn.cr-btn--ghost', { type: 'button', onclick: () => { app.editor.setCursor(i.x!, i.y!); app.view.reveal(i.x!, i.y!); app.view.el.focus(); } }, `Go to ${i.x + 1},${i.y + 1}`) : '',
        ))),
      ),
      h('section.panel', {},
        h('h3.panel__title', {}, `Display codes (${r.codes.length})`),
        r.codes.length ? h('ul.uses', {}, ...r.codes.map((c) => h('li', {},
          h('button.cr-btn.cr-btn--ghost', { type: 'button', onclick: () => { app.editor.setCursor(c.x, c.y); app.view.reveal(c.x, c.y); app.view.el.focus(); } }, `%${c.code}`),
          ` ${c.label || 'unknown'} · ${c.x + 1},${c.y + 1} · ${c.align === 'inline' ? 'inline' : c.align === 'text' ? 'in text' : `${c.align === 'left' ? 'field' : 'centred'} ${c.width}`}`))) : h('p.meta', {}, 'None.'),
      ),
    ];
  }

  // ---- Layers --------------------------------------------------------------------------------

  private layers(): HTMLElement[] {
    const e = this.app.editor;
    const ls = e.doc.layers;
    return [
      h('section.panel', {},
        h('h3.panel__title', { title: 'Saving flattens the visible layers; Save project with layers keeps them' }, 'Layers'),
        h('ol.layers', { reversed: true }, ...ls.map((_, i) => i).reverse().map((i) => {
          const l = ls[i];
          const name = h('input.layer__name', { type: 'text', value: l.name, 'aria-label': 'Layer name', onchange: (ev: Event) => e.renameLayer(i, (ev.target as HTMLInputElement).value || l.name), onfocus: () => e.selectLayer(i) });
          return h('li.layer', { class: i === e.doc.active ? 'active' : '', onclick: () => { e.selectLayer(i); this.refresh(true); } },
            h('input', { type: 'checkbox', checked: l.visible, 'aria-label': 'Visible', title: 'Visible', onclick: (ev: Event) => ev.stopPropagation(), onchange: (ev: Event) => e.setLayerVisible(i, (ev.target as HTMLInputElement).checked) }),
            name,
            i === 0 ? h('span.layer__tag', {}, 'base') : '');
        })),
        h('div.buttons', {},
          h('button.cr-btn.cr-btn--secondary', { type: 'button', onclick: () => e.addLayer() }, 'Add'),
          h('button.cr-btn.cr-btn--secondary', { type: 'button', onclick: () => e.duplicateLayer() }, 'Duplicate'),
          h('button.cr-btn.cr-btn--secondary', { type: 'button', disabled: e.doc.active === ls.length - 1, onclick: () => e.moveLayer(1) }, 'Up'),
          h('button.cr-btn.cr-btn--secondary', { type: 'button', disabled: e.doc.active === 0, onclick: () => e.moveLayer(-1) }, 'Down'),
          h('button.cr-btn.cr-btn--secondary', { type: 'button', disabled: e.doc.active === 0, onclick: () => e.mergeDown() }, 'Merge down'),
          h('button.cr-btn.cr-btn--secondary', { type: 'button', disabled: ls.length < 2, onclick: () => e.deleteLayer() }, 'Delete'),
        ),
      ),
      this.reference(),
    ];
  }

  /** A picture to trace over: shown over the art, kept in project files, never saved into the art. */
  private reference(): HTMLElement {
    const app = this.app;
    const e = app.editor;
    const ref = e.doc.reference;
    const update = (patch: Partial<NonNullable<typeof ref>>) => {
      if (!e.doc.reference) return;
      e.doc.reference = { ...e.doc.reference, ...patch };
      app.view.showReference();
      e.emit('cells', { x: 0, y: 0, w: 0, h: 0 });
    };
    const load = () => {
      const input = h('input', { type: 'file', accept: 'image/*' });
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            e.doc.reference = { src: String(reader.result), name: file.name, visible: true, opacity: 0.4, x: 0, y: 0, width: e.doc.width };
            app.view.showReference();
            e.emit('cells', { x: 0, y: 0, w: 0, h: 0 });
            this.refresh(true);
          };
          img.src = String(reader.result);
        };
        reader.readAsDataURL(file);
      });
      input.click();
    };
    const num = (label: string, value: number, min: number, max: number, step: number, set: (n: number) => void) =>
      field(label, h('input', { type: 'number', value, min, max, step, onchange: (ev: Event) => set(parseFloat((ev.target as HTMLInputElement).value) || 0) }));
    return h('section.panel', {},
      h('h3.panel__title', { title: 'A picture to trace over. Kept in project files, never in the art.' }, 'Reference image'),
      ...(ref ? [
        h('div.filename', {}, ref.name),
        h('label.check', {}, h('input', { type: 'checkbox', checked: ref.visible, onchange: (ev: Event) => update({ visible: (ev.target as HTMLInputElement).checked }) }), 'Show'),
        field('Opacity', h('input', { type: 'range', min: 0.05, max: 1, step: 0.05, value: ref.opacity, 'aria-label': 'Opacity', oninput: (ev: Event) => update({ opacity: parseFloat((ev.target as HTMLInputElement).value) }) })),
        h('div.row', {},
          num('Column', ref.x, -1000, 1000, 1, (n) => update({ x: n })),
          num('Row', ref.y, -2000, 2000, 1, (n) => update({ y: n })),
          num('Width', ref.width, 1, 2000, 1, (n) => update({ width: Math.max(1, n) }))),
        h('div.buttons', {},
          h('button.cr-btn.cr-btn--secondary', { type: 'button', onclick: load }, 'Replace'),
          h('button.cr-btn.cr-btn--secondary', { type: 'button', onclick: () => { e.doc.reference = null; app.view.showReference(); e.emit('cells', { x: 0, y: 0, w: 0, h: 0 }); this.refresh(true); } }, 'Remove')),
      ] : [h('div.buttons', {}, h('button.cr-btn.cr-btn--secondary', { type: 'button', onclick: load }, 'Load image'))]),
    );
  }

  // ---- Glyphs --------------------------------------------------------------------------------

  private glyphs(): HTMLElement[] {
    const app = this.app;
    const e = app.editor;
    const cp437 = isCp437(e.doc.format);
    const use = (ch: string) => {
      if (e.tool === 'type') app.insertText(ch);
      else { e.brushChar = ch; app.refresh(); }
    };
    const grid = h('div.glyphs', { role: 'grid', 'aria-label': 'Code page 437' }, ...TABLE.map((ch, byte) => {
      const unsafe = cp437 && !isFileSafe(ch) && byte !== 0;
      return h('button.glyph', {
        type: 'button', class: (e.brushChar === ch ? 'on ' : '') + (unsafe ? 'unsafe' : ''), disabled: unsafe || byte === 0,
        title: `${byte} · 0x${byte.toString(16).toUpperCase().padStart(2, '0')} · U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}${unsafe ? ' · cannot be stored in a CP437 file' : ''}`,
        onclick: () => use(ch),
      }, ch);
    }));
    return [
      h('section.panel', {}, h('h3.panel__title', {}, 'Code page 437'), grid),
      h('section.panel', {},
        h('h3.panel__title', {}, 'F-key sets'),
        h('div.sets', {}, ...CHARSETS.map((set, i) => h('button.set', { type: 'button', class: i === e.charset ? 'on' : '', title: `Set ${i + 1}`, onclick: () => { e.charset = i; app.persist(); app.refresh(true); } },
          h('span.set__n', {}, String(i + 1)), h('span.set__chars', {}, set.join(''))))),
      ),
      h('section.panel', {},
        h('h3.panel__title', {}, 'Colours'),
        h('div.palette16', {}, ...PALETTE_HEX.map((hex, i) => h('span.palette16__c', { style: `background:${hex}`, title: `${i} ${COLOR_NAMES[i]} · |${String(i).padStart(2, '0')}` }, String(i)))),
      ),
    ];
  }
}
