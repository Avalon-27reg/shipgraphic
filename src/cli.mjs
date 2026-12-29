import fs from "node:fs";
import path from "node:path";
import { PACKAGE_ROOT, loadVendorEngine, renderSpecs } from "./render.mjs";
import {
  CliUsageError,
  EXAMPLE_SLUGS,
  RuntimeRenderError,
  checkNodeVersion,
  parseFormatsFlag,
  parseScaleFlag,
  validateLang
} from "./validate.mjs";

const USAGE_TEXT = `ShipGraphic (shipgraphic v1.0.0) - Zero-dependency offline SVG, HTML, and PNG infographic studio

Usage:
  shipgraphic render (<file.dsl|file.txt|file.json|dir> | --example <name|all>) [options]
  shipgraphic examples [--lang en|ru] [out-dir]
  shipgraphic templates [--family <prefix>]

Render options:
  --example <name>      Built-in example: funnel | architecture | compare | roadmap | pyramid | orgchart | all
  --format <list>       Comma-separated outputs: svg,html,png or all (default: svg,html)
  --out <dir>           Output directory (default: out)
  --scale <1..4>        PNG device scale factor from 1 to 4 (default: 2)
  --title "<text>"      HTML gallery page title
  --lang <en|ru>        Locale for --example and HTML gallery UI (default: en)
  --chrome-path <path>  Explicit Chrome / Chromium executable for PNG capture
  --no-sandbox          Pass --no-sandbox to headless Chromium (or set SHIPGRAPHIC_NO_SANDBOX=1)
`;

function takeFlagValue(argv, index, flagName) {
  const val = argv[index + 1];
  if (val === undefined || val.startsWith("--")) {
    throw new CliUsageError(`Flag ${flagName} requires a value.`);
  }
  return val;
}

function parseRenderArgs(argv) {
  let inputPath = null;
  let example = null;
  let formatRaw = "svg,html";
  let outDir = "out";
  let scaleRaw = "2";
  let title = "";
  let lang = "en";
  let chromePath = null;
  let noSandbox = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--example") {
      example = takeFlagValue(argv, i, arg);
      i += 1;
    } else if (arg === "--format") {
      formatRaw = takeFlagValue(argv, i, arg);
      i += 1;
    } else if (arg === "--out") {
      outDir = takeFlagValue(argv, i, arg);
      i += 1;
    } else if (arg === "--scale") {
      scaleRaw = takeFlagValue(argv, i, arg);
      i += 1;
    } else if (arg === "--title") {
      title = takeFlagValue(argv, i, arg);
      i += 1;
    } else if (arg === "--lang") {
      lang = takeFlagValue(argv, i, arg);
      i += 1;
    } else if (arg === "--chrome-path") {
      chromePath = takeFlagValue(argv, i, arg);
      if (!chromePath.trim()) {
        throw new CliUsageError("Flag --chrome-path must not be empty.");
      }
      i += 1;
    } else if (arg === "--no-sandbox") {
      noSandbox = true;
    } else if (arg === "-h" || arg === "--help") {
      return { help: true };
    } else if (arg.startsWith("-")) {
      throw new CliUsageError(`Unknown flag for 'render': ${arg}`);
    } else {
      if (inputPath !== null) {
        throw new CliUsageError(`Unexpected extra positional argument: ${arg}`);
      }
      inputPath = arg;
    }
  }

  validateLang(lang);
  const formats = parseFormatsFlag(formatRaw);
  const scale = parseScaleFlag(scaleRaw);
  if (!outDir.trim()) {
    throw new CliUsageError("Flag --out must not be empty.");
  }

  return {
    help: false,
    inputPath,
    example,
    formats,
    outDir,
    scale,
    title,
    lang,
    chromePath,
    noSandbox
  };
}

function runExamplesCommand(argv) {
  let lang = "en";
  let targetDir = "examples";
  let hasPositional = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--lang") {
      lang = takeFlagValue(argv, i, arg);
      i += 1;
    } else if (arg === "-h" || arg === "--help") {
      process.stdout.write(USAGE_TEXT);
      return 0;
    } else if (arg.startsWith("-")) {
      throw new CliUsageError(`Unknown flag for 'examples': ${arg}`);
    } else {
      if (hasPositional) {
        throw new CliUsageError(`Unexpected extra argument for 'examples': ${arg}`);
      }
      targetDir = arg;
      hasPositional = true;
    }
  }

  validateLang(lang);
  const destRoot = path.resolve(targetDir);
  fs.mkdirSync(destRoot, { recursive: true });

  for (const slug of EXAMPLE_SLUGS) {
    const srcFile = path.join(PACKAGE_ROOT, "examples", lang, `${slug}.dsl`);
    if (!fs.existsSync(srcFile)) {
      throw new CliUsageError(`Built-in example not found: ${srcFile}`);
    }
    const dstFile = path.join(destRoot, `${slug}.dsl`);
    fs.copyFileSync(srcFile, dstFile);
    process.stdout.write(`${dstFile}\n`);
  }
  return 0;
}

async function runTemplatesCommand(argv) {
  let family = "";

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--family") {
      family = takeFlagValue(argv, i, arg);
      i += 1;
    } else if (arg === "-h" || arg === "--help") {
      process.stdout.write(USAGE_TEXT);
      return 0;
    } else {
      throw new CliUsageError(`Unknown argument for 'templates': ${arg}`);
    }
  }

  const vendor = await loadVendorEngine();
  const all = [...vendor.getTemplates()].sort();
  const filtered = family ? all.filter((name) => name.startsWith(family)) : all;
  if (filtered.length === 0) {
    throw new CliUsageError(`No templates match --family "${family}".`);
  }
  process.stdout.write(filtered.join("\n") + "\n");
  return 0;
}

export async function runCliMain(argv = process.argv.slice(2)) {
  try {
    checkNodeVersion();

    if (argv.length === 0) {
      throw new CliUsageError(
        "Missing subcommand. Expected one of: render, examples, templates (or --help)."
      );
    }

    const sub = argv[0];
    if (sub === "-h" || sub === "--help" || sub === "help") {
      process.stdout.write(USAGE_TEXT);
      return 0;
    }
    if (sub === "-v" || sub === "--version") {
      process.stdout.write("1.0.0\n");
      return 0;
    }

    if (sub === "render") {
      const opts = parseRenderArgs(argv.slice(1));
      if (opts.help) {
        process.stdout.write(USAGE_TEXT);
        return 0;
      }
      const res = await renderSpecs({
        ...opts,
        onLog: (line) => process.stdout.write(`${line}\n`)
      });
      process.stdout.write(`Rendered ${res.items.length} infographic(s) -> ${res.outDir}\n`);
      return 0;
    }

    if (sub === "examples") {
      return runExamplesCommand(argv.slice(1));
    }

    if (sub === "templates") {
      return await runTemplatesCommand(argv.slice(1));
    }

    throw new CliUsageError(
      `Unknown subcommand "${sub}". Expected one of: render, examples, templates.`
    );
  } catch (err) {
    if (err instanceof CliUsageError) {
      process.stderr.write(`[shipgraphic] ${err.message}\n`);
      return 2;
    }
    if (err instanceof RuntimeRenderError) {
      process.stderr.write(`[shipgraphic] ${err.message}\n`);
      return 1;
    }
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[shipgraphic] ${msg}\n`);
    return 1;
  }
}
