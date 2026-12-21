import {
  BoxGeometry, BufferGeometry, CapsuleGeometry, CircleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, SphereGeometry, TorusGeometry, Vector3, Quaternion, Matrix4,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const Z = new Vector3(0, 0, 1);
const Y = new Vector3(0, 1, 0);
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

function tube(a: Vector3, b: Vector3, r: number): BufferGeometry {
  const d = b.clone().sub(a);
  const g = new CylinderGeometry(r, r, d.length(), 6, 1);
  const m = new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(Y, d.normalize()), v(1, 1, 1));
  return g.applyMatrix4(m);
}

/** A low-poly bike and rider facing +Z, with legs that follow the real cadence. */
export class Rider {
  readonly group = new Group();
  private lean = new Group();
  private wheels: Group[] = [];
  private cranks = new Group();
  private legs: { thigh: Mesh; shin: Mesh; foot: Mesh; side: number; phase: number }[] = [];
  private torso = new Group();
  private angle = 0;
  private roll = 0;

  constructor(look: { frame: string; trim: string; deep?: boolean } = { frame: '#f5c400', trim: '#23292e' }) {
    const mat = (c: string) => new MeshLambertMaterial({ color: c, flatShading: true });
    const frame = mat(look.frame); const rims = mat(look.trim); const dark = mat('#23292e'); const kit = mat('#e9ecef'); const trim = mat('#d6402f');
    const skin = mat('#c68e6b'); const metal = mat('#a9b2b8');
    this.group.add(this.lean);

    const bb = v(0, 0.28, -0.02); const seat = v(0, 0.86, -0.2); const head = v(0, 0.84, 0.36); const headLow = v(0, 0.7, 0.41);
    const rear = v(0, 0.34, -0.42); const front = v(0, 0.34, 0.58);
    const add = (parts: BufferGeometry[], m: MeshLambertMaterial, to: Group = this.lean) => { const x = new Mesh(mergeGeometries(parts), m); to.add(x); return x; };
    add([tube(bb, seat, 0.02), tube(bb, headLow, 0.028), tube(v(0, 0.8, -0.18), head, 0.02), tube(head, headLow, 0.026),
      tube(bb, rear, 0.013), tube(v(0, 0.76, -0.17), rear, 0.012)], frame);
    add([tube(headLow, front, 0.018), tube(seat, v(0, 0.96, -0.23), 0.015), new BoxGeometry(0.13, 0.045, 0.27).translate(0, 0.98, -0.23),
      tube(head, v(0, 0.93, 0.4), 0.018), tube(v(-0.2, 0.93, 0.43), v(0.2, 0.93, 0.43), 0.015),
      ...[-0.2, 0.2].flatMap((x) => [tube(v(x, 0.93, 0.43), v(x, 0.92, 0.55), 0.017), tube(v(x, 0.92, 0.55), v(x, 0.78, 0.52), 0.014)])], dark);

    for (const c of [rear, front]) {
      const w = new Group();
      w.position.copy(c);
      const tyre = new Mesh(new TorusGeometry(0.325, 0.016, 5, 22).rotateY(Math.PI / 2), dark);
      const spokes = add(Array.from({ length: 8 }, (_, i) => tube(v(0, 0, 0), v(0, Math.cos((i * Math.PI) / 4) * 0.31, Math.sin((i * Math.PI) / 4) * 0.31), 0.004)), metal, w);
      w.add(tyre, spokes);
      if (look.deep) w.add(new Mesh(new TorusGeometry(0.285, 0.03, 4, 22).rotateY(Math.PI / 2).scale(0.5, 1, 1), rims));
      this.wheels.push(w);
      this.lean.add(w);
    }
    this.cranks.position.copy(bb);
    add([new CylinderGeometry(0.085, 0.085, 0.012, 14).rotateZ(Math.PI / 2).translate(0.06, 0, 0),
      tube(v(0.08, 0, 0), v(0.08, -0.17, 0), 0.011), tube(v(-0.08, 0, 0), v(-0.08, 0.17, 0), 0.011)], metal, this.cranks);
    this.lean.add(this.cranks);

    // Upper body, pivoting at the hips.
    this.torso.position.set(0, 0.98, -0.2);
    const shoulder = v(0, 0.36, 0.4);
    const back = new CapsuleGeometry(0.135, 0.36, 3, 8).scale(1.15, 1, 0.85);
    back.applyMatrix4(new Matrix4().compose(v(0, 0.19, 0.2), new Quaternion().setFromUnitVectors(Y, shoulder.clone().normalize()), v(1, 1, 1)));
    this.torso.add(new Mesh(back, kit));
    add([tube(v(0, 0.02, -0.02), v(0, 0.1, 0.09), 0.142)], dark, this.torso);
    add([tube(v(0, 0.2, 0.21), v(0, 0.25, 0.265), 0.158)], trim, this.torso);
    add([-1, 1].flatMap((s) => [tube(v(s * 0.17, 0.33, 0.38), v(s * 0.21, 0.13, 0.5), 0.046)]), kit, this.torso);
    add([-1, 1].flatMap((s) => [tube(v(s * 0.21, 0.13, 0.5), v(s * 0.2, -0.02, 0.72), 0.034), new SphereGeometry(0.045, 6, 5).translate(s * 0.2, -0.02, 0.73)]), skin, this.torso);
    add([new SphereGeometry(0.095, 8, 7).translate(0, 0.52, 0.52), tube(v(0, 0.38, 0.4), v(0, 0.5, 0.5), 0.05)], skin, this.torso);
    add([new SphereGeometry(0.128, 9, 6, 0, Math.PI * 2, 0, Math.PI / 1.9).scale(0.92, 0.95, 1.25).rotateX(0.12).translate(0, 0.545, 0.505)], trim, this.torso);
    this.lean.add(this.torso);

    for (const side of [1, -1]) {
      const thigh = new Mesh(tube(v(0, 0, 0), v(0, 1, 0), 0.068), dark);
      const shin = new Mesh(tube(v(0, 0, 0), v(0, 1, 0), 0.046), skin);
      const foot = new Mesh(new BoxGeometry(0.075, 0.06, 0.24), kit);
      this.legs.push({ thigh, shin, foot, side, phase: side > 0 ? 0 : Math.PI });
      this.lean.add(thigh, shin, foot);
    }
    const shadow = new Mesh(new CircleGeometry(0.62, 18).rotateX(-Math.PI / 2).scale(0.62, 1, 1.75), new MeshBasicMaterial({ color: '#10161c', transparent: true, opacity: 0.3, depthWrite: false }));
    shadow.position.set(0, 0.035, 0.05);
    this.group.add(shadow);
    this.pose();
  }

