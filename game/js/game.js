// Lantern of the Sunken Vaults — game state, input, and the main loop.
// Keyboard (WASD/arrows, Shift dash, C chalk, H compass) and mouse
// (click a corridor to walk there, click every button) both play fully.

import { generateVault, findPath, neighboursOf, DIRS } from "./maze.js";
import { drawScene, cellGeometry, VIEW } from "./render.js";
import { LanternAudio } from "./audio.js";
import { clamp } from "./rng.js";

const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");
const audio = new LanternAudio();
const params = new URLSearchParams(window.location.search);

const KEY_DIRS = {
  ArrowUp: DIRS[0], KeyW: DIRS[0],
  ArrowRight: DIRS[1], KeyD: DIRS[1],
  ArrowDown: DIRS[2], KeyS: DIRS[2],
  ArrowLeft: DIRS[3], KeyA: DIRS[3],
};

const state = {
  mode: "start",
  level: 1,
  seedText: params.get("seed") || "sunken-vaults",
  vault: null,
  player: { x: 0, y: 0, px: 0, py: 0, facing: 1, moving: false },
  explored: new Set(),
  trail: new Set(),
  chalk: new Set(),
  wraiths: [],
  particles: [],
  floaters: [],
  buttons: [],
  hoverId: null,
  time: 0,
  steps: 0,
  score: 0,
  shardsGot: 0,
  hasKey: false,
  oil: 100,
  oilMax: 100,
  levelBonus: 0,
  message: "",
  messageUntil: 0,
  hintPath: null,
  hintUntil: 0,
  shakeUntil: 0,
  flashUntil: 0,
  muted: false,
  now: 0,
  frozen: false,
};

let moveQueue = [];
let heldDir = null;
let dashHeld = false;
let bumpCooldownUntil = 0;
let wraithTimer = 0;
let invulnerableUntil = 0;
let lastFrame = performance.now();

function say(message, seconds) {
  state.message = message;
  state.messageUntil = state.now + (seconds || 3.2) * 1000;
}

function revealAround(x, y, radius) {
  const vault = state.vault;
  for (let cy = y - radius; cy <= y + radius; cy++) {
    for (let cx = x - radius; cx <= x + radius; cx++) {
      if (cx < 0 || cy < 0 || cx >= vault.cols || cy >= vault.rows) continue;
      if (Math.hypot(cx - x, cy - y) <= radius + 0.35) {
        state.explored.add(cy * vault.cols + cx);
      }
    }
  }
}

function burst(x, y, color, count) {
  for (let i = 0; i < (count || 14); i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.6 + Math.random() * 1.8;
    state.particles.push({
      x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.7,
      life: 1, decay: 1.4 + Math.random(), color,
    });
  }
}

function floater(x, y, label, color) {
  state.floaters.push({ x, y, label, color: color || "#ffd97a", life: 1 });
}

function startVault(level, keepScore) {
  state.level = clamp(level, 1, 8);
  state.vault = generateVault(state.level, state.seedText);
  const vault = state.vault;
  state.player = { x: vault.start.x, y: vault.start.y, px: vault.start.x, py: vault.start.y, facing: 1, moving: false };
  state.explored = new Set();
  state.trail = new Set([vault.start.y * vault.cols + vault.start.x]);
  state.chalk = new Set();
  state.particles = [];
  state.floaters = [];
  state.time = 0;
  state.steps = 0;
  state.shardsGot = 0;
  state.hasKey = false;
  state.levelBonus = 0;
  state.oilMax = vault.spec.oilSeconds;
  state.oil = vault.spec.oilSeconds;
  if (!keepScore) state.score = 0;
  state.hintPath = null;
  moveQueue = [];
  heldDir = null;
  wraithTimer = 0;
  invulnerableUntil = 0;
  state.wraiths = vault.wraithSpawns.map((cell, i) => ({
    x: cell.x, y: cell.y, px: cell.x, py: cell.y, phase: i * 1.7,
  }));
  revealAround(state.player.x, state.player.y, 2);
  state.mode = "playing";
  say(vault.key ? "The way out is locked. Find the bronze key." : "Follow the golden light to the way out.", 4);
  layoutButtons();
}

