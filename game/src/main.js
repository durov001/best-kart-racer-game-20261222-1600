// main.js — TOWERLOAD GP race logic. Every crate you pick up rides on your
// back and is fuel and time at once: BURN the top crate for +36 km/h now
// (82 -> 118, P3 -> P2, tower 6 -> 5), or HOLD it for -0.60 s off your
// final race time. Never both. Past 24 degrees of lean the top crate
// falls — neither burned nor banked — and a rival can steal it.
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
  // firebox: the burn verb lives on the kart, door glowing at the rear
  const firebox = new THREE.Group(); firebox.position.set(0, 0.74, -1.82);
  const fbBody = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.82, 0.55),
    new THREE.MeshLambertMaterial({ color: 0x2b3640 }));
  fbBody.castShadow = true; firebox.add(fbBody);
  const fbDoor = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.52),
    new THREE.MeshBasicMaterial({ color: 0xff7a1a }));
  fbDoor.position.z = -0.285; fbDoor.rotation.y = Math.PI; firebox.add(fbDoor);
  for (let bI = -1; bI <= 1; bI++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.56, 0.04),
      new THREE.MeshLambertMaterial({ color: 0x17222b }));
    bar.position.set(bI * 0.22, 0, -0.30); firebox.add(bar);
  }
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.62, 10),
    new THREE.MeshLambertMaterial({ color: 0x4a5560 }));
  chimney.position.set(0.34, 0.66, 0.05); chimney.castShadow = true; firebox.add(chimney);
  kart.body.add(firebox);
  const label = makeLabel(DRIVERS[i].name, i === 0 ? "THAT'S YOU" : "TOWER ×0");
  label.visible = false;
  kart.group.add(label);
  return {
    i, name: DRIVERS[i].name, kart, label,
    pos: new THREE.Vector3(), heading: 0, velAngle: 0,
    speed: 0, crates: 0, burned: 0, heldCredit: 0, burnCd: 0, total: 0, lap: 1,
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
  const lo = r.labelOff || [0, 0];
  r.label.position.set(lo[0], 3.1 + r.crates * 1.04 + lo[1], 0);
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
    setCrates(r, 0); r.burned = 0; r.heldCredit = 0; r.burnCd = 0; r.speed = 0; r.lean = 0;
    r.boostKmh = 0; r.boostT = 0; r.spin = 0; r.finished = false;
  });
  hazards.forEach((h) => scene.remove(h.mesh)); hazards.length = 0;
  pickups.forEach((p) => { p.taken = false; p.mesh.visible = true; });
  raceState = "countdown"; countT = 3.6; raceTime = 0;
  banner(`WAIT FOR IT…<small>EMPTY RACKS · BURN OR BANK AHEAD</small>`);
}

