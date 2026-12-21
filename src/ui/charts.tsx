import { useMemo, useState, type PointerEvent } from 'react';
import { HR_ZONES, POWER_ZONES } from '../analysis/metrics';
import { useWidth } from './hooks';
import { clock } from './format';

export interface Series { name: string; color: string; points: [number, number][]; kind?: 'line' | 'bars' | 'area'; stack?: string }
interface Props {
  label: string; series: Series[]; height?: number; log?: boolean; zero?: boolean;
  xTicks: [number, string][]; xName: (x: number) => string; yFmt?: (y: number) => string; unit?: string;
  refs?: { y: number; name: string }[]; table?: string;
}

export function niceTicks(lo: number, hi: number, n = 4): number[] {
  const raw = (hi - lo) / n || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let y = Math.ceil(lo / step) * step; y <= hi + step * 1e-6; y += step) out.push(Math.abs(y) < 1e-9 ? 0 : y);
  return out;
}

/** Lines, areas and stacked bars on one axis, with a crosshair readout and a table view. */
export function Chart({ label, series, height = 220, log, zero = true, xTicks, xName, yFmt = (y) => String(Math.round(y)), unit = '', refs = [], table }: Props) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const xs = useMemo(() => [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b), [series]);
  const maps = useMemo(() => series.map((s) => new Map(s.points)), [series]);
  if (!xs.length) return <p className="quiet">Nothing to show yet.</p>;

  const bars = series.some((s) => s.kind === 'bars');
  const L = 44; const R = 14; const T = 12; const B = 26;
  const pw = Math.max(10, w - L - R);
  const ph = height - T - B;
  const f = log ? Math.log : (x: number) => x;
  const pad = bars ? (xs.length > 1 ? (xs[1] - xs[0]) / 2 : 0.5) : 0;
  const x0 = f(xs[0]) - pad; const x1 = f(xs[xs.length - 1]) + pad;
  const X = (x: number) => L + ((f(x) - x0) / (x1 - x0 || 1)) * pw;
  const stacked = (x: number, upTo = series.length) => series.slice(0, upTo).reduce((t, s, i) => t + (s.kind === 'bars' ? maps[i].get(x) ?? 0 : 0), 0);
  let lo = zero ? 0 : Infinity; let hi = zero ? 0 : -Infinity;
  for (const s of series) if (s.kind !== 'bars') for (const [, y] of s.points) { if (y < lo) lo = y; if (y > hi) hi = y; }
  if (bars) for (const x of xs) hi = Math.max(hi, stacked(x));
  for (const r of refs) { hi = Math.max(hi, r.y); lo = Math.min(lo, r.y); }
  if (hi === lo) hi = lo + 1;
  const ticks = niceTicks(lo, hi);
  hi = Math.max(hi * (hi > 0 ? 1.04 : 1), ticks[ticks.length - 1]);
  if (!zero || lo < 0) lo = lo - (hi - lo) * 0.04;
  const Y = (y: number) => T + (1 - (y - lo) / (hi - lo)) * ph;
  const bw = Math.min(24, Math.max(2, (pw / Math.max(1, xs.length)) - 2));
  const path = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join('');

  const move = (e: PointerEvent) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < xs.length; i++) if (Math.abs(X(xs[i]) - px) < Math.abs(X(xs[best]) - px)) best = i;
    setHover(best);
  };
  const hx = hover === null ? null : xs[hover];
  let lastTick = -99;
  return (
    <div className="chart" ref={ref}>
      {series.length > 1 && <ul className="legend">{series.map((s) => <li key={s.name}><i className={s.kind === 'bars' ? 'box' : ''} style={{ background: s.color }} />{s.name}</li>)}</ul>}
      {w > 0 && (
        <div className="plot">
          <svg width={w} height={height} role="img" aria-label={label} tabIndex={0} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}
            onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); setHover((h) => Math.min(xs.length - 1, Math.max(0, (h ?? (d > 0 ? -1 : xs.length)) + d))); } }}
            onBlur={() => setHover(null)}>
            {ticks.map((t) => <g key={t}><line x1={L} x2={w - R} y1={Y(t)} y2={Y(t)} className={t === 0 ? 'base' : 'grid'} /><text x={L - 7} y={Y(t) + 4} textAnchor="end">{yFmt(t)}</text></g>)}
            {xTicks.map(([x, t]) => {
              if (x < xs[0] || x > xs[xs.length - 1]) return null;
              const at = X(x);
              const half = t.length * 3.4;
              if (at - half < lastTick || at + half > w) return null;
              lastTick = at + half + 10;
              return <text key={x} x={at} y={height - 7} textAnchor="middle">{t}</text>;
            })}
            {bars && xs.map((x, k) => series.map((s, i) => {
              const v = s.kind === 'bars' ? maps[i].get(x) ?? 0 : 0;
              if (v <= 0) return null;
              const below = stacked(x, i);
              const top = Y(below + v); const h = Math.max(0.5, Y(below) - top - (below > 0 ? 2 : 0));
              const isTop = below + v >= stacked(x) - 1e-9;
              const r = isTop ? Math.min(4, bw / 2, h) : 0;
              const l = X(x) - bw / 2;
              return <path key={s.name + x} fill={s.color} opacity={hover === null || hover === k ? 1 : 0.55} d={`M${l},${top + h}V${top + r}Q${l},${top} ${l + r},${top}H${l + bw - r}Q${l + bw},${top} ${l + bw},${top + r}V${top + h}Z`} />;
            }))}
            {refs.map((r) => <g key={r.name}><line x1={L} x2={w - R} y1={Y(r.y)} y2={Y(r.y)} className="ref" /><text x={w - R} y={Y(r.y) - 5} textAnchor="end">{r.name}</text></g>)}
            {hx !== null && !bars && <line x1={X(hx)} x2={X(hx)} y1={T} y2={T + ph} className="cross" />}
            {/* The first series is the subject, so it is drawn last, on top of what it is compared with. */}
            {[...series].reverse().map((s) => s.kind === 'bars' || !s.points.length ? null : (
              <g key={s.name}>
                {s.kind === 'area' && <path d={`${path(s.points)}L${X(s.points[s.points.length - 1][0])},${Y(Math.max(lo, 0))}L${X(s.points[0][0])},${Y(Math.max(lo, 0))}Z`} fill={s.color} opacity={0.12} />}
                <path d={path(s.points)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              </g>
            ))}
            {hx !== null && series.map((s, i) => s.kind !== 'bars' && maps[i].has(hx) && <circle key={s.name} cx={X(hx)} cy={Y(maps[i].get(hx)!)} r={4.5} fill={s.color} className="dot" />)}
          </svg>
          {hx !== null && (
            <div className="tip" style={{ left: Math.min(Math.max(0, w - 190), Math.max(0, X(hx) + (X(hx) > w / 2 ? -190 : 14))) }}>
              <b>{xName(hx)}</b>
              {series.map((s, i) => maps[i].has(hx) && <span key={s.name}><i style={{ background: s.color }} /><strong>{yFmt(maps[i].get(hx)!)}{unit}</strong> {s.name}</span>)}
            </div>
          )}
        </div>
      )}
      <details className="astable"><summary>Show as table</summary>
        <div className="scroll"><table><thead><tr><th>{table ?? ''}</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
          <tbody>{(xs.length > 400 ? xs.slice(-400) : xs).map((x) => <tr key={x}><td>{xName(x)}</td>{series.map((s, i) => <td key={s.name}>{maps[i].has(x) ? yFmt(maps[i].get(x)!) + unit : '–'}</td>)}</tr>)}</tbody></table></div>
      </details>
    </div>
  );
}