function layoutButtons() {
  const b = [];
  if (state.mode === "start") {
    b.push({ id: "begin", label: "Begin Vault 1", sub: "the Drowned Antechamber", x: 465, y: 492, w: 350, h: 58, primary: true, big: true });
    b.push({ id: "begin3", label: "Start at Vault 3", sub: "locked exit, wraiths, less oil", x: 465, y: 560, w: 350, h: 44 });
  } else if (state.mode === "won") {
    b.push({
      id: state.level >= 8 ? "again" : "next",
      label: state.level >= 8 ? "Play again from Vault 1" : "Descend to Vault " + (state.level + 1),
      sub: state.level >= 8 ? "a new seed, a new drowning" : "bigger maze, thinner oil",
      x: 455, y: 478, w: 370, h: 56, primary: true, big: true,
    });
    b.push({ id: "replay", label: "Replay this vault", x: 455, y: 544, w: 178, h: 42 });
    b.push({ id: "menu", label: "Menu", x: 647, y: 544, w: 178, h: 42 });
  } else if (state.mode === "lost") {
    b.push({ id: "retry", label: "Relight and retry Vault " + state.level, x: 445, y: 478, w: 390, h: 56, primary: true, big: true });
    b.push({ id: "menu", label: "Menu", x: 545, y: 544, w: 190, h: 42 });
  } else if (state.mode === "paused") {
    b.push({ id: "resume", label: "Resume", x: 505, y: 478, w: 270, h: 54, primary: true, big: true });
    b.push({ id: "restart", label: "Restart vault", x: 445, y: 542, w: 190, h: 42 });
    b.push({ id: "menu", label: "Menu", x: 645, y: 542, w: 190, h: 42 });
  } else if (state.mode === "playing") {
    const labels = [
      ["compass", "Compass hint", "H · -150 pts"],
      ["chalk", "Chalk mark", "C"],
      ["restart", "Restart", "R"],
      ["pause", "Pause", "P"],
      ["sound", state.muted ? "Sound off" : "Sound on", "M"],
    ];
    labels.forEach(([id, label, sub], i) => {
      b.push({ id, label, sub, x: 26 + i * 178, y: 656, w: 166, h: 46 });
    });
  }
  state.buttons = b;
}

function tryStep(dir) {
  const vault = state.vault;
  const nx = state.player.x + dir.dx;
  const ny = state.player.y + dir.dy;
  const wall = vault.walls[state.player.y * vault.cols + state.player.x] & dir.bit;
  if (wall || nx < 0 || ny < 0 || nx >= vault.cols || ny >= vault.rows) {
    if (state.now > bumpCooldownUntil) {
      bumpCooldownUntil = state.now + 260;
      state.shakeUntil = state.now + 160;
      audio.bump();
      say("Solid stone. The lantern finds no seam there.", 1.6);
    }
    return false;
  }
  moveQueue = [{ x: nx, y: ny }];
  if (dir.dx !== 0) state.player.facing = dir.dx;
  return true;
}

function arriveAtCell() {
  const vault = state.vault;
  const { x, y } = state.player;
  state.steps++;
  state.trail.add(y * vault.cols + x);
  revealAround(x, y, 2);
  audio.step();
  for (const shard of vault.shards) {
    if (!shard.taken && shard.x === x && shard.y === y) {
      shard.taken = true;
      state.shardsGot++;
      state.score += 250;
      burst(x, y, "#ffd97a", 18);
      floater(x, y, "+250 sun-shard");
      audio.shard();
      say("Sun-shard gathered (" + state.shardsGot + " of " + vault.shards.length + ").", 2.4);
    }
  }
  for (const oil of vault.oils) {
    if (!oil.taken && oil.x === x && oil.y === y) {
      oil.taken = true;
      state.oil = Math.min(state.oilMax, state.oil + 30);
      burst(x, y, "#57d9c5", 14);
      floater(x, y, "+30s oil", "#57d9c5");
      audio.oil();
      say("Oil flask: the flame stands taller.", 2.4);
    }
  }
  if (vault.key && !state.hasKey && vault.key.x === x && vault.key.y === y) {
    state.hasKey = true;
    state.score += 150;
    burst(x, y, "#e0a458", 20);
    floater(x, y, "BRONZE KEY +150", "#f0c98a");
    audio.key();
    say("Bronze key in hand. The golden way out will open now.", 3.6);
  }
  if (x === vault.exit.x && y === vault.exit.y) {
    if (vault.key && !state.hasKey) {
      audio.locked();
      state.shakeUntil = state.now + 300;
      say("Locked fast. Somewhere in the dark, a bronze key waits.", 3.4);
    } else {
      winVault();
    }
  }
}

