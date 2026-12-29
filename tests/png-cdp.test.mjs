import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import { RESOLVED_CHROME_PATH, createTempWorkspace, parsePngDimensions, runCli } from "./helpers.mjs";

let ws;

before(() => {
  ws = createTempWorkspace("shipgraphic-png-cdp-");
});

after(() => {
  ws?.cleanup();
});

function listShipgraphicTempProfiles() {
  const tmp = os.tmpdir();
  return fs.readdirSync(tmp).filter((name) => name.startsWith("shipgraphic-cdp-"));
}

function listShipgraphicChromiumProcesses() {
  const res = spawnSync("ps", ["-eo", "pid,args"], { encoding: "utf8" });
  if (res.status !== 0) return [];
  return res.stdout
    .split("\n")
    .filter((line) => line.includes("shipgraphic-cdp-") && !line.includes("ps -eo"));
}

test("CDP PNG renderer produces crisp @2x PNG including tall diagrams > 1200px (IHDR height > 2400) with 0 leaked processes or profiles", () => {
  assert.ok(RESOLVED_CHROME_PATH, "Expected Chromium binary on test machine");
  const profilesBefore = new Set(listShipgraphicTempProfiles());

  // 1. Standard built-in funnel example -> PNG @2x
  const funnelOut = path.join(ws.root, "funnel-png");
  const funnelRes = runCli(ws, [
    "render",
    "--example",
    "funnel",
    "--lang",
    "ru",
    "--format",
    "png",
    "--scale",
    "2",
    "--no-sandbox",
    "--out",
    funnelOut
  ]);
  assert.equal(funnelRes.status, 0, `Funnel PNG render failed:\n${funnelRes.stdout}\n${funnelRes.stderr}`);
  const funnelPngPath = path.join(funnelOut, "funnel.png");
  assert.ok(fs.existsSync(funnelPngPath), "Missing funnel.png");
  const funnelDims = parsePngDimensions(fs.readFileSync(funnelPngPath));
  assert.ok(funnelDims.width > 600, `Expected funnel PNG width > 600, got ${funnelDims.width}`);
  assert.ok(funnelDims.height > 400, `Expected funnel PNG height > 400, got ${funnelDims.height}`);

  // 2. Tall vertical roadmap diagram (> 1200px CSS height -> IHDR height > 2400px at --scale 2)
  const tallDslPath = path.join(ws.root, "tall-roadmap.dsl");
  const steps = Array.from({ length: 16 }, (_, idx) => [
    `    - label Milestone ${String(idx + 1).padStart(2, "0")} - Production Readiness Gate`,
    `      desc Automated verification stage ${idx + 1} with deterministic offline replay and rollback check`
  ]).flat();
  fs.writeFileSync(
    tallDslPath,
    [
      "infographic sequence-roadmap-vertical-simple",
      "data",
      "  title Multi-Quarter Platform Delivery Roadmap",
      "  desc Sixteen sequential stages exceeding 1200 CSS pixels in vertical height",
      "  items",
      ...steps
    ].join("\n"),
    "utf8"
  );

  const tallOut = path.join(ws.root, "tall-png");
  const tallRes = runCli(ws, [
    "render",
    tallDslPath,
    "--format",
    "png",
    "--scale",
    "2",
    "--no-sandbox",
    "--out",
    tallOut
  ]);
  assert.equal(tallRes.status, 0, `Tall PNG render failed:\n${tallRes.stdout}\n${tallRes.stderr}`);

  const tallPngPath = path.join(tallOut, "tall-roadmap.png");
  assert.ok(fs.existsSync(tallPngPath), "Missing tall-roadmap.png");
  const tallDims = parsePngDimensions(fs.readFileSync(tallPngPath));
  assert.ok(tallDims.width > 600, `Expected tall PNG width > 600, got ${tallDims.width}`);
  assert.ok(
    tallDims.height > 2400,
    `Expected tall PNG IHDR height > 2400 with captureBeyondViewport: true at --scale 2, got ${tallDims.height}`
  );

  const profilesAfter = listShipgraphicTempProfiles().filter((p) => !profilesBefore.has(p));
  assert.deepEqual(profilesAfter, [], "Expected 0 leftover shipgraphic-cdp-* profile directories");
  assert.deepEqual(listShipgraphicChromiumProcesses(), [], "Expected 0 leftover shipgraphic-cdp-* Chromium processes");
});

