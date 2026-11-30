import path from "node:path";
import { crx } from "@crxjs/vite-plugin";
import { defineConfig } from "vite";
import zip from "vite-plugin-zip-pack";
import manifest from "./manifest.config.js";
import pkg from "./package.json" with { type: "json" };

const { name, version } = pkg;

export default defineConfig({
  resolve: {
    alias: {
      "@": `${path.resolve(import.meta.dirname, "src")}`,
    },
  },
  build: {
    // Prevent vite from putting unnecesary pollyfils.
    target: "chrome158",
    modulePreload: false,
  },
  plugins: [crx({ manifest }), zip({ outDir: "release", outFileName: `crx-${name}-${version}.zip` })],
  server: {
    cors: {
      origin: [/chrome-extension:\/\//],
    },
  },
});
