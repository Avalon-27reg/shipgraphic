import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getEmbeddedMontserratCss } from "./render.mjs";
import { RuntimeRenderError, isSafeOutputId } from "./validate.mjs";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isExecutableFile(candidate) {
  if (!candidate) return false;
  try {
    const st = fs.statSync(candidate);
    if (!st.isFile()) return false;
    if (process.platform !== "win32") {
      fs.accessSync(candidate, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function searchPlaywrightCache(cacheRoot) {
  if (!cacheRoot || !fs.existsSync(cacheRoot)) return null;
  let entries;
  try {
    entries = fs
      .readdirSync(cacheRoot)
      .filter((d) => d.startsWith("chromium-") || d.startsWith("chromium_headless_shell-"))
      .sort()
      .reverse();
  } catch {
    return null;
  }
  const relCandidates = [
    ["chrome-linux64", "chrome"],
    ["chrome-linux", "chrome"],
    ["chrome-headless-shell-linux64", "chrome-headless-shell"],
    ["chrome-headless-shell-linux", "chrome-headless-shell"],
    [
      "chrome-mac-arm64",
      "Google Chrome for Testing.app",
      "Contents",
      "MacOS",
      "Google Chrome for Testing"
    ],
    ["chrome-mac", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"],
    ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"],
    ["chrome-win64", "chrome.exe"],
    ["chrome-win", "chrome.exe"]
  ];
  for (const dir of entries) {
    for (const rel of relCandidates) {
      const candidate = path.join(cacheRoot, dir, ...rel);
      if (isExecutableFile(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function searchPuppeteerCache(cacheRoot) {
  if (!cacheRoot || !fs.existsSync(cacheRoot)) return null;
  for (const family of ["chrome", "chrome-headless-shell"]) {
    const familyDir = path.join(cacheRoot, family);
    if (!fs.existsSync(familyDir)) continue;
    let versions = [];
    try {
      versions = fs.readdirSync(familyDir).sort().reverse();
    } catch {
      continue;
    }
    const relCandidates = [
      ["chrome-linux64", "chrome"],
      ["chrome-headless-shell-linux64", "chrome-headless-shell"],
      [
        "chrome-mac-arm64",
        "Google Chrome for Testing.app",
        "Contents",
        "MacOS",
        "Google Chrome for Testing"
      ],
      ["chrome-mac-x64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"],
      ["chrome-win64", "chrome.exe"]
    ];
    for (const ver of versions) {
      for (const rel of relCandidates) {
        const candidate = path.join(familyDir, ver, ...rel);
        if (isExecutableFile(candidate)) {
          return candidate;
        }
      }
    }
  }
  return null;
}

export function resolveChromeBinary(explicitChromePath = null) {
  const browserHelp = [
    "Install Google Chrome / Chromium or cache a headless browser via:",
    "  npx playwright install chromium",
    "Or pass --chrome-path /path/to/chrome (or set CHROME_PATH)."
  ].join("\n");

  // 1. --chrome-path CLI flag (fail closed if explicitly provided as empty/whitespace or missing)
  if (explicitChromePath !== null && explicitChromePath !== undefined) {
    const trimmed = String(explicitChromePath).trim();
    if (!trimmed) {
      throw new RuntimeRenderError(`Flag --chrome-path must not be empty.\n${browserHelp}`);
    }
    const resolved = path.resolve(trimmed);
    if (isExecutableFile(resolved)) {
      return resolved;
    }
    throw new RuntimeRenderError(
      `Chrome/Chromium binary specified via --chrome-path was not found or is not executable: ${explicitChromePath}\n${browserHelp}`
    );
  }

  // 2. process.env.CHROME_PATH (fail closed if explicitly set and missing)
  const envChrome = (process.env.CHROME_PATH || "").trim();
  if (envChrome) {
    const resolved = path.resolve(envChrome);
    if (isExecutableFile(resolved)) {
      return resolved;
    }
    throw new RuntimeRenderError(
      `Chrome/Chromium binary specified via CHROME_PATH was not found or is not executable: ${envChrome}\n${browserHelp}`
    );
  }

  // 3. OS system binaries (PATH + standard OS install directories)
  const pathDirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  const binNames =
    process.platform === "win32"
      ? ["chrome.exe", "msedge.exe"]
      : ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];

  for (const binName of binNames) {
    for (const dir of pathDirs) {
      const candidate = path.join(dir, binName);
      if (isExecutableFile(candidate)) {
        return candidate;
      }
    }
  }

  const osCandidates =
    process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Chromium.app/Contents/MacOS/Chromium"
        ]
      : process.platform === "win32"
        ? [
            path.join(process.env.PROGRAMFILES || "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
            path.join(
              process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)",
              "Google",
              "Chrome",
              "Application",
              "chrome.exe"
            ),
            path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe")
          ]
        : [
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser"
          ];

  for (const candidate of osCandidates) {
    if (isExecutableFile(candidate)) {
      return candidate;
    }
  }

  // 4. Local Playwright and Puppeteer browser caches
  const homeDir = process.env.HOME || os.homedir();
  const explicitPwPath = (process.env.PLAYWRIGHT_BROWSERS_PATH || "").trim();
  const pwRoots = explicitPwPath
    ? [path.resolve(explicitPwPath)]
    : [
        path.join(homeDir, ".cache", "ms-playwright"),
        ...(process.platform === "darwin"
          ? [path.join(homeDir, "Library", "Caches", "ms-playwright")]
          : []),
        ...(process.platform === "win32" && process.env.LOCALAPPDATA
          ? [path.join(process.env.LOCALAPPDATA, "ms-playwright")]
          : [])
      ];

  for (const root of pwRoots) {
    const hit = searchPlaywrightCache(root);
    if (hit) return hit;
  }

  const puppeteerRoot = (process.env.PUPPETEER_CACHE_DIR || "").trim()
    ? path.resolve(process.env.PUPPETEER_CACHE_DIR.trim())
    : path.join(homeDir, ".cache", "puppeteer");
  const pupHit = searchPuppeteerCache(puppeteerRoot);
  if (pupHit) return pupHit;

  throw new RuntimeRenderError(`No Chrome or Chromium browser found for PNG rendering.\n${browserHelp}`);
}

function buildBrowserEnv() {
  const env = { ...process.env };
  const homeDir = process.env.HOME || os.homedir();
  const localSyslibsFile = path.join(homeDir, ".cache", "chromium-syslibs", ".ldpath");
  try {
    if (fs.existsSync(localSyslibsFile)) {
      const extraLd = fs.readFileSync(localSyslibsFile, "utf8").trim();
      if (extraLd) {
        env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH ? `${extraLd}:${env.LD_LIBRARY_PATH}` : extraLd;
      }
    }
  } catch {
    // Keep inherited LD_LIBRARY_PATH if optional .ldpath cache is unreadable
  }
  return env;
}

function isSandboxFailure(stderrText) {
  return /No usable sandbox|SUID sandbox|namespace sandbox|setuid_sandbox|zygote_host_impl_linux/i.test(
    stderrText
  );
}

function buildPngCaptureHtml(inlineSvg, fontCss) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; connect-src 'none';"><style>
${fontCss}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#ffffff}
#box{display:inline-block;background:#ffffff;padding:16px}
#box svg{display:block}
#box svg,#box svg *{font-family:"Montserrat",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif !important}
</style><body><div id="box">${inlineSvg}</div></body></html>`;
}

export function createCdpClient(wsUrl) {
  if (typeof globalThis.WebSocket !== "function") {
    throw new RuntimeRenderError("Built-in global WebSocket is unavailable; Node.js >= 22.4.0 is required.");
  }

  return new Promise((resolve, reject) => {
    const ws = new globalThis.WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const eventListeners = new Map();
    const eventWaiters = new Set();
    let closed = false;

    const failAllPending = (err) => {
      for (const { reject: rej, timer } of pending.values()) {
        clearTimeout(timer);
        rej(err);
      }
      pending.clear();
      for (const waiter of eventWaiters) {
        clearTimeout(waiter.timer);
        waiter.off();
        waiter.reject(err);
      }
      eventWaiters.clear();
    };

    ws.addEventListener("open", () => {
      resolve({
        send(method, params = {}, sessionId = undefined, timeoutMs = 20_000) {
          if (closed) {
            return Promise.reject(new RuntimeRenderError(`CDP connection closed before ${method}`));
          }
          const id = nextId++;
          const payload = sessionId ? { id, sessionId, method, params } : { id, method, params };
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              pending.delete(id);
              rej(new RuntimeRenderError(`CDP command timed out (${method})`));
            }, timeoutMs);
            pending.set(id, { resolve: res, reject: rej, timer });
            ws.send(JSON.stringify(payload));
          });
        },
        on(method, handler) {
          if (!eventListeners.has(method)) {
            eventListeners.set(method, new Set());
          }
          eventListeners.get(method).add(handler);
          return () => eventListeners.get(method)?.delete(handler);
        },
        waitForEvent(method, sessionId, timeoutMs = 15_000) {
          if (closed) {
            return Promise.reject(new RuntimeRenderError(`CDP connection closed before waiting for ${method}`));
          }
          return new Promise((res, rej) => {
            const waiter = {
              timer: null,
              off: () => {},
              reject: rej
            };
            waiter.off = this.on(method, (params, msgSessionId) => {
              if (sessionId && msgSessionId !== sessionId) return;
              clearTimeout(waiter.timer);
              eventWaiters.delete(waiter);
              waiter.off();
              res(params);
            });
            waiter.timer = setTimeout(() => {
              eventWaiters.delete(waiter);
              waiter.off();
              rej(new RuntimeRenderError(`Timed out waiting for CDP event ${method}`));
            }, timeoutMs);
            eventWaiters.add(waiter);
          });
        },
        close() {
          closed = true;
          failAllPending(new RuntimeRenderError("CDP WebSocket closed"));
          try {
            ws.close();
          } catch (closeErr) {
            void closeErr;
          }
        }
      });
    });

    ws.addEventListener("message", (event) => {
      let msg;
      try {
        const text = typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8");
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (typeof msg.id === "number") {
        const entry = pending.get(msg.id);
        if (!entry) return;
        clearTimeout(entry.timer);
        pending.delete(msg.id);
        if (msg.error) {
          entry.reject(new RuntimeRenderError(`CDP ${msg.error.message || "error"}`));
        } else {
          entry.resolve(msg.result || {});
        }
        return;
      }
      if (msg.method && eventListeners.has(msg.method)) {
        for (const fn of eventListeners.get(msg.method)) {
          fn(msg.params || {}, msg.sessionId);
        }
      }
    });

    ws.addEventListener("error", () => {
      const err = new RuntimeRenderError(`Failed to connect to Chromium DevTools WebSocket (${wsUrl})`);
      failAllPending(err);
      reject(err);
    });

    ws.addEventListener("close", () => {
      closed = true;
      failAllPending(new RuntimeRenderError("Chromium DevTools WebSocket closed unexpectedly"));
    });
  });
}

function terminateProcessTree(child) {
  if (!child || !child.pid) return Promise.resolve();
  const pid = child.pid;

  const tryKill = (targetPid, signal) => {
    try {
      process.kill(targetPid, signal);
    } catch {
      // Process already exited
    }
  };

  if (process.platform !== "win32") {
    tryKill(-pid, "SIGKILL");
  }
  tryKill(pid, "SIGKILL");

  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 1500);
    child.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function removeTempProfileDir(profileDir) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
      if (!fs.existsSync(profileDir)) {
        return;
      }
    } catch {
      // Retry while Chromium crashpad sub-process releases directory handles
    }
    await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
  }
}

function launchChromiumForCdp(chromeBin, profileDir, useNoSandbox) {
  const isHeadlessShell = path.basename(chromeBin).toLowerCase().includes("headless-shell");
  const args = [
    isHeadlessShell ? "--headless" : "--headless=new",
    "--remote-debugging-port=0",
    "--remote-allow-origins=*",
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-sync",
    "--disable-extensions",
    "--disable-default-apps",
    "--disable-component-update",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--hide-scrollbars",
    "--mute-audio",
    ...(useNoSandbox ? ["--no-sandbox", "--disable-setuid-sandbox"] : []),
    "about:blank"
  ];

  const child = spawn(chromeBin, args, {
    env: buildBrowserEnv(),
    detached: process.platform !== "win32",
    stdio: ["ignore", "ignore", "pipe"]
  });

  const wsPromise = new Promise((resolve, reject) => {
    let stderrBuf = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        new RuntimeRenderError(
          `Timed out waiting for headless Chromium DevTools endpoint (${chromeBin}).\n${stderrBuf.slice(-600)}`
        )
      );
    }, 15_000);

    child.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString("utf8");
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s\r\n]+)/);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve(m[1]);
      }
    });

    child.once("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new RuntimeRenderError(`Failed to spawn Chromium (${chromeBin}): ${err.message}`));
    });

    child.once("close", (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!useNoSandbox && isSandboxFailure(stderrBuf)) {
        reject(
          new RuntimeRenderError(
            "Headless Chromium failed to initialize its Linux sandbox on this host. Re-run with --no-sandbox or set SHIPGRAPHIC_NO_SANDBOX=1."
          )
        );
        return;
      }
      reject(
        new RuntimeRenderError(
          `Headless Chromium exited before opening DevTools (code=${code ?? "null"}, signal=${signal ?? "null"}).\n${stderrBuf.trim().slice(-600)}`
        )
      );
    });
  });

  return { child, wsPromise };
}

export async function renderPngsWithCdp(
  items,
  {
    outDir,
    scale = 2,
    chromePath = null,
    noSandbox = false,
    fontCss = getEmbeddedMontserratCss(),
    onLog = () => {}
  }
) {
  const chromeBin = resolveChromeBinary(chromePath);
  const useNoSandbox = Boolean(noSandbox) || process.env.SHIPGRAPHIC_NO_SANDBOX === "1";

  // Validate outDir can be created as a directory BEFORE spawning or writing PNGs
  try {
    fs.mkdirSync(outDir, { recursive: true });
    if (!fs.statSync(outDir).isDirectory()) {
      throw new RuntimeRenderError(`Output path is not a directory: ${outDir}`);
    }
  } catch (err) {
    if (err instanceof RuntimeRenderError) throw err;
    throw new RuntimeRenderError(
      `Cannot prepare output directory "${outDir}": ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "shipgraphic-cdp-"));
  const blockedUrls = [];
  let child = null;
  let cdp = null;

  try {
    const launched = launchChromiumForCdp(chromeBin, profileDir, useNoSandbox);
    child = launched.child;
    const wsUrl = await launched.wsPromise;
    cdp = await createCdpClient(wsUrl);

    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });

    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("DOM.enable", {}, sessionId);
    await cdp.send("Emulation.setScriptExecutionDisabled", { value: true }, sessionId);
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      {
        width: 1400,
        height: 900,
        deviceScaleFactor: scale,
        mobile: false
      },
      sessionId
    );

    cdp.on("Fetch.requestPaused", (params, evtSessionId) => {
      if (evtSessionId !== sessionId) return;
      const reqUrl = String(params.request?.url || "");
      const isAllowed = reqUrl === "about:blank" || reqUrl.startsWith("data:");
      if (isAllowed) {
        cdp.send("Fetch.continueRequest", { requestId: params.requestId }, sessionId).catch(() => {});
      } else {
        blockedUrls.push(reqUrl);
        cdp
          .send(
            "Fetch.failRequest",
            { requestId: params.requestId, errorReason: "BlockedByClient" },
            sessionId
          )
          .catch(() => {});
      }
    });
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] }, sessionId);

    const frameTree = await cdp.send("Page.getFrameTree", {}, sessionId);
    const frameId = frameTree?.frameTree?.frame?.id;
    if (!frameId) {
      throw new RuntimeRenderError("Failed to obtain primary frameId from Chromium CDP");
    }

    for (const item of items) {
      const html = buildPngCaptureHtml(item.svg, fontCss);
      const loadFired = cdp.waitForEvent("Page.loadEventFired", sessionId, 15_000);
      loadFired.catch(() => undefined);
      await cdp.send("Page.setDocumentContent", { frameId, html }, sessionId);
      await loadFired;
      // Allow Blink layout + embedded @font-face data-URI rasterization to settle
      await new Promise((r) => setTimeout(r, 60));

      const docRes = await cdp.send("DOM.getDocument", { depth: 3 }, sessionId);
      const rootNodeId = docRes?.root?.nodeId;
      if (!rootNodeId) {
        throw new RuntimeRenderError(`Failed to inspect DOM document for "${item.id}"`);
      }
      const boxQuery = await cdp.send(
        "DOM.querySelector",
        { nodeId: rootNodeId, selector: "#box" },
        sessionId
      );
      const boxNodeId = boxQuery?.nodeId;
      if (!boxNodeId) {
        throw new RuntimeRenderError(`Failed to locate #box container for "${item.id}"`);
      }
      const boxModelRes = await cdp.send("DOM.getBoxModel", { nodeId: boxNodeId }, sessionId);
      const border = boxModelRes?.model?.border;
      if (!Array.isArray(border) || border.length < 8) {
        throw new RuntimeRenderError(`Failed to measure bounding box for "${item.id}"`);
      }

      const clipX = Math.max(0, Math.floor(Math.min(border[0], border[6])));
      const clipY = Math.max(0, Math.floor(Math.min(border[1], border[3])));
      const clipWidth = Math.max(1, Math.ceil(Math.max(border[2], border[4]) - clipX));
      const clipHeight = Math.max(1, Math.ceil(Math.max(border[5], border[7]) - clipY));

      const shot = await cdp.send(
        "Page.captureScreenshot",
        {
          format: "png",
          clip: {
            x: clipX,
            y: clipY,
            width: clipWidth,
            height: clipHeight,
            scale: 1
          },
          captureBeyondViewport: true
        },
        sessionId,
        30_000
      );

      const pngBuf = Buffer.from(String(shot?.data || ""), "base64");
      if (pngBuf.length < 24 || !pngBuf.subarray(0, 8).equals(PNG_SIGNATURE)) {
        throw new RuntimeRenderError(`Chromium returned invalid PNG data for "${item.id}"`);
      }

      if (!isSafeOutputId(item.id)) {
        throw new RuntimeRenderError(`Refusing to write unsafe PNG filename id "${item.id}"`);
      }
      const resolvedOutDir = path.resolve(outDir);
      const finalPath = path.resolve(resolvedOutDir, `${item.id}.png`);
      if (path.dirname(finalPath) !== resolvedOutDir) {
        throw new RuntimeRenderError(`PNG output path escaped target directory: ${item.id}`);
      }
      const tmpPath = path.join(resolvedOutDir, `.${item.id}.${process.pid}.png.tmp`);
      try {
        fs.writeFileSync(tmpPath, pngBuf);
        fs.renameSync(tmpPath, finalPath);
      } catch (err) {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {
          // Best-effort cleanup of temp file
        }
        throw new RuntimeRenderError(
          `Failed to write PNG "${finalPath}": ${err instanceof Error ? err.message : String(err)}`
        );
      }
      onLog(`[png] ${finalPath} (${clipWidth * scale}x${clipHeight * scale}px)`);
    }

    return { blockedUrls, chromeBin };
  } finally {
    if (cdp) {
      cdp.close();
    }
    await terminateProcessTree(child);
    await removeTempProfileDir(profileDir);
  }
}
