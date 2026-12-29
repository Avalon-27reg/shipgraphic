import fs from "node:fs";
import path from "node:path";

export class CliUsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "CliUsageError";
    this.exitCode = 2;
  }
}

export class RuntimeRenderError extends Error {
  constructor(message) {
    super(message);
    this.name = "RuntimeRenderError";
    this.exitCode = 1;
  }
}

export const EXAMPLE_SLUGS = ["funnel", "architecture", "compare", "roadmap", "pyramid", "orgchart"];
export const SUPPORTED_LANGS = new Set(["en", "ru"]);
export const SUPPORTED_FORMAT_TOKENS = new Set(["svg", "html", "png", "all"]);
export const SPEC_EXTENSIONS = new Set([".dsl", ".txt", ".json"]);

// Exact aliases for documented family shorthands while rejecting unknown/typo template names.
export const SHORTHAND_TEMPLATE_ALIASES = Object.freeze({
  "sequence-funnel": "sequence-funnel-simple",
  "sequence-pyramid": "sequence-pyramid-simple",
  "sequence-roadmap-vertical": "sequence-roadmap-vertical-simple",
  "sequence-timeline": "sequence-timeline-simple",
  "sequence-steps": "sequence-steps-simple",
  "sequence-snake-steps": "sequence-snake-steps-simple",
  "sequence-circular": "sequence-circular-simple",
  "list-column": "list-column-done-list",
  "list-sector": "list-sector-simple",
  "list-pyramid": "list-pyramid-compact-card",
  "hierarchy-tree": "hierarchy-tree-curved-line-compact-card",
  "relation-network": "relation-network-simple-circle-node",
  "relation-circle": "relation-circle-circular-progress"
});

const DATA_ARRAY_CONTAINERS = ["items", "lists", "sequences", "compares", "nodes", "relations", "values"];

export function checkNodeVersion(
  rawVersion = process.env.SHIPGRAPHIC_TEST_NODE_VERSION || process.versions.node
) {
  const cleaned = String(rawVersion || "").trim().replace(/^v/i, "");
  const parts = cleaned.split(".");
  const major = Number.parseInt(parts[0] || "", 10);
  const minor = Number.parseInt(parts[1] || "0", 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || major < 22 || (major === 22 && minor < 4)) {
    throw new CliUsageError(
      `ShipGraphic requires Node.js >= 22.4.0 (detected ${rawVersion || "unknown"}). Please upgrade Node.js.`
    );
  }
}

export function validateLang(lang) {
  if (!SUPPORTED_LANGS.has(lang)) {
    throw new CliUsageError(`Invalid --lang "${lang}". Supported values: en, ru.`);
  }
  return lang;
}

export function parseFormatsFlag(rawFormat) {
  if (typeof rawFormat !== "string" || !rawFormat.trim()) {
    throw new CliUsageError("Invalid --format: expected comma-separated list of svg,html,png or all.");
  }
  const tokens = rawFormat.split(",").map((s) => s.trim().toLowerCase());
  if (tokens.some((t) => !t || !SUPPORTED_FORMAT_TOKENS.has(t))) {
    throw new CliUsageError(
      `Invalid --format "${rawFormat}". Allowed formats: svg, html, png, all (e.g. --format svg,html).`
    );
  }
  const out = new Set();
  for (const token of tokens) {
    if (token === "all") {
      out.add("svg");
      out.add("html");
      out.add("png");
    } else {
      out.add(token);
    }
  }
  return out;
}

export function parseScaleFlag(rawScale) {
  if (typeof rawScale === "number") {
    if (!Number.isFinite(rawScale) || rawScale < 1 || rawScale > 4) {
      throw new CliUsageError(`Invalid --scale "${rawScale}". Expected a number between 1 and 4.`);
    }
    return rawScale;
  }
  const str = String(rawScale ?? "").trim();
  if (!str || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(str)) {
    throw new CliUsageError(`Invalid --scale "${rawScale}". Expected a number between 1 and 4.`);
  }
  const num = Number(str);
  if (!Number.isFinite(num) || num < 1 || num > 4) {
    throw new CliUsageError(`Invalid --scale "${rawScale}". Expected a number between 1 and 4.`);
  }
  return num;
}

export function resolveCanonicalTemplate(rawTemplate, knownTemplatesSet) {
  if (typeof rawTemplate !== "string" || !rawTemplate.trim()) {
    return null;
  }
  const trimmed = rawTemplate.trim();
  if (knownTemplatesSet.has(trimmed)) {
    return trimmed;
  }
  const aliased = SHORTHAND_TEMPLATE_ALIASES[trimmed];
  if (aliased && knownTemplatesSet.has(aliased)) {
    return aliased;
  }
  return null;
}

