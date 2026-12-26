import { Capacitor, registerPlugin } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();

export type ConnectionType = 'none' | 'usb' | 'bluetooth' | 'network' | 'simulated';
export interface Connection { type: ConnectionType; /** USB "vendor:product", Bluetooth address, or host:port. */ address: string; name: string }

interface PrinterPlugin {
  list(o: { type: 'usb' | 'bluetooth' }): Promise<{ devices: { address: string; name: string }[] }>;
  /** Sends bytes (base64). With replyMs, waits up to that long for an answer. Rejects with a readable reason. */
  write(o: { type: string; address: string; data: string; replyMs?: number }): Promise<{ reply: string }>;
}
interface KioskPlugin {
  info(): Promise<{ device: string; kiosk: boolean; deviceOwner: boolean; storageFreeMb: number; battery: number; charging: boolean }>;
  enter(): Promise<void>;
  /** Unlocks until the app restarts. */
  exit(): Promise<void>;
  /** Gives up control of the tablet, so the app can be uninstalled. */
  release(): Promise<void>;
}

export const NativePrinter = registerPlugin<PrinterPlugin>('ThermalPrinter');
export const NativeKiosk = registerPlugin<KioskPlugin>('Kiosk');

export function toBase64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
