import Dexie from 'dexie';
import { dbFor, forget, ME } from '../profiles';
import { db } from './db';

/** How many rides someone has, without switching to them. */
export async function rideCount(id: string): Promise<number> {
  if (id === ME) return db.activities.count();
  if (!(await Dexie.exists(dbFor(id)))) return 0;
  const other = new Dexie(dbFor(id));
  try { await other.open(); return await other.table('activities').count(); } finally { other.close(); }
}
/** Remove someone and everything they saved. */
export async function deleteProfile(id: string) {
  if (id === ME) db.close();
  await Dexie.delete(dbFor(id));
  forget(id);
}
