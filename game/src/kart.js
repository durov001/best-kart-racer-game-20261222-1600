// kart.js — one kart, built like a kart: nose, seat, driver with helmet and
// arms on the wheel, four turning wheels, exhaust, and the rear rack that
// carries the crate tower. The tower is the silhouette; everything else
// exists to make the tower readable.
import * as THREE from "three";

export const CRATE_TYPES = [
  { name: "TIMBER", color: 0xd99a4e, face: "#d99a4e", ink: "#5d3a12", glyph: "-0.6" },
  { name: "TEAL", color: 0x1fa8a0, face: "#1fa8a0", ink: "#ffffff", glyph: "-0.6" },
  { name: "SIGNAL", color: 0xd63a2a, face: "#d63a2a", ink: "#ffffff", glyph: "-0.6" },
  { name: "LEMON", color: 0xffd21f, face: "#ffd21f", ink: "#17222b", glyph: "-0.6" },
  { name: "BERRY", color: 0x8e44ad, face: "#8e44ad", ink: "#ffffff", glyph: "-0.6" },
  { name: "MINT", color: 0x37c978, face: "#37c978", ink: "#ffffff", glyph: "-0.6" },
  { name: "SKY", color: 0x3a7bd5, face: "#3a7bd5", ink: "#ffffff", glyph: "-0.6" },
  { name: "HEAVY", color: 0x4a5560, face: "#4a5560", ink: "#ffd21f", glyph: "-0.6" },
  { name: "GOLD", color: 0xf5a623, face: "#f5a623", ink: "#17222b", glyph: "-0.6" },
];

const texCache = new Map();
export function crateTexture(type) {
  if (texCache.has(type.name)) return texCache.get(type.name);
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 128, 128);
  grad.addColorStop(0, "#ffffff"); grad.addColorStop(0.28, type.face); grad.addColorStop(1, type.face);
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  g.fillStyle = "rgba(255,255,255,.34)"; g.fillRect(0, 0, 128, 20);
  g.fillStyle = "rgba(23,34,43,.20)"; g.fillRect(0, 104, 128, 24);
  g.strokeStyle = "rgba(23,34,43,.85)"; g.lineWidth = 9; g.strokeRect(5, 5, 118, 118);
  g.lineWidth = 7; g.beginPath();
  g.moveTo(8, 8); g.lineTo(120, 120); g.moveTo(120, 8); g.lineTo(8, 120); g.stroke();
  g.fillStyle = type.face; g.fillRect(34, 40, 60, 48);
  g.strokeRect(34, 40, 60, 48);
  g.fillStyle = type.ink; g.font = `900 ${type.glyph.length > 2 ? 25 : 34}px 'Arial Black',sans-serif`;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(type.glyph, 64, 65);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  texCache.set(type.name, tex);
  return tex;
}

export function makeCrate(type, size = 1.02) {
  const mat = new THREE.MeshLambertMaterial({ map: crateTexture(type),
    emissive: type.name === "GOLD" ? 0x8a5200 : 0x000000 });
  const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mat);
  m.castShadow = true;
  const edge = new THREE.LineSegments(
    new THREE.EdgesGeometry(m.geometry),
    new THREE.LineBasicMaterial({ color: 0x17222b }));
  m.add(edge);
  m.userData.type = type;
  return m;
}

const mat = (color) => new THREE.MeshLambertMaterial({ color });
function box(w, h, d, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}
function cyl(rt, rb, h, color, x = 0, y = 0, z = 0, seg = 14) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color));
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}

// Driver palettes: [kart, helmet, suit]
export const DRIVERS = [
  { name: "YOU", kart: 0xff7a1a, helmet: 0xffd21f, suit: 0x17222b },
  { name: "MINA", kart: 0x1fa8a0, helmet: 0xffffff, suit: 0xd63a2a },
  { name: "THEO", kart: 0x3a7bd5, helmet: 0xd63a2a, suit: 0xffffff },
  { name: "PAUL", kart: 0x37c978, helmet: 0x17222b, suit: 0xffd21f },
  { name: "CARL", kart: 0x8e44ad, helmet: 0xffd21f, suit: 0xffffff },
  { name: "JUNE", kart: 0xd63a2a, helmet: 0xffffff, suit: 0x17222b },
  { name: "OTTO", kart: 0xffd21f, helmet: 0x3a7bd5, suit: 0xd63a2a },
  { name: "LENA", kart: 0xff5d8f, helmet: 0xffffff, suit: 0x1fa8a0 },
  { name: "BRUNO", kart: 0x4a5560, helmet: 0xff7a1a, suit: 0xffffff },
  { name: "SUKI", kart: 0x00b8d9, helmet: 0xff5d8f, suit: 0xffffff },
  { name: "HANS", kart: 0x7ac74f, helmet: 0xffffff, suit: 0x8e44ad },
  { name: "IVY", kart: 0xf5a623, helmet: 0x37c978, suit: 0x17222b },
];

