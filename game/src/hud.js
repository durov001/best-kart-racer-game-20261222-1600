// hud.js — the cream ledger: top strip, yellow equation panel, shaped
// minimap, lean meter, cup atlas board and photo-finish debrief. One
// language everywhere: thick outline, hard shadow, exact numbers.
import { samples } from "./track.js";
import { CRATE_TYPES } from "./kart.js";

const $ = (id) => document.getElementById(id);
export const ORD = ["1ST", "2ND", "3RD", "4TH", "5TH", "6TH", "7TH", "8TH", "9TH", "10TH", "11TH", "12TH"];

export function setLedger(o) {
  if (o.lap) { $("tb-lap").textContent = `LAP ${o.lap}/3`; $("lapbig").textContent = ` LAP ${o.lap}/3`; }
  if (o.pos) { $("tb-pos").textContent = `P${o.pos}`; $("posbig").textContent = ORD[o.pos - 1]; }
  if (o.time) $("tb-time").textContent = o.time;
  if (o.possub) $("possub").innerHTML = o.possub;
  if (o.eqsmall) $("eqsmall").textContent = o.eqsmall;
  if (o.eqbig) $("eqbig").textContent = o.eqbig;
  if (o.eqsub) $("eqsub").innerHTML = o.eqsub;
  if (o.gapup) $("gapup").textContent = o.gapup;
  if (o.gapdn) $("gapdn").textContent = o.gapdn;
  if (o.tbGaps) $("tb-gaps").innerHTML = o.tbGaps;
  if (o.speed != null) $("speed").textContent = Math.round(o.speed);
  if (o.gear) $("gear").textContent = o.gear;
  if (o.voice) $("voice").textContent = o.voice;
  if (o.lean != null) {
    $("leanval").textContent = `${Math.round(Math.abs(o.lean))}°`;
    const pct = 50 + Math.max(-1, Math.min(1, o.lean / 30)) * 48;
    $("leanmark").style.left = `calc(${pct}% - 2px)`;
    $("leannote").textContent = Math.abs(o.lean) > 20
      ? "TOP CRATE IS GOING — STRAIGHTEN UP!"
      : "past 24° the top crate falls";
    $("leannote").style.color = Math.abs(o.lean) > 20 ? "#d63a2a" : "";
    const el = $("eqleanmark"), lab = $("eqleanlab");
    if (el) el.style.left = `calc(${Math.min(100, Math.abs(o.lean) / 30 * 100)}% - 2px)`;
    if (lab) lab.textContent = `TOWER LEAN ${Math.round(Math.abs(o.lean))}°`;
  }
}

let toastTimer = 0;
export function toast(text, ms = 2200) {
  const el = $("toast");
  el.textContent = text; el.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.display = "none"; }, ms);
}
export function banner(html) {
  const el = $("banner");
  if (!html) { el.style.display = "none"; return; }
  el.innerHTML = html; el.style.display = "block";
}

