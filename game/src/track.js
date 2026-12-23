// track.js — the Crateyard Cove circuit: one closed spline, sampled once,
// shared by the road mesh, the AI, lap timing and the shaped minimap.
import * as THREE from "three";

export const ROAD_HALF = 8.2;

// Control points (x,z). The loop reads as a stacked-crate silhouette from
// above — hence THE STACK on the minimap. Start/finish sits on the south
// straight at t=0, under the bank gantry.
const PTS = [
  [0, -72], [34, -72], [62, -58], [78, -30], [74, 2], [52, 20],
  [64, 46], [42, 68], [6, 76], [-34, 70], [-62, 48], [-54, 14],
  [-78, -14], [-70, -46], [-40, -66],
];
export const curve = new THREE.CatmullRomCurve3(
  PTS.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, "catmullrom", 0.55);

export const SAMPLES = 720;
export const samples = []; // {p:Vector3, tan:Vector3, side:Vector3}
for (let i = 0; i < SAMPLES; i++) {
  const t = i / SAMPLES;
  const p = curve.getPointAt(t);
  const tan = curve.getTangentAt(t); tan.y = 0; tan.normalize();
  const side = new THREE.Vector3(-tan.z, 0, tan.x);
  samples.push({ p, tan, side, t });
}
export const TRACK_LEN = curve.getLength();

export function at(t, lateral = 0, y = 0) {
  const f = ((t % 1) + 1) % 1 * SAMPLES;
  const i = Math.floor(f) % SAMPLES, j = (i + 1) % SAMPLES, k = f - Math.floor(f);
  const a = samples[i], b = samples[j];
  const p = a.p.clone().lerp(b.p, k);
  const side = a.side.clone().lerp(b.side, k).normalize();
  const tan = a.tan.clone().lerp(b.tan, k).normalize();
  p.addScaledVector(side, lateral); p.y = y;
  return { p, tan, side };
}

// Nearest sample index to a world position, searching around a hint so the
// player can cut the shortcut without the progress snapping across the loop.
export function nearestIndex(pos, hint) {
  let best = hint, bd = 1e9;
  for (let d = -90; d <= 90; d++) {
    const i = ((hint + d) % SAMPLES + SAMPLES) % SAMPLES;
    const dx = samples[i].p.x - pos.x, dz = samples[i].p.z - pos.z;
    const dd = dx * dx + dz * dz;
    if (dd < bd) { bd = dd; best = i; }
  }
  return { index: best, dist: Math.sqrt(bd) };
}

// Deterministic scatter so screenshots and gameplay share one world.
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