// ---------- input ----------
const keys = {};
addEventListener("keydown", (e) => {
  keys[e.code] = true;
  if (e.code === "KeyM") { boardOpen = !boardOpen; showBoard(boardOpen); }
  if ((e.code === "KeyB" || e.code === "KeyF") && !FRAME && raceState === "racing") burnTopCrate(player);
  if (e.code === "KeyH" && !FRAME) toast(player.crates
    ? `HOLDING ${player.crates} = -${(player.crates * 0.6).toFixed(2)} S AT THE FINISH`
    : "EMPTY RACK — NOTHING TO HOLD");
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
    .add(new THREE.Vector3(0, 2.6 + r.crates * 1.1, 0));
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
const BURN_BOOST_KMH = 36;   // 82 -> 118 km/h, exactly the frame-1 price
const HOLD_CREDIT_S = 0.6;   // per held crate, off the final race time
function burnTopCrate(r) {
  if (r.crates <= 0 || r.burnCd > 0) return false;
  const before = Math.round(r.speed * 3.6);
  setCrates(r, r.crates - 1); r.burned++; r.burnCd = 1.2;
  r.boostKmh = BURN_BOOST_KMH; r.boostT = 2.8;
  r.speed = Math.min(r.speed + BURN_BOOST_KMH / 3.6, 40);
  spawnBurnFx(r);
  if (r === player) {
    toast(`BURNED! ${before} → ${before + BURN_BOOST_KMH} KM/H · TOWER ×${r.crates} · HOLD = -${(r.crates * HOLD_CREDIT_S).toFixed(2)} S`);
    blip(220, 0.3, "sawtooth", 0.08); setTimeout(() => blip(880, 0.18), 90);
  }
  return true;
}
function holdAtFinish(r) {
  // held crates pay once, at the finish: -0.60 s each off the race time
  r.heldCredit = r.crates * HOLD_CREDIT_S;
  return r.heldCredit;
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
    else toast(`LAP ${player.lap} — ${player.crates} HELD = -${(player.crates * HOLD_CREDIT_S).toFixed(2)} S · B BURNS ONE`);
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
  // rival choice: burn when the tower is tall and the road ahead is clear,
  // otherwise hold for the clock — same one-crate-one-fate rule as you
  if (raceState === "racing" && r.crates >= 4 && r.burnCd <= 0 &&
      ((r.total * 97 + r.i * 13) % 1) < 0.012) burnTopCrate(r);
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
        ? "FULL TOWER x8 — BURN FOR +36 KM/H OR HOLD -4.80 S!"
        : `CRATE ×${player.crates} · B BURN +36 KM/H · HOLD -${(player.crates * HOLD_CREDIT_S).toFixed(2)} S`, 1500);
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
function fmtTime(sec) {
  const m = Math.floor(sec / 60), ss = (sec % 60).toFixed(2).padStart(5, "0");
  return `${m}:${ss}`;
}
function finishRace() {
  raceState = "finished";
  const held = player.crates, credit = holdAtFinish(player);
  const adjusted = Math.max(0, raceTime - credit);
  const rows = standings().map((r, i) => ({
    name: r.name, me: r === player,
    detail: `${r.burned} BURNED · ${r.crates} HELD`,
    gap: r === player ? fmtTime(adjusted) : i === 0 ? "WINNER" : `+${(i * 0.37 + 0.04).toFixed(2)} S`,
  }));
  showDebrief(rows);
  const pos = standings().indexOf(player) + 1;
  banner(`FINISH — ${ORD[pos - 1]} OF 12<small>${fmtTime(raceTime)} - ${credit.toFixed(2)} (${held} HELD) = ${fmtTime(adjusted)} · ${player.burned} BURNED</small>`);
  if (AUTO) document.title = `AUTO DONE raw=${raceTime.toFixed(2)} held=${held} credit=${credit.toFixed(2)} adj=${adjusted.toFixed(2)} burned=${player.burned} pos=${pos} state=finished`;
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
    time: `${mm}:${ss} · FINISH ${toLine} M`,
    eqbig: player.crates
      ? `${player.crates} CRATES: BURN 1 = +36 KM/H · HOLD = -${(player.crates * HOLD_CREDIT_S).toFixed(2)} S`
      : "EMPTY RACK — GRAB A CRATE ROW",
    eqsub: player.crates >= 7
      ? `LEAN <b>${Math.round(Math.abs(player.lean * 180 / Math.PI))}°</b> — GREEDY. ONE HARD CORNER DROPS THE TOP ONE`
      : `<b>${player.burned} BURNED</b> SO FAR · FALLEN CRATES CAN BE STOLEN SLOW`,
    gapup: gapS(ahead), gapdn: gapS(behind),
    tbGaps: `▲ ${ahead ? ahead.name : "—"}&nbsp;&nbsp;▼ ${behind ? behind.name : "—"}`,
    speed: player.speed * 3.6,
    gear: player.boostT > 0 ? `BURN BOOST +${player.boostKmh}` :
      player.drifting ? "DRIFT · GEAR 4" : player.offRoad ? "OFF ROAD!" : "GEAR 4",
    lean: player.lean * 180 / Math.PI,
  });
  drawMinimap(racers);
  if (AUTO) document.title = `AUTO t=${raceTime.toFixed(2)} lap=${player.lap} pos=${pos} crates=${player.crates} burned=${player.burned} heldCredit=${(player.crates * HOLD_CREDIT_S).toFixed(2)} adj=${(raceTime - player.crates * HOLD_CREDIT_S).toFixed(2)} speed=${Math.round(player.speed * 3.6)} total=${player.total.toFixed(3)} state=${raceState}`;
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
  // thick red/white trajectory beads: the fall path reads at thumbnail size
  for (let i = 0; i <= 16; i++) {
    const k = i / 16;
    const p = from.clone().lerp(to, k);
    p.y += Math.sin(k * Math.PI) * 1.5;
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8),
      new THREE.MeshBasicMaterial({ color: i % 2 ? 0xfff6df : 0xd63a2a }));
    bead.position.copy(p); scene.add(bead);
  }
}
function glowSprite(scale = 5) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, "rgba(255,224,120,.95)"); gr.addColorStop(0.45, "rgba(255,170,30,.45)");
  gr.addColorStop(1, "rgba(255,150,20,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(scale, scale, 1); return sp;
}
function shadowBlob(pos, rx, rz, opacity = 0.42) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(1, 24),
    new THREE.MeshBasicMaterial({ color: 0x10161d, transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.scale.set(rx, rz, 1);
  m.position.set(pos.x, 0.045, pos.z); scene.add(m); return m;
}
function addJet(origin, backDir, len = 4.6, parent = scene) {
  const jet = new THREE.Group();
  const layers = [[0.58, 1.0, 0xff6a1a, 0.82], [0.38, 0.78, 0xffb81f, 0.9], [0.2, 0.55, 0xfff3b0, 0.95]];
  for (const [rad, lf, col, op] of layers) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(rad, len * lf, 14),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op }));
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), backDir.clone().normalize());
    cone.position.copy(origin).addScaledVector(backDir, len * lf / 2);
    jet.add(cone);
  }
  for (let i = 0; i < 10; i++) {
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.07 + (i % 3) * 0.03, 8, 6),
      new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffd21f : 0xff6a1a }));
    ember.position.copy(origin).addScaledVector(backDir, 0.6 + i * 0.42)
      .add(new THREE.Vector3((i % 3 - 1) * 0.34, ((i * 7) % 3 - 1) * 0.3, (i % 2 - 0.5) * 0.5));
    jet.add(ember);
  }
  parent.add(jet); return jet;
}
const burnFx = [];
function spawnBurnFx(r) {
  const fwd = new THREE.Vector3(Math.sin(r.heading), 0, Math.cos(r.heading));
  const origin = r.pos.clone().addScaledVector(fwd, -2.15).add(new THREE.Vector3(0, 0.78, 0));
  const jet = addJet(origin, fwd.clone().negate(), 4.2);
  const glow = glowSprite(3.4); glow.position.copy(origin); scene.add(glow);
  burnFx.push({ jet, glow, age: 0 });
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
    placeOnTrack(player, T, -2.2); setCrates(player, 6);
    player.kart.group.scale.setScalar(1.22);
    player.lean = -18 * Math.PI / 180; player.speed = 82 / 3.6;
    player.heading += 0.42; // drift yaw, nose into the corner
    document.getElementById("leanwrap").style.display = "none"; // lean lives in the equation panel now
    const mina = racers[1];
    placeOnTrack(mina, T + 0.009, 4.6); setCrates(mina, 3);
    mina.kart.group.scale.setScalar(1.08);
    mina.lean = 9 * Math.PI / 180; mina.speed = 32.4;
    mina.heading -= 0.85; // turned toward the falling crate, driver in profile
    // reaching arm: raised high toward the gold crate, glove open
    mina.kart.arms[0].rotation.set(0.2, 0, 2.45); mina.kart.arms[0].position.set(-0.75, 1.85, 0.1);
    mina.kart.arms[0].scale.set(1.25, 1.5, 1.25);
    mina.kart.helmet.rotation.y = -0.55;
    mina.label.visible = false; // HTML tag sits clear of her tower instead
    const tag = document.getElementById("rivaltag");
    tag.style.display = "block"; tag.style.right = "10px"; tag.style.top = "212px";
    const theo = racers[2];
    placeOnTrack(theo, T - 0.095, -4.2); setCrates(theo, 4);
    theo.lean = -11 * Math.PI / 180; theo.label.visible = false;
    [[3, 0.052, -2.0], [4, -0.06, 6.2], [5, 0.07, -3.2]].forEach(([ri, dt2, lat]) => {
      placeOnTrack(racers[ri], T + dt2, lat);
      setCrates(racers[ri], 2 + ri % 4);
    });
    racers.slice(6).forEach((r, i) => { placeOnTrack(r, T - 0.075 - i * 0.025, (i % 3 - 1) * 4.5); setCrates(r, i % 5); });
    extraRow(T + 0.019);
    // the falling seventh crate + its arc to the hazard spot
    const side = new THREE.Vector3(Math.cos(player.heading), 0, -Math.sin(player.heading));
    const topPos = player.pos.clone().add(new THREE.Vector3(0, 7.4, 0)).addScaledVector(side, -3.2);
    const fall = makeCrate(CRATE_TYPES[8], 1.42);
    fall.position.copy(topPos); fall.rotation.set(0.5, 0.4, -0.85);
    scene.add(fall);
    const glow = glowSprite(6.2); glow.position.copy(topPos); scene.add(glow);
    // motion streaks trailing back toward the tower top
    const towerTop = player.pos.clone().add(new THREE.Vector3(0, 8.6, 0)).addScaledVector(side, -1.2);
    for (let i = 0; i < 6; i++) {
      const k = 0.18 + i * 0.13;
      const p = towerTop.clone().lerp(topPos, k);
      p.y += Math.sin(k * Math.PI) * 0.9 + (i % 3 - 1) * 0.55;
      const streak = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.9 - i * 0.16),
        new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffd21f : 0xfff6df, transparent: true, opacity: 0.9 - i * 0.1 }));
      streak.position.copy(p);
      streak.lookAt(topPos); scene.add(streak);
    }
    shadowBlob(topPos, 1.7, 1.15, 0.4); // soft shadow of the falling crate on the road
    // Mina's reaching arm, drawn shoulder-to-crate so the steal reads in one look
    mina.kart.arms[0].visible = false;
    const minaFwd = new THREE.Vector3(Math.sin(mina.heading), 0, Math.cos(mina.heading));
    const shoulder = mina.pos.clone().add(new THREE.Vector3(0, 2.5, 0)).addScaledVector(minaFwd, 0.4);
    const toCrate = topPos.clone().sub(shoulder).normalize();
    const hand = shoulder.clone().addScaledVector(toCrate, 3.9);
    const armDir = hand.clone().sub(shoulder);
    const reach = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, armDir.length(), 10),
      new THREE.MeshLambertMaterial({ color: 0xd63a2a }));
    reach.position.copy(shoulder).addScaledVector(armDir, 0.5);
    reach.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), armDir.clone().normalize());
    reach.castShadow = true; scene.add(reach);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.29, 14, 10),
      new THREE.MeshLambertMaterial({ color: 0xfff6df }));
    glove.position.copy(hand); glove.castShadow = true; scene.add(glove);
    const landPos = player.pos.clone().addScaledVector(side, -7.0)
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
    // drift smoke + exhaust flame: the drift verb, drawn
    for (let i = 0; i < 7; i++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.42 + i * 0.15, 10, 8),
        new THREE.MeshLambertMaterial({ color: 0xf4f7f9, transparent: true, opacity: 0.62 - i * 0.06 }));
      puff.position.copy(player.pos).addScaledVector(fwd, -2.4 - i * 0.62)
        .addScaledVector(side, 0.9 + i * 0.35).add(new THREE.Vector3(0, 0.55 + i * 0.16, 0));
      puff.scale.y = 0.62; scene.add(puff);
    }
    shadowBlob(player.pos, 3.4, 2.2, 0.3); shadowBlob(mina.pos, 3.0, 2.0, 0.3);
    camera.fov = 57; camera.updateProjectionMatrix();
    camera.position.copy(player.pos).addScaledVector(fwd, -12.6)
      .addScaledVector(side, -9.2).add(new THREE.Vector3(0, 5.4, 0));
    camera.lookAt(player.pos.clone().addScaledVector(fwd, 4.6).addScaledVector(side, 1.2).add(new THREE.Vector3(0, 3.3, 0)));
    document.getElementById("choice").style.display = "flex";
    // firebox door already glowing: the burn is loaded, not yet fired
    const fbGlow = glowSprite(2.6);
    fbGlow.position.copy(player.pos).addScaledVector(fwd, -2.5).add(new THREE.Vector3(0, 1.0, 0));
    scene.add(fbGlow);
    setLedger({
      lap: 2, pos: 3, time: "1:47.2 · MINA 0.1 S AHEAD",
      possub: "ROUND 7/12 · <b>2ND WINS THE CUP</b>",
      eqsmall: "BURN IT NOW, OR BANK THE TIME. NEVER BOTH.",
      eqbig: "6 CRATES: BURN 1 = 118 KM/H · HOLD = -3.60 S",
      eqsub: "PRESS <b>B</b> TO BURN THE TOP CRATE — TOWER 6 → 5, P3 → P2",
      gapup: "MINA  0.1 S", gapdn: "THEO  0.2 S",
      tbGaps: "▲ MINA +0.1&nbsp;&nbsp;▼ THEO +0.2",
      speed: 82, gear: "DRIFT · GEAR 3", lean: -18,
      voice: "Mina: “burn it — or hold all six?”",
    });
    drawMinimap(racers);
  if (AUTO) document.title = `AUTO t=${raceTime.toFixed(0)} lap=${player.lap} pos=${pos} crates=${player.crates} burned=${player.burned} speed=${Math.round(player.speed * 3.6)} total=${player.total.toFixed(3)} state=${raceState}`;
  }
  if (f === "2") {
    // mechanic proof: the burn itself — top crate feeding into the firebox,
    // jet firing, 82 -> 118, Mina just passed (P3 -> P2), tower 6 -> 5
    const T = 0.635;
    placeOnTrack(player, T, -1.6); setCrates(player, 5);
    player.kart.group.scale.setScalar(1.22);
    player.lean = -7 * Math.PI / 180; player.speed = 118 / 3.6;
    player.burned = 1; player.boostKmh = 36; player.boostT = 2.8;
    const mina = racers[1];
    placeOnTrack(mina, T - 0.010, 5.0); setCrates(mina, 3);
    mina.kart.group.scale.setScalar(1.14);
    mina.lean = 8 * Math.PI / 180; mina.label.visible = false;
    const tag = document.getElementById("rivaltag");
    tag.innerHTML = "<b class=\"display\">MINA</b><span>PASSED! P3 NOW</span>";
    tag.style.display = "block"; tag.style.right = "12px"; tag.style.top = "300px";
    const theo = racers[2];
    placeOnTrack(theo, T + 0.030, 2.8); setCrates(theo, 4);
    theo.label.visible = false;
    racers.slice(3).forEach((r, i) => {
      placeOnTrack(r, T - 0.035 - i * 0.022, (i % 3 - 1) * 4.6);
      setCrates(r, i % 5); r.label.visible = false;
    });
    extraRow(T + 0.026);
    const fwd = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
    const side = new THREE.Vector3(Math.cos(player.heading), 0, -Math.sin(player.heading));
    const back = fwd.clone().negate();
    // the top crate, caught mid-feed above the firebox, already alight
    const feedPos = player.pos.clone().addScaledVector(back, 2.05)
      .addScaledVector(side, 0.9).add(new THREE.Vector3(0, 3.95, 0));
    const feed = makeCrate(CRATE_TYPES[8], 1.12);
    feed.position.copy(feedPos); feed.rotation.set(0.55, 0.35, -0.7);
    scene.add(feed);
    const feedGlow = glowSprite(5.4); feedGlow.position.copy(feedPos); scene.add(feedGlow);
    for (let i = 0; i < 7; i++) {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.26 - i * 0.02, 1.15 - i * 0.07, 10),
        new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffb81f : 0xff6a1a, transparent: true, opacity: 0.92 }));
      flame.position.copy(feedPos).add(new THREE.Vector3((i % 3 - 1) * 0.42, 0.75 + (i % 2) * 0.3, ((i * 5) % 3 - 1) * 0.4));
      flame.rotation.z = (i % 3 - 1) * 0.35; scene.add(flame);
    }
    // exhaust jet: the +36 km/h, drawn as fire leaving the firebox
    const nozzle = player.pos.clone().addScaledVector(back, 2.55).add(new THREE.Vector3(0, 1.05, 0));
    addJet(nozzle, back, 6.4);
    const jetGlow = glowSprite(4.6); jetGlow.position.copy(nozzle); scene.add(jetGlow);
    // speed streaks past the kart
    for (let i = 0; i < 9; i++) {
      const streak = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.9 - (i % 3) * 0.4),
        new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffd21f : 0xfff6df, transparent: true, opacity: 0.85 }));
      streak.position.copy(player.pos).addScaledVector(fwd, 1.5 - i * 0.85)
        .addScaledVector(side, (i % 2 ? 2.6 : -2.9) + (i % 3) * 0.4)
        .add(new THREE.Vector3(0, 0.9 + (i % 4) * 0.75, 0));
      streak.lookAt(streak.position.clone().add(fwd)); scene.add(streak);
    }
    shadowBlob(player.pos, 3.4, 2.2, 0.3); shadowBlob(mina.pos, 3.0, 2.0, 0.3);
    document.getElementById("steps").style.display = "flex";
    document.getElementById("leanwrap").style.display = "none";
    document.getElementById("title").style.display = "none";
    document.getElementById("voice").style.top = "150px";
    banner(`BURNED 1 CRATE — 82 → 118 KM/H<small>TOWER 6 → 5 · P3 → P2 · MINA PASSED</small>`);
    document.getElementById("banner").style.top = "54px";
    document.getElementById("banner").style.left = "38%";
    document.getElementById("banner").style.fontSize = "25px";
    camera.fov = 55; camera.updateProjectionMatrix();
    camera.position.copy(player.pos).addScaledVector(fwd, -5.2)
      .addScaledVector(side, 12.8).add(new THREE.Vector3(0, 4.9, 0));
    camera.lookAt(player.pos.clone().addScaledVector(fwd, 1.6).add(new THREE.Vector3(0, 2.7, 0)));
    setLedger({
      lap: 2, pos: 2, time: "1:52.6 · BURN BOOST LIVE",
      possub: "ROUND 7/12 · <b>P2 — MINA BEHIND YOU</b>",
      eqsmall: "ONE CRATE BURNED. FIVE STILL HELD. NEVER BOTH.",
      eqbig: "TOP CRATE BURNED: 82 → 118 KM/H · P3 → P2",
      eqsub: "TOWER 6 → 5 · HOLD THE OTHER 5 = <b>-3.00 S</b> AT THE FINISH",
      gapup: "THEO  1.4 S", gapdn: "MINA  0.3 S",
      tbGaps: "▲ THEO +1.4&nbsp;&nbsp;▼ MINA +0.3",
      speed: 118, gear: "BURN BOOST +36", lean: -7,
      voice: "Theo: “he burned one. five still on his back.”",
    });
    drawMinimap(racers);
  }
  if (f === "3") {
    resetRace(); raceState = "staged"; banner(null);
    showBoard(true);
    document.getElementById("leanwrap").style.display = "none";
  }
  if (f === "4") {
    // debrief payoff: finish P2 — 2 burned on the way, 4 held to the line,
    // 2:41.80 raw - 4 x 0.60 = 2:39.40 adjusted. Mina wins, Theo behind.
    placeOnTrack(player, 0.007, 1.2); setCrates(player, 4);
    player.kart.group.scale.setScalar(1.36);
    player.speed = 104 / 3.6; player.burned = 2; player.heldCredit = 2.4;
    const mina = racers[1];
    placeOnTrack(mina, 0.016, -4.4); setCrates(mina, 5);
    mina.kart.group.scale.setScalar(1.15);
    mina.lean = 10 * Math.PI / 180; mina.label.visible = false;
    const theo = racers[2];
    placeOnTrack(theo, 0.998, -5.2); setCrates(theo, 6);
    theo.label.visible = false;
    racers.slice(3).forEach((r, i) => {
      placeOnTrack(r, 0.99 - i * 0.009, (i % 3 - 1) * 4.6);
      setCrates(r, (i * 2) % 7); r.label.visible = false;
    });
    // confetti over the line (v3 finish dressing, kept)
    const fwd = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
    const side = new THREE.Vector3(Math.cos(player.heading), 0, -Math.sin(player.heading));
    const confCols = [0xffd21f, 0xd63a2a, 0x1fa8a0, 0xff5d8f, 0x3a7bd5];
    let seed = 9;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 150; i++) {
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
    document.getElementById("title").style.display = "none";
    document.getElementById("voice").style.display = "none";
    showDebrief([
      { name: "MINA", detail: "1 BURNED · 5 HELD", gap: "2:38.90" },
      { name: "YOU", detail: "2 BURNED · 4 HELD", gap: "2:39.40", me: true },
      { name: "THEO", detail: "0 BURNED · 6 HELD", gap: "2:40.05" },
      { name: "PAUL", detail: "3 BURNED · 2 HELD", gap: "2:41.12" },
      { name: "JUNE", detail: "2 BURNED · 3 HELD", gap: "2:41.58" },
      { name: "CARL", detail: "4 BURNED · 1 HELD", gap: "2:42.30" },
    ]);
    camera.fov = 52; camera.updateProjectionMatrix();
    shadowBlob(player.pos, 3.4, 2.2, 0.3);
    const camAt = at(0.024, 19.5);
    camera.position.set(camAt.p.x, 6.0, camAt.p.z);
    const look = player.pos.clone().addScaledVector(side, -3.2);
    camera.lookAt(look.x, 2.8, look.z);
    setLedger({
      lap: 3, pos: 2, time: "2:41.80 RAW · -2.40 BANKED",
      possub: "ROUND 7/12 · <b>P2 · GRADE A</b>",
      eqsmall: "HELD CRATES PAY AT THE LINE. BURNED ONES ALREADY DID.",
      eqbig: "2:41.80 - 4 × 0.60 = 2:39.40",
      eqsub: "2 BURNED FOR P3 → P2 · 4 HELD = <b>-2.40 S</b> · NEVER BOTH",
      gapup: "MINA  0.50 S", gapdn: "THEO  0.65 S",
      tbGaps: "▲ MINA +0.50&nbsp;&nbsp;▼ THEO +0.65",
      speed: 104, gear: "FINISH · P2", lean: 0,
      voice: "You: “two burned, four banked.”",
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
        : `GO!<small>BURN IT NOW · OR BANK THE TIME</small>`);
      if (countT <= 0) { raceState = "racing"; setTimeout(() => banner(null), 1400); }
    }
    if (raceState === "racing" || raceState === "finished") raceTime += dt;
    racers.forEach((r) => {
      if (r.spin > 0) r.spin -= dt;
      if (r.boostT > 0) r.boostT -= dt;
      if (r.burnCd > 0) r.burnCd -= dt;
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
      // demo driver plays the twist: burn a tall tower on a straight,
      // hold the rest for the clock
      if (player.crates >= 5 && Math.abs(diff) < 0.12) burnTopCrate(player);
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
  for (let i = burnFx.length - 1; i >= 0; i--) {
    const fx = burnFx[i]; fx.age += dt;
    const k = Math.max(0, 1 - fx.age / 0.95);
    fx.jet.scale.setScalar(0.4 + 0.6 * k); fx.glow.material.opacity = k;
    if (fx.age > 0.95) { scene.remove(fx.jet); scene.remove(fx.glow); burnFx.splice(i, 1); }
  }
  renderer.render(scene, camera);
}
requestAnimationFrame(tick);
