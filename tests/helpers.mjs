import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, "..");
export const CLI_BIN = path.join(REPO_ROOT, "bin", "shipgraphic.mjs");

// Capture browser paths and LD_LIBRARY_PATH BEFORE isolating HOME and XDG_CONFIG_HOME to os.tmpdir().
const INITIAL_HOME = process.env.HOME || os.homedir();
export const RESOLVED_PLAYWRIGHT_BROWSERS_PATH =
  process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(INITIAL_HOME, ".cache", "ms-playwright");
export const INITIAL_LD_LIBRARY_PATH = process.env.LD_LIBRARY_PATH || "";

function isExecutable(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function discoverTestChromeBinary() {
  if (process.env.CHROME_PATH && isExecutable(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  if (fs.existsSync(RESOLVED_PLAYWRIGHT_BROWSERS_PATH)) {
    const dirs = fs
      .readdirSync(RESOLVED_PLAYWRIGHT_BROWSERS_PATH)
      .filter((d) => d.startsWith("chromium-") || d.startsWith("chromium_headless_shell-"))
      .sort()
      .reverse();
    const relCandidates = [
      ["chrome-linux64", "chrome"],
      ["chrome-linux", "chrome"],
      ["chrome-headless-shell-linux64", "chrome-headless-shell"],
      ["chrome-headless-shell-linux", "chrome-headless-shell"],
      ["chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"],
      ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"],
      ["chrome-win64", "chrome.exe"]
    ];
    for (const dir of dirs) {
      for (const rel of relCandidates) {
        const candidate = path.join(RESOLVED_PLAYWRIGHT_BROWSERS_PATH, dir, ...rel);
        if (isExecutable(candidate)) {
          return candidate;
        }
      }
    }
  }
  const pathDirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const binName of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    for (const dir of pathDirs) {
      const candidate = path.join(dir, binName);
      if (isExecutable(candidate)) {
        return candidate;
      }
    }
  }
  return "";
}

export const RESOLVED_CHROME_PATH = discoverTestChromeBinary();

export function createTempWorkspace(prefix = "shipgraphic-test-") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const home = path.join(root, "home");
  const xdg = path.join(root, "xdg");
  const cwd = path.join(root, "cwd");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(xdg, { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  return {
    root,
    home,
    xdg,
    cwd,
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };
}

export function buildIsolatedEnv(ws, extraEnv = {}) {
  const env = {
    ...process.env,
    HOME: ws.home,
    XDG_CONFIG_HOME: ws.xdg,
    PLAYWRIGHT_BROWSERS_PATH: RESOLVED_PLAYWRIGHT_BROWSERS_PATH,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "ShipGraphic Test",
    GIT_AUTHOR_EMAIL: "shipgraphic@example.test",
    GIT_COMMITTER_NAME: "ShipGraphic Test",
    GIT_COMMITTER_EMAIL: "shipgraphic@example.test"
  };
  if (RESOLVED_CHROME_PATH) {
    env.CHROME_PATH = RESOLVED_CHROME_PATH;
  }
  if (INITIAL_LD_LIBRARY_PATH) {
    env.LD_LIBRARY_PATH = INITIAL_LD_LIBRARY_PATH;
  }
  delete env.OSS_FORBIDDEN_PATTERNS;
  delete env.SHIPGRAPHIC_TEST_NODE_VERSION;
  delete env.SHIPGRAPHIC_NO_SANDBOX;

  for (const [key, value] of Object.entries(extraEnv)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }
  return env;
}

export function runCli(ws, args = [], { cwd = ws.cwd, extraEnv = {}, input = undefined, timeout = 60_000 } = {}) {
  return spawnSync(process.execPath, [CLI_BIN, ...args], {
    cwd,
    encoding: "utf8",
    input,
    timeout,
    maxBuffer: 32 * 1024 * 1024,
    env: buildIsolatedEnv(ws, extraEnv)
  });
}

export function parsePngDimensions(buf) {
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!Buffer.isBuffer(buf) || buf.length < 24 || !buf.subarray(0, 8).equals(pngSig)) {
    throw new Error("Invalid PNG signature");
  }
  const chunkType = buf.subarray(12, 16).toString("ascii");
  if (chunkType !== "IHDR") {
    throw new Error(`Expected IHDR chunk first, got ${chunkType}`);
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20)
  };
}
