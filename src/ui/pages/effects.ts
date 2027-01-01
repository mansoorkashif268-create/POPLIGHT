import { browse, FILTERS, itemFor, keyOf, type Filter, type Item } from '../../effects/catalogue';
import type { CustomEffect } from '../../store/store';
import { button, choices, dialog, iconButton, preview, slider, toggle } from '../controls';
import type { Ctx, Page } from '../context';
import { h, toast } from '../dom';

const EMPTY: Record<string, string> = {
  Favourites: 'Tap the heart on any effect to keep it here.',
  Recent: 'Effects you start will show up here.',
  'My own': 'Make an effect from your own colours.',
};

export interface EffectsPage extends Page { step(by: number): void; random(): void }

export function effectsPage(ctx: Ctx): EffectsPage {
  const { store, light } = ctx;
  const d = store.data;
  let filter: Filter = 'Soothing';
  let items: Item[] = [];
  const grid = h('div', { class: 'grid' });
  const extra = h('div', {});
  const count = h('p', { class: 'soft', role: 'status' });
  const search = h('input', { type: 'search', placeholder: 'Search all effects', 'aria-label': 'Search all effects', oninput: () => draw() });
  const filters = choices('Show', FILTERS.map((f) => ({ id: f, text: f })), () => (search.value.trim() ? '' : filter), (f) => {
    filter = f;
    search.value = '';
    draw();
  }, 'chips scroll');

  const tile = (item: Item) => {
    const fav = iconButton('heart', `Favourite ${item.name}`, () => {
      d.favourites = d.favourites.includes(item.key) ? d.favourites.filter((k) => k !== item.key) : [...d.favourites, item.key];
      store.save();
      if (filter === 'Favourites' && !search.value) draw(); else mark();
    });
    const el = h('div', { class: 'tile', 'data-key': item.key },
      h('button', { type: 'button', class: 'start', onclick: () => void ctx.play(item) },
        preview(item), h('span', { class: 'name' }, item.name),
        h('small', {}, item.where === 'light' ? 'Runs on the light' : 'Best with app open')),
      fav);
    if (item.look.kind === 'custom') {
      const { id } = item.look;
      el.append(button('Edit', () => edit(d.custom.find((c) => c.id === id)!), 'plain edit'));
    }
    return el;
  };

  const playlist = () => {
    const wait = slider({ label: 'Change every', value: d.playlist.every, min: 5, max: 300, step: 5, show: (v) => `${v} s`,
      oninput: (v) => { d.playlist.every = v; store.save(); } });
    return h('div', { class: 'playlist' },
      wait.el,
      toggle('Shuffle', d.playlist.shuffle, (v) => { d.playlist.shuffle = v; store.save(); }),
      button('Play favourites in turn', () => {
        const fits = d.favourites.map((k) => itemFor(k, d)).filter((i) => i?.look.kind === 'pattern');
        if (fits.length < 2) return toast('Add at least two built-in patterns to your favourites first.');
        light.show({ kind: 'playlist' });
      }, 'primary'),
      h('p', { class: 'soft' }, 'Uses your favourite built-in patterns. Needs the app open.'));
  };

  function edit(old?: CustomEffect): void {
    const fx: CustomEffect = old ? structuredClone(old)
      : { id: Date.now().toString(36), name: '', colours: ['#3f5cff', '#12b8c8', '#9a4dff'], style: 'fade', hold: 1, fade: 4 };
    dialog(old ? 'Edit effect' : 'New effect', (close) => {
      const name = h('input', { type: 'text', maxlength: 40, placeholder: 'Name', 'aria-label': 'Name', value: fx.name });
      const colours = h('div', { class: 'swatches' });
      const drawColours = () => colours.replaceChildren(
        ...fx.colours.map((c, i) => h('input', { type: 'color', value: c, 'aria-label': `Colour ${i + 1}`,
          oninput: (e: Event) => { fx.colours[i] = (e.target as HTMLInputElement).value; } })),
        ...(fx.colours.length < 8 ? [iconButton('plus', 'Add a colour', () => { fx.colours.push('#ff8a4a'); drawColours(); }, 'swatch add')] : []));
      drawColours();
      const secs = (v: number) => `${v} s`;
      return [
        name, colours,
        button('Remove last colour', () => {
          if (fx.colours.length <= 2) return toast('An effect needs at least two colours.');
          fx.colours.pop();
          drawColours();
        }, 'plain'),
        choices('Style', [{ id: 'fade', text: 'Fade' }, { id: 'breathe', text: 'Breathe' }, { id: 'sparkle', text: 'Sparkle' }, { id: 'jump', text: 'Jump' }] as const,
          () => fx.style, (s) => { fx.style = s; }, 'chips pairs').el,
        slider({ label: 'Hold each colour', value: fx.hold, max: 20, step: 0.5, show: secs, oninput: (v) => { fx.hold = v; } }).el,
        slider({ label: 'Blend time', value: fx.fade, min: 0.5, max: 20, step: 0.5, show: secs, oninput: (v) => { fx.fade = v; } }).el,
        button('Save and play', () => {
          fx.name = name.value.trim() || 'My effect';
          d.custom = [...d.custom.filter((c) => c.id !== fx.id), fx];
          store.save();
          close();
          filter = 'My own';
          search.value = '';
          draw();
          light.show({ kind: 'custom', id: fx.id });
        }, 'primary'),
        h('div', { class: 'row' },
          old ? button('Delete', () => {
            d.custom = d.custom.filter((c) => c.id !== fx.id);
            d.favourites = d.favourites.filter((k) => k !== `u:${fx.id}`);
            d.recents = d.recents.filter((k) => k !== `u:${fx.id}`);
            store.save();
            close();
            draw();
          }, 'plain') : '',
          button('Cancel', close, 'plain')),
      ];
    });
  }

  function draw(): void {
    items = browse(filter, search.value, d);
    grid.replaceChildren(...items.map(tile));
    const searching = search.value.trim();
    count.textContent = searching ? `${items.length} found` : items.length ? '' : EMPTY[filter] ?? '';
    extra.replaceChildren(...(searching ? [] : filter === 'My own' ? [button('Make a new effect', () => edit(), 'primary')]
      : filter === 'Favourites' && items.length ? [playlist()] : []));
    filters.update();
    mark();
  }
  function mark(): void {
    const key = keyOf(light.current);
    for (const t of grid.children as HTMLCollectionOf<HTMLElement>) {
      t.querySelector('.start')!.setAttribute('aria-pressed', String(t.dataset.key === key));
      t.querySelector('.icon')!.setAttribute('aria-pressed', String(d.favourites.includes(t.dataset.key!)));
    }
  }

  const el = h('div', { class: 'page' }, search, filters.el, count, extra, grid,
    h('p', { class: 'soft' }, 'Best with app open: drawn by your phone. When you leave, the light switches to a similar pattern of its own.'),
    h('p', { class: 'soft' }, 'The samples are a rough idea. Your strip may look different.'));
  draw();
  return {
    el,
    update: mark,
    step(by) {
      if (!items.length) return;
      const at = items.findIndex((i) => i.key === keyOf(light.current));
      void ctx.play(items[at < 0 ? 0 : (at + by + items.length) % items.length]);
    },
    random() {
      const pool = items.filter((i) => !i.flashes && i.key !== keyOf(light.current));
      if (pool.length) void ctx.play(pool[Math.floor(Math.random() * pool.length)]);
    },
  };
}
