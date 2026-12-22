import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createReadStream, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The exercise clips are kept once, in Gauge's public folder (served at /moves/).
// Here they are served from there too, so `npm run dev` and `preview` show them.
const movesDir = fileURLToPath(new URL("../gauge-project/public/moves/", import.meta.url));
const serveMoves = (server) => {
  server.middlewares.use("/moves", (req, res, next) => {
    const m = /^\/((?:dark|light)\/(?:still\/)?[a-z0-9-]+\.webp)(?:\?|$)/.exec(req.url || "");
    if (!m || !existsSync(movesDir + m[1])) return next();
    res.setHeader("Content-Type", "image/webp");
    createReadStream(movesDir + m[1]).pipe(res);
  });
};

// EVOLVE_BASE=/evolve/ when Evolve is served inside Gauge's site (scripts/publish-to-gauge.mjs).
export default defineConfig({
  base: process.env.EVOLVE_BASE || "/",
  plugins: [react(), { name: "evolve-moves", configureServer: serveMoves, configurePreviewServer: serveMoves }],
  build: { outDir: "dist", sourcemap: false },
});
