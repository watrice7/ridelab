import { createStore } from '../store';
import { FtmsTrainer, type BikeData } from './ftms';
import { parseHeartRate } from './heartRate';
import { bleLog, hex } from './log';
import { SimTransport } from './simulator';
import { BluetoothTransport, type DeviceKind, type ScanHit, type Transport } from './transport';
import { BATTERY, DEVICE_INFO, HEART_RATE } from './uuids';
import { ZwiftClick, type ClickButton } from './zwiftClick';

export type Slot = 'trainer' | 'hr' | 'clickRight' | 'clickLeft';
export type LinkState = 'none' | 'connecting' | 'connected' | 'reconnecting' | 'failed';
export interface SlotState {
  id?: string; name?: string; link: LinkState; error?: string; battery?: number; firmware?: string; note?: string;
}
export interface DevicesState {
  slots: Record<Slot, SlotState>;
  scanning: Slot | null;
  hits: ScanHit[];
  scanError?: string;
  simulated: boolean;
  lastButton?: { button: ClickButton; at: number };
}
export interface Live { power: number | null; cadence: number | null; speed: number | null; hr: number | null; at: number; hrAt: number }

const KEY = 'ridelab.devices';
const SLOTS: Slot[] = ['trainer', 'hr', 'clickRight', 'clickLeft'];
const kindOf = (s: Slot): DeviceKind => (s === 'trainer' ? 'trainer' : s === 'hr' ? 'hr' : 'click');
const empty = (): Record<Slot, SlotState> => ({
  trainer: { link: 'none' }, hr: { link: 'none' }, clickRight: { link: 'none' }, clickLeft: { link: 'none' },
});

/** With no message at all for this long, assume the puck went quiet and reconnect it. */
const CLICK_SILENCE_MS = 20_000;

class DeviceManager {
  store = createStore<DevicesState>({ slots: empty(), scanning: null, hits: [], simulated: false });
  live: Live = { power: null, cadence: null, speed: null, hr: null, at: 0, hrAt: 0 };
  sim?: SimTransport;
  trainer?: FtmsTrainer;
  private transport: Transport = new BluetoothTransport();
  private clicks: Partial<Record<Slot, ZwiftClick>> = {};
  private wanted: Partial<Record<Slot, number>> = {};
  private buttonListeners = new Set<(b: ClickButton) => void>();
  private dataListeners = new Set<(d: BikeData) => void>();
  private trainerReadyListeners = new Set<() => void>();
  private gen = 0;

  constructor() {
    setInterval(() => this.watch(), 5000);
  }

  onButton(l: (b: ClickButton) => void) { this.buttonListeners.add(l); return () => { this.buttonListeners.delete(l); }; }
  onData(l: (d: BikeData) => void) { this.dataListeners.add(l); return () => { this.dataListeners.delete(l); }; }
  onTrainerReady(l: () => void) { this.trainerReadyListeners.add(l); return () => { this.trainerReadyListeners.delete(l); }; }
  pressButton(b: ClickButton) {
    this.store.set({ lastButton: { button: b, at: Date.now() } });
    this.buttonListeners.forEach((l) => l(b));
  }

  private patch(slot: Slot, p: Partial<SlotState>) {
    const { slots } = this.store.get();
    this.store.set({ slots: { ...slots, [slot]: { ...slots[slot], ...p } } });
  }

  private note(slot: Slot, note?: string) { if (this.store.get().slots[slot].note !== note) this.patch(slot, { note }); }

