import type { Frame } from '../protocol/frames';
import { whyUnsafe } from '../protocol/safety';
import { sleep, TimeoutError, withTimeout } from './timing';

export type SendResult = 'sent' | 'superseded' | 'dropped' | 'failed';

export interface SendOptions {
  /** Only the newest waiting command with the same key is kept. */
  key?: string;
  /** Goes ahead of everything that is waiting. */
  urgent?: boolean;
  /** Quiet time after this command. 50 ms by default. */
  gapMs?: number;
}

interface Item {
  run: () => Promise<unknown>;
  opts: SendOptions;
  done: (r: SendResult) => void;
}

export const GAP_MS = 50;
export const STREAM_GAP_MS = 100;
const STALL_MS = 4000;

/** The only path to the light. One operation at a time, with a pause after each. */
export class CommandQueue {
  /** An operation never finished, or several failed in a row: the link is no good. */
  onFault: (reason: string) => void = () => {};
  onSent: (f: Frame, error?: unknown) => void = () => {};
  lastActivity = 0;

  private items: Item[] = [];
  private write: ((f: Frame) => Promise<void>) | null = null;
  private session = 0;
  private running = false;
  private failures = 0;

  get waiting(): number { return this.items.length; }

  start(write: (f: Frame) => Promise<void>): void {
    this.stop();
    this.write = write;
    this.failures = 0;
  }

  stop(): void {
    this.session++;
    this.running = false;
    this.write = null;
    this.clear();
  }

  clear(): void {
    const old = this.items;
    this.items = [];
    old.forEach((i) => i.done('dropped'));
  }

  /** Forgets a waiting command. */
  cancel(key: string): void {
    const at = this.items.findIndex((i) => i.opts.key === key);
    if (at >= 0) this.items.splice(at, 1)[0].done('dropped');
  }

  send(frame: Frame, opts: SendOptions = {}): Promise<SendResult> {
    const problem = whyUnsafe(frame);
    if (problem) return Promise.reject(new Error(problem));
    return this.add(async () => {
      try {
        await withTimeout(this.write!(frame), STALL_MS, 'Sending');
        this.onSent(frame);
      } catch (e) {
        this.onSent(frame, e);
        throw e;
      }
    }, opts);
  }

  /** Runs something else on the link (such as the keep-alive read) without overlapping a write. */
  exclusive(run: () => Promise<unknown>): Promise<SendResult> {
    return this.add(run, {});
  }

  private add(run: Item['run'], opts: SendOptions): Promise<SendResult> {
    if (!this.write) return Promise.resolve('dropped');
    return new Promise((done) => {
      this.insert({ run, opts, done });
      void this.pump();
    });
  }

  private insert(item: Item): void {
    const { key, urgent } = item.opts;
    const old = key === undefined ? -1 : this.items.findIndex((i) => i.opts.key === key);
    if (old >= 0) {
      this.items[old].done('superseded');
      // Keep the place in line, so two busy sliders cannot starve each other. But never move ahead
      // of a one-off command that was asked for in between.
      if (!urgent && this.items.slice(old + 1).every((i) => i.opts.key !== undefined)) {
        this.items[old] = item;
        return;
      }
      this.items.splice(old, 1);
    }
    if (urgent) {
      const at = this.items.findIndex((i) => !i.opts.urgent);
      this.items.splice(at < 0 ? this.items.length : at, 0, item);
    } else {
      this.items.push(item);
    }
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const session = this.session;
    while (session === this.session && this.items.length) {
      const item = this.items.shift()!;
      let fault = '';
      try {
        await item.run();
        item.done('sent');
        this.failures = 0;
      } catch (e) {
        item.done('failed');
        if (e instanceof TimeoutError) fault = 'The light stopped answering';
        else if (++this.failures >= 3) fault = 'Several commands failed in a row';
      }
      if (session !== this.session) return;
      this.lastActivity = Date.now();
      if (fault) {
        this.onFault(fault);
        if (session !== this.session) return;
      }
      await sleep(item.opts.gapMs ?? GAP_MS);
    }
    if (session === this.session) this.running = false;
  }
}
