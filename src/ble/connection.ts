import { startup, toHex } from '../protocol/frames';
import { CommandQueue } from './queue';
import { sleep, withTimeout } from './timing';
import type { Transport } from './transport';

export type ConnState = 'idle' | 'connecting' | 'ready' | 'reconnecting' | 'lost';

export const RETRY_MS = [1000, 2000, 4000, 8000];
const IDLE_MS = 20000;
const LOG_MAX = 300;

/** Owns the link: connecting, the start-up sequence, keep-alive and automatic reconnects. */
export class StripConnection {
  readonly queue = new CommandQueue();
  readonly log: string[] = [];
  state: ConnState = 'idle';
  attempt = 0;
  onChange: () => void = () => {};
  /** Called after an automatic or manual reconnect, to put the last look back. */
  onRestored: () => void = () => {};

  private transport: Transport | null = null;
  /** Goes up whenever older work in progress must be ignored. */
  private gen = 0;
  private keepAliveTimer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    this.queue.onSent = (f, error) =>
      this.note(`${error ? 'FAILED' : 'sent'} ${toHex(f)}${error ? ` (${message(error)})` : ''}`);
    this.queue.onFault = (reason) => {
      this.note(reason);
      this.lost(this.gen);
    };
  }

  get name(): string | null { return this.transport?.name ?? null; }

  note(text: string): void {
    this.log.push(`${new Date().toISOString().slice(11, 23)} ${text}`);
    if (this.log.length > LOG_MAX) this.log.shift();
  }

  async connect(transport: Transport): Promise<void> {
    this.disconnect();
    this.transport = transport;
    const gen = this.gen;
    this.set('connecting');
    try {
      await this.open(gen);
    } catch (e) {
      if (gen === this.gen) this.set('idle');
      throw e;
    }
  }

  async reconnect(): Promise<void> {
    if (!this.transport || this.state === 'ready' || this.state === 'connecting') return;
    const gen = ++this.gen;
    this.set('connecting');
    try {
      await this.open(gen);
      this.onRestored();
    } catch {
      if (gen === this.gen) this.set('lost');
    }
  }

  disconnect(): void {
    this.gen++;
    this.dropLink();
    if (this.state !== 'idle') this.set('idle');
  }

  private async open(gen: number): Promise<void> {
    const t = this.transport!;
    try {
      await t.open(() => this.lost(gen));
      if (gen !== this.gen) throw new Error('Cancelled');
      this.queue.start((f) => t.write(f));
      for (const f of startup()) {
        const result = await this.queue.send(f, { gapMs: 100 });
        if (result !== 'sent') throw new Error('The light did not accept the start-up message');
      }
      if (gen !== this.gen) throw new Error('Cancelled');
    } catch (e) {
      this.note(`Connection failed: ${message(e)}`);
      // A newer attempt may already be using the link; leave that one alone.
      if (gen === this.gen) this.dropLink();
      else if (t !== this.transport || this.state === 'idle') t.close();
      throw e;
    }
    this.startKeepAlive(t);
    this.set('ready');
  }

  private dropLink(): void {
    clearInterval(this.keepAliveTimer);
    this.queue.stop();
    this.transport?.close();
  }

  private lost(gen: number): void {
    if (gen !== this.gen) return;
    const wasReady = this.state === 'ready';
    this.dropLink(); // While still connecting, this makes the attempt in progress fail.
    if (wasReady) void this.retry(gen);
  }

  private async retry(gen: number): Promise<void> {
    for (const [i, wait] of RETRY_MS.entries()) {
      this.attempt = i + 1;
      this.set('reconnecting');
      await sleep(wait);
      if (gen !== this.gen) return;
      try {
        await this.open(gen);
        this.onRestored();
        return;
      } catch {
        if (gen !== this.gen) return;
      }
    }
    this.set('lost');
  }

  private startKeepAlive(t: Transport): void {
    clearInterval(this.keepAliveTimer);
    if (!t.keepAlive) return;
    this.keepAliveTimer = setInterval(() => {
      if (Date.now() - this.queue.lastActivity < IDLE_MS) return;
      void this.queue.exclusive(async () => {
        try {
          await withTimeout(t.keepAlive!(), 3000, 'Keep-alive');
        } catch (e) {
          // Some browsers may not allow the read. That alone is no reason to drop a working link.
          this.note(`Keep-alive turned off: ${message(e)}`);
          clearInterval(this.keepAliveTimer);
        }
      });
    }, 5000);
  }

  private set(s: ConnState): void {
    this.state = s;
    this.note(`Status: ${s}${s === 'reconnecting' ? ` (try ${this.attempt})` : ''}`);
    this.onChange();
  }
}

export const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
