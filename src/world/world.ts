import {
  BackSide, type BufferGeometry, Color, DirectionalLight, HemisphereLight, IcosahedronGeometry, InstancedMesh,
  Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry,
  Vector3,
} from 'three';
import { landmarkGeometry, peaks, ridge } from './italy';
import { hash } from './noise';
export { VIEWS, type Look, type Quality, type View, type WorldState } from './stage';
import { GameProps, REAR } from './gameProps';
import { Stage, type Look, type WorldState } from './stage';
import type { Route } from './route';
import { bake, buildArch, buildRoad, buildTile, Ground, placeProps, propGeometry, TILE, type Light, type Prop, type PropKind, STOCK } from './scenery';

const VIEW_M = 1150;
const NEAR_M = 300;
const PROP_M = 620;
const ROAD_CHUNK = 200;

interface Tile { mesh: Mesh; fine: boolean; tx: number; tz: number; props?: Prop[] }

export class World extends Stage {
  private props?: GameProps;
  private ground: Ground;
  private light: Light;
  private tiles = new Map<string, Tile>();
  private roads = new Map<number, Mesh>();
  private mat = new MeshBasicMaterial({ vertexColors: true });
  private pools: Partial<Record<PropKind, InstancedMesh>> = {};
  private stock: Partial<Record<PropKind, number>>;
  private propsDirty = true;
  private backdrop: Mesh[] = [];
  private water?: Mesh;
  private clouds: InstancedMesh;
  private sky: Mesh;

  constructor(canvas: HTMLCanvasElement, readonly route: Route, look?: Look) {
    super(canvas, route, [220, VIEW_M], look);
    const th = route.def.theme;
    this.hasRear = route.forks.length > 0;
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
    this.stock = STOCK[th.land ?? 'wild'];
    for (const k of Object.keys(this.stock) as PropKind[]) {
      const m = new InstancedMesh(propGeometry(k, this.light), this.mat, this.stock[k]!);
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
    if (route.forks.length || th.land === 'toscana') (this.clouds.material as MeshBasicMaterial).color.set(route.forks.length ? '#f3b7a0' : '#fff0da');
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
    for (const m of this.ground.landmarks) this.scene.add(new Mesh(landmarkGeometry(m, this.ground.height(m.x, m.z), this.light, route.def.seed), this.mat));
    if (route.forks.length) this.props = new GameProps(this.scene, route, this.light, this.mat);
  }

  /** The skyline: layers of distant country that travel with the camera. */
  private addBackdrop() {
    const { theme, seed } = this.route.def;
    const add = (g: BufferGeometry, m: MeshBasicMaterial, order: number) => {
      const x = new Mesh(g, m); x.renderOrder = order; x.frustumCulled = false; this.backdrop.push(x); this.scene.add(x);
    };
    const flat = (c: Color | string) => new MeshBasicMaterial({ color: c, fog: false, side: 2, depthWrite: false });
    const h = theme.hills;
    if (theme.peaks) {
      const lit = () => new MeshBasicMaterial({ vertexColors: true, fog: false, side: 2 });
      const haze = new Color(theme.fog);
      add(peaks(1560, theme.peaks, seed, haze, 0.3, this.light), lit(), -1);
      add(ridge(1480, 25, 45 + h, seed + 4), flat(new Color(theme.far[0]).lerp(new Color(theme.grass[2]), 0.35)), -1);
    } else {
      add(ridge(1950, 90, 130 + h * 2.6, seed), flat(theme.far[1]), -1.5);
      add(ridge(1700, 45, 75 + h * 1.7, seed + 5), flat(new Color(theme.far[1]).lerp(new Color(theme.far[0]), 0.55)), -1.3);
      add(ridge(1480, 15, 32 + h, seed + 9), flat(theme.far[0]), -1.1);
    }
    this.sky.renderOrder = -2;
    this.sky.frustumCulled = false;
  }

  override update(s: WorldState, dt: number) {
    const g = this.rider.group;
    if (this.props && s.game) this.props.update(s.game, s.distance, this.time + dt);
    this.follow(s, dt);
    this.stream(s.distance, g.position.x, g.position.z, this.fresh ? Infinity : 1);
    this.sky.position.copy(this.eye);
    for (const b of this.backdrop) b.position.set(this.eye.x, Math.min(this.eye.y, this.eye.y * 0.8), this.eye.z);
    this.clouds.position.set(this.eye.x, this.eye.y * 0.7, this.eye.z);
    this.clouds.rotation.y = this.time * 0.0012;
    if (this.water) { this.water.position.x = this.eye.x; this.water.position.z = this.eye.z; }
  }

  /** Add and drop scenery around the rider, at most `budget` ground tiles per frame. */
  private stream(d: number, x: number, z: number, budget: number) {
    const first = Math.floor((d - (this.props ? 260 : 60)) / ROAD_CHUNK);
    const last = Math.floor((d + VIEW_M) / ROAD_CHUNK);
    for (const [i, m] of this.roads) if (i < first || i > last) { this.scene.remove(m); m.geometry.dispose(); this.roads.delete(i); }
    for (let i = first; i <= last; i++) if (!this.roads.has(i)) {
      const end = (i + 1) * ROAD_CHUNK;
      const m = new Mesh(buildRoad(this.route, i * ROAD_CHUNK, end, this.light), this.mat);
      m.layers.enable(REAR);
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
      mesh.layers.enable(REAR);
      this.scene.add(mesh);
    }
    let props = old?.props;
    if (!props && gap < PROP_M) { props = placeProps(this.ground, tx, tz); this.propsDirty = true; }
    this.tiles.set(key, { mesh, fine, tx, tz, props });
  }

  private fillProps(x: number, z: number) {
    this.propsDirty = false;
    const n: Partial<Record<PropKind, number>> = {};
    const m = new Matrix4(); const q = new Quaternion(); const up = new Vector3(0, 1, 0); const c = new Color();
    const near = [...this.tiles.values()].filter((t) => t.props)
      .sort((a, b) => Math.hypot((a.tx + 0.5) * TILE - x, (a.tz + 0.5) * TILE - z) - Math.hypot((b.tx + 0.5) * TILE - x, (b.tz + 0.5) * TILE - z));
    for (const t of near) for (const p of t.props!) {
      // Nearest first, so in the game it is only the farthest trees that make way for the rear camera.
      const i = n[p.kind] ?? 0; const pool = this.pools[p.kind];
      if (!pool || i >= this.stock[p.kind]! * (this.props ? 0.55 : 1)) continue;
      m.compose(new Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.r), new Vector3(p.s, p.s, p.s));
      pool.setMatrixAt(i, m);
      pool.setColorAt(i, c.setScalar(p.tint));
      n[p.kind] = i + 1;
    }
    for (const [k, pool] of Object.entries(this.pools) as [PropKind, InstancedMesh][]) {
      pool.count = n[k] ?? 0;
      pool.instanceMatrix.needsUpdate = true;
      if (pool.instanceColor) pool.instanceColor.needsUpdate = true;
    }
  }

  override stats() { return { ...super.stats(), tiles: this.tiles.size }; }

  override dispose() {
    this.props?.dispose();
    super.dispose();
  }
}
