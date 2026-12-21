/** Ring buffer of raw Bluetooth traffic, so a hardware problem can be copied out and diagnosed. */
export interface LogEntry { t: number; dev: string; dir: 'in' | 'out' | 'info'; text: string }

const MAX = 3000;
const entries: LogEntry[] = [];
const listeners = new Set<() => void>();
let version = 0;

export const hex = (d: DataView | Uint8Array) =>
  Array.from(d instanceof DataView ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : d, (b) =>
    b.toString(16).padStart(2, '0')).join(' ');

export function bleLog(dev: string, dir: LogEntry['dir'], text: string) {
  entries.push({ t: Date.now(), dev, dir, text });
  if (entries.length > MAX) entries.splice(0, entries.length - MAX);
  version++;
  listeners.forEach((l) => l());
}
export const getLog = () => entries;
export const getLogVersion = () => version;
export function subscribeLog(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
export function logAsText() {
  return entries
    .map((e) => `${new Date(e.t).toISOString().slice(11, 23)} ${e.dev} ${{ in: '<', out: '>', info: '·' }[e.dir]} ${e.text}`)
    .join('\n');
}
