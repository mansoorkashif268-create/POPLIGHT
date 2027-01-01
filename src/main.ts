import '@fontsource-variable/gabarito';
import './ui/style.css';
import { startApp } from './ui/app';

startApp(document.getElementById('app')!);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then((r) => {
    const loaded = performance.getEntriesByType('resource').map((x) => x.name).filter((x) => x.startsWith(location.origin));
    r.active?.postMessage([...new Set([location.href.split('#')[0], ...loaded])]);
  }).catch(() => { /* Works online without it. */ });
}
