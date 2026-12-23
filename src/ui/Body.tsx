import { FT, LB } from './format';
import { Num } from './Workouts';

const INCH = FT / 12;
/** A weight kept in kilograms and shown in pounds. */
export const Weight = ({ id, label, kg, min, max, onChange }: { id: string; label: string; kg: number; min: number; max: number; onChange(kg: number): void }) =>
  <Num id={id} label={label} unit="lb" value={Math.round((kg / LB) * 10) / 10} min={min} max={max} step={0.5} onChange={(lb) => onChange(lb * LB)} />;

/** A height kept in metres and shown in feet and inches. */
export function Height({ m, onChange }: { m: number; onChange(m: number): void }) {
  const all = Math.round(m / INCH);
  const ft = Math.floor(all / 12);
  const inches = all % 12;
  return (
    <fieldset className="tall"><legend>Your height</legend>
      <div><Num id="height-ft" label="ft" value={ft} min={3} max={7} onChange={(x) => onChange((Math.round(x) * 12 + inches) * INCH)} /><Num id="height-in" label="in" value={inches} min={0} max={11} onChange={(x) => onChange((ft * 12 + Math.round(x)) * INCH)} /></div>
    </fieldset>
  );
}
