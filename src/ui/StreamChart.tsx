import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { Streams } from '../analysis/types';
import { niceTicks } from './charts';
import { useWidth } from './hooks';
import { clock, int } from './format';

export interface Panel { key: string; name: string; unit: string; color: string; data: Float32Array; area?: boolean; height: number; line?: { y: number; name: string }; fmt?: (v: number) => string; floor?: number }
interface Props { streams: Streams; panels: Panel[]; marks?: { start: number; secs: number }[]; selection: [number, number] | null; onSelect(s: [number, number] | null): void }

const L = 42; const R = 10; const GAP = 24;

/** Second-by-second panels sharing one time axis. Drag to select a section. */
export function StreamChart({ streams, panels, marks = [], selection, onSelect }: Props) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState<[number, number]>([0, streams.n]);
  const [cursor, setCursor] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const height = panels.reduce((a, p) => a + p.height + GAP, 0) + 18;
  const pw = Math.max(10, w - L - R);
  const [a, b] = zoom;
  const xAt = (i: number) => L + ((i - a) / (b - a)) * pw;

  // One value per pixel column, so a four-hour ride draws as fast as a short one.
  const cols = useMemo(() => panels.map((p) => {
    const n = Math.floor(pw);
    const out = new Float32Array(n).fill(NaN);
    for (let c = 0; c < n; c++) {
      const from = Math.floor(a + (c / n) * (b - a));
      const to = Math.max(from + 1, Math.floor(a + ((c + 1) / n) * (b - a)));
      let s = 0; let k = 0;
      for (let i = from; i < to && i < p.data.length; i++) if (p.data[i] === p.data[i]) { s += p.data[i]; k++; }
      if (k) out[c] = s / k;
    }
    return out;
  }), [panels, a, b, pw]);

  const [theme, setTheme] = useState(0);
  useEffect(() => { const m = matchMedia('(prefers-color-scheme: dark)'); const f = () => setTheme((x) => x + 1); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);

  useEffect(() => {
    const el = canvas.current;
    if (!el || w < 60) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = w * dpr; el.height = height * dpr;
    const g = el.getContext('2d')!;
    g.scale(dpr, dpr);
    const css = getComputedStyle(el);
    const v = (n: string) => css.getPropertyValue(n).trim();
    // Custom properties holding light-dark() are resolved through a real colour property.
    const probe = document.createElement('i');
    el.parentElement!.append(probe);
    const colour = (n: string) => { probe.style.color = n; return getComputedStyle(probe).color; };
    const ink = colour('var(--ink)'); const soft = colour('var(--soft)'); const grid = colour('var(--line)'); const sel = colour('var(--select)');
    g.font = `12px ${v('--body') || 'sans-serif'}`;
    let top = 0;
    panels.forEach((p, k) => {
      const c = cols[k];
      const y0 = top + GAP - 4; const y1 = y0 + p.height;
      let lo = Infinity; let hi = -Infinity;
      for (const x of c) if (x === x) { if (x < lo) lo = x; if (x > hi) hi = x; }
      if (p.floor !== undefined) lo = Math.min(p.floor, lo);
      if (p.line) hi = Math.max(hi, p.line.y);
      if (!(hi > lo)) { hi = (hi || 0) + 1; lo = Math.min(lo, hi - 1); }
      const room = (hi - lo) * 0.06; hi += room; if (p.floor === undefined) lo -= room;
      const Y = (x: number) => y1 - ((x - lo) / (hi - lo)) * p.height;
      if (selection) { g.fillStyle = sel; const s = Math.max(L, xAt(selection[0])); const e = Math.min(w - R, xAt(selection[1])); if (e > s) g.fillRect(s, y0, e - s, p.height); }
      g.textAlign = 'left'; g.fillStyle = ink; g.fillText(p.name, L, y0 - 7);
      g.strokeStyle = grid; g.lineWidth = 1;
      g.fillStyle = soft; g.textAlign = 'right';
      for (const q of niceTicks(lo, hi, p.height > 90 ? 3 : 2)) { const y = Math.round(Y(q)) + 0.5; g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke(); g.fillText(String(+q.toFixed(1)), L - 6, y + 4); }
      const col = colour(p.color);
      g.strokeStyle = col; g.fillStyle = col; g.lineWidth = p.area ? 1.5 : 1.6; g.lineJoin = 'round';
      const draw = (fill: boolean) => {
        g.beginPath();
        let on = false; let sx = 0;
        for (let i = 0; i < c.length; i++) {
          const x = L + i + 0.5;
          if (c[i] !== c[i]) { if (on && fill) { g.lineTo(x, y1); g.lineTo(sx, y1); } on = false; continue; }
          if (!on) { sx = x; if (fill) { g.moveTo(x, y1); g.lineTo(x, Y(c[i])); } else g.moveTo(x, Y(c[i])); on = true; } else g.lineTo(x, Y(c[i]));
        }
        if (fill) { if (on) { g.lineTo(L + c.length, y1); g.closePath(); } g.globalAlpha = 0.16; g.fill(); g.globalAlpha = 1; } else g.stroke();
      };
      if (p.area) draw(true);
      draw(false);
      if (p.line) { g.strokeStyle = soft; g.setLineDash([6, 4]); g.lineWidth = 1.5; g.beginPath(); g.moveTo(L, Y(p.line.y)); g.lineTo(w - R, Y(p.line.y)); g.stroke(); g.setLineDash([]); g.fillStyle = soft; g.textAlign = 'right'; g.fillText(p.line.name, w - R, y0 - 7); }
      if (k === 0 && marks.length) { g.fillStyle = ink; for (const m of marks) { const s = xAt(m.start); const e = xAt(m.start + m.secs); if (e > L && s < w - R) g.fillRect(Math.max(L, s), y1 + 2, Math.max(2, Math.min(w - R, e) - Math.max(L, s) - 1), 3); } }
      top += p.height + GAP;
    });
    g.fillStyle = soft; g.textAlign = 'center';
    const steps = [10, 30, 60, 120, 300, 600, 900, 1800, 3600];
    const step = steps.find((s) => ((b - a) / s) * 62 <= pw) ?? 7200;
    for (let t = Math.ceil(a / step) * step; t <= b; t += step) { const x = xAt(t); if (x > L + 14 && x < w - R - 14) g.fillText(clock(t), x, height - 3); }
    probe.remove();
  }, [cols, w, height, selection, theme, panels, marks, a, b]);

  const at = (e: PointerEvent) => Math.round(Math.min(b, Math.max(a, a + ((e.clientX - e.currentTarget.getBoundingClientRect().left - L) / pw) * (b - a))));
  const down = (e: PointerEvent) => { drag.current = at(e); setCursor(at(e)); e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => {
    const i = at(e);
    setCursor(Math.min(streams.n - 1, i));
    if (drag.current !== null && Math.abs(i - drag.current) > (b - a) * 0.008) onSelect([Math.min(i, drag.current), Math.max(i, drag.current)]);
  };
  const up = (e: PointerEvent) => { if (drag.current !== null && Math.abs(at(e) - drag.current) <= (b - a) * 0.008) onSelect(null); drag.current = null; };
  const zoomed = a !== 0 || b !== streams.n;

  return (
    <div className="streams" ref={ref}>
      <div className="readout" aria-live="off">
        <span><strong>{cursor === null ? 'Drag to select a section' : clock(cursor)}</strong></span>
        {cursor !== null && panels.map((p) => <span key={p.key}><i style={{ background: p.color }} /><strong>{(p.fmt ?? int)(p.data[cursor])}</strong> {p.unit}</span>)}
        <span className="end">
          {selection && selection[1] - selection[0] >= 10 && <button className="small" onClick={() => { setZoom(selection); onSelect(null); }}>Zoom in</button>}
          {zoomed && <button className="small" onClick={() => setZoom([0, streams.n])}>Whole ride</button>}
        </span>
      </div>
      <div className="plot" style={{ height }}>
        <canvas ref={canvas} style={{ width: w, height }} role="img" aria-label={`Ride chart: ${panels.map((p) => p.name).join(', ')}`}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }} onPointerLeave={() => { if (drag.current === null) setCursor(null); }} />
        {cursor !== null && w > 0 && <i className="vline" style={{ left: xAt(cursor), height: height - 18 }} />}
      </div>
    </div>
  );
}

export function smooth(d: Float32Array, secs: number): Float32Array {
  if (secs <= 1) return d;
  const out = new Float32Array(d.length);
  let s = 0; let k = 0;
  for (let i = 0; i < d.length; i++) {
    if (d[i] === d[i]) { s += d[i]; k++; }
    const o = i - secs;
    if (o >= 0 && d[o] === d[o]) { s -= d[o]; k--; }
    out[i] = k ? s / k : NaN;
  }
  return out;
}
