import { message, RETRY_MS, StripConnection } from '../ble/connection';
import { DemoTransport, SimStrip } from '../ble/simulator';
import { bluetoothAvailable, BluetoothTransport } from '../ble/transport';
import { Light } from '../light';
import { MIC_MODES } from '../protocol/micModes';
import { parseHex, rawWarning, whyUnsafe } from '../protocol/safety';
import { VERSIONS, type VersionId, type Versioned } from '../protocol/versions';
import { toHex, type Rgb } from '../protocol/frames';
import { Store } from '../store/store';
import { copyText, h, toast } from './dom';
import { stripView } from './strip';

const TEST_PATTERN = 1; // Magic Forward
const TEST_CLASSIC = 0x8a; // Crossfade 7 Colors: slow, no flashing

interface Test {
  id: string;
  label: string;
  question: string;
  /** Which disputed command this test uses, if any. */
  uses?: Versioned;
  control: () => HTMLElement;
  /** Asked when the answer is no. */
  saw?: readonly string[];
}

export function startTestPage(root: HTMLElement): void {
  const store = new Store();
  const conn = new StripConnection();
  const sim = new SimStrip();
  const light = new Light(conn, store);
  let demo: DemoTransport | null = null;

  const logSent = conn.queue.onSent;
  conn.queue.onSent = (f, error) => {
    logSent(f, error);
    if (!error) sim.apply(f);
  };
  conn.onRestored = () => light.restore();

  // --- Small building blocks ---

  const button = (text: string, onclick: () => void, cls = '') =>
    h('button', { type: 'button', class: cls, onclick }, text);

  /** Controls that only make sense while connected. */
  const live: (HTMLButtonElement | HTMLInputElement | HTMLSelectElement)[] = [];
  const needsLight = <T extends HTMLButtonElement | HTMLInputElement | HTMLSelectElement>(el: T): T => {
    live.push(el);
    return el;
  };
  const act = (text: string, onclick: () => void, cls = 'act') => needsLight(button(text, onclick, cls));

  const slider = (label: string, value: number, low: string, high: string, oninput: (v: number) => void) => {
    const out = h('output', {}, `${value}`);
    const input = needsLight(h('input', {
      type: 'range', min: 0, max: 100, value, 'aria-label': label,
      oninput: () => { out.textContent = input.value; oninput(Number(input.value)); },
    }));
    return h('div', { class: 'slider' }, h('span', {}, low), input, h('span', {}, high), out);
  };

  // --- Connection ---

  const fail = (e: unknown) => {
    const cancelled = e instanceof Error && (e.name === 'NotFoundError' || /cancel/i.test(e.message));
    conn.note(`Connect: ${message(e)}`);
    toast(cancelled
      ? 'No light was chosen. Tap Connect to try again.'
      : 'Could not connect. Close Lotus Lamp X and nRF Connect fully, check the light has power, then try again.');
  };
  const connect = async (showAll: boolean) => {
    try {
      const t = await BluetoothTransport.pick(showAll);
      demo = null;
      light.on = true;
      await conn.connect(t);
    } catch (e) { fail(e); }
  };
  const connectDemo = async () => {
    demo = new DemoTransport();
    light.on = true;
    try { await conn.connect(demo); } catch (e) { fail(e); }
  };

  const status = h('span', { class: 'status', role: 'status' });
  const power = needsLight(h('button', {
    type: 'button', class: 'power', onclick: () => { light.setPower(!light.on); render(); },
  }));
  const connectBox = h('div', { class: 'connect' });

  function renderConnect(): void {
    const s = conn.state;
    const kids: (Node | string)[] = [];
    if (s === 'idle' && bluetoothAvailable()) {
      kids.push(
        h('p', {}, 'Before you start: plug the light in, then fully close Lotus Lamp X and nRF Connect. The light accepts one app at a time.'),
        button('Connect to my light', () => void connect(false), 'primary'),
        h('p', { class: 'small' }, 'Choose the name that starts with MELK. No PIN is needed.'),
        h('div', { class: 'row' },
          button('Show all devices', () => void connect(true), 'quiet'),
          button('Try the demo', () => void connectDemo(), 'quiet')),
      );
    } else if (s === 'idle') {
      const box = h('textarea', { readonly: true, hidden: true, rows: 2, 'aria-label': 'Page address' });
      kids.push(
        h('p', {}, 'This browser cannot use Bluetooth.'),
        h('ol', {},
          h('li', {}, 'On iPhone, Safari and Chrome do not support it. Install the free app "Bluefy" from the App Store.'),
          h('li', {}, 'Copy this page address and open it in Bluefy.'),
          h('li', {}, 'Allow Bluetooth when Bluefy asks.')),
        button('Copy page address', () => void copyText(location.href, box), 'primary'),
        box,
        h('p', { class: 'small' }, 'On Android or a computer, use Chrome. The address must start with https://.'),
        button('Try the demo', () => void connectDemo(), 'quiet'),
      );
    } else if (s === 'ready') {
      kids.push(h('div', { class: 'row' },
        demo && button('Pretend to unplug', () => { demo?.setPlugged(false); render(); }, 'quiet'),
        button(demo ? 'Leave the demo' : 'Disconnect', () => conn.disconnect(), 'quiet')));
    } else {
      if (s === 'lost') {
        kids.push(
          h('p', {}, 'The connection was lost. Check the light has power and is near your phone.'),
          button('Reconnect', () => void conn.reconnect(), 'primary'));
      }
      kids.push(h('div', { class: 'row' },
        demo && !demo.plugged && button('Plug it back in', () => { demo?.setPlugged(true); render(); }, 'quiet'),
        button(s === 'lost' ? 'Start over' : 'Cancel', () => conn.disconnect(), 'quiet')));
    }
    connectBox.replaceChildren(...kids);
  }

  // --- Tests ---

  const solid = (rgb: Rgb) => () => light.show({ kind: 'solid', rgb });
  const colourTest = (id: string, name: string, rgb: Rgb): Test => ({
    id, label: name, question: `Is the whole strip ${name.toLowerCase()}?`,
    control: () => act(`Show ${name.toLowerCase()}`, solid(rgb)),
    saw: ['Nothing changed', 'Red', 'Green', 'Blue', 'Another colour'],
  });

  let micModeId: number = MIC_MODES[2].id;
  const startMic = () => light.show({ kind: 'mic', mode: micModeId });

  const groups: { title: string; intro?: string; tests: Test[] }[] = [
    {
      title: 'Power',
      tests: [
        { id: 'off', label: 'Turn off', question: 'Did the light go off?', uses: 'powerOff',
          control: () => act('Turn off', () => { light.sendPower(false); render(); }) },
        { id: 'on', label: 'Turn on', question: 'Did the light come back on?', uses: 'powerOn',
          control: () => act('Turn on', () => { light.sendPower(true); render(); }) },
      ],
    },
    {
      title: 'Colours',
      tests: [
        colourTest('red', 'Red', { r: 255, g: 0, b: 0 }),
        colourTest('green', 'Green', { r: 0, g: 255, b: 0 }),
        colourTest('blue', 'Blue', { r: 0, g: 0, b: 255 }),
      ],
    },
    {
      title: 'Brightness',
      tests: [{
        id: 'brightness', label: 'Brightness', uses: 'brightness',
        question: 'Does the light follow your finger and stop at the right level?',
        control: () => slider('Brightness', store.data.brightness, 'Dim', 'Bright', (v) => light.setBrightness(v)),
      }],
    },
    {
      title: 'Moving pattern',
      intro: 'Start the pattern first, then change its speed while it runs.',
      tests: [
        { id: 'pattern', label: 'Pattern', uses: 'pattern', question: 'Do several colours move along the strip?',
          control: () => act('Start Magic Forward', () => light.show({ kind: 'pattern', id: TEST_PATTERN })) },
        { id: 'speed', label: 'Speed', uses: 'speed', question: 'Does the pattern get slower and faster?',
          control: () => slider('Pattern speed', store.data.speed, 'Slow', 'Fast', (v) => light.setSpeed(v)) },
      ],
    },
    {
      title: 'Music: the strip listens',
      intro: 'Play a song out loud, with no headphones, and hold the speaker near the small control box on the strip. The lights may flash quickly. Skip this part if flashing lights affect you.',
      tests: [
        { id: 'mic', label: 'Strip microphone', question: 'Clap near the control box. Does the light react?',
          control: () => h('div', { class: 'stack' },
            needsLight(h('select', {
              'aria-label': 'Music mode',
              onchange: (e: Event) => {
                micModeId = Number((e.target as HTMLSelectElement).value);
                if (store.data.look?.kind === 'mic') startMic();
              },
            }, ...MIC_MODES.map((m) => h('option', { value: m.id, selected: m.id === micModeId }, m.name)))),
            act('Start listening', startMic),
            slider('Microphone sensitivity', store.data.sensitivity, 'Less', 'More', (v) => light.setSensitivity(v))) },
        { id: 'micStop', label: 'Stop music mode', question: 'Did the light go back to what it showed before?',
          control: () => act('Stop listening', () => light.stopMic()) },
      ],
    },
    {
      title: 'Reconnecting',
      intro: 'Choose a colour above. Unplug the light, count to five and plug it back in. Keep this page open.',
      tests: [{
        id: 'reconnect', label: 'Reconnect', question: 'Did it reconnect by itself and show the same colour?',
        control: () => h('p', { class: 'small' }, `It tries ${RETRY_MS.length} times. After that, tap Reconnect at the top.`),
      }],
    },
  ];
  const allTests = groups.flatMap((g) => g.tests);

  function versionPicker(key: Versioned, onPick: () => void): HTMLElement {
    const buttons = (['A', 'B'] as VersionId[]).map((v) =>
      h('button', {
        type: 'button', 'aria-pressed': store.data.versions[key] === v,
        onclick: () => {
          if (store.data.versions[key] === v) return;
          store.data.versions[key] = v;
          onPick();
        },
      }, v));
    return h('div', { class: 'seg', role: 'group', 'aria-label': 'Command version' }, h('span', {}, 'Version'), ...buttons);
  }

  function testRow(t: Test): HTMLElement {
    const foot = h('div', { class: 'answer' });
    const row = h('div', { class: 'test' }, t.control(), foot);
    const setAnswer = (ok: boolean) => {
      store.data.answers[t.id] = { ok, ...(t.uses && { version: store.data.versions[t.uses] }) };
      store.save();
      draw();
      renderProgress();
    };
    const draw = () => {
      const a = store.data.answers[t.id];
      row.dataset.answer = a ? (a.ok ? 'yes' : 'no') : '';
      const other = t.uses && (store.data.versions[t.uses] === 'A' ? 'B' : 'A');
      const pick = (ok: boolean, text: string) => h('button', {
        type: 'button', 'aria-pressed': a?.ok === ok, 'aria-label': `${text}: ${t.question}`, onclick: () => setAnswer(ok),
      }, text);
      const parts: (HTMLElement | false | undefined)[] = [
        h('p', {}, t.question),
        h('div', { class: 'choices' },
          h('div', { class: 'seg yesno' }, pick(true, 'Yes'), pick(false, 'No')),
          t.uses && versionPicker(t.uses, () => {
            delete store.data.answers[t.id];
            store.save();
            draw();
            renderProgress();
          })),
        a?.ok === false && other && h('p', { class: 'small' }, `Tap version ${other}, then try this test again.`),
        a?.ok === false && t.id === 'mic' && h('p', { class: 'small' },
          'Try more sensitivity and another mode first. If nothing reacts, your control box may have no microphone.'),
        a?.ok === false && t.saw && h('label', { class: 'saw' }, 'What did you see? ',
          h('select', { onchange: (e: Event) => { a.saw = (e.target as HTMLSelectElement).value; store.save(); } },
            h('option', { value: '' }, 'Choose'),
            ...t.saw.map((s) => h('option', { value: s, selected: a.saw === s }, s)))),
      ];
      foot.replaceChildren(...parts.filter((x) => !!x));
    };
    redraws.push(draw);
    draw();
    return row;
  }
  const redraws: (() => void)[] = [];

  // --- Report ---

  const progress = h('span', {});
  function renderProgress(): void {
    const done = allTests.filter((t) => store.data.answers[t.id]).length;
    progress.textContent = `${done} of ${allTests.length} answered`;
  }
  const can = (x: unknown) => (x ? 'available' : 'not available');
  const report = () => [
    'MELK light test results',
    ...allTests.map((t) => {
      const a = store.data.answers[t.id];
      if (!a) return `${t.label}: not answered`;
      return `${t.label}: ${a.ok ? 'WORKED' : 'did not work'}${a.version ? ` (version ${a.version})` : ''}${a.saw ? `, saw: ${a.saw}` : ''}`;
    }),
    `Classic effect version chosen: ${store.data.versions.classic}`,
    `Light: ${conn.name ?? 'not connected'}`,
    `Browser: ${navigator.userAgent}`,
    `Bluetooth: ${can(bluetoothAvailable())}`,
    `Phone microphone: ${can(navigator.mediaDevices?.getUserMedia)}`,
    `Keep screen awake: ${can('wakeLock' in navigator)}`,
    `Offline support: ${can('serviceWorker' in navigator)}`,
    `Saving settings: ${can(store.persistent)}`,
  ].join('\n');
  const reportBox = h('textarea', { readonly: true, hidden: true, rows: 12, 'aria-label': 'Test results' });

  // --- Lab ---

  const raw = h('input', {
    type: 'text', placeholder: '7E 07 05 03 FF 00 00 10 EF', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false',
    'aria-label': 'Raw command in hex',
  });
  const sendRaw = () => {
    const bytes = parseHex(raw.value);
    if (!bytes) return toast('Type pairs of 0-9 and A-F, such as 7E 07 05 03 FF 00 00 10 EF.');
    const problem = whyUnsafe(bytes);
    if (problem) return toast(problem);
    const warning = rawWarning(bytes);
    if (warning && !confirm(warning)) return;
    void conn.queue.send(bytes).then((r) => toast(r === 'sent' ? `Sent ${toHex(bytes)}` : 'The command was not sent.'));
  };
  const labels: Record<Versioned, string> = {
    powerOn: 'Turn on', powerOff: 'Turn off', brightness: 'Brightness 30', speed: 'Speed 80',
    pattern: 'Pattern', classic: 'Classic fade',
  };
  const labTry: Record<Versioned, () => void> = {
    powerOn: () => { light.sendPower(true); render(); },
    powerOff: () => { light.sendPower(false); render(); },
    brightness: () => light.setBrightness(30),
    speed: () => light.setSpeed(80),
    pattern: () => light.show({ kind: 'pattern', id: TEST_PATTERN }),
    classic: () => light.show({ kind: 'classic', id: TEST_CLASSIC }),
  };
  const labVersions = h('div', { class: 'lab-list' });
  const labTryButtons = Object.fromEntries(
    (Object.keys(VERSIONS) as Versioned[]).map((k) => [k, act(labels[k], labTry[k])])) as Record<Versioned, HTMLButtonElement>;
  const renderLab = () => labVersions.replaceChildren(...(Object.keys(VERSIONS) as Versioned[]).map((k) =>
    h('div', { class: 'lab-row' }, labTryButtons[k], versionPicker(k, () => {
      // An earlier answer was about the other version.
      for (const t of allTests) if (t.uses === k) delete store.data.answers[t.id];
      store.save();
      redraws.forEach((d) => d());
      renderProgress();
    }))));
  redraws.push(renderLab);
  renderLab();

  const logBox = h('textarea', { readonly: true, hidden: true, rows: 12, 'aria-label': 'Log' });

  // --- Page ---

  function render(): void {
    const s = conn.state;
    const text = {
      idle: 'Not connected',
      connecting: 'Connecting…',
      ready: conn.name ?? 'Connected',
      reconnecting: `Reconnecting, try ${conn.attempt} of ${RETRY_MS.length}…`,
      lost: 'Connection lost',
    }[s];
    status.textContent = text;
    status.dataset.state = s;
    if (s === 'idle') sim.on = false;
    live.forEach((el) => { el.disabled = s !== 'ready'; });
    power.textContent = light.on ? 'Turn off' : 'Turn on';
    renderConnect();
  }
  conn.onChange = render;

  root.append(
    h('header', {}, status, power),
    h('main', {},
      h('section', { class: 'hero' },
        h('h1', {}, 'Strip test'),
        stripView(sim),
        h('p', { class: 'small' }, 'A rough picture of what the app last sent. The light cannot report back.'),
        connectBox),
      ...groups.map((g) => h('section', {},
        h('h2', {}, g.title), g.intro ? h('p', {}, g.intro) : null, ...g.tests.map(testRow))),
      h('section', {},
        h('h2', {}, 'Send me the results'),
        h('p', {}, 'Copy the results and paste them into our chat.'),
        button('Copy results', () => void copyText(report(), reportBox), 'primary'),
        reportBox),
      h('details', {},
        h('summary', {}, 'Lab'),
        h('p', {}, 'Try each command in both versions and leave the one that works selected. The app uses that version everywhere.'),
        labVersions,
        h('h3', {}, 'Raw command'),
        h('div', { class: 'raw' }, raw, act('Send', sendRaw)),
        h('p', { class: 'small' }, 'Factory reset and protection code commands are always blocked. If the light freezes, unplug it for 10 seconds.'),
        h('h3', {}, 'Log'),
        button('Copy log', () => void copyText(conn.log.join('\n') || 'The log is empty.', logBox), 'quiet'),
        logBox)),
    h('footer', {}, progress),
    h('div', { id: 'toast', role: 'status' }),
  );
  if (!store.persistent) toast('This browser is not saving settings. They will be lost when you close the page.');

  // Phones freeze pages in the background, so try again as soon as this one is visible.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && conn.state === 'lost') void conn.reconnect();
  });
  renderProgress();
  render();
}
