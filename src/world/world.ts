import {
  BackSide, BufferAttribute, BufferGeometry, Color, DirectionalLight, Fog, HemisphereLight, IcosahedronGeometry, InstancedMesh,
  Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, ShaderMaterial, SphereGeometry,
  Vector3, WebGLRenderer,
} from 'three';
import { hash } from './noise';
import { Rider } from './rider';
import type { Route } from './route';
import { bake, buildArch, buildRoad, buildTile, Ground, placeProps, propGeometry, TILE, type Light, type Prop, type PropKind } from './scenery';

export interface WorldState { distance: number; speed: number; cadence: number; power: number }
export type Quality = 'auto' | 'battery';
export type View = 'chase' | 'close' | 'side' | 'front';
export const VIEWS: View[] = ['chase', 'close', 'side', 'front'];

const VIEW_M = 1150;
const NEAR_M = 300;
const PROP_M = 620;
const ROAD_CHUNK = 200;
const MAX: Record<PropKind, number> = { pine: 1100, tree: 700, rock: 160, house: 60, tuft: 1500 };

interface Tile { mesh: Mesh; fine: boolean; tx: number; tz: number; props?: Prop[] }

export class World {
  view: View = 'chase';
  quality: Quality = 'auto';
  readonly rider = new Rider();
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(58, 1, 0.3, 2600);
  private ground: Ground;
  private light: Light;
  private tiles = new Map<string, Tile>();
  private roads = new Map<number, Mesh>();
  private mat = new MeshBasicMaterial({ vertexColors: true });
  private pools = {} as Record<PropKind, InstancedMesh>;
  private propsDirty = true;
  private backdrop: Mesh[] = [];
  private water?: Mesh;
  private clouds: InstancedMesh;
  private sky: Mesh;
  private eye = new Vector3();
  private look = new Vector3();
  private placed = false;
  private ratio: number;
  private maxRatio: number;
  private frameMs = 16;
  private slow = 0;
  private fast = 0;
  private skip = false;
  private time = 0;

