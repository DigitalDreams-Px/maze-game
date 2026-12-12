// Hand-in program for Lantern of the Sunken Vaults (best-maze-game bounty).
// Copies game/ and screenshots/ from this repository into the output
// directory and writes dossier.json with the kit's buildDossier, so the
// grader's byte-for-byte comparison holds. Deterministic: sorted traversal,
// no timestamps, no randomness, no network.

import { buildDossier } from "./vendor/makefun-game.ts";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoDir = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR
  ? resolve(process.env.MAKEFUN_OUTPUT_DIR)
  : "/output";

const DOSSIER_CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function clearOutputDirectory(dir: string): void {
  // Never remove the output directory itself (the grader mounts it);
  // clear only the entries inside it so a rerun writes identical bytes.
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(dir)) {
    rmSync(join(dir, entry), { recursive: true, force: true });
  }
}

function copyTreeSorted(sourceDir: string, targetDir: string): number {
  let files = 0;
  mkdirSync(targetDir, { recursive: true });
  const entries = readdirSync(sourceDir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const from = join(sourceDir, entry.name);
    const to = join(targetDir, entry.name);
    if (entry.isDirectory()) {
      files += copyTreeSorted(from, to);
    } else if (entry.isFile()) {
      copyFileSync(from, to);
      files++;
    } else {
      throw new Error("refusing non-regular file in hand-in: " + from);
    }
  }
  return files;
}

function requireDirectory(name: string): string {
  const dir = join(repoDir, name);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    throw new Error("missing required directory: " + name);
  }
  return dir;
}

function main(): void {
  const gameDir = requireDirectory("game");
  const screenshotsDir = requireDirectory("screenshots");
  if (!existsSync(join(gameDir, "index.html"))) {
    throw new Error("game/index.html is missing");
  }
  clearOutputDirectory(outputDir);
  const gameFiles = copyTreeSorted(gameDir, join(outputDir, "game"));
  const shotFiles = copyTreeSorted(screenshotsDir, join(outputDir, "screenshots"));
  const dossier = buildDossier(outputDir, DOSSIER_CAPS);
  writeFileSync(join(outputDir, "dossier.json"), dossier);
  console.log(
    "lantern-of-the-sunken-vaults: handed in " + gameFiles + " game files, " +
    shotFiles + " screenshots, dossier " + dossier.length + " bytes -> " + outputDir,
  );
}

main();
