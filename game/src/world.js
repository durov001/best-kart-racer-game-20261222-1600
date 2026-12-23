// world.js — Crateyard Cove: a sunny harbour depot where crates belong.
// Road ribbon + red/white kerbs, container stacks, two cranes, the bank
// gantry, chevron boards, tyre walls, water with boats, hills and clouds.
// Everything is flat-shaded low-poly in one bright poster language.
import * as THREE from "three";
import { samples, SAMPLES, ROAD_HALF, at, rng } from "./track.js";
import { makeCrate, CRATE_TYPES } from "./kart.js";

const mat = (color) => new THREE.MeshLambertMaterial({ color });
function box(w, h, d, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}
function canvasTex(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Ribbon of road/kerb between two lateral offsets, following the spline.
function ribbon(offA, offB, y, material, uvScale = 0) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const s = samples[i % SAMPLES];
    for (const off of [offA, offB]) {
      pos.push(s.p.x + s.side.x * off, y, s.p.z + s.side.z * off);
      uv.push(off === offA ? 0 : 1, i / SAMPLES * uvScale);
    }
    if (i < SAMPLES) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, material);
  m.receiveShadow = true;
  return m;
}

export function buildWorld(scene) {
  const rand = rng(20261223);
  scene.background = new THREE.Color(0x8fd8ef);
  scene.fog = new THREE.Fog(0xaee3f2, 150, 340);

  const sun = new THREE.DirectionalLight(0xfff2d8, 2.6);
  sun.position.set(70, 95, -45);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -130; sun.shadow.camera.right = 130;
  sun.shadow.camera.top = 130; sun.shadow.camera.bottom = -130;
  sun.shadow.bias = -0.0006;
  scene.add(sun, new THREE.HemisphereLight(0xcfefff, 0x7fae56, 1.15));

  // ground: warm depot concrete, grass infield blobs, harbour water east
  const ground = new THREE.Mesh(new THREE.CircleGeometry(230, 48), mat(0xe8d9a8));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.06;
  ground.receiveShadow = true; scene.add(ground);
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2, r = 18 + rand() * 95;
    const blob = new THREE.Mesh(new THREE.CircleGeometry(9 + rand() * 17, 20),
      mat(i % 2 ? 0x69c24a : 0x57b03e));
    blob.rotation.x = -Math.PI / 2;
    blob.position.set(Math.cos(a) * r, -0.03 + i * 0.0006, Math.sin(a) * r * 0.9);
    blob.receiveShadow = true; scene.add(blob);
  }
  const water = new THREE.Mesh(new THREE.PlaneGeometry(190, 320),
    new THREE.MeshLambertMaterial({ color: 0x1e9bbf }));
  water.rotation.x = -Math.PI / 2; water.position.set(178, -0.02, 0);
  scene.add(water);
  for (let i = 0; i < 40; i++) { // whitecaps
    const cap = box(3 + rand() * 5, 0.08, 0.5, 0xeaf9ff, 105 + rand() * 130, 0.03, -140 + rand() * 280);
    cap.castShadow = false; scene.add(cap);
  }

  // road with painted edges + centre dashes, kerbs both sides
  const roadTex = canvasTex(256, 256, (g) => {
    g.fillStyle = "#4b5866"; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = rand() > 0.5 ? "rgba(255,255,255,.06)" : "rgba(0,0,0,.10)";
      g.fillRect(rand() * 256, rand() * 256, 3, 3);
    }
    g.fillStyle = "#fff6df"; g.fillRect(6, 0, 9, 256); g.fillRect(241, 0, 9, 256);
    g.fillRect(122, 18, 12, 92); // centre dash
  });
  roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping;
  scene.add(ribbon(-ROAD_HALF, ROAD_HALF, 0,
    new THREE.MeshLambertMaterial({ map: roadTex }), 130));
  const kerbTex = canvasTex(64, 64, (g) => {
    g.fillStyle = "#d63a2a"; g.fillRect(0, 0, 64, 32);
    g.fillStyle = "#fff6df"; g.fillRect(0, 32, 64, 32);
  });
  kerbTex.wrapS = kerbTex.wrapT = THREE.RepeatWrapping;
  const kerbMat = new THREE.MeshLambertMaterial({ map: kerbTex });
  scene.add(ribbon(ROAD_HALF, ROAD_HALF + 1.15, 0.015, kerbMat, 260));
  scene.add(ribbon(-ROAD_HALF - 1.15, -ROAD_HALF, 0.015, kerbMat, 260));

  // shortcut: dirt chord through the container yard, signed and drivable
  const scA = at(0.545, 0), scB = at(0.685, 0);
  const mid = scA.p.clone().add(scB.p).multiplyScalar(0.5);
  const chord = new THREE.Mesh(new THREE.PlaneGeometry(11, scA.p.distanceTo(scB.p)),
    mat(0xc9a86a));
  chord.rotation.x = -Math.PI / 2;
  chord.rotation.z = Math.atan2(scB.p.x - scA.p.x, scB.p.z - scA.p.z);
  chord.position.set(mid.x, 0.01, mid.z); chord.receiveShadow = true;
  scene.add(chord);

  buildGantry(scene);
  buildProps(scene, rand);
  const pickups = buildItemRows(scene);
  return { pickups };
}