export const zoneColor = (i: number) => `var(--z${i + 1})`;
/** Time per zone as labelled bars; each row carries its own numbers. */
export function ZoneBars({ secs, kind, reference }: { secs: number[]; kind: 'power' | 'hr'; reference: number }) {
  const zones = kind === 'power' ? POWER_ZONES : HR_ZONES;
  const total = secs.reduce((a, b) => a + b, 0) || 1;
  const top = Math.max(...secs, 1);
  const unit = kind === 'power' ? 'W' : 'bpm';
  return (
    <table className="zones"><tbody>
      {zones.map((z, i) => {
        const from = i ? Math.round(zones[i - 1].upTo * reference) : 0;
        return (
          <tr key={z.name}>
            <th scope="row">{z.name}<small>{z.upTo === Infinity ? `${from}+ ${unit}` : i ? `${from}–${Math.round(z.upTo * reference) - 1} ${unit}` : `under ${Math.round(z.upTo * reference)} ${unit}`}</small></th>
            <td className="barcell"><span style={{ width: `${(secs[i] / top) * 100}%`, background: kind === 'power' ? zoneColor(i) : 'var(--hr)' }} /></td>
            <td>{clock(secs[i])}</td><td className="pct">{Math.round((secs[i] / total) * 100)}%</td>
          </tr>
        );
      })}
    </tbody></table>
  );
}

export const monthTicks = (from: number, to: number, toMs: (d: number) => number): [number, string][] => {
  const out: [number, string][] = [];
  let last = -1;
  for (let d = from; d <= to; d++) {
    const t = new Date(toMs(d));
    if (t.getMonth() !== last && t.getDate() <= 7) {
      out.push([d, t.toLocaleDateString(undefined, t.getMonth() === 0 ? { month: 'short', year: 'numeric' } : { month: 'short' })]);
      last = t.getMonth();
    }
  }
  return out;
};
