import { DURATIONS, summarize } from '../analysis/metrics';
import type { Activity, Lap, Streams } from '../analysis/types';
import { devices } from '../ble/devices';
import type { ClickButton } from '../ble/zwiftClick';
import { db, type LiveMeta, type LiveSample } from '../data/db';
import { settings } from '../settings';
import { createStore } from '../store';
import { currentBike } from '../game/garage';
import { Game, type GameEvent, type GamePlan, type GameState } from '../game/game';
import { CityGame } from '../game/cityGame';
import { Trip, type Turn } from '../world/city';
import type { Road } from '../world/route';
import { band } from './effort';
import { GEARS, RatioEstimator, START_GEAR, TRAINER_CRR, trainerGrade } from './gears';
import { CW, dragOf, stepSpeed, totalMass } from './physics';
import { WorkoutRunner, type Workout } from './workout';
import { ftpOn, localDate } from '../analysis/metrics';

export type Phase = 'ready' | 'riding' | 'paused' | 'finished';
export interface RideState {
  phase: Phase; auto: boolean; elapsed: number; distance: number; speed: number; grade: number; climbed: number;
  power: number; power3: number; cadence: number; hr: number | null; gear: number; limited: boolean;
  target: number | null; stepLeft: number; stepAge: number; stepIndex: number; intensity: number; easing: boolean; workoutDone: boolean; laps: number;
  toast?: { text: string; at: number }; game?: GameState;
}
export interface RideResult { activity: Activity; streams: Streams; newFtp?: { watts: number; how: string } }

/** Repeat an unchanged target this often, in case the trainer missed it. */
const REPEAT_MS = 10_000;
const FLUSH_S = 5;
const GEAR_KEY = 'ridelab.gear';
const RATIO_KEY = 'ridelab.ratio';

export class Ride {
  readonly store;
  readonly runner?: WorkoutRunner;
  readonly game?: Game;
  onGameEvent?: (e: GameEvent) => void;
  readonly id: string = crypto.randomUUID();
  /** Milliseconds (performance clock) of the last physics step, for smooth drawing between steps. */
  steppedAt = performance.now();
  private start = 0;
  private samples: LiveSample[] = [];
  private flushed = 0;
  private pauses: [number, number][] = [];
  private pausedAt = 0;
  private laps: Lap[] = [];
  private lapStart = 0;
  private lapStep = 0;
  private timer?: ReturnType<typeof setInterval>;
  private last = performance.now();
  private carry = 0;
  private idle = 0;
  private recent: number[] = [];
  private ratio: RatioEstimator;
  private sentAt = 0;
  private sent: { mode: 'erg' | 'sim'; value: number } | null = null;
  private skipArmed = 0;
  private lastHeight: number;
  private offs: (() => void)[] = [];
  private writing?: Promise<void>;
  private dirty = false;

  constructor(readonly route: Road, readonly workout?: Workout, private onView?: () => void, plan?: GamePlan) {
    const ftp = ftpOn(settings.get(), localDate(Date.now()));
    if (workout) this.runner = new WorkoutRunner(workout, ftp);
    if (plan) {
      const cfg = settings.get();
      const g = route instanceof Trip ? new CityGame(route, plan, ftp, totalMass(cfg)) : new Game(route, plan, ftp, totalMass(cfg));
      g.cw = dragOf(cfg); // the chasers are built like the rider, so being tall is no handicap
      g.onEvent = (e, text) => { if (text) this.toast(text); this.onGameEvent?.(e); };
      // Each chase becomes a lap, so the analysis can compare them.
      g.onChase = (secs, label, target) => { const n = this.samples.length; const start = Math.max(0, n - secs); if (n > start) this.laps.push({ start, secs: n - start, label, target }); };
      this.game = g;
    }
    this.ratio = new RatioEstimator(Number(localStorage.getItem(RATIO_KEY)) || undefined);
    this.lastHeight = route.height(0);
    const saved = localStorage.getItem(GEAR_KEY);
    const gear = saved === null ? START_GEAR : Math.min(GEARS.length - 1, Math.max(0, Number(saved) || 0));
    this.store = createStore<RideState>({
      phase: 'ready', auto: false, elapsed: 0, distance: 0, speed: 0, grade: route.grade(0), climbed: 0, power: 0, power3: 0, cadence: 0, hr: null,
      gear, limited: false, target: this.runner?.targetWatts ?? null, stepLeft: this.runner?.stepLeft ?? 0, stepAge: 0, stepIndex: 0,
      intensity: 1, easing: false, workoutDone: false, laps: 0, game: this.game?.state(0),
    });
    this.offs.push(devices.onButton((b) => this.button(b)), devices.onTrainerReady(() => { this.sent = null; }));
    this.timer = setInterval(() => this.loop(), 100);
  }

