import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderPngsWithCdp } from "./png-cdp.mjs";
import {
  RuntimeRenderError,
  isSafeOutputId,
  parseAndValidateFiles,
  resolveInputFiles,
  validateDslSpec
} from "./validate.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PACKAGE_ROOT = path.resolve(__dirname, "..");

// Install global offline fetch blocker BEFORE loading vendor/antv-infographic-ssr.mjs.
globalThis.__shipgraphicBlockedFetchUrls = globalThis.__shipgraphicBlockedFetchUrls || [];

export function installOfflineFetchGuard() {
  if (globalThis.fetch && globalThis.fetch.__shipgraphicOfflineGuard) {
    return;
  }
  const offlineFetch = async function shipgraphicOfflineFetch(input) {
    const url =
      typeof input === "string"
        ? input
        : input && typeof input === "object" && "url" in input
          ? String(input.url)
          : String(input);
    globalThis.__shipgraphicBlockedFetchUrls.push(url);
    throw new Error(`ShipGraphic offline mode blocked external fetch: ${url}`);
  };
  offlineFetch.__shipgraphicOfflineGuard = true;
  globalThis.fetch = offlineFetch;
}

export function getBlockedFetchUrls() {
  return [...(globalThis.__shipgraphicBlockedFetchUrls || [])];
}

export function resetBlockedFetchUrls() {
  globalThis.__shipgraphicBlockedFetchUrls = [];
}

installOfflineFetchGuard();

let vendorPromise = null;

export async function loadVendorEngine() {
  installOfflineFetchGuard();
  if (!vendorPromise) {
    vendorPromise = import("../vendor/antv-infographic-ssr.mjs");
  }
  return vendorPromise;
}

let cachedFontCss = null;

export function getEmbeddedMontserratCss() {
  if (cachedFontCss !== null) {
    return cachedFontCss;
  }
  const cyrPath = path.join(PACKAGE_ROOT, "assets", "fonts", "montserrat-cyrillic-wght.woff2");
  const latPath = path.join(PACKAGE_ROOT, "assets", "fonts", "montserrat-latin-wght.woff2");
  const cyrB64 = fs.readFileSync(cyrPath).toString("base64");
  const latB64 = fs.readFileSync(latPath).toString("base64");
  cachedFontCss = [
    `@font-face{font-family:"Montserrat";src:url("data:font/woff2;base64,${cyrB64}") format("woff2");font-weight:100 900;font-style:normal;unicode-range:U+0400-045F}`,
    `@font-face{font-family:"Montserrat";src:url("data:font/woff2;base64,${latB64}") format("woff2");font-weight:100 900;font-style:normal;unicode-range:U+0020-007E,U+00A0-00FF,U+2010-2027,U+20BD,U+2116,U+2190-2193,U+2212}`
  ].join("\n");
  return cachedFontCss;
}

const CONTAINER_DANGEROUS_TAGS = new Set(["script", "iframe", "object", "applet"]);
const VOID_DANGEROUS_TAGS = new Set(["embed", "base", "link", "meta"]);
const URI_ATTRS = new Set([
  "href",
  "xlink:href",
  "src",
  "data",
  "action",
  "formaction",
  "poster",
  "to",
  "from",
  "values"
]);

const NAMED_HTML_ENTITIES = Object.freeze({
  colon: ":",
  tab: "\t",
  newline: "\n",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'"
});

function decodeHtmlEntitiesForUriCheck(raw) {
  return String(raw || "").replace(
    /&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));?/gi,
    (full, hex, dec, named) => {
      if (hex !== undefined) {
        const cp = Number.parseInt(hex, 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
      }
      if (dec !== undefined) {
        const cp = Number.parseInt(dec, 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
      }
      if (named !== undefined) {
        const key = named.toLowerCase();
        if (key in NAMED_HTML_ENTITIES) {
          return NAMED_HTML_ENTITIES[key];
        }
      }
      return full;
    }
  );
}

