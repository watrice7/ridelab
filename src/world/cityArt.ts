import { CanvasTexture, DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace } from 'three';
import { hash } from './noise';

/** Everything painted on the city: walls, windows, shop fronts and neon. Drawn once, when a ride starts. */
const N = 1024; const CELLS = 8; const C = N / CELLS;
export const LAYERS = { brick: 0, flats: 1, glass: 2, shed: 3, shops: 4 } as const;
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return { c, g: c.getContext('2d', { willReadFrequently: true })! }; };
const pick = <T,>(a: readonly T[], x: number) => a[Math.min(a.length - 1, Math.floor(x * a.length))];
type G = CanvasRenderingContext2D;

const WARM = ['#ffd28a', '#ffbf66', '#ffe2ae', '#ff9f4d']; const COOL = ['#bfe6ff', '#8fd3ff', '#d9f2ff', '#a7b6ff'];
/** A lit room: a glow from the ceiling and something to break up the shape. */
function room(g: G, x: number, y: number, w: number, h: number, colour: string, r: number) {
  const f = g.createLinearGradient(0, y, 0, y + h);
  f.addColorStop(0, colour); f.addColorStop(1, '#8a4a2c');
  g.fillStyle = f; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(40,18,24,.75)';
  if (r < 0.2) { g.fillRect(x, y, w * 0.24, h); g.fillRect(x + w * 0.76, y, w * 0.24, h); }
  else if (r < 0.35) { g.beginPath(); g.arc(x + w * 0.4, y + h * 0.5, w * 0.11, 0, 7); g.fill(); g.fillRect(x + w * 0.26, y + h * 0.6, w * 0.28, h * 0.4); }
  else if (r < 0.5) for (let k = 0; k < 6; k++) g.fillRect(x, y + (k * h) / 6, w, h * 0.06);
  else if (r < 0.62) { g.fillRect(x, y + h * 0.7, w * 0.6, h * 0.3); g.fillRect(x + w * 0.62, y + h * 0.35, w * 0.2, h * 0.65); }
}
const dark = (g: G, x: number, y: number, w: number, h: number) => { const f = g.createLinearGradient(x, y, x + w, y + h); f.addColorStop(0, '#20283f'); f.addColorStop(0.5, '#141a2c'); f.addColorStop(1, '#2b2747'); g.fillStyle = f; g.fillRect(x, y, w, h); };