  update(dt: number, speed: number, cadence: number, power: number, turn: number) {
    this.angle += (cadence / 60) * Math.PI * 2 * dt;
    for (const w of this.wheels) w.rotation.x += (speed / 0.34) * dt;
    const goal = Math.max(-0.35, Math.min(0.35, -Math.atan((speed * turn) / 9.81)));
    this.roll += (goal - this.roll) * Math.min(1, dt * 3);
    const effort = Math.min(1, power / 500);
    this.lean.rotation.z = this.roll + Math.sin(this.angle) * 0.03 * effort;
    this.torso.rotation.x = Math.sin(this.angle * 2) * 0.012;
    this.torso.rotation.z = Math.sin(this.angle) * 0.035 * effort;
    this.pose();
  }

  private pose() {
    this.cranks.rotation.x = this.angle;
    for (const l of this.legs) {
      const a = this.angle + l.phase;
      const hip = v(l.side * 0.09, 0.95, -0.17);
      const pedal = v(l.side * 0.115, 0.28 - Math.cos(a) * 0.17, -0.02 - Math.sin(a) * 0.17);
      const ankle = pedal.clone().add(v(0, 0.09, -0.07));
      const T = 0.43; const S = 0.43;
      const d = ankle.clone().sub(hip);
      const len = Math.min(T + S - 0.001, d.length());
      const mid = (T * T - S * S + len * len) / (2 * len);
      const out = Math.sqrt(Math.max(0, T * T - mid * mid));
      const dir = d.normalize();
      // The knee bends forwards, at right angles to the hip-ankle line.
      const fwd = Z.clone().addScaledVector(dir, -Z.dot(dir)).normalize();
      const knee = hip.clone().addScaledVector(dir, mid).addScaledVector(fwd, out);
      place(l.thigh, hip, knee);
      place(l.shin, knee, ankle);
      l.foot.position.copy(pedal).add(v(0, 0.035, 0.02));
      l.foot.rotation.x = 0.18 + Math.sin(a) * 0.15;
    }
  }
}
function place(m: Mesh, a: Vector3, b: Vector3) {
  const d = b.clone().sub(a);
  m.position.copy(a);
  m.scale.set(1, d.length(), 1);
  m.quaternion.setFromUnitVectors(Y, d.normalize());
}
