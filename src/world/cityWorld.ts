import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide,
  DynamicDrawUsage, Group, HemisphereLight, InstancedBufferAttribute, InstancedMesh, LineSegments, Matrix4, Mesh, MeshBasicMaterial, OctahedronGeometry, PerspectiveCamera,
  PlaneGeometry, Points, Quaternion, ShaderMaterial, SphereGeometry, UniformsLib, UniformsUtils, Vector3, WebGLRenderTarget, type Material, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BLOCK_M, TRAM_MS, type CityView } from '../game/cityGame';
import { city, headingOf, KERB, STEP, type Trip } from './city';
import { facades, signs, skyline } from './cityArt';
import { build, buildStreets, type Spot } from './cityBuild';
import { blockGeometry, box, carGeometry, coinGeometry, flat, REAR } from './gameProps';
import { hash } from './noise';
import { tinted, type Light } from './scenery';
import { Stage, type Look, type Rect, type WorldState } from './stage';

/** Drawn a second time, upside down, as the reflection in the wet road. */
const MIRROR = 2;
const SEE_M = 470;
const LIGHT: Light = { sun: new Vector3(0.35, 0.75, -0.55).normalize(), light: new Color('#8f86c9'), shade: new Color('#8d86b8') };
const UP = new Vector3(0, 1, 0);
/** Marks a part that keeps its own colour when the rest is repainted per instance. */
const own = (g: BufferGeometry, keep: number) => g.setAttribute('own', new BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(keep), 1));
function painted() {
  const m = new MeshBasicMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float own;\n' + sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n  vColor.rgb = mix(vColor.rgb, color.rgb, own);\n#endif');
  };
  return m;
}
// Three.js only expands an include that has a line to itself.
const FOG_V = '\n#include <fog_pars_vertex>\n'; const FOG_F = '\n#include <fog_pars_fragment>\n';

/** Instances of one shape, of which only the ones near the rider are sent to the GPU. */
class Pool {
  readonly mesh: InstancedMesh;
  constructor(geo: BufferGeometry, mat: Material, private spots: Spot[], private reach: number, private max: number, private more?: { name: string; of: (k: number) => number[]; size: number }[]) {
    this.mesh = new InstancedMesh(geo, mat, Math.min(max, spots.length) || 1);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
    for (const a of more ?? []) geo.setAttribute(a.name, new InstancedBufferAttribute(new Float32Array(this.mesh.instanceMatrix.count * a.size), a.size));
  }
  refresh(x: number, z: number) {
    const r2 = this.reach * this.reach;
    let near: { k: number; q: number }[] = [];
    this.spots.forEach((s, k) => { const q = (s.x - x) ** 2 + (s.z - z) ** 2; if (q < r2) near.push({ k, q }); });
    if (near.length > this.max) near = near.sort((a, b) => a.q - b.q).slice(0, this.max);
    const m = new Matrix4(); const q = new Quaternion(); const p = new Vector3(); const sc = new Vector3(); const c = new Color();
    near.forEach(({ k }, n) => {
      const s = this.spots[k];
      this.mesh.setMatrixAt(n, m.compose(p.set(s.x, s.y, s.z), q.setFromAxisAngle(UP, s.r), sc.set(s.sx, s.sy, s.sz)));
      if (s.colour && !this.more) this.mesh.setColorAt(n, c.set(s.colour));
      for (const a of this.more ?? []) (this.mesh.geometry.getAttribute(a.name) as InstancedBufferAttribute).set(a.of(k), n * a.size);
    });
    this.mesh.count = near.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    for (const a of this.more ?? []) this.mesh.geometry.getAttribute(a.name).needsUpdate = true;
  }
}

const GLOW = {
  vertexShader: `attribute float size; attribute vec3 tint; uniform float high; varying vec3 c; varying float f;
    void main(){ vec4 v = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * v; float d = -v.z;
      gl_PointSize = min(high * size * projectionMatrix[1][1] * 0.5 / max(d, 0.1), 420.0); c = tint; f = exp(-d / 190.0) * smoothstep(1.5, 9.0, d); }`,
  fragmentShader: `varying vec3 c; varying float f; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float a = max(0.0, 1.0 - r); gl_FragColor = vec4(c * (a * a * 0.5 + pow(a, 7.0) * 0.6) * f, 1.0);
    #include <colorspace_fragment>
    }`,
};
const glowMaterial = () => new ShaderMaterial({ ...GLOW, uniforms: { high: { value: 600 } }, blending: AdditiveBlending, depthWrite: false, transparent: true });
function glowPoints(n: number, m: ShaderMaterial) {
  const g = new BufferGeometry();
  for (const [name, size] of [['position', 3], ['tint', 3], ['size', 1]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(n * size), size));
  const p = new Points(g, m); p.frustumCulled = false; return p;
}