export function makeKart(driver) {
  const g = new THREE.Group();          // heading group (forward = +Z)
  const body = new THREE.Group();       // roll / pitch group
  g.add(body);

  // floor pan + nose + side pods
  body.add(box(1.95, 0.24, 3.35, 0x2b3640, 0, 0.42, 0));
  body.add(box(2.0, 0.3, 0.55, driver.kart, 0, 0.55, -1.55)); // rear bumper band
  const nose = box(1.35, 0.5, 1.4, driver.kart, 0, 0.66, 1.3);
  nose.rotation.x = -0.16; body.add(nose);
  body.add(box(0.62, 0.62, 1.9, driver.kart, -1.02, 0.66, -0.1));
  body.add(box(0.62, 0.62, 1.9, driver.kart, 1.02, 0.66, -0.1));
  body.add(box(0.66, 0.18, 1.9, 0xfff6df, -1.02, 1.0, -0.1));
  body.add(box(0.66, 0.18, 1.9, 0xfff6df, 1.02, 1.0, -0.1));
  body.add(box(1.5, 0.16, 0.5, 0xfff6df, 0, 0.86, 1.62));           // front wing stripe
  body.add(box(2.25, 0.16, 0.5, driver.kart, 0, 1.08, -1.68));      // rear wing
  body.add(box(0.12, 0.55, 0.62, 0x17222b, -1.14, 1.12, -1.68));
  body.add(box(0.12, 0.55, 0.62, 0x17222b, 1.14, 1.12, -1.68));
  for (const sx of [-1, 1]) for (const sz of [1.2, -1.2]) {          // fender arcs
    const f = new THREE.Mesh(new THREE.TorusGeometry(sz > 0 ? 0.56 : 0.68, 0.13, 8, 14, Math.PI), mat(driver.kart));
    f.position.set(sx * 1.1, sz > 0 ? 0.52 : 0.64, sz); f.rotation.y = Math.PI / 2;
    f.castShadow = true; body.add(f);
  }
  body.add(box(0.14, 0.55, 0.3, 0x2b3640, -0.7, 0.75, -1.62));
  body.add(box(0.14, 0.55, 0.3, 0x2b3640, 0.7, 0.75, -1.62));
  // number roundel on the nose
  const disc = cyl(0.34, 0.34, 0.06, 0xfff6df, 0, 0.88, 1.42);
  disc.rotation.x = Math.PI / 2 - 0.16; body.add(disc);
  // seat + engine + exhausts
  body.add(box(0.95, 0.95, 0.28, 0x17222b, 0, 1.0, -0.78));
  body.add(box(1.1, 0.6, 0.7, 0x4a5560, 0, 0.72, -1.28));
  for (const sx of [-0.34, 0.34]) {
    const ex = cyl(0.11, 0.13, 0.55, 0xb8c4cc, sx, 0.78, -1.78);
    ex.rotation.x = Math.PI / 2; body.add(ex);
  }
  // steering column + wheel
  const col = cyl(0.05, 0.05, 0.8, 0x2b3640, 0, 0.95, 0.55);
  col.rotation.x = 0.7; body.add(col);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 8, 20), mat(0x17222b));
  wheel.position.set(0, 1.18, 0.38); wheel.rotation.x = -0.7; wheel.castShadow = true;
  body.add(wheel);

  // driver: torso, helmet with visor, arms to the wheel, legs
  const drv = new THREE.Group(); drv.position.z = 0.42; body.add(drv);
  const torso = box(0.92, 0.95, 0.55, driver.suit, 0, 1.26, -0.42);
  torso.rotation.x = -0.12; drv.add(torso);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.58, 22, 16), mat(driver.helmet));
  helmet.position.set(0, 2.02, -0.36); helmet.castShadow = true; drv.add(helmet);
  const visor = box(0.72, 0.24, 0.34, 0x17222b, 0, 2.05, 0.02); drv.add(visor);
  drv.add(box(0.2, 0.14, 0.82, driver.kart, 0, 2.48, -0.36));       // helmet stripe
  const scarf = box(0.5, 0.16, 1.15, 0xd63a2a, 0.18, 1.78, -1.05);   // streaming scarf
  scarf.rotation.x = 0.35; scarf.rotation.y = -0.25; drv.add(scarf);
  const arms = [];
  for (const sx of [-1, 1]) {
    const arm = cyl(0.13, 0.11, 1.05, driver.suit, sx * 0.48, 1.36, 0.02);
    arm.rotation.x = 1.15; arm.rotation.z = sx * -0.35; drv.add(arm); arms.push(arm);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), mat(0xfff6df));
    glove.position.set(sx * 0.34, 1.22, 0.42); glove.castShadow = true; drv.add(glove);
    const leg = cyl(0.13, 0.12, 1.05, 0x2b3640, sx * 0.3, 0.72, 0.35);
    leg.rotation.x = Math.PI / 2 - 0.25; drv.add(leg);
  }

  // wheels (front pair steers)
  const wheels = [], frontPivots = [];
  for (const [sx, sz, r] of [[-1, 1.2, 0.5], [1, 1.2, 0.5], [-1, -1.2, 0.62], [1, -1.2, 0.62]]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 1.1, r, sz);
    const tyre = cyl(r, r, 0.52, 0x1c242c, 0, 0, 0, 18);
    tyre.rotation.z = Math.PI / 2;
    const hub = cyl(r * 0.52, r * 0.52, 0.46, 0xfff6df, 0, 0, 0, 12);
    hub.rotation.z = Math.PI / 2;
    const spoke = box(0.48, r * 1.5, 0.1, driver.kart, 0, 0, 0);
    const spin = new THREE.Group(); spin.add(tyre, hub, spoke);
    pivot.add(spin); body.add(pivot);
    wheels.push(spin);
    if (sz > 0) frontPivots.push(pivot);
  }

  // rear rack: four posts + rails the tower straps to
  const rack = new THREE.Group(); rack.position.set(0, 0, -1.05); body.add(rack);
  for (const [sx, sz] of [[-0.52, -0.42], [0.52, -0.42], [-0.52, 0.42], [0.52, 0.42]])
    rack.add(box(0.09, 1.15, 0.09, 0x2b3640, sx, 1.15, sz));
  rack.add(box(1.15, 0.09, 0.95, 0x2b3640, 0, 1.72, 0));
  rack.add(box(1.15, 0.09, 0.09, 0xffd21f, 0, 1.28, -0.46));

  // tower pivot at rack top; crates stack upward, lean bends it sideways
  const tower = new THREE.Group(); tower.position.set(0, 1.42, -1.12); body.add(tower);

  return { group: g, body, tower, wheels, frontPivots, arms, drv, helmet, driver, crateMeshes: [] };
}