function winVault() {
  state.levelBonus = Math.max(100,
    500 + Math.round(state.oil) * 5 + state.shardsGot * 100 - Math.round(state.time) * 2);
  state.score += state.levelBonus;
  state.mode = "won";
  moveQueue = [];
  burst(state.player.x, state.player.y, "#ffd97a", 42);
  burst(state.player.x, state.player.y, "#57d9c5", 26);
  audio.win();
  layoutButtons();
}

function loseVault() {
  state.oil = 0;
  state.mode = "lost";
  moveQueue = [];
  audio.lose();
  layoutButtons();
}

function compassHint() {
  if (state.mode !== "playing") return;
  const vault = state.vault;
  const target = vault.key && !state.hasKey ? vault.key : vault.exit;
  const path = findPath(vault, state.player, target);
  if (!path) return;
  state.score = Math.max(0, state.score - 150);
  state.hintPath = path;
  state.hintUntil = state.now + 4200;
  audio.compass();
  say(target === vault.key
    ? "The compass needle trembles toward the bronze key. (-150)"
    : "The compass needle leans toward the way out. (-150)", 3.4);
}

function toggleChalk() {
  if (state.mode !== "playing") return;
  const idx = state.player.y * state.vault.cols + state.player.x;
  if (state.chalk.has(idx)) state.chalk.delete(idx);
  else state.chalk.add(idx);
  audio.chalk();
  say(state.chalk.has(idx) ? "Chalk cross marked. Dead ends fear you now." : "Chalk wiped away.", 1.8);
}

function moveWraiths(dt) {
  wraithTimer -= dt;
  for (const wraith of state.wraiths) {
    wraith.px += (wraith.x - wraith.px) * Math.min(1, dt * 7);
    wraith.py += (wraith.y - wraith.py) * Math.min(1, dt * 7);
  }
  if (wraithTimer > 0) return;
  wraithTimer = Math.max(0.34, 0.62 - state.level * 0.035);
  for (const wraith of state.wraiths) {
    const options = neighboursOf(state.vault, wraith.x, wraith.y);
    if (!options.length) continue;
    const distToPlayer = Math.abs(wraith.x - state.player.x) + Math.abs(wraith.y - state.player.y);
    let choice;
    if (distToPlayer <= 9) {
      // Hunt along real corridors, but imperfectly: wraiths can be shaken off.
      const path = findPath(state.vault, wraith, state.player);
      choice = path && path.length > 1 && Math.random() < 0.82
        ? path[1]
        : options[Math.floor(Math.random() * options.length)];
    } else {
      choice = options[Math.floor(Math.random() * options.length)];
    }
    wraith.x = choice.x;
    wraith.y = choice.y;
    if (wraith.x === state.player.x && wraith.y === state.player.y && state.now > invulnerableUntil) {
      invulnerableUntil = state.now + 2500;
      state.oil = Math.max(0, state.oil - 12);
      state.flashUntil = state.now + 350;
      state.shakeUntil = state.now + 420;
      audio.wraith();
      burst(state.player.x, state.player.y, "#c4b5fd", 24);
      floater(state.player.x, state.player.y, "-12s oil!", "#c4b5fd");
      const start = state.vault.start;
      state.player.x = start.x; state.player.y = start.y;
      state.player.px = start.x; state.player.py = start.y;
      moveQueue = [];
      revealAround(start.x, start.y, 2);
      say("A wraith's touch! Thrown back to the entrance, oil spilled.", 3.6);
      if (state.oil <= 0) loseVault();
    }
  }
}

function update(dt) {
  if (state.mode !== "playing" || state.frozen) {
    updateParticles(dt);
    return;
  }
  state.time += dt;
  state.oil -= dt;
  if (state.oil <= 0) { loseVault(); return; }
  if (state.oil < 20 && Math.floor(state.oil) !== Math.floor(state.oil + dt)) {
    say("The flame gutters — find oil or the way out, quickly!", 2.2);
  }
  // Smooth cell-to-cell movement; held keys chain steps without a stutter.
  const speed = dashHeld ? 11.5 : 7.2;
  if (!moveQueue.length && heldDir) tryStep(heldDir);
  state.player.moving = moveQueue.length > 0;
  if (moveQueue.length) {
    const target = moveQueue[0];
    const dx = target.x - state.player.px;
    const dy = target.y - state.player.py;
    const dist = Math.hypot(dx, dy);
    const step = speed * dt;
    if (dist <= step) {
      state.player.px = target.x;
      state.player.py = target.y;
      state.player.x = target.x;
      state.player.y = target.y;
      moveQueue.shift();
      arriveAtCell();
      if (state.mode === "playing" && !moveQueue.length && heldDir) tryStep(heldDir);
    } else {
      state.player.px += (dx / dist) * step;
      state.player.py += (dy / dist) * step;
      if (Math.abs(dx) > 0.01) state.player.facing = Math.sign(dx);
    }
  }
  moveWraiths(dt);
  updateParticles(dt);
}