  constructor(canvas: HTMLCanvasElement, readonly route: Route) {
    const th = route.def.theme;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.maxRatio = Math.min(2, window.devicePixelRatio || 1);
    this.ratio = this.maxRatio;
    this.renderer.setPixelRatio(this.ratio);
    this.scene.fog = new Fog(th.fog, 220, VIEW_M);
    this.light = { sun: new Vector3(...th.sun).normalize(), light: new Color(th.light), shade: new Color(th.shade) };
    this.ground = new Ground(route);

    const sun = new DirectionalLight(th.light, 2.6);
    sun.position.copy(this.light.sun).multiplyScalar(50);
    this.scene.add(sun, new HemisphereLight('#dfeaf5', th.grass[0], 1.5));

    this.sky = new Mesh(new SphereGeometry(2300, 24, 14), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new Color(th.sky[0]) }, low: { value: new Color(th.sky[1]) }, haze: { value: new Color(th.fog) }, sun: { value: this.light.sun }, glow: { value: new Color(th.light) } },
      vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 d; uniform vec3 top, low, haze, sun, glow;
        void main(){ vec3 n = normalize(d); float h = max(n.y, 0.0);
          vec3 c = mix(low, top, pow(smoothstep(0.0, 0.75, h), 0.7)); c = mix(haze, c, smoothstep(0.0, 0.14, h));
          float s = max(dot(n, sun), 0.0); c += glow * (pow(s, 900.0) * 1.2 + pow(s, 12.0) * 0.16);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.scene.add(this.sky);
    this.addBackdrop();

    if (th.lake) {
      this.water = new Mesh(new PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: th.water }));
      this.water.position.y = this.ground.water;
      this.scene.add(this.water);
    }
    for (const k of Object.keys(MAX) as PropKind[]) {
      const m = new InstancedMesh(propGeometry(k, this.light), this.mat, MAX[k]);
      m.frustumCulled = false;
      m.count = 0;
      this.pools[k] = m;
      this.scene.add(m);
    }
    const puff = bake(new IcosahedronGeometry(1, 1), (_x, _y, _z, _n, o) => o.set('#ffffff'), this.light.sun, new Color(0), new Color(0));
    const pc = puff.getAttribute('position'); const cc = puff.getAttribute('color');
    const under = new Color('#c4d1e0'); const lit = new Color('#ffffff'); const mix = new Color();
    for (let i = 0; i < pc.count; i++) {
      const face = Math.floor(i / 3) * 3;
      const up = (pc.getY(face) + pc.getY(face + 1) + pc.getY(face + 2)) / 3;
      mix.copy(under).lerp(lit, 0.5 + up * 0.5);
      cc.setXYZ(i, mix.r, mix.g, mix.b);
    }
    this.clouds = new InstancedMesh(puff, new MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, opacity: 0.9 }), 60);
    this.clouds.frustumCulled = false;
    const m = new Matrix4();
    for (let i = 0; i < 60; i++) {
      const c = Math.floor(i / 5);
      const a = hash(c, 1, 5) * Math.PI * 2;
      const r = 900 + hash(c, 2, 5) * 900;
      const s = 45 + hash(i, 3, 5) * 60;
      m.compose(new Vector3(Math.cos(a) * r + (i % 5) * 62 - 124, 330 + hash(c, 4, 5) * 220, Math.sin(a) * r + hash(i, 6, 5) * 60), new Quaternion(), new Vector3(s * 1.5, s * 0.42, s));
      this.clouds.setMatrixAt(i, m);
    }
    this.scene.add(this.clouds, this.rider.group, new Mesh(buildArch(route, this.light), this.mat));
  }

  /** Two rings of distant hills that travel with the camera. */
  private addBackdrop() {
    const { theme, seed } = this.route.def;
    for (const [i, r] of [1900, 1500].entries()) {
      const pos: number[] = [];
      const N = 90;
      const top = (k: number) => (i ? 60 : 130) + hash(k % N, i, seed) * (theme.hills * (i ? 1.1 : 2.4)) * (k % 2 ? 1 : 0.45);
      for (let k = 0; k < N; k++) {
        const a = (k / N) * Math.PI * 2; const b = ((k + 1) / N) * Math.PI * 2;
        const [ax, az, bx, bz] = [Math.cos(a) * r, Math.sin(a) * r, Math.cos(b) * r, Math.sin(b) * r];
        pos.push(ax, -400, az, bx, -400, bz, ax, top(k), az, bx, -400, bz, bx, top(k + 1), bz, ax, top(k), az);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      const m = new Mesh(g, new MeshBasicMaterial({ color: theme.far[1 - i], fog: false, side: 2, depthWrite: false }));
      m.renderOrder = -1;
      m.frustumCulled = false;
      this.backdrop.push(m);
      this.scene.add(m);
    }
    this.sky.renderOrder = -2;
    this.sky.frustumCulled = false;
  }

  resize(w: number, h: number) {
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w > h ? 56 : 70;
    this.camera.updateProjectionMatrix();
  }

  update(s: WorldState, dt: number) {
    this.time += dt;
    const p = this.route.at(s.distance);
    const y = this.route.height(s.distance);
    const ahead = this.route.at(s.distance + 12);
    let turn = ahead.heading - p.heading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / 12;
    const side = { x: -Math.cos(p.heading), z: Math.sin(p.heading) };
    const g = this.rider.group;
    g.position.set(p.x + side.x * 1.7, y, p.z + side.z * 1.7);
    g.rotation.set(-Math.atan(this.route.grade(s.distance) / 100), p.heading, 0, 'YXZ');
    this.rider.update(dt, s.speed, s.cadence, s.power, turn);

    const f = { x: Math.sin(p.heading), z: Math.cos(p.heading) };
    const put = (back: number, up: number, out: number, lookAhead: number, lookUp: number): [Vector3, Vector3] => {
      const h = Math.max(this.route.height(s.distance - back), y - 1);
      return [new Vector3(g.position.x - f.x * back + side.x * out, h + up, g.position.z - f.z * back + side.z * out),
        new Vector3(g.position.x + f.x * lookAhead, this.route.height(s.distance + lookAhead) + lookUp, g.position.z + f.z * lookAhead)];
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

    this.stream(s.distance, g.position.x, g.position.z, this.placed ? 1 : Infinity);
    this.placed = true;
    this.sky.position.copy(this.eye);
    for (const b of this.backdrop) b.position.set(this.eye.x, Math.min(this.eye.y, this.eye.y * 0.8), this.eye.z);
    this.clouds.position.set(this.eye.x, this.eye.y * 0.7, this.eye.z);
    this.clouds.rotation.y = this.time * 0.0012;
    if (this.water) { this.water.position.x = this.eye.x; this.water.position.z = this.eye.z; }
  }

  snap() { this.placed = false; }

  /** Add and drop scenery around the rider, at most `budget` ground tiles per frame. */
  private stream(d: number, x: number, z: number, budget: number) {
    const first = Math.floor((d - 60) / ROAD_CHUNK);
    const last = Math.floor((d + VIEW_M) / ROAD_CHUNK);
    for (const [i, m] of this.roads) if (i < first || i > last) { this.scene.remove(m); m.geometry.dispose(); this.roads.delete(i); }
    for (let i = first; i <= last; i++) if (!this.roads.has(i)) {
      const end = (i + 1) * ROAD_CHUNK;
      const m = new Mesh(buildRoad(this.route, i * ROAD_CHUNK, end, this.light), this.mat);
      this.roads.set(i, m);
      this.scene.add(m);
      if (budget !== Infinity) break;
    }
    const gap = (tx: number, tz: number) => Math.hypot(
      Math.max(tx * TILE - x, 0, x - (tx + 1) * TILE), Math.max(tz * TILE - z, 0, z - (tz + 1) * TILE));
    for (const [k, t] of this.tiles) if (gap(t.tx, t.tz) > VIEW_M + TILE * 0.5) {
      this.scene.remove(t.mesh); t.mesh.geometry.dispose(); this.tiles.delete(k); this.propsDirty = true;
    }
    const want: { tx: number; tz: number; g: number }[] = [];
    const R = Math.ceil(VIEW_M / TILE) + 1;
    const cx = Math.floor(x / TILE); const cz = Math.floor(z / TILE);
    for (let tx = cx - R; tx <= cx + R; tx++) for (let tz = cz - R; tz <= cz + R; tz++) {
      const g = gap(tx, tz);
      if (g > VIEW_M) continue;
      const t = this.tiles.get(`${tx},${tz}`);
      // A little slack stops a tile flipping back and forth at the boundary.
      if (!t || (!t.fine && g < NEAR_M) || (t.fine && g > NEAR_M + 120) || (!t.props && g < PROP_M)) want.push({ tx, tz, g });
    }
    want.sort((a, b) => a.g - b.g);
    for (const w of want.slice(0, budget)) this.makeTile(w.tx, w.tz, w.g);
    if (this.propsDirty) this.fillProps(x, z);
  }

  private makeTile(tx: number, tz: number, gap: number) {
    const key = `${tx},${tz}`;
    const old = this.tiles.get(key);
    const fine = gap < NEAR_M || (!!old?.fine && gap <= NEAR_M + 120);
    let mesh = old?.mesh;
    if (!mesh || old!.fine !== fine) {
      if (mesh) { this.scene.remove(mesh); mesh.geometry.dispose(); }
      mesh = new Mesh(buildTile(this.ground, tx, tz, fine ? 30 : 10, this.light), this.mat);
      this.scene.add(mesh);
    }
    let props = old?.props;
    if (!props && gap < PROP_M) { props = placeProps(this.ground, tx, tz); this.propsDirty = true; }
    this.tiles.set(key, { mesh, fine, tx, tz, props });
  }

  private fillProps(x: number, z: number) {
    this.propsDirty = false;
    const n: Record<PropKind, number> = { pine: 0, tree: 0, rock: 0, house: 0, tuft: 0 };
    const m = new Matrix4(); const q = new Quaternion(); const up = new Vector3(0, 1, 0); const c = new Color();
    const near = [...this.tiles.values()].filter((t) => t.props)
      .sort((a, b) => Math.hypot((a.tx + 0.5) * TILE - x, (a.tz + 0.5) * TILE - z) - Math.hypot((b.tx + 0.5) * TILE - x, (b.tz + 0.5) * TILE - z));
    for (const t of near) for (const p of t.props!) {
      if (n[p.kind] >= MAX[p.kind]) continue;
      m.compose(new Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.r), new Vector3(p.s, p.s, p.s));
      this.pools[p.kind].setMatrixAt(n[p.kind], m);
      this.pools[p.kind].setColorAt(n[p.kind], c.setScalar(p.tint));
      n[p.kind]++;
    }
    for (const k of Object.keys(n) as PropKind[]) {
      const pool = this.pools[k];
      pool.count = n[k];
      pool.instanceMatrix.needsUpdate = true;
      if (pool.instanceColor) pool.instanceColor.needsUpdate = true;
    }
  }

  /** Draw a frame. Returns false when skipped to hold 30 fps in battery mode. */
  render(frameMs: number): boolean {
    if (this.quality === 'battery') {
      this.skip = !this.skip;
      if (this.skip) return false;
    }
    this.renderer.render(this.scene, this.camera);
    this.tune(frameMs);
    return true;
  }

  /** Give up sharpness before smoothness: resolution drops when frames run late and returns when they don't. */
  private tune(ms: number) {
    if (ms > 250) return;
    this.frameMs += (ms - this.frameMs) * 0.05;
    const due = this.quality === 'battery' ? 33.4 : 16.7;
    this.slow = this.frameMs > due * 1.2 ? this.slow + 1 : 0;
    this.fast = this.frameMs < due * 1.05 ? this.fast + 1 : 0;
    const min = Math.min(0.75, this.maxRatio);
    if (this.slow > 45 && this.ratio > min) { this.setRatio(Math.max(min, this.ratio * 0.85)); this.slow = 0; }
    else if (this.fast > 900 && this.ratio < this.maxRatio) { this.setRatio(Math.min(this.maxRatio, this.ratio * 1.1)); this.fast = 0; }
  }
  private setRatio(r: number) { this.ratio = r; this.renderer.setPixelRatio(r); }

  stats() {
    const i = this.renderer.info.render;
    return { calls: i.calls, triangles: i.triangles, ratio: this.ratio, frameMs: this.frameMs, tiles: this.tiles.size, geometries: this.renderer.info.memory.geometries };
  }

  dispose() {
    this.scene.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); for (const m of [o.material].flat()) m.dispose(); } if (o instanceof InstancedMesh) o.dispose(); });
    this.renderer.dispose();
  }
}