// Rebuild the visible stack to match a crate count (types cycle so every
// tower is a different little skyline).
export function setTower(kart, count, seed = 0) {
  while (kart.crateMeshes.length > count) {
    const m = kart.crateMeshes.pop(); kart.tower.remove(m);
  }
  while (kart.crateMeshes.length < count) {
    const i = kart.crateMeshes.length;
    const type = CRATE_TYPES[(i * 3 + seed) % 8]; // gold/heavy come from pickups
    const m = makeCrate(type);
    kart.tower.add(m); kart.crateMeshes.push(m);
  }
  layoutTower(kart, 0);
}

// Lean in radians: each crate shifts and twists a little more than the one
// below, so the tower bends instead of rotating like a plank.
export function layoutTower(kart, lean) {
  kart.tower.rotation.z = lean;
  kart.crateMeshes.forEach((m, i) => {
    const bend = Math.sin(lean) * i * i * 0.19;
    m.position.set(bend, 0.5 + i * 0.99, 0);
    m.rotation.z = lean * i * 0.22;
    m.rotation.y = (i % 2 ? 0.06 : -0.05);
  });
}

// Name + gap label that floats over a rival, poster-style.
export function makeLabel(text, sub, color = "#17222b") {
  const c = document.createElement("canvas"); c.width = 256; c.height = 96;
  const g = c.getContext("2d");
  g.fillStyle = "#fff6df"; g.strokeStyle = "#17222b"; g.lineWidth = 7;
  g.beginPath(); g.roundRect(6, 6, 244, 62, 10); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(112, 68); g.lineTo(144, 68); g.lineTo(128, 90); g.closePath();
  g.fillStyle = "#fff6df"; g.fill(); g.stroke();
  g.fillStyle = color; g.textAlign = "center";
  g.font = "900 34px 'Arial Black',sans-serif"; g.fillText(text, 128, 44);
  g.font = "800 22px 'Segoe UI',sans-serif"; g.fillStyle = "#d63a2a";
  g.fillText(sub, 128, 64);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(2.85, 1.07, 1); sp.renderOrder = 5;
  return sp;
}