function signTex(lines, bg, fg, accent) {
  return canvasTex(512, 160, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#17222b"; g.lineWidth = 12; g.strokeRect(6, 6, w - 12, h - 12);
    g.textAlign = "center";
    g.fillStyle = fg; g.font = "900 58px 'Arial Black',sans-serif";
    g.fillText(lines[0], w / 2, 72);
    if (lines[1]) {
      g.fillStyle = accent; g.font = "900 40px 'Arial Black',sans-serif";
      g.fillText(lines[1], w / 2, 128);
    }
  });
}
function board(tex, w, h) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.28),
    [mat(0x2b3640), mat(0x2b3640), mat(0x2b3640), mat(0x2b3640),
     new THREE.MeshLambertMaterial({ map: tex }),
     new THREE.MeshLambertMaterial({ map: tex })]);
  m.castShadow = true;
  return m;
}

function buildGantry(scene) {
  const { p, tan, side } = at(0, 0);
  const g = new THREE.Group();
  g.position.copy(p);
  g.rotation.y = Math.atan2(tan.x, tan.z);
  for (const sx of [-1, 1]) {
    const leg = box(1.1, 9.5, 1.1, 0xd63a2a, sx * (ROAD_HALF + 1.6), 4.75, 0);
    g.add(leg);
    g.add(box(1.7, 1.1, 1.7, 0x17222b, sx * (ROAD_HALF + 1.6), 0.55, 0));
    // start lights on the right leg
    if (sx > 0) for (let i = 0; i < 3; i++) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10),
        new THREE.MeshBasicMaterial({ color: 0x37c978 }));
      lamp.position.set(sx * (ROAD_HALF + 1.6), 7.6 - i * 1.05, 0.75);
      g.add(lamp);
    }
  }
  const truss = box((ROAD_HALF + 1.6) * 2 + 1.4, 0.7, 0.7, 0x17222b, 0, 9.6, 0);
  g.add(truss);
  const banner = board(signTex(["TOWERLOAD GP", "BANK HERE · +6 PER CRATE"], "#ffd21f", "#17222b", "#d63a2a"), 17, 3.1);
  banner.position.set(0, 7.55, 0); g.add(banner);
  // checkered bank line painted across the road
  const checkTex = canvasTex(256, 64, (gc) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) {
      gc.fillStyle = (x + y) % 2 ? "#17222b" : "#fff6df";
      gc.fillRect(x * 16, y * 16, 16, 16);
    }
  });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2, 2.6),
    new THREE.MeshLambertMaterial({ map: checkTex }));
  line.rotation.x = -Math.PI / 2; line.position.y = 0.03; g.add(line);
  scene.add(g);

  // grandstand + crowd dots beside the start straight
  const gs = new THREE.Group();
  const gp = at(0.015, -(ROAD_HALF + 16));
  gs.position.copy(gp.p); gs.rotation.y = Math.atan2(gp.tan.x, gp.tan.z) + Math.PI / 2;
  for (let r = 0; r < 4; r++) gs.add(box(30, 1.1, 2.2, r % 2 ? 0x3a7bd5 : 0x2f66b3, 0, 1 + r * 1.15, -r * 2.1));
  const crowdCols = [0xffd21f, 0xd63a2a, 0xfff6df, 0x1fa8a0, 0xff5d8f];
  const r2 = rng(77);
  for (let i = 0; i < 130; i++) {
    const row = Math.floor(r2() * 4);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6),
      mat(crowdCols[Math.floor(r2() * 5)]));
    head.position.set(-14 + r2() * 28, 2.1 + row * 1.15, -row * 2.1);
    gs.add(head);
  }
  const roof = box(32, 0.4, 9, 0xd63a2a, 0, 8.6, -3); roof.rotation.x = 0.18; gs.add(roof);
  scene.add(gs);
}

