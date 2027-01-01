import type { Frame } from '../protocol/frames';
import { NAME_PREFIX, SERVICE_UUID, WRITE_UUID } from '../protocol/frames';
import { withTimeout } from './timing';

/** A way to reach a light: real Bluetooth, or the simulator. */
export interface Transport {
  readonly name: string;
  open(onLost: () => void): Promise<void>;
  write(f: Frame): Promise<void>;
  /** A harmless read that stops the link from being closed for being idle. */
  keepAlive?(): Promise<unknown>;
  close(): void;
}

export const bluetoothAvailable = (): boolean =>
  typeof navigator !== 'undefined' && !!navigator.bluetooth?.requestDevice;

const OPEN_MS = 12000;

export class BluetoothTransport implements Transport {
  private ch: BluetoothRemoteGATTCharacteristic | null = null;
  private onLost: (() => void) | null = null;

  /** Must be called straight from a tap. */
  static async pick(showAll: boolean): Promise<BluetoothTransport> {
    // The full form of 0xFFF0. Same service, but it avoids relying on short-number support.
    const optionalServices = [SERVICE_UUID];
    const device = await navigator.bluetooth.requestDevice(
      showAll
        ? { acceptAllDevices: true, optionalServices }
        : { filters: [{ namePrefix: NAME_PREFIX }], optionalServices },
    );
    return new BluetoothTransport(device);
  }

  private constructor(private device: BluetoothDevice) {
    device.addEventListener('gattserverdisconnected', () => {
      this.ch = null;
      const lost = this.onLost;
      this.onLost = null;
      lost?.();
    });
  }

  get name(): string { return this.device.name?.trim() || 'Unnamed light'; }

  async open(onLost: () => void): Promise<void> {
    this.onLost = null;
    const gatt = this.device.gatt;
    if (!gatt) throw new Error('This device does not accept connections');
    const attach = async () => {
      const server = await gatt.connect();
      const service = await server.getPrimaryService(SERVICE_UUID);
      return service.getCharacteristic(WRITE_UUID);
    };
    try {
      this.ch = await withTimeout(attach(), OPEN_MS, 'Connecting');
    } catch (e) {
      this.close(); // Also cancels an attempt that is still pending.
      throw e;
    }
    this.onLost = onLost;
  }

  async write(f: Frame): Promise<void> {
    if (!this.ch) throw new Error('Not connected');
    const data = f as Uint8Array<ArrayBuffer>;
    if (typeof this.ch.writeValueWithoutResponse === 'function') {
      await this.ch.writeValueWithoutResponse(data);
    } else {
      await this.ch.writeValue(data);
    }
  }

  async keepAlive(): Promise<unknown> {
    return this.ch?.readValue();
  }

  close(): void {
    this.onLost = null;
    this.ch = null;
    try { this.device.gatt?.disconnect(); } catch { /* already gone */ }
  }
}
