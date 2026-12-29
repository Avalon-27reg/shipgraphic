#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_LICENSES = new Set([
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "CC0-1.0",
  "CC-BY-4.0",
  "BlueOak-1.0.0",
  "Python-2.0",
  "Unlicense",
  "WTFPL"
]);

const BANNED_LICENSE_RE = /(?:^|[^A-Z])(?:AGPL|LGPL|GPL|SSPL|BUSL|UNKNOWN)(?:$|[^A-Z])/i;

const UNTRACKED_SKIP_SEGMENTS = new Set(["node_modules", ".next", "dist", ".git"]);

const SAFE_ENV_TEMPLATE_RE = /(?:^|\/)\.env\.(?:example|sample|template)$/i;
const SECRET_ENV_PATH_RE = /(?:^|\/)\.env(?:$|\.|\/)/i;
const SECRET_KEY_FILE_RE =
  /(?:^|\/)id_(?:rsa|ed25519|ecdsa|dsa)(?:$|\.)|\.(?:pem|key|p12|pfx)$|(?:^|\/)secrets\.(?:ya?ml|json)$/i;

function sanitizeRegexFlags(rawFlags = "") {
  if (typeof rawFlags !== "string") {
    throw new Error("Regex flags must be a string");
  }
  // Strip stateful 'g' and 'y' flags so .test() remains deterministic across lines.
  return rawFlags.replace(/[gy]/g, "");
}

function buildDefaultContentPatterns() {
  return [
    {
      name: "telegram_bot_token",
      regex: new RegExp("\\b\\d{8,10}:[A-Za-z0-9_-]{35}\\b")
    },
    {
      name: "github_token",
      regex: new RegExp("\\b(?:gh" + "[pousr]_|github_" + "pat_)[A-Za-z0-9_]{20,}\\b")
    },
    {
      name: "ai_api_key",
      regex: new RegExp(
        "\\b(?:sk-" +
          "ant-[A-Za-z0-9_-]{20,}|sk-(?:proj-|live-|svcacct-)?[A-Za-z0-9_-]{20,})\\b"
      )
    },
    {
      name: "slack_token",
      regex: new RegExp("\\bxox" + "[aboprs]-[A-Za-z0-9-]{10,}\\b")
    },
    {
      name: "aws_access_key",
      regex: new RegExp("\\b(?:AK" + "IA|AS" + "IA)[0-9A-Z]{16}\\b")
    },
    {
      name: "google_api_key",
      regex: new RegExp("\\bAI" + "za[0-9A-Za-z_-]{30,}\\b")
    },
    {
      name: "pem_private_key",
      regex: new RegExp("-----BEGIN [A-Z0-9 ]*" + "PRIVATE KEY-----")
    },
    {
      name: "jwt_token",
      regex: new RegExp(
        "\\bey" + "J[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\b"
      )
    }
  ];
}

function checkDefaultForbiddenPath(normalizedPath) {
  if (SECRET_ENV_PATH_RE.test(normalizedPath) && !SAFE_ENV_TEMPLATE_RE.test(normalizedPath)) {
    return "secret_env_file";
  }
  if (SECRET_KEY_FILE_RE.test(normalizedPath)) {
    return "secret_key_or_cert_file";
  }
  return null;
}

function shouldSkipTrackedOrHistoryPath(relPath) {
  const normalized = relPath.replace(/\\/g, "/");
  return normalized.split("/").includes(".git");
}

function shouldSkipUntrackedPath(relPath) {
  const normalized = relPath.replace(/\\/g, "/");
  return normalized.split("/").some((segment) => UNTRACKED_SKIP_SEGMENTS.has(segment));
}

