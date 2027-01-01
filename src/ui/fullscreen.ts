type Old = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type OldDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };

const page = (): Old => document.documentElement;
const active = () => !!(document.fullscreenElement ?? (document as OldDoc).webkitFullscreenElement);
/** Opened from a Home Screen icon, where there are no browser bars to hide. */
const installed = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;

export const canFullScreen = (): boolean => !!(page().requestFullscreen ?? page().webkitRequestFullscreen);

/** Browsers only allow this straight after a tap. */
export async function enterFullScreen(): Promise<boolean> {
  if (active()) return true;
  try {
    await (page().requestFullscreen ? page().requestFullscreen({ navigationUI: 'hide' }) : page().webkitRequestFullscreen?.());
    return true;
  } catch { return false; }
}
export function leaveFullScreen(): void {
  if (!active()) return;
  if (document.exitFullscreen) void document.exitFullscreen().catch(() => {});
  else (document as OldDoc).webkitExitFullscreen?.();
}

/** Goes full screen on the first tap on an everyday control. Leaving it by hand is respected until next time. */
export function fullScreenOnTap(wanted: () => boolean): void {
  let done = false;
  document.addEventListener('click', (e) => {
    // Not on every button: some need the tap for themselves, such as Connect.
    if (done || !wanted() || installed() || !canFullScreen() || !(e.target as Element).closest?.('footer, .tile, .wheel')) return;
    done = true;
    void enterFullScreen();
  });
}
