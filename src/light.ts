import type { StripConnection } from './ble/connection';
import { STREAM_GAP_MS, type SendResult } from './ble/queue';
import { rgb, toLed } from './effects/colour';
import { createDriver, type Driver, type Output } from './effects/drivers';
import { handoverFor } from './effects/handover';
import * as f from './protocol/frames';
import { VERSIONS } from './protocol/versions';
import type { Look, Store } from './store/store';

const TICK_MS = 100;
type Current = Look | { kind: 'music' } | null;
const isListening = (l: Current) => l?.kind === 'mic' || l?.kind === 'music';

/**
 * The single owner of what the light shows. Everything that changes the light goes through here,
 * so starting one thing always stops the previous one.
 */
export class Light {
  on = true;
  current: Current;
  onChange: () => void = () => {};

  private driver: Driver | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  /** The last thing a driver sent, so nothing is sent twice. */
  private last = { colour: '', pattern: -1, speed: -1 };
  /** Stays true until a "microphone off" has really been sent. */
  private micMayBeOn = false;

  /** The app is in the background and the light is running something of its own. */
  private away = false;

  constructor(private conn: StripConnection, private store: Store) {
    this.current = this.saved.look;
  }

  private get saved() { return this.store.data; }
  private get v() { return this.saved.versions; }

  /** `dragging` is for continuous changes such as the colour wheel. */
  show(look: Look, dragging = false): void {
    if (look.kind === 'mic' && !isListening(this.current)) this.saved.back = this.saved.look;
    this.stopDriver();
    this.wake();
    this.current = this.saved.look = look;
    this.store.save();
    this.sendLook(look, dragging);
    this.startDriver(createDriver(look, this.saved));
    this.onChange();
  }

  /** Hands the light to a music engine. It is not saved, because it needs a tap to start again. */
  playMusic(driver: Driver): void {
    if (!isListening(this.current)) this.saved.back = this.saved.look;
    this.stopDriver();
    this.wake();
    this.current = { kind: 'music' };
    this.saved.look = this.saved.back;
    this.store.save();
    this.micOff();
    this.startDriver(driver);
    this.onChange();
  }

  /** Ends either kind of music mode and goes back to the earlier look. */
  stopListening(): void {
    if (!isListening(this.current)) return;
    this.show(this.saved.back ?? { kind: 'solid', rgb: rgb(this.saved.colour) });
  }

  /** Call when the app goes into the background, while there is still a moment to send something. */
  handOver(): void {
    if (this.away || !this.on || !this.driver || this.conn.state !== 'ready') return;
    if (!handoverFor(this.current, this.saved)) return;
    this.away = true;
    this.sendHandover();
  }
  /** Call when the app is back in front. */
  takeBack(): void {
    if (!this.away) return;
    this.away = false;
    this.micOff();
    this.last = { colour: '', pattern: -1, speed: -1 };
  }
  private sendHandover(): void {
    const plan = handoverFor(this.current, this.saved);
    if (plan?.kind === 'mic') this.sendLook({ kind: 'mic', mode: this.saved.micMode }, false);
    else if (plan?.kind === 'pattern') {
      void this.send(VERSIONS.pattern[this.v.pattern](plan.id), 'look');
      void this.send(VERSIONS.speed[this.v.speed](plan.speed), 'speed');
    } else if (plan) void this.send(f.offAfter(plan.seconds), 'offAfter');
  }

  /** Stops anything that needs the app, for example before leaving. */
  halt(): void { this.stopDriver(); }

  setBrightness(pct: number): void {
    this.saved.brightness = pct;
    this.store.save();
    this.stream(VERSIONS.brightness[this.v.brightness](pct), 'brightness');
  }
  /** Effects in the app read the saved speed; patterns on the light get a command. */
  setSpeed(pct: number): void {
    this.saved.speed = pct;
    this.store.save();
    if (!this.driver || this.current?.kind === 'playlist') this.sendSpeed(pct);
  }
  setSensitivity(pct: number): void {
    this.saved.sensitivity = pct;
    this.store.save();
    this.stream(f.micSensitivity(pct), 'sensitivity');
  }

  setPower(on: boolean): void {
    this.sendPower(on);
    if (on) this.resend();
    this.onChange();
  }

  /** Puts everything back after a reconnect. The start-up sequence has just turned the light on. */
  restore(): void {
    if (this.on) this.resend();
    else this.sendPower(false);
  }