const CONTAINER_COLS = [0xd63a2a, 0x1fa8a0, 0x3a7bd5, 0xf5a623, 0x37c978, 0x8e44ad];
function container(rand) {
  const col = CONTAINER_COLS[Math.floor(rand() * CONTAINER_COLS.length)];
  const g = new THREE.Group();
  g.add(box(6.2, 2.6, 2.5, col, 0, 1.3, 0));
  for (let i = -2; i <= 2; i++) g.add(box(0.22, 2.3, 2.56, 0x000000, i * 1.15, 1.3, 0))
    .children;
  g.children.forEach((c, i) => { if (i > 0) c.material = mat(col).clone(), c.material.color.multiplyScalar(0.78); });
  return g;
}
function crane(x, z, rot, col) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
  for (const [sx, sz] of [[-4, -3], [4, -3], [-4, 3], [4, 3]])
    g.add(box(0.8, 17, 0.8, col, sx, 8.5, sz));
  g.add(box(10, 1, 1, col, 0, 17.2, -3)); g.add(box(10, 1, 1, col, 0, 17.2, 3));
  const jib = box(26, 0.9, 0.9, col, 7, 18.4, 0); g.add(jib);
  g.add(box(0.18, 7, 0.18, 0x17222b, 16, 14.6, 0));
  const hanging = makeCrate(CRATE_TYPES[3], 1.7);
  hanging.position.set(16, 10.2, 0); hanging.rotation.y = 0.4; g.add(hanging);
  g.add(box(3, 2.6, 3, 0xfff6df, -3, 15.4, 0)); // cab
  return g;
}
function tree(rand) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 2.4, 8), mat(0x7a4a21));
  trunk.position.y = 1.2; trunk.castShadow = true; g.add(trunk);
  const greens = [0x2f9e44, 0x37c978, 0x57b03e];
  for (let i = 0; i < 3; i++) {
    const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(1.7 - i * 0.35, 0),
      new THREE.MeshLambertMaterial({ color: greens[i % 3], flatShading: true }));
    blob.position.set((rand() - 0.5) * 1.2, 3.1 + i * 1.05, (rand() - 0.5) * 1.2);
    blob.castShadow = true; g.add(blob);
  }
  return g;
}