function isDangerousUriValue(rawValue) {
  const decoded = decodeHtmlEntitiesForUriCheck(rawValue);
  const compact = decoded.replace(/[\u0000-\u0020\u007f]+/g, "").toLowerCase();
  if (
    compact.startsWith("javascript:") ||
    compact.startsWith("vbscript:") ||
    compact.startsWith("data:text/html") ||
    compact.startsWith("data:text/javascript") ||
    compact.startsWith("data:application/javascript") ||
    compact.startsWith("data:application/xhtml") ||
    compact.startsWith("data:image/svg+xml")
  ) {
    return true;
  }
  if (/(?:^|;)(?:javascript:|vbscript:|data:text\/html|data:image\/svg\+xml)/i.test(compact)) {
    return true;
  }
  return false;
}

function sanitizeInlineStyleValue(rawStyle) {
  return String(rawStyle || "")
    .replace(/@(?:\\0*69\s?|i)mport\b[^;]*;?/gi, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/url\s*\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (full, _q, rawTarget) => {
      const target = decodeHtmlEntitiesForUriCheck(rawTarget).replace(/[\u0000-\u0020\u007f\\]+/g, "").trim();
      const lower = target.toLowerCase();
      if (
        lower.startsWith("#") ||
        lower.startsWith("data:font/woff2") ||
        lower.startsWith("data:image/png") ||
        lower.startsWith("data:image/jpeg") ||
        lower.startsWith("data:image/webp") ||
        lower.startsWith("data:image/gif")
      ) {
        return full;
      }
      return "";
    });
}