  toast(text: string) { this.store.set({ toast: { text, at: Date.now() } }); }

  // Controls
  get inErg() { return !!this.runner && !this.runner.done && this.runner.step.kind !== 'free'; }
  shift(by: 1 | -1) {
    if (this.inErg) { this.adjust(by * 0.02); return; }
    const gear = Math.min(GEARS.length - 1, Math.max(0, this.store.get().gear + by));
    this.store.set({ gear });
    localStorage.setItem(GEAR_KEY, String(gear));
    this.sentAt = 0; // a shift should be felt straight away
    this.control();
  }
  adjust(by: number) {
    if (!this.runner || this.runner.workout.test === 'ramp') return;
    this.runner.adjust(by);
    this.store.set({ intensity: this.runner.intensity });
    this.toast(`Workout at ${Math.round(this.runner.intensity * 100)}%`);
    this.control();
  }
  skip() { if (this.runner && !this.runner.done) { this.markStep(); this.runner.skip(); this.afterStep(); this.control(); } }
  extend(secs = 30) { this.runner?.extend(secs); this.toast(`${secs} seconds added to this step`); this.publish(); }
  lap() {
    if (this.game) return;
    const n = this.samples.length;
    if (n - this.lapStart < 5) return;
    this.laps.push({ start: this.lapStart, secs: n - this.lapStart, label: `Lap ${this.laps.length + 1}` });
    this.lapStart = n;
    this.store.set({ laps: this.laps.length });
    this.toast(`Lap ${this.laps.length}`);
  }
  pause(auto = false) {
    if (this.store.get().phase !== 'riding') return;
    this.pausedAt = Date.now();
    this.store.set({ phase: 'paused', auto });
    void this.flush();
  }
  resume() {
    const { phase } = this.store.get();
    if (phase === 'ready') this.start = Date.now();
    else if (phase === 'paused') {
      const secs = Math.round((Date.now() - this.pausedAt) / 1000);
      if (secs >= 1 && this.samples.length) this.pauses.push([this.samples.length, secs]);
    } else return;
    this.idle = 0;
    this.store.set({ phase: 'riding', auto: false });
  }

  steer(by: 1 | -1) {
    if (!this.game) return;
    this.game.steer(by);
    this.store.set({ game: this.game.state(this.store.get().distance) });
  }
  /** City Escape: go for one way out of the next junction. */
  take(turn: Turn) {
    if (!(this.game instanceof CityGame)) return;
    this.game.take(turn);
    this.store.set({ game: this.game.state(this.store.get().distance) });
  }
  private button(b: ClickButton) {
    if (this.game && (b === 'z' || b === 'left' || b === 'a' || b === 'right')) { this.steer(b === 'z' || b === 'left' ? -1 : 1); return; }
    if (b === 'plus') this.shift(1);
    else if (b === 'minus' || b === 'b') this.shift(-1);
    else if (b === 'y' || b === 'up') { if (this.inErg) this.adjust(0.05); else this.onView?.(); }
    else if (b === 'z' || b === 'down') { if (this.inErg) this.adjust(-0.05); else this.togglePause(); }
    else if (b === 'left' || b === 'right') this.onView?.();
    else if (b === 'a') {
      if (!this.runner || this.runner.done) this.lap();
      else if (Date.now() - this.skipArmed < 3000) { this.skipArmed = 0; this.skip(); }
      else { this.skipArmed = Date.now(); this.toast('Press A again to skip this step'); }
    }
  }
  togglePause() { if (this.store.get().phase === 'riding') this.pause(); else this.resume(); }

