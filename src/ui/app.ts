import { COLOR_NAMES, COLOR_MODES, PALETTE_HEX, pack } from '../core/attr';
import { CHARSETS } from '../core/charsets';
import { ArtDocument, DocumentJSON } from '../core/document';
import { EXTENSIONS, fileName, isCp437 } from '../core/formats';
import { buildPreview, screenFor } from '../core/preview';
import { html as carrierHtml } from '../core/renderer';
import { PROFILES, Term, profile } from '../core/term';
import { Report, check } from '../core/validate';
import { ansiToCells, cellsToAnsi, cellsToText, looksLikeAnsi } from '../core/clipboard';
import fontUrl from '../assets/Web437_IBM_VGA_8x16.woff?url';
import markUrl from '../assets/carrier-mark-flat.svg?url';
import { CanvasView } from './canvasview';
import { h, clear, download, select, confirmDialog } from './dom';
import { Editor, TOOLS, Tool } from './editor';
import { Sidebar } from './panels';
import { aboutDialog, importImageDialog, letteringDialog, resizeDialog, shortcutsDialog, templatesDialog } from './dialogs';
import { Settings, autosave, loadAutosave, loadSettings, saveSettings } from './settings';

const BAUDS: [string, string][] = [['0', 'Full speed'], ['2400', '2400 bps'], ['9600', '9600 bps'], ['14400', '14400 bps'], ['28800', '28800 bps'], ['57600', '57600 bps']];

export class App {
  editor: Editor;
  view: CanvasView;
  settings: Settings;
  sidebar!: Sidebar;
  mode: 'edit' | 'preview' = 'edit';
  report: Report | null = null;
  focus = 0;
  private status!: HTMLElement;
  private context!: HTMLElement;
  private dock!: HTMLElement;
  private toolButtons = new Map<Tool, HTMLButtonElement>();
  private docName!: HTMLElement;
  private modeButtons!: { edit: HTMLButtonElement; preview: HTMLButtonElement };
  private menus: HTMLElement[] = [];
  private checkTimer = 0;
  private saveTimer = 0;
  private playTimer = 0;
  private hoverInfo = '';
  private storageWarning = false;
  private cutPending = false;
  private pasted = false;

