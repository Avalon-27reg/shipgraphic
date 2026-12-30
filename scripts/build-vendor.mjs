#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { isLicenseAllowed } from "./oss-hygiene-check.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  let sourceArg = process.env.SHIPGRAPHIC_ANTV_SOURCE || "";
  let skipCreditsCheck = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--source") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--source requires a directory path");
      }
      sourceArg = next;
      i += 1;
    } else if (arg === "--bootstrap-no-credits") {
      skipCreditsCheck = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { sourceArg, skipCreditsCheck };
}

function resolveAntvSource(sourceArg) {
  const baseDir = sourceArg ? path.resolve(sourceArg) : path.join(REPO_ROOT, "node_modules");
  if (!fs.existsSync(baseDir)) {
    throw new Error(
      `Source path not found: ${baseDir}. Pass --source <node_modules-dir> or set SHIPGRAPHIC_ANTV_SOURCE.`
    );
  }

  const directPkg = path.join(baseDir, "package.json");
  if (fs.existsSync(directPkg)) {
    const parsed = JSON.parse(fs.readFileSync(directPkg, "utf8"));
    if (parsed && parsed.name === "@antv/infographic") {
      return {
        antvPkgDir: baseDir,
        nodeModulesDir: path.resolve(baseDir, "..", "..")
      };
    }
  }

  const inNodeModules = path.join(baseDir, "@antv", "infographic", "package.json");
  if (fs.existsSync(inNodeModules)) {
    return {
      antvPkgDir: path.join(baseDir, "@antv", "infographic"),
      nodeModulesDir: baseDir
    };
  }

  const nestedNodeModules = path.join(baseDir, "node_modules", "@antv", "infographic", "package.json");
  if (fs.existsSync(nestedNodeModules)) {
    return {
      antvPkgDir: path.join(baseDir, "node_modules", "@antv", "infographic"),
      nodeModulesDir: path.join(baseDir, "node_modules")
    };
  }

  throw new Error(
    `Could not locate @antv/infographic under ${baseDir}. Pass --source <dir-containing-@antv/infographic>.`
  );
}

function normalizeLicense(raw) {
  if (typeof raw === "string" && raw.trim()) {
    return raw.trim();
  }
  if (raw && typeof raw === "object" && typeof raw.type === "string" && raw.type.trim()) {
    return raw.type.trim();
  }
  if (Array.isArray(raw) && raw.length > 0) {
    const parts = raw
      .map((item) => (typeof item === "string" ? item.trim() : item?.type?.trim()))
      .filter(Boolean);
    if (parts.length > 0) return parts.join(" OR ");
  }
  return "UNKNOWN";
}

function normalizeAuthor(raw) {
  if (typeof raw === "string" && raw.trim()) {
    return raw.trim();
  }
  if (raw && typeof raw === "object" && typeof raw.name === "string" && raw.name.trim()) {
    return raw.name.trim();
  }
  return null;
}

function normalizeRepository(raw) {
  let url = "";
  if (typeof raw === "string") {
    url = raw.trim();
  } else if (raw && typeof raw === "object" && typeof raw.url === "string") {
    url = raw.url.trim();
  }
  if (!url) return null;
  return url.replace(/^git\+/, "").replace(/^git@github\.com:/, "https://github.com/").replace(/\.git$/, "");
}

