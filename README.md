# Lantern of the Sunken Vaults

[![make.fun competition](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![make.fun rank](https://make.fun/badge/best-maze-game-20261212-1200/DigitalDreams-Px/maze-game/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![make.fun reward](https://make.fun/badge/best-maze-game-20261212-1200/DigitalDreams-Px/maze-game/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

An original maze game for the desktop browser. Eight drowned vaults, one
lantern, and a golden way out. Explore by lantern-light: the vault map fills
in as you go, your run is timed and your steps are counted, and from Vault 2
the exit is locked until you find the bronze key.

![Exploring Vault 2 by lantern-light, map filling in](screenshots/1-play.png)

## How to play

Open `game/index.html` in a desktop browser (or serve `game/` with any static
server). No network, no build step, no external assets — all art is canvas,
all sound is synthesised WebAudio.

- **Move:** WASD or arrow keys (hold to keep walking), or **click** any
  corridor your map already knows and the keeper walks there.
- **Shift:** dash. **C:** drop or wipe a chalk cross at a junction.
- **H:** compass hint — a dashed golden route to the key (or the way out)
  for 150 points. **P / Esc:** pause. **M:** mute. **R:** restart the vault.
- **Sun-shards** are worth 250 points and hide in dead ends worth the detour.
- **Oil flasks** add 30 seconds of lantern oil. When the oil dies, so does
  the run — wrong turns cost real time.
- **Wraiths** (Vault 3+) hunt along the corridors. Their touch spills
  12 seconds of oil and throws you back to the entrance.
- Mazes are procedurally generated (recursive backtracker, braided with
  escape loops) and grow larger, darker and hungrier each vault. Every run
  is replayable from its seed (`?seed=your-words`).

Escape bonus rewards leftover oil, gathered shards and a fast clock, so a
clean route beats a thorough one — unless the shards say otherwise.

## Layout

- `game/index.html` + `game/style.css` — the page shell (1280×720 canvas).
- `game/js/maze.js` — vault generation, pathfinding, distance fields.
- `game/js/render.js` — lantern-lit maze, filling minimap, HUD, overlays.
- `game/js/game.js` — state, keyboard/mouse input, wraiths, main loop.
- `game/js/audio.js` — WebAudio oscillator sound effects.
- `game/js/rng.js` — seeded randomness and formatting helpers.
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to the
  output directory and writes `dossier.json` via `vendor/makefun-game.ts`.
- `screenshots/` — real renders of the game (demo states via `?shot=`).

## Hand in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

MIT licensed. Built for the make.fun "best maze game" bounty
(`best-maze-game-20261212-1200`).
