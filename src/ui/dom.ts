type Attrs = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>;
type Child = Node | string | null | undefined | false;

/** Tiny element builder: h('button.cr-btn', { onclick }, 'Label'). */
export function h<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}` | `${K}#${string}`, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const [tagAndId, ...classes] = spec.split('.');
  const [tag, id] = tagAndId.split('#');
  const el = document.createElement(tag as K);
  if (id) el.id = id;
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'value' && 'value' in el) (el as HTMLInputElement).value = String(v);
    else if (k === 'checked' && 'checked' in el) (el as HTMLInputElement).checked = !!v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function clear(el: HTMLElement): HTMLElement {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

export function download(name: string, data: BlobPart | Uint8Array, type = 'application/octet-stream'): void {
  const part = data instanceof Uint8Array ? new Uint8Array(data) : data;
  const url = URL.createObjectURL(new Blob([part as BlobPart], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function field(label: string, control: HTMLElement, hint?: string): HTMLElement {
  return h('label.field', { title: hint }, h('span.field__label', {}, label), control);
}

export function select(options: [string, string][], value: string, onchange: (v: string) => void, attrs: Attrs = {}): HTMLSelectElement {
  const el = h('select', { ...attrs, onchange: (e: Event) => onchange((e.target as HTMLSelectElement).value) }, ...options.map(([v, l]) => h('option', { value: v }, l)));
  el.value = value;
  return el;
}

/** A modal dialog with a title, body and buttons. Resolves with the button's value. */
export function dialog(title: string, body: HTMLElement, buttons: [string, string, ('primary' | 'secondary')?][], wide = false): Promise<string> {
  return new Promise((resolve) => {
    const d = h('dialog.dlg', { class: wide ? 'dlg--wide' : '', 'aria-label': title });
    const form = h('form', { method: 'dialog' },
      h('h2.dlg__title', {}, title),
      h('div.dlg__body', {}, body),
      h('div.dlg__buttons', {}, ...buttons.map(([value, label, kind]) => h('button.cr-btn', { value, class: `cr-btn--${kind ?? 'secondary'}` }, label))),
    );
    d.append(form);
    d.addEventListener('close', () => {
      resolve(d.returnValue || 'cancel');
      d.remove();
      document.querySelector<HTMLElement>('.stage')?.focus({ preventScroll: true });
    });
    document.body.append(d);
    d.showModal();
  });
}

export async function confirmDialog(title: string, message: string, ok = 'Continue'): Promise<boolean> {
  return (await dialog(title, h('p', {}, message), [['cancel', 'Cancel'], ['ok', ok, 'primary']])) === 'ok';
}
