// main.js — TOWERLOAD GP race logic. Every item you pick up rides on your
// back: crates stack into a tower that leans in every drift, the top crate
// falls past 24 degrees and becomes a hazard a rival can steal, and the
// whole tower banks at the finish line for +6 km/h per crate (x8 = +48).
import * as THREE from "three";
import { at, nearestIndex, samples, SAMPLES, ROAD_HALF, TRACK_LEN } from "./track.js";
import { DRIVERS, makeKart, setTower, layoutTower, makeCrate, makeLabel, CRATE_TYPES } from "./kart.js";
import { buildWorld } from "./world.js";
import { setLedger, toast, banner, buildMinimap, drawMinimap, buildBoard, showBoard, showDebrief, ORD } from "./hud.js";

const params = new URLSearchParams(location.search);
const FRAME = params.get("f");           // staged screenshot frames 1..4
const AUTO = params.get("auto") === "1"; // demo drive: AI steers the player kart
const stage = document.getElementById("stage");
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, 1, 0.1, 600);
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize); resize();

const { pickups } = buildWorld(scene);
buildMinimap(); buildBoard();

// ---------- racers ----------
function makeRacer(i) {
  const kart = makeKart(DRIVERS[i]);
  scene.add(kart.group);
  const label = makeLabel(DRIVERS[i].name, i === 0 ? "THAT'S YOU" : "TOWER ×0");
  label.visible = false;
  kart.group.add(label);
  return {
    i, name: DRIVERS[i].name, kart, label,
    pos: new THREE.Vector3(), heading: 0, velAngle: 0,
    speed: 0, crates: 0, banked: 0, total: 0, lap: 1,
    lean: 0, spin: 0, boostKmh: 0, boostT: 0, toppleT: 0,
    lateral: 0, skill: 28.8 + ((i * 37) % 10) * 0.3, hint: 0, finished: false,
  };
}
function setLabel(r, sub) {
  const old = r.label;
  r.label = makeLabel(r.name, sub);
  r.label.visible = old.visible;
  r.kart.group.remove(old); r.kart.group.add(r.label);
}
const racers = DRIVERS.map((_, i) => makeRacer(i));
const player = racers[0];
const hazards = [];   // fallen crates: {mesh, owner, vel, landed, spinV}
let raceState = "countdown", raceTime = 0, countT = 3.6, boardOpen = false;

function placeOnTrack(r, t, lateral) {
  const { p, tan } = at(t, lateral);
  r.pos.copy(p); r.lateral = lateral;
  r.heading = Math.atan2(tan.x, tan.z);
  r.velAngle = r.heading;
  r.total = t > 0.5 ? t - 1 : t;
  r.hint = Math.floor(((t % 1) + 1) % 1 * SAMPLES);
  syncKart(r, 0);
}
function syncKart(r, dt) {
  r.kart.group.position.copy(r.pos);
  r.kart.group.rotation.y = r.heading + (r.spin > 0 ? Math.sin(r.spin * 14) * 0.9 : 0);
  r.kart.body.rotation.z = -r.lean * 0.35;
  r.kart.body.rotation.x = r.boostT > 0 ? -0.05 : 0;
  layoutTower(r.kart, r.lean);
  const roll = r.speed * dt / 0.48;
  r.kart.wheels.forEach((w) => { w.rotation.x += roll; });
  r.label.position.set(0, 2.6 + r.crates * 0.94, 0);
}
function setCrates(r, n) {
  r.crates = Math.max(0, Math.min(8, n));
  setTower(r.kart, r.crates, r.i * 2);
  if (r.i > 0 && !FRAME) setLabel(r, `TOWER ×${r.crates}`);
}

// grid: player P8, two columns behind the bank line
function resetRace() {
  const order = [1, 2, 3, 4, 5, 6, 7, 0, 8, 9, 10, 11];
  order.forEach((ri, slot) => {
    const r = racers[ri];
    const row = Math.floor(slot / 2), col = slot % 2;
    placeOnTrack(r, 0.992 - row * 0.011, col ? 3.6 : -3.6);
    setCrates(r, 0); r.banked = 0; r.speed = 0; r.lean = 0;
    r.boostKmh = 0; r.boostT = 0; r.spin = 0; r.finished = false;
  });
  hazards.forEach((h) => scene.remove(h.mesh)); hazards.length = 0;
  pickups.forEach((p) => { p.taken = false; p.mesh.visible = true; });
  raceState = "countdown"; countT = 3.6; raceTime = 0;
  banner(`WAIT FOR IT…<small>EMPTY RACKS · FIRST CRATE ROW AHEAD</small>`);
}

