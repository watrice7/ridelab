import { useRef, useState } from 'react';
import { db } from '../data/db';
import { LIBRARY, TESTS, TYPES } from '../engine/library';
import { plannedLoad, totalSecs, type Step, type Workout } from '../engine/workout';
import { parseZwo } from '../engine/zwo';
import { currentFtp } from '../settings';
import { hours, int, span } from './format';
import { toTop, useLive } from './hooks';
import { WorkoutShape } from './WorkoutShape';

const TIMES = [['Any length', 0, 1e9], ['Up to 40 min', 0, 2400], ['40 to 60 min', 2401, 3600], ['Over an hour', 3601, 1e9]] as const;

export function Workouts({ type, onRide }: { type?: string; onRide(w: Workout): void }) {
  const [kind, setKind] = useState(type ?? '');
  const [time, setTime] = useState(0);
  const own = useLive(() => db.workouts.toArray()) ?? [];
  const [open, setOpen] = useState<Workout | null>(null);
  const [draft, setDraft] = useState<Workout | null>(null);
  const [msg, setMsg] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const load = async (files: FileList | null) => {
    let ok = 0;
    const bad: string[] = [];
    for (const f of files ?? []) {
      try { await db.workouts.put(parseZwo(await f.text(), crypto.randomUUID())); ok++; } catch (e) { bad.push(`${f.name}: ${(e as Error).message}`); }
    }
    setMsg([ok ? `Added ${ok} workout${ok > 1 ? 's' : ''}.` : '', ...bad].filter(Boolean).join(' '));
  };
  if (draft) return <Builder start={draft} onClose={() => setDraft(null)} />;
  if (open) return <Detail w={open} onBack={() => { setOpen(null); toTop(); }} onRide={() => onRide(open)} onEdit={() => { setDraft({ ...open, id: open.custom ? open.id : crypto.randomUUID(), name: open.custom ? open.name : `${open.name} (my version)`, custom: true, test: undefined }); setOpen(null); toTop(); }} />;
  const fits = (w: Workout) => { const t = totalSecs(w); return t >= TIMES[time][1] && t <= TIMES[time][2]; };
  const group = (title: string, all: Workout[], about?: string) => { const list = all.filter(fits); return list.length > 0 && (
    <section key={title}><h2>{title}</h2>{about && <p className="quiet">{about}</p>}<ul className="cards">{list.map((w) => (
      <li key={w.id}><button onClick={() => { setOpen(w); toTop(); }}><WorkoutShape workout={w} height={56} /><b>{w.name}</b><span>{hours(totalSecs(w))}{!w.test && `, load ${int(plannedLoad(w).tss)}`}</span></button></li>
    ))}</ul></section>
  ); };
  return (
    <main className="page">
      <div className="titlebar"><h1>Workouts</h1><div className="row">
        <button onClick={() => setDraft({ id: crypto.randomUUID(), name: 'My workout', about: '', focus: 'Custom', custom: true, steps: [{ kind: 'ramp', secs: 600, from: 0.45, to: 0.75, label: 'Warm up' }, { kind: 'steady', secs: 600, from: 0.9, to: 0.9 }, { kind: 'ramp', secs: 300, from: 0.6, to: 0.4, label: 'Cool down' }] })}>Build a workout</button>
        <button onClick={() => file.current!.click()}>Import .zwo</button>
        <input id="zwo-file" ref={file} type="file" multiple hidden accept=".zwo,.xml,application/octet-stream" onChange={(e) => { void load(e.target.files); e.target.value = ''; }} />
      </div></div>
      {msg && <p role="status">{msg}</p>}
      <div className="filters" role="group" aria-label="Kind of workout">
        {['', 'Yours', ...TYPES.map((t) => t.focus), 'Test'].map((f) => (f !== 'Yours' || own.length > 0) && <button key={f} className={f ? `chip ${f.replace(/\W/g, '')}` : 'chip'} aria-pressed={kind === f} onClick={() => setKind(f)}>{f || 'All'}</button>)}
        <select id="w-time" aria-label="How long" value={time} onChange={(e) => setTime(+e.target.value)}>{TIMES.map((t, i) => <option key={t[0]} value={i}>{t[0]}</option>)}</select>
      </div>
      {(!kind || kind === 'Yours') && group('Yours', own)}
      {TYPES.map((t) => (!kind || kind === t.focus) && group(t.focus, LIBRARY.filter((w) => w.focus === t.focus), t.about))}
      {(!kind || kind === 'Test') && group('Find your FTP', TESTS, 'Every target in the app is a share of your FTP. Test it again every month or two.')}
      {![...own.filter(() => !kind || kind === 'Yours'), ...LIBRARY.filter((w) => !kind || w.focus === kind), ...(!kind || kind === 'Test' ? TESTS : [])].some(fits) && <p>No {kind === 'Test' ? 'tests' : `${kind.toLowerCase()} workouts`} of that length. Try another length, or build your own.</p>}
    </main>
  );
}

