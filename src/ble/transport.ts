import { BleClient } from '@capacitor-community/bluetooth-le';
import { Capacitor } from '@capacitor/core';
import { BATTERY, DEVICE_INFO, FTMS, HEART_RATE, ZWIFT } from './uuids';

export type DeviceKind = 'trainer' | 'click' | 'hr';
export interface ScanHit { id: string; name: string; kind: DeviceKind; side?: 'left' | 'right'; rssi?: number }

/** The few GATT operations the app needs. Implemented by real Bluetooth and by the simulator. */
export interface Transport {
  readonly picker: boolean; // true when the platform shows its own chooser (desktop browsers)
  init(): Promise<void>;
  scan(kind: DeviceKind, onHit: (h: ScanHit) => void): Promise<void>;
  stopScan(): Promise<void>;
  connect(id: string, onDisconnect: () => void): Promise<void>;
  disconnect(id: string): Promise<void>;
  services(id: string): Promise<{ uuid: string; characteristics: string[] }[]>;
  read(id: string, svc: string, chr: string): Promise<DataView>;
  write(id: string, svc: string, chr: string, v: DataView, noResponse?: boolean): Promise<void>;
  subscribe(id: string, svc: string, chr: string, cb: (v: DataView) => void): Promise<void>;
}

export interface Advert {
  name?: string; uuids?: string[]; rssi?: number; manufacturerData?: Record<string, DataView>;
}

/** Decide what an advertising device is. The trainer check comes first because Zwift-ready
 *  KICKRs also advertise a Zwift service. */
export function classify(a: Advert): Omit<ScanHit, 'id'> | null {
  const uuids = (a.uuids ?? []).map((u) => u.toLowerCase());
  const name = a.name ?? '';
  if (uuids.includes(FTMS.service) || /^(wahoo )?kickr/i.test(name)) {
    return { name: name || 'Smart trainer', kind: 'trainer', rssi: a.rssi };
  }
  const mfr = a.manufacturerData?.[String(ZWIFT.companyId)];
  const type = mfr && mfr.byteLength > 0 ? mfr.getUint8(0) : undefined;
  if (/zwift click/i.test(name) || type === ZWIFT.clickLeft || type === ZWIFT.clickRight) {
    const side = type === ZWIFT.clickLeft ? 'left' : type === ZWIFT.clickRight ? 'right' : undefined;
    return { name: name || 'Zwift Click', kind: 'click', side, rssi: a.rssi };
  }
  if (uuids.includes(HEART_RATE.service)) return { name: name || 'Heart rate monitor', kind: 'hr', rssi: a.rssi };
  return null;
}

const OPTIONAL = [
  FTMS.service, HEART_RATE.service, ZWIFT.service, ZWIFT.legacyService, DEVICE_INFO.service, BATTERY.service,
];

export class BluetoothTransport implements Transport {
  readonly picker = !Capacitor.isNativePlatform();
  private ready?: Promise<void>;

  init() {
    this.ready ??= BleClient.initialize({ androidNeverForLocation: true }).catch((e) => {
      this.ready = undefined;
      throw e;
    });
    return this.ready;
  }

  async scan(kind: DeviceKind, onHit: (h: ScanHit) => void) {
    await this.init();
    if (this.picker) {
      // Browsers only allow connecting to a device picked in their own dialog.
      const base = { optionalServices: OPTIONAL };
      const d = await BleClient.requestDevice(
        kind === 'click' ? { ...base, namePrefix: 'Zwift' }
          : { ...base, services: [kind === 'trainer' ? FTMS.service : HEART_RATE.service] });
      onHit({ id: d.deviceId, name: d.name ?? 'Bluetooth device', kind });
      return;
    }
    // No service filter: some devices leave their service out of the advert.
    await BleClient.requestLEScan({ allowDuplicates: false }, (r) => {
      const hit = classify({ name: r.localName ?? r.device.name, uuids: r.uuids, rssi: r.rssi, manufacturerData: r.manufacturerData });
      if (hit && hit.kind === kind) onHit({ id: r.device.deviceId, ...hit });
    });
  }
  async stopScan() { if (!this.picker) await BleClient.stopLEScan(); }

  async connect(id: string, onDisconnect: () => void) {
    await this.init();
    // iOS forgets peripherals between launches; this looks the saved id up again.
    if (!this.picker) await BleClient.getDevices([id]);
    await BleClient.connect(id, () => onDisconnect(), { timeout: 12000 });
  }
  disconnect(id: string) { return BleClient.disconnect(id); }
  async services(id: string) {
    const s = await BleClient.getServices(id);
    return s.map((x) => ({ uuid: x.uuid.toLowerCase(), characteristics: x.characteristics.map((c) => c.uuid.toLowerCase()) }));
  }
  read(id: string, svc: string, chr: string) { return BleClient.read(id, svc, chr); }
  write(id: string, svc: string, chr: string, v: DataView, noResponse = false) {
    return noResponse ? BleClient.writeWithoutResponse(id, svc, chr, v) : BleClient.write(id, svc, chr, v);
  }
  subscribe(id: string, svc: string, chr: string, cb: (v: DataView) => void) {
    return BleClient.startNotifications(id, svc, chr, cb);
  }
}
