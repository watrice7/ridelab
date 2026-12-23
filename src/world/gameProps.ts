import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry,
  Quaternion, SRGBColorSpace, Vector3, type Scene,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityView } from '../game/cityGame';
import type { Item } from '../game/game';
import type { Fork, Route } from './route';
import { tinted, type Light } from './scenery';

/** Everything the game adds to a frame. Distances are metres along the road. */
export interface GameView {
  x: number; on: Fork | null; items: Item[]; trap: { from: number; to: number } | null;
  cops: { gap: number; cars: number } | null;
  city?: CityView;
}
/** The rear camera only draws this layer, which leaves out trees and grass. */
export const REAR = 1;
const COINS = 80; const BLOCKS = 24; const CARS = 3;
const UP = new Vector3(0, 1, 0);

function sign(text: string, back: string, ink: string): MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = back; g.fillRect(0, 0, 512, 96);
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 58px "Barlow Semi Condensed", "Barlow", sans-serif';
  g.fillText(text, 256, 52, 490);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshBasicMaterial({ map: t });
}
/** Pickups glow in their own colour instead of taking the evening light. */
export const flat = (g: BufferGeometry, hex: string, l: Light) => { const o = tinted(g, hex, l); const c = new Color(hex); const a = o.getAttribute('color'); for (let i = 0; i < a.count; i++) a.setXYZ(i, c.r, c.g, c.b); return o; };
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, l: Light) => tinted(new BoxGeometry(w, h, d).translate(x, y, z), c, l);

export function carGeometry(l: Light): BufferGeometry {
  const p: BufferGeometry[] = [
    box(1.86, 0.62, 4.7, 0, 0.68, 0, '#20262c', l), box(1.88, 0.5, 1.7, 0, 0.7, -0.15, '#f4f6f7', l),
    box(1.56, 0.56, 2.1, 0, 1.24, -0.25, '#f4f6f7', l), box(1.44, 0.4, 2.14, 0, 1.26, -0.25, '#33485a', l),
    box(1.5, 0.1, 1.6, 0, 1.55, -0.25, '#f4f6f7', l), box(1.3, 0.16, 0.08, 0, 0.52, 2.38, '#8a949b', l),
  ];
  for (const x of [-0.66, 0.66]) p.push(flat(new BoxGeometry(0.34, 0.18, 0.06).translate(x, 0.78, 2.36), '#fff6d8', l));
  for (const x of [-0.86, 0.86]) for (const z of [-1.45, 1.45]) p.push(tinted(new CylinderGeometry(0.34, 0.34, 0.24, 10).rotateZ(Math.PI / 2).translate(x, 0.34, z), '#14181b', l));
  return mergeGeometries(p);
}
export const coinGeometry = (l: Light) => mergeGeometries([flat(new CylinderGeometry(0.42, 0.42, 0.1, 12).rotateX(Math.PI / 2), '#ffd23f', l), flat(new CylinderGeometry(0.24, 0.24, 0.12, 8).rotateX(Math.PI / 2), '#f0a400', l)]);
export function blockGeometry(l: Light): BufferGeometry {
  const p = [box(0.1, 0.9, 0.5, -0.75, 0.45, 0, '#5c646a', l), box(0.1, 0.9, 0.5, 0.75, 0.45, 0, '#5c646a', l)];
  for (let i = 0; i < 6; i++) p.push(flat(new BoxGeometry(0.3, 0.34, 0.1).translate(-0.75 + i * 0.3, 0.92, -0.05), i % 2 ? '#fff4ea' : '#f0562c', l));
  return mergeGeometries(p);
}
function gateGeometry(l: Light): BufferGeometry {
  return mergeGeometries([box(0.4, 5.4, 0.4, 4.6, 2.6, 0, '#19b5c9', l), box(0.4, 5.4, 0.4, -4.6, 2.6, 0, '#19b5c9', l), box(9.6, 1.2, 0.4, 0, 5.4, 0, '#15323b', l)]);
}

export class GameProps {
  private coins: InstancedMesh; private blocks: InstancedMesh; private cars: InstancedMesh; private gates: InstancedMesh;
  private red: InstancedMesh; private blue: InstancedMesh;
  private sprint: Mesh; private hard = new Group(); private hardFaces: Record<string, Mesh> = {};
  private m = new Matrix4(); private q = new Quaternion(); private p = new Vector3(); private one = new Vector3(1, 1, 1);