function updateParticles(dt) {
  for (const p of state.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 1.6 * dt;
    p.life -= p.decay * dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const f of state.floaters) f.life -= dt * 0.75;
  state.floaters = state.floaters.filter((f) => f.life > 0);
}

function activateButton(id) {
  audio.ensureStarted();
  audio.click();
  if (id === "begin") startVault(1, false);
  else if (id === "begin3") startVault(3, false);
  else if (id === "next") startVault(state.level + 1, true);
  else if (id === "again") { state.seedText = "vault-" + Math.floor(Math.random() * 99999); startVault(1, false); }
  else if (id === "replay" || id === "retry" || id === "restart") startVault(state.level, state.mode === "won");
  else if (id === "menu") { state.mode = "start"; startVaultPreview(); layoutButtons(); }
  else if (id === "resume") { state.mode = "playing"; layoutButtons(); }
  else if (id === "pause") { state.mode = "paused"; layoutButtons(); }
  else if (id === "compass") compassHint();
  else if (id === "chalk") toggleChalk();
  else if (id === "sound") { state.muted = audio.toggleMute(); layoutButtons(); }
}

function startVaultPreview() {
  // Behind the title, a real vault glows so the menu already shows the game.
  const level = state.level;
  startVault(Math.max(1, level), false);
  state.mode = "start";
  walkDemoPath(0.42, false);
  layoutButtons();
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (1280 / rect.width),
    y: (event.clientY - rect.top) * (720 / rect.height),
  };
}

canvas.addEventListener("pointermove", (event) => {
  const point = canvasPoint(event);
  const hit = state.buttons.find((b) => point.x >= b.x && point.x <= b.x + b.w && point.y >= b.y && point.y <= b.y + b.h);
  state.hoverId = hit ? hit.id : null;
  canvas.style.cursor = hit || state.mode === "playing" ? "pointer" : "default";
});

canvas.addEventListener("pointerdown", (event) => {
  audio.ensureStarted();
  const point = canvasPoint(event);
  const hit = state.buttons.find((b) => point.x >= b.x && point.x <= b.x + b.w && point.y >= b.y && point.y <= b.y + b.h);
  if (hit) { activateButton(hit.id); return; }
  if (state.mode !== "playing") return;
  // Click-to-walk: pathfind through corridors the map already knows.
  const geo = cellGeometry(state.vault);
  const cx = Math.floor((point.x - geo.ox) / geo.size);
  const cy = Math.floor((point.y - geo.oy) / geo.size);
  if (cx < 0 || cy < 0 || cx >= state.vault.cols || cy >= state.vault.rows) return;
  if (!state.explored.has(cy * state.vault.cols + cx)) {
    say("That corridor is still dark. Explore toward it first.", 2.4);
    return;
  }
  const path = findPath(state.vault, state.player, { x: cx, y: cy },
    (x, y) => state.explored.has(y * state.vault.cols + x));
  if (path && path.length > 1) {
    moveQueue = path.slice(1);
    say("Walking the mapped corridors…", 1.6);
  }
});

window.addEventListener("keydown", (event) => {
  audio.ensureStarted();
  if (KEY_DIRS[event.code]) {
    event.preventDefault();
    heldDir = KEY_DIRS[event.code];
    if (state.mode === "playing" && !moveQueue.length) tryStep(heldDir);
    return;
  }
  if (event.code === "ShiftLeft" || event.code === "ShiftRight") dashHeld = true;
  else if (event.code === "KeyC") toggleChalk();
  else if (event.code === "KeyH") compassHint();
  else if (event.code === "KeyM") { state.muted = audio.toggleMute(); layoutButtons(); }
  else if (event.code === "KeyR" && state.mode === "playing") startVault(state.level, false);
  else if (event.code === "KeyP" || event.code === "Escape") {
    if (state.mode === "playing") { state.mode = "paused"; layoutButtons(); }
    else if (state.mode === "paused") { state.mode = "playing"; layoutButtons(); }
  } else if (event.code === "Enter" || event.code === "Space") {
    event.preventDefault();
    const primary = state.buttons.find((b) => b.primary);
    if (primary) activateButton(primary.id);
  }
});

