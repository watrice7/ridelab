import type { GameEvent } from './game';

/** Small synthesised sounds, so there is nothing to download. */
export class GameSound {
  private ctx?: AudioContext;
  private siren?: { osc: OscillatorNode; gain: GainNode };
  /** What chases you: a siren, or motorbike engines. */
  engines = false;
  private coin = 0;

  constructor() {
    try {
      // Mix with whatever music is already playing rather than stopping it.
      const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'ambient';
      this.ctx = new AudioContext();
      if (this.ctx.state === 'suspended') addEventListener('pointerdown', () => void this.ctx?.resume(), { once: true });
    } catch { /* silent is fine */ }
  }
  private note(freq: number, at: number, secs: number, type: OscillatorType = 'triangle', vol = 0.12) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const o = c.createOscillator(); const g = c.createGain();
    const t = c.currentTime + at;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + secs);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + secs);
  }
  play(e: GameEvent) {
    const run = (f: number[], gap: number, secs: number, type?: OscillatorType) => f.forEach((x, i) => this.note(x, i * gap, secs, type));
    if (e === 'coin') { this.coin = (this.coin + 1) % 7; this.note(880 * 2 ** (this.coin / 12), 0, 0.16, 'triangle', 0.07); }
    else if (e === 'block') run([120, 90], 0.05, 0.2, 'square');
    else if (e === 'away' || e === 'done') run([523, 659, 784, 1047], 0.11, 0.35);
    else if (e === 'busted') run([330, 262, 196], 0.2, 0.4, 'sawtooth');
    else if (e === 'trap' || e === 'fork') run([659, 988], 0.1, 0.25);
    else if (e === 'close') run([1320, 1760], 0.05, 0.12);
    else if (e === 'chase') run([392, 392, 523], 0.14, 0.22, 'square');
  }
  /** How loud they are follows how close they are. Null turns it off. */
  chase(gap: number | null) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    if (gap === null) { if (this.siren) { this.siren.gain.gain.setTargetAtTime(0, c.currentTime, 0.2); this.siren.osc.stop(c.currentTime + 1); this.siren = undefined; } return; }
    if (!this.siren) {
      const osc = c.createOscillator(); const gain = c.createGain(); const lfo = c.createOscillator(); const depth = c.createGain();
      gain.gain.value = 0;
      if (this.engines) { osc.type = 'sawtooth'; osc.frequency.value = 92; lfo.frequency.value = 0.7; depth.gain.value = 16; } else { osc.type = 'triangle'; osc.frequency.value = 800; lfo.frequency.value = 0.45; depth.gain.value = 260; }
      lfo.connect(depth).connect(osc.frequency); osc.connect(gain).connect(c.destination);
      osc.onended = () => lfo.stop();
      osc.start(); lfo.start();
      this.siren = { osc, gain };
    }
    if (this.engines) this.siren.osc.frequency.setTargetAtTime(92 + 60 * Math.max(0, 1 - gap / 90), c.currentTime, 0.5);
    this.siren.gain.gain.setTargetAtTime(0.008 + 0.07 * Math.max(0, 1 - gap / 90) ** 2, c.currentTime, 0.3);
  }
  close() { void this.ctx?.close().catch(() => {}); this.ctx = undefined; }
}