/** The night city: every street exists at once, and the rider picks the way through. */
export class CityWorld extends Stage {
  private pools: Pool[] = [];
  private art = signs();
  private textures = { walls: facades(), sky: skyline() };
  private walls: ShaderMaterial;
  private street: ShaderMaterial;
  private glowMat = glowMaterial();
  private live = glowPoints(48, this.glowMat);
  private mirror = new PerspectiveCamera();
  private pond = new WebGLRenderTarget(4, 4);
  private seenAt = { x: Infinity, z: Infinity };
  private sky: Mesh; private ring: Mesh; private rain: LineSegments;
  private coins: InstancedMesh; private crates: InstancedMesh; private cops: InstancedMesh; private taxis: InstancedMesh; private arrows: InstancedMesh; private red: InstancedMesh; private blue: InstancedMesh;
  private tram: Group; private beacon: Mesh; private parcel: Mesh; private lamp: Mesh;
  private m = new Matrix4(); private q = new Quaternion(); private p = new Vector3(); private one = new Vector3(1, 1, 1);
  /** Whether the road reflects the city. Turned off when frames run late. */
  wet = true;

  constructor(canvas: HTMLCanvasElement, readonly route: Trip, look?: Look) {
    super(canvas, route, [30, SEE_M], look);
    this.hasRear = true;
    this.camera.far = 1500; this.camera.updateProjectionMatrix();
    const b = build(this.art.across, this.art.down);
    const key = new DirectionalLight('#b7b4ff', 1.9); key.position.set(20, 40, -26);
    const rim = new DirectionalLight('#ff8a5c', 1.5); rim.position.set(-20, 16, 24);
    this.scene.add(key, rim, new HemisphereLight('#9a8fe0', '#5a3a4a', 2));

    const fog = () => UniformsUtils.clone(UniformsLib.fog);
    this.walls = new ShaderMaterial({
      fog: true, uniforms: { ...fog(), walls: { value: null }, cut: { value: -1e4 } },
      vertexShader: `attribute vec4 what; attribute vec3 tint; varying vec2 cell; varying float up; varying vec3 t; varying float roof; varying float shade; varying vec3 at; flat varying vec3 w; ${FOG_V}
        void main(){
          vec4 g = instanceMatrix * vec4(position, 1.0); at = g.xyz;
          vec3 s = vec3(length(instanceMatrix[0].xyz), 0.0, length(instanceMatrix[2].xyz));
          bool side = abs(normal.x) > 0.5; float width = side ? s.z : s.x; float along = side ? position.z * -sign(normal.x) : position.x * sign(normal.z);
          float cells = max(1.0, floor(width / 3.2 + 0.5));
          cell = vec2((along + 0.5) * cells + floor(what.y), 0.0); up = g.y - what.z; w = vec3(what.x, what.w, what.y);
          t = tint; roof = normal.y; shade = side ? 0.82 : 1.0;
          vec4 mvPosition = viewMatrix * g; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `precision highp sampler2DArray; uniform sampler2DArray walls; uniform float cut; varying vec2 cell; varying float up; varying vec3 t; varying float roof; varying float shade; varying vec3 at; flat varying vec3 w; ${FOG_F}
        void main(){
          if (at.y < cut) discard;
          vec3 c;
          if (roof > 0.5) c = vec3(0.035, 0.032, 0.06);
          else {
            bool shop = w.y >= 0.0 && up < 4.2;
            vec2 a = vec2(cell.x / 8.0, (up - 4.2) / 27.2 + floor(w.z / 8.0) / 8.0);
            vec2 b = vec2(cell.x / 8.0, (3.0 - w.y + clamp(up / 4.2, 0.01, 0.99)) / 4.0);
            vec2 uv = shop ? b : a; vec2 dx = dFdx(a); vec2 dy = shop ? dFdy(b) : dFdy(a); if (shop) dx = dFdx(b);
            vec3 tex = textureGrad(walls, vec3(uv, shop ? 4.0 : w.x), dx, dy).rgb;
            float hi = max(tex.r, max(tex.g, tex.b));
            float lit = smoothstep(0.24, 0.5, hi);
            // Light from the street climbs the first few floors, then gives way to the sky.
            vec3 street = vec3(1.0, 0.5, 0.42) * exp(-max(up, 0.0) / 7.0) * 1.5;
            vec3 air = mix(vec3(0.42, 0.36, 0.72), vec3(0.3, 0.34, 0.75), clamp(up / 60.0, 0.0, 1.0));
            c = tex * mix(t * (air + street) * shade, vec3(1.12), lit);
          }
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.walls.uniforms.walls.value = this.textures.walls;
    this.add(new Pool(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.walls, b.towers, SEE_M + 20, 1500, [
      { name: 'what', size: 4, of: (k) => { const t = b.towers[k]; return [t.layer, t.seed, t.from, t.shop]; } },
      { name: 'tint', size: 3, of: (k) => new Color(b.towers[k].colour).toArray() },
    ]), true, true);

    this.street = new ShaderMaterial({
      fog: true, uniforms: { ...fog(), pond: { value: null }, look: { value: new Matrix4() }, wet: { value: 1 }, time: { value: 0 } },
      vertexShader: `attribute vec4 info; varying vec4 f; varying vec3 at; varying vec4 seen; uniform mat4 look; ${FOG_V}
        void main(){ f = info; at = position; seen = look * vec4(position, 1.0); vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform sampler2D pond; uniform float wet, time; varying vec4 f; varying vec3 at; varying vec4 seen; ${FOG_F}
        float h2(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
        float n2(vec2 p){ vec2 i = floor(p); vec2 q = fract(p); q = q * q * (3.0 - 2.0 * q); return mix(mix(h2(i), h2(i + vec2(1, 0)), q.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), q.x), q.y); }
        float line(float x, float c, float w){ float e = fwidth(x) + 0.004; return 1.0 - smoothstep(w, w + e, abs(x - c)); }
        void main(){
          float k = floor(f.w + 0.5); float across = f.x; float along = f.y; float near = f.z;
          float grain = n2(at.xz * 5.0); float blotch = n2(at.xz * 0.35);
          vec3 c = vec3(0.036, 0.034, 0.056) * (0.7 + 0.6 * grain); float shine = 0.34;
          if (k == 1.0) { vec2 s = at.xz / 1.25; vec2 e = fwidth(s) + 0.012; vec2 j = smoothstep(vec2(0.0), e, abs(fract(s) - 0.5) * -1.0 + 0.5); c = mix(vec3(0.05, 0.045, 0.07), vec3(0.105, 0.095, 0.135) * (0.8 + 0.35 * h2(floor(s))), min(j.x, j.y)); shine = 0.16; }
          else if (k == 4.0) { c = vec3(0.13, 0.12, 0.17); shine = 0.0; }
          else if (k == 3.0) { vec2 s = vec2(at.x / 0.55, at.z / 0.34); s.x += mod(floor(s.y), 2.0) * 0.5; vec2 q = abs(fract(s) - 0.5); float edge = smoothstep(0.5, 0.36, max(q.x, q.y)); c = vec3(0.075, 0.062, 0.078) * (0.45 + 0.7 * edge) * (0.75 + 0.5 * h2(floor(s))); shine = 0.3; }
          if (k == 0.0 || k == 5.0) {
            float paint = max(line(across, 0.0, 0.07) * step(0.45, fract(along / 6.0)), line(abs(across), k == 5.0 ? 4.1 : 3.85, 0.06));
            float zebra = step(abs(near - 12.6), 1.5) * step(0.5, fract(across / 1.15)) * step(abs(across), 5.6);
            float stop = line(near, 15.4, 0.16) * step(abs(across), 5.6);
            paint = max(paint * step(16.0, near), max(zebra, stop)) * (0.65 + 0.35 * grain);
            c = mix(c, k == 5.0 && abs(across) > 3.9 ? vec3(0.75, 0.5, 0.06) : vec3(0.4, 0.39, 0.46), paint * 0.8);
          }
          // Pools of lamplight, and colour spilling from the shops.
          if (k != 2.0 && k != 4.0) {
            float m = mod(along - (across < 0.0 ? 24.0 : 36.0) + 12.5, 25.0) - 12.5; if (k == 1.0 || abs(across) < 9.0) c += c * vec3(9.0, 6.2, 3.6) * exp(-(m * m) / 34.0 - pow(abs(across) - 5.4, 2.0) / 9.0);
            float cell = floor(along / 11.0); float r = h2(vec2(cell + sign(across) * 37.0, floor(at.x / 90.0) + floor(at.z / 90.0) * 7.0));
            vec3 neon = r < 0.3 ? vec3(1.0, 0.16, 0.42) : r < 0.55 ? vec3(0.1, 0.75, 1.0) : r < 0.8 ? vec3(1.0, 0.55, 0.16) : vec3(0.5, 0.25, 1.0);
            float w = abs(fract(along / 11.0) - 0.5); c += neon * 0.055 * smoothstep(0.5, 0.1, w) * smoothstep(1.0, 9.0, abs(across));
          } else c += vec3(0.03, 0.02, 0.022);
          float pool = smoothstep(0.46, 0.68, blotch + 0.1 * grain);
          if (wet > 0.0 && shine > 0.0) {
            vec2 u = seen.xy / seen.w; float d = clamp(seen.w / 60.0, 0.15, 1.0);
            vec2 j = (vec2(n2(at.xz * 6.3 + time * 0.5), n2(at.xz * 4.7 - time * 0.4)) - 0.5) * vec2(0.0035, 0.034) * (1.0 - pool * 0.8) / (0.6 + d);
            vec3 r = texture2D(pond, u + j).rgb * 0.36 + texture2D(pond, u + j + vec2(0.0, 0.018)).rgb * 0.26 + texture2D(pond, u + j - vec2(0.0, 0.02)).rgb * 0.22 + texture2D(pond, u + j + vec2(0.0, 0.05)).rgb * 0.16;
            c = mix(c, c * 0.6 + r * 1.05, clamp(shine + pool * 0.42, 0.0, 0.85) * wet);
          }
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.street.uniforms.pond.value = this.pond.texture;
    for (let i = 0; i < 12; i += 3) for (let j = 0; j < 12; j += 3) { const g = buildStreets(i, j, 3); if (g.getAttribute('position').count) this.add(new Mesh(g, this.street), true); }
    const w = city.xs[11] - city.xs[0] + 40; const z0 = city.zs[0] - KERB;
    const water = new Mesh(new PlaneGeometry(w + 1400, 800).rotateX(-Math.PI / 2).translate(0, -2.4, z0 - 400), new MeshBasicMaterial({ color: '#10152c' }));
    const quay = new Mesh(mergeGeometries([box(w, 3, 0.6, 0, -1.4, z0 - 0.3, '#6d6a86', LIGHT), box(w, 0.09, 0.09, 0, 1.15, z0 - 0.1, '#9a96b8', LIGHT), ...Array.from({ length: Math.floor(w / 4) }, (_, k) => box(0.09, 1.1, 0.09, -w / 2 + k * 4, 0.6, z0 - 0.1, '#9a96b8', LIGHT))]), new MeshBasicMaterial({ vertexColors: true }));
    this.scene.add(water, quay);

    const paint = new MeshBasicMaterial({ vertexColors: true });
    const body = painted();
    const unit = tinted(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), '#ffffff', LIGHT);
    this.add(new Pool(unit, paint, b.boxes, 260, 900));
    const board = new Pool(new PlaneGeometry(1, 1).translate(0, 0.5, 0), new ShaderMaterial({
      fog: true, side: DoubleSide, uniforms: { ...fog(), map: { value: null }, cut: { value: -1e4 } },
      vertexShader: `attribute vec4 part; varying vec2 u; ${FOG_V} void main(){ vec2 q = uv; if (dot(normalize((instanceMatrix * vec4(normal, 0.0)).xyz), cameraPosition - instanceMatrix[3].xyz) < 0.0) q.x = 1.0 - q.x; u = part.xy + q * part.zw; vec4 mvPosition = viewMatrix * instanceMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader: `uniform sampler2D map; varying vec2 u; ${FOG_F} void main(){ gl_FragColor = vec4(texture2D(map, u).rgb * 1.15, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
        }`,
    }), b.boards, 420, 1100, [{ name: 'part', size: 4, of: (k) => { const a = b.boards[k].art; return [a.u, a.v, a.w, a.h]; } }]);
    (board.mesh.material as ShaderMaterial).uniforms.map.value = this.art.map;
    this.add(board, true, true);
    this.add(new Pool(mergeGeometries([box(0.16, 5.6, 0.16, 0, 2.8, 0, '#4a475e', LIGHT), box(0.1, 0.1, 1.9, 0, 5.65, 0, '#4a475e', LIGHT).rotateY(Math.PI / 2).translate(0.8, 0, 0), flat(new BoxGeometry(0.7, 0.14, 0.34).translate(1.6, 5.6, 0), '#ffe3b0', LIGHT)]), paint, b.lamps, 300, 260), true);
    const person = mergeGeometries([tinted(new CapsuleGeometry(0.23, 0.72, 2, 6).translate(0, 0.98, 0), '#ffffff', LIGHT), tinted(new OctahedronGeometry(0.17, 1).translate(0, 1.66, 0), '#c99a7c', LIGHT), tinted(new BoxGeometry(0.3, 0.62, 0.22).translate(0, 0.31, 0), '#3a3a4c', LIGHT), tinted(new ConeGeometry(0.72, 0.32, 8, 1, true).translate(0.12, 2.12, 0), '#ffffff', LIGHT)].map((g, k) => own(g, k === 1 || k === 2 ? 1 : 0)));
    this.add(new Pool(person, body, b.people, 130, 110));
    this.add(new Pool(this.car(), body, b.parked, 150, 26), false, true);
    this.add(new Pool(flat(new OctahedronGeometry(1, 1), '#ff6a3d', LIGHT), paint, b.lanterns, 190, 150), true);

    const glows = glowPoints(b.glows.length, this.glowMat);
    this.setGlows(glows, b.glows);
    this.add(glows, false, true); this.add(this.live, true, true);

    this.sky = new Mesh(new SphereGeometry(1300, 24, 12), new ShaderMaterial({
      side: BackSide, depthWrite: false, uniforms: { time: { value: 0 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 d; uniform float time;
        float h(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
        float n(vec2 p){ vec2 i = floor(p); vec2 q = fract(p); q = q * q * (3.0 - 2.0 * q); return mix(mix(h(i), h(i + vec2(1, 0)), q.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), q.x), q.y); }
        void main(){ vec3 v = normalize(d); float y = max(v.y, 0.0);
          vec3 c = mix(vec3(0.075, 0.035, 0.12), vec3(0.008, 0.01, 0.035), smoothstep(0.0, 0.55, y));
          vec2 p = v.xz / (y + 0.16) * 1.7 + time * 0.006; float k = n(p) * 0.6 + n(p * 2.3) * 0.4; c += vec3(0.11, 0.045, 0.1) * smoothstep(0.42, 0.85, k) * smoothstep(0.02, 0.2, y) * (1.0 - y * 0.8);
          float m = dot(v, normalize(vec3(0.35, 0.42, 0.6))); c += vec3(0.8, 0.82, 1.0) * smoothstep(0.9991, 0.9994, m) + vec3(0.2, 0.2, 0.4) * pow(max(m, 0.0), 60.0);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.ring = new Mesh(new CylinderGeometry(1000, 1000, 330, 48, 1, true).translate(0, 90, 0), new MeshBasicMaterial({ map: this.textures.sky, side: BackSide, fog: false, transparent: true, depthWrite: false }));
    this.textures.sky.repeat.set(2, 1);
    this.sky.renderOrder = -3; this.ring.renderOrder = -2;
    this.add(this.sky, false, true); this.add(this.ring, false, true);

    const DROPS = 520; const drops = new Float32Array(DROPS * 6); const ends = new Float32Array(DROPS * 2);
    for (let k = 0; k < DROPS; k++) for (let e = 0; e < 2; e++) { drops.set([hash(k, 1, 5), hash(k, 2, 5), hash(k, 3, 5)], (k * 2 + e) * 3); ends[k * 2 + e] = e; }
    const rg = new BufferGeometry(); rg.setAttribute('position', new BufferAttribute(drops, 3)); rg.setAttribute('end', new BufferAttribute(ends, 1));
    this.rain = new LineSegments(rg, new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { time: { value: 0 }, eye: { value: new Vector3() } },
      vertexShader: 'attribute float end; uniform float time; uniform vec3 eye; varying float a; void main(){ vec3 b = vec3(34.0, 18.0, 34.0); vec3 p = position * b; p.y -= time * 21.0; p = mod(p - eye, b) - b * 0.5 + eye; p.y += end * 0.5; vec4 v = modelViewMatrix * vec4(p, 1.0); a = 0.2 * smoothstep(1.0, 4.0, -v.z) * smoothstep(20.0, 8.0, -v.z); gl_Position = projectionMatrix * v; }',
      fragmentShader: 'varying float a; void main(){ gl_FragColor = vec4(0.75, 0.8, 1.0, a); }',
    }));
    this.rain.frustumCulled = false; this.scene.add(this.rain);

    // Things that move, or come and go.
    const pool = (g: BufferGeometry, m: Material, n: number, rear = false, mirror = false) => { const x = new InstancedMesh(g, m, n); x.count = 0; x.frustumCulled = false; x.instanceMatrix.setUsage(DynamicDrawUsage); this.add(x, rear, mirror); return x; };
    this.coins = pool(coinGeometry(LIGHT), paint, 90, false, true);
    this.crates = pool(blockGeometry(LIGHT), paint, 40);
    this.cops = pool(carGeometry(LIGHT), paint, 9, true, true);
    this.taxis = pool(this.car('#e8b92e'), paint, 3, true, true);
    this.red = pool(new BoxGeometry(0.6, 0.16, 0.3).translate(-0.36, 1.68, -0.25), new MeshBasicMaterial({ color: '#ff2a2a', fog: false }), 9, true, true);
    this.blue = pool(new BoxGeometry(0.6, 0.16, 0.3).translate(0.36, 1.68, -0.25), new MeshBasicMaterial({ color: '#2a6bff', fog: false }), 9, true, true);
    const v = (x: number, z: number) => [x, 0, z]; const tri = [v(-0.75, 0), v(0, 1), v(0, 0.45), v(0, 1), v(0.75, 0), v(0, 0.45), v(-0.75, 0), v(0, 0.45), v(-0.75, -0.55), v(0.75, 0), v(0.75, -0.55), v(0, 0.45)].flat();
    const ag = new BufferGeometry(); ag.setAttribute('position', new BufferAttribute(new Float32Array(tri), 3));
    this.arrows = pool(ag, new MeshBasicMaterial({ color: '#ffffff', side: DoubleSide, transparent: true, opacity: 0.85, depthWrite: false }), 16);

    this.tram = this.makeTram(paint);
    this.beacon = new Mesh(new CylinderGeometry(1.5, 1.5, 70, 20, 1, true).translate(0, 35, 0), new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { tint: { value: new Color('#fff') }, time: { value: 0 } },
      vertexShader: 'varying float y; varying float e; void main(){ y = position.y / 70.0; vec3 v = normalize(-(modelViewMatrix * vec4(position, 1.0)).xyz); vec3 n = normalize(normalMatrix * normal); e = pow(abs(dot(n.xz, v.xz)), 1.6); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 tint; uniform float time; varying float y; varying float e; void main(){ float r = 0.75 + 0.25 * sin(y * 60.0 - time * 5.0); gl_FragColor = vec4(tint * pow(1.0 - y, 2.2) * 0.38 * r * e, 1.0); }',
    }));
    this.parcel = new Mesh(mergeGeometries([flat(new BoxGeometry(1.1, 0.8, 1.1), '#d9973f', LIGHT), flat(new BoxGeometry(1.13, 0.83, 0.2), '#fff0c8', LIGHT), flat(new BoxGeometry(0.2, 0.83, 1.13), '#fff0c8', LIGHT)]), paint);
    this.add(this.beacon, false, true); this.scene.add(this.parcel);

    // A front light, thrown on the road ahead.
    this.lamp = new Mesh(new PlaneGeometry(3.4, 11).rotateX(-Math.PI / 2).translate(0, 0.05, 7), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 u; void main(){ float w = abs(u.x - 0.5) * 2.0 / (0.25 + (u.y) * 0.75); gl_FragColor = vec4(vec3(1.0, 0.9, 0.7) * max(0.0, 1.0 - w * w) * smoothstep(0.0, 0.2, u.y) * pow(1.0 - u.y, 1.3) * 0.4, 1.0); }',
    }));
    this.rider.group.add(this.lamp);
    this.scene.add(this.rider.group);
    this.pond.texture.generateMipmaps = false;
  }

  private add(o: Object3D | Pool, rear = false, mirror = false) {
    const mesh = o instanceof Pool ? o.mesh : o;
    if (o instanceof Pool) this.pools.push(o);
    if (rear) mesh.layers.enable(REAR);
    if (mirror) mesh.layers.enable(MIRROR);
    this.scene.add(mesh);
  }
  private setGlows(p: Points, list: { x: number; y: number; z: number; size: number; colour: string }[]) {
    const at = p.geometry.getAttribute('position'); const tint = p.geometry.getAttribute('tint'); const size = p.geometry.getAttribute('size'); const c = new Color();
    const n = Math.min(at.count, list.length);
    for (let k = 0; k < n; k++) { const g = list[k]; at.setXYZ(k, g.x, g.y, g.z); c.set(g.colour); tint.setXYZ(k, c.r, c.g, c.b); size.setX(k, g.size); }
    p.geometry.setDrawRange(0, n);
    at.needsUpdate = tint.needsUpdate = size.needsUpdate = true;
  }
  /** A plain city car. White parts take the instance's colour. */
  private car(body = '#ffffff') {
    const p = [box(1.84, 0.6, 4.4, 0, 0.66, 0, body, LIGHT), box(1.54, 0.56, 2.2, 0, 1.2, -0.2, body, LIGHT), box(1.58, 0.38, 2.0, 0, 1.22, -0.2, '#1a2030', LIGHT), box(1.4, 0.4, 2.24, 0, 1.22, -0.2, '#1a2030', LIGHT)];
    for (const x of [-0.64, 0.64]) p.push(flat(new BoxGeometry(0.36, 0.16, 0.06).translate(x, 0.76, 2.2), '#fff3cf', LIGHT), flat(new BoxGeometry(0.4, 0.14, 0.06).translate(x, 0.78, -2.2), '#ff2f3a', LIGHT));
    for (const x of [-0.84, 0.84]) for (const z of [-1.35, 1.35]) p.push(box(0.22, 0.64, 0.64, x, 0.32, z, '#11131a', LIGHT));
    if (body !== '#ffffff') p.push(flat(new BoxGeometry(0.7, 0.24, 0.26).translate(0, 1.62, -0.2), '#fff2b0', LIGHT));
    const painty = body === '#ffffff' ? 2 : 0;
    return mergeGeometries(p.map((g, k) => own(g, k < painty ? 0 : 1)));
  }
  private makeTram(paint: Material) {
    const p = [box(2.5, 0.5, 10.6, 0, 0.55, 0, '#2b2a38', LIGHT), box(2.6, 1.3, 11, 0, 1.4, 0, '#2f7a58', LIGHT), box(2.56, 1.15, 10.9, 0, 3.55, 0, '#2f7a58', LIGHT), box(2.62, 0.3, 11.04, 0, 3.0, 0, '#efe3c4', LIGHT), box(2.7, 0.24, 11.1, 0, 5.35, 0, '#efe3c4', LIGHT), box(0.1, 1.2, 0.1, 0, 5.9, 0, '#55536a', LIGHT)];
    const glass = '#ffd48a';
    for (const y of [2.42, 4.65]) { p.push(flat(new BoxGeometry(2.58, 0.92, 10.8).translate(0, y, 0), glass, LIGHT)); for (let k = -4; k <= 4; k++) p.push(box(2.64, 1.0, 0.16, 0, y, k * 1.33, '#efe3c4', LIGHT)); }
    for (const z of [-5.54, 5.54]) p.push(flat(new BoxGeometry(0.5, 0.4, 0.06).translate(0, 1.4, z), '#fff6d8', LIGHT));
    const g = new Group(); const body = new Mesh(mergeGeometries(p), paint); body.layers.enable(MIRROR); body.frustumCulled = false; g.add(body); g.visible = false;
    this.scene.add(g); return g;
  }

  override resize(w: number, h: number) {
    super.resize(w, h);
    if (!w || !h) return;
    const k = Math.min(1, 640 / w);
    this.pond.setSize(Math.round(w * k), Math.round(h * k));
  }

  override update(s: WorldState, dt: number) {
    this.follow(s, dt);
    const g = this.rider.group.position;
    if (Math.hypot(g.x - this.seenAt.x, g.z - this.seenAt.z) > 24) { this.seenAt = { x: g.x, z: g.z }; for (const p of this.pools) p.refresh(g.x, g.z); }
    this.sky.position.copy(this.eye); this.ring.position.set(this.eye.x, 0, this.eye.z);
    for (const m of [this.sky, this.rain, this.beacon]) (m.material as ShaderMaterial).uniforms.time.value = this.time % 1000;
    this.street.uniforms.time.value = this.time % 1000;
    (this.rain.material as ShaderMaterial).uniforms.eye.value.copy(this.eye);
    this.glowMat.uniforms.high.value = this.size.h * this.ratio;
    this.game(s);
  }

  private put(pool: InstancedMesh, i: number, x: number, y: number, z: number, r: number) { pool.setMatrixAt(i, this.m.compose(this.p.set(x, y, z), this.q.setFromAxisAngle(UP, r), this.one)); }
  private game(s: WorldState) {
    const v: CityView | undefined = s.game?.city;
    const glow: { x: number; y: number; z: number; size: number; colour: string }[] = [];
    const g = this.rider.group.position; const h = this.rider.group.rotation.y;
    glow.push({ x: g.x - Math.sin(h) * 0.62, y: g.y + 0.95, z: g.z - Math.cos(h) * 0.62, size: 0.55, colour: '#ff2030' });
    let c = 0; let b = 0; let t = 0; let cop = 0;
    for (const x of v?.things ?? []) {
      if (x.gone) continue;
      const p = city.at(x.street, x.m, x.lane * 2.2); const y = city.height(x.street, x.m);
      if (x.kind === 'coin' && c < 90) this.put(this.coins, c++, p.x, y + 0.85, p.z, this.time * 2.6 + x.m);
      else if (x.kind === 'crate' && b < 40) this.put(this.crates, b++, p.x, y, p.z, p.heading);
      else if (x.kind === 'taxi' && t < 3) { this.put(this.taxis, t++, p.x, y, p.z, p.heading + Math.PI); const [fx, fz] = STEP[x.street.dir]; for (const o of [-0.64, 0.64]) glow.push({ x: p.x - fx * 2.4 - fz * o, y: y + 0.78, z: p.z - fz * 2.4 + fx * o, size: 2.6, colour: '#ffe2a8' }); }
    }
    const flash = Math.floor(this.time * 3) % 2 === 0; // slow enough to be safe for people sensitive to flashing
    const police = (x: number, y: number, z: number, r: number) => {
      for (const pool of [this.cops, this.red, this.blue]) this.put(pool, cop, x, y, z, r);
      cop++;
      glow.push({ x: x + (flash ? -0.36 : 0.36) * Math.cos(r), y: y + 1.8, z: z - (flash ? -0.36 : 0.36) * Math.sin(r), size: 6.5, colour: flash ? '#ff2a3c' : '#2f6bff' });
    };
    const cops = s.game?.cops;
    for (let i = 0; cops && i < Math.min(3, cops.cars); i++) { const d = s.distance - 8.5 - Math.max(0, cops.gap) - i * 9; const p = this.route.at(d); const o = i % 2 ? 1.7 : -1.3; police(p.x - Math.cos(p.heading) * o, this.route.height(d), p.z + Math.sin(p.heading) * o, p.heading); }
    for (const k of (v?.blocks ?? []).slice(0, 3)) for (const o of [-2.6, 2.6]) { const p = city.at(k, BLOCK_M + 3, o); police(p.x, city.height(k, BLOCK_M + 3), p.z, p.heading + Math.PI / 2 + (o > 0 ? 0.25 : -0.25)); }
    (this.red.material as MeshBasicMaterial).color.set(flash ? '#ff3b30' : '#4a1210'); (this.blue.material as MeshBasicMaterial).color.set(flash ? '#101c4a' : '#3b82ff');
    this.coins.count = c; this.crates.count = b; this.taxis.count = t; this.cops.count = this.red.count = this.blue.count = cop;

    // Arrows on the road show the turn you are about to take.
    let a = 0;
    if (v) {
      const to = v.trip.toJunction(s.distance); const street = v.trip.street;
      if (to < 62) for (let d = Math.max(7, to - 12); d < to + street.turnM + 26 && a < 16; d += 3.4) { const p = v.trip.at(s.distance + d); this.put(this.arrows, a++, p.x, v.trip.height(s.distance + d) + 0.07, p.z, p.heading); }
      (this.arrows.material as MeshBasicMaterial).color.set(v.trip.settled ? '#ffd23f' : '#ffffff');
    }
    this.arrows.count = a;

    const goal = v?.goal; const lit = goal && { parcel: '#ffb52e', drop: '#35e0ff', hideout: '#5dff8f' }[goal.kind];
    this.beacon.visible = !!goal; this.parcel.visible = goal?.kind === 'parcel';
    if (goal) {
      const x = city.xs[goal.i]; const z = city.zs[goal.j]; const y = city.hs[goal.i][goal.j];
      this.beacon.position.set(x, y, z); ((this.beacon.material as ShaderMaterial).uniforms.tint.value as Color).set(lit!);
      this.parcel.position.set(x, y + 1.5 + Math.sin(this.time * 2) * 0.15, z); this.parcel.rotation.y = this.time;
      glow.push({ x, y: y + 2, z, size: 6, colour: lit! });
    }
    const tram = v?.tram;
    this.tram.visible = !!tram;
    if (tram) {
      const far = -tram.in * TRAM_MS * tram.way; const [dx, dz] = tram.axis ? [1, 0] : [0, 1];
      const m = Math.abs(far); const dir = (tram.axis ? (far > 0 ? 3 : 1) : far > 0 ? 0 : 2) as 0 | 1 | 2 | 3;
      const st = { i: tram.i, j: tram.j, dir }; const ok = city.exists(st) && m < city.length(st);
      this.tram.visible = ok;
      if (ok) { const x = city.xs[tram.i] + dx * far; const z = city.zs[tram.j] + dz * far; const y = city.height(st, m, false); this.tram.position.set(x, y, z); this.tram.rotation.y = headingOf(tram.axis ? 3 : 0); for (const e of [-5.7, 5.7]) glow.push({ x: x + dx * e, y: y + 1.4, z: z + dz * e, size: 7, colour: '#ffe9b8' }); glow.push({ x, y: y + 3.4, z, size: 13, colour: '#7a4a18' }); }
    }
    this.setGlows(this.live, glow.slice(0, 48));
    for (const pool of [this.coins, this.crates, this.cops, this.taxis, this.red, this.blue, this.arrows]) pool.instanceMatrix.needsUpdate = true;

    if (s.game?.cops) {
      // Round a corner the rider cannot see the cops, so the camera waits at that corner and looks down their street.
      const d = s.distance; const cop = d - 10 - Math.max(0, s.game.cops.gap);
      const from = this.route.street.start; const last = this.route.legs[this.route.current - 1];
      const hidden = last?.turn && cop < from - last.turnM;
      const cam = hidden ? from - last.turnM / 2 : d;
      const aim = Math.min(cam - 9, hidden ? Math.max(last.start, cop) : cop);
      const a = this.route.at(cam); const b = this.route.at(aim); const far = cam - aim;
      this.rearCamera.position.set(a.x, this.route.height(cam) + 1.9, a.z);
      this.rearCamera.fov = (2 * Math.atan((3.8 + far * 0.09) / 2 / far) * 180) / Math.PI;
      this.rearCamera.lookAt(b.x, this.route.height(aim) + 1.2, b.z);
    }
  }

  /** Draw the city upside down below the road, for the wet tarmac to show. */
  protected override before() {
    const on = this.wet && this.quality !== 'battery';
    this.street.uniforms.wet.value = on ? 1 : 0;
    if (!on) return;
    const h = this.rider.group.position.y;
    const c = this.mirror; const e = this.eye; const l = this.look;
    c.fov = this.camera.fov; c.aspect = this.camera.aspect; c.near = 0.5; c.far = 1500; c.updateProjectionMatrix();
    c.layers.set(MIRROR);
    c.position.set(e.x, 2 * h - e.y, e.z); c.up.set(0, -1, 0); c.lookAt(l.x, 2 * h - l.y, l.z); c.updateMatrixWorld();
    (this.street.uniforms.look.value as Matrix4).set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const cuts = this.pools.map((p) => (p.mesh.material as ShaderMaterial).uniforms?.cut).filter(Boolean);
    for (const x of cuts) x.value = h + 0.05;
    this.renderer.setRenderTarget(this.pond);
    this.renderer.render(this.scene, c);
    this.renderer.setRenderTarget(null);
    for (const x of cuts) x.value = -1e4;
    const { calls, triangles } = this.renderer.info.render;
    this.under = { calls, triangles };
  }
  private under = { calls: 0, triangles: 0 };
  protected override strained() { this.wet = false; }
  protected override renderRear(r: Rect) {
    this.street.uniforms.wet.value = 0;
    const high = this.glowMat.uniforms.high; const was = high.value as number;
    high.value = r.h * this.ratio * 0.55; // smaller than life, so the police lights do not hide the cars
    super.renderRear(r);
    high.value = was;
  }
  override stats() { const s = super.stats(); const on = this.street.uniforms.pond && this.wet && this.quality !== 'battery'; return on ? { ...s, calls: s.calls + this.under.calls, triangles: s.triangles + this.under.triangles } : s; }

  override dispose() {
    this.pond.dispose(); this.textures.walls.dispose(); this.textures.sky.dispose(); this.art.map.dispose();
    this.scene.traverse((o) => { if (o instanceof Points || o instanceof LineSegments) { o.geometry.dispose(); (o.material as Material).dispose(); } });
    super.dispose();
  }
}
