import type { Frame, Rgb } from '../protocol/frames';
import type { Transport } from './transport';

type Mode = 'solid' | 'pattern' | 'classic' | 'mic';

/** Reads the same bytes the light would and works out roughly what it would show. */
export class SimStrip {
  on = false;
  rgb: Rgb = { r: 255, g: 180, b: 110 };
  brightness = 100;
  speed = 50;
  mode: Mode = 'solid';
  micOn = false;

  apply(f: Frame): void {
    if (f.length !== 9) return;
    const [, , cmd, p0, p1, p2, p3] = f;
    switch (cmd) {
      case 0x04: this.on = p0 !== 0; break;
      case 0x01: this.brightness = p0; break;
      case 0x02: this.speed = p0; break;
      case 0x05: this.rgb = { r: p1, g: p2, b: p3 }; this.mode = 'solid'; break;
      case 0x03: this.mode = p1 === 0x04 ? 'mic' : p1 === 0x03 ? 'classic' : 'pattern'; break;
      case 0x07: this.micOn = p0 === 1; break;
    }
  }

  /** CSS colour of one of `n` segments at time `t` in seconds. */
  segment(i: number, n: number, t: number): string {
    if (!this.on) return '#241f2b';
    const level = 0.25 + 0.75 * (this.brightness / 100);
    const pace = 0.1 + this.speed / 50;
    if (this.mode === 'solid') {
      const { r, g, b } = this.rgb;
      return `rgb(${r * level} ${g * level} ${b * level})`;
    }
    if (this.mode === 'pattern') return `hsl(${(i / n) * 360 - t * pace * 120} 95% ${52 * level}%)`;
    if (this.mode === 'classic') return `hsl(${Math.floor(t * pace * 1.5) * 51} 95% ${52 * level}%)`;
    const reach = this.micOn ? 0.5 + 0.4 * Math.sin(t * 5) * Math.sin(t * 1.7) : 0;
    return i / n < reach ? `hsl(${130 - (i / n) * 130} 95% ${50 * level}%)` : '#241f2b';
  }
}

/** Demo mode: behaves like the Bluetooth link, including being unplugged. */
export class DemoTransport implements Transport {
  readonly name = 'Demo light';
  plugged = true;
  private onLost: (() => void) | null = null;

  async open(onLost: () => void): Promise<void> {
    await new Promise((r) => setTimeout(r, 300));
    if (!this.plugged) throw new Error('The demo light is unplugged');
    this.onLost = onLost;
  }
  async write(): Promise<void> {
    await new Promise((r) => setTimeout(r, 8));
    if (!this.onLost) throw new Error('Not connected');
  }
  setPlugged(p: boolean): void {
    this.plugged = p;
    const lost = this.onLost;
    if (!p) { this.onLost = null; lost?.(); }
  }
  close(): void { this.onLost = null; }
}