function isBinaryBuffer(buf) {
  const sampleLen = Math.min(buf.length, 8192);
  for (let i = 0; i < sampleLen; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function scanPathRules(relPath, location, policyPathPatterns, extraPathContentPatterns = []) {
  const normalized = relPath.replace(/\\/g, "/");
  const findings = [];

  const builtinHit = checkDefaultForbiddenPath(normalized);
  if (builtinHit) {
    findings.push({
      kind: "PATH",
      location,
      line: 0,
      rule: builtinHit
    });
  }

  for (const pattern of policyPathPatterns) {
    if (pattern.regex.test(normalized)) {
      findings.push({
        kind: "PATH",
        location,
        line: 0,
        rule: pattern.name
      });
    }
  }

  for (const pattern of extraPathContentPatterns) {
    if (pattern.regex.test(normalized)) {
      findings.push({
        kind: "PATH",
        location,
        line: 0,
        rule: pattern.name
      });
    }
  }

  return findings;
}

function scanText(text, location, patterns) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    for (const pattern of patterns) {
      if (pattern.regex.test(line)) {
        findings.push({
          kind: "CONTENT",
          location,
          line: i + 1,
          rule: pattern.name
        });
      }
    }
  }
  return findings;
}

function runGit(rootDir, args, { allowExit1 = false } = {}) {
  const res = spawnSync("git", args, {
    cwd: rootDir,
    encoding: "buffer",
    maxBuffer: 64 * 1024 * 1024
  });
  if (res.error) {
    throw new Error(`git ${args.join(" ")} failed: ${res.error.message}`);
  }
  if (res.status !== 0 && !(allowExit1 && res.status === 1)) {
    const stderr = (res.stderr ?? Buffer.alloc(0)).toString("utf8").trim();
    throw new Error(`git ${args.join(" ")} exited with ${res.status}: ${stderr}`);
  }
  return res.stdout ?? Buffer.alloc(0);
}

function resolveGitRoot(rootDir, explicitRoot) {
  if (!fs.existsSync(rootDir)) {
    throw new Error(`Root directory does not exist: ${rootDir}`);
  }
  if (explicitRoot && !fs.existsSync(path.join(rootDir, ".git"))) {
    throw new Error(`Not a git repository (missing .git): ${rootDir}`);
  }
  const top = runGit(rootDir, ["rev-parse", "--show-toplevel"]).toString("utf8").trim();
  if (!top) {
    throw new Error(`Not inside a git repository: ${rootDir}`);
  }
  if (explicitRoot) {
    const realRoot = fs.realpathSync(rootDir);
    const realTop = fs.realpathSync(top);
    if (realRoot !== realTop) {
      throw new Error(`Directory is not a git repository root: ${rootDir}`);
    }
  }
  return top;
}