  /** Reconnect to devices used last time. Desktop browsers do not allow this. */
  restore() {
    if (this.transport.picker) return;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<Slot, { id: string; name: string }>>;
      for (const s of SLOTS) if (saved[s]) void this.connect(s, { ...saved[s], kind: kindOf(s) }, true);
    } catch { /* nothing usable saved */ }
  }
  private save() {
    if (this.sim) return;
    const out: Record<string, unknown> = {};
    for (const s of SLOTS) { const d = this.store.get().slots[s]; if (d.id) out[s] = { id: d.id, name: d.name }; }
    localStorage.setItem(KEY, JSON.stringify(out));
  }

  async setSimulated(on: boolean) {
    for (const s of SLOTS) await this.forget(s, false);
    this.sim = on ? new SimTransport() : undefined;
    this.transport = this.sim ?? new BluetoothTransport();
    this.store.set({ simulated: on, slots: empty(), hits: [], scanning: null });
    if (this.sim) {
      const pairs: [Slot, ScanHit][] = [
        ['trainer', { id: 'sim-kickr', name: 'KICKR CORE (simulated)', kind: 'trainer' }],
        ['hr', { id: 'sim-hr', name: 'Heart strap (simulated)', kind: 'hr' }],
        ['clickRight', { id: 'sim-click-r', name: 'Zwift Click right (simulated)', kind: 'click' }],
      ];
      await Promise.all(pairs.map(([s, h]) => this.connect(s, h)));
    } else this.restore();
  }

  async scan(slot: Slot) {
    this.store.set({ scanning: slot, hits: [], scanError: undefined });
    try {
      await this.transport.scan(kindOf(slot), (h) => {
        if (this.store.get().scanning !== slot) return;
        if (this.transport.picker) { void this.connect(slot, h); return; }
        const hits = this.store.get().hits.filter((x) => x.id !== h.id);
        this.store.set({ hits: [...hits, h].sort((a, b) => (b.rssi ?? -99) - (a.rssi ?? -99)) });
      });
      if (this.transport.picker) this.store.set({ scanning: null });
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      const cancelled = /cancel/i.test(msg);
      this.store.set({ scanning: null, scanError: cancelled ? undefined : `Bluetooth is not available: ${msg}` });
    }
  }
  async stopScan() {
    this.store.set({ scanning: null });
    try { await this.transport.stopScan(); } catch { /* was not scanning */ }
  }

  async connect(slot: Slot, hit: ScanHit, quiet = false) {
    await this.stopScan();
    const token = ++this.gen;
    this.wanted[slot] = token;
    this.patch(slot, { id: hit.id, name: hit.name, link: quiet ? 'reconnecting' : 'connecting', error: undefined, note: undefined });
    this.save();
    await this.attempt(slot, hit, token, 0);
  }

  private async attempt(slot: Slot, hit: ScanHit, token: number, tries: number): Promise<void> {
    const current = () => this.wanted[slot] === token;
    if (!current()) return;
    let ended = false;
    const lost = (why: string) => {
      if (ended || !current()) return;
      ended = true;
      this.teardown(slot);
      bleLog(slot, 'info', why);
      this.patch(slot, { link: 'reconnecting' });
      setTimeout(() => void this.attempt(slot, hit, token, 0), 1000);
    };
    try {
      await this.transport.connect(hit.id, () => lost('disconnected'));
      if (!current()) { await this.transport.disconnect(hit.id).catch(() => {}); return; }
      bleLog(slot, 'info', `connected to ${hit.name}`);
      await this.openSlot(slot, hit.id);
      if (ended || !current()) return;
      this.patch(slot, { link: 'connected', error: undefined });
      void this.readInfo(slot, hit.id);
      if (slot === 'trainer') this.trainerReadyListeners.forEach((l) => l());
    } catch (e) {
      if (ended || !current()) return; // a drop while pairing has already scheduled the next attempt
      ended = true;
      this.teardown(slot);
      const msg = (e as Error).message ?? String(e);
      bleLog(slot, 'info', `connect failed: ${msg}`);
      await this.transport.disconnect(hit.id).catch(() => {});
      const wait = Math.min(30_000, 2000 * 2 ** tries);
      this.patch(slot, { link: tries >= 1 ? 'failed' : 'reconnecting', error: msg });
      if (!this.transport.picker || tries < 3) setTimeout(() => void this.attempt(slot, hit, token, tries + 1), wait);
    }
  }

  private async openSlot(slot: Slot, id: string) {
    if (slot === 'trainer') {
      const tr = new FtmsTrainer(this.transport, id);
      tr.onData = (d) => {
        const at = Date.now();
        // One reading can arrive split over several messages, so merge fields.
        this.live = {
          ...this.live, at,
          power: d.power ?? this.live.power, cadence: d.cadence ?? this.live.cadence, speed: d.speed ?? this.live.speed,
        };
        this.dataListeners.forEach((l) => l(d));
      };
      tr.onControlError = (m) => this.note('trainer', m);
      this.trainer = tr;
      await tr.open();
    } else if (slot === 'hr') {
      await this.transport.subscribe(id, HEART_RATE.service, HEART_RATE.measurement, (v) => {
        bleLog('hr', 'in', hex(v));
        this.live = { ...this.live, hr: parseHeartRate(v), hrAt: Date.now() };
      });
    } else {
      const c = new ZwiftClick(this.transport, id, slot);
      c.onPress = (b) => { this.note(slot); this.pressButton(b); };
      c.onBattery = (battery) => this.patch(slot, { battery });
      this.clicks[slot] = c;
      await c.open();
    }
  }

  private async readInfo(slot: Slot, id: string) {
    try {
      const v = await this.transport.read(id, DEVICE_INFO.service, DEVICE_INFO.firmware);
      this.patch(slot, { firmware: new TextDecoder().decode(v).replace(/\0/g, '') });
    } catch { /* optional */ }
    try {
      const v = await this.transport.read(id, BATTERY.service, BATTERY.level);
      this.patch(slot, { battery: v.getUint8(0) });
    } catch { /* optional */ }
  }

  private teardown(slot: Slot) {
    if (slot === 'trainer') {
      this.trainer?.close();
      this.trainer = undefined;
      this.live = { ...this.live, power: null, cadence: null, speed: null };
    } else if (slot === 'hr') this.live = { ...this.live, hr: null };
    else { this.clicks[slot]?.close(); delete this.clicks[slot]; }
  }

  /** Clear stale readings, and restart a puck that has gone silent (Zwift's Click v2 lock). */
  private watch() {
    const now = Date.now();
    if (this.live.power !== null && now - this.live.at > 4000) this.live = { ...this.live, power: null, cadence: null, speed: null };
    if (this.live.hr !== null && now - this.live.hrAt > 6000) this.live = { ...this.live, hr: null };
    if (this.sim) return;
    for (const slot of ['clickRight', 'clickLeft'] as const) {
      const c = this.clicks[slot];
      const s = this.store.get().slots[slot];
      if (c && s.link === 'connected' && now - c.lastMessageAt > CLICK_SILENCE_MS) {
        bleLog(slot, 'info', 'no messages for 20 s, reconnecting');
        this.patch(slot, { note: 'This puck went quiet, so it was reconnected. If it keeps happening, connect it in the Zwift app for a few minutes first.' });
        c.lastMessageAt = now;
        void this.transport.disconnect(c.id).catch(() => {});
      }
    }
  }

  async forget(slot: Slot, save = true) {
    const { id } = this.store.get().slots[slot];
    delete this.wanted[slot];
    this.teardown(slot);
    this.patch(slot, { id: undefined, name: undefined, link: 'none', error: undefined, note: undefined, battery: undefined, firmware: undefined });
    if (save) this.save();
    if (id) await this.transport.disconnect(id).catch(() => {});
  }
}

export const devices = new DeviceManager();