function scanTagEndRespectingQuotes(str, ltIndex) {
  let quote = "";
  for (let i = ltIndex + 1; i < str.length; i += 1) {
    const ch = str[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

function findMatchingClosingTagEnd(str, fromIdx, tagLower) {
  let cursor = fromIdx;
  let depth = 1;
  while (cursor < str.length) {
    const lt = str.indexOf("<", cursor);
    if (lt === -1) return str.length;
    if (str[lt + 1] === "/") {
      const gt = scanTagEndRespectingQuotes(str, lt);
      if (gt === -1) return str.length;
      const closeBody = str.slice(lt + 2, gt).trim().toLowerCase();
      if (closeBody === tagLower) {
        depth -= 1;
        if (depth <= 0) {
          return gt + 1;
        }
      }
      cursor = gt + 1;
    } else {
      const openMatch = /^<([A-Za-z][A-Za-z0-9:._-]*)/.exec(str.slice(lt));
      if (openMatch && openMatch[1].toLowerCase() === tagLower) {
        const gt = scanTagEndRespectingQuotes(str, lt);
        if (gt === -1) return str.length;
        const innerAttrs = str.slice(lt + 1 + openMatch[1].length, gt);
        if (!/\/\s*$/.test(innerAttrs)) {
          depth += 1;
        }
        cursor = gt + 1;
      } else {
        cursor = lt + 1;
      }
    }
  }
  return str.length;
}

function sanitizeOpeningTagAttributes(tagNameRaw, attrChunk) {
  const tagLower = tagNameRaw.toLowerCase();
  let trimmedChunk = attrChunk;
  let selfClosing = false;
  if (/\/\s*$/.test(trimmedChunk)) {
    selfClosing = true;
    trimmedChunk = trimmedChunk.replace(/\/\s*$/, "");
  }

  const keptAttrs = [];
  let i = 0;
  const len = trimmedChunk.length;

  while (i < len) {
    while (i < len && /\s/.test(trimmedChunk[i])) i += 1;
    if (i >= len) break;

    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(trimmedChunk[i])) i += 1;
    const attrName = trimmedChunk.slice(nameStart, i);
    if (!attrName) {
      i += 1;
      continue;
    }

    let wsAfterName = i;
    while (wsAfterName < len && /\s/.test(trimmedChunk[wsAfterName])) wsAfterName += 1;

    let hasValue = false;
    let rawValue = "";
    let quoteChar = "";

    if (wsAfterName < len && trimmedChunk[wsAfterName] === "=") {
      hasValue = true;
      i = wsAfterName + 1;
      while (i < len && /\s/.test(trimmedChunk[i])) i += 1;
      if (i < len && (trimmedChunk[i] === '"' || trimmedChunk[i] === "'")) {
        quoteChar = trimmedChunk[i];
        const valStart = i + 1;
        const closeQuote = trimmedChunk.indexOf(quoteChar, valStart);
        if (closeQuote === -1) {
          rawValue = trimmedChunk.slice(valStart);
          i = len;
        } else {
          rawValue = trimmedChunk.slice(valStart, closeQuote);
          i = closeQuote + 1;
        }
      } else {
        const valStart = i;
        while (i < len && !/\s/.test(trimmedChunk[i])) i += 1;
        rawValue = trimmedChunk.slice(valStart, i);
      }
    } else {
      i = wsAfterName;
    }

    const lowerName = attrName.toLowerCase();
    // 1. Drop all event handler attributes (onload, onclick, onerror, onfocusin, etc.) and beacon ping
    if (lowerName.startsWith("on") || lowerName === "ping") {
      continue;
    }
    // 2. Drop SVG animation hooks targeting event handlers or hrefs
    if ((tagLower === "set" || tagLower === "animate") && lowerName === "attributename") {
      const targetAttr = decodeHtmlEntitiesForUriCheck(rawValue).trim().toLowerCase();
      if (targetAttr.startsWith("on") || targetAttr === "href" || targetAttr === "xlink:href") {
        continue;
      }
    }
    // 3. Drop dangerous URI schemes in href / xlink:href / src / data / action
    if (URI_ATTRS.has(lowerName) && hasValue && isDangerousUriValue(rawValue)) {
      continue;
    }
    // 4. Scrub inline style expressions / external @import
    if (lowerName === "style" && hasValue) {
      const cleanStyle = sanitizeInlineStyleValue(rawValue);
      const q = quoteChar || '"';
      keptAttrs.push(`${attrName}=${q}${cleanStyle}${q}`);
      continue;
    }

    if (!hasValue) {
      keptAttrs.push(attrName);
    } else if (quoteChar) {
      keptAttrs.push(`${attrName}=${quoteChar}${rawValue}${quoteChar}`);
    } else {
      const safeUnquoted = rawValue.replace(/"/g, "&quot;");
      keptAttrs.push(`${attrName}="${safeUnquoted}"`);
    }
  }

  const attrSuffix = keptAttrs.length > 0 ? " " + keptAttrs.join(" ") : "";
  return `<${tagNameRaw}${attrSuffix}${selfClosing ? "/>" : ">"}`;
}

/**
 * Lexical attribute-exact SVG sanitizer:
 * - Preserves text nodes between `>` and `<` (such as `oncall=primary`, `online=24/7`) verbatim.
 * - Strips external/stylesheet processing instructions (`<?xml-stylesheet ...?>`).
 * - Strips dangerous elements (`script`, `iframe`, `object`, `embed`, `applet`, `base`, `link`, `meta`).
 * - Strips `on*` event handler attributes strictly in opening-tag attribute context (quoted, single-quoted, unquoted, spaced `=`).
 * - Strips `javascript:`, `vbscript:`, and `data:text/html` URIs (including entity/whitespace obfuscation).
 */
export function sanitizeSvg(rawSvg, { inline = false } = {}) {
  const src = String(rawSvg || "");
  const out = [];
  let i = 0;

  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt === -1) {
      out.push(src.slice(i));
      break;
    }
    if (lt > i) {
      // Raw text content between tags: never altered!
      out.push(src.slice(i, lt));
    }

    // XML processing instruction <?...?>
    if (src.startsWith("<?", lt)) {
      const piEnd = src.indexOf("?>", lt + 2);
      const nextPos = piEnd === -1 ? src.length : piEnd + 2;
      const piText = src.slice(lt, nextPos);
      if (!inline && /^<\?xml(?:\s|\?)/i.test(piText) && !/^<\?xml-stylesheet\b/i.test(piText)) {
        out.push(piText);
      } else {
        // Strip external xml-stylesheet (and strip xml prolog when inlining into HTML5)
        while (i < src.length && nextPos < src.length && (src[nextPos] === "\r" || src[nextPos] === "\n")) {
          // Collapse trailing newline after stripped PI
          break;
        }
      }
      i = nextPos;
      if (out.length === 0 || (out.length === 1 && out[0].startsWith("<?xml"))) {
        while (i < src.length && (src[i] === "\r" || src[i] === "\n")) {
          if (out.length === 1 && out[0].startsWith("<?xml")) {
            out.push("\n");
          }
          i += 1;
          if (out.length === 1) break;
        }
      }
      continue;
    }

    // Comment <!-- ... -->
    if (src.startsWith("<!--", lt)) {
      const commentEnd = src.indexOf("-->", lt + 4);
      const nextPos = commentEnd === -1 ? src.length : commentEnd + 3;
      out.push(src.slice(lt, nextPos));
      i = nextPos;
      continue;
    }

    // CDATA <![CDATA[ ... ]]>
    if (src.startsWith("<![CDATA[", lt)) {
      const cdataEnd = src.indexOf("]]>", lt + 9);
      const nextPos = cdataEnd === -1 ? src.length : cdataEnd + 3;
      out.push(src.slice(lt, nextPos));
      i = nextPos;
      continue;
    }

    // Strip DOCTYPE / ENTITY declarations inside SVG
    if (src.startsWith("<!", lt)) {
      const declEnd = scanTagEndRespectingQuotes(src, lt);
      i = declEnd === -1 ? src.length : declEnd + 1;
      continue;
    }

    // Closing tag </tag>
    if (src.startsWith("</", lt)) {
      const gt = scanTagEndRespectingQuotes(src, lt);
      if (gt === -1) {
        break;
      }
      const closeName = src.slice(lt + 2, gt).trim().toLowerCase();
      if (!CONTAINER_DANGEROUS_TAGS.has(closeName) && !VOID_DANGEROUS_TAGS.has(closeName)) {
        out.push(`</${src.slice(lt + 2, gt).trim()}>`);
      }
      i = gt + 1;
      continue;
    }

    // Opening or self-closing tag <tagName ...>
    const tagMatch = /^<([A-Za-z][A-Za-z0-9:._-]*)/.exec(src.slice(lt));
    if (!tagMatch) {
      // Bare '<' in malformed text: escape safely
      out.push("&lt;");
      i = lt + 1;
      continue;
    }

    const tagNameRaw = tagMatch[1];
    const tagLower = tagNameRaw.toLowerCase();
    const gt = scanTagEndRespectingQuotes(src, lt);
    if (gt === -1) {
      // Unclosed tag at EOF: drop if dangerous, else escape
      if (!CONTAINER_DANGEROUS_TAGS.has(tagLower) && !VOID_DANGEROUS_TAGS.has(tagLower)) {
        out.push("&lt;");
        i = lt + 1;
        continue;
      }
      break;
    }

    const attrChunk = src.slice(lt + 1 + tagNameRaw.length, gt);
    const isSelfClosing = /\/\s*$/.test(attrChunk);

    if (VOID_DANGEROUS_TAGS.has(tagLower)) {
      i = gt + 1;
      continue;
    }

    if (CONTAINER_DANGEROUS_TAGS.has(tagLower)) {
      if (isSelfClosing) {
        i = gt + 1;
      } else {
        i = findMatchingClosingTagEnd(src, gt + 1, tagLower);
      }
      continue;
    }

    if (tagLower === "style") {
      const cleanOpen = sanitizeOpeningTagAttributes(tagNameRaw, attrChunk);
      if (isSelfClosing) {
        out.push(cleanOpen);
        i = gt + 1;
        continue;
      }
      const closeStyleIdx = src.toLowerCase().indexOf("</style", gt + 1);
      if (closeStyleIdx === -1) {
        i = src.length;
        continue;
      }
      const closeStyleGt = scanTagEndRespectingQuotes(src, closeStyleIdx);
      const cssBody = sanitizeInlineStyleValue(src.slice(gt + 1, closeStyleIdx));
      out.push(cleanOpen, cssBody, "</style>");
      i = closeStyleGt === -1 ? src.length : closeStyleGt + 1;
      continue;
    }

    out.push(sanitizeOpeningTagAttributes(tagNameRaw, attrChunk));
    i = gt + 1;
  }

  return out.join("").trim();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildGalleryHtml({ items, title, lang = "en" }) {
  const safeLang = lang === "ru" ? "ru" : "en";
  const defaultTitle = safeLang === "ru" ? "Галерея инфографики ShipGraphic" : "ShipGraphic Gallery";
  const pageTitle = title && String(title).trim() ? String(title).trim() : defaultTitle;
  const subtitle =
    safeLang === "ru"
      ? `${items.length} диаграмм - офлайн SSR SVG со встроенным шрифтом Montserrat (SIL OFL 1.1)`
      : `${items.length} infographic(s) - offline SSR SVG with embedded Montserrat (SIL OFL 1.1)`;

  const cards = items
    .map(
      (it) => `    <article class="card">
      <div class="chead">
        <h2>${escapeHtml(it.caption || it.id)}</h2>
        <code class="chip">${escapeHtml(it.template)}</code>
      </div>
      <div class="panes">
        <pre class="dsl"><code>${escapeHtml(it.source)}</code></pre>
        <div class="canvas">${it.inlineSvg}</div>
      </div>
    </article>`
    )
    .join("\n");

  return `<!doctype html><html lang="${safeLang}"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(pageTitle)}</title>
<style>
${getEmbeddedMontserratCss()}
:root{--bg:#f6f7f9;--panel:#ffffff;--ink:#111622;--muted:#586170;--hair:#e2e6ee;--accent:#2347d6;--code:#0f1524;--codeink:#d8def0;--canvas:#fcfdff;--sans:"Montserrat",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--mono:ui-monospace,"SF Mono","JetBrains Mono",Menlo,Consolas,monospace}
@media(prefers-color-scheme:dark){:root{--bg:#0e1116;--panel:#161b22;--ink:#e6eaf0;--muted:#99a2b0;--hair:#262c36;--accent:#7391ff;--code:#0a0e18;--canvas:#f4f6f9}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--sans);line-height:1.5}
.wrap{max-width:1080px;margin:0 auto;padding:40px 24px 68px}
h1{font-size:clamp(1.55rem,3.6vw,2.2rem);letter-spacing:-.02em;margin:0 0 8px}
.lede{color:var(--muted);margin:0 0 28px;font-size:.94rem}
.grid{display:grid;gap:24px}
.card{background:var(--panel);border:1px solid var(--hair);border-radius:14px;overflow:hidden}
.chead{padding:16px 20px 13px;border-bottom:1px solid var(--hair);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.chead h2{font-size:1.06rem;margin:0;letter-spacing:-.01em}
.chip{font-family:var(--mono);font-size:.73rem;color:var(--accent);background:rgba(35,71,214,.1);padding:4px 9px;border-radius:6px}
.panes{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1fr)}
.dsl{margin:0;padding:18px 20px;background:var(--code);color:var(--codeink);font-family:var(--mono);font-size:.77rem;line-height:1.62;white-space:pre;overflow-x:auto;tab-size:2}
.canvas{padding:16px;background:var(--canvas);display:flex;align-items:center;justify-content:center;min-height:140px;border-left:1px solid var(--hair)}
.canvas svg{max-width:100%;height:auto;display:block}
.canvas svg,.canvas svg *{font-family:"Montserrat",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif !important}
@media(max-width:780px){.panes{grid-template-columns:1fr}.canvas{border-left:none;border-top:1px solid var(--hair)}}
</style>
<body>
<div class="wrap">
  <h1>${escapeHtml(pageTitle)}</h1>
  <p class="lede">${escapeHtml(subtitle)}</p>
  <div class="grid">
${cards}
  </div>
</div>
</body></html>
`;
}

export async function renderSingleSpecToSvg(spec) {
  const vendor = await loadVendorEngine();
  const knownTemplatesSet = new Set(vendor.getTemplates());
  const validated = validateDslSpec(spec, spec.id || "inline-spec", {
    parseSyntax: vendor.parseSyntax,
    knownTemplatesSet
  });
  const rawSvg = await vendor.renderToString(validated.renderInput);
  const standaloneSvg = sanitizeSvg(rawSvg, { inline: false });
  const inlineSvg = sanitizeSvg(rawSvg, { inline: true });
  return {
    id: validated.id,
    caption: validated.caption,
    template: validated.template,
    source: validated.sourceText,
    svg: standaloneSvg,
    inlineSvg
  };
}

export async function renderSpecs({
  inputPath = null,
  example = null,
  lang = "en",
  formats = new Set(["svg", "html"]),
  outDir = "out",
  scale = 2,
  title = "",
  chromePath = "",
  noSandbox = false,
  onLog = () => {}
}) {
  // Phase 1: fast input path/file/JSON check BEFORE loading vendor or creating outDir
  const files = resolveInputFiles({
    inputPath,
    example,
    lang,
    packageRoot: PACKAGE_ROOT
  });

  // Phase 2: load vendor and validate all specs against parseSyntax + template registry BEFORE creating outDir
  const vendor = await loadVendorEngine();
  const knownTemplatesSet = new Set(vendor.getTemplates());
  const validatedSpecs = parseAndValidateFiles(files, {
    parseSyntax: vendor.parseSyntax,
    knownTemplatesSet
  });

  // Phase 3: render all specs to sanitized SVG in memory
  const items = [];
  for (const spec of validatedSpecs) {
    let rawSvg;
    try {
      rawSvg = await vendor.renderToString(spec.renderInput);
    } catch (err) {
      throw new RuntimeRenderError(
        `Failed to render "${spec.id}" (${spec.template}): ${err instanceof Error ? err.message : String(err)}`
      );
    }
    const standaloneSvg = sanitizeSvg(rawSvg, { inline: false });
    const inlineSvg = sanitizeSvg(rawSvg, { inline: true });
    const viewBox = (inlineSvg.match(/viewBox="([^"]+)"/) || [])[1] || "?";
    items.push({
      id: spec.id,
      caption: spec.caption,
      template: spec.template,
      source: spec.sourceText,
      svg: standaloneSvg,
      inlineSvg,
      viewBox
    });
    onLog(`[svg] ${spec.id} (${spec.template}) viewBox=${viewBox}`);
  }

  // Phase 4: write SVG and HTML outputs first (so mixed svg,html,png preserves valid SVG & HTML even if PNG fails!)
  const resolvedOut = path.resolve(outDir);
  if (formats.has("svg") || formats.has("html")) {
    fs.mkdirSync(resolvedOut, { recursive: true });
  }

  if (formats.has("svg")) {
    for (const item of items) {
      if (!isSafeOutputId(item.id)) {
        throw new RuntimeRenderError(`Refusing to write unsafe output filename id "${item.id}"`);
      }
      const targetSvg = path.resolve(resolvedOut, `${item.id}.svg`);
      if (path.dirname(targetSvg) !== resolvedOut) {
        throw new RuntimeRenderError(`Output path escaped target directory: ${item.id}`);
      }
      fs.writeFileSync(targetSvg, item.svg + "\n", "utf8");
    }
  }

  if (formats.has("html")) {
    const html = buildGalleryHtml({ items, title, lang });
    fs.writeFileSync(path.join(resolvedOut, "index.html"), html, "utf8");
    onLog(`[html] ${path.join(resolvedOut, "index.html")}`);
  }

  // Phase 5: only search/launch Chromium if PNG was explicitly requested
  if (formats.has("png")) {
    await renderPngsWithCdp(
      items.map((it) => ({ id: it.id, svg: it.inlineSvg })),
      {
        outDir: resolvedOut,
        scale,
        chromePath,
        noSandbox,
        fontCss: getEmbeddedMontserratCss(),
        onLog
      }
    );
  }

  return { items, outDir: resolvedOut };
}
