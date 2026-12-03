import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * `next build` emits a standalone server that expects `.next/static` and
 * `public` to be copied next to it. Docker does that in the image; this keeps
 * `npm start` working the same way on a developer machine.
 */
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const standalone = join(root, ".next", "standalone");

if (!existsSync(standalone)) {
  console.warn("[prepare-standalone] .next/standalone not found; skipping copy.");
  process.exit(0);
}

for (const [from, to] of [
  [join(root, ".next", "static"), join(standalone, ".next", "static")],
  [join(root, "public"), join(standalone, "public")],
]) {
  if (!existsSync(from)) continue;
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true });
}

console.log("[prepare-standalone] static assets copied into .next/standalone.");