function brick(g: G) {
  g.fillStyle = '#5b4148'; g.fillRect(0, 0, N, N);
  for (let y = 0; y < N; y += 8) for (let x = (y / 8) % 2 ? -10 : 0; x < N; x += 20) { const v = hash(x, y, 3); g.fillStyle = v < 0.3 ? '#4d353d' : v < 0.6 ? '#654a50' : '#594046'; g.fillRect(x, y, 18.5, 6.8); }
  for (let j = 0; j < CELLS; j++) {
    g.fillStyle = '#78606a'; g.fillRect(0, j * C, N, 7);
    for (let i = 0; i < CELLS; i++) {
      const x = i * C + 30; const y = j * C + 26; const r = hash(i, j, 41);
      g.fillStyle = '#87707a'; g.fillRect(x - 6, y - 7, 80, 90);
      if (r < 0.46) room(g, x, y, 68, 76, pick(hash(i, j, 5) < 0.8 ? WARM : COOL, hash(i, j, 6)), hash(i, j, 7)); else dark(g, x, y, 68, 76);
      g.fillStyle = '#3a2b33'; g.fillRect(x + 32, y, 4, 76); g.fillRect(x, y + 34, 68, 4);
      if (hash(i, j, 8) < 0.28) { g.fillStyle = '#a7a5b2'; g.fillRect(x + 8, y + 58, 52, 30); g.fillStyle = '#6c6a7a'; g.beginPath(); g.arc(x + 26, y + 73, 11, 0, 7); g.fill(); }
      else if (hash(i, j, 9) < 0.3) { g.strokeStyle = '#231b26'; g.lineWidth = 3; for (let k = 0; k <= 10; k++) { g.beginPath(); g.moveTo(x - 12 + k * 9.2, y + 58); g.lineTo(x - 12 + k * 9.2, y + 90); g.stroke(); } g.fillStyle = '#231b26'; g.fillRect(x - 14, y + 56, 96, 4); g.fillRect(x - 14, y + 89, 96, 6); }
      if (hash(i, j, 10) < 0.12) for (let k = 0; k < 4; k++) { g.fillStyle = pick(['#d9d3df', '#a4485b', '#4a7391', '#d6ae5e'], hash(i + k, j, 12)); g.fillRect(x - 8 + k * 21, y + 62, 16, 24); }
    }
  }
  for (const x of [118, 634]) { g.fillStyle = '#3f3038'; g.fillRect(x, 0, 9, N); }
}
function flats(g: G) {
  g.fillStyle = '#56546b'; g.fillRect(0, 0, N, N);
  for (let k = 0; k < 900; k++) { g.fillStyle = hash(k, 1, 9) < 0.5 ? 'rgba(30,28,48,.25)' : 'rgba(150,150,180,.12)'; g.fillRect(hash(k, 2, 9) * N, hash(k, 3, 9) * N, 6, 20 + hash(k, 4, 9) * 60); }
  for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
    const x = i * C + 10; const y = j * C + 14; const wide = i % 2 === 0;
    if (hash(i, j, 51) < 0.5) room(g, x, y, wide ? 108 : 62, 74, pick(hash(i, j, 52) < 0.62 ? WARM : COOL, hash(i, j, 53)), hash(i, j, 54)); else dark(g, x, y, wide ? 108 : 62, 74);
    g.fillStyle = '#34324a'; for (let k = 1; k < (wide ? 4 : 2); k++) g.fillRect(x + (k * (wide ? 108 : 62)) / (wide ? 4 : 2) - 2, y, 4, 74);
    if (wide) { g.fillStyle = pick(['#6f6d86', '#7d5f6b', '#4f6f7d'], hash(i, 0, 55)); g.fillRect(x - 6, y + 50, 120, 40); g.fillStyle = '#8a88a2'; g.fillRect(x - 6, y + 48, 120, 5); }
    else if (hash(i, j, 56) < 0.4) { g.fillStyle = '#a3a2b4'; g.fillRect(x + 70, y + 40, 38, 30); g.fillStyle = '#6f6d80'; g.fillRect(x + 76, y + 46, 26, 18); }
    g.fillStyle = '#403e57'; g.fillRect(i * C, j * C, C, 6);
  }
}
function glass(g: G) {
  g.fillStyle = '#232a48'; g.fillRect(0, 0, N, N);
  for (let j = 0; j < CELLS; j++) {
    const floor = hash(j, 1, 61);
    for (let i = 0; i < CELLS * 2; i++) {
      const x = (i * C) / 2 + 3; const y = j * C + 18;
      const lit = floor < 0.35 ? hash(i, j, 62) < 0.86 : hash(i, j, 62) < 0.24;
      if (lit) { const f = g.createLinearGradient(0, y, 0, y + 96); f.addColorStop(0, floor < 0.2 ? '#fff0cf' : '#dff4ff'); f.addColorStop(1, floor < 0.2 ? '#a06a3a' : '#41679c'); g.fillStyle = f; g.fillRect(x, y, 58, 96); if (hash(i, j, 63) < 0.5) { g.fillStyle = 'rgba(20,24,48,.6)'; g.fillRect(x, y + 66, 58, 30); } }
      else { const f = g.createLinearGradient(x, y, x + 58, y + 96); f.addColorStop(0, '#303c66'); f.addColorStop(0.45, '#1a2240'); f.addColorStop(1, '#3a3160'); g.fillStyle = f; g.fillRect(x, y, 58, 96); }
    }
    g.fillStyle = '#3d4672'; g.fillRect(0, j * C, N, 14);
  }
}
function shed(g: G) {
  g.fillStyle = '#4a4a5e'; g.fillRect(0, 0, N, N);
  for (let x = 0; x < N; x += 16) { g.fillStyle = '#3e3e52'; g.fillRect(x, 0, 6, N); g.fillStyle = '#5b5b72'; g.fillRect(x + 8, 0, 3, N); }
  for (let k = 0; k < 60; k++) { g.fillStyle = 'rgba(122,70,50,.35)'; g.fillRect(hash(k, 1, 71) * N, hash(k, 2, 71) * N, 10, 60 + hash(k, 3, 71) * 120); }
  for (let j = 0; j < CELLS; j += 2) for (let i = 0; i < CELLS; i++) { const x = i * C + 12; const y = j * C + 24; if (hash(i, j, 72) < 0.4) room(g, x, y, 104, 44, pick(WARM, hash(i, j, 73)), 1); else dark(g, x, y, 104, 44); g.fillStyle = '#2b2b3c'; for (let k = 1; k < 5; k++) g.fillRect(x + k * 21, y, 3, 44); }
}
/** Four rows of shops, each four shops wide: food, bright shops, shutters, and garages for the docks. */
function shops(g: G) {
  g.fillStyle = '#2a2234'; g.fillRect(0, 0, N, N);
  const goods = ['#e2574c', '#f2b84b', '#5fb7a5', '#e8e2d2', '#d96aa0', '#6b8fe0'];
  for (let r = 0; r < 4; r++) for (let s = 0; s < 4; s++) {
    const x = s * 256; const y = r * 256; const h = hash(s, r, 81);
    g.fillStyle = pick(['#4d3540', '#33405a', '#3f4a3e', '#54412f'], h); g.fillRect(x, y, 256, 256);
    g.fillStyle = '#171420'; g.fillRect(x + 12, y + 58, 232, 198);
    if (r === 2 && s !== 1) { g.fillStyle = '#7d7f90'; g.fillRect(x + 16, y + 62, 224, 194); g.fillStyle = '#565868'; for (let k = 0; k < 14; k++) g.fillRect(x + 16, y + 62 + k * 14, 224, 4); g.fillStyle = pick(['#c0476b', '#3aa6a0', '#d9a13a'], h); g.font = `italic 700 ${54 + h * 20}px "Barlow Semi Condensed", sans-serif`; g.save(); g.translate(x + 40, y + 190); g.rotate(-0.12); g.fillText(pick(['ZUM', 'KAZ', 'riot', 'NOVA'], h), 0, 0); g.restore(); continue; }
    if (r === 3) { g.fillStyle = '#6b6f84'; g.fillRect(x + 20, y + 40, 216, 216); g.fillStyle = '#4b4e61'; for (let k = 0; k < 7; k++) g.fillRect(x + 20, y + 40 + k * 30, 216, 5); if (s === 2) room(g, x + 24, y + 44, 208, 212, '#ffd28a', 0.55); continue; }
    const warm = r === 0;
    const f = g.createLinearGradient(0, y + 60, 0, y + 256); f.addColorStop(0, warm ? '#fff1c9' : '#f2fbff'); f.addColorStop(0.55, warm ? '#ffbe62' : '#a9dcff'); f.addColorStop(1, warm ? '#a5522a' : '#4b76a8');
    g.fillStyle = f; g.fillRect(x + 16, y + 62, 224, 194);
    for (let k = 0; k < 3; k++) { g.fillStyle = 'rgba(60,30,30,.7)'; g.fillRect(x + 20, y + 108 + k * 40, 140, 5); for (let q = 0; q < 9; q++) { g.fillStyle = pick(goods, hash(q + s * 9, k + r * 3, 82)); const t = 12 + hash(q, k + s, 83) * 16; g.fillRect(x + 24 + q * 15, y + 108 + k * 40 - t, 11, t); } }
    g.fillStyle = 'rgba(30,16,30,.88)'; // someone inside
    const px = x + 176 + h * 30; g.beginPath(); g.arc(px, y + 132, 13, 0, 7); g.fill(); g.fillRect(px - 17, y + 146, 34, 110);
    if (warm) for (let k = 0; k < 5; k++) { g.fillStyle = '#ff5a3c'; g.beginPath(); g.ellipse(x + 40 + k * 44, y + 74, 12, 15, 0, 0, 7); g.fill(); g.fillStyle = '#ffd9a0'; g.fillRect(x + 36 + k * 44, y + 70, 8, 8); }
    g.fillStyle = '#171420'; for (const q of [84, 164]) g.fillRect(x + q, y + 62, 5, 194);
  }
}