  // Loop
  private loop() {
    const now = performance.now();
    const dt = Math.min(5, (now - this.last) / 1000);
    this.last = now;
    this.step(dt);
    this.steppedAt = now;
  }

  /** Advance the ride by dt seconds. Independent of drawing. */
  step(dt: number) {
    const s = this.store.get();
    if (s.phase === 'finished') return;
    const live = devices.live;
    const power = Math.max(0, live.power ?? 0);
    const cadence = live.cadence ?? 0;
    this.recent.push(power);
    if (this.recent.length > 30) this.recent.shift();
    const power3 = this.recent.reduce((a, b) => a + b, 0) / this.recent.length;
    if (live.speed !== null) this.ratio.add(live.speed, cadence);

    if (s.phase === 'ready' || (s.phase === 'paused' && s.auto)) {
      if (power > 15 && cadence > 20) this.resume();
    }
    if (this.store.get().phase !== 'riding') {
      this.store.set({ power, power3, cadence, hr: live.hr });
      this.control();
      return;
    }

    const kg = totalMass(settings.get());
    const cw = dragOf(settings.get());
    const bike = this.game && currentBike();
    let speed = bike ? stepSpeed(s.speed, power, s.grade, kg - bike.kgOff, dt, cw * bike.aero) : stepSpeed(s.speed, power, s.grade, kg, dt, cw);
    const distance = s.distance + speed * dt;
    if (this.game) speed *= this.game.step(dt, s.distance, { power: live.power, speed, distance, grade: s.grade });
    const on = this.game?.on;
    const h = this.route.height(distance, on);
    const climbed = s.climbed + Math.max(0, h - this.lastHeight);
    this.lastHeight = h;

    this.idle = power < 5 && cadence < 10 ? this.idle + dt : 0;
    if (this.idle > 6 && (speed < 0.6 || this.runner)) { this.store.set({ speed: 0, distance, power, power3, cadence, hr: live.hr }); this.pause(true); return; }

    if (this.runner && !this.runner.done) {
      const before = this.runner.index;
      this.judge(dt, live.power);
      const say = this.runner.step.text?.find((x) => x.at >= this.runner!.t && x.at < this.runner!.t + dt);
      if (say) this.toast(say.msg);
      this.runner.tick(dt, live.power === null ? null : cadence);
      if (this.runner.index !== before || this.runner.done) { this.praise(before); this.markStep(); this.afterStep(); }
    }
    this.store.set({ speed, distance, climbed, grade: this.route.grade(distance, on), game: this.game?.state(distance), power, power3, cadence, hr: live.hr, elapsed: s.elapsed + dt });
    this.publish();

    this.carry += dt;
    while (this.carry >= 1) {
      this.carry -= 1;
      this.samples.push({
        power: live.power ?? NaN, cadence: live.cadence ?? NaN, hr: live.hr ?? NaN, speed, distance, altitude: h,
        gear: this.inErg ? NaN : s.gear + 1, target: this.runner?.targetWatts ?? NaN,
      });
    }
    if (this.samples.length - this.flushed >= FLUSH_S) void this.flush();
    this.control();
  }

  /** Seconds of this step that counted, and how many of them were on target. */
  private aim = { secs: 0, hit: 0 };
  private judge(dt: number, power: number | null) {
    const goal = this.runner!.targetWatts;
    if (goal === null || power === null || this.runner!.t < 5) return;
    this.aim.secs += dt;
    if (Math.abs(power - goal) <= band(goal)) this.aim.hit += dt;
  }
  /** A word after each interval that was hard enough to deserve one. */
  private praise(index: number) {
    const { secs, hit } = this.aim;
    this.aim = { secs: 0, hit: 0 };
    const step = this.workout!.steps[index];
    if (secs < 20 || Math.max(step.from, step.to) < 0.85 || this.runner!.done) return;
    const pct = Math.round((hit / secs) * 100);
    this.toast(`${pct >= 90 ? 'Nailed it' : pct >= 70 ? 'Good work' : 'Done'}. On target for ${pct}% of that one`);
  }
  /** Power and target for the last `n` seconds, oldest first. */
  trace(n: number) { return this.samples.slice(-n).map((s) => ({ power: s.power, target: s.target })); }