function findOwningPackageJson(absFilePath, stopAboveDir) {
  let cur = path.dirname(absFilePath);
  const stopParent = path.dirname(stopAboveDir);
  while (cur && cur !== stopParent) {
    const candidate = path.join(cur, "package.json");
    if (fs.existsSync(candidate)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(candidate, "utf8"));
        if (parsed && typeof parsed.name === "string" && parsed.name.trim()) {
          return { pkgPath: candidate, pkg: parsed };
        }
      } catch {
        // Ignore malformed intermediate marker files
      }
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

function collectLicensesFromMetafile(metafile, nodeModulesDir) {
  const seenPackages = new Map();

  for (const inputRel of Object.keys(metafile.inputs || {})) {
    if (inputRel.includes("antv-infographic-ssr-entry.mjs") || inputRel.startsWith("<")) {
      continue;
    }
    const absInput = path.resolve(nodeModulesDir, inputRel);
    if (!fs.existsSync(absInput)) {
      continue;
    }
    const found = findOwningPackageJson(absInput, nodeModulesDir);
    if (!found) {
      throw new Error(`Could not resolve owning package.json for bundled module: ${inputRel}`);
    }
    const name = found.pkg.name.trim();
    const version = String(found.pkg.version || "0.0.0").trim();
    const license = normalizeLicense(found.pkg.license ?? found.pkg.licenses);
    if (!isLicenseAllowed(license)) {
      throw new Error(`Bundled package ${name}@${version} uses disallowed license: ${license}`);
    }
    const key = `${name}@${version}`;
    if (!seenPackages.has(key)) {
      const record = {
        name,
        version,
        license
      };
      const author = normalizeAuthor(found.pkg.author);
      const repository = normalizeRepository(found.pkg.repository);
      if (author) record.author = author;
      if (repository) record.repository = repository;
      seenPackages.set(key, {
        record,
        pkgDir: path.dirname(found.pkgPath),
        rawPkg: found.pkg
      });
    }
  }

  if (seenPackages.size === 0) {
    throw new Error("No bundled packages discovered in esbuild metafile");
  }

  const grouped = {};
  for (const { record } of seenPackages.values()) {
    if (!grouped[record.license]) {
      grouped[record.license] = [];
    }
    grouped[record.license].push(record);
  }

  const sortedMap = {};
  for (const licenseKey of Object.keys(grouped).sort()) {
    sortedMap[licenseKey] = grouped[licenseKey].sort((a, b) =>
      `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`)
    );
  }
  const allEntries = [...seenPackages.values()].sort((a, b) =>
    `${a.record.name}@${a.record.version}`.localeCompare(`${b.record.name}@${b.record.version}`)
  );
  return {
    sortedMap,
    allRecords: allEntries.map((e) => e.record),
    allEntries
  };
}

function sanitizeNoticeText(raw) {
  return String(raw)
    .replace(/\r\n?/g, "\n")
    .replace(/\u2014/g, "-")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .trim();
}

