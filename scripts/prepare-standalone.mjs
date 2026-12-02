import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const standalone = join(root, ".next", "standalone");
if (!existsSync(standalone)) {
  console.log("[standalone] no standalone output; nothing to copy");
  process.exit(0);
}

// Next copies .env into the standalone folder at build time. Remove it so
// secrets are never shipped inside a deployable artefact; runtime env comes
// from the platform, docker-compose, or `--env-file` for local starts.
for (const file of [".env", ".env.local", ".env.production", ".env.development"]) {
  rmSync(join(standalone, file), { force: true });
}

if (existsSync(join(root, "public"))) {
  cpSync(join(root, "public"), join(standalone, "public"), { recursive: true });
}
if (existsSync(join(root, ".next", "static"))) {
  mkdirSync(join(standalone, ".next"), { recursive: true });
  cpSync(join(root, ".next", "static"), join(standalone, ".next", "static"), {
    recursive: true,
  });
}
console.log("[standalone] copied public/static assets and removed bundled .env");