function unquoteGitPath(raw) {
  const trimmedTab = raw.replace(/\t$/, "");
  if (!trimmedTab.startsWith('"') || !trimmedTab.endsWith('"')) {
    return trimmedTab;
  }
  const bytes = [];
  const body = Buffer.from(trimmedTab.slice(1, -1), "utf8");
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] !== 0x5c) {
      bytes.push(body[i]);
      continue;
    }
    i += 1;
    const c = String.fromCharCode(body[i]);
    if (/[0-7]/.test(c)) {
      bytes.push(
        parseInt(String.fromCharCode(body[i], body[i + 1], body[i + 2]), 8)
      );
      i += 2;
    } else {
      const map = { n: 10, t: 9, r: 13, '"': 34, "\\": 92, a: 7, b: 8, f: 12, v: 11 };
      bytes.push(map[c] ?? c.charCodeAt(0));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function stripDiffPrefix(raw) {
  return unquoteGitPath(raw).replace(/^[ab]\//, "");
}

function scanWorkingTree(rootDir, contentPatterns, policyPathPatterns, extraPathPatterns) {
  const findings = [];
  const cachedRaw = runGit(rootDir, [
    "-c",
    "core.quotePath=false",
    "ls-files",
    "-z",
    "--cached"
  ]);
  const untrackedRaw = runGit(rootDir, [
    "-c",
    "core.quotePath=false",
    "ls-files",
    "-z",
    "--others",
    "--exclude-standard"
  ]);

  const cachedEntries = cachedRaw
    .toString("utf8")
    .split("\0")
    .filter((item) => item.length > 0);
  const untrackedEntries = untrackedRaw
    .toString("utf8")
    .split("\0")
    .filter((item) => item.length > 0);

  const entries = [];
  const seenPaths = new Set();

  for (const relPath of cachedEntries) {
    if (shouldSkipTrackedOrHistoryPath(relPath) || seenPaths.has(relPath)) continue;
    seenPaths.add(relPath);
    entries.push(relPath);
  }
  for (const relPath of untrackedEntries) {
    if (shouldSkipUntrackedPath(relPath) || seenPaths.has(relPath)) continue;
    seenPaths.add(relPath);
    entries.push(relPath);
  }

  for (const relPath of entries) {
    findings.push(
      ...scanPathRules(relPath, `worktree:${relPath}`, policyPathPatterns, extraPathPatterns)
    );

    const absPath = path.join(rootDir, relPath);
    let stat;
    try {
      stat = fs.lstatSync(absPath);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) {
      const linkTarget = fs.readlinkSync(absPath);
      findings.push(
        ...scanPathRules(
          linkTarget,
          `worktree-symlink:${relPath}`,
          policyPathPatterns,
          extraPathPatterns
        )
      );
      findings.push(
        ...scanText(linkTarget, `worktree-symlink:${relPath}`, contentPatterns)
      );
      continue;
    }
    if (!stat.isFile()) continue;

    const buf = fs.readFileSync(absPath);
    if (isBinaryBuffer(buf)) continue;
    findings.push(...scanText(buf.toString("utf8"), `worktree:${relPath}`, contentPatterns));
  }

  return findings;
}

function scanStagedChanges(rootDir, contentPatterns, policyPathPatterns, extraPathPatterns) {
  const findings = [];
  const gitCfg = [
    "-c",
    "core.quotePath=false",
    "-c",
    "color.ui=never",
    "-c",
    "color.diff=never",
    "-c",
    "diff.noprefix=false",
    "-c",
    "diff.mnemonicPrefix=false",
    "-c",
    "diff.relative=false"
  ];

  const stagedPathsRaw = runGit(rootDir, [
    ...gitCfg,
    "diff",
    "--cached",
    "--name-only",
    "-z",
    "--diff-filter=ACMRT"
  ]);
  const stagedPaths = stagedPathsRaw
    .toString("utf8")
    .split("\0")
    .filter((p) => p.length > 0);

  const stagedModes = new Map();
  if (stagedPaths.length > 0) {
    const lsStageRaw = runGit(rootDir, [...gitCfg, "ls-files", "--stage", "-z"]).toString("utf8");
    for (const entry of lsStageRaw.split("\0")) {
      if (!entry) continue;
      const tabIdx = entry.indexOf("\t");
      if (tabIdx === -1) continue;
      const mode = entry.slice(0, tabIdx).trim().split(/\s+/)[0] ?? "";
      const entryPath = entry.slice(tabIdx + 1);
      stagedModes.set(entryPath, mode);
    }
  }

  const skipDiffBodyFiles = new Set();
  for (const relPath of stagedPaths) {
    if (shouldSkipTrackedOrHistoryPath(relPath)) continue;
    findings.push(
      ...scanPathRules(relPath, `staged:${relPath}`, policyPathPatterns, extraPathPatterns)
    );
    const mode = stagedModes.get(relPath) ?? "";
    if (mode === "160000") {
      // Gitlink (submodule): commit reference lives in submodule repo, not as a local blob.
      skipDiffBodyFiles.add(relPath);
      continue;
    }
    const stagedBlob = runGit(rootDir, ["cat-file", "-p", `:${relPath}`]);
    if (mode === "120000") {
      const linkTarget = stagedBlob.toString("utf8");
      findings.push(
        ...scanPathRules(
          linkTarget,
          `staged-symlink:${relPath}`,
          policyPathPatterns,
          extraPathPatterns
        )
      );
      findings.push(...scanText(linkTarget, `staged-symlink:${relPath}`, contentPatterns));
      skipDiffBodyFiles.add(relPath);
      continue;
    }
    if (isBinaryBuffer(stagedBlob)) {
      skipDiffBodyFiles.add(relPath);
    }
  }

  const diffRaw = runGit(rootDir, [
    ...gitCfg,
    "diff",
    "--cached",
    "--no-color",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    "--unified=0",
    "--text",
    "--no-ext-diff",
    "--no-textconv",
    "--diff-filter=ACMRT"
  ]).toString("utf8");

  let currentFile = "";
  let inHeader = false;
  let newLine = 0;

  for (const line of diffRaw.split("\n")) {
    if (line.startsWith("diff ")) {
      inHeader = true;
      currentFile = "";
    } else if (line.startsWith("@@")) {
      inHeader = false;
      const m = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
      if (m) {
        newLine = Number(m[1]);
      }
    } else if (inHeader) {
      if (line.startsWith("+++ ")) {
        const nextFile = stripDiffPrefix(line.slice(4));
        currentFile = nextFile === "/dev/null" ? "" : nextFile;
      }
    } else if (line.startsWith("+")) {
      const lineNo = newLine;
      newLine += 1;
      if (
        !currentFile ||
        shouldSkipTrackedOrHistoryPath(currentFile) ||
        skipDiffBodyFiles.has(currentFile)
      ) {
        continue;
      }
      const content = line.slice(1);
      for (const pattern of contentPatterns) {
        if (pattern.regex.test(content)) {
          findings.push({
            kind: "CONTENT",
            location: `staged:${currentFile}`,
            line: lineNo,
            rule: pattern.name
          });
        }
      }
    }
  }

  return { findings, stagedSet: new Set(stagedPaths) };
}

function scanFullGitHistory(rootDir, contentPatterns, policyPathPatterns, extraPathPatterns) {
  const findings = [];
  const revListRaw = runGit(rootDir, ["rev-list", "--all"]).toString("utf8").trim();
  if (!revListRaw) {
    return findings;
  }

  const commits = revListRaw.split(/\r?\n/).filter(Boolean);
  const blobCache = new Map();

  for (const sha of commits) {
    const treeRaw = runGit(rootDir, [
      "-c",
      "core.quotePath=false",
      "ls-tree",
      "-r",
      "-z",
      sha
    ]).toString("utf8");
    const entries = treeRaw.split("\0").filter(Boolean);

    for (const entry of entries) {
      const tabIdx = entry.indexOf("\t");
      if (tabIdx === -1) continue;
      const meta = entry.slice(0, tabIdx).split(/\s+/);
      const relPath = entry.slice(tabIdx + 1);
      const mode = meta[0] ?? "";
      const objType = meta[1];
      const blobSha = meta[2];
      if (shouldSkipTrackedOrHistoryPath(relPath)) continue;

      findings.push(
        ...scanPathRules(relPath, `commit:${sha}:${relPath}`, policyPathPatterns, extraPathPatterns)
      );
      if (objType !== "blob" || !blobSha) continue;

      if (mode === "120000") {
        const linkTarget = runGit(rootDir, ["cat-file", "-p", blobSha]).toString("utf8");
        findings.push(
          ...scanPathRules(
            linkTarget,
            `commit-symlink:${sha}:${relPath}`,
            policyPathPatterns,
            extraPathPatterns
          )
        );
        findings.push(
          ...scanText(linkTarget, `commit-symlink:${sha}:${relPath}`, contentPatterns)
        );
        continue;
      }

      let blobFindings = blobCache.get(blobSha);
      if (blobFindings === undefined) {
        const buf = runGit(rootDir, ["cat-file", "-p", blobSha]);
        if (isBinaryBuffer(buf)) {
          blobFindings = [];
        } else {
          blobFindings = scanText(buf.toString("utf8"), blobSha, contentPatterns);
        }
        blobCache.set(blobSha, blobFindings);
      }

      for (const hit of blobFindings) {
        findings.push({
          kind: "CONTENT",
          location: `commit:${sha}:${relPath}`,
          line: hit.line,
          rule: hit.rule
        });
      }
    }
  }

  // Scan commit message bodies (%B) across all refs, deliberately excluding Author/Committer headers.
  const msgRaw = runGit(rootDir, ["log", "--all", "--format=%H%x1f%B%x1e"]).toString("utf8");
  for (const record of msgRaw.split("\x1e")) {
    const trimmed = record.trim();
    if (!trimmed) continue;
    const sepIdx = trimmed.indexOf("\x1f");
    if (sepIdx === -1) continue;
    const sha = trimmed.slice(0, sepIdx).trim();
    const message = trimmed.slice(sepIdx + 1);
    findings.push(...scanText(message, `commit-msg:${sha}`, contentPatterns));
  }

  return findings;
}

export function isLicenseAllowed(rawLicense) {
  if (typeof rawLicense !== "string") return false;
  const trimmed = rawLicense.trim();
  if (!trimmed) return false;
  if (BANNED_LICENSE_RE.test(trimmed)) return false;

  const cleaned = trimmed.replace(/[()]/g, " ").trim();
  const parts = cleaned
    .split(/\s+(?:OR|AND)\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) return false;
  return parts.every((part) => ALLOWED_LICENSES.has(part));
}

function checkProdLicensesFromJson(licensesJsonPath) {
  if (!fs.existsSync(licensesJsonPath)) {
    throw new Error(`License JSON file not found: ${licensesJsonPath}`);
  }
  const rawJson = fs.readFileSync(licensesJsonPath, "utf8");
  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(
      `Invalid JSON in license file: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Expected object map in --licenses-json");
  }

  const keys = Object.keys(parsed);
  if (keys.length === 0) {
    throw new Error("Empty license map returned (fail-closed)");
  }

  const violations = [];
  for (const [licenseKey, entries] of Object.entries(parsed)) {
    const pkgs = Array.isArray(entries) ? entries : [];
    const keyAllowed = isLicenseAllowed(licenseKey);

    for (const pkg of pkgs) {
      const pkgName =
        pkg && typeof pkg === "object" && "name" in pkg ? String(pkg.name) : "unknown";
      const pkgLicense =
        pkg && typeof pkg === "object" && "license" in pkg && typeof pkg.license === "string"
          ? pkg.license
          : licenseKey;
      if (!keyAllowed || !isLicenseAllowed(pkgLicense)) {
        violations.push({
          package: pkgName,
          license: pkgLicense
        });
      }
    }

    if (pkgs.length === 0 && !keyAllowed) {
      violations.push({
        package: "<group>",
        license: licenseKey
      });
    }
  }

  return violations;
}

function compileRuleList(items, label) {
  if (items === undefined) return [];
  if (!Array.isArray(items)) {
    throw new Error(`Policy field ${label} must be an array`);
  }
  return items.map((item, idx) => {
    if (!item || typeof item !== "object") {
      throw new Error(`Invalid entry in ${label} at index ${idx}`);
    }
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : `${label}_${idx + 1}`;
    if (typeof item.regex !== "string" || item.regex.length === 0) {
      throw new Error(`Missing regex string for rule ${name} in ${label}`);
    }
    const flags = sanitizeRegexFlags(item.flags ?? "");
    let regex;
    try {
      regex = new RegExp(item.regex, flags);
    } catch {
      throw new Error(`Invalid regex for rule ${name} in ${label}`);
    }
    return { name, regex };
  });
}

function loadPolicy(policyArg, rootDir) {
  let resolved = path.resolve(policyArg);
  if (!fs.existsSync(resolved)) {
    const inRoot = path.resolve(rootDir, policyArg);
    if (fs.existsSync(inRoot)) {
      resolved = inRoot;
    } else {
      throw new Error(`Policy file not found: ${policyArg}`);
    }
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(resolved, "utf8"));
  } catch (err) {
    throw new Error(
      `Invalid JSON in policy file ${resolved}: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Policy file must contain a JSON object: ${resolved}`);
  }

  return {
    requireZeroDependencies: Boolean(parsed.requireZeroDependencies),
    requireValidPackageLicense: Boolean(parsed.requireValidPackageLicense),
    forbiddenPathPatterns: compileRuleList(parsed.forbiddenPathPatterns, "forbiddenPathPatterns"),
    forbiddenContentPatterns: compileRuleList(
      parsed.forbiddenContentPatterns,
      "forbiddenContentPatterns"
    )
  };
}

function checkPolicyPackageConstraints(rootDir, policy, { stagedMode = false, stagedSet = null } = {}) {
  const findings = [];
  if (!policy || (!policy.requireZeroDependencies && !policy.requireValidPackageLicense)) {
    return findings;
  }

  let rawPkg = null;
  if (stagedMode && stagedSet && stagedSet.has("package.json")) {
    rawPkg = runGit(rootDir, ["show", ":package.json"]).toString("utf8");
  } else {
    const pkgPath = path.join(rootDir, "package.json");
    if (fs.existsSync(pkgPath)) {
      rawPkg = fs.readFileSync(pkgPath, "utf8");
    }
  }

  if (rawPkg === null) {
    findings.push({
      kind: "POLICY",
      location: "worktree:package.json",
      line: 1,
      rule: "missing_package_json"
    });
    return findings;
  }

  let pkg;
  try {
    pkg = JSON.parse(rawPkg);
  } catch {
    findings.push({
      kind: "POLICY",
      location: "worktree:package.json",
      line: 1,
      rule: "invalid_package_json"
    });
    return findings;
  }

  if (policy.requireZeroDependencies) {
    const depFields = ["dependencies", "optionalDependencies"];
    for (const field of depFields) {
      const val = pkg[field];
      if (val !== undefined) {
        if (!val || typeof val !== "object" || Array.isArray(val) || Object.keys(val).length > 0) {
          findings.push({
            kind: "POLICY",
            location: "worktree:package.json",
            line: 1,
            rule: `non_empty_${field}`
          });
        }
      }
    }
    for (const bundleField of ["bundledDependencies", "bundleDependencies"]) {
      const bVal = pkg[bundleField];
      if (bVal !== undefined && (!Array.isArray(bVal) || bVal.length > 0)) {
        findings.push({
          kind: "POLICY",
          location: "worktree:package.json",
          line: 1,
          rule: `non_empty_${bundleField}`
        });
      }
    }
  }

  if (policy.requireValidPackageLicense) {
    if (!isLicenseAllowed(pkg.license)) {
      findings.push({
        kind: "POLICY",
        location: "worktree:package.json",
        line: 1,
        rule: "invalid_package_license"
      });
    }
  }

  return findings;
}

function resolveDefaultPrivatePatternsPath() {
  const xdg = (process.env.XDG_CONFIG_HOME ?? "").trim();
  if (xdg.length > 0) {
    return path.join(xdg, "shipsense", "private-patterns.txt");
  }
  const home = (process.env.HOME ?? "").trim();
  if (home.length > 0) {
    return path.join(home, ".config", "shipsense", "private-patterns.txt");
  }
  return path.join(os.homedir(), ".config", "shipsense", "private-patterns.txt");
}

function loadPrivatePatterns(patternsFileArg, requirePrivatePatterns) {
  const filePath = patternsFileArg
    ? path.resolve(patternsFileArg)
    : resolveDefaultPrivatePatternsPath();
  const mustExist = Boolean(patternsFileArg) || requirePrivatePatterns;

  if (!fs.existsSync(filePath)) {
    if (mustExist) {
      throw new Error(`Required private patterns file not found: ${filePath}`);
    }
    return [];
  }

  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);
  const rules = [];

  for (let idx = 0; idx < lines.length; idx += 1) {
    const trimmed = (lines[idx] ?? "").trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    let regex;
    try {
      regex = new RegExp(trimmed, "i");
    } catch {
      // Never print the raw private pattern text in error output.
      throw new Error(`Invalid regex in private patterns file at line ${idx + 1}`);
    }
    rules.push({
      name: `private_pattern_${rules.length + 1}`,
      regex
    });
  }

  if (mustExist && rules.length === 0) {
    throw new Error("Private patterns file contains 0 active rules (fail-closed)");
  }

  return rules;
}

function parseCliArgs(argv) {
  let rootDir = process.cwd();
  let explicitRoot = false;
  let staged = false;
  let fullHistory = false;
  let policyArg = null;
  let patternsFileArg = null;
  let requirePrivatePatterns = false;
  let licensesJsonPath = null;

  const takeValue = (flag, index) => {
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) {
      throw new Error(`${flag} requires a value`);
    }
    return next;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--staged") {
      staged = true;
    } else if (arg === "--full-history") {
      fullHistory = true;
    } else if (arg === "--require-private-patterns") {
      requirePrivatePatterns = true;
    } else if (arg === "--root") {
      rootDir = path.resolve(takeValue(arg, i));
      explicitRoot = true;
      i += 1;
    } else if (arg === "--policy") {
      policyArg = takeValue(arg, i);
      i += 1;
    } else if (arg === "--patterns-file") {
      patternsFileArg = takeValue(arg, i);
      i += 1;
    } else if (arg === "--licenses-json") {
      licensesJsonPath = path.resolve(takeValue(arg, i));
      i += 1;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  if (staged && fullHistory) {
    throw new Error("Cannot combine --staged and --full-history");
  }

  return {
    rootDir,
    explicitRoot,
    staged,
    fullHistory,
    policyArg,
    patternsFileArg,
    requirePrivatePatterns,
    licensesJsonPath
  };
}

function main() {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    const gitRoot = resolveGitRoot(opts.rootDir, opts.explicitRoot);

    const policy = opts.policyArg ? loadPolicy(opts.policyArg, gitRoot) : null;
    const privatePatterns = loadPrivatePatterns(
      opts.patternsFileArg,
      opts.requirePrivatePatterns
    );

    const contentPatterns = [
      ...buildDefaultContentPatterns(),
      ...(policy ? policy.forbiddenContentPatterns : []),
      ...privatePatterns
    ];

    const extraPathPatterns = [...privatePatterns];
    const envPattern = (process.env.OSS_FORBIDDEN_PATTERNS ?? "").trim();
    if (envPattern.length > 0) {
      let envRegex;
      try {
        envRegex = new RegExp(envPattern, "i");
      } catch {
        throw new Error("Invalid regex in OSS_FORBIDDEN_PATTERNS");
      }
      const envRule = {
        name: "env_forbidden_pattern",
        regex: envRegex
      };
      contentPatterns.push(envRule);
      extraPathPatterns.push(envRule);
    }

    const policyPathPatterns = policy ? policy.forbiddenPathPatterns : [];
    const findings = [];

    if (opts.staged) {
      const stagedScan = scanStagedChanges(
        gitRoot,
        contentPatterns,
        policyPathPatterns,
        extraPathPatterns
      );
      findings.push(...stagedScan.findings);
      findings.push(
        ...checkPolicyPackageConstraints(gitRoot, policy, {
          stagedMode: true,
          stagedSet: stagedScan.stagedSet
        })
      );
    } else {
      findings.push(
        ...scanWorkingTree(gitRoot, contentPatterns, policyPathPatterns, extraPathPatterns)
      );
      findings.push(...checkPolicyPackageConstraints(gitRoot, policy));
      if (opts.fullHistory) {
        findings.push(
          ...scanFullGitHistory(gitRoot, contentPatterns, policyPathPatterns, extraPathPatterns)
        );
      }
    }

    const licenseViolations = opts.licensesJsonPath
      ? checkProdLicensesFromJson(opts.licensesJsonPath)
      : [];

    if (findings.length > 0 || licenseViolations.length > 0) {
      console.error("[oss-hygiene] Violations detected:");
      for (const hit of findings) {
        const lineSuffix = hit.line > 0 ? `:${hit.line}` : "";
        console.error(`  - ${hit.kind} [${hit.rule}] ${hit.location}${lineSuffix}`);
      }
      for (const v of licenseViolations) {
        console.error(`  - LICENSE [${v.license}] package=${v.package}`);
      }
      console.log("OSS_HYGIENE_VERDICT=FAIL");
      process.exitCode = 1;
      return;
    }

    const modeLabel = opts.staged
      ? "staged"
      : opts.fullHistory
        ? "full-history"
        : "working-tree";
    console.log(
      `[oss-hygiene] clean (mode=${modeLabel}, contentRules=${contentPatterns.length}, pathRules=${2 + policyPathPatterns.length})`
    );
    console.log("OSS_HYGIENE_VERDICT=PASS");
    process.exitCode = 0;
  } catch (err) {
    console.error(`[oss-hygiene] fatal error: ${err instanceof Error ? err.message : String(err)}`);
    console.log("OSS_HYGIENE_VERDICT=FAIL");
    process.exitCode = 1;
  }
}

function resolveRealOrAbsPath(targetPath) {
  try {
    return fs.realpathSync(targetPath);
  } catch (err) {
    return err ? path.resolve(targetPath) : path.resolve(targetPath);
  }
}

function isDirectExecution(importMetaUrl) {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  return resolveRealOrAbsPath(fileURLToPath(importMetaUrl)) === resolveRealOrAbsPath(argv1);
}

if (isDirectExecution(import.meta.url)) {
  main();
}
