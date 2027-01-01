import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StripConnection } from '../src/ble/connection';
import type { Transport } from '../src/ble/transport';
import { Light } from '../src/light';
import { toHex, type Frame } from '../src/protocol/frames';
import { Store } from '../src/store/store';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

class FakeTransport implements Transport {
  name = 'MELK-OA10 F0';
  plugged = true;
  opens = 0;
  reads = 0;
  sent: Frame[] = [];
  lost: (() => void) | null = null;
  async open(onLost: () => void) {
    this.opens++;
    if (!this.plugged) throw new Error('unreachable');
    this.lost = onLost;
  }
  async write(f: Frame) {
    if (!this.lost) throw new Error('closed');
    this.sent.push(f);
  }
  async keepAlive() { this.reads++; }
  close() { this.lost = null; }
  unplug() { this.plugged = false; const l = this.lost; this.lost = null; l?.(); }
  hex() { return this.sent.map(toHex); }
}

const noStorage = () => { throw new Error('blocked'); };

async function setup() {
  const conn = new StripConnection();
  const store = new Store(noStorage);
  const light = new Light(conn, store);
  conn.onRestored = () => light.restore();
  const t = new FakeTransport();
  const p = conn.connect(t);
  await vi.advanceTimersByTimeAsync(500);
  await p;
  const settle = async () => { await vi.advanceTimersByTimeAsync(1000); };
  return { conn, store, light, t, settle };
}
const RED = '7E 07 05 03 FF 00 00 10 EF';
const red = { kind: 'solid', rgb: { r: 255, g: 0, b: 0 } } as const;

describe('connection', () => {
  it('sends the start-up sequence and nothing else', async () => {
    const { conn, t } = await setup();
    expect(conn.state).toBe('ready');
    expect(t.hex()).toEqual(['7E 07 83', '7E 04 04 F0 00 01 FF 00 EF']);
  });

  it('reconnects after being unplugged and restores the look', async () => {
    const { conn, light, t, settle } = await setup();
    light.show(red);
    light.setBrightness(40);
    await settle();
    t.unplug();
    expect(conn.state).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(1500);
    t.plugged = true;
    t.sent = [];
    await vi.advanceTimersByTimeAsync(2500);
    expect(conn.state).toBe('ready');
    expect(t.hex()).toContain(RED);
    expect(t.hex()).toContain('7E 00 01 28 00 00 00 00 EF');
  });

  it('gives up after four tries, then the button works', async () => {
    const { conn, light, t } = await setup();
    light.show(red);
    t.unplug();
    await vi.advanceTimersByTimeAsync(14900);
    expect(conn.state).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(200);
    expect(conn.state).toBe('lost');
    expect(t.opens).toBe(5);
    t.plugged = true;
    t.sent = [];
    void conn.reconnect();
    await vi.advanceTimersByTimeAsync(1000);
    expect(conn.state).toBe('ready');
    expect(t.hex()).toContain(RED);
  });

  it('stays off after a reconnect if it was off', async () => {
    const { light, t, settle } = await setup();
    light.setPower(false);
    await settle();
    t.unplug();
    t.plugged = true;
    await vi.advanceTimersByTimeAsync(2500);
    expect(t.hex().at(-1)).toBe('7E 07 04 00 01 00 02 01 EF');
  });

  it('does not reconnect after the user disconnects, even mid-retry', async () => {
    const { conn, t } = await setup();
    t.unplug();
    conn.disconnect();
    t.plugged = true;
    await vi.advanceTimersByTimeAsync(30000);
    expect(conn.state).toBe('idle');
    expect(t.opens).toBe(1);
  });

  it('reads as a keep-alive only after 20 quiet seconds', async () => {
    const { t } = await setup();
    await vi.advanceTimersByTimeAsync(15000);
    expect(t.reads).toBe(0);
    await vi.advanceTimersByTimeAsync(11000);
    expect(t.reads).toBe(1);
  });
});