window.addEventListener("keyup", (event) => {
  if (KEY_DIRS[event.code] && heldDir === KEY_DIRS[event.code]) heldDir = null;
  if (event.code === "ShiftLeft" || event.code === "ShiftRight") dashHeld = false;
});

// --- Deterministic demo states for screenshots (?shot=play|deep|win|start) ---
function walkDemoPath(fraction, collectKeyFirst) {
  const vault = state.vault;
  let route;
  let keyIndex = -1;
  if (vault.key && collectKeyFirst) {
    const toKey = findPath(vault, vault.start, vault.key);
    const toExit = findPath(vault, vault.key, vault.exit);
    keyIndex = toKey.length - 1;
    route = toKey.concat(toExit.slice(1));
  } else if (vault.key) {
    route = findPath(vault, vault.start, vault.key);
  } else {
    route = vault.solution;
  }
  let upto = Math.max(1, Math.min(route.length - 1, Math.floor((route.length - 1) * fraction)));
  if (keyIndex >= 0 && fraction < 1) {
    // A "deep" demo must actually hold the key before running for the exit.
    upto = Math.max(upto, keyIndex + Math.floor((route.length - 1 - keyIndex) * 0.55));
  }
  for (let i = 0; i <= upto; i++) {
    const cell = route[i];
    state.trail.add(cell.y * vault.cols + cell.x);
    revealAround(cell.x, cell.y, 2);
    for (const shard of vault.shards) {
      // The demo keeper detours one cell for a shard beside the route.
      const beside = Math.abs(shard.x - cell.x) + Math.abs(shard.y - cell.y) <= 1;
      if (!shard.taken && beside && state.shardsGot < 3) {
        shard.taken = true;
        state.shardsGot++;
        state.score += 250;
      }
    }
    if (vault.key && cell.x === vault.key.x && cell.y === vault.key.y) {
      state.hasKey = true;
      state.score += 150;
    }
  }
  const end = route[upto];
  state.player.x = end.x; state.player.y = end.y;
  state.player.px = end.x; state.player.py = end.y;
  state.player.facing = 1;
  state.steps = upto;
  state.time = upto * 0.92 + 6;
  state.oil = Math.max(18, state.oilMax - state.time * 0.85);
  // A couple of chalk crosses at junctions already passed.
  [0.3, 0.62].forEach((f) => {
    const cell = route[Math.floor(upto * f)];
    if (cell) state.chalk.add(cell.y * vault.cols + cell.x);
  });
  return route;
}

function setupDemo(shot) {
  state.frozen = true;
  state.now = 14000;
  if (shot === "start") {
    startVault(2, false);
    state.mode = "start";
    walkDemoPath(0.5, false);
    layoutButtons();
  } else if (shot === "play") {
    startVault(2, false);
    const route = walkDemoPath(0.46, false);
    state.hintPath = route.slice(state.steps);
    state.hintUntil = state.now + 60000;
    say("The compass needle trembles toward the bronze key. (-150)", 60);
    layoutButtons();
  } else if (shot === "deep") {
    startVault(4, false);
    state.score = 1150;
    const route = walkDemoPath(0.68, true);
    state.hintPath = route.slice(state.steps, state.steps + 14);
    state.hintUntil = state.now + 60000;
    // Park a wraith in a lit corridor near the keeper for the screenshot.
    if (state.wraiths.length) {
      const near = route[Math.max(0, state.steps - 5)];
      state.wraiths[0].x = near.x; state.wraiths[0].y = near.y;
      state.wraiths[0].px = near.x; state.wraiths[0].py = near.y;
      revealAround(near.x, near.y, 2);
    }
    say("Bronze key held — now run for the golden way out!", 60);
    layoutButtons();
  } else if (shot === "win") {
    startVault(3, false);
    state.score = 900;
    walkDemoPath(1, true);
    state.player.x = state.vault.exit.x;
    state.player.y = state.vault.exit.y;
    state.player.px = state.vault.exit.x;
    state.player.py = state.vault.exit.y;
    revealAround(state.vault.exit.x, state.vault.exit.y, 3);
    winVault();
  }
}

function frame(timestamp) {
  const dt = Math.min(0.05, (timestamp - lastFrame) / 1000);
  lastFrame = timestamp;
  if (!state.frozen) state.now = timestamp;
  update(dt);
  drawScene(ctx, state);
  requestAnimationFrame(frame);
}

const shot = params.get("shot");
if (shot) {
  setupDemo(shot);
} else {
  startVaultPreview();
}
document.getElementById("fallback").remove();
requestAnimationFrame(frame);
