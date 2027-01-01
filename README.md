# Poplight

A web app for MELK-OA10 Bluetooth LED strips: colours, 213 built-in patterns, gentle effects, music and timers.
No account, no ads, no tracking.

Open it at https://mansoorkashif268-create.github.io/POPLIGHT/

- **iPhone:** use the Bluefy browser. Safari and Chrome on iPhone cannot use Bluetooth.
- **Android or computer:** use Chrome or Edge.
- Close Lotus Lamp X first. The light accepts one connection at a time.

## What it cannot do

- Control single LEDs. This controller has no known command for it.
- Hear other apps or headphones from a phone browser. Music modes use a microphone. On a computer,
  Chrome or Edge can share a tab's sound instead.
- Run its own effects while the phone is locked. When you leave, it asks the light to run a similar pattern of its own.
  Patterns, scenes and "Strip listens" run on the light and carry on.
- Open offline in Bluefy, which does not support it.

## Tested on a real MELK-OA10 (F0)

Power, red/green/blue, brightness (version B), pattern (version A), speed (version B), strip microphone and reconnecting.

Not tested on a real light yet: scenes, classic effects, timers and the sleep timer, colour order, LED count, the app's
own effects, and the phone microphone inside Bluefy.

## Development

    npm install
    npm run dev     # local server
    npm test        # automated tests
    npm run build   # output in dist/

Every push to `main` is tested, built and published to GitHub Pages.

| Folder | Job |
|---|---|
| `src/protocol` | Builds command bytes, and blocks dangerous ones |
| `src/ble` | Connection, reconnecting, the command queue, demo light |
| `src/light.ts` | The one place that decides what the light shows |
| `src/effects` | Colour maths, app effects, the effect catalogue |
| `src/audio` | Sound sources, beat detection, music styles |
| `src/store` | Saved settings and backups |
| `src/ui` | Screens |

## A native app later

New sound sources only need the small `AudioSource` interface in `src/audio/sources.ts`.

- **Android:** a Capacitor or Kotlin app could use `AudioPlaybackCapture` to read sound from other apps, including with
  headphones. Music apps can block it, so it is not guaranteed for every app.
- **iPhone:** there is no simple equivalent for ordinary apps. The microphones remain the realistic route.

## Credits

Protocol details were checked against
[Glowstrip](https://github.com/imnakul/Glowstrip-Custom-Webapp-for-RGB-Lights),
[lotus-lamp-rs](https://github.com/bombpersons/lotus-lamp-rs),
[lotus-lamp-python](https://github.com/wporter82/lotus-lamp-python) and
[LotusLampX](https://github.com/l0lsec/LotusLampX). The code here is original. Headings use the Gabarito typeface (OFL).