export function hasStructuredData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return false;
  }
  for (const key of DATA_ARRAY_CONTAINERS) {
    if (Array.isArray(data[key]) && data[key].length > 0) {
      return true;
    }
  }
  if (data.root && typeof data.root === "object" && !Array.isArray(data.root)) {
    const hasLabel = typeof data.root.label === "string" && data.root.label.trim().length > 0;
    const hasChildren = Array.isArray(data.root.children) && data.root.children.length > 0;
    if (hasLabel || hasChildren) {
      return true;
    }
  }
  return false;
}

export function resolveInputFiles({ inputPath, example, lang, packageRoot }) {
  validateLang(lang);
  if (inputPath && example) {
    throw new CliUsageError("Cannot combine positional <input> and --example. Provide only one input source.");
  }
  if (!inputPath && !example) {
    throw new CliUsageError(
      "Missing input source. Provide <file.dsl|file.txt|file.json|dir> or --example <funnel|architecture|compare|roadmap|pyramid|orgchart|all>."
    );
  }

  if (example) {
    const slugs =
      example === "all"
        ? EXAMPLE_SLUGS
        : EXAMPLE_SLUGS.includes(example)
          ? [example]
          : null;
    if (!slugs) {
      throw new CliUsageError(
        `Unknown --example "${example}". Available examples: ${EXAMPLE_SLUGS.join(", ")}, all.`
      );
    }
    return slugs.map((slug) => {
      const file = path.join(packageRoot, "examples", lang, `${slug}.dsl`);
      if (!fs.existsSync(file)) {
        throw new CliUsageError(`Built-in example file missing: ${file}`);
      }
      return file;
    });
  }

  const resolved = path.resolve(inputPath);
  let st;
  try {
    st = fs.statSync(resolved);
  } catch {
    throw new CliUsageError(`Input path does not exist or cannot be accessed: ${inputPath}`);
  }
  if (st.isDirectory()) {
    let entryNames;
    try {
      entryNames = fs.readdirSync(resolved);
    } catch (err) {
      throw new CliUsageError(
        `Cannot read input directory "${inputPath}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
    const candidates = entryNames
      .filter((name) => SPEC_EXTENSIONS.has(path.extname(name).toLowerCase()))
      .sort();
    if (candidates.length === 0) {
      throw new CliUsageError(
        `Directory contains no .dsl, .txt, or .json specification files: ${inputPath}`
      );
    }
    const files = candidates.map((name) => {
      const candidatePath = path.join(resolved, name);
      let entryStat;
      try {
        entryStat = fs.statSync(candidatePath);
      } catch (err) {
        throw new CliUsageError(
          `Cannot access specification entry "${name}" in ${inputPath}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
      if (!entryStat.isFile()) {
        throw new CliUsageError(
          `Specification entry "${name}" in ${inputPath} is not a regular file.`
        );
      }
      return candidatePath;
    });
    return files;
  }
  if (!st.isFile()) {
    throw new CliUsageError(`Input path is neither a regular file nor a directory: ${inputPath}`);
  }
  const raw = fs.readFileSync(resolved, "utf8");
  if (raw.trim().length === 0) {
    throw new CliUsageError(`Input file is empty: ${inputPath}`);
  }
  if (path.extname(resolved).toLowerCase() === ".json") {
    try {
      JSON.parse(raw);
    } catch (err) {
      throw new CliUsageError(
        `Invalid JSON in ${inputPath}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  return [resolved];
}

function captionFromDslOrData(spec, options) {
  if (typeof spec.caption === "string" && spec.caption.trim()) {
    return spec.caption.trim();
  }
  if (options?.data && typeof options.data.title === "string" && options.data.title.trim()) {
    return options.data.title.trim();
  }
  if (typeof spec.dsl === "string") {
    const m = spec.dsl.match(/^\s*title\s+(.+)$/m);
    if (m && m[1]?.trim()) return m[1].trim();
  }
  return spec.id;
}

export function isSafeOutputId(id) {
  return (
    typeof id === "string" &&
    id.length > 0 &&
    id.length <= 128 &&
    !id.includes("..") &&
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)
  );
}

export function assertSafeUniqueId(id, seenIds, sourceLabel) {
  if (!isSafeOutputId(id)) {
    throw new CliUsageError(
      `Invalid specification id "${id}" in ${sourceLabel}: expected an alphanumeric filename slug without path separators or "..".`
    );
  }
  if (seenIds.has(id)) {
    throw new CliUsageError(`Duplicate specification id "${id}" in ${sourceLabel}.`);
  }
  seenIds.add(id);
}

export function parseAndValidateFiles(files, { parseSyntax, knownTemplatesSet }) {
  const validated = [];
  const seenIds = new Set();

  for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    const baseId = path.basename(file, ext);
    const raw = fs.readFileSync(file, "utf8");
    if (raw.trim().length === 0) {
      throw new CliUsageError(`Input file is empty: ${file}`);
    }

    if (ext === ".json") {
      let parsedJson;
      try {
        parsedJson = JSON.parse(raw);
      } catch (err) {
        throw new CliUsageError(
          `Invalid JSON in ${file}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
      const list = Array.isArray(parsedJson) ? parsedJson : [parsedJson];
      if (list.length === 0) {
        throw new CliUsageError(`JSON specification array is empty in ${file}`);
      }
      list.forEach((entry, idx) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
          throw new CliUsageError(`Invalid specification object at index ${idx} in ${file}`);
        }
        const id =
          typeof entry.id === "string" && entry.id.trim()
            ? entry.id.trim()
            : list.length === 1
              ? baseId
              : `${baseId}-${idx + 1}`;
        assertSafeUniqueId(id, seenIds, file);
        if (entry.dsl !== undefined) {
          if (typeof entry.dsl !== "string" || !entry.dsl.trim()) {
            throw new CliUsageError(`Empty "dsl" string in ${file} (${id})`);
          }
          validated.push(validateDslSpec({ id, caption: entry.caption, dsl: entry.dsl.trim() }, file, {
            parseSyntax,
            knownTemplatesSet
          }));
        } else {
          const canonicalTpl = resolveCanonicalTemplate(entry.template, knownTemplatesSet);
          if (!canonicalTpl) {
            throw new CliUsageError(
              `Unknown or missing "template" (${String(entry.template ?? "")}) in ${file} (${id}). Run 'shipgraphic templates' to list valid templates.`
            );
          }
          if (!hasStructuredData(entry.data)) {
            throw new CliUsageError(
              `Specification "${id}" in ${file} is missing a non-empty "data" block.`
            );
          }
          const renderOptions = {
            template: canonicalTpl,
            data: entry.data,
            ...(entry.theme ? { theme: entry.theme } : {}),
            ...(entry.themeConfig ? { themeConfig: entry.themeConfig } : {}),
            ...(entry.width ? { width: entry.width } : {}),
            ...(entry.height ? { height: entry.height } : {})
          };
          validated.push({
            id,
            caption: captionFromDslOrData({ id, caption: entry.caption }, renderOptions),
            template: canonicalTpl,
            sourceText: JSON.stringify({ template: canonicalTpl, data: entry.data }, null, 2),
            renderInput: renderOptions
          });
        }
      });
    } else {
      assertSafeUniqueId(baseId, seenIds, file);
      validated.push(
        validateDslSpec({ id: baseId, dsl: raw.trim() }, file, {
          parseSyntax,
          knownTemplatesSet
        })
      );
    }
  }

  return validated;
}