function findPackageLicenseFiles(pkgDir, nodeModulesDir, pkgName) {
  const licRe = /^(?:licen[cs]e|copying|unlicense)(?:\.[^/]+)?$/i;
  const noticeRe = /^notice(?:\.[^/]+)?$/i;
  const stopDir = path.resolve(nodeModulesDir);

  let cur = path.resolve(pkgDir);
  while (cur.startsWith(stopDir) && cur !== stopDir) {
    const pkgJsonCandidate = path.join(cur, "package.json");
    if (cur !== path.resolve(pkgDir) && fs.existsSync(pkgJsonCandidate)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(pkgJsonCandidate, "utf8"));
        const parentName = typeof parsed?.name === "string" ? parsed.name.trim() : "";
        const sameScope =
          pkgName.startsWith("@") && parentName.startsWith(pkgName.split("/")[0] + "/");
        if (parentName && parentName !== pkgName && !sameScope) {
          break;
        }
      } catch {
        break;
      }
    }
    const entries = fs.readdirSync(cur, { withFileTypes: true });
    const licFiles = entries
      .filter((e) => e.isFile() && licRe.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));
    const noticeFiles = entries
      .filter((e) => e.isFile() && noticeRe.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));
    if (licFiles.length > 0) {
      return {
        dir: cur,
        files: [...licFiles, ...noticeFiles]
      };
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

function deriveCopyrightHolder(record, rawPkg) {
  if (record.author) return record.author;
  if (Array.isArray(rawPkg?.contributors) && rawPkg.contributors.length > 0) {
    const first = normalizeAuthor(rawPkg.contributors[0]);
    if (first) return first;
  }
  if (record.repository) {
    const ghMatch = /github\.com\/([^/]+)\//i.exec(record.repository);
    if (ghMatch) return `${ghMatch[1]} (${record.repository})`;
  }
  return `${record.name} contributors`;
}

function extractStandardLicenseBody(licenseId, verifiedTextsByLicense) {
  if (licenseId === "MIT") {
    const repoLicense = sanitizeNoticeText(fs.readFileSync(path.join(REPO_ROOT, "LICENSE"), "utf8"));
    const primary = repoLicense.split(/\n-{10,}\n/)[0] || repoLicense;
    const idx = primary.indexOf("Permission is hereby granted");
    if (idx !== -1) {
      return primary.slice(idx).trim();
    }
  }
  const sample = verifiedTextsByLicense.get(licenseId);
  if (sample) {
    const startMatch = /(?:Permission is hereby granted|Permission to use, copy, modify|Redistribution and use in source and binary forms|This is free and unencumbered software)/i.exec(
      sample
    );
    if (startMatch) {
      return sample.slice(startMatch.index).trim();
    }
  }
  throw new Error(`Cannot synthesize standard license body for ${licenseId}`);
}

function buildThirdPartyNoticesText(allEntries, nodeModulesDir, hostPathRe) {
  const permissionRe =
    /Permission is hereby granted|Permission to use, copy, modify|Redistribution and use in source and binary forms|free and unencumbered software/i;
  const disclaimerRe = /PROVIDED[\s\S]{0,120}?["'\u201c]AS IS["'\u201d]/i;
  const warrantyWordRe = /WARRANT/i;

  const firstPass = [];
  const verifiedTextsByLicense = new Map();

  for (const entry of allEntries) {
    const found = findPackageLicenseFiles(entry.pkgDir, nodeModulesDir, entry.record.name);
    if (found) {
      const blocks = found.files.map((fname) =>
        sanitizeNoticeText(fs.readFileSync(path.join(found.dir, fname), "utf8"))
      );
      const combined = blocks.filter(Boolean).join("\n\n");
      if (
        !verifiedTextsByLicense.has(entry.record.license) &&
        permissionRe.test(combined) &&
        disclaimerRe.test(combined)
      ) {
        verifiedTextsByLicense.set(entry.record.license, combined);
      }
      firstPass.push({
        ...entry,
        sourceLabel: found.files.join(", "),
        licenseText: combined
      });
    } else {
      firstPass.push({
        ...entry,
        sourceLabel: null,
        licenseText: null
      });
    }
  }

  const header = [
    "ShipGraphic - Third-Party Software Notices and License Terms",
    "",
    "This file accompanies vendor/antv-infographic-ssr.mjs and reproduces the full",
    "copyright notices, permission conditions, and disclaimers for all " +
      allEntries.length +
      " open-source",
    "packages bundled into the offline SSR engine (machine-indexed in",
    "vendor/antv-licenses.json and summarized in CREDITS.md).",
    "",
    "Bundled offline variable fonts (Montserrat Latin & Cyrillic in assets/fonts/)",
    "are distributed under the SIL Open Font License 1.1; full font license terms",
    "are provided in assets/fonts/OFL.txt.",
    ""
  ].join("\n");

  const sections = [header];
  const sepMajor = "=".repeat(80);
  const sepMinor = "-".repeat(80);

  for (const item of firstPass) {
    const { record, rawPkg } = item;
    const pkgKey = `${record.name}@${record.version}`;
    let text = item.licenseText;
    let sourceLabel = item.sourceLabel;

    if (!text) {
      const holder = deriveCopyrightHolder(record, rawPkg);
      const standardBody = extractStandardLicenseBody(record.license, verifiedTextsByLicense);
      sourceLabel = `package.json (${record.license}; upstream npm tarball omitted standalone LICENSE file)`;
      text = sanitizeNoticeText(
        [
          `${record.license} License`,
          "",
          `Copyright (c) ${holder}`,
          "",
          standardBody
        ].join("\n")
      );
    }

    if (!permissionRe.test(text) || !disclaimerRe.test(text) || !warrantyWordRe.test(text)) {
      throw new Error(
        `Bundled package ${pkgKey} (${record.license}) is missing full permission terms or disclaimer`
      );
    }
    if (hostPathRe.test(text)) {
      throw new Error(`Third-party notice for ${pkgKey} contains a forbidden host filesystem path`);
    }

    const metaLines = [
      sepMajor,
      `Package: ${pkgKey}`,
      `License: ${record.license}`
    ];
    if (record.author) metaLines.push(`Author: ${record.author}`);
    if (record.repository) metaLines.push(`Repository: ${record.repository}`);
    metaLines.push(`Source: ${sourceLabel}`);
    metaLines.push(sepMinor, "", text, "");
    sections.push(metaLines.join("\n"));
  }

  const finalText = sections.join("\n").replace(/\r\n?/g, "\n").trimEnd() + "\n";
  if (hostPathRe.test(finalText)) {
    throw new Error("Generated vendor/THIRD_PARTY_NOTICES.txt contains a forbidden host filesystem path");
  }
  return finalText;
}

function verifyCreditsCoverage(allRecords) {
  const creditsPath = path.join(REPO_ROOT, "CREDITS.md");
  if (!fs.existsSync(creditsPath)) {
    throw new Error("CREDITS.md not found; required for bundled dependency attribution verification");
  }
  const credits = fs.readFileSync(creditsPath, "utf8");
  const missing = [];
  for (const rec of allRecords) {
    if (!credits.includes(rec.name)) {
      missing.push(`${rec.name}@${rec.version} (${rec.license})`);
    }
  }
  for (const requiredToken of ["Montserrat", "SIL Open Font License", "ShipSense", "addyosmani/agent-skills"]) {
    if (!credits.includes(requiredToken)) {
      missing.push(requiredToken);
    }
  }
  if (missing.length > 0) {
    throw new Error(`CREDITS.md is missing attribution entries:\n  - ${missing.join("\n  - ")}`);
  }
}

async function main() {
  const { sourceArg, skipCreditsCheck } = parseArgs(process.argv.slice(2));
  const { antvPkgDir, nodeModulesDir } = resolveAntvSource(sourceArg);

  const bannerJs = [
    "// Pre-bundled offline @antv/infographic SSR engine for ShipGraphic.",
    "// Licenses and attributions: see ./THIRD_PARTY_NOTICES.txt, ./antv-licenses.json, and ../CREDITS.md.",
    'import { createRequire as __shipgraphicCreateRequire } from "node:module";',
    "const require = __shipgraphicCreateRequire(import.meta.url);",
    "globalThis.__shipgraphicBlockedFetchUrls = globalThis.__shipgraphicBlockedFetchUrls || [];",
    "globalThis.fetch = async function shipgraphicOfflineFetch(input) {",
    '  const url = typeof input === "string" ? input : (input && typeof input === "object" && "url" in input ? String(input.url) : String(input));',
    "  globalThis.__shipgraphicBlockedFetchUrls.push(url);",
    '  throw new Error("ShipGraphic offline mode blocked external fetch: " + url);',
    "};"
  ].join("\n");

  const entryContents = [
    'export { renderToString } from "@antv/infographic/ssr";',
    'export { parseSyntax, getTemplates, VERSION } from "@antv/infographic";'
  ].join("\n");

  const outBundlePath = path.join(REPO_ROOT, "vendor", "antv-infographic-ssr.mjs");
  const outLicensesPath = path.join(REPO_ROOT, "vendor", "antv-licenses.json");
  const outNoticesPath = path.join(REPO_ROOT, "vendor", "THIRD_PARTY_NOTICES.txt");

  const result = await esbuild.build({
    absWorkingDir: nodeModulesDir,
    stdin: {
      contents: entryContents,
      resolveDir: antvPkgDir,
      sourcefile: "antv-infographic-ssr-entry.mjs",
      loader: "js"
    },
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    charset: "ascii",
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: false,
    legalComments: "none",
    sourcemap: false,
    metafile: true,
    write: false,
    outfile: outBundlePath,
    banner: { js: bannerJs }
  });

  const bundleText = result.outputFiles[0].text;
  const hostPathRe = new RegExp("/" + "home/|/" + "Users/", "i");
  if (hostPathRe.test(bundleText)) {
    throw new Error("Generated bundle contains a forbidden host filesystem path");
  }

  const { sortedMap, allRecords, allEntries } = collectLicensesFromMetafile(result.metafile, nodeModulesDir);
  const noticesText = buildThirdPartyNoticesText(allEntries, nodeModulesDir, hostPathRe);

  fs.mkdirSync(path.dirname(outBundlePath), { recursive: true });
  fs.writeFileSync(outBundlePath, bundleText, "utf8");
  fs.writeFileSync(outLicensesPath, JSON.stringify(sortedMap, null, 2) + "\n", "utf8");
  fs.writeFileSync(outNoticesPath, noticesText, "utf8");

  if (!skipCreditsCheck) {
    verifyCreditsCoverage(allRecords);
  }

  console.log(
    `[build-vendor] Built vendor/antv-infographic-ssr.mjs (${Math.round(bundleText.length / 1024)} KB), vendor/antv-licenses.json, and vendor/THIRD_PARTY_NOTICES.txt (${allRecords.length} packages)`
  );
}

main().catch((err) => {
  console.error(`[build-vendor] ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