  private sendPower(on: boolean): void {
    this.on = on;
    if (!on) this.conn.queue.clear(); // A late colour could turn the light back on.
    const bytes = on ? VERSIONS.powerOn[this.v.powerOn]() : VERSIONS.powerOff[this.v.powerOff]();
    void this.conn.queue.send(bytes, { key: 'power', urgent: true });
  }
  private wake(): void {
    if (!this.on) this.sendPower(true);
  }

  private resend(): void {
    this.setBrightness(this.saved.brightness);
    const { pattern } = this.last;
    this.last = { colour: '', pattern: -1, speed: -1 };
    if (this.driver) {
      if (this.away) return this.sendHandover();
      this.micOff();
      if (pattern >= 0) this.output.pattern(pattern);
      if (this.current?.kind === 'playlist') this.sendSpeed(this.saved.speed);
      return;
    }
    const look = this.saved.look;
    if (!look) return;
    this.sendLook(look, false);
    const driver = createDriver(look, this.saved);
    if (driver) this.startDriver(driver);
  }

  // --- Effects that run in the app ---

  private startDriver(driver: Driver | null): void {
    if (!driver) return;
    this.driver = driver;
    this.last = { colour: '', pattern: -1, speed: -1 };
    let before = Date.now();
    const tick = () => {
      const now = Date.now();
      // After the phone has paused the page, carry on instead of leaping ahead.
      const dt = Math.min(1, (now - before) / 1000);
      before = now;
      if (this.on && !this.away && this.conn.state === 'ready') driver.tick(dt, this.output);
    };
    this.timer = setInterval(tick, TICK_MS);
    tick();
  }
  private stopDriver(): void {
    clearInterval(this.timer);
    const old = this.driver;
    this.driver = null;
    this.away = false;
    old?.stop?.();
  }

  private readonly output: Output = {
    colour: (c) => {
      const bytes = this.solidBytes(c);
      const id = f.toHex(bytes);
      if (id === this.last.colour) return;
      this.last.colour = id;
      this.last.pattern = -1;
      this.stream(bytes, 'look');
    },
    pattern: (id) => {
      if (id === this.last.pattern) return;
      this.last.pattern = id;
      this.last.colour = '';
      void this.send(VERSIONS.pattern[this.v.pattern](id), 'look');
    },
    speed: (pct) => {
      const p = Math.round(pct);
      if (p === this.last.speed) return;
      this.last.speed = p;
      this.sendSpeed(p);
    },
    off: () => {
      this.stopDriver();
      this.sendPower(false);
      // Next time, start from a plain colour and not from the end of a fade.
      this.current = this.saved.look = { kind: 'solid', rgb: rgb(this.saved.colour) };
      this.store.save();
      this.onChange();
    },
  };

  // --- Bytes ---

  private sendLook(look: Look, dragging: boolean): void {
    if (look.kind === 'mic') {
      this.micMayBeOn = true;
      void this.send(f.mic(true), 'mic');
      void this.send(f.micMode(look.mode), 'look');
      void this.send(f.micSensitivity(this.saved.sensitivity), 'sensitivity');
      return;
    }
    this.micOff();
    switch (look.kind) {
      case 'solid': {
        const bytes = this.solidBytes(look.rgb);
        if (dragging) this.stream(bytes, 'look');
        else void this.send(bytes, 'look');
        return;
      }
      case 'scene': void this.send(f.scene(look.id), 'look'); break;
      case 'pattern': void this.send(VERSIONS.pattern[this.v.pattern](look.id), 'look'); break;
      case 'classic': void this.send(VERSIONS.classic[this.v.classic](look.id), 'look'); break;
      case 'playlist': break;
      default: return; // The app draws this one itself.
    }
    this.sendSpeed(this.saved.speed);
  }

  private micOff(): void {
    if (!this.micMayBeOn) return;
    this.conn.queue.cancel('look'); // So the next look lands after "microphone off", not before it.
    void this.send(f.mic(false), 'mic').then((r) => {
      // Strip microphone mode may have been started again while this was on its way.
      if (r === 'sent' && this.current?.kind !== 'mic') this.micMayBeOn = false;
    });
  }

  private solidBytes(c: f.Rgb): f.Frame { return f.solid(this.saved.matchScreen ? toLed(c) : c); }
  private sendSpeed(pct: number): void { this.stream(VERSIONS.speed[this.v.speed](pct), 'speed'); }
  private send(bytes: f.Frame, key: string): Promise<SendResult> {
    return this.conn.queue.send(bytes, { key });
  }
  private stream(bytes: f.Frame, key: string): void {
    void this.conn.queue.send(bytes, { key, gapMs: STREAM_GAP_MS });
  }
}
