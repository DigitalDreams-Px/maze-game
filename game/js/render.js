// Canvas rendering for Lantern of the Sunken Vaults: the lantern-lit maze,
// the filling minimap, the timed-and-counted HUD, and every overlay screen.

import { clamp, formatTenths, formatClock } from "./rng.js";

export const VIEW = { x: 26, y: 92, w: 884, h: 556 };
export const PANEL = { x: 930, y: 92, w: 324, h: 556 };

const INK = "#f3e9cf";
const GOLD = "#e8c574";
const GOLD_BRIGHT = "#ffd97a";
const TEAL = "#57d9c5";
const WALL = "#3d5a80";
const WALL_TOP = "#6f96c4";
const FLOOR_A = "#1b2a44";
const FLOOR_B = "#16233a";

export function cellGeometry(vault) {
  const size = Math.min(VIEW.w / vault.cols, VIEW.h / vault.rows);
  const w = size * vault.cols;
  const h = size * vault.rows;
  return { size, ox: VIEW.x + (VIEW.w - w) / 2, oy: VIEW.y + (VIEW.h - h) / 2, w, h };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panelBox(ctx, x, y, w, h, fill) {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  roundRect(ctx, x, y, w, h, 14);
  ctx.fillStyle = fill || "rgba(13,22,40,0.92)";
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(232,197,116,0.45)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function text(ctx, str, x, y, size, color, align, weight, font) {
  ctx.fillStyle = color || INK;
  ctx.font = (weight || "400") + " " + size + "px " + (font || "Georgia, 'Times New Roman', serif");
  ctx.textAlign = align || "left";
  ctx.textBaseline = "middle";
  ctx.fillText(str, x, y);
}

function drawBackdrop(ctx, now) {
  const grad = ctx.createLinearGradient(0, 0, 0, 720);
  grad.addColorStop(0, "#101c33");
  grad.addColorStop(0.55, "#0a1322");
  grad.addColorStop(1, "#060b16");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1280, 720);
  // Slow drifting motes of dust in the vault air.
  ctx.fillStyle = "rgba(232,197,116,0.35)";
  for (let i = 0; i < 42; i++) {
    const x = (i * 173.3 + Math.sin(now / 2600 + i) * 18) % 1280;
    const y = (i * 97.7 + now / 90 + i * 13) % 720;
    ctx.globalAlpha = 0.12 + 0.1 * Math.sin(now / 700 + i * 2.1);
    ctx.beginPath();
    ctx.arc(x, y, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawHeader(ctx, state) {
  text(ctx, "LANTERN OF THE SUNKEN VAULTS", 28, 34, 27, GOLD_BRIGHT, "left", "700");
  const vault = state.vault;
  text(ctx, "Vault " + state.level + " · " + vault.spec.name, 28, 64, 16, "#b9c7de", "left", "italic");
  text(ctx, "Find the bronze key, gather sun-shards, reach the golden way out.", 1252, 34, 15, "#b9c7de", "right", "italic");
  text(ctx, "Arrows / WASD move · click a corridor to walk there · Shift dash", 1252, 64, 14, "#8fa3c0", "right");
}

function drawFloorAndWalls(ctx, state, geo) {
  const vault = state.vault;
  const { size, ox, oy } = geo;
  ctx.save();
  roundRect(ctx, ox - 8, oy - 8, geo.w + 16, geo.h + 16, 12);
  ctx.fillStyle = "#0d1729";
  ctx.fill();
  ctx.strokeStyle = "rgba(111,150,196,0.5)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.rect(ox, oy, geo.w, geo.h);
  ctx.clip();
  for (let y = 0; y < vault.rows; y++) {
    for (let x = 0; x < vault.cols; x++) {
      ctx.fillStyle = (x + y) % 2 ? FLOOR_A : FLOOR_B;
      ctx.fillRect(ox + x * size, oy + y * size, size + 0.5, size + 0.5);
    }
  }
  // Faint trail of where the keeper has already walked.
  ctx.fillStyle = "rgba(87,217,197,0.20)";
  for (const idx of state.trail) {
    const x = idx % vault.cols, y = Math.floor(idx / vault.cols);
    ctx.beginPath();
    ctx.arc(ox + (x + 0.5) * size, oy + (y + 0.5) * size, size * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }
  // Chalk crosses the player dropped to mark a junction.
  ctx.strokeStyle = "rgba(243,233,207,0.85)";
  ctx.lineWidth = Math.max(2, size * 0.07);
  ctx.lineCap = "round";
  for (const idx of state.chalk) {
    const x = idx % vault.cols, y = Math.floor(idx / vault.cols);
    const cx = ox + (x + 0.5) * size, cy = oy + (y + 0.5) * size, r = size * 0.24;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r);
    ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r);
    ctx.stroke();
  }
  drawHintPath(ctx, state, geo);
  drawItems(ctx, state, geo);
  drawExit(ctx, state, geo);
  // Walls: thick stone segments with a lit top edge, drawn per closed side.
  ctx.lineCap = "round";
  for (let y = 0; y < vault.rows; y++) {
    for (let x = 0; x < vault.cols; x++) {
      const w = vault.walls[y * vault.cols + x];
      const px = ox + x * size, py = oy + y * size;
      const segs = [];
      if (w & 1) segs.push([px, py, px + size, py]);
      if (w & 2) segs.push([px + size, py, px + size, py + size]);
      if (w & 4) segs.push([px, py + size, px + size, py + size]);
      if (w & 8) segs.push([px, py, px, py + size]);
      for (const s of segs) {
        ctx.strokeStyle = "#22385a";
        ctx.lineWidth = Math.max(5, size * 0.30);
        ctx.beginPath(); ctx.moveTo(s[0], s[1] + 2); ctx.lineTo(s[2], s[3] + 2); ctx.stroke();
        ctx.strokeStyle = WALL;
        ctx.lineWidth = Math.max(4, size * 0.24);
        ctx.beginPath(); ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); ctx.stroke();
        ctx.strokeStyle = WALL_TOP;
        ctx.lineWidth = Math.max(1.6, size * 0.07);
        ctx.beginPath(); ctx.moveTo(s[0], s[1] - size * 0.05); ctx.lineTo(s[2], s[3] - size * 0.05); ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawHintPath(ctx, state, geo) {
  if (!state.hintPath || state.now > state.hintUntil) return;
  const { size, ox, oy } = geo;
  ctx.save();
  ctx.strokeStyle = "rgba(255,217,122,0.9)";
  ctx.lineWidth = Math.max(3, size * 0.14);
  ctx.setLineDash([size * 0.32, size * 0.22]);
  ctx.lineDashOffset = -state.now / 40;
  ctx.lineCap = "round";
  ctx.beginPath();
  state.hintPath.forEach((cell, i) => {
    const cx = ox + (cell.x + 0.5) * size, cy = oy + (cell.y + 0.5) * size;
    if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
  });
  ctx.stroke();
  ctx.restore();
}

function star(ctx, cx, cy, r, points, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 ? r * 0.45 : r;
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawItems(ctx, state, geo) {
  const vault = state.vault;
  const { size, ox, oy } = geo;
  const seen = (x, y) => state.explored.has(y * vault.cols + x);
  for (const shard of vault.shards) {
    if (shard.taken || !seen(shard.x, shard.y)) continue;
    const cx = ox + (shard.x + 0.5) * size;
    const cy = oy + (shard.y + 0.5) * size + Math.sin(state.now / 380 + shard.phase) * size * 0.06;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.75);
    glow.addColorStop(0, "rgba(255,217,122,0.55)");
    glow.addColorStop(1, "rgba(255,217,122,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(cx - size, cy - size, size * 2, size * 2);
    star(ctx, cx, cy, size * 0.30, 4, GOLD_BRIGHT);
    star(ctx, cx, cy, size * 0.16, 4, "#fff3cf");
  }
  for (const oil of vault.oils) {
    if (oil.taken || !seen(oil.x, oil.y)) continue;
    const cx = ox + (oil.x + 0.5) * size, cy = oy + (oil.y + 0.5) * size;
    ctx.fillStyle = "#2e7d6b";
    roundRect(ctx, cx - size * 0.16, cy - size * 0.24, size * 0.32, size * 0.48, size * 0.10);
    ctx.fill();
    ctx.fillStyle = TEAL;
    ctx.fillRect(cx - size * 0.16, cy + size * 0.02, size * 0.32, size * 0.20);
    ctx.fillStyle = GOLD;
    ctx.fillRect(cx - size * 0.08, cy - size * 0.34, size * 0.16, size * 0.12);
    text(ctx, "+", cx, cy + size * 0.12, size * 0.34, "#eafff8", "center", "700");
  }
  if (vault.key && !state.hasKey && seen(vault.key.x, vault.key.y)) {
    const cx = ox + (vault.key.x + 0.5) * size;
    const cy = oy + (vault.key.y + 0.5) * size + Math.sin(state.now / 420) * size * 0.05;
    ctx.save();
    ctx.strokeStyle = "#e0a458";
    ctx.lineWidth = Math.max(3, size * 0.11);
    ctx.beginPath(); ctx.arc(cx - size * 0.16, cy, size * 0.17, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.02, cy); ctx.lineTo(cx + size * 0.34, cy);
    ctx.moveTo(cx + size * 0.22, cy); ctx.lineTo(cx + size * 0.22, cy + size * 0.16);
    ctx.moveTo(cx + size * 0.34, cy); ctx.lineTo(cx + size * 0.34, cy + size * 0.20);
    ctx.stroke();
    ctx.restore();
  }
}

function drawExit(ctx, state, geo) {
  const vault = state.vault;
  const { size, ox, oy } = geo;
  ctx.save();
  ctx.beginPath();
  ctx.rect(VIEW.x - 4, VIEW.y - 4, VIEW.w + 8, VIEW.h + 8);
  ctx.clip();
  const cx = ox + (vault.exit.x + 0.5) * size;
  const cy = oy + (vault.exit.y + 0.5) * size;
  const locked = vault.key && !state.hasKey;
  const pulse = 0.75 + 0.25 * Math.sin(state.now / 300);
  // A pillar of golden light: the way out is marked from anywhere in the vault.
  const beam = ctx.createLinearGradient(cx, oy, cx, cy);
  beam.addColorStop(0, "rgba(255,217,122,0)");
  beam.addColorStop(1, "rgba(255,217,122," + (0.30 * pulse).toFixed(3) + ")");
  ctx.fillStyle = beam;
  ctx.fillRect(cx - size * 0.30, oy, size * 0.60, cy - oy);
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 1.5);
  glow.addColorStop(0, locked ? "rgba(224,164,88,0.65)" : "rgba(255,217,122,0.85)");
  glow.addColorStop(1, "rgba(255,217,122,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(cx - size * 1.6, cy - size * 1.6, size * 3.2, size * 3.2);
  // Arched doorway.
  ctx.fillStyle = locked ? "#8a5a2b" : "#c98f2e";
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.34, cy + size * 0.40);
  ctx.lineTo(cx - size * 0.34, cy - size * 0.05);
  ctx.arc(cx, cy - size * 0.05, size * 0.34, Math.PI, 0);
  ctx.lineTo(cx + size * 0.34, cy + size * 0.40);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = locked ? "#3a2a18" : "#fff0bd";
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.24, cy + size * 0.40);
  ctx.lineTo(cx - size * 0.24, cy - size * 0.02);
  ctx.arc(cx, cy - size * 0.02, size * 0.24, Math.PI, 0);
  ctx.lineTo(cx + size * 0.24, cy + size * 0.40);
  ctx.closePath();
  ctx.fill();
  if (locked) {
    ctx.fillStyle = "#e0a458";
    roundRect(ctx, cx - size * 0.13, cy + size * 0.02, size * 0.26, size * 0.24, 3);
    ctx.fill();
    ctx.strokeStyle = "#e0a458";
    ctx.lineWidth = Math.max(2, size * 0.07);
    ctx.beginPath(); ctx.arc(cx, cy + size * 0.02, size * 0.11, Math.PI, 0); ctx.stroke();
    text(ctx, "LOCKED — FIND THE KEY", cx, Math.max(oy + 13, cy - size * 0.72), Math.max(11, size * 0.34), "#f0c98a", "center", "700");
  } else {
    text(ctx, "WAY OUT", cx, Math.max(oy + 13, cy - size * 0.72), Math.max(12, size * 0.40), GOLD_BRIGHT, "center", "700");
  }
  ctx.restore();
}

function drawFogAndLantern(ctx, state, geo) {
  const vault = state.vault;
  const { size, ox, oy } = geo;
  const px = ox + (state.player.px + 0.5) * size;
  const py = oy + (state.player.py + 0.5) * size;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, geo.w, geo.h);
  ctx.clip();
  // Unexplored cells sink into darkness; explored ones stay dimly remembered.
  for (let y = 0; y < vault.rows; y++) {
    for (let x = 0; x < vault.cols; x++) {
      const explored = state.explored.has(y * vault.cols + x);
      const d = Math.hypot(x - state.player.px, y - state.player.py);
      let alpha;
      if (!explored) alpha = 0.94;
      else alpha = clamp(0.10 + (d - 2.2) * 0.16, 0.05, 0.72);
      if (alpha <= 0.02) continue;
      ctx.fillStyle = "rgba(4,8,18," + alpha.toFixed(3) + ")";
      ctx.fillRect(ox + x * size, oy + y * size, size + 0.5, size + 0.5);
    }
  }
  // The lantern itself: warm light that breathes and flickers.
  const flicker = 1 + Math.sin(state.now / 90) * 0.03 + Math.sin(state.now / 37) * 0.02;
  const oilFrac = clamp(state.oil / state.oilMax, 0, 1);
  const radius = size * (3.1 + oilFrac * 1.7) * flicker;
  const light = ctx.createRadialGradient(px, py, 0, px, py, radius);
  light.addColorStop(0, "rgba(255,214,130,0.34)");
  light.addColorStop(0.55, "rgba(255,190,100,0.13)");
  light.addColorStop(1, "rgba(255,180,90,0)");
  ctx.fillStyle = light;
  ctx.fillRect(px - radius, py - radius, radius * 2, radius * 2);
  ctx.restore();
}

function drawKeeper(ctx, state, geo) {
  const { size, ox, oy } = geo;
  const cx = ox + (state.player.px + 0.5) * size;
  const cy = oy + (state.player.py + 0.5) * size;
  const bob = state.player.moving ? Math.sin(state.now / 70) * size * 0.045 : Math.sin(state.now / 600) * size * 0.02;
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath();
  ctx.ellipse(cx, cy + size * 0.34, size * 0.26, size * 0.10, 0, 0, Math.PI * 2);
  ctx.fill();
  // Cloak.
  const cloak = ctx.createLinearGradient(cx, cy - size * 0.4, cx, cy + size * 0.4);
  cloak.addColorStop(0, "#b84a5e");
  cloak.addColorStop(1, "#7c2d40");
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(cx, cy - size * 0.42 + bob);
  ctx.quadraticCurveTo(cx + size * 0.34, cy - size * 0.05 + bob, cx + size * 0.28, cy + size * 0.36);
  ctx.quadraticCurveTo(cx, cy + size * 0.46, cx - size * 0.28, cy + size * 0.36);
  ctx.quadraticCurveTo(cx - size * 0.34, cy - size * 0.05 + bob, cx, cy - size * 0.42 + bob);
  ctx.fill();
  // Hood and face.
  ctx.fillStyle = "#8f3549";
  ctx.beginPath(); ctx.arc(cx, cy - size * 0.22 + bob, size * 0.21, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#f2c99a";
  ctx.beginPath(); ctx.arc(cx, cy - size * 0.18 + bob, size * 0.14, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#2b1c22";
  const look = state.player.facing * size * 0.04;
  ctx.beginPath(); ctx.arc(cx - size * 0.05 + look, cy - size * 0.19 + bob, size * 0.022, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + size * 0.05 + look, cy - size * 0.19 + bob, size * 0.022, 0, Math.PI * 2); ctx.fill();
  // Held lantern, swinging as she walks.
  const swing = Math.sin(state.now / (state.player.moving ? 130 : 700)) * size * 0.06;
  const lx = cx + state.player.facing * size * 0.34 + swing;
  const ly = cy + size * 0.10 + bob;
  ctx.strokeStyle = "#5c4326";
  ctx.lineWidth = Math.max(2, size * 0.05);
  ctx.beginPath(); ctx.moveTo(cx + state.player.facing * size * 0.16, cy + size * 0.02 + bob); ctx.lineTo(lx, ly - size * 0.14); ctx.stroke();
  const flame = ctx.createRadialGradient(lx, ly, 0, lx, ly, size * 0.42);
  flame.addColorStop(0, "rgba(255,236,170,0.95)");
  flame.addColorStop(1, "rgba(255,190,90,0)");
  ctx.fillStyle = flame;
  ctx.fillRect(lx - size * 0.45, ly - size * 0.45, size * 0.9, size * 0.9);
  ctx.fillStyle = "#3a2c1c";
  roundRect(ctx, lx - size * 0.11, ly - size * 0.16, size * 0.22, size * 0.30, 3);
  ctx.fill();
  ctx.fillStyle = GOLD_BRIGHT;
  roundRect(ctx, lx - size * 0.07, ly - size * 0.10, size * 0.14, size * 0.18, 2);
  ctx.fill();
  ctx.restore();
}

function drawWraiths(ctx, state, geo) {
  const { size, ox, oy } = geo;
  for (const wraith of state.wraiths) {
    if (!state.explored.has(wraith.y * state.vault.cols + wraith.x)) continue;
    const cx = ox + (wraith.px + 0.5) * size;
    const cy = oy + (wraith.py + 0.5) * size + Math.sin(state.now / 260 + wraith.phase) * size * 0.07;
    ctx.save();
    const aura = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.8);
    aura.addColorStop(0, "rgba(150,120,255,0.35)");
    aura.addColorStop(1, "rgba(150,120,255,0)");
    ctx.fillStyle = aura;
    ctx.fillRect(cx - size, cy - size, size * 2, size * 2);
    ctx.fillStyle = "rgba(196,181,253,0.88)";
    ctx.beginPath();
    ctx.arc(cx, cy - size * 0.10, size * 0.26, Math.PI, 0);
    ctx.lineTo(cx + size * 0.26, cy + size * 0.30);
    for (let i = 0; i < 4; i++) {
      const wx = cx + size * 0.26 - (i + 0.5) * size * 0.13;
      ctx.lineTo(wx, cy + size * (i % 2 ? 0.18 : 0.34));
    }
    ctx.lineTo(cx - size * 0.26, cy + size * 0.30);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#241b3a";
    ctx.beginPath(); ctx.arc(cx - size * 0.10, cy - size * 0.14, size * 0.045, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + size * 0.10, cy - size * 0.14, size * 0.045, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx, cy + size * 0.04, size * 0.06, size * 0.09, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

function drawParticles(ctx, state, geo) {
  const { size, ox, oy } = geo;
  for (const p of state.particles) {
    const cx = ox + (p.x + 0.5) * size;
    const cy = oy + (p.y + 0.5) * size;
    ctx.globalAlpha = clamp(p.life, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(1.5, size * 0.05 * p.life), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of state.floaters) {
    const cx = ox + (f.x + 0.5) * size;
    const cy = oy + (f.y + 0.5) * size - (1 - f.life) * size * 1.1;
    ctx.globalAlpha = clamp(f.life, 0, 1);
    text(ctx, f.label, cx, cy, Math.max(14, size * 0.42), f.color, "center", "700");
  }
  ctx.globalAlpha = 1;
}

export function drawMinimap(ctx, state) {
  const vault = state.vault;
  const box = { x: PANEL.x + 18, y: PANEL.y + 46, w: PANEL.w - 36, h: 196 };
  text(ctx, "VAULT MAP — fills as you explore", PANEL.x + 18, PANEL.y + 24, 13.5, GOLD, "left", "700");
  roundRect(ctx, box.x - 6, box.y - 6, box.w + 12, box.h + 12, 10);
  ctx.fillStyle = "rgba(6,11,22,0.85)";
  ctx.fill();
  ctx.strokeStyle = "rgba(111,150,196,0.4)";
  ctx.lineWidth = 1;
  ctx.stroke();
  const size = Math.min(box.w / vault.cols, box.h / vault.rows);
  const ox = box.x + (box.w - size * vault.cols) / 2;
  const oy = box.y + (box.h - size * vault.rows) / 2;
  for (let y = 0; y < vault.rows; y++) {
    for (let x = 0; x < vault.cols; x++) {
      const idx = y * vault.cols + x;
      if (!state.explored.has(idx)) continue;
      ctx.fillStyle = state.trail.has(idx) ? "#2a7f74" : "#274b73";
      ctx.fillRect(ox + x * size, oy + y * size, size - 0.5, size - 0.5);
    }
  }
  // Explored walls on the map, so corridors read at a glance.
  ctx.strokeStyle = "rgba(160,190,225,0.75)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = 0; y < vault.rows; y++) {
    for (let x = 0; x < vault.cols; x++) {
      if (!state.explored.has(y * vault.cols + x)) continue;
      const w = vault.walls[y * vault.cols + x];
      const px = ox + x * size, py = oy + y * size;
      if (w & 1) { ctx.moveTo(px, py); ctx.lineTo(px + size, py); }
      if (w & 8) { ctx.moveTo(px, py); ctx.lineTo(px, py + size); }
      if (x === vault.cols - 1 && (w & 2)) { ctx.moveTo(px + size, py); ctx.lineTo(px + size, py + size); }
      if (y === vault.rows - 1 && (w & 4)) { ctx.moveTo(px, py + size); ctx.lineTo(px + size, py + size); }
    }
  }
  ctx.stroke();
  const dot = (x, y, r, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(ox + (x + 0.5) * size, oy + (y + 0.5) * size, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const shard of vault.shards) {
    if (!shard.taken && state.explored.has(shard.y * vault.cols + shard.x)) dot(shard.x, shard.y, 2.6, GOLD_BRIGHT);
  }
  if (vault.key && !state.hasKey && state.explored.has(vault.key.y * vault.cols + vault.key.x)) {
    dot(vault.key.x, vault.key.y, 3.4, "#e0a458");
  }
  if (state.explored.has(vault.exit.y * vault.cols + vault.exit.x)) {
    star(ctx, ox + (vault.exit.x + 0.5) * size, oy + (vault.exit.y + 0.5) * size, 6, 5, GOLD_BRIGHT);
  }
  const pulse = 3.6 + Math.sin(state.now / 220) * 0.9;
  dot(state.player.x, state.player.y, pulse + 2.4, "rgba(255,255,255,0.35)");
  dot(state.player.x, state.player.y, pulse, "#ffffff");
  const pct = Math.round((state.explored.size / (vault.cols * vault.rows)) * 100);
  text(ctx, pct + "% mapped", PANEL.x + PANEL.w - 18, PANEL.y + 24, 13, TEAL, "right", "700");
}

function statRow(ctx, label, value, x, y, color) {
  text(ctx, label, x, y, 14, "#8fa3c0", "left", "700");
  text(ctx, value, x + 280, y, 21, color || INK, "right", "700", "ui-monospace, Menlo, Consolas, monospace");
}

export function drawHudPanel(ctx, state) {
  panelBox(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h);
  drawMinimap(ctx, state);
  const x = PANEL.x + 22;
  let y = PANEL.y + 282;
  statRow(ctx, "TIME", formatTenths(state.time), x, y, GOLD_BRIGHT); y += 34;
  statRow(ctx, "STEPS", String(state.steps), x, y); y += 34;
  statRow(ctx, "SUN-SHARDS", state.shardsGot + " / " + state.vault.shards.length, x, y, GOLD_BRIGHT); y += 34;
  statRow(ctx, "SCORE", String(state.score), x, y, TEAL); y += 34;
  statRow(ctx, "KEY", state.vault.key ? (state.hasKey ? "HELD" : "MISSING") : "NOT NEEDED", x, y,
    state.vault.key && !state.hasKey ? "#f0a35e" : TEAL);
  y += 30;
  // Lantern oil: the run is timed twice over, by the clock and by the flame.
  text(ctx, "LANTERN OIL", x, y, 14, "#8fa3c0", "left", "700");
  text(ctx, formatClock(state.oil) + " left", x + 280, y, 15, state.oil < 20 ? "#ff9d7a" : INK, "right", "700");
  y += 18;
  const barW = PANEL.w - 44;
  roundRect(ctx, x, y, barW, 14, 7);
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  ctx.fill();
  const frac = clamp(state.oil / state.oilMax, 0, 1);
  if (frac > 0.01) {
    const grad = ctx.createLinearGradient(x, y, x + barW, y);
    grad.addColorStop(0, state.oil < 20 ? "#e05d44" : "#e8a13c");
    grad.addColorStop(1, GOLD_BRIGHT);
    roundRect(ctx, x, y, barW * frac, 14, 7);
    ctx.fillStyle = grad;
    ctx.fill();
  }
  y += 34;
  if (state.message && state.now < state.messageUntil) {
    ctx.save();
    roundRect(ctx, x - 6, y - 16, barW + 12, 34, 8);
    ctx.fillStyle = "rgba(87,217,197,0.14)";
    ctx.fill();
    const msgSize = state.message.length > 44 ? 12.5 : 14.5;
    text(ctx, state.message, PANEL.x + PANEL.w / 2, y + 1, msgSize, "#c9f5ec", "center", "italic");
    ctx.restore();
  }
}

export function drawButtons(ctx, state) {
  for (const b of state.buttons) {
    const hover = state.hoverId === b.id;
    ctx.save();
    if (b.primary) ctx.shadowColor = "rgba(232,197,116,0.45)", ctx.shadowBlur = hover ? 22 : 12;
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.fillStyle = b.primary ? (hover ? "#f0cd7e" : GOLD) : (hover ? "rgba(61,90,128,0.95)" : "rgba(27,42,68,0.92)");
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = b.primary ? "#fff0bd" : "rgba(160,190,225,0.55)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    text(ctx, b.label, b.x + b.w / 2, b.y + b.h / 2 - (b.sub ? 9 : 0), b.big ? 21 : 16,
      b.primary ? "#2b1f08" : INK, "center", "700");
    if (b.sub) {
      text(ctx, b.sub, b.x + b.w / 2, b.y + b.h / 2 + 13, 12,
        b.primary ? "#5c4326" : "#9db4d4", "center");
    }
    ctx.restore();
  }
}

function overlayPanel(ctx, title, titleColor) {
  ctx.fillStyle = "rgba(4,8,18,0.62)";
  ctx.fillRect(0, 0, 1280, 720);
  panelBox(ctx, 330, 108, 620, 504, "rgba(11,19,36,0.96)");
  text(ctx, title, 640, 162, 40, titleColor || GOLD_BRIGHT, "center", "700");
}

function summaryLines(ctx, state, y) {
  const rows = [
    ["Vault", state.level + " — " + state.vault.spec.name],
    ["Time", formatTenths(state.time)],
    ["Steps taken", String(state.steps) + "  (shortest route " + state.vault.solutionLength + ")"],
    ["Sun-shards", state.shardsGot + " / " + state.vault.shards.length],
    ["Map explored", Math.round((state.explored.size / (state.vault.cols * state.vault.rows)) * 100) + "%"],
    ["Score", String(state.score)],
  ];
  for (const [label, value] of rows) {
    text(ctx, label, 470, y, 17, "#8fa3c0", "left", "700");
    text(ctx, value, 810, y, 17, INK, "right", "700");
    y += 32;
  }
  return y;
}

export function drawOverlay(ctx, state) {
  if (state.mode === "start") {
    overlayPanel(ctx, "LANTERN OF THE", GOLD_BRIGHT);
    text(ctx, "SUNKEN VAULTS", 640, 206, 40, GOLD_BRIGHT, "center", "700");
    const lines = [
      "Eight drowned vaults, one lantern, and a way out of gold.",
      "Explore to fill the map. From Vault 2 the exit is locked:",
      "find the bronze key first. Gather sun-shards for score,",
      "sip oil flasks before the flame dies, and mind the wraiths —",
      "their touch costs 12 seconds of oil and throws you back.",
      "",
      "Move: WASD / arrow keys, or click a corridor to walk there.",
      "Shift dash · C chalk mark · H compass hint (-150) · P pause",
    ];
    lines.forEach((line, i) => text(ctx, line, 640, 252 + i * 27, 17, i < 5 ? INK : "#b9c7de", "center", i >= 6 ? "italic" : "400"));
  } else if (state.mode === "won") {
    overlayPanel(ctx, state.level >= 8 ? "THE LAST VAULT OPENS!" : "VAULT " + state.level + " ESCAPED!", GOLD_BRIGHT);
    text(ctx, state.level >= 8
      ? "Dawn on the water. Every vault behind you, lantern still lit."
      : "The golden door swings wide. Deeper vaults wait below.", 640, 204, 17, INK, "center", "italic");
    summaryLines(ctx, state, 252);
    if (state.levelBonus) {
      text(ctx, "Escape bonus +" + state.levelBonus + "  (time, oil and shards)", 640, 452, 16, TEAL, "center", "700");
    }
  } else if (state.mode === "lost") {
    overlayPanel(ctx, "THE LANTERN DIES", "#ff9d7a");
    text(ctx, "Darkness folds over the vault. The map you drew remains — try again.", 640, 204, 17, INK, "center", "italic");
    summaryLines(ctx, state, 252);
  } else if (state.mode === "paused") {
    overlayPanel(ctx, "PAUSED", INK);
    text(ctx, "The flame holds its breath.", 640, 220, 17, INK, "center", "italic");
    summaryLines(ctx, state, 272);
  }
}

export function drawScene(ctx, state) {
  drawBackdrop(ctx, state.now);
  drawHeader(ctx, state);
  let shakeX = 0, shakeY = 0;
  if (state.now < state.shakeUntil) {
    const left = (state.shakeUntil - state.now) / 300;
    shakeX = Math.sin(state.now / 18) * 5 * left;
    shakeY = Math.cos(state.now / 23) * 4 * left;
  }
  ctx.save();
  ctx.translate(shakeX, shakeY);
  const geo = cellGeometry(state.vault);
  drawFloorAndWalls(ctx, state, geo);
  drawWraiths(ctx, state, geo);
  drawFogAndLantern(ctx, state, geo);
  // The exit beacon and keeper stay readable above the fog.
  drawExit(ctx, state, geo);
  drawKeeper(ctx, state, geo);
  drawParticles(ctx, state, geo);
  ctx.restore();
  if (state.flashUntil > state.now) {
    ctx.fillStyle = "rgba(255,120,90," + (0.22 * (state.flashUntil - state.now) / 350).toFixed(3) + ")";
    ctx.fillRect(0, 0, 1280, 720);
  }
  drawHudPanel(ctx, state);
  if (state.mode !== "playing") {
    text(ctx, "C chalk · H compass · R restart vault · M sound " + (state.muted ? "off" : "on") + " · P pause",
      28, 688, 14, "#8fa3c0", "left");
  }
  text(ctx, "Seed " + state.seedText + " · every vault replayable from its seed", 1252, 688, 13, "#63769a", "right", "italic");
  // Low oil closes the darkness in: a pulsing vignette you can feel coming.
  if (state.mode === "playing" && state.oil < 25) {
    const urgency = (1 - state.oil / 25) * (0.55 + 0.25 * Math.sin(state.now / 180));
    const vignette = ctx.createRadialGradient(640, 360, 260, 640, 360, 780);
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, "rgba(10,4,2," + urgency.toFixed(3) + ")");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, 1280, 720);
  }
  if (state.mode !== "playing") drawOverlay(ctx, state);
  drawButtons(ctx, state);
}
