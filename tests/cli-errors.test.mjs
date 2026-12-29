import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { createTempWorkspace, runCli } from "./helpers.mjs";

let ws;

before(() => {
  ws = createTempWorkspace("shipgraphic-errors-");
});

after(() => {
  ws?.cleanup();
});

function assertFastExit2(res, outDir, label) {
  assert.equal(res.status, 2, `[${label}] expected exit 2, got ${res.status}\nstderr: ${res.stderr}`);
  assert.ok(res.stderr.trim().length > 0, `[${label}] expected non-empty diagnostic on stderr`);
  assert.equal(
    res.stderr.includes("\n    at "),
    false,
    `[${label}] stderr must not dump a raw JS stack trace:\n${res.stderr}`
  );
  if (outDir) {
    assert.equal(fs.existsSync(outDir), false, `[${label}] failed validation must create 0 output directories/files`);
  }
}

test("Node < 22.4.0 fails closed with exit 2 and clear diagnostic", () => {
  for (const oldVer of ["22.3.0", "20.12.2"]) {
    const outDir = path.join(ws.root, `old-node-${oldVer}`);
    const res = runCli(ws, ["render", "--example", "funnel", "--out", outDir], {
      extraEnv: { SHIPGRAPHIC_TEST_NODE_VERSION: oldVer }
    });
    assertFastExit2(res, outDir, `node-${oldVer}`);
    assert.match(res.stderr, /22\.4\.0/);
  }
});

test("invalid CLI invocations, flags, empty inputs, and broken DSL/JSON fail in < 1s with exit 2 and 0 files", () => {
  const emptyFile = path.join(ws.root, "empty.dsl");
  fs.writeFileSync(emptyFile, "   \n  ", "utf8");

  const emptyDir = path.join(ws.root, "no-specs-dir");
  fs.mkdirSync(emptyDir, { recursive: true });
  fs.writeFileSync(path.join(emptyDir, "notes.md"), "# not a spec\n", "utf8");

  const brokenDslUnknownTpl = path.join(ws.root, "unknown-tpl.dsl");
  fs.writeFileSync(
    brokenDslUnknownTpl,
    "infographic totally-nonexistent-template-xyz\ndata\n  items\n    - label One\n",
    "utf8"
  );

  const brokenDslNoData = path.join(ws.root, "no-data.dsl");
  fs.writeFileSync(brokenDslNoData, "infographic sequence-funnel-simple\n", "utf8");

  const brokenDslBadKey = path.join(ws.root, "bad-key.dsl");
  fs.writeFileSync(
    brokenDslBadKey,
    "infographic sequence-funnel-simple\nunknown_root_block\n  foo bar\n",
    "utf8"
  );

  const brokenJson = path.join(ws.root, "broken.json");
  fs.writeFileSync(brokenJson, "{ invalid json ", "utf8");

  const traversalJson = path.join(ws.root, "traversal.json");
  fs.writeFileSync(
    traversalJson,
    JSON.stringify({
      id: "../escaped-output",
      template: "sequence-steps-simple",
      data: { items: [{ label: "Step 1" }] }
    }),
    "utf8"
  );

  const duplicateIdJson = path.join(ws.root, "dup-id.json");
  fs.writeFileSync(
    duplicateIdJson,
    JSON.stringify([
      { id: "same-slug", template: "sequence-steps-simple", data: { items: [{ label: "A" }] } },
      { id: "same-slug", template: "sequence-steps-simple", data: { items: [{ label: "B" }] } }
    ]),
    "utf8"
  );

  const cases = [
    { name: "no-args", args: [] },
    { name: "unknown-subcommand", args: ["deploy"] },
    { name: "unknown-flag", args: ["render", "--example", "funnel", "--allow-remote-assets"] },
    { name: "missing-input-and-example", args: ["render"] },
    { name: "both-input-and-example", args: ["render", emptyFile, "--example", "funnel"] },
    { name: "nonexistent-path", args: ["render", path.join(ws.root, "missing.dsl")] },
    { name: "unknown-example", args: ["render", "--example", "bogus"] },
    { name: "empty-file", args: ["render", emptyFile] },
    { name: "dir-without-specs", args: ["render", emptyDir] },
    { name: "invalid-format", args: ["render", "--example", "funnel", "--format", "pdf"] },
    { name: "invalid-lang", args: ["render", "--example", "funnel", "--lang", "de"] },
    { name: "scale-zero", args: ["render", "--example", "funnel", "--scale", "0"] },
    { name: "scale-five", args: ["render", "--example", "funnel", "--scale", "5"] },
    { name: "scale-nan", args: ["render", "--example", "funnel", "--scale", "abc"] },
    { name: "broken-dsl-unknown-tpl", args: ["render", brokenDslUnknownTpl] },
    { name: "broken-dsl-no-data", args: ["render", brokenDslNoData] },
    { name: "broken-dsl-bad-key", args: ["render", brokenDslBadKey] },
    { name: "broken-json", args: ["render", brokenJson] },
    { name: "path-traversal-json-id", args: ["render", traversalJson] },
    { name: "duplicate-json-id", args: ["render", duplicateIdJson] }
  ];

  for (const tc of cases) {
    const outDir = path.join(ws.root, `out-${tc.name}`);
    const args = tc.args[0] === "render" ? [...tc.args, "--out", outDir] : tc.args;
    const t0 = performance.now();
    const res = runCli(ws, args);
    const elapsedMs = performance.now() - t0;
    assertFastExit2(res, tc.args[0] === "render" ? outDir : null, tc.name);
    assert.ok(elapsedMs < 1000, `[${tc.name}] expected < 1000ms fail-fast, took ${Math.round(elapsedMs)}ms`);
  }
});

