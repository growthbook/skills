#!/usr/bin/env node
// Copies the canonical scripts/gb-call into every skills/<domain>/scripts/.
// Run after editing scripts/gb-call: `node scripts/sync-gb-call.mjs`.
// The copies must be regular files: `npx skills add` installs one skill
// directory at a time and skips symlinks that point outside it.
import { chmodSync, copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const canonical = join(scriptsDir, "gb-call");
const skillsDir = join(scriptsDir, "..", "skills");

for (const entry of readdirSync(skillsDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const target = join(skillsDir, entry.name, "scripts", "gb-call");
  mkdirSync(dirname(target), { recursive: true });
  rmSync(target, { force: true });
  copyFileSync(canonical, target);
  chmodSync(target, 0o755);
  console.log(`synced skills/${entry.name}/scripts/gb-call`);
}
