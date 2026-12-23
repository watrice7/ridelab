import { useEffect, useState } from 'react';
import { deleteProfile, rideCount } from '../data/people';
import { activate, add, ME, nameOf, profiles, rename } from '../profiles';
import { useStore } from '../store';

export const Face = ({ name }: { name: string }) => <span className="face" aria-hidden="true">{([...name][0] ?? '').toUpperCase()}</span>;

/** Loading the app again is what opens another person's rides and settings. */
const restart = () => location.reload();

export function Profiles({ onBack }: { onBack(): void }) {
  const { list } = useStore(profiles);
  const [rides, setRides] = useState<Record<string, number>>({});
  const [sure, setSure] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState(list.find((p) => p.id === ME)!.name);
  useEffect(() => { for (const p of list) rideCount(p.id).then((n) => setRides((r) => ({ ...r, [p.id]: n }))).catch(() => {}); }, [list]);
  const count = (id: string) => (rides[id] === undefined ? '' : `${rides[id]} ${rides[id] === 1 ? 'ride' : 'rides'}`);

  return (
    <main className="page">
      <button className="link" onClick={onBack}>Back to ride</button>
      <h1>Who's riding?</h1>
      <p>Each profile has its own rides, FTP, weight, workouts and garage, saved on this device. The trainer and Click you've paired work for everyone.</p>
      {error && <p className="problem" role="alert">{error}</p>}
      <ul className="people">{list.map((p) => (
        <li key={p.id}>
          <Face name={nameOf(p)} />
          <span><b>{nameOf(p)}</b><small>{[p.id === ME && 'Riding now', count(p.id)].filter(Boolean).join(', ')}</small></span>
          {p.id !== ME && sure !== p.id && <><button className="primary" onClick={() => { activate(p.id); restart(); }}>Switch to {nameOf(p)}</button><button onClick={() => setSure(p.id)} aria-label={`Delete ${nameOf(p)}`}>Delete</button></>}
          {sure === p.id && <div className="sure"><p>Delete {nameOf(p)} and {count(p.id) || 'every ride'}? This can't be undone. To keep the rides, switch to {nameOf(p)} and make a backup first.</p>
            <div className="row"><button className="danger" onClick={async () => { setSure(null); try { await deleteProfile(p.id); } catch (e) { setError(`${nameOf(p)} could not be deleted: ${(e as Error).message}`); } }}>Delete {nameOf(p)}</button><button onClick={() => setSure(null)}>Keep</button></div></div>}
        </li>
      ))}</ul>
      <button onClick={() => { add(); restart(); }}>Add a profile</button>
      <section><h2>Your name</h2>
        <form className="row" onSubmit={(e) => { e.preventDefault(); rename(ME, name.trim()); }}><label className="field">Name<input id="my-name" className="name" maxLength={24} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} /></label><button disabled={name.trim() === list.find((p) => p.id === ME)!.name}>Save name</button></form></section>
    </main>
  );
}