function Detail({ w, onBack, onRide, onEdit }: { w: Workout; onBack(): void; onRide(): void; onEdit(): void }) {
  const ftp = currentFtp();
  const p = plannedLoad(w);
  // Collapse repeats so ten identical intervals read as one line.
  const lines: { n: number; steps: Step[] }[] = [];
  const same = (a: Step[], b: Step[]) => a.every((s, i) => b[i] && s.kind === b[i].kind && s.secs === b[i].secs && s.from === b[i].from && s.to === b[i].to);
  for (let i = 0; i < w.steps.length;) {
    let best = { n: 1, len: 1 };
    for (const len of [1, 2, 4]) {
      let n = 1;
      while (i + (n + 1) * len <= w.steps.length && same(w.steps.slice(i, i + len), w.steps.slice(i + n * len, i + (n + 1) * len))) n++;
      if (n > 1 && n * len > best.n * best.len) best = { n, len };
    }
    lines.push({ n: best.n, steps: w.steps.slice(i, i + best.len) });
    i += best.n * best.len;
  }
  const say = (s: Step) => `${span(s.secs)} ${s.kind === 'free' ? 'in your own gears' : s.kind === 'ramp' ? `from ${Math.round(s.from * ftp)} to ${Math.round(s.to * ftp)} W` : `at ${Math.round(s.from * ftp)} W`}${s.cadence ? `, ${s.cadence} rpm` : ''}`;
  return (
    <main className="page">
      <button className="link" onClick={onBack}>Back to workouts</button>
      <h1>{w.name}</h1>
      {w.about && <p className="lede">{w.about}</p>}
      <WorkoutShape workout={w} height={150} ftpLine />
      <p>{hours(totalSecs(w))}{!w.test && `, expected load ${int(p.tss)}, intensity ${Math.round(p.intensity * 100)}%`}. Watts are for your FTP of {ftp}.</p>
      <div className="row"><button className="primary" onClick={onRide}>Ride this</button>{!w.test && <button onClick={onEdit}>{w.custom ? 'Edit' : 'Make my own version'}</button>}</div>
      <ol className="steps">{lines.map((l, i) => <li key={i}>{l.n > 1 && <b>{l.n} times</b>}{l.steps.map((s, k) => <span key={k}>{say(s)}</span>)}</li>)}</ol>
    </main>
  );
}