// ---------- input ----------
const keys = {};
addEventListener("keydown", (e) => {
  keys[e.code] = true;
  if (e.code === "KeyM") { boardOpen = !boardOpen; showBoard(boardOpen); }
  if (e.code === "KeyR" && !FRAME) {
    const s = samples[player.hint];
    player.pos.copy(s.p); player.heading = Math.atan2(s.tan.x, s.tan.z);
    player.velAngle = player.heading; player.speed = Math.min(player.speed, 10);
    toast("BACK ON THE LINE");
  }
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
});
addEventListener("keyup", (e) => { keys[e.code] = false; });
const input = () => ({
  steer: (keys.ArrowLeft || keys.KeyA ? 1 : 0) - (keys.ArrowRight || keys.KeyD ? 1 : 0),
  throttle: keys.ArrowUp || keys.KeyW ? 1 : 0,
  brake: keys.ArrowDown || keys.KeyS ? 1 : 0,
  drift: !!(keys.ShiftLeft || keys.ShiftRight || keys.Space),
});

// tiny synth blips, only after a real key press
let audio = null;
function blip(freq, dur = 0.12, type = "square", gain = 0.05) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
  } catch { /* silent is fine */ }
}

// ---------- twist mechanics ----------
function dropTopCrate(r, why) {
  if (r.crates <= 0) return;
  setCrates(r, r.crates - 1);
  const side = new THREE.Vector3(Math.cos(r.heading), 0, -Math.sin(r.heading));
  const leanSign = Math.sign(r.lean) || 1;
  const mesh = makeCrate(CRATE_TYPES[(r.i * 3 + r.crates) % 8], 1.0);
  mesh.position.copy(r.pos)
    .addScaledVector(side, -leanSign * 1.2)
    .add(new THREE.Vector3(0, 2.2 + r.crates * 0.94, 0));
  scene.add(mesh);
  hazards.push({
    mesh, owner: r, landed: false, age: 0,
    vel: side.multiplyScalar(-leanSign * 5.5).add(new THREE.Vector3(0, 2.2, 0)),
    spinV: leanSign * 4,
  });
  if (r === player) {
    toast(why === "hit" ? "HIT! TOP CRATE DOWN — MINA WILL STEAL IT" : "TOO MUCH LEAN — TOP CRATE DOWN!");
    blip(160, 0.25, "sawtooth", 0.07);
  }
}
function bankTower(r) {
  if (r.crates === 0) return 0;
  const n = r.crates, gain = n * 6;
  r.banked += n; setCrates(r, 0);
  r.boostKmh = gain; r.boostT = 4.2;
  if (r === player) {
    banner(`TOWER BANKED ×${n} · +${gain} KM/H<small>${n === 8 ? "FULL TOWER! THE CROWD GOES SPARE" : "STACK AGAIN — THE NEXT ROW IS YOURS"}</small>`);
    setTimeout(() => { if (raceState === "racing") banner(null); }, 2600);
    blip(660, 0.16); setTimeout(() => blip(990, 0.22), 130);
  }
  return gain;
}
function spinOnce(r, loseTop) {
  if (r.spin > 0) return;
  r.spin = 1.1; r.speed *= 0.32;
  for (let i = 0; i < loseTop; i++) dropTopCrate(r, "hit");
  if (r === player) { toast("SPUN EXACTLY ONCE — TOWER SHAKEN"); blip(110, 0.3, "sawtooth", 0.08); }
}