describe('light', () => {
  it('starts the microphone, mode and sensitivity in order, then goes back to the earlier look', async () => {
    const { light, t, settle } = await setup();
    light.show(red);
    await settle();
    t.sent = [];
    light.show({ kind: 'mic', mode: 0x82 });
    light.show({ kind: 'mic', mode: 0x83 }); // Changing mode must not forget the earlier look.
    await settle();
    expect([...new Set(t.hex())]).toEqual([
      '7E 07 07 01 FF FF FF 00 EF', '7E 07 03 83 04 FF FF 00 EF', '7E 07 06 32 FF FF FF 00 EF',
    ]);
    t.sent = [];
    light.stopListening();
    await settle();
    expect(t.hex()).toEqual(['7E 07 07 00 FF FF FF 00 EF', RED]);
  });

  it('turns the microphone off when something else starts', async () => {
    const { light, t, settle } = await setup();
    light.show({ kind: 'mic', mode: 0x80 });
    await settle();
    t.sent = [];
    light.show({ kind: 'pattern', id: 1 });
    await settle();
    expect(t.hex()).toEqual(['7E 07 07 00 FF FF FF 00 EF', '7E 07 03 01 06 FF FF 00 EF', '7E 00 02 32 00 00 00 00 EF']);
  });

  it('power off leaves nothing waiting that could turn the light back on', async () => {
    const { light, t, settle } = await setup();
    light.show(red);
    light.setBrightness(10);
    light.setSpeed(10);
    light.setPower(false);
    await settle();
    expect(t.hex().at(-1)).toBe('7E 07 04 00 01 00 02 01 EF');
  });

  it('uses the version the user chose', async () => {
    const { light, store, t, settle } = await setup();
    store.data.versions.pattern = 'B';
    light.show({ kind: 'pattern', id: 1 });
    await settle();
    expect(t.hex()).toContain('7E 07 03 01 FF FF FF 00 EF');
  });

  it('an app effect sends 10 or fewer a second and stops completely when something else starts', async () => {
    const { light, t, settle } = await setup();
    light.show({ kind: 'effect', id: 'neon' });
    await settle();
    t.sent = [];
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.sent.length).toBeGreaterThan(20);
    expect(t.sent.length).toBeLessThanOrEqual(51);
    light.show(red);
    await settle();
    t.sent = [];
    await vi.advanceTimersByTimeAsync(3000);
    expect(t.sent.length).toBe(0);
  });

  it('music stops its engine and goes back to the earlier look', async () => {
    const { light, store, t, settle } = await setup();
    light.show(red);
    const stop = vi.fn();
    light.playMusic({ tick: (_, out) => out.colour({ r: 0, g: 0, b: 255 }), stop });
    await settle();
    expect(t.hex()).toContain('7E 07 05 03 00 00 FF 10 EF');
    expect(store.data.look).toEqual(red); // A reload must not try to resume music.
    light.stopListening();
    await settle();
    expect(stop).toHaveBeenCalledOnce();
    expect(t.hex().at(-1)).toBe(RED);
  });

  it('switching between the two kinds of music still remembers the earlier look', async () => {
    const { light, t, settle } = await setup();
    light.show(red);
    light.show({ kind: 'mic', mode: 0x80 });
    await settle();
    light.playMusic({ tick: () => {} });
    await settle();
    expect(t.hex().at(-1)).toBe('7E 07 07 00 FF FF FF 00 EF');
    light.show({ kind: 'mic', mode: 0x81 });
    light.stopListening();
    await settle();
    expect(t.hex().at(-1)).toBe(RED);
  });

  it('a running effect pauses while off and carries on after a reconnect', async () => {
    const { light, t, settle } = await setup();
    light.show({ kind: 'effect', id: 'aurora' });
    await settle();
    light.setPower(false);
    await settle();
    t.sent = [];
    await settle();
    expect(t.sent.length).toBe(0);
    light.setPower(true);
    await settle();
    t.unplug();
    t.plugged = true;
    await vi.advanceTimersByTimeAsync(2500);
    t.sent = [];
    await settle();
    expect(t.sent.length).toBeGreaterThan(2);
  });

  it('hands over to the light when the app goes away, and takes back after', async () => {
    const { light, t, settle } = await setup();
    light.show({ kind: 'effect', id: 'aurora' });
    await settle();
    t.sent = [];
    light.handOver();
    light.handOver();
    await vi.advanceTimersByTimeAsync(300);
    expect(t.hex().slice(-2)).toEqual(['7E 07 03 CA 06 FF FF 00 EF', '7E 00 02 0F 00 00 00 00 EF']);
    t.sent = [];
    await settle();
    expect(t.sent.length).toBe(0);
    t.unplug(); // Dropping out while away must bring the pattern back, not the app effect.
    t.plugged = true;
    await vi.advanceTimersByTimeAsync(3000);
    expect(t.hex()).toContain('7E 07 03 CA 06 FF FF 00 EF');
    t.sent = [];
    light.takeBack();
    await settle();
    expect(t.sent.length).toBeGreaterThan(2);
    expect(t.sent.every((x) => x[2] === 5)).toBe(true);
  });

  it('phone music hands over to the strip microphone and switches it off again', async () => {
    const { light, t, settle } = await setup();
    light.playMusic({ tick: (_, out) => out.colour({ r: 0, g: 0, b: 255 }) });
    await settle();
    t.sent = [];
    light.handOver();
    await settle();
    expect(t.hex()).toContain('7E 07 07 01 FF FF FF 00 EF');
    t.sent = [];
    light.takeBack();
    await settle();
    expect(t.hex()).toEqual(['7E 07 07 00 FF FF FF 00 EF', '7E 07 05 03 00 00 FF 10 EF']);
  });

  it('leaves looks alone that the light already runs', async () => {
    const { light, t, settle } = await setup();
    light.show({ kind: 'pattern', id: 5 });
    await settle();
    t.sent = [];
    light.handOver();
    await settle();
    expect(t.sent.length).toBe(0);
  });

  it('sleep fade ends with the light off', async () => {
    const { light, t, settle } = await setup();
    light.show({ kind: 'sleep', at: Date.now() + 60000, minutes: 1, from: '#ff8800' });
    await vi.advanceTimersByTimeAsync(61000);
    await settle();
    expect(light.on).toBe(false);
    expect(t.hex().at(-1)).toBe('7E 07 04 00 01 00 02 01 EF');
  });

  it('the playlist moves on and restores its pattern after a reconnect', async () => {
    const { light, store, t } = await setup();
    store.data.favourites = ['p:5', 'e:aurora', 'p:9'];
    store.data.playlist.every = 10;
    light.show({ kind: 'playlist' });
    await vi.advanceTimersByTimeAsync(11000);
    const patterns = () => t.sent.filter((x) => x[2] === 3).map((x) => x[3]);
    expect(patterns()).toEqual([5, 9]);
    t.unplug();
    t.plugged = true;
    t.sent = [];
    await vi.advanceTimersByTimeAsync(2500);
    expect(patterns()).toEqual([9]);
  });
});