test("missing browser exits 1 with 0 empty PNGs on --format png, and saves valid SVG+HTML before exiting 1 on mixed --format svg,html,png", () => {
  const noBrowserEnv = {
    CHROME_PATH: "/nonexistent-chrome-bin",
    PLAYWRIGHT_BROWSERS_PATH: "/nonexistent-pw"
  };

  // Pure PNG format -> exit 1, 0 .png files
  const pngOnlyOut = path.join(ws.root, "png-only-no-browser");
  const pngRes = runCli(
    ws,
    ["render", "--example", "funnel", "--format", "png", "--out", pngOnlyOut],
    { extraEnv: noBrowserEnv }
  );
  assert.equal(pngRes.status, 1, `Expected exit 1 without browser, got ${pngRes.status}`);
  assert.match(pngRes.stderr, /chrome|chromium|playwright/i);
  if (fs.existsSync(pngOnlyOut)) {
    const pngFiles = fs.readdirSync(pngOnlyOut).filter((f) => f.endsWith(".png") || f.endsWith(".tmp"));
    assert.deepEqual(pngFiles, [], "Must leave 0 empty or partial .png files");
  }

  // Mixed format svg,html,png -> exit 1, valid .svg + index.html preserved, 0 .png files
  const mixedOut = path.join(ws.root, "mixed-no-browser");
  const mixedRes = runCli(
    ws,
    ["render", "--example", "funnel", "--format", "svg,html,png", "--out", mixedOut],
    { extraEnv: noBrowserEnv }
  );
  assert.equal(mixedRes.status, 1, `Expected exit 1 on mixed format without browser, got ${mixedRes.status}`);
  assert.match(mixedRes.stderr, /chrome|chromium|playwright/i);

  const svgFile = path.join(mixedOut, "funnel.svg");
  const htmlFile = path.join(mixedOut, "index.html");
  assert.ok(fs.existsSync(svgFile), "Mixed format must preserve valid funnel.svg");
  assert.ok(fs.existsSync(htmlFile), "Mixed format must preserve valid index.html");
  assert.match(fs.readFileSync(svgFile, "utf8"), /<svg\b/);
  assert.match(fs.readFileSync(htmlFile, "utf8"), /Content-Security-Policy/);

  const remainingPngs = fs.readdirSync(mixedOut).filter((f) => f.endsWith(".png") || f.endsWith(".tmp"));
  assert.deepEqual(remainingPngs, [], "Mixed format must leave 0 empty or broken .png files");

  // Linux sandbox failure without --no-sandbox prints exact --no-sandbox / SHIPGRAPHIC_NO_SANDBOX=1 hint
  if (process.platform !== "win32") {
    const fakeSandboxChrome = path.join(ws.root, "fake-sandbox-chrome.sh");
    fs.writeFileSync(
      fakeSandboxChrome,
      '#!/bin/sh\necho "FATAL:zygote_host_impl_linux.cc(127) No usable sandbox!" >&2\nexit 1\n',
      { mode: 0o755 }
    );
    const sandboxOut = path.join(ws.root, "sandbox-fail-out");
    const sbRes = runCli(ws, [
      "render",
      "--example",
      "funnel",
      "--format",
      "png",
      "--chrome-path",
      fakeSandboxChrome,
      "--out",
      sandboxOut
    ]);
    assert.equal(sbRes.status, 1);
    assert.match(sbRes.stderr, /--no-sandbox/);
    assert.match(sbRes.stderr, /SHIPGRAPHIC_NO_SANDBOX=1/);
    if (fs.existsSync(sandboxOut)) {
      const sbPngs = fs.readdirSync(sandboxOut).filter((f) => f.endsWith(".png"));
      assert.deepEqual(sbPngs, []);
    }
  }
});