export function validateDslSpec(spec, sourceLabel, { parseSyntax, knownTemplatesSet }) {
  const dsl = String(spec.dsl || "").trim();
  if (!dsl) {
    throw new CliUsageError(`DSL specification is empty in ${sourceLabel}`);
  }
  const parsed = parseSyntax(dsl);
  if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
    const first = parsed.errors[0];
    const loc = first.line ? `line ${first.line}` : "root";
    throw new CliUsageError(
      `DSL syntax error in ${sourceLabel} (${loc}, ${first.code || "syntax_error"}): ${first.message}`
    );
  }
  const rawTpl = parsed.options?.template;
  const canonicalTpl = resolveCanonicalTemplate(rawTpl, knownTemplatesSet);
  if (!canonicalTpl) {
    throw new CliUsageError(
      `Unknown or missing infographic template "${rawTpl ?? ""}" in ${sourceLabel}. Run 'shipgraphic templates' to list valid templates.`
    );
  }
  if (!hasStructuredData(parsed.options?.data)) {
    throw new CliUsageError(
      `DSL specification in ${sourceLabel} is missing a non-empty "data" block (items, compares, root, nodes, or values).`
    );
  }

  const renderInput =
    canonicalTpl === rawTpl
      ? dsl
      : {
          ...parsed.options,
          template: canonicalTpl
        };

  return {
    id: spec.id,
    caption: captionFromDslOrData(spec, parsed.options),
    template: canonicalTpl,
    sourceText: dsl,
    renderInput
  };
}