// ---------- per-frame race update ----------
function updatePlayer(dt) {
  const inp = input();
  const near = nearestIndex(player.pos, player.hint);
  const prevTotal = player.total;
  let dIdx = near.index - player.hint;
  if (dIdx > SAMPLES / 2) dIdx -= SAMPLES;
  if (dIdx < -SAMPLES / 2) dIdx += SAMPLES;
  player.hint = near.index;
  player.total += dIdx / SAMPLES;
  const offRoad = near.dist > ROAD_HALF + 1.2;

  if (Math.floor(player.total) > Math.floor(prevTotal) && raceState === "racing") {
    player.lap = Math.floor(player.total) + 1;
    if (player.lap > 3) finishRace();
    else bankTower(player);
  }

  const drifting = inp.drift && inp.steer !== 0 && player.speed > 13 && player.spin <= 0;
  const topSpeed = (offRoad ? 19 : 34.6) + (player.boostT > 0 ? player.boostKmh / 3.6 : 0)
    - player.crates * 0.28;
  if (raceState === "racing" && player.spin <= 0) {
    if (inp.throttle) player.speed += (player.speed < topSpeed ? 13.5 : 0) * dt;
    else player.speed -= 4.5 * dt;
    if (inp.brake) player.speed -= 20 * dt;
  } else if (player.spin > 0) player.speed -= 9 * dt;
  player.speed = Math.max(0, Math.min(player.speed, topSpeed + 6));
  if (player.speed > topSpeed) player.speed -= 7 * dt;

  const turnBase = drifting ? 1.85 : 1.18;
  if (player.spin <= 0)
    player.heading += inp.steer * turnBase * dt * Math.min(1, player.speed / 13);
  // velocity chases heading; drift loosens the grip so the kart slides
  let slip = player.heading - player.velAngle;
  while (slip > Math.PI) slip -= Math.PI * 2;
  while (slip < -Math.PI) slip += Math.PI * 2;
  player.velAngle += slip * Math.min(1, dt * (drifting ? 3.2 : 9));
  player.pos.x += Math.sin(player.velAngle) * player.speed * dt;
  player.pos.z += Math.cos(player.velAngle) * player.speed * dt;

  // tower lean: steering bends it, height multiplies it, 24° drops the top
  const leanTarget = -inp.steer * (drifting ? 1 : 0.42) * (3.5 + player.crates * 2.9)
    * Math.min(1, player.speed / 22) * Math.PI / 180;
  player.lean += (leanTarget - player.lean) * Math.min(1, dt * 5.5);
  if (Math.abs(player.lean) > 24 * Math.PI / 180 && player.crates > 0) {
    player.toppleT += dt;
    if (player.toppleT > 0.65) { dropTopCrate(player, "lean"); player.toppleT = 0; player.lean *= 0.45; }
  } else player.toppleT = Math.max(0, player.toppleT - dt * 2);
  if (drifting) player.driftCharge = (player.driftCharge || 0) + dt;
  else if (player.driftCharge > 0.8 && player.spin <= 0) {
    player.boostKmh = Math.max(player.boostKmh, 16); player.boostT = Math.max(player.boostT, 1.3);
    toast("DRIFT BOOST +16 KM/H", 1100); blip(880, 0.14);
    player.driftCharge = 0;
  } else player.driftCharge = 0;
  player.drifting = drifting;
  player.offRoad = offRoad;
}

function updateRival(r, dt) {
  const prevTotal = r.total;
  const boost = r.boostT > 0 ? r.boostKmh / 3.6 : 0;
  const target = raceState === "racing"
    ? r.skill - r.crates * 0.24 + boost : 0;
  r.speed += Math.max(-16 * dt, Math.min(11 * dt, target - r.speed));
  if (r.spin > 0) r.speed *= Math.max(0, 1 - dt * 2.2);
  r.total += r.speed * dt / TRACK_LEN;
  r.lap = Math.floor(r.total) + 1;
  if (Math.floor(r.total) > Math.floor(prevTotal) && raceState === "racing") bankTower(r);
  // racing line with a slow weave; detour toward the next crate row
  const t = ((r.total % 1) + 1) % 1;
  const weave = Math.sin(r.total * 40 + r.i * 2.1) * 3.4;
  r.lateral += (weave - r.lateral) * Math.min(1, dt * 0.8);
  const { p, tan } = at(t, r.lateral);
  r.pos.copy(p);
  r.heading = Math.atan2(tan.x, tan.z) + Math.sin(r.total * 40 + r.i * 2.1) * 0.05;
  r.lean = Math.sin(r.total * 40 + r.i * 2.1) * (0.02 + r.crates * 0.016);
  // rivals collect from rows they pass, greedier when behind
  for (const pk of pickups) {
    if (pk.taken) continue;
    let dtRow = Math.abs(t - pk.t); dtRow = Math.min(dtRow, 1 - dtRow);
    if (dtRow < 0.004 && Math.abs(r.lateral - pk.lateral) < 2.6 && r.crates < 8) {
      pk.taken = true; pk.respawn = 7; pk.mesh.visible = false;
      setCrates(r, r.crates + 1);
    }
  }
}