test("input directory with subdirectory sub.dsl/ or broken symlink bad.dsl and empty --chrome-path fail fast with exit 2", () => {
  // 1. Directory containing a nested folder named sub.dsl/
  const dirWithSubdir = path.join(ws.root, "dir-with-sub-dsl");
  fs.mkdirSync(path.join(dirWithSubdir, "sub.dsl"), { recursive: true });
  const outSubdir = path.join(ws.root, "out-sub-dsl");
  const t0 = performance.now();
  const resSubdir = runCli(ws, ["render", dirWithSubdir, "--out", outSubdir]);
  assertFastExit2(resSubdir, outSubdir, "dir-with-sub.dsl-folder");
  assert.ok(performance.now() - t0 < 1000);

  // 2. Directory containing a broken symlink bad.dsl
  if (process.platform !== "win32") {
    const dirWithBrokenLink = path.join(ws.root, "dir-with-broken-symlink");
    fs.mkdirSync(dirWithBrokenLink, { recursive: true });
    fs.symlinkSync(path.join(dirWithBrokenLink, "missing-target.dsl"), path.join(dirWithBrokenLink, "bad.dsl"));
    const outBrokenLink = path.join(ws.root, "out-broken-symlink");
    const t1 = performance.now();
    const resBrokenLink = runCli(ws, ["render", dirWithBrokenLink, "--out", outBrokenLink]);
    assertFastExit2(resBrokenLink, outBrokenLink, "dir-with-broken-symlink");
    assert.ok(performance.now() - t1 < 1000);
  }

  // 3. Explicit empty or whitespace --chrome-path "" / "   "
  for (const [idx, badChrome] of ["", "   "].entries()) {
    const outEmptyChrome = path.join(ws.root, `out-empty-chrome-${idx}`);
    const t2 = performance.now();
    const resEmptyChrome = runCli(ws, [
      "render",
      "--example",
      "funnel",
      "--format",
      "png",
      "--chrome-path",
      badChrome,
      "--out",
      outEmptyChrome
    ]);
    assertFastExit2(resEmptyChrome, outEmptyChrome, `empty-chrome-path-${idx}`);
    assert.ok(performance.now() - t2 < 1000);
  }
});
