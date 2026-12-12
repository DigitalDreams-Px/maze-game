// Vault generation: recursive-backtracker mazes, braided with extra loops so a
// wrong turn can be escaped, then dressed with shards, oil, a key and wraiths.

import { makeRng } from "./rng.js";

export const DIRS = [
  { name: "north", dx: 0, dy: -1, bit: 1, opposite: 4 },
  { name: "east", dx: 1, dy: 0, bit: 2, opposite: 8 },
  { name: "south", dx: 0, dy: 1, bit: 4, opposite: 1 },
  { name: "west", dx: -1, dy: 0, bit: 8, opposite: 2 },
];

export function levelSpec(level) {
  const cols = Math.min(15 + level * 2, 31);
  const rows = Math.min(11 + level, 19);
  return {
    level,
    cols,
    rows,
    braid: Math.min(0.05 + level * 0.012, 0.16),
    shards: 4 + level,
    oilFlasks: 2 + Math.floor(level / 2),
    wraiths: level < 3 ? 0 : Math.min(level - 2, 4),
    needsKey: level >= 2,
    oilSeconds: Math.max(70, 150 - level * 7),
    name: [
      "The Drowned Antechamber", "Galleries of the Ninth Bell",
      "The Salt-White Rotunda", "Cisterns of the Pale King",
      "The Observatory Below", "Vaults of the Tidal Choir",
      "The Sunken Counting House", "Deepest Lantern Road",
    ][Math.min(level - 1, 7)],
  };
}

function carvePerfectMaze(cols, rows, rng) {
  const walls = new Uint8Array(cols * rows).fill(15);
  const visited = new Uint8Array(cols * rows);
  const stack = [{ x: 0, y: rows - 1 }];
  visited[(rows - 1) * cols] = 1;
  while (stack.length) {
    const cell = stack[stack.length - 1];
    const options = [];
    for (const dir of DIRS) {
      const nx = cell.x + dir.dx;
      const ny = cell.y + dir.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (!visited[ny * cols + nx]) options.push({ dir, nx, ny });
    }
    if (!options.length) { stack.pop(); continue; }
    const choice = rng.pick(options);
    walls[cell.y * cols + cell.x] &= ~choice.dir.bit;
    walls[choice.ny * cols + choice.nx] &= ~choice.dir.opposite;
    visited[choice.ny * cols + choice.nx] = 1;
    stack.push({ x: choice.nx, y: choice.ny });
  }
  return walls;
}

function braidLoops(walls, cols, rows, fraction, rng) {
  // Knock through some dead-end walls: loops reward bold route choices and
  // give the player a way to shake a wraith instead of a certain corner.
  const deadEnds = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const w = walls[y * cols + x];
      const open = DIRS.filter((d) => !(w & d.bit)).length;
      if (open === 1) deadEnds.push({ x, y });
    }
  }
  let removed = 0;
  for (const cell of rng.shuffle(deadEnds)) {
    if (!rng.chance(fraction * 3.2)) continue;
    const closed = DIRS.filter((d) => {
      const nx = cell.x + d.dx, ny = cell.y + d.dy;
      return nx >= 0 && ny >= 0 && nx < cols && ny < rows && (walls[cell.y * cols + cell.x] & d.bit);
    });
    if (!closed.length) continue;
    const dir = rng.pick(closed);
    walls[cell.y * cols + cell.x] &= ~dir.bit;
    walls[(cell.y + dir.dy) * cols + cell.x + dir.dx] &= ~dir.opposite;
    removed++;
  }
  return removed;
}

export function neighboursOf(maze, x, y) {
  const w = maze.walls[y * maze.cols + x];
  const out = [];
  for (const dir of DIRS) {
    if (w & dir.bit) continue;
    const nx = x + dir.dx, ny = y + dir.dy;
    if (nx >= 0 && ny >= 0 && nx < maze.cols && ny < maze.rows) {
      out.push({ x: nx, y: ny, dir });
    }
  }
  return out;
}

