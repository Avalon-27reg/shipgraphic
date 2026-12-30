import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { REPO_ROOT, buildIsolatedEnv, createTempWorkspace } from "./helpers.mjs";

let ws;

before(() => {
  ws = createTempWorkspace("shipgraphic-tarball-");
});

after(() => {
  ws?.cleanup();
});

test("skills/shipgraphic complies with agentskills.io frontmatter, references/SYNTAX.md, and safe GitHub npx invocation", () => {
  const skillPath = path.join(REPO_ROOT, "skills", "shipgraphic", "SKILL.md");
  const refPath = path.join(REPO_ROOT, "skills", "shipgraphic", "references", "SYNTAX.md");
  const openAiPath = path.join(REPO_ROOT, "skills", "shipgraphic", "agents", "openai.yaml");

  assert.ok(fs.existsSync(skillPath), "Missing skills/shipgraphic/SKILL.md");
  assert.ok(fs.existsSync(refPath), "Missing skills/shipgraphic/references/SYNTAX.md");
  assert.ok(fs.existsSync(openAiPath), "Missing skills/shipgraphic/agents/openai.yaml");

  const raw = fs.readFileSync(skillPath, "utf8");
  const fmMatch = /^---\n([\s\S]*?)\n---\n/.exec(raw);
  assert.ok(fmMatch, "SKILL.md must start with YAML frontmatter");
  assert.match(fmMatch[1], /^name:\s*shipgraphic\s*$/m);
  assert.match(fmMatch[1], /^description:\s*\S+/m);

  assert.match(raw, /npx --yes skills add Avalon-27reg\/shipgraphic/);
  assert.match(raw, /npx --yes github:Avalon-27reg\/shipgraphic/);
  assert.doesNotMatch(raw, /npx(?:\s+--yes)?\s+shipgraphic\b/, "Must not advertise unpublished short npx shipgraphic");

  // Exact match between docs/SYNTAX.md and skills/shipgraphic/references/SYNTAX.md
  assert.equal(
    fs.readFileSync(refPath, "utf8"),
    fs.readFileSync(path.join(REPO_ROOT, "docs", "SYNTAX.md"), "utf8"),
    "skills/shipgraphic/references/SYNTAX.md must match docs/SYNTAX.md"
  );
});

test("npm pack tarball enforces strict files whitelist and runs zero-dependency CLI from an empty directory outside git", () => {
  const packDir = path.join(ws.root, "pack");
  const unpackDir = path.join(ws.root, "unpacked");
  const emptyUserCwd = path.join(ws.root, "empty-user-cwd");
  fs.mkdirSync(packDir, { recursive: true });
  fs.mkdirSync(unpackDir, { recursive: true });
  fs.mkdirSync(emptyUserCwd, { recursive: true });

  const packRes = spawnSync("npm", ["pack", "--pack-destination", packDir], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: buildIsolatedEnv(ws)
  });
  assert.equal(packRes.status, 0, `npm pack failed: ${packRes.stderr}`);
  const tgzName = packRes.stdout.trim().split("\n").pop().trim();
  const tgzPath = path.join(packDir, tgzName);
  assert.ok(fs.existsSync(tgzPath), `Tarball not found: ${tgzPath}`);

  const listRes = spawnSync("tar", ["-tzf", tgzPath], { encoding: "utf8" });
  assert.equal(listRes.status, 0);
  const entries = listRes.stdout.trim().split("\n");

  for (const required of [
    "package/package.json",
    "package/LICENSE",
    "package/CREDITS.md",
    "package/README.md",
    "package/README.ru.md",
    "package/README.zh-CN.md",
    "package/README.es.md",
    "package/bin/shipgraphic.mjs",
    "package/src/cli.mjs",
    "package/src/render.mjs",
    "package/src/validate.mjs",
    "package/src/png-cdp.mjs",
    "package/vendor/antv-infographic-ssr.mjs",
    "package/vendor/antv-licenses.json",
    "package/vendor/THIRD_PARTY_NOTICES.txt",
    "package/assets/fonts/OFL.txt",
    "package/assets/fonts/montserrat-cyrillic-wght.woff2",
    "package/assets/fonts/montserrat-latin-wght.woff2",
    "package/docs/SYNTAX.md",
    "package/docs/SYNTAX.ru.md",
    "package/skills/shipgraphic/SKILL.md",
    "package/skills/shipgraphic/references/SYNTAX.md",
    "package/skills/shipgraphic/agents/openai.yaml",
    "package/examples/en/funnel.dsl",
    "package/examples/ru/funnel.dsl"
  ]) {
    assert.ok(entries.includes(required), `Missing required tarball entry: ${required}`);
  }

  for (const forbiddenPrefix of [
    "package/.oss-policy.json",
    "package/.npmrc",
    "package/.githooks/",
    "package/scripts/",
    "package/tests/",
    "package/CLAUDE.md",
    "package/AGENTS.md"
  ]) {
    assert.equal(
      entries.some((e) => e === forbiddenPrefix || e.startsWith(forbiddenPrefix)),
      false,
      `Forbidden entry leaked into npm tarball: ${forbiddenPrefix}`
    );
  }

  const untarRes = spawnSync("tar", ["-xzf", tgzPath, "-C", unpackDir], { encoding: "utf8" });
  assert.equal(untarRes.status, 0);

  // Notice: ZERO node_modules symlinked or installed in unpackDir!
  const pkgRoot = path.join(unpackDir, "package");
  assert.equal(fs.existsSync(path.join(pkgRoot, "node_modules")), false);

  const cliRes = spawnSync(
    process.execPath,
    [
      path.join(pkgRoot, "bin", "shipgraphic.mjs"),
      "render",
      "--example",
      "funnel",
      "--format",
      "svg,html",
      "--out",
      "./out"
    ],
    {
      cwd: emptyUserCwd,
      encoding: "utf8",
      env: buildIsolatedEnv(ws, {
        CHROME_PATH: "/nonexistent-chrome-bin",
        PLAYWRIGHT_BROWSERS_PATH: "/nonexistent-pw"
      })
    }
  );
  assert.equal(cliRes.status, 0, `Unpacked zero-dep CLI failed:\n${cliRes.stdout}\n${cliRes.stderr}`);

  const outSvg = path.join(emptyUserCwd, "out", "funnel.svg");
  const outHtml = path.join(emptyUserCwd, "out", "index.html");
  assert.ok(fs.existsSync(outSvg), "Expected ./out/funnel.svg in empty working directory");
  assert.ok(fs.existsSync(outHtml), "Expected ./out/index.html in empty working directory");
  assert.match(fs.readFileSync(outSvg, "utf8"), /<svg\b/);
  assert.match(fs.readFileSync(outHtml, "utf8"), /Content-Security-Policy/);
});
