import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { isLicenseAllowed } from "../scripts/oss-hygiene-check.mjs";
import { REPO_ROOT, buildIsolatedEnv, createTempWorkspace } from "./helpers.mjs";

let ws;

before(() => {
  ws = createTempWorkspace("shipgraphic-hygiene-");
});

after(() => {
  ws?.cleanup();
});

const SKIP_DIRS = new Set(["node_modules", ".git", "out"]);

function listRepoTextFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listRepoTextFiles(abs));
    } else if (entry.isFile() && !/\.(?:woff2|png|tgz)$/i.test(entry.name)) {
      out.push(abs);
    }
  }
  return out;
}

test("zero runtime dependencies, ignore-scripts, 100% vendor license coverage in CREDITS.md, and 0 host paths", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
  assert.deepEqual(pkg.dependencies, {}, "dependencies must be strictly empty {}");
  assert.equal(pkg.engines?.node, ">=22.4.0");
  assert.equal(pkg.devDependencies?.esbuild, "0.28.2");

  const npmrc = fs.readFileSync(path.join(REPO_ROOT, ".npmrc"), "utf8");
  assert.match(npmrc, /^ignore-scripts=true\s*$/m, ".npmrc must enforce ignore-scripts=true");

  const licensesPath = path.join(REPO_ROOT, "vendor", "antv-licenses.json");
  const vendorBundlePath = path.join(REPO_ROOT, "vendor", "antv-infographic-ssr.mjs");
  const creditsPath = path.join(REPO_ROOT, "CREDITS.md");
  assert.ok(fs.existsSync(licensesPath), "Missing vendor/antv-licenses.json");
  assert.ok(fs.existsSync(vendorBundlePath), "Missing vendor/antv-infographic-ssr.mjs");
  assert.ok(fs.existsSync(creditsPath), "Missing CREDITS.md");

  const licenseMap = JSON.parse(fs.readFileSync(licensesPath, "utf8"));
  const credits = fs.readFileSync(creditsPath, "utf8");
  const licenseGroups = Object.entries(licenseMap);
  assert.ok(licenseGroups.length >= 1, "vendor/antv-licenses.json must not be empty");

  let totalBundledPackages = 0;
  for (const [spdx, pkgs] of licenseGroups) {
    assert.equal(isLicenseAllowed(spdx), true, `Disallowed license group in vendor bundle: ${spdx}`);
    assert.ok(Array.isArray(pkgs) && pkgs.length > 0, `Empty package list for license ${spdx}`);
    for (const item of pkgs) {
      totalBundledPackages += 1;
      assert.ok(item.name && item.version && item.license, `Incomplete license record: ${JSON.stringify(item)}`);
      assert.equal(isLicenseAllowed(item.license), true, `Disallowed package license: ${item.name} (${item.license})`);
      assert.ok(
        credits.includes(item.name),
        `CREDITS.md is missing attribution for bundled package ${item.name}`
      );
    }
  }
  assert.ok(totalBundledPackages >= 10, `Expected >= 10 bundled packages from metafile, got ${totalBundledPackages}`);
  assert.match(credits, /Montserrat/);
  assert.match(credits, /SIL Open Font License/);
  assert.match(credits, /ShipSense/);
  assert.match(credits, /addyosmani\/agent-skills/);

  const homeRe = new RegExp("/" + "home/|/" + "Users/|infographic" + "-studio", "i");
  for (const dirName of ["vendor", "scripts", "src", "bin"]) {
    for (const file of listRepoTextFiles(path.join(REPO_ROOT, dirName))) {
      const content = fs.readFileSync(file, "utf8");
      assert.equal(
        homeRe.test(content),
        false,
        `Forbidden host/donor path found in ${path.relative(REPO_ROOT, file)}`
      );
    }
  }
});

