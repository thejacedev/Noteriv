#!/usr/bin/env node
/**
 * Build index.js, the file npm, npx and the Dockerfile run, from src/.
 *
 * The server uses the desktop app's own code (desktop/src/lib) for the
 * trash, properties, bookmarks, daily and unique notes, tags and links, so
 * it does what the app does with the same files. esbuild puts that code,
 * and the `yaml` package it uses, into index.js; the MCP SDK stays an
 * ordinary dependency.
 *
 * It needs the desktop app's packages installed (`npm ci` in desktop/),
 * which hold esbuild and yaml.
 *
 *   node build.mjs              # writes index.js
 *   node build.mjs out.js       # writes somewhere else, to try a build
 */

import { createRequire } from "module";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, "..", "desktop");
const require = createRequire(path.join(desktop, "package.json"));

let esbuild;
try {
  esbuild = require("esbuild");
} catch {
  console.error("esbuild was not found in desktop/node_modules. Run `npm ci` in desktop/ first.");
  process.exit(1);
}

const out = path.resolve(process.argv[2] || path.join(here, "index.js"));

await esbuild.build({
  entryPoints: [path.join(here, "src", "server.js")],
  outfile: out,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node18",
  external: ["@modelcontextprotocol/sdk", "@modelcontextprotocol/sdk/*"],
  // The app's code imports with "@/lib/...": that is desktop/src.
  tsconfig: path.join(desktop, "tsconfig.json"),
  // yaml is CommonJS and asks for Node's own modules with require().
  banner: {
    js: [
      "#!/usr/bin/env node",
      "// Built by build.mjs from src/ and the desktop app's desktop/src/lib. Do not edit: edit src/ and run `npm run build`.",
      'import { createRequire as __noterivRequire } from "module";',
      "const require = __noterivRequire(import.meta.url);",
    ].join("\n"),
  },
  legalComments: "none",
  logLevel: "warning",
});

console.error(`Built ${path.relative(process.cwd(), out) || out}`);