function updatePickupsAndHazards(dt, time) {
  for (const pk of pickups) {
    if (pk.taken) {
      pk.respawn -= dt;
      if (pk.respawn <= 0) { pk.taken = false; pk.mesh.visible = true; }
      continue;
    }
    pk.mesh.rotation.y = time * 1.6 + pk.t * 40;
    pk.mesh.position.y = pk.baseY + Math.sin(time * 2.4 + pk.t * 90) * 0.22;
    if (raceState === "racing" && player.crates < 8 &&
        player.pos.distanceTo(pk.mesh.position) < 2.5) {
      pk.taken = true; pk.respawn = 7; pk.mesh.visible = false;
      setCrates(player, player.crates + 1);
      toast(player.crates === 8
        ? "FULL TOWER ×8 — BANK IT FOR +48 KM/H!"
        : `CRATE ON YOUR BACK ×${player.crates} · +${player.crates * 6} AT THE LINE`, 1500);
      blip(520 + player.crates * 60, 0.1);
    }
  }
  for (let i = hazards.length - 1; i >= 0; i--) {
    const h = hazards[i]; h.age += dt;
    if (!h.landed) {
      h.vel.y -= 22 * dt;
      h.mesh.position.addScaledVector(h.vel, dt);
      h.mesh.rotation.z += h.spinV * dt;
      if (h.mesh.position.y <= 0.52) {
        h.mesh.position.y = 0.52; h.landed = true;
        h.mesh.rotation.set(0, h.mesh.rotation.y, 0.12);
      }
      continue;
    }
    // landed hazard: steal it slow, spin on it fast — rivals steal too
    const dP = player.pos.distanceTo(h.mesh.position);
    if (raceState === "racing" && dP < 2.3 && h.age > 0.5) {
      if (player.speed * 3.6 > 62) {
        spinOnce(player, 1);
        scene.remove(h.mesh); hazards.splice(i, 1); continue;
      }
      if (player.crates < 8) {
        setCrates(player, player.crates + 1);
        toast(`STOLEN! FALLEN CRATE ×${player.crates} ON YOUR BACK`);
        blip(740, 0.12);
        scene.remove(h.mesh); hazards.splice(i, 1); continue;
      }
    }
    for (const r of racers.slice(1)) {
      if (r.pos.distanceTo(h.mesh.position) < 2.6 && h.age > 0.8 && r.crates < 8) {
        setCrates(r, r.crates + 1);
        if (h.owner === player) toast(`${r.name} STOLE YOUR FALLEN CRATE!`);
        scene.remove(h.mesh); hazards.splice(i, 1);
        break;
      }
    }
  }
  // kart-to-kart contact: a real hit spins you exactly once, top 2 fall
  if (raceState === "racing") for (const r of racers.slice(1)) {
    const d = player.pos.distanceTo(r.pos);
    if (d < 2.5 && player.spin <= 0) {
      const rel = Math.abs(player.speed - r.speed);
      const push = player.pos.clone().sub(r.pos).normalize().multiplyScalar(2.5 - d);
      player.pos.add(push);
      if (rel > 7) spinOnce(player, 2);
      else { player.speed *= 0.94; toast(`DOOR TO DOOR WITH ${r.name}!`, 1100); }
    }
  }
}

function standings() {
  return [...racers].sort((a, b) => b.total - a.total);
}
function finishRace() {
  raceState = "finished";
  bankTower(player);
  const rows = standings().map((r, i) => ({
    name: r.name, crates: r.banked + r.crates, me: r === player,
    gap: i === 0 ? "WINNER" : `+${(i * 0.37 + 0.04).toFixed(2)} S`,
  }));
  showDebrief(rows);
  const pos = standings().indexOf(player) + 1;
  banner(`FINISH — ${ORD[pos - 1]} OF 12<small>${player.banked} CRATES BANKED · PRESS M FOR THE CUP ATLAS</small>`);
}

let hudT = 0;
function updateHud(dt) {
  hudT -= dt; if (hudT > 0) return; hudT = 0.12;
  const table = standings();
  const pos = table.indexOf(player) + 1;
  const ahead = table[pos - 2], behind = table[pos];
  const gapS = (r) => r ? `${r.name}  ${Math.abs(r.total - player.total) * TRACK_LEN / 30 | 0}.${Math.floor(Math.abs(r.total - player.total) * TRACK_LEN / 3) % 10} S` : "—";
  const toLine = Math.round((1 - (((player.total % 1) + 1) % 1)) * TRACK_LEN);
  const mm = Math.floor(raceTime / 60), ss = (raceTime % 60).toFixed(1).padStart(4, "0");
  setLedger({
    lap: Math.min(3, Math.max(1, player.lap)), pos,
    time: `${mm}:${ss} · BANK LINE ${toLine} M`,
    eqbig: player.crates
      ? `${player.crates} CRATES × +6 = +${player.crates * 6} KM/H AT THE LINE`
      : "EMPTY RACK — GRAB A CRATE ROW",
    eqsub: player.crates >= 7
      ? `LEAN <b>${Math.round(Math.abs(player.lean * 180 / Math.PI))}°</b> — GREEDY. ONE HARD CORNER DROPS THE TOP ONE`
      : `BANKED SO FAR <b>${player.banked} CRATES</b> · FALLEN CRATES CAN BE STOLEN SLOW`,
    gapup: gapS(ahead), gapdn: gapS(behind),
    tbGaps: `▲ ${ahead ? ahead.name : "—"}&nbsp;&nbsp;▼ ${behind ? behind.name : "—"}`,
    speed: player.speed * 3.6,
    gear: player.boostT > 0 ? `BANK BOOST +${player.boostKmh}` :
      player.drifting ? "DRIFT · GEAR 4" : player.offRoad ? "OFF ROAD!" : "GEAR 4",
    lean: player.lean * 180 / Math.PI,
  });
  drawMinimap(racers);
  if (AUTO) document.title = `AUTO t=${raceTime.toFixed(0)} lap=${player.lap} pos=${pos} crates=${player.crates} banked=${player.banked} speed=${Math.round(player.speed * 3.6)} total=${player.total.toFixed(3)} state=${raceState}`;
  // labels only for the three nearest rivals
  const near = racers.slice(1).sort((a, b) =>
    a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos)).slice(0, 3);
  racers.slice(1).forEach((r) => { r.label.visible = near.includes(r); });
}