export function findPath(maze, from, to, passable) {
  const cols = maze.cols, rows = maze.rows;
  const prev = new Int32Array(cols * rows).fill(-2);
  const queue = [from.y * cols + from.x];
  prev[queue[0]] = -1;
  const goal = to.y * cols + to.x;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur === goal) break;
    const cx = cur % cols, cy = Math.floor(cur / cols);
    for (const n of neighboursOf(maze, cx, cy)) {
      const idx = n.y * cols + n.x;
      if (prev[idx] !== -2) continue;
      if (passable && !passable(n.x, n.y)) continue;
      prev[idx] = cur;
      queue.push(idx);
    }
  }
  if (prev[goal] === -2) return null;
  const path = [];
  for (let cur = goal; cur !== -1; cur = prev[cur]) {
    path.push({ x: cur % cols, y: Math.floor(cur / cols) });
  }
  return path.reverse();
}

export function distanceField(maze, from) {
  const cols = maze.cols;
  const dist = new Int32Array(cols * maze.rows).fill(-1);
  const queue = [from.y * cols + from.x];
  dist[queue[0]] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const cx = cur % cols, cy = Math.floor(cur / cols);
    for (const n of neighboursOf(maze, cx, cy)) {
      const idx = n.y * cols + n.x;
      if (dist[idx] !== -1) continue;
      dist[idx] = dist[cur] + 1;
      queue.push(idx);
    }
  }
  return dist;
}

function farCells(maze, dist, count, rng, taken, minDist) {
  const candidates = [];
  for (let y = 0; y < maze.rows; y++) {
    for (let x = 0; x < maze.cols; x++) {
      const idx = y * maze.cols + x;
      if (dist[idx] >= minDist && !taken.has(idx)) candidates.push({ x, y, d: dist[idx] });
    }
  }
  candidates.sort((a, b) => b.d - a.d);
  const pool = candidates.slice(0, Math.max(count * 6, 24));
  const chosen = [];
  for (const cell of rng.shuffle(pool)) {
    if (chosen.length >= count) break;
    if (chosen.some((c) => Math.abs(c.x - cell.x) + Math.abs(c.y - cell.y) < 4)) continue;
    chosen.push(cell);
    taken.add(cell.y * maze.cols + cell.x);
  }
  return chosen;
}

export function generateVault(level, seedText) {
  const spec = levelSpec(level);
  const rng = makeRng(seedText + ":vault:" + level);
  const walls = carvePerfectMaze(spec.cols, spec.rows, rng);
  const loops = braidLoops(walls, spec.cols, spec.rows, spec.braid, rng);
  const maze = { cols: spec.cols, rows: spec.rows, walls, spec, loops };
  const start = { x: 0, y: spec.rows - 1 };
  const dist = distanceField(maze, start);
  // The exit is the farthest reachable cell: the way out is always worth finding.
  let exit = start, best = -1;
  for (let y = 0; y < spec.rows; y++) {
    for (let x = 0; x < spec.cols; x++) {
      const d = dist[y * spec.cols + x];
      if (d > best) { best = d; exit = { x, y }; }
    }
  }
  const taken = new Set([start.y * spec.cols + start.x, exit.y * spec.cols + exit.x]);
  const keyCells = spec.needsKey ? farCells(maze, dist, 1, rng, taken, Math.floor(best * 0.45)) : [];
  const shardCells = farCells(maze, dist, spec.shards, rng, taken, 5);
  const oilCells = farCells(maze, dist, spec.oilFlasks, rng, taken, 6);
  const wraithCells = farCells(maze, dist, spec.wraiths, rng, taken, Math.floor(best * 0.55));
  const solution = findPath(maze, start, exit);
  return {
    ...maze,
    start, exit,
    key: keyCells[0] || null,
    shards: shardCells.map((c) => ({ ...c, taken: false, phase: rng.range(0, 6.28) })),
    oils: oilCells.map((c) => ({ ...c, taken: false })),
    wraithSpawns: wraithCells,
    solutionLength: solution ? solution.length - 1 : best,
    solution,
    seedText,
  };
}