  private publish() {
    const r = this.runner;
    if (r) this.store.set({ target: r.targetWatts, stepLeft: r.stepLeft, stepAge: r.t, stepIndex: r.index, intensity: r.intensity, easing: r.easing, workoutDone: r.done });
  }
  private markStep() {
    const n = this.samples.length;
    const step = this.workout!.steps[this.lapStep];
    if (n > this.lapStart) this.laps.push({ start: this.lapStart, secs: n - this.lapStart, label: step?.label });
    this.lapStart = n;
  }
  private afterStep() {
    const r = this.runner!;
    this.lapStep = r.index;
    this.sentAt = 0;
    this.publish();
    if (r.done) this.toast(r.failed ? 'Test over. Spin easy, then finish.' : 'Workout complete. Keep riding or finish.');
  }

  /** Send the trainer its target when it has changed enough to matter. */
  private control() {
    const t = devices.trainer;
    if (!t) return;
    const s = this.store.get();
    const now = Date.now();
    const target = this.runner && !this.runner.done ? this.runner.targetWatts : null;
    if (target !== null) {
      const value = s.phase === 'paused' ? Math.min(target, 60) : target;
      const jump = this.sent?.mode !== 'erg' || Math.abs(this.sent.value - value) >= 20;
      if (this.sent?.mode === 'erg' && this.sent.value === value && now - this.sentAt < REPEAT_MS) return;
      if (!jump && now - this.sentAt < 1000) return;
      t.setPower(value);
      this.sent = { mode: 'erg', value };
    } else {
      if (now - this.sentAt < 700) return;
      const cfg = settings.get();
      const { grade, limited } = trainerGrade({
        grade: s.grade, hillFeel: cfg.hillFeel, ratio: GEARS[s.gear], realRatio: this.ratio.value,
        cadence: s.cadence, roadSpeed: s.speed, kg: totalMass(cfg),
      });
      if (limited !== s.limited) this.store.set({ limited });
      if (this.sent?.mode === 'sim' && Math.abs(this.sent.value - grade) < 0.08 && now - this.sentAt < REPEAT_MS) return;
      t.setSimulation(grade, TRAINER_CRR, CW);
      this.sent = { mode: 'sim', value: grade };
    }
    this.sentAt = now;
  }

  // Saving
  /** Store everything recorded so far. While one write is under way, later calls join a single follow-up. */
  private flush(): Promise<void> {
    this.dirty = true;
    this.writing ??= (async () => {
      while (this.dirty) {
        this.dirty = false;
        if (!this.samples.length) break;
        const upTo = this.samples.length;
        const data = this.samples.slice(this.flushed, upTo);
        const meta: LiveMeta = {
          id: this.id, start: this.start, name: this.name, routeId: this.route.def.id, workoutId: this.workout?.id,
          laps: [...this.laps], pauses: [...this.pauses], updated: Date.now(), game: this.game?.result(),
        };
        try {
          await db.transaction('rw', db.chunks, db.live, async () => {
            if (data.length) await db.chunks.add({ rideId: this.id, data });
            await db.live.put(meta);
          });
          this.flushed = upTo;
        } catch (e) { console.error('Could not save ride progress', e); break; } // the next flush tries again
      }
    })().finally(() => { this.writing = undefined; });
    return this.writing;
  }
  private get name() { return this.workout?.name ?? (this.game instanceof CityGame ? 'City Escape' : this.game ? `Getaway, ${this.route.def.name}` : this.route.def.name); }