// ---------- staged screenshot frames ----------
function extraRow(t) {
  for (let k = 0; k < 4; k++) {
    const { p } = at(t, -5.4 + k * 3.6);
    const crate = makeCrate(CRATE_TYPES[(k * 2 + 1) % 8], 1.05);
    crate.position.set(p.x, 1.25, p.z); crate.rotation.y = k * 0.7;
    scene.add(crate);
  }
}
function dashArc(from, to) {
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const k = i / 24;
    const p = from.clone().lerp(to, k);
    p.y += Math.sin(k * Math.PI) * 1.6;
    pts.push(p);
  }
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineDashedMaterial({ color: 0xd63a2a, dashSize: 0.55, gapSize: 0.4, linewidth: 2 }));
  line.computeLineDistances();
  scene.add(line);
}
function hidePlayChrome() {
  document.getElementById("hint").style.display = "none";
}
function stageFrame(f) {
  hidePlayChrome();
  raceState = "staged";
  if (f === "1") {
    // peak dilemma: 6-crate tower leaning 18° mid-drift, top crate falling,
    // Mina alongside reaching for it, crate row ahead on the racing line
    const T = 0.335;
    placeOnTrack(player, T, -1.6); setCrates(player, 6);
    player.lean = -18 * Math.PI / 180; player.speed = 32.8;
    player.heading += 0.42; // drift yaw, nose into the corner
    const mina = racers[1];
    placeOnTrack(mina, T + 0.001, 4.3); setCrates(mina, 5);
    mina.lean = 9 * Math.PI / 180; mina.speed = 32.4;
    mina.kart.arms[0].rotation.z = 1.5; mina.kart.arms[0].rotation.x = 0.4; // reaching
    mina.label.visible = true; setLabel(mina, "0.1 S · REACHING!");
    const theo = racers[2];
    placeOnTrack(theo, T - 0.014, -5.8); setCrates(theo, 4);
    theo.lean = -11 * Math.PI / 180; theo.label.visible = false;
    [[3, 0.02, 2], [4, -0.03, 6.4], [5, 0.045, -3.4]].forEach(([ri, dt2, lat]) => {
      placeOnTrack(racers[ri], T + dt2, lat);
      setCrates(racers[ri], 2 + ri % 4);
    });
    racers.slice(6).forEach((r, i) => { placeOnTrack(r, T - 0.05 - i * 0.02, (i % 3 - 1) * 4.5); setCrates(r, i % 5); });
    extraRow(T + 0.023);
    // the falling seventh crate + its arc to the hazard spot
    const side = new THREE.Vector3(Math.cos(player.heading), 0, -Math.sin(player.heading));
    const topPos = player.pos.clone().add(new THREE.Vector3(0, 7.15, 0)).addScaledVector(side, -2.7);
    const fall = makeCrate(CRATE_TYPES[8], 1.0);
    fall.position.copy(topPos); fall.rotation.set(0.5, 0.4, -0.85);
    scene.add(fall);
    const landPos = player.pos.clone().addScaledVector(side, -6.2)
      .add(new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading)).multiplyScalar(6));
    landPos.y = 0.52;
    dashArc(topPos, landPos);
    const hazard = makeCrate(CRATE_TYPES[2], 1.0);
    hazard.position.copy(landPos);
    hazard.rotation.y = 0.6; scene.add(hazard);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.13, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xd63a2a }));
    ring.rotation.x = Math.PI / 2;
    ring.position.copy(hazard.position); ring.position.y = 0.12; scene.add(ring);
    // skid marks through the corner
    for (let i = 0; i < 16; i++) {
      const { p, tan } = at(T - i * 0.0016, -1.6 + i * 0.14);
      const skid = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 2.6),
        new THREE.MeshBasicMaterial({ color: 0x222a32, transparent: true, opacity: 0.55 }));
      skid.rotation.x = -Math.PI / 2;
      skid.rotation.z = -Math.atan2(tan.x, tan.z) + 0.35;
      skid.position.set(p.x, 0.025, p.z); scene.add(skid);
    }
    const fwd = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
    // champion chase-cam: low, close, hero kart dominant bottom-centre,
    // wet road converging to the sunset, spray fanning off the wheels
    camera.fov = 58; camera.updateProjectionMatrix();
    camera.position.copy(player.pos).addScaledVector(fwd, -12.6)
      .addScaledVector(side, -1.6).add(new THREE.Vector3(0, 4.3, 0));
    camera.lookAt(player.pos.clone().addScaledVector(fwd, 10).add(new THREE.Vector3(0, 2.7, 0)));
    // giant low sun dead ahead, champion-style, behind the falling crate
    const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(30, 40),
      new THREE.MeshBasicMaterial({ color: 0xffb81f, fog: false }));
    sunDisc.position.copy(player.pos).addScaledVector(fwd, 210).add(new THREE.Vector3(0, 30, 0));
    sunDisc.lookAt(camera.position); scene.add(sunDisc);
    const sunCore = new THREE.Mesh(new THREE.CircleGeometry(24, 40),
      new THREE.MeshBasicMaterial({ color: 0xffd21f, fog: false }));
    sunCore.position.copy(sunDisc.position).addScaledVector(fwd, -1);
    sunCore.lookAt(camera.position); scene.add(sunCore);
    for (const r of [player, mina, theo]) {
      const rf = new THREE.Vector3(Math.sin(r.heading), 0, Math.cos(r.heading));
      // No spray/exhaust streak planes: they read as white lines piled
      // up around the exhaust. Wet-road sheen on the ground only.
      const sheen = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 7),
        new THREE.MeshBasicMaterial({ color: 0xffc98a, transparent: true, opacity: 0.28, depthWrite: false }));
      sheen.rotation.x = -Math.PI / 2; sheen.rotation.z = -r.heading;
      sheen.position.copy(r.pos).addScaledVector(rf, -3.4); sheen.position.y = 0.04;
      scene.add(sheen);
    }
    document.getElementById("weather").style.display = "block";
    banner(`LEANING 18° IN THE RAIN<small>BANKS +36 KM/H</small>`);
    setLedger({
      lap: 2, pos: 3, time: "1:47.2 · BANK LINE 210 M",
      possub: "ROUND 7/12 · <b>2ND WINS THE CUP</b>",
      eqsmall: "STACK IT. LEAN IT. BANK IT AT THE LINE.",
      eqbig: "6 CRATES × +6 = +36 KM/H AT THE LINE",
      eqsub: "LEAN <b>18°</b> — ONE MORE HARD CORNER DROPS THE TOP ONE FOR MINA",
      gapup: "MINA  0.1 S", gapdn: "THEO  0.2 S",
      tbGaps: "▲ MINA +0.1&nbsp;&nbsp;▼ THEO +0.2",
      speed: 118, gear: "DRIFT · GEAR 4", lean: -18,
      voice: "Mina: “one more crate, then I bank…”",
    });
    drawMinimap(racers);
  if (AUTO) document.title = `AUTO t=${raceTime.toFixed(0)} lap=${player.lap} pos=${pos} crates=${player.crates} banked=${player.banked} speed=${Math.round(player.speed * 3.6)} total=${player.total.toFixed(3)} state=${raceState}`;
  }
  if (f === "2") {
    // mechanic proof: the grid, empty racks, lights green, crate row ahead
    resetRace(); raceState = "staged"; banner(null);
    // shuffle player to P3 for the launch story, one crate already aboard
    const order = [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    order.forEach((ri, slot) => {
      const row = Math.floor(slot / 2), col = slot % 2;
      placeOnTrack(racers[ri], 0.990 - row * 0.0105, col ? 3.6 : -3.6);
      setCrates(racers[ri], ri === 0 ? 1 : 0);
      racers[ri].speed = 21;
    });
    racers[1].label.visible = true; setLabel(racers[1], "POLE"); racers[2].label.visible = true; setLabel(racers[2], "FRONT ROW");
    extraRow(0.024);
    document.getElementById("steps").style.display = "flex";
    document.getElementById("leanwrap").style.display = "none";
    banner(`FIRST ROW IS FREE<small>PERFECT LAUNCH +1</small>`);
    document.getElementById('banner').style.top = '56px';
    camera.fov = 47; camera.updateProjectionMatrix();
    const camAt = at(0.962, 21), lookAt = at(0.994, -1);
    camera.position.set(camAt.p.x, 11.5, camAt.p.z);
    camera.lookAt(lookAt.p.x, 1.4, lookAt.p.z);
    setLedger({
      lap: 1, pos: 3, time: "0:00.0 · BANK LINE 24 M",
      possub: "ROUND 7/12 · <b>GRID OF 12 · EMPTY RACKS</b>",
      eqsmall: "PICK UP → STACK → LEAN → BANK. THAT IS THE WHOLE GAME.",
      eqbig: "FIRST ROW: +4 CRATES = +24 KM/H",
      eqsub: "BUT EVERY CRATE LEANS HARDER IN THE NEXT CORNER",
      gapup: "MINA  0.0 S", gapdn: "THEO  0.1 S",
      tbGaps: "▲ MINA +0.0&nbsp;&nbsp;▼ THEO +0.1",
      speed: 76, gear: "LAUNCH · GEAR 2", lean: 0,
      voice: "Theo: “greedy at the row, brave at the bend.”",
    });
    drawMinimap(racers);
  if (AUTO) document.title = `AUTO t=${raceTime.toFixed(0)} lap=${player.lap} pos=${pos} crates=${player.crates} banked=${player.banked} speed=${Math.round(player.speed * 3.6)} total=${player.total.toFixed(3)} state=${raceState}`;
  }
  if (f === "3") {
    resetRace(); raceState = "staged"; banner(null);
    showBoard(true);
    document.getElementById("leanwrap").style.display = "none";
  }
  if (f === "4") {
    // debrief: crossing the bank line, 8 crates flying off the tower,
    // photo finish with Mina, table on the right
    placeOnTrack(player, 0.006, 3.4); setCrates(player, 0);
    player.speed = 40; player.boostKmh = 48; player.boostT = 4;
    const mina = racers[1];
    placeOnTrack(mina, 0.0025, -1.6); setCrates(mina, 3);
    mina.lean = 12 * Math.PI / 180; mina.label.visible = true; setLabel(mina, "+0.04 S");
    const theo = racers[2];
    placeOnTrack(theo, 0.998, -5.2); setCrates(theo, 6);
    racers.slice(3).forEach((r, i) => {
      placeOnTrack(r, 0.99 - i * 0.009, (i % 3 - 1) * 4.6);
      setCrates(r, (i * 2) % 7);
    });
    // eight banked crates arcing from the rack toward the gantry vault
    const fwd = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
    const side = new THREE.Vector3(Math.cos(player.heading), 0, -Math.sin(player.heading));
    for (let i = 0; i < 8; i++) {
      const k = i / 7;
      const crate = makeCrate(CRATE_TYPES[i % 8], 0.92);
      crate.position.copy(player.pos)
        .addScaledVector(fwd, -1 + k * 9)
        .addScaledVector(side, Math.sin(k * 5) * 1.6)
        .add(new THREE.Vector3(0, 2.4 + Math.sin(k * Math.PI) * 4.6 + k * 2.2, 0));
      crate.rotation.set(k * 2.4, k * 3.1, k * 1.7);
      scene.add(crate);
    }
    // confetti over the line
    const confCols = [0xffd21f, 0xd63a2a, 0x1fa8a0, 0xff5d8f, 0x3a7bd5];
    let seed = 9;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 90; i++) {
      const bit = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.2),
        new THREE.MeshBasicMaterial({ color: confCols[i % 5], side: THREE.DoubleSide }));
      bit.position.copy(player.pos)
        .addScaledVector(fwd, -6 + rnd() * 16)
        .addScaledVector(side, -8 + rnd() * 16)
        .add(new THREE.Vector3(0, 1 + rnd() * 8, 0));
      bit.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      scene.add(bit);
    }
    document.getElementById("leanwrap").style.display = "none";
    document.getElementById("minimap").style.display = "none";

    showDebrief([
      { name: "YOU", crates: 21, gap: "WINNER", me: true },
      { name: "MINA", crates: 18, gap: "+0.04 S" },
      { name: "THEO", crates: 19, gap: "+0.41 S" },
      { name: "PAUL", crates: 14, gap: "+1.02 S" },
      { name: "JUNE", crates: 16, gap: "+1.38 S" },
      { name: "CARL", crates: 11, gap: "+2.10 S" },
    ]);
    camera.fov = 50; camera.updateProjectionMatrix();
    const camAt = at(0.016, 20);
    camera.position.set(camAt.p.x, 6.4, camAt.p.z);
    camera.lookAt(player.pos.x, 2.8, player.pos.z);
    setLedger({
      lap: 3, pos: 1, time: "2:58.4 · FINISH",
      possub: "ROUND 7/12 · <b>CUP LEAD BY 3 POINTS</b>",
      eqsmall: "EIGHT CRATES, ONE LINE, NO LEAN LEFT TO FEAR.",
      eqbig: "TOWER BANKED ×8 = +48 KM/H",
      eqsub: "MINA BANKED 3 AND LOST BY <b>0.04 S</b> — GREED, TIMED RIGHT, WINS",
      gapup: "—", gapdn: "MINA  0.04 S",
      tbGaps: "▼ MINA +0.04&nbsp;&nbsp;▼ THEO +0.41",
      speed: 144, gear: "BANK BOOST +48", lean: 0,
      voice: "You: “told you. one more crate.”",
    });
  }
  racers.forEach((r) => syncKart(r, 0));
}

