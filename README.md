# POPLIGHT

A web app for MELK-OA10 Bluetooth LED strips. Right now it is a connection test page (step 1).

- On iPhone, open it in the Bluefy browser. On Android or a computer, use Chrome or Edge.
- Close Lotus Lamp X and nRF Connect first. The light accepts one connection at a time.

## Development

    npm install
    npm run dev     # local server
    npm test        # automated tests
    npm run build   # output in dist/

Every push to `main` is tested, built and published to GitHub Pages.

## Credits

Protocol details were checked against
[Glowstrip](https://github.com/imnakul/Glowstrip-Custom-Webapp-for-RGB-Lights),
[lotus-lamp-rs](https://github.com/bombpersons/lotus-lamp-rs),
[lotus-lamp-python](https://github.com/wporter82/lotus-lamp-python) and
[LotusLampX](https://github.com/l0lsec/LotusLampX). The code here is original.