  constructor(private root: HTMLElement) {
    this.settings = loadSettings();
    const saved = loadAutosave();
    this.editor = new Editor(saved?.doc ?? new ArtDocument());
    this.editor.modified = saved?.modified ?? false;
    const e = this.editor;
    e.fg = this.settings.fg;
    e.bg = this.settings.bg;
    e.tool = this.settings.tool;
    e.strokes = { ...this.settings.strokes };
    e.brushChar = this.settings.brushChar || e.brushChar;
    e.mirrorX = this.settings.mirrorX;
    e.mirrorY = this.settings.mirrorY;
    e.fillMode = this.settings.fillMode;
    e.rectFilled = this.settings.rectFilled;
    e.charset = Math.min(this.settings.charset, CHARSETS.length - 1);
    this.view = new CanvasView(e);
    this.view.zoom = this.settings.zoom;
    this.view.grid = this.settings.grid;
    this.view.showCodes = this.settings.showCodes;
    this.view.onHover = (x, y) => this.hovered(x, y);
    this.view.onManualZoom = () => { this.settings.fit = false; this.persist(); };
    this.applyTheme();
    this.build();

    e.on((c) => {
      if (c.kind !== 'state' || e.busy) this.scheduleCheck();
      this.scheduleSave();
      this.refresh(c.kind === 'doc');
    });
    window.addEventListener('keydown', (ev) => this.key(ev));
    document.addEventListener('copy', (ev) => this.clipboard(ev, 'copy'));
    document.addEventListener('cut', (ev) => this.clipboard(ev, 'cut'));
    document.addEventListener('paste', (ev) => this.paste(ev));
    window.addEventListener('dragover', (ev) => { ev.preventDefault(); document.body.classList.add('dropping'); });
    window.addEventListener('dragleave', (ev) => { if (!ev.relatedTarget) document.body.classList.remove('dropping'); });
    window.addEventListener('drop', (ev) => {
      ev.preventDefault();
      document.body.classList.remove('dropping');
      const file = ev.dataTransfer?.files[0];
      if (file) void this.openFile(file);
    });
    window.addEventListener('beforeunload', () => autosave(this.editor.doc, this.editor.modified));
    document.addEventListener('click', (ev) => { if (!(ev.target as HTMLElement).closest('.menu')) this.closeMenus(); });

    this.view.layout();
    this.applySidebar();
    if (this.settings.fit) this.view.fit();
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => this.relayout(), 80);
    });
    this.runCheck();
    this.refresh(true);
    this.view.el.focus();
  }

  /** After a new document arrives: fit it, check it, show it. */
  private loaded(): void {
    if (this.settings.fit) this.view.fit();
    this.persist();
    this.runCheck();
    if (this.mode === 'preview') this.showPreview();
  }

  // ---- layout --------------------------------------------------------------------------------

  private build(): void {
    const top = h('header.topbar', {},
      h('img.topbar__mark', { src: markUrl, alt: '', width: 24, height: 24 }),
      h('span.topbar__name', {}, 'Carrier art editor'),
      this.menubar(),
      (this.docName = h('span.topbar__doc', { title: 'File name Carrier looks up' })),
      h('div.segmented', { role: 'group', 'aria-label': 'Mode' },
        ...(() => {
          const edit = h('button', { type: 'button', title: 'Edit the art (Alt+P switches)', onclick: () => this.setMode('edit') }, 'Edit');
          const preview = h('button', { type: 'button', title: 'See it as a caller does (Alt+P switches)', onclick: () => this.setMode('preview') }, 'Preview');
          this.modeButtons = { edit, preview };
          return [edit, preview];
        })(),
      ),
      h('button.cr-btn.cr-btn--secondary.topbar__theme', { type: 'button', title: 'Light or dark interface', onclick: () => this.toggleTheme() }, this.settings.theme === 'dark' ? 'Light' : 'Dark'),
    );

    const tools = h('nav.tools', { 'aria-label': 'Tools' },
      ...TOOLS.map((t, i) => {
        const b = h('button.tool', { type: 'button', title: `${t.label} (Alt+${t.key} or Alt+${i + 1})`, onclick: () => this.setTool(t.id) }, t.label);
        this.toolButtons.set(t.id, b);
        return b;
      }),
    );

    this.context = h('div.contextbar');
    this.dock = h('div.dock');
    this.status = h('footer.statusbar', { 'aria-live': 'polite' });
    this.sidebar = new Sidebar(this);

    const center = h('main.center', {}, this.context, this.view.el, this.dock);
    const reopen = h('button.sidebar-open', { type: 'button', title: 'Show the side panel (Alt+\\)', 'aria-label': 'Show the side panel', onclick: () => this.toggleSidebar(true) }, 'Panel');
    clear(this.root).append(top, h('div.workspace', {}, tools, center, this.sidebar.el, reopen), this.status);
  }

  private menubar(): HTMLElement {
    type Item = [string, string, () => void] | '-';
    const e = () => this.editor;
    const menus: [string, Item[]][] = [
      ['File', [
        ['New', 'Alt+N', () => void this.newDocument()],
        ['New from template…', '', () => void this.fromTemplate()],
        ['Open…', 'Ctrl+O', () => this.pickFile()],
        '-',
        ['Save', 'Ctrl+S', () => this.save()],
        ['Save project with layers', '', () => this.saveProject()],
        '-',
        ['Export PNG', '', () => this.exportPng()],
        ['Export HTML', '', () => this.exportHtml()],
        ['Import image as half blocks…', '', () => void importImageDialog(this)],
      ]],
      ['Edit', [
        ['Undo', 'Ctrl+Z', () => e().undo()],
        ['Redo', 'Ctrl+Y', () => e().redo()],
        '-',
        ['Cut', 'Ctrl+X', () => e().cut()],
        ['Copy', 'Ctrl+C', () => e().copy()],
        ['Copy as ANSI text', 'Ctrl+Shift+C', () => void this.copyAs('ansi')],
        ['Copy as plain text', '', () => void this.copyAs('text')],
        ['Paste', 'Ctrl+V', () => void this.pasteFromClipboard()],
        '-',
        ['Select all', 'Ctrl+A', () => e().select({ x: 0, y: 0, w: e().doc.width, h: e().doc.height })],
        ['Fill selection', 'F', () => e().fillRect()],
        ['Colour selection', 'K', () => e().colourRect()],
        ['Erase selection', 'Delete', () => e().erase()],
        ['Flip horizontally', 'X', () => e().flip('x')],
        ['Flip vertically', 'Y', () => e().flip('y')],
        ['Crop to selection', '', () => e().crop()],
        '-',
        ['Insert row', 'Alt+Down', () => e().insertRow()],
        ['Delete row', 'Alt+Up', () => e().deleteRow()],
        ['Insert column', 'Alt+Right', () => e().insertColumn()],
        ['Delete column', 'Alt+Left', () => e().deleteColumn()],
      ]],
      ['Art', [
        ['Canvas size…', '', () => void resizeDialog(this)],
        ['iCE colours', '', () => e().setIce(!e().doc.ice)],
        ['Lettering…', '', () => void letteringDialog(this)],
        ['Pick colour under cursor', 'Alt+U', () => e().pickAt(e().cursor.x, e().cursor.y)],
        ['Check against Carrier', '', () => this.sidebar.show('check')],
      ]],
      ['View', [
        ['Zoom in', 'Ctrl+=', () => this.zoom(1)],
        ['Zoom out', 'Ctrl+-', () => this.zoom(-1)],
        ['Actual size', 'Ctrl+0', () => this.zoom(0)],
        ['Fit', 'Alt+0', () => this.fit()],
        ['Side panel', 'Alt+\\', () => this.toggleSidebar()],
        '-',
        ['Grid', 'Alt+G', () => this.toggleGrid()],
        ['Code highlights', 'Alt+C', () => this.toggleCodes()],
        ['Preview as a caller', 'Alt+P', () => this.setMode(this.mode === 'edit' ? 'preview' : 'edit')],
        ['Light or dark interface', '', () => this.toggleTheme()],
      ]],
      ['Help', [
        ['Keyboard shortcuts', 'Ctrl+/', () => void shortcutsDialog()],
        ['About and credits', '', () => void aboutDialog()],
      ]],
    ];
    return h('nav.menubar', { 'aria-label': 'Menu' },
      ...menus.map(([title, items]) => {
        const list = h('div.menu__list', { role: 'menu' },
          ...items.map((it) => it === '-' ? h('hr') : h('button.menu__item', { type: 'button', role: 'menuitem', onclick: () => { this.closeMenus(); it[2](); this.view.el.focus(); } }, h('span', {}, it[0]), h('kbd', {}, it[1]))));
        const menu = h('div.menu', {},
          h('button.menu__title', { type: 'button', 'aria-haspopup': 'menu', onclick: () => { const open = menu.classList.contains('open'); this.closeMenus(); if (!open) menu.classList.add('open'); }, onmouseenter: () => { if (this.menus.some((m) => m.classList.contains('open')) && !menu.classList.contains('open')) { this.closeMenus(); menu.classList.add('open'); } } }, title),
          list);
        this.menus.push(menu);
        return menu;
      }),
    );
  }

  private closeMenus(): void {
    for (const m of this.menus) m.classList.remove('open');
  }

  // ---- refresh -------------------------------------------------------------------------------

  refresh(full = false): void {
    const e = this.editor;
    for (const [id, b] of this.toolButtons) b.classList.toggle('active', id === e.tool);
    this.modeButtons.edit.classList.toggle('active', this.mode === 'edit');
    this.modeButtons.preview.classList.toggle('active', this.mode === 'preview');
    this.docName.textContent = fileName(e.doc.name) + (e.modified ? ' ·  not saved' : '');
    this.renderContext();
    this.renderDock();
    this.renderStatus();
    this.sidebar.refresh(full);
    document.title = `${fileName(e.doc.name)} · Carrier art editor`;
  }

  private renderContext(): void {
    const e = this.editor;
    const c = clear(this.context);
    if (this.mode === 'preview') {
      const p = this.settings.preview;
      const set = (k: keyof Settings['preview'], v: string | number) => { (p as Record<string, unknown>)[k] = v; this.persist(); this.showPreview(); };
      c.append(
        h('span.contextbar__label', {}, 'Preview'),
        select(COLOR_MODES.map((m) => [m.id, m.label]), p.mode, (v) => set('mode', v), { title: 'Colour mode Carrier sends in' }),
        select(PROFILES.map((t) => [t.id, t.label]), p.terminal, (v) => set('terminal', v), { title: "The caller's terminal palette" }),
        select([['default', 'Theme: default'], ['amber', 'Theme: amber']], p.theme, (v) => set('theme', v), { title: 'Theme colours for lightbars' }),
        select([['80', '80 columns'], ['132', '132 columns']], String(p.cols), (v) => set('cols', parseInt(v, 10)), { title: 'Terminal width' }),
        select([['24', '24 rows'], ['25', '25 rows'], ['50', '50 rows']], String(p.rows), (v) => set('rows', parseInt(v, 10)), { title: 'Terminal height' }),
        select([['auto', `Screen: ${screenFor(e.doc.name.name) === 'none' ? 'from name (none)' : 'from name (' + screenFor(e.doc.name.name) + ')'}`], ['none', 'Screen: art only'], ['matrix', 'Screen: matrix menu'], ['main', 'Screen: main menu'], ['doors', 'Screen: doors menu'], ['login', 'Screen: login'], ['oneliners', 'Screen: oneliners']], p.screen, (v) => set('screen', v), { title: 'Which board screen draws the views' }),
        select(BAUDS, String(p.baud), (v) => set('baud', parseInt(v, 10)), { title: 'Emulated line speed' }),
        h('button.cr-btn.cr-btn--secondary', { type: 'button', onclick: () => this.showPreview(), title: 'Draw again' }, 'Replay'),
      );
      return;
    }
    const stroke = (label: string, opts: [string, string][]) => select(opts, e.stroke, (v) => { e.stroke = v as typeof e.stroke; this.persist(); this.refresh(); }, { title: label });
    const filled = () => h('label.check', {}, h('input', { type: 'checkbox', checked: e.rectFilled, onchange: (ev: Event) => { e.rectFilled = (ev.target as HTMLInputElement).checked; this.persist(); } }), 'Filled');
    const mirror = () => h('span.mirror', { role: 'group', 'aria-label': 'Mirror' },
      h('span.mirror__label', {}, 'Mirror'),
      h('label.check', { title: 'Mirror across the vertical centre line' }, h('input', { type: 'checkbox', checked: e.mirrorX, onchange: (ev: Event) => { e.mirrorX = (ev.target as HTMLInputElement).checked; this.persist(); this.view.drawOverlay(); } }), 'Left–right'),
      h('label.check', { title: 'Mirror across the horizontal centre line' }, h('input', { type: 'checkbox', checked: e.mirrorY, onchange: (ev: Event) => { e.mirrorY = (ev.target as HTMLInputElement).checked; this.persist(); this.view.drawOverlay(); } }), 'Top–bottom'));
    const charBox = () => h('button.charbox', { type: 'button', title: 'Brush character: pick one in Glyphs, press an F-key, or Shift-click with the eyedropper', onclick: () => this.sidebar.show('glyphs') }, e.brushChar);
    c.append(h('span.contextbar__label', {}, TOOLS.find((t) => t.id === e.tool)!.label));
    switch (e.tool) {
      case 'type':
        c.append(
          h('button.cr-btn.cr-btn--secondary', { type: 'button', class: e.insert ? 'on' : '', onclick: () => { e.insert = !e.insert; this.refresh(); }, title: 'Insert or overwrite (Insert or Alt+I)' }, e.insert ? 'Insert' : 'Overwrite'),
          h('span.hint', {}, 'F1–F10 type the character set below'),
        );
        break;
      case 'select':
        c.append(h('span.hint', {}, e.selection ? 'Drag to move, Alt-drag to copy · F fill · K colour · E erase · X/Y flip · Esc' : 'Drag to select'));
        break;
      case 'brush':
        c.append(stroke('Brush', [['char', 'Character'], ['single', 'Single lines'], ['double', 'Double lines']]), charBox(), mirror(), h('span.hint', {}, 'Right button erases'));
        break;
      case 'half':
        c.append(mirror(), h('span.hint', {}, 'Left: foreground · right: background · two pixels per cell'));
        break;
      case 'shade':
        c.append(mirror(), h('span.hint', {}, `${'░▒▓█'} Left: denser · right: lighter`));
        break;
      case 'line':
        c.append(stroke('Line', [['char', 'Character'], ['half', 'Half blocks'], ['single', 'Single lines'], ['double', 'Double lines']]), e.stroke === 'char' ? charBox() : '');
        break;
      case 'rect':
        c.append(stroke('Rectangle', [['single', 'Single box'], ['double', 'Double box'], ['char', 'Character'], ['half', 'Half blocks']]), filled(), e.stroke === 'char' ? charBox() : '');
        break;
      case 'ellipse':
        c.append(stroke('Ellipse', [['char', 'Character'], ['half', 'Half blocks']]), filled(), e.stroke === 'char' ? charBox() : '', h('span.hint', {}, 'Drag the box it fits in'));
        break;
      case 'fill':
        c.append(
          select([['both', 'Character and colour'], ['colour', 'Colour only'], ['char', 'Character only']], e.fillMode, (v) => { e.fillMode = v as typeof e.fillMode; this.persist(); }, { title: 'What to fill' }),
          stroke('Fill', [['char', 'Cells'], ['half', 'Half-block pixels']]),
          charBox(),
          mirror(),
        );
        break;
      case 'pick':
        c.append(h('span.hint', {}, 'Left: colours · right: background · Shift: character'));
        break;
    }
  }

  private renderDock(): void {
    const e = this.editor;
    const d = clear(this.dock);
    const current = h('div.attr', { title: 'Current colours. Ctrl+Up/Down foreground, Ctrl+Left/Right background' },
      h('span.attr__sample', { style: `color:${PALETTE_HEX[e.fg]};background:${PALETTE_HEX[e.bg]}` }, e.blink && !e.doc.ice ? 'Bl' : 'Aa'),
    );
    const swatches = (which: 'fg' | 'bg') => h('div.swatches', { role: 'group', 'aria-label': which === 'fg' ? 'Foreground' : 'Background' },
      h('span.swatches__label', {}, which === 'fg' ? 'Fg' : 'Bg'),
      ...PALETTE_HEX.map((hex, i) => {
        const disabled = which === 'bg' && i >= 8 && !e.brightBg;
        const on = which === 'fg' ? e.fg === i : e.bg === i;
        return h('button.swatch', {
          type: 'button', style: `background:${hex}`, class: on ? 'on' : '', disabled,
          title: `${i} ${COLOR_NAMES[i]}${disabled ? ' (needs iCE colours)' : ''}`,
          'aria-label': `${which === 'fg' ? 'Foreground' : 'Background'} ${COLOR_NAMES[i]}`,
          onclick: () => { which === 'fg' ? e.setFg(i) : e.setBg(i); this.persist(); },
          oncontextmenu: (ev: Event) => { ev.preventDefault(); if (which === 'fg') { e.setBg(i); this.persist(); } },
        });
      }),
    );
    const blink = h('label.check', { title: e.doc.ice ? 'iCE colours are on: blink is read as a bright background' : 'Blinking text' },
      h('input', { type: 'checkbox', checked: e.blink && !e.doc.ice, disabled: e.doc.ice, onchange: (ev: Event) => { e.blink = (ev.target as HTMLInputElement).checked; this.refresh(); } }), 'Blink');
    const ice = h('label.check', { title: 'Bright backgrounds instead of blink (SAUCE flag)' },
      h('input', { type: 'checkbox', checked: e.doc.ice, onchange: (ev: Event) => e.setIce((ev.target as HTMLInputElement).checked) }), 'iCE colours');
    const fkeys = h('div.fkeys', { role: 'group', 'aria-label': 'Character set' },
      h('button.fkeys__nav', { type: 'button', title: 'Previous set (Alt+,)', 'aria-label': 'Previous set', onclick: () => this.charset(-1) }, '‹'),
      h('span.fkeys__set', { title: 'Character set' }, `Set ${e.charset + 1}`),
      ...CHARSETS[e.charset].map((ch, i) => h('button.fkey', { type: 'button', title: `F${i + 1}`, onclick: () => this.fkey(i) }, h('span.fkey__n', {}, `F${i + 1}`), h('span.fkey__ch', {}, ch))),
      h('button.fkeys__nav', { type: 'button', title: 'Next set (Alt+.)', 'aria-label': 'Next set', onclick: () => this.charset(1) }, '›'),
    );
    d.append(current, h('div.dock__colours', {}, swatches('fg'), swatches('bg')), h('div.dock__flags', {}, blink, ice), fkeys);
  }

  private renderStatus(): void {
    const e = this.editor;
    const s = clear(this.status);
    const item = (label: string, value: string, title?: string) => h('span.status__item', { title }, h('span.status__label', {}, label), value);
    const { x, y } = e.cursor;
    s.append(
      item('Col', String(x + 1)), item('Row', String(y + 1)),
      item('Fg', `${e.fg} ${COLOR_NAMES[e.fg]}`), item('Bg', `${e.bg} ${COLOR_NAMES[e.bg]}`),
      e.doc.ice ? item('', 'iCE') : e.blink ? item('', 'Blink') : '',
      item('', e.insert ? 'Insert' : 'Overwrite'),
      e.selection ? item('Selection', `${e.selection.w} × ${e.selection.h}`) : '',
      e.floating ? item('Floating', `${e.floating.w} × ${e.floating.h} · Enter places, Esc cancels`) : '',
      item('Size', `${e.doc.width} × ${e.doc.height}`),
      e.doc.layers.length > 1 ? item('Layer', e.layer.name) : '',
      item('Format', e.doc.format + (isCp437(e.doc.format) ? ' · CP437' : ' · UTF-8')),
      this.report ? item('Check', this.issueSummary(), 'Open the Check panel') : '',
      this.hoverInfo ? h('span.status__item.status__hover', {}, this.hoverInfo) : '',
      this.storageWarning ? h('span.status__item.status__warn', {}, 'Autosave failed: storage full') : '',
    );
  }

  private issueSummary(): string {
    const r = this.report!;
    const errors = r.issues.filter((i) => i.level === 'error').length;
    const warnings = r.issues.filter((i) => i.level === 'warning').length;
    if (!errors && !warnings) return 'No problems';
    return [errors ? `${errors} ${errors === 1 ? 'error' : 'errors'}` : '', warnings ? `${warnings} ${warnings === 1 ? 'warning' : 'warnings'}` : ''].filter(Boolean).join(', ');
  }

  private hovered(x: number, y: number): void {
    const code = this.report?.codes.find((c) => c.y === y && x >= c.start && x < c.start + c.width);
    const view = this.report?.views.find((v) => v.row - 1 === y && x >= v.col - 1 && x < v.col - 1 + v.width);
    const [ch, a] = this.editor.doc.cell(x, y);
    const cell = `${x + 1},${y + 1} "${ch}" ${a & 15}/${(a >> 4) & 15}`;
    this.hoverInfo = view ? `${cell} · ${view.id} at col ${view.col} row ${view.row}, width ${view.width}`
      : code ? `${cell} · %${code.code}${code.label ? ' ' + code.label : ' unknown code'} · ${code.align === 'inline' ? 'inline: the row shifts' : code.align === 'text' ? 'substituted into the text' : `${code.align === 'left' ? 'field' : 'centred field'} of ${code.width}`}`
      : cell;
    this.renderStatus();
  }

  // ---- state changes -------------------------------------------------------------------------

  persist(): void {
    const e = this.editor;
    Object.assign(this.settings, {
      fg: e.fg, bg: e.bg, tool: e.tool, strokes: { ...e.strokes }, brushChar: e.brushChar, mirrorX: e.mirrorX, mirrorY: e.mirrorY, fillMode: e.fillMode, rectFilled: e.rectFilled, charset: e.charset,
      zoom: this.view.zoom, grid: this.view.grid, showCodes: this.view.showCodes,
    });
    saveSettings(this.settings);
  }

  setTool(t: Tool): void {
    const e = this.editor;
    if (e.floating && t !== 'select') e.stamp();
    e.tool = t;
    if ((t === 'brush') && e.stroke === 'half') e.stroke = 'char';
    this.persist();
    this.refresh();
    this.view.drawOverlay();
  }

  setMode(m: 'edit' | 'preview'): void {
    if (m === this.mode) return;
    const e = this.editor;
    if (e.floating) e.stamp();
    this.mode = m;
    document.body.classList.toggle('previewing', m === 'preview');
    if (m === 'preview') this.showPreview();
    else {
      clearInterval(this.playTimer);
      this.view.preview = null;
      this.view.layout(true);
    }
    this.refresh();
    this.view.el.focus();
  }

  showPreview(): void {
    clearInterval(this.playTimer);
    const p = this.settings.preview;
    const result = buildPreview(this.editor.doc, { mode: p.mode, theme: p.theme, cols: p.cols, screen: p.screen, values: this.settings.values, focus: this.focus });
    const term = new Term(p.cols, p.rows, profile(p.mode === 'cterm' ? 'vga' : p.terminal));
    this.view.preview = { cells: term.cells, cols: p.cols, rows: p.rows };
    this.view.layout(true);
    const show = () => {
      this.view.preview = { cells: term.cells, cols: p.cols, rows: p.rows };
      this.view.paint({ x: 0, y: 0, w: p.cols, h: p.rows });
    };
    if (!p.baud) {
      term.write(result.stream);
      show();
      return;
    }
    // Characters per second at 8N1 is baud / 10.
    const perTick = Math.max(1, Math.round(p.baud / 10 / 30));
    const chars = [...result.stream];
    let at = 0;
    this.playTimer = window.setInterval(() => {
      term.write(chars.slice(at, at + perTick).join(''));
      at += perTick;
      show();
      if (at >= chars.length) clearInterval(this.playTimer);
    }, 1000 / 30);
  }

  /** Fit the canvas to its area, and keep fitting as the window changes. */
  fit(): void {
    this.settings.fit = true;
    this.view.fit();
    this.persist();
  }

  /** After the window or the panels change size. */
  relayout(): void {
    this.applySidebar();
    if (this.settings.fit) this.view.fit();
    else this.view.layout(false);
  }

  /** Show or hide the side panel (remembered). Without a choice it follows the window width. */
  toggleSidebar(show?: boolean): void {
    this.settings.sidebar = show ?? !this.sidebarShown();
    saveSettings(this.settings);
    this.applySidebar();
    this.relayout();
  }

  sidebarShown(): boolean {
    return this.settings.sidebar ?? window.innerWidth >= 1100;
  }

  private applySidebar(): void {
    document.body.classList.toggle('no-sidebar', !this.sidebarShown());
  }

  /** Manual zoom: one step in or out, or actual size (0). Turns fit off. */
  zoom(dir: number): void {
    if (dir === 0) this.view.zoomTo(1);
    else this.view.zoomBy(dir > 0 ? 1 : -1);
  }

  toggleGrid(): void {
    this.view.grid = !this.view.grid;
    this.persist();
    this.view.drawOverlay();
  }

  toggleCodes(): void {
    this.view.showCodes = !this.view.showCodes;
    this.persist();
    this.view.drawOverlay();
  }

  toggleTheme(): void {
    this.settings.theme = this.settings.theme === 'dark' ? 'light' : 'dark';
    this.applyTheme();
    saveSettings(this.settings);
    const b = this.root.querySelector('.topbar__theme');
    if (b) b.textContent = this.settings.theme === 'dark' ? 'Light' : 'Dark';
  }

  private applyTheme(): void {
    document.documentElement.dataset.theme = this.settings.theme;
  }

  charset(dir: number): void {
    const e = this.editor;
    e.charset = (e.charset + dir + CHARSETS.length) % CHARSETS.length;
    this.persist();
    this.refresh();
  }

  fkey(i: number): void {
    const e = this.editor;
    const ch = e.charsetChar(i);
    if (e.tool === 'type') {
      e.type(ch);
      this.view.reveal(e.cursor.x, e.cursor.y);
    } else {
      e.brushChar = ch;
      this.refresh();
    }
  }

  /** Type text at the cursor (display codes, view markers). */
  insertText(text: string, attrs?: number[]): void {
    const e = this.editor;
    if (this.mode === 'preview') this.setMode('edit');
    const saved = e.insert;
    e.begin('Insert');
    [...text].forEach((ch, i) => {
      const x = e.cursor.x + i;
      if (x < e.doc.width) e.set(x, e.cursor.y, ch, attrs?.[i] ?? e.attr);
    });
    e.end();
    e.insert = saved;
    e.setCursor(Math.min(e.doc.width - 1, e.cursor.x + [...text].length), e.cursor.y);
    this.view.el.focus();
  }

  /** Throttled, not debounced: a long drawing stroke still refreshes the checks. */
  private scheduleCheck(): void {
    if (this.checkTimer) return;
    this.checkTimer = window.setTimeout(() => this.runCheck(), 200);
  }

  runCheck(): void {
    clearTimeout(this.checkTimer);
    this.checkTimer = 0;
    try {
      this.report = check(this.editor.doc);
    } catch (err) {
      console.error(err);
      this.report = null;
    }
    this.view.overlay = { codes: this.report?.codes ?? [], views: this.report?.views ?? [] };
    this.view.drawOverlay();
    this.sidebar.refresh(false);
    this.renderStatus();
    if (this.mode === 'preview') this.showPreview();
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      const ok = autosave(this.editor.doc, this.editor.modified);
      if (ok === this.storageWarning) {
        this.storageWarning = !ok;
        this.renderStatus();
      }
    }, 600);
  }

  // ---- files ---------------------------------------------------------------------------------

  async newDocument(): Promise<void> {
    if (this.editor.modified && !(await confirmDialog('New art', 'Discard the changes that are not saved?', 'Discard'))) return;
    this.editor.load(new ArtDocument());
    this.loaded();
  }

  async fromTemplate(): Promise<void> {
    const doc = await templatesDialog(this);
    if (!doc) return;
    if (this.editor.modified && !(await confirmDialog('New from template', 'Discard the changes that are not saved?', 'Discard'))) return;
    this.editor.load(doc, true);
    this.loaded();
  }

  pickFile(): void {
    const input = h('input', { type: 'file', accept: [...EXTENSIONS.map((x) => '.' + x), '.json'].join(',') });
    input.addEventListener('change', () => { const f = input.files?.[0]; if (f) void this.openFile(f); });
    input.click();
  }

  async openFile(file: File): Promise<void> {
    if (this.editor.modified && !(await confirmDialog('Open', `Open ${file.name} and discard the changes that are not saved?`, 'Open'))) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      const doc = file.name.toLowerCase().endsWith('.json')
        ? ArtDocument.fromJSON(JSON.parse(new TextDecoder().decode(bytes)) as DocumentJSON)
        : ArtDocument.open(bytes, file.name);
      this.editor.load(doc);
      this.loaded();
    } catch (err) {
      console.error(err);
      await confirmDialog('Open', `${file.name} could not be read.`, 'OK');
    }
  }

  save(): void {
    const e = this.editor;
    if (e.floating) e.stamp();
    download(fileName(e.doc.name), e.doc.save());
    e.modified = false;
    this.scheduleSave();
    this.refresh();
  }

  saveProject(): void {
    const e = this.editor;
    download(fileName(e.doc.name).replace(/\.[a-z0-9]+$/, '') + '.json', JSON.stringify(e.doc.toJSON()), 'application/json');
  }

  exportPng(): void {
    const base = this.view.bitmap();
    base.toBlob((blob) => blob && download(fileName(this.editor.doc.name).replace(/\.[a-z0-9]+$/, '') + (this.mode === 'preview' ? '-preview' : '') + '.png', blob, 'image/png'), 'image/png');
  }

  async exportHtml(): Promise<void> {
    const e = this.editor;
    const canvas = e.doc.toCanvas(true);
    const font = await fetch(fontUrl).then((r) => r.arrayBuffer());
    const b64 = btoa(String.fromCharCode(...new Uint8Array(font)));
    const page = `<!doctype html>
<meta charset="utf-8">
<title>${fileName(e.doc.name)}</title>
<!-- Font: Web437 IBM VGA 8x16 by VileR, The Ultimate Oldschool PC Font Pack, CC BY-SA 4.0 -->
<style>
@font-face{font-family:"Web437 IBM VGA 8x16";src:url(data:font/woff;base64,${b64}) format("woff")}
body{margin:0;padding:16px;background:#000}
pre.ansi{margin:0;font:16px/16px "Web437 IBM VGA 8x16",monospace;color:#aaa;-webkit-font-smoothing:none}
@keyframes blink{50%{opacity:0}}.blink{animation:blink 1.06s steps(1) infinite}
@media (prefers-reduced-motion:reduce){.blink{animation:none}}
</style>
${carrierHtml(canvas)}
`;
    download(fileName(e.doc.name).replace(/\.[a-z0-9]+$/, '') + '.html', page, 'text/html');
  }

  // ---- clipboard -----------------------------------------------------------------------------

  private canvasFocused(): boolean {
    const a = document.activeElement;
    return !a || a === document.body || a === this.view.el || this.view.el.contains(a);
  }

  private clipboard(ev: ClipboardEvent, kind: 'copy' | 'cut'): void {
    if (!this.canvasFocused() || this.mode !== 'edit') return;
    const e = this.editor;
    const clip = kind === 'cut' && this.cutPending ? e.clipboard : e.copy();
    if (!clip) return;
    ev.preventDefault();
    const rows: string[] = [];
    for (let y = 0; y < clip.h; y++) rows.push(clip.chars.slice(y * clip.w, (y + 1) * clip.w).map((c) => c || ' ').join('').trimEnd());
    ev.clipboardData?.setData('text/plain', rows.join('\n'));
    ev.clipboardData?.setData('application/x-carrier-cells', JSON.stringify(clip));
    if (kind === 'cut' && !this.cutPending) e.erase();
    this.cutPending = false;
  }

  private paste(ev: ClipboardEvent): void {
    if (!this.canvasFocused() || this.mode !== 'edit') return;
    const e = this.editor;
    ev.preventDefault();
    this.pasted = true;
    const cells = ev.clipboardData?.getData('application/x-carrier-cells');
    if (cells) {
      e.float(JSON.parse(cells));
      return;
    }
    const text = ev.clipboardData?.getData('text/plain') ?? '';
    this.pasteText(text);
  }

  /** Paste text: ANSI or pipe-coded text keeps its colours; plain text takes the current colours. */
  pasteText(text: string): void {
    const e = this.editor;
    if (!text) { e.float(); return; }
    if (looksLikeAnsi(text)) {
      e.float(ansiToCells(text, e.doc.width, e.doc.ice));
      return;
    }
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map((l) => [...l.replace(/\t/g, '        ')]);
    const w = Math.min(e.doc.width, Math.max(1, ...lines.map((l) => l.length)));
    const clip = { w, h: lines.length, chars: [] as string[], attrs: [] as number[] };
    for (const l of lines) for (let x = 0; x < w; x++) { clip.chars.push(l[x] ?? ' '); clip.attrs.push(e.attr); }
    e.float(clip);
  }

  /** Copy the selection (or the whole art) to the system clipboard as ANSI or plain text. */
  async copyAs(kind: 'ansi' | 'text'): Promise<void> {
    const e = this.editor;
    const clip = e.copy(e.selection ?? { x: 0, y: 0, w: e.doc.width, h: e.doc.usedHeight() || 1 });
    if (!clip) return;
    const text = kind === 'ansi' ? cellsToAnsi(clip, e.doc.cp437, e.doc.ice) : cellsToText(clip);
    try {
      await navigator.clipboard.writeText(text);
      this.flash(kind === 'ansi' ? 'Copied as ANSI text' : 'Copied as plain text');
    } catch {
      this.flash('The browser blocked the clipboard');
    }
  }

  async pasteFromClipboard(): Promise<void> {
    try {
      this.pasteText(await navigator.clipboard.readText());
    } catch {
      this.editor.float();
    }
  }

  private flashTimer = 0;

  /** A short message in the status bar. */
  flash(message: string): void {
    this.hoverInfo = message;
    this.renderStatus();
    clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => { this.hoverInfo = ''; this.renderStatus(); }, 2500);
  }

  // ---- keyboard ------------------------------------------------------------------------------

  private key(ev: KeyboardEvent): void {
    const t = ev.target as HTMLElement;
    if (document.querySelector('dialog[open]')) return;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
      if (ev.key === 'Escape') { t.blur(); this.view.el.focus(); }
      return;
    }
    const e = this.editor;
    const mod = ev.ctrlKey || ev.metaKey;
    const code = ev.code;
    const done = () => { ev.preventDefault(); ev.stopPropagation(); };

    if (ev.altKey && !mod && code === 'KeyP') { done(); this.setMode(this.mode === 'edit' ? 'preview' : 'edit'); return; }
    if (mod && (code === 'Slash' || ev.key === '?')) { done(); void shortcutsDialog(); return; }

    if (this.mode === 'preview') {
      if (ev.key === 'Escape') { done(); this.setMode('edit'); }
      else if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') { done(); this.focus++; this.showPreview(); }
      else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') { done(); this.focus = Math.max(0, this.focus - 1); this.showPreview(); }
      return;
    }

    // Commands with Ctrl/Cmd.
    if (mod && !ev.altKey) {
      const k = ev.key.toLowerCase();
      if (k === 'z' && !ev.shiftKey) { done(); e.undo(); return; }
      if ((k === 'z' && ev.shiftKey) || k === 'y') { done(); e.redo(); return; }
      if (k === 's') { done(); this.save(); return; }
      if (k === 'o') { done(); this.pickFile(); return; }
      if (k === 'a') { done(); e.select({ x: 0, y: 0, w: e.doc.width, h: e.doc.height }); return; }
      if (k === '=' || k === '+') { done(); this.zoom(1); return; }
      if (k === '-') { done(); this.zoom(-1); return; }
      if (k === '0') { done(); this.zoom(0); return; }
      if (k === 'c' && ev.shiftKey) { done(); void this.copyAs('ansi'); return; }
      if (ev.key === 'ArrowUp') { done(); e.setFg(e.fg + 1); this.persist(); return; }
      if (ev.key === 'ArrowDown') { done(); e.setFg(e.fg - 1); this.persist(); return; }
      if (ev.key === 'ArrowRight') { done(); e.setBg(e.bg + 1); this.persist(); return; }
      if (ev.key === 'ArrowLeft') { done(); e.setBg(e.bg - 1); this.persist(); return; }
      if (ev.key === 'Home') { done(); e.setCursor(0, 0); this.view.reveal(0, 0); return; }
      if (ev.key === 'End') { done(); const y = Math.max(0, e.doc.usedHeight() - 1); e.setCursor(e.rowEnd(y), y); this.view.reveal(e.cursor.x, y); return; }
      // Copy, cut and paste work on the internal clipboard right away; the browser's clipboard
      // events (which do not fire for Ctrl on macOS) add the system clipboard on top.
      if (k === 'c' && e.selection) { e.copy(); return; }
      if (k === 'x' && e.selection) { e.copy(); this.cutPending = true; e.erase(); return; }
      if (k === 'v') {
        this.pasted = false;
        setTimeout(() => { if (!this.pasted && e.clipboard) e.float(); }, 60);
        return;
      }
      return;
    }

    if (ev.altKey && !mod) {
      const tool = TOOLS.find((x) => `Key${x.key}` === code) ?? (/^Digit[1-9]$/.test(code) ? TOOLS[parseInt(code.slice(5), 10) - 1] : undefined);
      if (tool) { done(); this.setTool(tool.id); return; }
      switch (code) {
        case 'KeyN': done(); void this.newDocument(); return;
        case 'KeyG': done(); this.toggleGrid(); return;
        case 'Digit0': done(); this.fit(); return;
        case 'Backslash': done(); this.toggleSidebar(); return;
        case 'KeyC': done(); this.toggleCodes(); return;
        case 'KeyU': done(); e.pickAt(e.cursor.x, e.cursor.y); return;
        case 'KeyI': done(); e.insert = !e.insert; this.refresh(); this.view.drawOverlay(); return;
        case 'Comma': done(); this.charset(-1); return;
        case 'Period': done(); this.charset(1); return;
        case 'ArrowDown': done(); e.insertRow(); return;
        case 'ArrowUp': done(); e.deleteRow(); return;
        case 'ArrowRight': done(); e.insertColumn(); return;
        case 'ArrowLeft': done(); e.deleteColumn(); return;
      }
      return;
    }

    const fk = /^F([1-9]|10)$/.exec(ev.key);
    if (fk) { done(); this.fkey(parseInt(fk[1], 10) - 1); return; }
    if (ev.key === 'Insert') { done(); e.insert = !e.insert; this.refresh(); this.view.drawOverlay(); return; }

    // A floating block: move, flip, place, cancel.
    if (e.floating) {
      const step = ev.shiftKey ? 8 : 1;
      const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (moves[ev.key]) { done(); e.moveFloating(...moves[ev.key]); return; }
      if (ev.key === 'Enter') { done(); e.stamp(); return; }
      if (ev.key === 'Escape') { done(); e.cancelFloating(); return; }
      if (ev.key.toLowerCase() === 'x') { done(); e.flip('x'); return; }
      if (ev.key.toLowerCase() === 'y') { done(); e.flip('y'); return; }
      return;
    }

    // Block commands while something is selected (PabloDraw style).
    if (e.selection && !ev.shiftKey) {
      const k = ev.key.toLowerCase();
      if (ev.key === 'Escape') { done(); e.select(null); return; }
      if (ev.key === 'Delete' || ev.key === 'Backspace' || k === 'e') { done(); e.erase(); return; }
      if (k === 'f') { done(); e.fillRect(); return; }
      if (k === 'k') { done(); e.colourRect(); return; }
      if (k === 'x') { done(); e.flip('x'); return; }
      if (k === 'y') { done(); e.flip('y'); return; }
      if (k === 'm') { done(); e.lift(); return; }
      if (k === 'c') { done(); e.float(e.copy(), e.selection); return; }
    }

    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[ev.key]) {
      done();
      const [dx, dy] = arrows[ev.key];
      if (ev.shiftKey) {
        const s = e.selection;
        const anchor = s ? { x: s.x === e.cursor.x ? s.x + s.w - 1 : s.x, y: s.y === e.cursor.y ? s.y + s.h - 1 : s.y } : { ...e.cursor };
        e.moveCursor(dx, dy);
        e.select({ x: Math.min(anchor.x, e.cursor.x), y: Math.min(anchor.y, e.cursor.y), w: Math.abs(anchor.x - e.cursor.x) + 1, h: Math.abs(anchor.y - e.cursor.y) + 1 });
      } else {
        if (e.selection) e.select(null);
        e.moveCursor(dx, dy);
      }
      this.view.reveal(e.cursor.x, e.cursor.y);
      return;
    }
    switch (ev.key) {
      case 'Home': done(); e.setCursor(0, e.cursor.y); this.view.reveal(0, e.cursor.y); return;
      case 'End': done(); e.setCursor(e.rowEnd(e.cursor.y), e.cursor.y); this.view.reveal(e.cursor.x, e.cursor.y); return;
      case 'PageUp': done(); e.moveCursor(0, -24); this.view.reveal(e.cursor.x, e.cursor.y); return;
      case 'PageDown': done(); e.moveCursor(0, 24); this.view.reveal(e.cursor.x, e.cursor.y); return;
      case 'Escape': done(); e.select(null); return;
    }

    if (e.tool !== 'type') {
      if (ev.key === 'Delete' || ev.key === 'Backspace') { done(); e.erase({ x: e.cursor.x, y: e.cursor.y, w: 1, h: 1 }); }
      return;
    }
    switch (ev.key) {
      case 'Enter': done(); e.newline(); this.view.reveal(e.cursor.x, e.cursor.y); return;
      case 'Backspace': done(); e.backspace(); return;
      case 'Delete': done(); e.deleteChar(); return;
      case 'Tab': done(); e.setCursor(Math.min(e.doc.width - 1, (e.cursor.x + 8) & ~7), e.cursor.y); return;
    }
    if (ev.key.length === 1 || [...ev.key].length === 1) {
      done();
      e.type(ev.key);
      this.view.reveal(e.cursor.x, e.cursor.y);
    }
  }

  /** Attribute packed from the dock, for panels that draw markers. */
  attrOf(fg: number, bg: number): number {
    return pack(fg, bg);
  }
}