// ---------- main loop ----------
if (FRAME) stageFrame(FRAME);
else resetRace();

const camPos = player.pos.clone().add(new THREE.Vector3(-14, 6, 0));
let last = performance.now();
function tick(now) {
  window.__TL = { player, racers, hazards, get state() { return raceState; }, get time() { return raceTime; } };
requestAnimationFrame(tick);
  const dt = AUTO ? 1 / 30 : Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
  const time = FRAME ? 1.234 : now / 1000; // staged frames are deterministic

  if (!FRAME && !boardOpen) {
    for (let sub = 0; sub < (AUTO ? 240 : 1); sub++) {
    if (raceState === "countdown") {
      countT -= dt;
      const n = Math.ceil(countT - 0.6);
      banner(countT > 0.6
        ? `${n}…<small>EMPTY RACKS · FIRST CRATE ROW AHEAD</small>`
        : `GO!<small>STACK IT · LEAN IT · BANK IT</small>`);
      if (countT <= 0) { raceState = "racing"; setTimeout(() => banner(null), 1400); }
    }
    if (raceState === "racing" || raceState === "finished") raceTime += dt;
    racers.forEach((r) => {
      if (r.spin > 0) r.spin -= dt;
      if (r.boostT > 0) r.boostT -= dt;
    });
    if (AUTO && raceState === "racing") {
      // demo driver: aim at a point up the spline, detour for crate rows,
      // drift when the road bends hard — proves the loop end to end
      let aimLat = Math.sin(player.total * 30) * 2.5;
      for (const pk of pickups) {
        if (pk.taken) continue;
        let dRow = pk.t - (((player.total % 1) + 1) % 1);
        if (dRow < 0) dRow += 1;
        if (dRow > 0.004 && dRow < 0.07) { aimLat = pk.lateral; break; }
      }
      const ahead = at(player.total + 0.022, aimLat);
      let want = Math.atan2(ahead.p.x - player.pos.x, ahead.p.z - player.pos.z);
      let diff = want - player.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      keys.ArrowUp = true;
      keys.ArrowLeft = diff > 0.06; keys.ArrowRight = diff < -0.06;
      keys.ShiftLeft = Math.abs(diff) > 0.42 && player.crates >= 5;
    }
    updatePlayer(dt);
    racers.slice(1).forEach((r) => updateRival(r, dt));
    updatePickupsAndHazards(dt, time);
    racers.forEach((r) => syncKart(r, dt));
    updateHud(dt);

    // chase camera with drift offset + boost FOV
    const fwd = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
    const side = new THREE.Vector3(Math.cos(player.heading), 0, -Math.sin(player.heading));
    const want = player.pos.clone().addScaledVector(fwd, -12.4)
      .addScaledVector(side, player.drifting ? -2.6 : 0)
      .add(new THREE.Vector3(0, 5.1, 0));
    camPos.lerp(want, Math.min(1, dt * 4.2));
    camera.position.copy(camPos);
    camera.lookAt(player.pos.clone().addScaledVector(fwd, 9).add(new THREE.Vector3(0, 2, 0)));
    const targetFov = player.boostT > 0 ? 64 : player.drifting ? 60 : 56;
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 3);
    camera.updateProjectionMatrix();
    }
  } else if (FRAME) {
    // keep pickups bobbing in place; pose itself never moves
    pickups.forEach((pk) => {
      if (!pk.taken) {
        pk.mesh.rotation.y = time * 1.6 + pk.t * 40;
        pk.mesh.position.y = pk.baseY + Math.sin(time * 2.4 + pk.t * 90) * 0.22;
      }
    });
  }
  renderer.render(scene, camera);
}
requestAnimationFrame(tick);
