import * as f from '../../protocol/frames';
import type { SavedTimer } from '../../store/store';
import { button, slider, toggle } from '../controls';
import type { Ctx, Page } from '../context';
import { h, toast } from '../dom';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const two = (n: number) => String(n).padStart(2, '0');

export function timersPage({ store, conn, light }: Ctx): Page {
  const t = store.data.timers;

  const readTime = (text: string): [number, number] | null => {
    const x = text.match(/^(\d{1,2}):(\d{2})/);
    return x ? [Number(x[1]), Number(x[2])] : null;
  };

  const form = (title: string, s: SavedTimer) => h('section', {},
    toggle(title, s.enabled, (v) => { s.enabled = v; store.save(); }),
    h('input', {
      type: 'time', value: `${two(s.hour)}:${two(s.minute)}`, 'aria-label': `${title} at`,
      onchange: (e: Event) => {
        const time = readTime((e.target as HTMLInputElement).value);
        if (time) { [s.hour, s.minute] = time; store.save(); }
      },
    }),
    h('div', { class: 'days', role: 'group', 'aria-label': `${title} on` }, ...DAYS.map((name, d) => {
      const b = h('button', { type: 'button', 'aria-label': name, 'aria-pressed': s.days.includes(d), onclick: () => {
        s.days = s.days.includes(d) ? s.days.filter((x) => x !== d) : [...s.days, d].sort();
        b.setAttribute('aria-pressed', String(s.days.includes(d)));
        store.save();
      } }, name.slice(0, 2));
      return b;
    })));

  const send = async () => {
    const results = [await conn.queue.send(f.setClock(new Date()))];
    for (const turns of ['on', 'off'] as const) results.push(await conn.queue.send(f.timer(t[turns].enabled ? { ...t[turns], turns }
      : { hour: 0, minute: 0, enabled: false, days: [], turns })));
    toast(results.every((r) => r === 'sent') ? 'Timers sent to the light' : 'The timers were not sent. Check the connection and try again.');
  };

  let sleep = 30;
  const sleepSlider = slider({ label: 'Time', value: sleep, min: 5, max: 120, step: 5, show: (v) => `${v} min`, oninput: (v) => { sleep = v; } });
  const sleepTimer = async () => {
    const r = await conn.queue.send(f.offAfter(sleep * 60));
    toast(r === 'sent' ? `The light will turn off in ${sleep} minutes` : 'The sleep timer was not sent. Check the connection.');
  };

  let length = 20;
  const wake = h('input', { type: 'time', value: '07:00', 'aria-label': 'Wake up at' });
  const startSunrise = () => {
    const time = readTime(wake.value);
    if (!time) return toast('Choose a wake-up time first.');
    const at = new Date();
    at.setHours(time[0], time[1], 0, 0);
    if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
    light.show({ kind: 'sunrise', at: at.getTime(), minutes: length });
    toast(`Full light at ${wake.value}. Keep this page open and your phone charging.`);
  };

  const el = h('div', { class: 'page' },
    form('Turn on', t.on), form('Turn off', t.off),
    button('Send timers to the light', () => void send(), 'primary'),
    h('p', { class: 'soft' }, 'These run on the light, so the app can be closed. With no days chosen, a timer runs once. A power cut may clear them, and they have not been tested on your light yet.'),
    h('section', {}, h('h2', {}, 'Sleep'), sleepSlider.el,
      h('div', { class: 'row' },
        button('Turn off after', () => void sleepTimer()),
        button('Fade out', () => light.show({ kind: 'sleep', at: Date.now() + sleep * 60000, minutes: sleep, from: store.data.colour }))),
      h('p', { class: 'soft' }, 'Turn off after runs on the light. Fade out slowly dims your chosen colour and needs the app open.')),
    h('section', {}, h('h2', {}, 'Sunrise alarm'), wake,
      slider({ label: 'Sunrise length', value: length, min: 5, max: 60, step: 5, show: (v) => `${v} min`, oninput: (v) => { length = v; } }).el,
      button('Set sunrise', startSunrise),
      h('p', { class: 'soft' }, 'The light stays dark, then brightens slowly until your wake-up time. The page has to stay open all night with the screen on, and it makes no sound.')));
  return { el, update: () => {} };
}