// Shaped minimap: the real spline, drawn thick, named THE STACK.
let mapDots = [];
export function buildMinimap() {
  const svg = $("mapsvg");
  const xs = samples.map((s) => s.p.x), zs = samples.map((s) => s.p.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const px = (x) => 8 + (x - minX) / (maxX - minX) * 102;
  const pz = (z) => 6 + (z - minZ) / (maxZ - minZ) * 80;
  let d = "";
  samples.forEach((s, i) => { if (i % 6 === 0) d += `${i === 0 ? "M" : "L"}${px(s.p.x).toFixed(1)},${pz(s.p.z).toFixed(1)}`; });
  d += "Z";
  const s0 = samples[0].p;
  svg.innerHTML =
    `<path d="${d}" fill="none" stroke="#17222b" stroke-width="7" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="none" stroke="#fff6df" stroke-width="3" stroke-linejoin="round"/>` +
    `<rect x="${px(s0.x) - 4}" y="${pz(s0.z) - 4}" width="8" height="8" fill="#17222b"/>` +
    `<g id="mapdots"></g>`;
  mapDots = { px, pz };
}
export function drawMinimap(karts) {
  const g = document.getElementById("mapdots");
  if (!g || !mapDots.px) return;
  g.innerHTML = karts.map((k, i) =>
    `<circle cx="${mapDots.px(k.pos.x).toFixed(1)}" cy="${mapDots.pz(k.pos.z).toFixed(1)}" r="${i === 0 ? 4.4 : 2.6}" fill="${i === 0 ? "#d63a2a" : "#3a7bd5"}" stroke="#17222b" stroke-width="1.2"/>`
  ).join("");
}

// ---- frame 3: cup atlas ----
const TRACKS = [
  ["CRATEYARD COVE", "THE STACK", "★★★"], ["FORKLIFT FLATS", "THE FORK", "★★☆"],
  ["BARREL BAY", "THE BARREL", "★★★"], ["GANTRY GORGE", "THE HOOK", "★☆☆"],
  ["PALLET PEAKS", "THE PALLET", "★★☆"], ["DOCKYARD DASH", "THE ANCHOR", "★★★"],
  ["CONTAINER CANYON", "THE CANYON", "★★☆"], ["LIGHTHOUSE LOOP", "THE LAMP", "★★★"],
  ["TROLLEY TERRACE", "THE TROLLEY", "★☆☆"], ["WAREHOUSE WIGGLE", "THE WIGGLE", "★★☆"],
  ["CRANE CROSSING", "THE CRANE", "★★★"], ["MIDNIGHT DEPOT", "THE MOON", "★★★"],
];
function miniShape(seed) {
  // small named-shape loop per track card, deterministic per seed
  let d = "";
  const n = 26;
  for (let i = 0; i <= n; i++) {
    const a = i / n * Math.PI * 2;
    const r = 15 + Math.sin(a * (2 + seed % 3) + seed) * 5 + Math.cos(a * 3 + seed * 2) * 3;
    const x = 30 + Math.cos(a) * r * 1.35, y = 24 + Math.sin(a) * r * 0.82;
    d += `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }
  return `<svg width="60" height="48" viewBox="0 0 60 48"><path d="${d}Z" fill="none" stroke="#17222b" stroke-width="5" stroke-linejoin="round"/><path d="${d}Z" fill="none" stroke="#ffd21f" stroke-width="2" stroke-linejoin="round"/></svg>`;
}
export function buildBoard() {
  const cardCols = ["#ffe9a8", "#d8f3ee", "#ffe3e3", "#e3ecff", "#f3e3ff", "#e6f7df"];
  $("tracks").innerHTML = TRACKS.map(([name, shape, medal], i) =>
    `<div class="trackcard${i === 0 ? " sel" : ""}" style="background:${i === 0 ? "#ffd21f" : cardCols[i % 6]}"><span class="medal">${medal}</span>${miniShape(i + 1)}<b>${name}</b><small>${shape} · 3 LAPS · ${7 + i} CORNERS</small></div>`
  ).join("");
  $("cratechips").innerHTML = CRATE_TYPES.map((c) =>
    `<span class="cratechip" style="background:${c.face};color:${c.ink}">${c.name} ${c.glyph}</span>`).join("");
  const cups = [["STACK CUP", "12 PTS TO WIN"], ["HARBOR CUP", "OPEN"],
    ["CRANE CUP", "2 MEDALS LEFT"], ["MIDNIGHT CUP", "LOCKED ★"], ["GOLDEN TOWER", "HOLD ×8 = -4.80 S"]];
  $("cuplist").innerHTML = cups.map(([a, b]) =>
    `<div class="cuprow"><span>${a}</span><b>${b}</b></div>`).join("");
}
export function showBoard(on) {
  $("board").style.display = on ? "block" : "none";
}

// ---- frame 4: debrief ----
export function showDebrief(rows) {
  $("debrief").style.display = "block";
  $("dtable").innerHTML = rows.map((r, i) =>
    `<tr${r.me ? ' class="me"' : ""}><td><span class="pos display p${i + 1}">${ORD[i]}</span></td>` +
    `<td class="nm">${r.name}</td><td class="r dt">${r.detail}</td>` +
    `<td class="r tm">${r.gap}</td></tr>`).join("");
}
