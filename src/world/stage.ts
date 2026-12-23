import { Color, Fog, Mesh, InstancedMesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { REAR, type GameView } from './gameProps';
import { Rider } from './rider';
import type { Road } from './route';

export interface WorldState { distance: number; speed: number; cadence: number; power: number; game?: GameView }
/** Where to draw the rear camera, in CSS pixels from the top left of the canvas. */
export interface Rect { x: number; y: number; w: number; h: number }
export interface Look { frame: string; trim: string; deep?: boolean }
/** 'preview' runs at 30 fps like battery saver, but keeps the reflections. */
export type Quality = 'auto' | 'battery' | 'preview';
export type View = 'chase' | 'close' | 'side' | 'front';
export const VIEWS: View[] = ['chase', 'close', 'side', 'front'];


/** What every 3D world shares: the renderer, the rider, the cameras and keeping the frame rate up. */
export abstract class Stage {
  view: View = 'chase';
  quality: Quality = 'auto';
  /** Set to show what is behind the rider. */
  rear: Rect | null = null;
  readonly rider: Rider;
  protected hasRear = false;
  protected rearCamera = new PerspectiveCamera(50, 2, 0.5, 340);
  protected size = { w: 1, h: 1 };
  protected drawn = { calls: 0, triangles: 0 };
  protected side = 1.7;
  protected renderer: WebGLRenderer;
  protected scene = new Scene();
  protected camera = new PerspectiveCamera(58, 1, 0.3, 2600);
  protected eye = new Vector3();
  protected look = new Vector3();
  protected placed = false;
  /** True on the first frame and after a jump, when everything should appear at once. */
  protected fresh = true;
  protected ratio: number;
  private maxRatio: number;
  private frameMs = 16;
  private slow = 0;
  private fast = 0;
  private skip = false;
  protected time = 0;

  constructor(canvas: HTMLCanvasElement, protected road: Road, protected fogRange: [number, number], look?: Look) {
    this.rider = new Rider(look);
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.maxRatio = Math.min(2, window.devicePixelRatio || 1);
    this.ratio = this.maxRatio;
    this.renderer.setPixelRatio(this.ratio);
    this.scene.fog = new Fog(new Color(road.def.theme.fog), ...fogRange);
    this.rearCamera.layers.set(REAR);
  }
  abstract update(s: WorldState, dt: number): void;
  /** Frames still run late at the lowest resolution: drop something else. */
  protected strained() {}
  /** Anything to draw before the main view. */
  protected before() {}

  resize(w: number, h: number) {
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.size = { w, h };
    this.camera.aspect = w / h;
    this.camera.fov = w > h ? 56 : 70;
    this.camera.updateProjectionMatrix();
  }

  /** Put the rider on the road and the cameras behind them. */
  protected follow(s: WorldState, dt: number) {
    this.time += dt;
    const on = s.game?.on ?? null;
    const p = this.road.at(s.distance, on);
    const y = this.road.height(s.distance, on);
    const ahead = this.road.at(s.distance + 12, on);
    let turn = ahead.heading - p.heading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / 12;
    const side = { x: -Math.cos(p.heading), z: Math.sin(p.heading) };
    const g = this.rider.group;
    const was = this.side;
    this.side = s.game ? this.side + (s.game.x - this.side) * Math.min(1, dt * 10) : 1.7;
    if (dt > 0) turn -= ((this.side - was) / dt) * 0.004;
    g.position.set(p.x + side.x * this.side, y, p.z + side.z * this.side);
    g.rotation.set(-Math.atan(this.road.grade(s.distance, on) / 100), p.heading, 0, 'YXZ');
    this.rider.update(dt, s.speed, s.cadence, s.power, turn);

    const f = { x: Math.sin(p.heading), z: Math.cos(p.heading) };
    const put = (back: number, up: number, out: number, lookAhead: number, lookUp: number): [Vector3, Vector3] => {
      const h = Math.max(this.road.height(s.distance - back, on), y - 1);
      return [new Vector3(g.position.x - f.x * back + side.x * out, h + up, g.position.z - f.z * back + side.z * out),
        new Vector3(g.position.x + f.x * lookAhead, this.road.height(s.distance + lookAhead, on) + lookUp, g.position.z + f.z * lookAhead)];
    };
    const [eye, look] = this.view === 'chase' ? put(5.6, 2.35, -0.9, 9, 1.0)
      : this.view === 'close' ? put(2.7, 1.75, -0.55, 8, 1.1)
        : this.view === 'side' ? put(-0.6, 1.3, -4.2, 0.4, 0.95) : put(-4.6, 1.5, -1.5, 0, 1.0);
    const k = this.placed ? 1 - Math.exp(-dt * 9) : 1;
    // Follow relative to the rider, so the camera never lags behind at speed.
    if (this.placed) { const v = s.speed * dt; this.eye.x += f.x * v; this.eye.z += f.z * v; this.look.x += f.x * v; this.look.z += f.z * v; }
    this.eye.lerp(eye, k);
    this.look.lerp(look, k);
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.look);

    if (this.hasRear && s.game) {
      this.rearCamera.position.set(p.x, y + 1.9, p.z);
      // Zoomed so the cops are easy to see far off and fill the view when they are close.
      const far = 12 + Math.max(0, s.game.cops?.gap ?? 60);
      this.rearCamera.fov = (2 * Math.atan((3.4 + far * 0.075) / 2 / far) * 180) / Math.PI;
      const b = this.road.at(s.distance - far, on);
      this.rearCamera.lookAt(b.x, this.road.height(s.distance - far, on) + 1.1, b.z);
    }
    this.fresh = !this.placed;
    this.placed = true;
  }

  snap() { this.placed = false; }

  /** Draw a frame. Returns false when skipped to hold 30 fps in battery mode. */
  render(frameMs: number): boolean {
    if (this.quality !== 'auto') {
      this.skip = !this.skip;
      if (this.skip) return false;
    }
    this.before();
    this.renderer.render(this.scene, this.camera);
    const { calls, triangles } = this.renderer.info.render;
    this.drawn = { calls, triangles };
    if (this.rear && this.hasRear) this.renderRear(this.rear);
    this.tune(frameMs);
    return true;
  }

  /** A small second view with only the road, the ground and the cops in it, and fog close in. */
  protected renderRear(r: Rect) {
    const gl = this.renderer;
    const fog = this.scene.fog as Fog;
    const y = this.size.h - r.y - r.h;
    this.rearCamera.aspect = r.w / r.h;
    this.rearCamera.updateProjectionMatrix();
    gl.setViewport(r.x, y, r.w, r.h); gl.setScissor(r.x, y, r.w, r.h); gl.setScissorTest(true);
    gl.setClearColor(fog.color); gl.clear(true, true, false);
    fog.near = 90; fog.far = 330;
    gl.autoClear = false;
    gl.render(this.scene, this.rearCamera);
    gl.autoClear = true;
    fog.near = this.fogRange[0]; fog.far = this.fogRange[1];
    gl.setScissorTest(false); gl.setViewport(0, 0, this.size.w, this.size.h);
    this.drawn.calls += gl.info.render.calls; this.drawn.triangles += gl.info.render.triangles;
  }

  /** Give up sharpness before smoothness: resolution drops when frames run late and returns when they don't. */
  private tune(ms: number) {
    if (ms > 250) return;
    this.frameMs += (ms - this.frameMs) * 0.05;
    const due = this.quality === 'auto' ? 16.7 : 33.4;
    this.slow = this.frameMs > due * 1.2 ? this.slow + 1 : 0;
    this.fast = this.frameMs < due * 1.05 ? this.fast + 1 : 0;
    const min = Math.min(0.75, this.maxRatio);
    if (this.slow > 45 && this.ratio > min) { this.setRatio(Math.max(min, this.ratio * 0.85)); this.slow = 0; }
    else if (this.slow > 90) { this.strained(); this.slow = 0; }
    else if (this.fast > 900 && this.ratio < this.maxRatio) { this.setRatio(Math.min(this.maxRatio, this.ratio * 1.1)); this.fast = 0; }
  }
  private setRatio(r: number) { this.ratio = r; this.renderer.setPixelRatio(r); }

  stats() { return { ...this.drawn, ratio: this.ratio, frameMs: this.frameMs, geometries: this.renderer.info.memory.geometries }; }

  dispose() {
    this.scene.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); for (const m of [o.material].flat()) m.dispose(); } if (o instanceof InstancedMesh) o.dispose(); });
    this.renderer.dispose();
  }
}