export function facades(): DataArrayTexture {
  const all = [brick, flats, glass, shed, shops];
  const data = new Uint8Array(N * N * 4 * all.length);
  const { g } = canvas(N, N);
  const row = N * 4;
  all.forEach((paint, k) => {
    g.save(); paint(g); g.restore();
    const px = g.getImageData(0, 0, N, N).data;
    for (let y = 0; y < N; y++) data.set(px.subarray((N - 1 - y) * row, (N - y) * row), k * N * row + y * row); // upwards, like the walls
  });
  const t = new DataArrayTexture(data, N, N, all.length);
  t.format = RGBAFormat; t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping;
  t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export interface SignArt { u: number; v: number; w: number; h: number; colour: string }
const ACROSS = ['NOODLES', 'NIGHT CAFE', 'ARCADE', 'SALTLAMP', 'BIKE REPAIR', 'KARAOKE', 'DUMPLINGS', 'OPEN 24H', 'RECORDS', 'TEA HOUSE', 'PHARMACY', 'PAWN', 'SEAFOOD', 'CINEMA', 'TAILOR', 'LUCKY 8'];
const DOWN = ['HOTEL', 'RAMEN', 'BAR', 'BATHS', 'CLUB', 'TEA', 'GOLD', 'ROOMS', 'JAZZ', 'FISH', 'DENTAL', 'POOL', 'TAROT', 'LOANS', 'SPICE', 'NEON'];
const INKS = ['#ff4f8b', '#35e0ff', '#ffb52e', '#7dff9a', '#ff5a3c', '#c58bff', '#fff0c2', '#4f9bff'];
/** One sheet with every neon sign on it. */
export function signs(): { map: CanvasTexture; across: SignArt[]; down: SignArt[] } {
  const S = 1024; const { c, g } = canvas(S, S);
  g.fillStyle = '#0b0a14'; g.fillRect(0, 0, S, S);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const neon = (text: string, x: number, y: number, size: number, ink: string, fit: number) => {
    g.font = `700 ${size}px "Barlow Semi Condensed", "Arial Narrow", sans-serif`;
    g.shadowColor = ink; g.shadowBlur = 16; g.fillStyle = ink; g.fillText(text, x, y, fit); g.fillText(text, x, y, fit);
    g.shadowBlur = 3; g.globalAlpha = 0.6; g.fillStyle = '#ffffff'; g.fillText(text, x, y, fit); g.globalAlpha = 1; g.shadowBlur = 0;
  };
  const frame = (x: number, y: number, w: number, h: number, ink: string, solid: boolean) => {
    g.fillStyle = solid ? ink : '#15111f'; g.fillRect(x + 2, y + 2, w - 4, h - 4);
    g.shadowColor = ink; g.shadowBlur = 8; g.strokeStyle = solid ? '#fff6e0' : ink; g.lineWidth = 3; g.strokeRect(x + 7, y + 7, w - 14, h - 14); g.shadowBlur = 0;
  };
  const across = ACROSS.map((text, k): SignArt => {
    const x = (k % 4) * 256; const y = Math.floor(k / 4) * 64; const ink = INKS[(k * 3) % 8]; const solid = k % 5 === 2;
    frame(x, y, 256, 64, ink, solid);
    if (solid) { g.font = '700 40px "Barlow Semi Condensed", sans-serif'; g.fillStyle = '#1b1020'; g.fillText(text, x + 128, y + 34, 220); } else neon(text, x + 128, y + 34, 42, ink, 220);
    return { u: x / S, v: 1 - (y + 64) / S, w: 256 / S, h: 64 / S, colour: ink };
  });
  const down = DOWN.map((text, k): SignArt => {
    const x = (k % 8) * 128; const y = 256 + Math.floor(k / 8) * 384; const ink = INKS[(k * 5 + 1) % 8]; const solid = k % 4 === 3;
    frame(x, y, 128, 384, ink, solid);
    const n = text.length; const step = Math.min(92, 350 / n);
    [...text].forEach((ch, i) => { const cy = y + 192 + (i - (n - 1) / 2) * step; if (solid) { g.font = `700 ${step * 0.95}px "Barlow Semi Condensed", sans-serif`; g.fillStyle = '#1b1020'; g.fillText(ch, x + 64, cy); } else neon(ch, x + 64, cy, step * 0.98, ink, 100); });
    return { u: x / S, v: 1 - (y + 384) / S, w: 128 / S, h: 384 / S, colour: ink };
  });
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace; map.anisotropy = 4;
  return { map, across, down };
}

/** Far towers with lit windows, wrapped round the horizon. */
export function skyline(): CanvasTexture {
  const { c, g } = canvas(2048, 256);
  for (const [layer, colour, lit] of [[0, '#34285a', 0.1], [1, '#231c42', 0.22]] as const) {
    let x = 0;
    for (let k = 0; x < 2048; k++) {
      const w = 22 + hash(k, layer, 91) * 46; const h = (layer ? 40 : 80) + hash(k, layer, 92) ** 2 * (layer ? 90 : 150);
      g.fillStyle = colour; g.fillRect(x, 256 - h, w - 3, h);
      if (hash(k, layer, 93) < 0.25) g.fillRect(x + w / 2 - 1, 256 - h - 22, 2, 22);
      for (let y = 256 - h + 6; y < 250; y += 7) for (let q = x + 4; q < x + w - 8; q += 7) if (hash(q | 0, y | 0, 94) < lit) { g.fillStyle = hash(q | 0, y | 0, 95) < 0.7 ? '#e8a765' : '#8fc4ee'; g.fillRect(q, y, 3, 3); }
      x += w;
    }
  }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.wrapS = RepeatWrapping; return t;
}
