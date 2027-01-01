import { message, RETRY_MS, StripConnection } from '../ble/connection';
import { DemoTransport, SimStrip } from '../ble/simulator';
import { bluetoothAvailable, BluetoothTransport, type Transport } from '../ble/transport';
import { itemFor, keyOf } from '../effects/catalogue';
import { Light } from '../light';
import { MIC_MODES } from '../protocol/micModes';
import { Store } from '../store/store';
import { ask, button, icon, iconButton, slider, type IconName } from './controls';
import type { Ctx, Page } from './context';
import { copyText, h, toast } from './dom';
import { fullScreenOnTap } from './fullscreen';
import { colourPage } from './pages/colour';
import { effectsPage, type EffectsPage } from './pages/effects';
import { musicPage } from './pages/music';
import { settingsPage } from './pages/settings';
import { timersPage } from './pages/timers';
import { stripView } from './strip';

const TABS: [id: IconName & string, name: string][] = [
  ['colour', 'Colour'], ['effects', 'Effects'], ['music', 'Music'], ['timers', 'Timers'], ['settings', 'Settings'],
];

export function startApp(root: HTMLElement): void {
  const store = new Store();
  const conn = new StripConnection();
  const sim = new SimStrip();
  const light = new Light(conn, store);
  const d = store.data;
  let demo: DemoTransport | null = null;
  let pages: Record<string, Page> = {};
  let tab = 'effects';

  const logSent = conn.queue.onSent;
  conn.queue.onSent = (f, error) => {
    logSent(f, error);
    if (!error) sim.apply(f);
  };
  conn.onRestored = () => light.restore();

  // --- Connecting ---

  const open = async (t: Transport) => {
    light.on = true;
    await conn.connect(t);
    if (d.onConnect === 'last') light.restore();
    light.onChange();
  };
  const connect = async (showAll: boolean) => {
    try {
      const t = await BluetoothTransport.pick(showAll);
      demo = null;
      build();
      await open(t);
      d.device = t.id;
      store.save();
    } catch (e) {
      conn.note(`Connect: ${message(e)}`);
      const cancelled = e instanceof Error && (e.name === 'NotFoundError' || /cancel/i.test(e.message));
      toast(cancelled ? 'No light was chosen. Tap Connect to try again.'
        : 'Could not connect. Close Lotus Lamp X, check the light has power, then try again.');
    }
  };
  /** Connects without showing the list, where the browser remembers the light. */
  const connectRemembered = async () => {
    const t = await BluetoothTransport.remembered(d.device).catch(() => null);
    if (!t || conn.state !== 'idle') return;
    try {
      await open(t);
    } catch {
      if (conn.state === 'idle') toast('Your light was not found. Check it has power, then tap Connect.');
    }
  };
  const connectDemo = async () => {
    demo = new DemoTransport();
    build();
    await open(demo).catch(() => {});
  };

  const ctx: Ctx = {
    store, conn, light,
    async play(item) {
      if (item.flashes && !d.flashOk) {
        const ok = await ask('This one may flash', 'Flashing lights can cause seizures in people with photosensitive epilepsy. Only go on if that is safe for everyone in the room.', 'Play it');
        if (!ok) return;
        d.flashOk = true;
      }
      d.recents = [item.key, ...d.recents.filter((k) => k !== item.key)].slice(0, 16);
      light.show(item.look);
    },
    disconnect() {
      light.halt();
      conn.disconnect();
      light.current = d.look;
    },
    isDemo: () => !!demo,
    setDemoPlugged(on) { demo?.setPlugged(on); if (on) void conn.reconnect(); render(); },
    rebuild() { build(); light.current = d.look; if (conn.state === 'ready') light.restore(); render(); },
    goTo(id) { tab = id; render(); },
  };

  // --- Welcome ---

  const address = h('textarea', { readonly: true, hidden: true, rows: 2, 'aria-label': 'Page address' });
  const welcome = h('main', { class: 'welcome' },
    ...(bluetoothAvailable() ? [
      h('h1', {}, 'Plug in your light and close Lotus Lamp X'),
      h('p', {}, 'The light talks to one app at a time. Then choose the name that starts with MELK. There is no PIN.'),
      button('Connect', () => void connect(false), 'primary'),
      h('div', { class: 'row' }, button('Show all devices', () => void connect(true), 'plain'), button('Try the demo', () => void connectDemo(), 'plain')),
    ] : [
      h('h1', {}, 'Open this page in Bluefy'),
      h('p', {}, 'This browser cannot use Bluetooth. On iPhone, install Bluefy from the App Store and open this address in it. On Android or a computer, use Chrome.'),
      button('Copy page address', () => void copyText(location.href, address), 'primary'), address,
      button('Try the demo', () => void connectDemo(), 'plain'),
    ]));

  // --- Frame around the pages ---

  const status = h('p', { class: 'status', role: 'status' });
  const now = h('p', { class: 'now' });
  const banner = h('div', { class: 'banner' });
  const main = h('main', {});
  const power = iconButton('power', 'Power', () => light.setPower(!light.on), 'power');
  const bright = slider({ label: 'Brightness', value: d.brightness, oninput: (v) => light.setBrightness(v) });
  const speed = slider({ label: 'Speed', value: d.speed, oninput: (v) => light.setSpeed(v) });
  const fx = () => pages.effects as EffectsPage;
  const effectRow = h('div', { class: 'dock-row' },
    iconButton('prev', 'Previous effect', () => fx().step(-1)), speed.el,
    iconButton('next', 'Next effect', () => fx().step(1)), iconButton('random', 'Random effect', () => fx().random()));
  const tabs = TABS.map(([id, name]) => ({ id, b: h('button', { type: 'button', onclick: () => {
    if (tab === id) scrollTo({ top: 0 });
    tab = id;
    render();
  } }, icon(id), name) }));
  const dock = h('footer', {}, effectRow, h('div', { class: 'dock-row' }, power, bright.el), h('nav', { 'aria-label': 'Screens' }, ...tabs.map((t) => t.b)));

  const lookName = (): string => {
    const l = light.current;
    if (!light.on) return 'Off';
    if (!l) return 'On';
    if (l.kind === 'mic') return `Strip listens, ${MIC_MODES.find((x) => x.id === l.mode)?.name ?? ''}`;
    const fixed: Partial<Record<typeof l.kind, string>> = {
      solid: 'One colour', music: 'Following the music', playlist: 'Favourites in turn', sunrise: 'Sunrise alarm', sleep: 'Fading out',
    };
    return fixed[l.kind] ?? itemFor(keyOf(l) ?? '', d)?.name ?? 'On';
  };

  function build(): void {
    pages = { colour: colourPage(ctx), effects: effectsPage(ctx), music: musicPage(ctx), timers: timersPage(ctx), settings: settingsPage(ctx) };
    main.replaceChildren(...Object.values(pages).map((p) => p.el));
    bright.set(d.brightness);
    speed.set(d.speed);
    shown = '';
  }

  let shown = '';
  function render(): void {
    const s = conn.state, inApp = s === 'ready' || s === 'reconnecting' || s === 'lost' || (s === 'connecting' && shown !== '');
    if (s === 'idle') { sim.on = false; shown = ''; }
    welcome.hidden = inApp;
    main.hidden = dock.hidden = !inApp;
    status.dataset.state = s;
    status.textContent = {
      idle: 'Not connected', connecting: 'Connecting…', ready: d.name || (conn.name ?? 'Connected').replace(/\s+/g, ' '),
      reconnecting: `Reconnecting, try ${conn.attempt} of ${RETRY_MS.length}`, lost: 'Connection lost',
    }[s];
    now.textContent = s === 'ready' ? lookName() : '';
    banner.hidden = s !== 'lost';
    if (s === 'lost') {
      banner.replaceChildren(h('p', {}, 'Check the light has power and is near your phone.'),
        h('div', { class: 'row' }, button('Start over', ctx.disconnect, 'plain'), button('Reconnect', () => void conn.reconnect(), 'primary')));
    }
    if (!inApp) return;
    power.setAttribute('aria-pressed', String(light.on));
    const effectOn = keyOf(light.current) !== null || light.current?.kind === 'playlist';
    effectRow.hidden = tab !== 'effects' || !effectOn;
    for (const t of tabs) {
      if (t.id === tab) t.b.setAttribute('aria-current', 'page'); else t.b.removeAttribute('aria-current');
      pages[t.id].el.hidden = t.id !== tab;
    }
    if (shown !== tab) { shown = tab; scrollTo({ top: 0 }); }
    pages[tab].update();
    document.documentElement.style.setProperty('--dock', `${dock.offsetHeight}px`);
  }

  // --- Keep the screen on ---

  let lock: WakeLockSentinel | null = null, locking = false;
  async function keepAwake(): Promise<void> {
    const want = d.keepAwake && conn.state === 'ready' && !document.hidden;
    if (!want) { void lock?.release().catch(() => {}); lock = null; return; }
    if (lock || locking || !('wakeLock' in navigator)) return;
    locking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } catch { /* Low battery or not allowed. Everything else still works. */ }
    locking = false;
  }

  const changed = () => { render(); void keepAwake(); };
  conn.onChange = changed;
  light.onChange = changed;
  document.addEventListener('visibilitychange', () => {
    void keepAwake();
    if (!document.hidden) light.takeBack();
    if (document.hidden) { light.handOver(); store.flush(); }
    // Phones freeze pages in the background, so try again as soon as this one is visible.
    else if (conn.state === 'lost') void conn.reconnect();
  });
  addEventListener('pagehide', () => { light.handOver(); store.flush(); });
  addEventListener('pageshow', () => light.takeBack());

  root.append(stripView(sim, d), h('header', {}, status, now), banner, welcome, main, dock, h('div', { id: 'toast', role: 'status' }));
  build();
  render();
  fullScreenOnTap(() => d.fullScreen && conn.state === 'ready');
  void connectRemembered();
  if (!store.persistent) toast('This browser is not saving settings. They will be lost when you close the page.');
}