test("CDP Fetch.requestPaused blocks external HTTP/HTTPS/file requests inside headless Chromium and cleans up on error", async () => {
  const { renderPngsWithCdp } = await import("../src/png-cdp.mjs");
  const profilesBefore = new Set(listShipgraphicTempProfiles());

  let incomingHttpHits = 0;
  const server = http.createServer((_req, res) => {
    incomingHttpHits += 1;
    res.writeHead(200, { "Content-Type": "image/png" });
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  try {
    const outDir = path.join(ws.root, "cdp-fetch-block");
    fs.mkdirSync(outDir, { recursive: true });
    const svgWithExternalImage = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="0 0 480 240">',
      '  <rect width="480" height="240" fill="#f5f7fb"/>',
      `  <image href="http://127.0.0.1:${port}/canary.png" x="10" y="10" width="64" height="64"/>`,
      '  <text x="90" y="50" font-size="20" fill="#101521">Offline CDP Guard</text>',
      "</svg>"
    ].join("\n");

    const result = await renderPngsWithCdp(
      [{ id: "guarded", svg: svgWithExternalImage }],
      {
        outDir,
        scale: 2,
        chromePath: RESOLVED_CHROME_PATH,
        noSandbox: true
      }
    );

    assert.equal(incomingHttpHits, 0, "Chromium must block external HTTP subresources via Fetch.failRequest");
    assert.ok(
      result.blockedUrls.some((u) => u.includes(`127.0.0.1:${port}/canary.png`)),
      "Expected canary URL in blockedUrls telemetry"
    );
    const pngPath = path.join(outDir, "guarded.png");
    assert.ok(fs.existsSync(pngPath));
    const dims = parsePngDimensions(fs.readFileSync(pngPath));
    assert.ok(dims.width >= 960 && dims.height >= 480);

    // Trigger an intentional error path (unwritable target directory) and verify 0 leaked processes/profiles
    await assert.rejects(() =>
      renderPngsWithCdp([{ id: "bad", svg: svgWithExternalImage }], {
        outDir: path.join(pngPath, "not-a-directory"),
        scale: 1,
        chromePath: RESOLVED_CHROME_PATH,
        noSandbox: true
      })
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  const profilesAfter = listShipgraphicTempProfiles().filter((p) => !profilesBefore.has(p));
  assert.deepEqual(profilesAfter, [], "Expected 0 leftover temp profiles after error");
  assert.deepEqual(listShipgraphicChromiumProcesses(), [], "Expected 0 leftover Chromium processes after error");
});

test("resolveChromeBinary fails closed on explicit empty or whitespace chromePath without falling back to system browsers", async () => {
  const { resolveChromeBinary } = await import("../src/png-cdp.mjs");
  assert.throws(() => resolveChromeBinary(""), /empty|--chrome-path/i);
  assert.throws(() => resolveChromeBinary("   "), /empty|--chrome-path/i);
});

test("sanitized standalone .svg and index.html execute 0 JS and make 0 HTTP requests when opened directly in JS-enabled Chromium", async () => {
  assert.ok(RESOLVED_CHROME_PATH, "Expected Chromium binary on test machine");
  const { renderSpecs } = await import("../src/render.mjs");

  const httpHits = [];
  const server = http.createServer((req, res) => {
    httpHits.push(req.url);
    res.writeHead(200);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  const padI = "\u0130".repeat(32);
  const fiveImport = `@\\5c 5c 5c 5c 69 mport "${base}/5layer.css";`;
  const fiveUrl = `.box{background:\\5c 5c 5c 5c 75 rl("${base}/5layer.png")}`;
  const hostileIcon = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg" xmlns:h="http://www.w3.org/1999/xhtml" xmlns:x="http://www.w3.org/1999/xlink" viewBox="0 0 24 24">`,
    `<style>/*${padI}*/${fiveImport} ${fiveUrl} .i1{background-image:image-set("${base}/iset.png" 1x)} .i2{background-image:-webkit-image-set("${base}/wiset.png" 1x)}</style>`,
    `<script>window.__xss=1;fetch("${base}/js-plain")</script>`,
    `<s:script>window.__xss=2;fetch("${base}/js-s")</s:script>`,
    `<h:script>window.__xss=3;fetch("${base}/js-h")</h:script>`,
    `<s:style>@import "${base}/s-style.css";</s:style>`,
    `<desc><style/>@import "${base}/desc-style.css";</style></desc>`,
    `</g a=1"><script>window.__xss=4;fetch("${base}/js-desync")</script><b a=">`,
    `<!--><script>window.__xss=5;fetch("${base}/js-c1")</script>-->`,
    `<!-- --!><script>window.__xss=6;fetch("${base}/js-c2")</script> -->`,
    `<foreignObject width="20" height="20"><div xmlns="http://www.w3.org/1999/xhtml" style="&commat;import '${base}/entity.css';background:image-set('${base}/div-iset.png' 1x)"><![CDATA[><script>window.__xss=7;fetch("${base}/js-cdata")</script><meta http-equiv="refresh" content="0;url=${base}/meta">]]><img srcset="${base}/srcset.png 1x" imagesrcset="${base}/isrcset.png 1x"/><table background="${base}/tbg.png"><tr><td>ok</td></tr></table><form action="${base}/form"><input/></form></div></foreignObject>`,
    `<feImage href="${base}/fe.png"/><use xlink:href="${base}/use.svg#x"/><a x:href="javascript:window.__xss=8"><circle cx="12" cy="12" r="8"/></a>`,
    `</svg>`
  ].join("");

  const dslPath = path.join(ws.root, "live-browser-probe.dsl");
  const outDir = path.join(ws.root, "live-browser-probe-out");
  fs.writeFileSync(
    dslPath,
    [
      "infographic list-grid-badge-card",
      "data",
      "  title Browser Security Probe",
      "  items",
      "    - label oncall=primary",
      "      desc online=24/7",
      `      icon ${hostileIcon}`
    ].join("\n"),
    "utf8"
  );

  await renderSpecs({ inputPath: dslPath, formats: new Set(["svg", "html"]), outDir });

  const profileDir = fs.mkdtempSync(path.join(ws.root, "browser-probe-r2-"));
  const child = spawn(
    RESOLVED_CHROME_PATH,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--remote-debugging-port=0",
      "--remote-allow-origins=*",
      `--user-data-dir=${profileDir}`,
      "about:blank"
    ],
    { detached: process.platform !== "win32", stdio: ["ignore", "ignore", "pipe"] }
  );

  let wsConn = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = "";
      child.stderr.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s\r\n]+)/);
        if (m) resolve(m[1]);
      });
      child.once("close", () => reject(new Error(`Chromium exited early: ${buf}`)));
    });

    wsConn = new globalThis.WebSocket(wsUrl);
    await new Promise((resolve) => wsConn.addEventListener("open", resolve));
    let nextId = 1;
    const pending = new Map();
    wsConn.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg.result);
        pending.delete(msg.id);
      }
    });
    const send = (method, params = {}, sessionId = undefined) =>
      new Promise((resolve) => {
        const id = nextId++;
        pending.set(id, resolve);
        wsConn.send(
          JSON.stringify(sessionId ? { id, sessionId, method, params } : { id, method, params })
        );
      });

    // Deliberately leave JS execution ENABLED and network UNBLOCKED to test standalone artifact safety
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Page.enable", {}, sessionId);
    await send("Runtime.enable", {}, sessionId);

    for (const targetFile of [
      path.join(outDir, "live-browser-probe.svg"),
      path.join(outDir, "index.html")
    ]) {
      await send("Page.navigate", { url: pathToFileURL(targetFile).href }, sessionId);
      await new Promise((r) => setTimeout(r, 350));
      const evalRes = await send(
        "Runtime.evaluate",
        { expression: "typeof window.__xss", returnByValue: true },
        sessionId
      );
      assert.equal(
        evalRes?.result?.value,
        "undefined",
        `JS executed inside ${path.basename(targetFile)}`
      );
      assert.deepEqual(
        httpHits,
        [],
        `Unexpected HTTP request(s) from ${path.basename(targetFile)}: ${httpHits.join(", ")}`
      );
    }
  } finally {
    if (wsConn) {
      try {
        wsConn.close();
      } catch {
        // Ignore socket close race
      }
    }
    try {
      if (process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
      process.kill(child.pid, "SIGKILL");
    } catch {
      // Already exited
    }
    await new Promise((r) => setTimeout(r, 80));
    fs.rmSync(profileDir, { recursive: true, force: true });
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Round 3 Blocker 2 live Chromium probe: entity-encoded @import/url() and 'R&D' in <svg><style> plus nested <?xml?> yield 0 HTTP hits and 0 XML <parsererror>", async () => {
  assert.ok(RESOLVED_CHROME_PATH, "Expected Chromium binary on test machine");
  const { buildGalleryHtml, sanitizeSvg } = await import("../src/render.mjs");

  const httpHits = [];
  const server = http.createServer((req, res) => {
    httpHits.push(req.url);
    res.writeHead(200);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  const dirtySvg = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">',
    `  <style>&#64;import "${base}/a.css"; &#x40;import "${base}/b.css"; &commat;import "${base}/e.css"; @im&sol;&ast;c&ast;&sol;port "${base}/f.css"; .r1 { fill: &#117;rl("${base}/c.svg#x"); } .r2 { background: &#92;75 rl("${base}/d.png"); } .r3::after { content: "R&D"; }</style>`,
    '  <g><?xml version="1.0"?><circle cx="50" cy="50" r="20" fill="#2347d6"/></g>',
    "</svg>"
  ].join("\n");

  const outDir = path.join(ws.root, "r3-style-entity-probe");
  fs.mkdirSync(outDir, { recursive: true });
  const standaloneSvg = sanitizeSvg(dirtySvg, { inline: false });
  const inlineSvg = sanitizeSvg(dirtySvg, { inline: true });
  const svgFile = path.join(outDir, "probe.svg");
  const htmlFile = path.join(outDir, "index.html");
  fs.writeFileSync(svgFile, standaloneSvg + "\n", "utf8");
  fs.writeFileSync(
    htmlFile,
    buildGalleryHtml({
      items: [{ id: "probe", caption: "Probe", template: "custom", source: "dsl", inlineSvg }],
      title: "Probe",
      lang: "en"
    }),
    "utf8"
  );

  const profileDir = fs.mkdtempSync(path.join(ws.root, "browser-probe-r3-"));
  const child = spawn(
    RESOLVED_CHROME_PATH,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--remote-debugging-port=0",
      "--remote-allow-origins=*",
      `--user-data-dir=${profileDir}`,
      "about:blank"
    ],
    { detached: process.platform !== "win32", stdio: ["ignore", "ignore", "pipe"] }
  );

  let wsConn = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = "";
      child.stderr.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s\r\n]+)/);
        if (m) resolve(m[1]);
      });
      child.once("close", () => reject(new Error(`Chromium exited early: ${buf}`)));
    });

    wsConn = new globalThis.WebSocket(wsUrl);
    await new Promise((resolve) => wsConn.addEventListener("open", resolve));
    let nextId = 1;
    const pending = new Map();
    wsConn.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg.result);
        pending.delete(msg.id);
      }
    });
    const send = (method, params = {}, sessionId = undefined) =>
      new Promise((resolve) => {
        const id = nextId++;
        pending.set(id, resolve);
        wsConn.send(
          JSON.stringify(sessionId ? { id, sessionId, method, params } : { id, method, params })
        );
      });

    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Page.enable", {}, sessionId);
    await send("Runtime.enable", {}, sessionId);

    for (const targetFile of [svgFile, htmlFile]) {
      await send("Page.navigate", { url: pathToFileURL(targetFile).href }, sessionId);
      await new Promise((r) => setTimeout(r, 350));
      const domCheck = await send(
        "Runtime.evaluate",
        {
          expression:
            "JSON.stringify({ hasParserError: document.querySelector('parsererror') !== null, circles: document.querySelectorAll('circle').length })",
          returnByValue: true
        },
        sessionId
      );
      const parsed = JSON.parse(domCheck?.result?.value || "{}");
      assert.equal(
        parsed.hasParserError,
        false,
        `XML <parsererror> detected in ${path.basename(targetFile)}`
      );
      assert.equal(parsed.circles, 1, `Expected <circle> in DOM for ${path.basename(targetFile)}`);
      assert.deepEqual(
        httpHits,
        [],
        `Unexpected HTTP request(s) from ${path.basename(targetFile)}: ${httpHits.join(", ")}`
      );
    }
  } finally {
    if (wsConn) {
      try {
        wsConn.close();
      } catch {
        // Ignore close race
      }
    }
    try {
      if (process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
      process.kill(child.pid, "SIGKILL");
    } catch {
      // Already exited
    }
    await new Promise((r) => setTimeout(r, 80));
    fs.rmSync(profileDir, { recursive: true, force: true });
    await new Promise((resolve) => server.close(resolve));
  }
});