function Builder({ start, onClose }: { start: Workout; onClose(): void }) {
  const [w, setW] = useState(start);
  const [err, setErr] = useState('');
  const ftp = currentFtp();
  const put = (steps: Step[]) => setW({ ...w, steps });
  const edit = (i: number, p: Partial<Step>) => put(w.steps.map((s, k) => (k === i ? { ...s, ...p } : s)));
  const move = (i: number, d: number) => { const s = [...w.steps]; const [x] = s.splice(i, 1); s.splice(i + d, 0, x); put(s); };
  const save = async () => {
    if (!w.name.trim()) { setErr('Give the workout a name.'); return; }
    if (!w.steps.length || w.steps.some((s) => !(s.secs >= 5))) { setErr('Every step needs to be at least 5 seconds.'); return; }
    await db.workouts.put({ ...w, name: w.name.trim() });
    onClose();
  };
  const p = plannedLoad(w);
  return (
    <main className="page builder">
      <button className="link" onClick={onClose}>Back without saving</button>
      <label className="field title">Name<input id="w-name" value={w.name} onChange={(e) => setW({ ...w, name: e.target.value })} /></label>
      <WorkoutShape workout={w} height={130} ftpLine />
      <p>{hours(totalSecs(w))}, load {int(p.tss)}</p>
      <ul className="edit">
        {w.steps.map((s, i) => (
          <li key={i}>
            <label className="field">Type<select id={`k${i}`} value={s.kind} onChange={(e) => edit(i, { kind: e.target.value as Step['kind'], to: e.target.value === 'ramp' ? s.to || s.from : s.from, from: s.from || 0.6 })}><option value="steady">Steady</option><option value="ramp">Ramp</option><option value="free">Free</option></select></label>
            <Num id={`m${i}`} label="Minutes" value={s.secs / 60} step={0.25} min={0} max={300} onChange={(x) => edit(i, { secs: Math.round(x * 60) })} />
            {s.kind !== 'free' && <Num id={`f${i}`} label={s.kind === 'ramp' ? 'From % FTP' : '% of FTP'} value={Math.round(s.from * 100)} min={20} max={300} onChange={(x) => edit(i, s.kind === 'ramp' ? { from: x / 100 } : { from: x / 100, to: x / 100 })} />}
            {s.kind === 'ramp' && <Num id={`t${i}`} label="To % FTP" value={Math.round(s.to * 100)} min={20} max={300} onChange={(x) => edit(i, { to: x / 100 })} />}
            <span className="watts">{s.kind === 'free' ? 'your gears' : s.kind === 'ramp' ? `${Math.round(s.from * ftp)}–${Math.round(s.to * ftp)} W` : `${Math.round(s.from * ftp)} W`}</span>
            <div className="row tight">
              <button className="small" disabled={i === 0} onClick={() => move(i, -1)}>Up</button><button className="small" disabled={i === w.steps.length - 1} onClick={() => move(i, 1)}>Down</button>
              <button className="small" onClick={() => put([...w.steps.slice(0, i + 1), { ...s }, ...w.steps.slice(i + 1)])}>Copy</button><button className="small" onClick={() => put(w.steps.filter((_, k) => k !== i))}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
      {err && <p className="problem" role="alert">{err}</p>}
      <div className="row">
        <button onClick={() => put([...w.steps, { kind: 'steady', secs: 300, from: 0.7, to: 0.7 }])}>Add a step</button>
        <button onClick={() => put([...w.steps, ...Array.from({ length: 5 }, () => [{ kind: 'steady', secs: 180, from: 1.15, to: 1.15 }, { kind: 'steady', secs: 180, from: 0.5, to: 0.5 }] as Step[]).flat()])}>Add 5 × 3 min intervals</button>
        <button className="primary" onClick={save}>Save workout</button>
        <button onClick={async () => { await db.workouts.delete(w.id); onClose(); }}>Delete workout</button>
      </div>
    </main>
  );
}

export function Num({ id, label, value, onChange, min, max, step = 1, unit }: { id: string; label: string; value: number; onChange(x: number): void; min: number; max: number; step?: number; unit?: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="field">{label}{unit && ` (${unit})`}
      <input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} value={text ?? value} onFocus={(e) => { setText(String(value)); e.target.select(); }}
        onChange={(e) => { setText(e.target.value); const x = parseFloat(e.target.value); if (x >= min && x <= max) onChange(x); }} onBlur={() => setText(null)} />
    </label>
  );
}
