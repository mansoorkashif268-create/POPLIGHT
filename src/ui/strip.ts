import type { SimStrip } from '../ble/simulator';
import { fromLed, hex, mix, rgb } from '../effects/colour';
import { itemFor, keyOf } from '../effects/catalogue';
import type { Rgb } from '../protocol/frames';
import type { Saved } from '../store/store';
import { h } from './dom';

const LEDS = 30;
const OFF: Rgb = { r: 38, g: 31, b: 44 };
const MIC = ['#22e04a', '#ffd52a', '#ff2a2a'].map(rgb);

/** The strip at the top of the screen, and the glow it throws down the wall. */
export function stripView(sim: SimStrip, saved: Saved): HTMLElement {
  const make = (cls: string) => h('canvas', { class: cls, width: LEDS, height: 1 });
  const strip = make('strip'), glow = make('glow');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const pens = [strip, glow].map((c) => c.getContext('2d')!);
  let last = 0, accent = '', travel = 0;

  const colours = (): Rgb[] => {
    if (!sim.on) return [OFF];
    if (sim.mode === 'solid') {
      const { r, g, b } = sim.rgb;
      return [saved.matchScreen ? { r: fromLed(r), g: fromLed(g), b: fromLed(b) } : sim.rgb];
    }
    if (sim.mode === 'mic') return MIC;
    const key = { pattern: 'p', classic: 'c', scene: 's' }[sim.mode] + `:${sim.id}`;
    return (itemFor(key, saved)?.colours ?? ['#ffb46e']).map(rgb);
  };

  const draw = (now: number) => {
    requestAnimationFrame(draw);
    if (now - last < 66) return;
    if (!still.matches) travel += ((now - last) / 1000) * (0.25 + sim.speed / 40);
    last = now;
    const c = colours(), n = c.length;
    const whole = sim.mode === 'classic' || sim.mode === 'scene';
    const level = sim.on ? 0.3 + 0.7 * (sim.brightness / 100) : 1;
    for (let i = 0; i < LEDS; i++) {
      const pos = n === 1 ? 0 : sim.mode === 'mic' ? (i / LEDS) * (n - 1) : whole ? travel * 0.4 : (i / LEDS) * n + travel;
      const at = Math.floor(pos);
      const col = mix(c[at % n], c[(at + 1) % n], pos - at);
      for (const p of pens) {
        p.fillStyle = `rgb(${col.r * level},${col.g * level},${col.b * level})`;
        p.fillRect(i, 0, 1, 1);
      }
    }
    glow.style.opacity = sim.on ? `${0.25 + 0.5 * level}` : '0';
    // Controls take the chosen colour, not every step of an effect, so they stay calm.
    const look = saved.look;
    const next = !sim.on ? '#ffb46e'
      : sim.mode !== 'solid' ? hex(c[0])
      : itemFor(keyOf(look) ?? '', saved)?.colours[0] ?? saved.colour;
    if (next !== accent) {
      accent = next;
      document.documentElement.style.setProperty('--light', accent);
    }
  };
  requestAnimationFrame(draw);
  return h('div', { class: 'lamp', 'aria-hidden': 'true' }, glow, strip);
}
