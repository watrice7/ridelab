import type { Athlete } from './analysis/types';
import { keyFor, ME } from './profiles';
import { createSavedStore } from './store';

export type DashStyle = 'corsa' | 'tele';
export interface Settings extends Athlete {
  hillFeel: number; battery: boolean; setUp: boolean; view: string; lastRoute: string;
  mode: 'free' | 'game' | 'city'; gameMins: number; gameLevel: 'easy' | 'normal' | 'hard'; sound: boolean; dash: DashStyle;
}
export const settings = createSavedStore<Settings>(keyFor(ME, 'settings'), {
  weightKg: 75, heightM: 1.78, bikeKg: 8, lthr: 165, maxHr: 185, restHr: 55, ftp: [{ from: '2000-01-01', watts: 200 }],
  hillFeel: 0.5, battery: false, setUp: false, view: 'chase', lastRoute: 'toscana',
  mode: 'free', gameMins: 30, gameLevel: 'normal', sound: true, dash: 'corsa',
});
export const currentFtp = () => settings.get().ftp.at(-1)!.watts;
export function setFtp(watts: number, from: string) {
  const s = settings.get();
  const ftp = s.setUp ? [...s.ftp.filter((f) => f.from < from), { from, watts }] : [{ from: '2000-01-01', watts }];
  settings.set({ ftp });
}
