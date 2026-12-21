export const clock = (s: number) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
export const hours = (s: number) => { const t = Math.round(s / 60); const h = Math.floor(t / 60); const m = t % 60; return !h ? `${m} min` : m ? `${h} h ${m} min` : `${h} h`; };
export const span = (s: number) => (s < 60 ? `${s} s` : s % 60 ? clock(s) : s < 3600 ? `${s / 60} min` : `${+(s / 3600).toFixed(2)} h`);
export const km = (m: number, d = 1) => (m / 1000).toFixed(d);
export const kmh = (v?: number) => (v === undefined ? '–' : (v * 3.6).toFixed(1));
export const int = (x?: number | null) => (x === undefined || x === null || x !== x ? '–' : Math.round(x).toLocaleString('en-GB'));
export const dec = (x: number | undefined, d = 2) => (x === undefined || x !== x ? '–' : x.toFixed(d));
export const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const shortDay = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
