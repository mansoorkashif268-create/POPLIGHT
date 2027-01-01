import type { Item } from '../effects/catalogue';
import { h } from './dom';

const ICONS = {
  colour: 'M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.9 1.8-1.8 0-1.3-1-1.6-1-2.7 0-.9.7-1.5 1.7-1.5H17a4 4 0 0 0 4-4c0-4.500-4-8-9-8ZM7.500 12.500h.01M9 8h.01M14.500 7.500h.01',
  effects: 'M12 3l1.9 5.600L19.500 10.500l-5.600 1.900L12 18l-1.900-5.600L4.500 10.500l5.600-1.900ZM19 16v4M17 18h4',
  music: 'M9 18V6l11-2v12M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0ZM20 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0Z',
  timers: 'M12 7v5l3.500 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M17 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  power: 'M12 3v8M6.500 6.500a8 8 0 1 0 11 0',
  prev: 'M18 6l-8 6 8 6ZM6 6v12',
  next: 'M6 6l8 6-8 6ZM18 6v12',
  random: 'M4 7h3c5 0 5 10 10 10h3M4 17h3c1.800 0 3-1.300 4-3M14 9.500c.800-1.500 1.700-2.500 3-2.500h3M17.500 4.500 20 7l-2.500 2.500M17.500 14.500 20 17l-2.500 2.500',
  heart: 'M12 20S4 15.300 4 9.300A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.300C20 15.300 12 20 12 20Z',
  plus: 'M12 5v14M5 12h14',
};
export type IconName = keyof typeof ICONS;

export function icon(name: IconName): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

export const button = (text: string, onclick: () => void, cls = '') =>
  h('button', { type: 'button', class: cls, onclick }, text);

export const iconButton = (name: IconName, label: string, onclick: () => void, cls = '') =>
  h('button', { type: 'button', class: `icon ${cls}`, 'aria-label': label, onclick }, icon(name));

export interface Slider { el: HTMLElement; set(v: number): void }

/**
 * A wide slider you can drag from anywhere, not only from a small thumb. Sideways drags move it and
 * up-down drags scroll the page. The real input underneath keeps it usable with a keyboard or VoiceOver.
 */
export function slider(o: {
  label: string; value: number; min?: number; max?: number; step?: number;
  show?: (v: number) => string; oninput: (v: number) => void;
}): Slider {
  const { min = 0, max = 100, step = 1, show = (v) => `${v}%` } = o;
  const out = h('output', {});
  const input = h('input', { type: 'range', min, max, step, 'aria-label': o.label });
  const el = h('div', { class: 'slider' }, h('span', {}, o.label), out, input);
  const paint = (v: number) => {
    input.value = String(v);
    out.textContent = show(v);
    input.setAttribute('aria-valuetext', show(v));
    el.style.setProperty('--at', `${((v - min) / (max - min)) * 100}%`);
  };
  const change = (v: number) => {
    const snapped = Math.min(max, Math.max(min, Math.round(v / step) * step));
    if (snapped === Number(input.value)) return;
    paint(snapped);
    o.oninput(snapped);
  };
  input.addEventListener('input', () => { const v = Number(input.value); paint(v); o.oninput(v); });
  let startX = 0, dragging = false, down = false;
  const at = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    change(min + ((e.clientX - r.left) / r.width) * (max - min));
  };
  el.addEventListener('pointerdown', (e) => { down = true; dragging = false; startX = e.clientX; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    if (!down) return;
    if (!dragging && Math.abs(e.clientX - startX) < 5) return;
    dragging = true;
    at(e);
  });
  el.addEventListener('pointerup', (e) => { if (down) at(e); down = false; });
  el.addEventListener('pointercancel', () => { down = false; });
  paint(o.value);
  return { el, set: paint };
}

/** A row of choices where one is selected. */
export function choices<T extends string>(
  label: string, options: readonly { id: T; text: string }[], chosen: () => T, pick: (id: T) => void, cls = 'chips',
): { el: HTMLElement; update(): void } {
  const buttons = options.map((opt) => ({ id: opt.id, b: button(opt.text, () => { pick(opt.id); update(); }) }));
  const el = h('div', { class: cls, role: 'group', 'aria-label': label }, ...buttons.map((x) => x.b));
  const update = () => buttons.forEach((x) => x.b.setAttribute('aria-pressed', String(x.id === chosen())));
  update();
  return { el, update };
}

export function toggle(label: string, on: boolean, onchange: (v: boolean) => void, about?: string): HTMLLabelElement {
  const input = h('input', { type: 'checkbox', role: 'switch', onchange: () => onchange(input.checked) });
  input.checked = on;
  return h('label', { class: 'toggle' }, h('span', {}, label, about ? h('small', {}, about) : null), input);
}

/** A sample piece of strip that hints at how an effect looks. */
export function preview(item: Pick<Item, 'colours' | 'motion'>): HTMLElement {
  const el = h('span', { class: `sample ${item.motion}`, 'aria-hidden': 'true' });
  const c = item.colours;
  el.style.setProperty('--colours', item.motion === 'jump'
    ? c.map((x, i) => `${x} ${(i / c.length) * 100}% ${((i + 1) / c.length) * 100}%`).join(',')
    : [...c, c[0]].join(','));
  el.style.setProperty('--n', String(c.length));
  return el;
}

/** Opens a panel. `fill` gets a function that closes it. */
export function dialog(title: string, fill: (close: () => void) => (Node | string)[], onclose?: () => void): void {
  const el = h('dialog', { 'aria-label': title });
  el.append(h('h2', {}, title), ...fill(() => el.close()));
  el.addEventListener('close', () => { el.remove(); onclose?.(); });
  el.addEventListener('click', (e) => { if (e.target === el) el.close(); });
  document.body.append(el);
  el.showModal();
}

export function ask(title: string, text: string, yes: string): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false;
    dialog(title, (close) => [
      h('p', {}, text),
      h('div', { class: 'row' }, button('Cancel', close, 'plain'), button(yes, () => { answer = true; close(); }, 'primary')),
    ], () => resolve(answer));
  });
}