test("0 U+2014 em-dashes repo-wide, 0 Cyrillic in EN files, and 100% 4-language README structural parity", () => {
  const allTextFiles = listRepoTextFiles(REPO_ROOT);
  assert.ok(allTextFiles.length >= 25);
  for (const file of allTextFiles) {
    const rel = path.relative(REPO_ROOT, file);
    const text = fs.readFileSync(file, "utf8");
    assert.equal(text.includes("\u2014"), false, `Forbidden U+2014 em-dash found in ${rel}`);
  }

  const noCyrillicFiles = [
    ...listRepoTextFiles(path.join(REPO_ROOT, "examples", "en")),
    path.join(REPO_ROOT, "docs", "SYNTAX.md"),
    ...listRepoTextFiles(path.join(REPO_ROOT, "skills"))
  ];
  assert.ok(noCyrillicFiles.length >= 9);
  for (const file of noCyrillicFiles) {
    const text = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(
      text,
      /[\u0400-\u04FF]/,
      `Forbidden Cyrillic character found in ${path.relative(REPO_ROOT, file)}`
    );
  }

  const readmes = ["README.md", "README.ru.md", "README.zh-CN.md", "README.es.md"];
  const structures = [];
  for (const name of readmes) {
    const abs = path.join(REPO_ROOT, name);
    assert.ok(fs.existsSync(abs), `Missing ${name}`);
    const text = fs.readFileSync(abs, "utf8");

    assert.match(text, /ShipGraphic/);
    assert.match(text, /https:\/\/github\.com\/Avalon-27reg\/shipsense/);
    assert.match(text, /https:\/\/github\.com\/Avalon-27reg\/shipqueue/);
    assert.match(text, /ShipBench/);
    assert.match(text, /Founder-Mastery/);
    assert.match(text, /Local-Agent-Kit/);
    assert.match(text, /npx --yes github:Avalon-27reg\/shipgraphic/);
    assert.match(text, /npx --yes skills add Avalon-27reg\/shipgraphic/);
    assert.doesNotMatch(text, /npx(?:\s+--yes)?\s+shipgraphic\b/, `${name} must not advertise bare npx shipgraphic`);
    assert.doesNotMatch(
      text,
      /https:\/\/github\.com\/Avalon-27reg\/(?:ship-bench|founder-mastery|shipgraphic|local-agent-kit)/i,
      `${name} must not link to unreleased companion repo URLs before Phase 5`
    );

    if (name !== "README.ru.md") {
      const bodyWithoutSwitcher = text.split("\n").slice(1).join("\n");
      assert.doesNotMatch(bodyWithoutSwitcher, /[\u0400-\u04FF]/, `${name} body must contain 0 Cyrillic`);
    }

    const h2Count = (text.match(/^##\s+/gm) || []).length;
    const fenceCount = (text.match(/^```/gm) || []).length;
    const hasQuickNav = /^\[.+\]\(#.+\)\s+·\s+\[.+\]\(#.+\)/m.test(text);
    assert.ok(hasQuickNav, `${name} must include top quick-navigation anchor bar`);
    structures.push({ name, h2Count, fenceCount });
  }

  for (const item of structures) {
    assert.equal(
      item.h2Count,
      structures[0].h2Count,
      `${item.name} h2 count (${item.h2Count}) differs from README.md (${structures[0].h2Count})`
    );
    assert.equal(
      item.fenceCount,
      structures[0].fenceCount,
      `${item.name} code fence count (${item.fenceCount}) differs from README.md (${structures[0].fenceCount})`
    );
  }
});

test("floor-guard --self-check and oss-hygiene-check --licenses-json pass on synthetic dictionary", () => {
  const hygieneScript = path.join(REPO_ROOT, "scripts", "oss-hygiene-check.mjs");
  const floorScript = path.join(REPO_ROOT, "scripts", "floor-guard.mjs");
  const policyPath = path.join(REPO_ROOT, ".oss-policy.json");
  const licensesPath = path.join(REPO_ROOT, "vendor", "antv-licenses.json");

  const selfCheck = spawnSync(process.execPath, [floorScript, "--self-check"], {
    cwd: ws.cwd,
    encoding: "utf8",
    env: buildIsolatedEnv(ws)
  });
  assert.equal(selfCheck.status, 0, `floor-guard --self-check failed: ${selfCheck.stderr}`);

  const synthRepo = path.join(ws.root, "synth-repo");
  fs.mkdirSync(synthRepo, { recursive: true });
  const env = buildIsolatedEnv(ws);
  spawnSync("git", ["init", "-q", "-b", "main"], { cwd: synthRepo, env });
  fs.copyFileSync(policyPath, path.join(synthRepo, ".oss-policy.json"));
  fs.writeFileSync(
    path.join(synthRepo, "package.json"),
    JSON.stringify({ name: "synth-shipgraphic", version: "1.0.0", license: "MIT", dependencies: {} }, null, 2),
    "utf8"
  );
  fs.writeFileSync(path.join(synthRepo, "index.mjs"), 'export const ok = "clean";\n', "utf8");
  spawnSync("git", ["add", "--", ".oss-policy.json", "package.json", "index.mjs"], { cwd: synthRepo, env });
  spawnSync("git", ["commit", "-qm", "init"], { cwd: synthRepo, env });

  const missingPriv = spawnSync(
    process.execPath,
    [hygieneScript, "--root", synthRepo, "--policy", ".oss-policy.json", "--require-private-patterns"],
    { cwd: synthRepo, encoding: "utf8", env }
  );
  assert.equal(missingPriv.status, 1);

  const privDir = path.join(ws.xdg, "shipsense");
  fs.mkdirSync(privDir, { recursive: true });
  fs.writeFileSync(path.join(privDir, "private-patterns.txt"), "SYNTHETIC_PRIVATE_BRAND_MARKER\n", "utf8");

  const cleanRes = spawnSync(
    process.execPath,
    [
      hygieneScript,
      "--root",
      synthRepo,
      "--full-history",
      "--policy",
      ".oss-policy.json",
      "--require-private-patterns",
      "--licenses-json",
      licensesPath
    ],
    { cwd: synthRepo, encoding: "utf8", env }
  );
  assert.equal(cleanRes.status, 0, `Expected clean synthetic repo, got:\n${cleanRes.stderr}`);

  fs.writeFileSync(path.join(synthRepo, "leak.txt"), "has SYNTHETIC_PRIVATE_BRAND_MARKER inside\n", "utf8");
  const dirtyRes = spawnSync(
    process.execPath,
    [hygieneScript, "--root", synthRepo, "--policy", ".oss-policy.json", "--require-private-patterns"],
    { cwd: synthRepo, encoding: "utf8", env }
  );
  assert.equal(dirtyRes.status, 1);
});
