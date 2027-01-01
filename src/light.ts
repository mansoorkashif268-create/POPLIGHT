import type { StripConnection } from './ble/connection';
import { STREAM_GAP_MS, type SendResult } from './ble/queue';
import * as f from './protocol/frames';
import { VERSIONS } from './protocol/versions';
import type { Look, Store } from './store/store';

const WARM_WHITE: Look = { kind: 'solid', rgb: { r: 255, g: 180, b: 110 } };

/**
 * The single owner of what the light shows. Everything that changes the light goes through here,
 * so starting one thing always stops the previous one.
 */
export class Light {
  on = true;
  /** What to go back to when music mode stops. */
  private beforeMic: Look | null = null;
  /** Stays true until a "microphone off" has really been sent. */
  private micMayBeOn = false;

  constructor(private conn: StripConnection, private store: Store) {}

  private get saved() { return this.store.data; }
  private get v() { return this.saved.versions; }

  show(look: Look): void {
    const before = this.saved.look;
    if (look.kind === 'mic' && before?.kind !== 'mic') this.beforeMic = before;
    this.wake();
    this.saved.look = look;
    this.store.save();
    this.sendLook(look);
  }

  stopMic(): void {
    if (this.saved.look?.kind !== 'mic') return;
    this.show(this.beforeMic ?? WARM_WHITE);
  }

  setBrightness(pct: number): void {
    this.saved.brightness = pct;
    this.store.save();
    this.stream(VERSIONS.brightness[this.v.brightness](pct), 'brightness');
  }
  setSpeed(pct: number): void {
    this.saved.speed = pct;
    this.store.save();
    this.stream(VERSIONS.speed[this.v.speed](pct), 'speed');
  }
  setSensitivity(pct: number): void {
    this.saved.sensitivity = pct;
    this.store.save();
    this.stream(f.micSensitivity(pct), 'sensitivity');
  }

  setPower(on: boolean): void {
    this.sendPower(on);
    if (on) this.resend();
  }

  /** Power with nothing else sent along, so a test shows whether this exact command works. */
  sendPower(on: boolean): void {
    this.on = on;
    if (!on) this.conn.queue.clear(); // A late colour could turn the light back on.
    const bytes = on ? VERSIONS.powerOn[this.v.powerOn]() : VERSIONS.powerOff[this.v.powerOff]();
    void this.conn.queue.send(bytes, { key: 'power', urgent: true });
  }

  /** Puts everything back after a reconnect. The start-up sequence has just turned the light on. */
  restore(): void {
    if (this.on) this.resend();
    else this.sendPower(false);
  }

  private resend(): void {
    this.setBrightness(this.saved.brightness);
    const look = this.saved.look;
    if (!look) return;
    this.sendLook(look);
    if (look.kind === 'pattern' || look.kind === 'classic') this.setSpeed(this.saved.speed);
  }

  private wake(): void {
    if (!this.on) this.sendPower(true);
  }

  private sendLook(look: Look): void {
    if (look.kind === 'mic') {
      this.micMayBeOn = true;
      void this.send(f.mic(true), 'mic');
      void this.send(f.micMode(look.mode), 'look');
      void this.send(f.micSensitivity(this.saved.sensitivity), 'sensitivity');
      return;
    }
    if (this.micMayBeOn) {
      void this.send(f.mic(false), 'mic').then((r) => {
        // Music mode may have been started again while this was on its way.
        if (r === 'sent' && this.saved.look?.kind !== 'mic') this.micMayBeOn = false;
      });
    }
    void this.send(this.lookBytes(look), 'look');
  }

  private lookBytes(look: Exclude<Look, { kind: 'mic' }>): f.Frame {
    switch (look.kind) {
      case 'solid': return f.solid(look.rgb);
      case 'pattern': return VERSIONS.pattern[this.v.pattern](look.id);
      case 'classic': return VERSIONS.classic[this.v.classic](look.id);
    }
  }

  private send(bytes: f.Frame, key: string): Promise<SendResult> {
    return this.conn.queue.send(bytes, { key });
  }
  private stream(bytes: f.Frame, key: string): void {
    void this.conn.queue.send(bytes, { key, gapMs: STREAM_GAP_MS });
  }
}