  constructor(private scene: Scene, private route: Route, light: Light, mat: MeshBasicMaterial) {
    const pool = (g: BufferGeometry, m: MeshBasicMaterial, n: number, rear = false) => {
      const x = new InstancedMesh(g, m, n);
      x.count = 0; x.frustumCulled = false;
      if (rear) x.layers.enable(REAR);
      scene.add(x);
      return x;
    };
    this.coins = pool(coinGeometry(light), new MeshBasicMaterial({ vertexColors: true, color: '#ffffff' }), COINS);
    this.blocks = pool(blockGeometry(light), mat, BLOCKS);
    this.cars = pool(carGeometry(light), mat, CARS, true);
    this.gates = pool(gateGeometry(light), mat, 2);
    this.red = pool(new BoxGeometry(0.6, 0.16, 0.3).translate(-0.36, 1.68, -0.25), new MeshBasicMaterial({ color: '#ff2a2a', fog: false }), CARS, true);
    this.blue = pool(new BoxGeometry(0.6, 0.16, 0.3).translate(0.36, 1.68, -0.25), new MeshBasicMaterial({ color: '#2a6bff', fog: false }), CARS, true);
    const face = new PlaneGeometry(6.2, 1.1).rotateY(Math.PI);
    this.sprint = new Mesh(face, sign('SPRINT', '#15323b', '#7be9f5'));
    this.sprint.visible = false;
    this.hard.add(new Mesh(mergeGeometries([box(0.3, 5.6, 0.3, 5.4, 2.7, 0, '#8a949b', light), box(0.3, 5.6, 0.3, -5.4, 2.7, 0, '#8a949b', light), box(11, 0.3, 0.3, 0, 5.4, 0, '#8a949b', light)]), mat));
    for (const [side, text] of [['-1', '◀ HARD ROAD  2×'], ['1', 'HARD ROAD  2× ▶']]) {
      const f = new Mesh(face, sign(text, '#f5c400', '#1b2024'));
      f.position.set(side === '1' ? -2 : 2, 4.7, -0.2);
      this.hardFaces[side] = f;
      this.hard.add(f);
    }
    this.hard.visible = false;
    scene.add(this.sprint, this.hard);
  }

  private put(pool: InstancedMesh, i: number, d: number, side: number, up: number, on: Fork | null, spin?: number) {
    const a = this.route.at(d, on);
    this.p.set(a.x - Math.cos(a.heading) * side, this.route.height(d, on) + up, a.z + Math.sin(a.heading) * side);
    pool.setMatrixAt(i, this.m.compose(this.p, this.q.setFromAxisAngle(UP, spin ?? a.heading), this.one));
  }
  private stand(o: Mesh | Group, d: number, up: number) {
    const a = this.route.at(d);
    o.position.set(a.x, this.route.height(d) + up, a.z);
    o.rotation.y = a.heading;
  }

  update(v: GameView, d: number, time: number) {
    let c = 0; let b = 0;
    for (const i of v.items) {
      if (i.gone || i.d < d - 0.5) continue;
      if (i.kind === 'coin' && c < COINS) this.put(this.coins, c++, i.d, i.lane * 2.2, 0.85, i.on, time * 2.6 + i.d);
      else if (i.kind === 'block' && b < BLOCKS) this.put(this.blocks, b++, i.d, i.lane * 2.2, 0, i.on);
    }
    this.coins.count = c; this.blocks.count = b;
    this.gates.count = v.trap ? 2 : 0;
    this.sprint.visible = !!v.trap && d < v.trap.from + 5;
    if (v.trap) { this.put(this.gates, 0, v.trap.from, 0, 0, null); this.put(this.gates, 1, v.trap.to, 0, 0, null); this.stand(this.sprint, v.trap.from - 0.25, 5.4); }

    const next = this.route.nextFork(d - 5);
    this.hard.visible = !!next && next.at - d < 500;
    if (next && this.hard.visible) { this.stand(this.hard, next.at - 12, 0); for (const k of Object.keys(this.hardFaces)) this.hardFaces[k].visible = Number(k) === next.fork.side; }

    const cars = v.cops ? Math.min(CARS, v.cops.cars) : 0;
    for (const pool of [this.cars, this.red, this.blue]) pool.count = cars;
    for (let i = 0; i < cars; i++) {
      // The first car's bumper is the gap away. It never reaches the camera behind the rider.
      const at = d - 8.5 - Math.max(0, v.cops!.gap) - i * 9;
      for (const pool of [this.cars, this.red, this.blue]) this.put(pool, i, at, i % 2 ? 1.7 : -1.3, 0, v.on);
    }
    // One change a second and a half per colour: well under the rate that can trigger seizures.
    const on = Math.floor(time * 3) % 2 === 0;
    (this.red.material as MeshBasicMaterial).color.set(on ? '#ff3b30' : '#4a1210');
    (this.blue.material as MeshBasicMaterial).color.set(on ? '#101c4a' : '#3b82ff');
    for (const pool of [this.coins, this.blocks, this.gates, this.cars, this.red, this.blue]) pool.instanceMatrix.needsUpdate = true;
  }
  dispose() { for (const f of [this.sprint, ...Object.values(this.hardFaces)]) (f.material as MeshBasicMaterial).map?.dispose(); this.scene.remove(this.hard, this.sprint); }
}