describe('store', () => {
  const fake = (text: string | null) => () => ({ getItem: () => text, setItem: () => {} }) as unknown as Storage;
  it('works without storage', () => {
    const s = new Store(noStorage);
    expect(s.persistent).toBe(false);
    expect(s.data.brightness).toBe(100);
  });
  it('ignores damaged or invalid data', () => {
    expect(new Store(fake('{oops')).data.brightness).toBe(100);
    const d = new Store(fake('{"brightness":900,"speed":20,"versions":{"pattern":"Z","speed":"B"},"look":{"kind":"solid"}}')).data;
    expect(d).toMatchObject({ brightness: 100, speed: 20, look: null, versions: { pattern: 'A', speed: 'B' } });
  });
  it('backs up and restores, and refuses other files', () => {
    const a = new Store(noStorage), b = new Store(noStorage);
    a.data.favourites = ['p:5'];
    a.data.look = { kind: 'effect', id: 'aurora' };
    a.data.timers.on.hour = 6;
    a.data.custom = [{ id: '1', name: 'Mine', colours: ['#ff0000', '#00ff00'], style: 'fade', hold: 1, fade: 2 }];
    expect(b.restore(a.backup())).toBe(true);
    expect(b.data).toEqual(a.data);
    expect(b.restore('{"brightness":5}')).toBe(false);
    expect(b.restore('nope')).toBe(false);
  });
});
