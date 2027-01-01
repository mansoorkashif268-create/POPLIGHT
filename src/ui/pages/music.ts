import { MusicEngine } from '../../audio/engine';
import { SOURCES } from '../../audio/sources';
import { PALETTES, STYLE_INFO } from '../../audio/styles';
import { itemFor } from '../../effects/catalogue';
import { MIC_MODES } from '../../protocol/micModes';
import { MUSIC_STYLES } from '../../store/store';
import { button, choices, preview, slider } from '../controls';
import type { Ctx, Page } from '../context';
import { h, toast } from '../dom';

export function musicPage(ctx: Ctx): Page {
  const { store, light } = ctx;
  const d = store.data, m = d.music;
  let engine: MusicEngine | null = null;
  let starting = false;

  if (m.source === 'tab' && !SOURCES.tab.supported()) m.source = 'strip';
  const sources = [
    { id: 'strip', text: 'Strip listens' },
    { id: 'phone', text: 'Phone listens' },
    ...(SOURCES.tab.supported() ? [{ id: 'tab', text: 'Computer audio' }] : []),
    { id: 'headphones', text: 'Headphones' },
  ];
  let source = m.source;
  const pickSource = choices('How to follow the music', sources, () => source, (id) => {
    source = id;
    if (id !== 'headphones') { m.source = id; store.save(); }
    if (light.current?.kind === 'music' || (light.current?.kind === 'mic' && id !== 'strip')) light.stopListening();
    draw();
  }, 'chips even');

  const body = h('div', { class: 'stack' });
  const startStop = button('', () => void toggleMusic(), 'primary');

  const running = () => (source === 'strip' ? light.current?.kind === 'mic' : light.current?.kind === 'music');

  async function toggleMusic(): Promise<void> {
    if (running()) return light.stopListening();
    if (source === 'strip') return light.show({ kind: 'mic', mode: d.micMode });
    if (starting) return;
    starting = true;
    try {
      const e = await MusicEngine.start(SOURCES[source as 'phone' | 'tab'], d);
      engine = e;
      e.onEnded = () => {
        if (light.current?.kind !== 'music') return;
        // The phone may cut the microphone in the background. The strip can carry on listening.
        if (document.hidden) return light.show({ kind: 'mic', mode: d.micMode });
        light.stopListening();
        toast('The sound stopped. Tap Start to listen again.');
      };
      light.playMusic(e);
    } catch (e) {
      const denied = e instanceof Error && e.name === 'NotAllowedError';
      toast(source === 'tab' ? (e instanceof Error && !denied ? e.message : 'Sharing was cancelled.')
        : denied ? 'The microphone was not allowed. Allow it for Bluefy in the iPhone Settings app, or use Strip listens.'
        : 'This phone could not open its microphone here. Use Strip listens.');
    } finally { starting = false; }
  }

  // --- Strip listens ---
  const strip = () => [
    h('p', {}, 'The strip\'s own microphone hears the room. It works with any app or speaker, even with your phone locked.'),
    startStop,
    choices('Mode', MIC_MODES.map((x) => ({ id: String(x.id), text: x.name })), () => String(d.micMode), (id) => {
      d.micMode = Number(id);
      store.save();
      if (light.current?.kind === 'mic') light.show({ kind: 'mic', mode: d.micMode });
    }, 'chips pairs').el,
    slider({ label: 'Sensitivity', value: d.sensitivity, oninput: (v) => light.setSensitivity(v) }).el,
    h('p', { class: 'soft' }, 'For a calmer light, lower the sensitivity and the brightness. Some modes can flash quickly. Keep the control box near the speaker.'),
    h('details', {}, h('summary', {}, 'The light is not reacting'),
      h('p', {}, 'Raise the sensitivity, move the speaker closer and clap next to the control box. If nothing changes, try Phone listens.')),
  ];

  // --- Phone or computer ---
  const meter = { bass: h('i', {}), mids: h('i', {}), highs: h('i', {}) };
  const beatDot = h('b', {});
  const meterEl = h('div', { class: 'meter', 'aria-hidden': 'true' },
    ...(['bass', 'mids', 'highs'] as const).map((k) => h('div', {}, meter[k], h('span', {}, { bass: 'Bass', mids: 'Voice', highs: 'Treble' }[k]))), beatDot);
  let seen = 0;
  const animate = () => {
    if (light.current?.kind !== 'music' || !engine) { meterEl.classList.remove('live'); return; }
    requestAnimationFrame(animate);
    const f = engine.now;
    for (const k of ['bass', 'mids', 'highs'] as const) meter[k].style.transform = `scaleY(${Math.max(0.03, f[k])})`;
    if (f.beats !== seen) { seen = f.beats; beatDot.classList.remove('hit'); void beatDot.offsetWidth; beatDot.classList.add('hit'); }
  };

  const phone = () => {
    const about = h('p', { class: 'soft' });
    const palettes = choices('Colours', Object.keys(PALETTES).map((p) => ({ id: p, text: p })), () => m.palette, (p) => { m.palette = p; store.save(); });
    [...palettes.el.children].forEach((b, i) => b.prepend(preview({ colours: Object.values(PALETTES)[i], motion: 'still' })));
    const note = () => {
      about.textContent = `${STYLE_INFO[m.style].about}.${m.style === 'live' ? ' Uses your favourite patterns if you have two or more.' : ''}`;
      palettes.el.hidden = m.style === 'pulse' || m.style === 'live';
    };
    note();
    const save = <K extends 'intensity' | 'smoothness' | 'delay'>(k: K) => (v: number) => { m[k] = v; store.save(); };
    return [
      h('p', {}, source === 'tab'
        ? 'Clean sound straight from a browser tab. This one works with headphones. Choose a tab and switch on its audio.'
        : 'Smoother and gentler than the strip\'s microphone. Play out loud. If you leave the app, the strip\'s microphone takes over.'),
      source === 'phone' ? h('p', { class: 'soft' }, 'On iPhone, opening the microphone may pause or quieten music playing on the same phone. If it does, press play again, or use Strip listens.') : '',
      startStop, meterEl,
      choices('Style', MUSIC_STYLES.map((s) => ({ id: s, text: STYLE_INFO[s].name })), () => m.style, (s) => { m.style = s; store.save(); note(); }, 'chips pairs').el,
      about, palettes.el,
      slider({ label: 'Intensity', value: m.intensity, oninput: save('intensity') }).el,
      slider({ label: 'Smoothness', value: m.smoothness, oninput: save('smoothness') }).el,
      slider({ label: 'Delay', value: m.delay, max: 300, step: 10, show: (v) => `${v} ms`, oninput: save('delay') }).el,
      h('p', { class: 'soft' }, 'Sound is only measured on this device. Nothing is recorded or sent.'),
    ];
  };

  // --- Headphones ---
  let taps: number[] = [];
  const headphones = () => {
    const tempo = slider({ label: 'Tempo', value: d.bpm, min: 40, max: 180, show: (v) => `${v} BPM`, oninput: (v) => { d.bpm = v; store.save(); } });
    const tap = button('Tap along to the beat', () => {
      const now = performance.now();
      if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
      taps = [...taps.slice(-7), now];
      if (taps.length < 4) return;
      const bpm = Math.round(60000 / ((now - taps[0]) / (taps.length - 1)));
      d.bpm = Math.min(180, Math.max(40, bpm));
      tempo.set(d.bpm);
      store.save();
      const pulse = itemFor('e:pulse', d)!;
      light.show(pulse.look); // Starts again on this tap, so it lands on the beat.
    }, 'primary');
    return [
      h('p', {}, 'Nothing can hear your headphones on iPhone, so the light cannot follow the song. These moods go well with quiet listening instead.'),
      h('div', { class: 'grid' }, ...['e:aurora', 'e:ocean', 'e:candle', 'e:breathing', 'e:sunset', 'e:lava'].map((k) => {
        const item = itemFor(k, d)!;
        return h('div', { class: 'tile', 'data-key': k }, h('button', { type: 'button', class: 'start', onclick: () => void ctx.play(item) },
          preview(item), h('span', { class: 'name' }, item.name)));
      })),
      h('h2', {}, 'Match the tempo yourself'),
      h('p', {}, 'Tap four times or more in time with the song. The light pulses in your chosen colour at that speed. It will drift, so tap again now and then.'),
      tap, tempo.el,
    ];
  };

  function draw(): void {
    body.replaceChildren(...(source === 'strip' ? strip() : source === 'headphones' ? headphones() : phone()));
    update();
  }
  function update(): void {
    const on = running();
    startStop.textContent = on ? 'Stop' : 'Start listening';
    startStop.classList.toggle('on', on);
    if (light.current?.kind !== 'music') engine = null;
    else if (!meterEl.classList.contains('live')) { meterEl.classList.add('live'); requestAnimationFrame(animate); }
    const key = light.current?.kind === 'effect' ? `e:${light.current.id}` : '';
    body.querySelectorAll<HTMLElement>('.tile').forEach((t) => t.firstElementChild!.setAttribute('aria-pressed', String(t.dataset.key === key)));
  }
  const el = h('div', { class: 'page' }, pickSource.el, body);
  draw();
  return { el, update };
}
