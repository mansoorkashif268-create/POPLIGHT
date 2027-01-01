import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandQueue, STREAM_GAP_MS } from '../src/ble/queue';
import * as f from '../src/protocol/frames';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function setup(writeMs = 5) {
  const q = new CommandQueue();
  const sent: { at: number; f: f.Frame }[] = [];
  let busy = 0;
  const t0 = Date.now();
  const write = async (x: f.Frame) => {
    expect(++busy).toBe(1);
    sent.push({ at: Date.now() - t0, f: x });
    await new Promise((r) => setTimeout(r, writeMs));
    busy--;
  };
  q.start(write);
  return { q, sent, write, cmds: () => sent.map((s) => s.f[2]) };
}

describe('command queue', () => {
  it('sends one at a time with at least 50 ms between commands', async () => {
    const { q, sent } = setup();
    for (let i = 0; i < 5; i++) void q.send(f.scene(i));
    await vi.runAllTimersAsync();
    expect(sent.map((s) => s.f[3])).toEqual([0, 1, 2, 3, 4]);
    for (let i = 1; i < sent.length; i++) expect(sent[i].at - sent[i - 1].at).toBeGreaterThanOrEqual(50);
  });

  it('keeps the gap even if a command arrives just after the last one finished', async () => {
    const { q, sent } = setup();
    void q.send(f.scene(1));
    await vi.advanceTimersByTimeAsync(20);
    void q.send(f.scene(2));
    await vi.runAllTimersAsync();
    expect(sent[1].at).toBeGreaterThanOrEqual(50);
  });

  it('a two-second drag stays at 10 per second, never piles up, and ends on the final value', async () => {
    const { q, sent } = setup();
    for (let i = 0; i <= 100; i++) {
      void q.send(f.brightness(i), { key: 'brightness', gapMs: STREAM_GAP_MS });
      expect(q.waiting).toBeLessThanOrEqual(1);
      await vi.advanceTimersByTimeAsync(20);
    }
    await vi.runAllTimersAsync();
    expect(sent.length).toBeLessThanOrEqual(21);
    expect(sent.at(-1)!.f[3]).toBe(100);
  });

  it('two sliders moving together both get through', async () => {
    const { q, cmds } = setup();
    for (let i = 0; i < 50; i++) {
      void q.send(f.brightness(i), { key: 'b', gapMs: 100 });
      void q.send(f.speed(i), { key: 's', gapMs: 100 });
      await vi.advanceTimersByTimeAsync(20);
    }
    expect(cmds().filter((c) => c === 1).length).toBeGreaterThan(3);
    expect(cmds().filter((c) => c === 2).length).toBeGreaterThan(3);
  });

  it('does not move a replaced command ahead of a one-off command', async () => {
    const { q, sent } = setup();
    void q.send(f.scene(0));
    const old = q.send(f.brightness(1), { key: 'b' });
    void q.send(f.scene(1));
    void q.send(f.brightness(2), { key: 'b' });
    await vi.runAllTimersAsync();
    expect(await old).toBe('superseded');
    expect(sent.map((s) => [s.f[2], s.f[3]])).toEqual([[0x31, 0], [0x31, 1], [1, 2]]);
  });

  it('power goes first', async () => {
    const { q, cmds } = setup();
    for (let i = 0; i < 4; i++) void q.send(f.scene(i));
    void q.send(f.powerOff(), { urgent: true, key: 'power' });
    await vi.runAllTimersAsync();
    expect(cmds()[1]).toBe(0x04);
  });

  it('stop drops what is waiting, and nothing is sent afterwards', async () => {
    const { q, sent } = setup();
    void q.send(f.scene(1));
    const waiting = q.send(f.scene(2));
    q.stop();
    await vi.runAllTimersAsync();
    expect(await waiting).toBe('dropped');
    expect(await q.send(f.scene(3))).toBe('dropped');
    expect(sent.length).toBe(1);
  });

  it('reports a write that never finishes', async () => {
    const q = new CommandQueue();
    q.onFault = vi.fn(() => q.stop());
    q.start(() => new Promise(() => {}));
    const r = q.send(f.powerOn());
    await vi.runAllTimersAsync();
    expect(await r).toBe('failed');
    expect(q.onFault).toHaveBeenCalledOnce();
  });

  it('refuses blocked commands from any caller', async () => {
    const { q, sent } = setup();
    await expect(q.send(Uint8Array.from([0x7e, 7, 0x87, 0, 0, 0, 0, 0, 0xef]))).rejects.toThrow(/factory reset/);
    expect(sent.length).toBe(0);
  });
});