function buildProps(scene, rand) {
  // container stacks + crate piles + trees scattered off the road
  for (let i = 0; i < 125; i++) {
    const t = rand();
    const sideSign = rand() > 0.42 ? 1 : -1;
    const off = sideSign * (ROAD_HALF + 6 + rand() * 26);
    const { p, tan } = at(t, off);
    if (p.x > 96) continue; // keep the water clear
    if ((t > 0.955 || t < 0.045) && Math.abs(off) < 30) continue; // start straight stays clear for grid/finish
    const kind = rand();
    if (kind < 0.42) {
      const stack = new THREE.Group();
      const levels = 1 + Math.floor(rand() * 3);
      for (let l = 0; l < levels; l++) {
        const c = container(rand); c.position.y = l * 2.65;
        c.rotation.y = (rand() - 0.5) * 0.14; stack.add(c);
      }
      stack.position.copy(p);
      stack.rotation.y = Math.atan2(tan.x, tan.z) + (rand() > 0.5 ? 0 : Math.PI / 2);
      scene.add(stack);
    } else if (kind < 0.68) {
      const pile = new THREE.Group();
      const n = 3 + Math.floor(rand() * 6);
      for (let k = 0; k < n; k++) {
        const crate = makeCrate(CRATE_TYPES[Math.floor(rand() * 8)], 1.15);
        crate.position.set((rand() - 0.5) * 3.4, 0.58 + Math.floor(k / 4) * 1.16, (rand() - 0.5) * 3.4);
        crate.rotation.y = rand() * 0.8; pile.add(crate);
      }
      pile.position.copy(p); scene.add(pile);
    } else {
      const tr = tree(rand);
      tr.position.copy(p); tr.scale.setScalar(0.9 + rand() * 0.9);
      scene.add(tr);
    }
  }
  scene.add(crane(58, -88, 0.5, 0xf5a623));
  scene.add(crane(-92, 34, -0.9, 0xd63a2a));
  scene.add(crane(96, 62, 2.4, 0x1fa8a0));

  // tyre walls + cones on corner outsides, chevron boards
  const chevTex = canvasTex(256, 128, (g) => {
    g.fillStyle = "#17222b"; g.fillRect(0, 0, 256, 128);
    g.fillStyle = "#ffd21f";
    for (const ox of [18, 96, 174]) {
      g.beginPath(); g.moveTo(ox, 18); g.lineTo(ox + 52, 64); g.lineTo(ox, 110);
      g.lineTo(ox + 26, 64); g.closePath(); g.fill();
    }
  });
  for (const t of [0.16, 0.27, 0.4, 0.52, 0.63, 0.76, 0.88]) {
    const { p, tan } = at(t, ROAD_HALF + 3.4);
    const b = board(chevTex, 5.2, 2.2);
    b.position.set(p.x, 1.7, p.z);
    b.rotation.y = Math.atan2(tan.x, tan.z) + Math.PI;
    scene.add(b);
    scene.add(box(0.24, 1.4, 0.24, 0x2b3640, p.x, 0.7, p.z));
  }
  for (let i = 0; i < 120; i++) {
    const t = i / 120;
    const { p } = at(t, (i % 2 ? 1 : -1) * (ROAD_HALF + 2.1));
    if (i % 3 === 0) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.0, 10), mat(0xff7a1a));
      cone.position.set(p.x, 0.5, p.z); cone.castShadow = true; scene.add(cone);
      scene.add(box(0.7, 0.16, 0.7, 0xfff6df, p.x, 0.55, p.z));
    } else {
      const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.26, 8, 16),
        mat(i % 4 ? 0xfff6df : 0xd63a2a));
      tyre.rotation.x = Math.PI / 2;
      tyre.position.set(p.x, 0.28, p.z); tyre.castShadow = true; scene.add(tyre);
    }
  }
  // named-corner + shortcut signs (depth you can read)
  const signs = [
    [0.2, "T3 CRANE BEND", "LEAN LEFT · STACK RIGHT"],
    [0.545, "SHORTCUT →", "THROUGH THE YARD · RISKY"],
    [0.8, "T9 LIGHTHOUSE", "BANK LINE 210 M"],
  ];
  for (const [t, a, b] of signs) {
    const { p, tan } = at(t, -(ROAD_HALF + 4.2));
    const bd = board(signTex([a, b], "#fff6df", "#17222b", "#d63a2a"), 8.6, 2.7);
    bd.position.set(p.x, 3.1, p.z);
    bd.rotation.y = Math.atan2(tan.x, tan.z) + Math.PI;
    scene.add(bd);
    scene.add(box(0.3, 3.4, 0.3, 0x2b3640, p.x, 1.2, p.z));
  }
  // lighthouse on the west point, boats, hills, clouds
  const lh = new THREE.Group(); lh.position.set(-104, 0, -58);
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(2.6 - i * 0.28, 2.9 - i * 0.28, 3.4, 14),
      mat(i % 2 ? 0xfff6df : 0xd63a2a));
    seg.position.y = 1.7 + i * 3.4; seg.castShadow = true; lh.add(seg);
  }
  lh.add(box(2.6, 2, 2.6, 0x17222b, 0, 18.6, 0));
  const lampBall = new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xffd21f }));
  lampBall.position.y = 18.6; lh.add(lampBall);
  scene.add(lh);
  for (const [x, z, r] of [[128, -60, 0.4], [150, 30, -0.7], [118, 88, 1.2]]) {
    const boat = new THREE.Group(); boat.position.set(x, 0.2, z); boat.rotation.y = r;
    boat.add(box(9, 1.8, 3.2, 0xd63a2a, 0, 0.9, 0));
    boat.add(box(3, 2.2, 2.6, 0xfff6df, -1.5, 2.8, 0));
    boat.add(box(0.3, 6.5, 0.3, 0x7a4a21, 1.8, 4.6, 0));
    const sail = box(0.12, 5.2, 3.4, 0xffffff, 1.8, 4.4, 1.6); sail.rotation.y = 0.5;
    boat.add(sail); scene.add(boat);
  }
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2 + 0.4;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(46 + rand() * 30, 26 + rand() * 20, 7),
      new THREE.MeshLambertMaterial({ color: i % 2 ? 0x7fb069 : 0x94c47d, flatShading: true }));
    hill.position.set(Math.cos(a) * 205, 0, Math.sin(a) * 195);
    scene.add(hill);
  }
  for (let i = 0; i < 14; i++) {
    const cloud = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(3.4 - k * 0.5, 12, 8),
        new THREE.MeshLambertMaterial({ color: 0xffffff }));
      puff.scale.y = 0.55;
      puff.position.set(k * 3.4 - 5, (rand() - 0.5) * 1.2, (rand() - 0.5) * 2.4);
      cloud.add(puff);
    }
    cloud.position.set(-170 + rand() * 340, 42 + rand() * 22, -170 + rand() * 340);
    scene.add(cloud);
  }
}

// Item rows: four floating crates across the road. Picking one up is the
// whole game, so they glow, spin and bob where the racing line goes.
export const ITEM_ROWS = [0.1, 0.24, 0.38, 0.52, 0.66, 0.8, 0.93];
function buildItemRows(scene) {
  const pickups = [];
  ITEM_ROWS.forEach((t, row) => {
    for (let k = 0; k < 4; k++) {
      const lateral = -5.4 + k * 3.6;
      const { p } = at(t, lateral);
      const type = CRATE_TYPES[(row * 4 + k) % 9];
      const crate = makeCrate(type, 1.05);
      crate.position.set(p.x, 1.25, p.z);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.09, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xffd21f }));
      ring.rotation.x = Math.PI / 2; ring.position.y = -0.75;
      crate.add(ring);
      scene.add(crate);
      pickups.push({ mesh: crate, type, t, lateral, taken: false, respawn: 0, baseY: 1.25 });
    }
  });
  return pickups;
}
