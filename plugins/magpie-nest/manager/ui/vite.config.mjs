import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const UI_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(UI_DIR, "../src");

/**
 * The browser data layer (bridge, transports, view models) stays plain ES
 * modules served by the plugin service under /lib/** — see
 * `manager/src/server/http.js`. Those modules own the network policy, so the
 * React bundle must import them at runtime instead of inlining them: a bundle
 * that contains `fetch(` would blur the "the page never talks to the network
 * directly" boundary the asset contract asserts.
 *
 * Dev serves the real files from `manager/src`; the build keeps the specifier
 * verbatim so the shipped page resolves `/lib/**` against the service root.
 */
function nestExternalLib() {
  const MARKER = "lib/";
  let command = "build";
  return {
    name: "nest-external-lib",
    enforce: "pre",
    configResolved(config) {
      command = config.command;
    },
    resolveId(source) {
      const markerAt = source.indexOf(MARKER);
      if (markerAt === -1) return null;
      const prefix = source.slice(0, markerAt);
      if (prefix !== "./" && prefix !== "../") return null;
      const relative = source.slice(markerAt + MARKER.length);
      if (!relative || relative.includes("..")) return null;
      if (command === "serve") {
        const file = path.resolve(SRC_DIR, relative);
        if (existsSync(file)) return file;
        return null;
      }
      return { id: `./lib/${relative}`, external: true };
    },
  };
}

/**
 * The shipped HTML keeps the exact asset contract the plugin tests assert:
 * one classic script (the Host bridge) and one module entry, both relative to
 * the service root, plus one stylesheet. Vite's default output adds
 * `crossorigin` and a module preload polyfill; both are stripped here.
 */
function nestHtmlContract() {
  return {
    name: "nest-html-contract",
    enforce: "post",
    transformIndexHtml(html) {
      return html
        .replace(/<link rel="stylesheet"[^>]*href="\.\/styles\.css"[^>]*>/, '<link rel="stylesheet" href="./styles.css">')
        .replace(/<script type="module"[^>]*src="\.\/app\.js"[^>]*><\/script>/, '<script type="module" src="./app.js"></script>')
        .replace(/<script[^>]*src="\.\.\/bridge\.js"[^>]*><\/script>/, '<script src="../bridge.js"></script>');
    },
  };
}

/**
 * The Nest Manager page ships as plain static files next to the plugin
 * service, so the build keeps the historical asset names (`app.js`,
 * `styles.css`) that `src/server/http.js` serves and that the package
 * `files` whitelist ships.
 *
 * `base: "./"` keeps every URL relative: the same build works from the
 * loopback service root and from the Host plugin path. `minify: false` keeps
 * function names and expression text readable in the shipped bundle — the
 * asset contract greps for them, and the Owner asked for a build that is
 * debuggable.
 */
export default defineConfig({
  base: "./",
  plugins: [react(), nestExternalLib(), nestHtmlContract()],
  build: {
    outDir: "../web",
    emptyOutDir: true,
    modulePreload: false,
    minify: false,
    sourcemap: false,
    rollupOptions: {
      output: {
        format: "es",
        entryFileNames: "app.js",
        chunkFileNames: "app-[name].js",
        manualChunks(id) {
          if (id.includes("node_modules")) return "react";
          return null;
        },
        assetFileNames: (info) => (info.name?.endsWith(".css") ? "styles.css" : "assets/[name][extname]"),
      },
    },
  },
});
