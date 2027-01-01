import type { Frame, Rgb } from '../protocol/frames';
import type { Transport } from './transport';

/** Reads the same bytes the light gets and keeps track of roughly what it should show. */
export class SimStrip {
  on = false;
  rgb: Rgb = { r: 0, g: 0, b: 0 };
  brightness = 100;
  speed = 50;
  mode: 'solid' | 'pattern' | 'classic' | 'scene' | 'mic' = 'solid';
  id = 0;

  apply(f: Frame): void {
    if (f.length !== 9) return;
    const [, , cmd, p0, p1, p2, p3] = f;
    switch (cmd) {
      case 0x04: this.on = p0 !== 0; break;
      case 0x01: this.brightness = p0; break;
      case 0x02: this.speed = p0; break;
      case 0x05: this.rgb = { r: p1, g: p2, b: p3 }; this.mode = 'solid'; break;
      case 0x03: this.id = p0; this.mode = p1 === 0x04 ? 'mic' : p1 === 0x03 ? 'classic' : 'pattern'; break;
      case 0x31: this.id = p0; this.mode = 'scene'; break;
    }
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
