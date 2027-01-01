import type { SimStrip } from '../ble/simulator';
import { h } from './dom';

const COUNT = 24;

/** A row of lights showing what the app last asked for, and the page accent that follows it. */
export function stripView(sim: SimStrip): HTMLElement {
  const leds = Array.from({ length: COUNT }, () => h('i'));
  const el = h('div', { class: 'strip', 'aria-hidden': 'true' }, ...leds);
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let last = 0;
  const draw = (now: number) => {
    requestAnimationFrame(draw);
    if (now - last < 50) return;
    last = now;
    const t = still.matches ? 0 : now / 1000;
    leds.forEach((led, i) => led.style.setProperty('--c', sim.segment(i, COUNT, t)));
    const { r, g, b } = sim.rgb;
    const accent = sim.on && sim.mode === 'solid' ? `rgb(${r} ${g} ${b})` : '#ffb46e';
    document.documentElement.style.setProperty('--light', accent);
  };
  requestAnimationFrame(draw);
  return el;
}
