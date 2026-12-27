"use strict";

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");

function detectVersion() {
  if (process.env.VERCEL_GIT_COMMIT_SHA) {
    return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7);
  }
  try {
    const sha = execSync("git rev-parse --short HEAD", { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
    if (sha) return sha;
  } catch (err) {
    // Fallback below
  }
  return new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 12);
}

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

const version = detectVersion();
const cacheName = "bounty-ludo-" + version;

if (fs.existsSync(DIST)) {
  fs.rmSync(DIST, { recursive: true, force: true });
}
fs.mkdirSync(DIST, { recursive: true });

const itemsToCopy = [
  "index.html",
  "styles.css",
  "config.js",
  "engine.js",
  "ai.js",
  "sound.js",
  "board.js",
  "ui.js",
  "app.js",
  "version.js",
  "manifest.json",
  "sw.js",
  "tests.html",
  "fonts",
  "icons",
  "sounds"
];

for (const item of itemsToCopy) {
  const src = path.join(ROOT, item);
  if (!fs.existsSync(src)) {
    throw new Error("Missing required asset: " + item);
  }
  copyRecursive(src, path.join(DIST, item));
}

// Stamp automatic version into dist/version.js
const versionJs =
  "(function (root) {\n" +
  '  "use strict";\n' +
  "  root.APP_VERSION = " + JSON.stringify(version) + ";\n" +
  '})(typeof window !== "undefined" ? window : globalThis);\n';
fs.writeFileSync(path.join(DIST, "version.js"), versionJs, "utf8");

// Stamp automatic cache version into dist/sw.js (never edit manually!)
const swPath = path.join(DIST, "sw.js");
const swSrc = fs.readFileSync(swPath, "utf8");
const swStamped = swSrc.replace(
  /var CACHE_VERSION = "[^"]+";/,
  "var CACHE_VERSION = " + JSON.stringify(cacheName) + ";"
);
if (swStamped === swSrc) {
  throw new Error("Failed to stamp CACHE_VERSION in dist/sw.js");
}
fs.writeFileSync(swPath, swStamped, "utf8");

console.log("Built dist/ for Bounty Ludo — version:", version, "| cache:", cacheName);
