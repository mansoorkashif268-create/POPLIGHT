import { fromWheel, hex, readHex, rgb, toWheel } from '../../effects/colour';
import { button, iconButton } from '../controls';
import type { Ctx, Page } from '../context';
import { h, toast } from '../dom';

const SWATCHES: [string, string][] = [
  ['Red', '#ff0000'], ['Coral', '#ff5a3c'], ['Amber', '#ff9a1f'], ['Yellow', '#ffe01f'], ['Green', '#1fe05a'], ['Teal', '#12c8b0'],
  ['Sky', '#3cb0ff'], ['Blue', '#1f3fff'], ['Violet', '#7a3fff'], ['Magenta', '#e03cff'], ['Pink', '#ff4f9a'], ['Blush', '#ffa8b8'],
];
const WHITES: [string, string][] = [
  ['Candle', '#ff9a4a'], ['Warm', '#ffb46e'], ['Soft', '#ffd0a0'], ['Neutral', '#fff0e0'], ['Daylight', '#f4f8ff'], ['Cool', '#d0e4ff'],
];

export function colourPage({ store, light }: Ctx): Page {
  const d = store.data;
  const knob = h('i', {});
  const wheel = h('div', {
    class: 'wheel', role: 'slider', tabindex: 0, 'aria-label': 'Colour wheel. Left and right change the hue, up and down the strength.',
    'aria-valuemin': 0, 'aria-valuemax': 360,
  }, knob);
  const box = h('input', { type: 'text', class: 'hex', maxlength: 7, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Colour code' });
  const favourites = h('div', { class: 'swatches' });

  const set = (colour: string, dragging = false) => {
    d.colour = colour;
    light.show({ kind: 'solid', rgb: rgb(colour) }, dragging);
    update();
  };

  const place = (hue: number, sat: number) => {
    const a = (hue * Math.PI) / 180;
    knob.style.left = `${50 + 50 * sat * Math.sin(a)}%`;
    knob.style.top = `${50 - 50 * sat * Math.cos(a)}%`;
  };
  const pick = (e: PointerEvent) => {
    const r = wheel.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    const hue = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
    set(hex(fromWheel(hue, Math.min(1, Math.hypot(x, y) * 2))), true);
  };
  let down = false;
  wheel.addEventListener('pointerdown', (e) => { down = true; wheel.setPointerCapture(e.pointerId); pick(e); });
  wheel.addEventListener('pointermove', (e) => { if (down) pick(e); });
  wheel.addEventListener('pointerup', () => { down = false; });
  wheel.addEventListener('pointercancel', () => { down = false; });
  wheel.addEventListener('keydown', (e) => {
    const { hue, sat } = toWheel(rgb(d.colour));
    const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
    if (!step) return;
    e.preventDefault();
    set(hex(fromWheel((hue + step[0] + 360) % 360, Math.min(1, Math.max(0, sat + step[1])))));
  });
  box.addEventListener('change', () => {
    const c = readHex(box.value);
    if (c) set(c);
    else { toast('Type a colour code such as #FF8800.'); update(); }
    box.blur();
  });

  const swatch = ([name, c]: [string, string]) => {
    const b = h('button', { type: 'button', class: 'swatch', 'aria-label': name, title: name, onclick: () => set(c) });
    b.style.setProperty('--c', c);
    return b;
  };
  const drawFavourites = () => favourites.replaceChildren(
    ...d.colourFavourites.map((c) => swatch([`Saved colour ${c}`, c])),
    iconButton('plus', 'Save this colour', () => {
      if (d.colourFavourites.includes(d.colour)) return toast('This colour is already saved.');
      d.colourFavourites.push(d.colour);
      store.save();
      drawFavourites();
      update();
    }, 'swatch add'),
  );
  const forget = button('Remove this colour', () => {
    d.colourFavourites = d.colourFavourites.filter((c) => c !== d.colour);
    store.save();
    drawFavourites();
    update();
  }, 'plain');

  const el = h('div', { class: 'page' },
    h('div', { class: 'wheel-area' }, wheel, box),
    h('section', {}, h('h2', {}, 'Saved'), favourites, forget),
    h('section', {}, h('h2', {}, 'Colours'), h('div', { class: 'swatches' }, ...SWATCHES.map(swatch))),
    h('section', {}, h('h2', {}, 'Whites'), h('div', { class: 'swatches' }, ...WHITES.map(swatch))));

  function update(): void {
    const { hue, sat } = toWheel(rgb(d.colour));
    place(hue, sat);
    knob.style.background = d.colour;
    wheel.setAttribute('aria-valuenow', String(Math.round(hue)));
    wheel.setAttribute('aria-valuetext', d.colour);
    if (document.activeElement !== box) box.value = d.colour.toUpperCase();
    forget.hidden = !d.colourFavourites.includes(d.colour);
  }
  drawFavourites();
  update();
  return { el, update };
}