  async finish(): Promise<RideResult | null> {
    clearInterval(this.timer);
    this.offs.forEach((f) => f());
    if (this.workout && this.runner && !this.runner.done) this.markStep();
    else if (!this.game && this.laps.length && this.samples.length > this.lapStart) this.laps.push({ start: this.lapStart, secs: this.samples.length - this.lapStart, label: this.workout ? 'After workout' : `Lap ${this.laps.length + 1}` });
    this.store.set({ phase: 'finished' });
    localStorage.setItem(RATIO_KEY, String(this.ratio.value));
    devices.trainer?.setSimulation(0, TRAINER_CRR, CW);
    await this.flush();
    if (this.samples.length < 30) { await discardLive(this.id); return null; }
    return buildRide({
      id: this.id, start: this.start, name: this.name, routeId: this.route.def.id, workoutId: this.workout?.id,
      laps: this.laps, pauses: this.pauses, updated: Date.now(), game: this.game?.result(),
    }, this.samples, this.workout);
  }
  /** Leave without saving. */
  async abandon() {
    clearInterval(this.timer);
    this.offs.forEach((f) => f());
    this.store.set({ phase: 'finished' });
    devices.trainer?.setSimulation(0, TRAINER_CRR, CW);
    await this.writing;
    await discardLive(this.id);
  }
}

export async function discardLive(id: string) {
  await db.transaction('rw', db.chunks, db.live, async () => { await db.chunks.where('rideId').equals(id).delete(); await db.live.delete(id); });
}
export async function recoverRide(meta: LiveMeta, workout?: Workout): Promise<RideResult> {
  const chunks = await db.chunks.where('rideId').equals(meta.id).sortBy('seq');
  return buildRide(meta, chunks.flatMap((c) => c.data), workout);
}

export function buildRide(m: LiveMeta, samples: LiveSample[], workout?: Workout): RideResult {
  const n = samples.length;
  const col = (k: keyof LiveSample) => {
    const a = new Float32Array(n);
    let any = false;
    for (let i = 0; i < n; i++) { a[i] = samples[i][k]; if (a[i] === a[i]) any = true; }
    return any ? a : undefined;
  };
  const streams: Streams = { n, pauses: m.pauses.filter(([i]) => i < n) };
  for (const k of ['power', 'hr', 'cadence', 'speed', 'distance', 'altitude', 'gear', 'target'] as const) { const c = col(k); if (c) streams[k] = c; }
  const laps = m.laps.map((l) => {
    const t = streams.target?.subarray(l.start, l.start + l.secs).filter((x) => x === x);
    return t && t.length > l.secs * 0.8 ? { ...l, target: Math.round(t.reduce((a, b) => a + b, 0) / t.length) } : l;
  });
  let climbed = 0;
  for (let i = 1; i < n; i++) climbed += Math.max(0, samples[i].altitude - samples[i - 1].altitude);
  const activity: Activity = {
    id: m.id, start: m.start, name: m.name, source: 'RideLab', indoor: true, secs: n,
    elapsed: n + streams.pauses.reduce((a, [, s]) => a + s, 0), distance: samples[n - 1]?.distance ?? 0, ascent: climbed,
    workoutId: m.workoutId, routeId: m.routeId, laps: laps.length ? laps : undefined, game: m.game, summary: summarize(streams, settings.get(), m.start),
  };
  return { activity, streams, newFtp: testResult(activity, workout) };
}

export function testResult(a: Activity, w?: Workout): RideResult['newFtp'] {
  const c = a.summary.curve;
  if (!c || !w?.test) return undefined;
  const best = (d: number) => c[DURATIONS.indexOf(d)] ?? 0;
  if (w.test === 'ramp') {
    if (a.secs < 480 || !best(60)) return undefined;
    return { watts: Math.round(best(60) * 0.75), how: `75% of your best minute, ${Math.round(best(60))} W` };
  }
  if (!best(1200)) return undefined;
  return { watts: Math.round(best(1200) * 0.95), how: `95% of your best 20 minutes, ${Math.round(best(1200))} W` };
}
