import type { StripConnection } from '../ble/connection';
import type { Light } from '../light';
import type { Store } from '../store/store';
import type { Item } from '../effects/catalogue';

/** What every screen can use. */
export interface Ctx {
  store: Store;
  conn: StripConnection;
  light: Light;
  /** Starts an effect, asking first if it may flash. */
  play(item: Item): Promise<void>;
  disconnect(): void;
  isDemo(): boolean;
  setDemoPlugged(on: boolean): void;
  /** Rebuilds everything after a restore. */
  rebuild(): void;
  goTo(tab: string): void;
}
export interface Page { el: HTMLElement; update(): void }
