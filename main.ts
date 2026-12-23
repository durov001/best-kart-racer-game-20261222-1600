// main.ts — hands TOWERLOAD GP in: copies game/ and screenshots/ from this
// repository to the output directory and writes dossier.json with the kit's
// canonical buildDossier, so the judge receives the four screenshots
// embedded with the source outline. Paths are built from this file's own
// location, so it runs the same from the repository or the grader's working
// directory. The output directory itself is never deleted: under the grader
// it can be a mount point, so only its contents are refreshed, one entry at
// a time.

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const repoDir = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

mkdirSync(outputDir, { recursive: true });
for (const entry of readdirSync(outputDir)) {
  rmSync(join(outputDir, entry), { recursive: true, force: true });
}

for (const part of ["game", "screenshots"]) {
  const from = join(repoDir, part);
  if (!existsSync(from)) throw new Error(`missing ${part}/ beside main.ts`);
  cpSync(from, join(outputDir, part), { recursive: true });
}

const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outputDir, "dossier.json"), dossier);

const shots = readdirSync(join(outputDir, "screenshots"))
  .filter((name) => /\.(png|jpe?g)$/i.test(name))
  .sort();
if (shots.length < 3 || shots.length > 4) {
  throw new Error(`expected 3-4 screenshots, found ${shots.length}`);
}
console.log(`TOWERLOAD GP handed in: game/ + ${shots.length} screenshots (${shots.join(", ")})`);
console.log(`dossier.json ${Buffer.byteLength(dossier)} bytes -> ${outputDir}`);
