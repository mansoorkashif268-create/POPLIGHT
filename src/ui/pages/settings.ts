import { toHex, colourOrder, ledCount, type ColourOrder, type Frame } from '../../protocol/frames';
import { parseHex, rawWarning, whyUnsafe } from '../../protocol/safety';
import { VERSIONS, type VersionId, type Versioned } from '../../protocol/versions';
import { ask, button, choices, toggle } from '../controls';
import type { Ctx, Page } from '../context';
import { canRemember } from '../../ble/transport';
import { copyText, h, toast } from '../dom';
import { canFullScreen, enterFullScreen, leaveFullScreen } from '../fullscreen';

export function settingsPage(ctx: Ctx): Page {
  const { store, conn, light } = ctx;
  const d = store.data;

  const unplug = button('', () => { ctx.setDemoPlugged(conn.state !== 'ready'); });
  const name = h('input', { type: 'text', maxlength: 40, value: d.name, placeholder: conn.name ?? 'My light', 'aria-label': 'Name of the light',
    onchange: () => { d.name = name.value.trim(); store.save(); light.onChange(); } });

  // --- Backup ---
  const box = h('textarea', { rows: 5, hidden: true, 'aria-label': 'Backup text' });
  const pasteBox = h('textarea', { rows: 4, placeholder: 'Paste a backup here', 'aria-label': 'Paste a backup here' });
  const restore = async () => {
    if (!pasteBox.value.trim()) return toast('Paste a backup into the box first.');
    if (!await ask('Restore this backup?', 'It replaces your favourites, effects and settings in this app.', 'Restore')) return;
    if (!store.restore(pasteBox.value)) return toast('That is not a Poplight backup. Copy the whole text and try again.');
    ctx.rebuild();
    toast('Backup restored');
  };
  const download = () => {
    const a = h('a', { href: URL.createObjectURL(new Blob([store.backup()], { type: 'application/json' })), download: 'poplight-backup.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  const file = h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Open a backup file', onchange: async () => {
    const chosen = file.files?.[0];
    if (chosen) { pasteBox.value = await chosen.text(); void restore(); }
    file.value = '';
  } });

  // --- Saved in the controller ---
  const sendPermanent = async (bytes: Frame, what: string) => {
    const ok = await ask(`Change the ${what}?`,
      'This is saved in the controller for good and has not been tested on your light. First open Lotus Lamp X and write down what it shows now, so you can put it back.', 'I wrote it down, change it');
    if (ok) toast((await conn.queue.send(bytes)) === 'sent' ? 'Sent to the light' : 'It was not sent. Check the connection.');
  };
  const order = h('select', { 'aria-label': 'Colour order' }, ...['RGB', 'RBG', 'GRB', 'GBR', 'BRG', 'BGR'].map((o) => h('option', {}, o)));
  const leds = h('input', { type: 'number', min: 10, max: 1000, placeholder: '10 to 1000', inputmode: 'numeric', 'aria-label': 'Number of LEDs' });
  const sendCount = () => {
    const n = Number(leds.value);
    if (!Number.isInteger(n) || n < 10 || n > 1000) return toast('Type a whole number from 10 to 1000.');
    void sendPermanent(ledCount(n), 'number of LEDs');
  };

  // --- Lab ---
  const names: Record<Versioned, string> = {
    powerOn: 'Turn on', powerOff: 'Turn off', brightness: 'Brightness', speed: 'Speed', pattern: 'Patterns', classic: 'Classic effects',
  };
  const tests: Record<Versioned, () => void> = {
    powerOn: () => light.setPower(true), powerOff: () => light.setPower(false),
    brightness: () => light.setBrightness(30), speed: () => light.setSpeed(90),
    pattern: () => light.show({ kind: 'pattern', id: 1 }), classic: () => light.show({ kind: 'classic', id: 0x8a }),
  };
  const ab = [{ id: 'A', text: 'A' }, { id: 'B', text: 'B' }] as const;
  const versionRow = (k: Versioned) => h('div', { class: 'version' }, h('span', {}, names[k]),
    choices<VersionId>(`${names[k]} version`, ab, () => d.versions[k], (v) => { d.versions[k] = v; store.save(); }).el,
    button('Try', tests[k]));
  const raw = h('input', { type: 'text', placeholder: '7E 07 05 03 FF 00 00 10 EF', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Raw command' });
  const sendRaw = async () => {
    const bytes = parseHex(raw.value);
    if (!bytes) return toast('Type pairs of 0-9 and A-F, such as 7E 07 05 03 FF 00 00 10 EF.');
    const problem = whyUnsafe(bytes);
    if (problem) return toast(problem);
    const warning = rawWarning(bytes);
    if (warning && !await ask('Send this command?', warning, 'Send')) return;
    toast((await conn.queue.send(bytes)) === 'sent' ? `Sent ${toHex(bytes)}` : 'It was not sent. Check the connection.');
  };
  const logBox = h('textarea', { readonly: true, hidden: true, rows: 10, 'aria-label': 'Log' });

  const el = h('div', { class: 'page' },
    h('section', {}, h('h2', {}, 'Light'), name,
      h('div', { class: 'row' }, button(ctx.isDemo() ? 'Leave the demo' : 'Disconnect', ctx.disconnect), ctx.isDemo() ? unplug : null)),
    h('section', {}, h('h2', {}, 'When it connects'),
      choices('When it connects', [{ id: 'last', text: 'Show my last look' }, { id: 'nothing', text: 'Leave it alone' }] as const,
        () => d.onConnect, (v) => { d.onConnect = v; store.save(); }).el),
    h('section', {},
      canFullScreen() ? toggle('Full screen', d.fullScreen, (v) => {
        d.fullScreen = v;
        store.save();
        if (!v) leaveFullScreen();
        else void enterFullScreen().then((ok) => { if (!ok) toast('This browser did not allow full screen.'); });
      }, 'Starts on your first tap after connecting.') : h('p', { class: 'soft' }, 'Full screen: this browser does not offer it to web pages.'),
      h('p', { class: 'soft' }, canRemember()
        ? 'Connects by itself: this browser can remember your light.'
        : 'Connects by itself: this browser does not offer it, so you choose the light each time you open the page.'),
      toggle('Keep the screen on', d.keepAwake, (v) => { d.keepAwake = v; store.save(); light.onChange(); }, 'Effects marked "Needs app open" stop when the phone locks.'),
      toggle('Match colours to the screen', d.matchScreen, (v) => { d.matchScreen = v; store.save(); if (light.current?.kind === 'solid') light.show(light.current); }, 'Turn this off if soft colours look too strong.')),
    h('section', {}, h('h2', {}, 'Backup'),
      h('p', {}, 'Keep a copy of your favourites and effects, for example in Notes.'),
      h('div', { class: 'row' }, button('Copy backup', () => void copyText(store.backup(), box)), button('Save as file', download)),
      box, pasteBox, h('div', { class: 'row' }, button('Restore pasted backup', () => void restore())),
      h('label', {}, 'Or open a backup file', file)),
    h('details', {}, h('summary', {}, 'Advanced'),
      h('p', {}, 'Only change these if colours are swapped or part of the strip stays dark.'),
      h('div', { class: 'field' }, order, button('Change colour order', () => void sendPermanent(colourOrder(order.value as ColourOrder), 'colour order'))),
      h('div', { class: 'field' }, leds, button('Change LED count', sendCount))),
    h('details', {}, h('summary', {}, 'Lab'),
      h('p', {}, 'Two versions of each command. The ones that worked in your test are already chosen.'),
      ...(Object.keys(VERSIONS) as Versioned[]).map(versionRow),
      h('div', { class: 'field' }, raw, button('Send', () => void sendRaw())),
      h('p', { class: 'soft' }, 'Factory reset and protection codes are always blocked. If the light freezes, unplug it for 10 seconds.'),
      button('Copy log', () => void copyText(conn.log.join('\n') || 'The log is empty.', logBox)), logBox));
  const update = () => { unplug.textContent = conn.state === 'ready' ? 'Pretend to unplug' : 'Plug it back in'; };
  update();
  return { el, update };
}
