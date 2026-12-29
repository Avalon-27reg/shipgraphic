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

async function runVendorRenderSilencingOfflineNotice(fn) {
  const origError = console.error;
  const origWarn = console.warn;
  const isExpectedOfflineBlockLog = (args) =>
    args.some((arg) => {
      const text =
        arg instanceof Error
          ? `${arg.message}\n${arg.stack || ""}`
          : typeof arg === "string"
            ? arg
            : String(arg ?? "");
      return (
        text.includes("ShipGraphic offline mode blocked external fetch") ||
        text.includes("Failed to query icon for") ||
        text.includes("Failed to fetch font CSS:")
      );
    });

  console.error = (...args) => {
    if (isExpectedOfflineBlockLog(args)) return;
    origError.apply(console, args);
  };
  console.warn = (...args) => {
    if (isExpectedOfflineBlockLog(args)) return;
    origWarn.apply(console, args);
  };
  try {
    return await fn();
  } finally {
    console.error = origError;
    console.warn = origWarn;
  }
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

const CONTAINER_DANGEROUS_TAGS = new Set([
  "script",
  "iframe",
  "object",
  "applet",
  "form",
  "textarea",
  "select",
  "button",
  "option",
  "audio",
  "video",
  "canvas",
  "template",
  "noscript",
  "noembed",
  "noframes",
  "plaintext",
  "xmp",
  "marquee",
  "animate",
  "animatetransform",
  "animatemotion",
  "animatecolor",
  "set",
  "handler",
  "listener",
  "math",
  "annotation-xml"
]);

const RAWTEXT_DANGEROUS_TAGS = new Set([
  "script",
  "iframe",
  "textarea",
  "noembed",
  "noframes",
  "xmp",
  "plaintext"
]);

const VOID_DANGEROUS_TAGS = new Set([
  "embed",
  "base",
  "link",
  "meta",
  "input",
  "source",
  "track",
  "param",
  "portal",
  "mpath",
  "discard"
]);

const URI_ATTRS = new Set([
  "href",
  "xlink:href",
  "src",
  "data",
  "action",
  "formaction",
  "poster",
  "xlink:arcrole",
  "xlink:role"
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

// Pure ASCII lowercasing (0x41..0x5A only) - never changes UTF-16 length on Unicode chars such as U+0130.
function asciiLower(str) {
  return String(str || "").replace(/[A-Z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32));
}

function escapeXmlText(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttrValue(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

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
        const key = asciiLower(named);
        if (key in NAMED_HTML_ENTITIES) {
          return NAMED_HTML_ENTITIES[key];
        }
      }
      return full;
    }
  );
}

const SAFE_LOCAL_FRAGMENT_RE = /^#[A-Za-z0-9_.:-]+$/;
const SAFE_OFFLINE_DATA_URI_RE =
  /^data:(?:image\/(?:png|jpeg|jpg|webp|gif)|font\/woff2);base64,[A-Za-z0-9+/=\s]+$/i;

function isAllowedOfflineUri(rawValue) {
  const decoded = decodeHtmlEntitiesForUriCheck(rawValue).trim();
  if (!decoded) return false;
  if (SAFE_LOCAL_FRAGMENT_RE.test(decoded)) return true;
  if (SAFE_OFFLINE_DATA_URI_RE.test(decoded)) return true;
  return false;
}

function decodeCssCommentsAndEscapes(rawCss) {
  let css = String(rawCss || "");
  for (let pass = 0; pass < 2; pass += 1) {
    // Remove all CSS comments (including unclosed trailing /*...)
    while (css.includes("/*")) {
      const next = css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "");
      if (next === css) break;
      css = next;
    }
    // Decode CSS hex escapes: \XXXXXX followed by optional single whitespace or CRLF
    css = css.replace(/\\([0-9a-fA-F]{1,6})(?:\r\n|[ \t\r\n\f])?/g, (_m, hex) => {
      const cp = Number.parseInt(hex, 16);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        return "\uFFFD";
      }
      return String.fromCodePoint(cp);
    });
    // Decode remaining non-newline CSS character escapes
    css = css.replace(/\\([^\r\n0-9a-fA-F])/g, "$1");
  }
  return css;
}

function sanitizeCssText(rawCss, { fromAttribute = false } = {}) {
  const initial = fromAttribute ? decodeHtmlEntitiesForUriCheck(rawCss) : String(rawCss || "");
  let css = decodeCssCommentsAndEscapes(initial);
  // Valid SVG/HTML CSS rules never require literal '<' or '>'; strip them to prevent tag breakout
  css = css.replace(/[<>]/g, "");

  // Remove @import, @charset, expression(), -moz-binding, behavior:
  let prev;
  do {
    prev = css;
    css = css
      .replace(/@import\b[^;{}]*(?:;|\{|$)/gi, "")
      .replace(/@charset\b[^;]*;?/gi, "")
      .replace(/expression\s*\([^)]*\)/gi, "")
      .replace(/expression\s*\(/gi, "")
      .replace(/-moz-binding\s*:[^;{}]*/gi, "")
      .replace(/(?:^|[;{\s])behavior\s*:[^;{}]*/gi, "");
  } while (css !== prev);

  // Strict offline whitelist on all url(...) tokens
  css = css.replace(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi, (_full, dq, sq, uq) => {
    const candidate = String(dq ?? sq ?? uq ?? "").trim();
    if (isAllowedOfflineUri(candidate)) {
      return `url("${candidate.replace(/"/g, "")}")`;
    }
    return "";
  });
  // Strip any unclosed trailing url(...
  css = css.replace(/url\s*\([^)]*$/gi, "");
  return css;
}

function parseOpeningTag(src, lt, tagNameRaw) {
  const len = src.length;
  let pos = lt + 1 + tagNameRaw.length;
  if (pos >= len) return { valid: false };
  const boundary = src[pos];
  if (boundary !== ">" && boundary !== "/" && !/[\t\n\f\r ]/.test(boundary)) {
    return { valid: false };
  }

  const attrs = [];
  while (pos < len) {
    while (pos < len && /[\t\n\f\r ]/.test(src[pos])) pos += 1;
    if (pos >= len) return { valid: false };

    const ch = src[pos];
    if (ch === ">") {
      return { valid: true, endIdx: pos + 1, selfClosing: false, attrs };
    }
    if (ch === "/") {
      if (pos + 1 < len && src[pos + 1] === ">") {
        return { valid: true, endIdx: pos + 2, selfClosing: true, attrs };
      }
      pos += 1;
      continue;
    }
    if (ch === "<") {
      return { valid: false };
    }

    const nameMatch = /^[A-Za-z_:][A-Za-z0-9:._-]*/.exec(src.slice(pos));
    if (!nameMatch) {
      // Stray quote or punctuation outside '= value': skip without entering quote mode
      pos += 1;
      continue;
    }

    const attrName = nameMatch[0];
    pos += attrName.length;

    while (pos < len && /[\t\n\f\r ]/.test(src[pos])) pos += 1;
    if (pos >= len) return { valid: false };

    let hasValue = false;
    let rawValue = "";

    if (src[pos] === "=") {
      hasValue = true;
      pos += 1;
      while (pos < len && /[\t\n\f\r ]/.test(src[pos])) pos += 1;
      if (pos >= len) return { valid: false };

      const quote = src[pos];
      if (quote === '"' || quote === "'") {
        const closeQuote = src.indexOf(quote, pos + 1);
        if (closeQuote === -1) {
          return { valid: false };
        }
        rawValue = src.slice(pos + 1, closeQuote);
        pos = closeQuote + 1;
      } else {
        const valStart = pos;
        while (pos < len) {
          const vc = src[pos];
          if (/[\t\n\f\r >"'<=`]/.test(vc)) break;
          if (vc === "/" && pos + 1 < len && src[pos + 1] === ">") break;
          pos += 1;
        }
        if (pos < len && src[pos] === "<") {
          return { valid: false };
        }
        rawValue = src.slice(valStart, pos);
      }
    }

    attrs.push({ name: attrName, hasValue, value: rawValue });
  }

  return { valid: false };
}

function scanHtml5EndTagClose(src, afterNameIdx) {
  const dummyParsed = parseOpeningTag(" " + src.slice(afterNameIdx), 0, "");
  if (dummyParsed.valid) {
    return afterNameIdx + dummyParsed.endIdx - 1;
  }
  const gt = src.indexOf(">", afterNameIdx);
  return gt === -1 ? src.length : gt + 1;
}

function findDangerousContainerEnd(src, fromIdx, tagLower) {
  if (tagLower === "plaintext") {
    return src.length;
  }
  const escaped = escapeRegExp(tagLower);
  if (RAWTEXT_DANGEROUS_TAGS.has(tagLower) || tagLower === "style") {
    const closeRe = new RegExp(`<\\/${escaped}(?=[\\s/>])`, "gi");
    closeRe.lastIndex = fromIdx;
    const m = closeRe.exec(src);
    if (!m) return src.length;
    return scanHtml5EndTagClose(src, m.index + 2 + tagLower.length);
  }

  const tokenRe = new RegExp(`<(\\/?)(${escaped})(?=[\\s/>])`, "gi");
  tokenRe.lastIndex = fromIdx;
  let depth = 1;
  let match;
  while ((match = tokenRe.exec(src)) !== null) {
    const isClose = match[1] === "/";
    if (isClose) {
      const nextIdx = scanHtml5EndTagClose(src, match.index + 2 + match[2].length);
      depth -= 1;
      if (depth <= 0) {
        return nextIdx;
      }
      tokenRe.lastIndex = nextIdx;
    } else {
      const parsedInner = parseOpeningTag(src, match.index, match[2]);
      if (!parsedInner.valid) {
        return src.length;
      }
      if (!parsedInner.selfClosing) {
        depth += 1;
      }
      tokenRe.lastIndex = parsedInner.endIdx;
    }
  }
  return src.length;
}

function hasDisallowedCssUrlInAttr(rawValue) {
  const decoded = decodeCssCommentsAndEscapes(decodeHtmlEntitiesForUriCheck(rawValue));
  if (!/url\s*\(/i.test(decoded)) return false;
  let disallowed = false;
  const rest = decoded.replace(
    /url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi,
    (_full, dq, sq, uq) => {
      const candidate = String(dq ?? sq ?? uq ?? "").trim();
      if (!isAllowedOfflineUri(candidate)) {
        disallowed = true;
      }
      return "";
    }
  );
  if (/url\s*\(/i.test(rest)) {
    disallowed = true;
  }
  return disallowed;
}

function serializeSanitizedTag(tagNameRaw, attrs, selfClosing) {
  const kept = [];
  for (const attr of attrs) {
    const lowerName = asciiLower(attr.name);
    // 1. Drop event handlers, ping beacons, and iframe srcdoc
    if (lowerName.startsWith("on") || lowerName === "ping" || lowerName === "srcdoc") {
      continue;
    }
    // 2. Enforce strict offline URI whitelist on all URI attributes
    if (URI_ATTRS.has(lowerName)) {
      if (!attr.hasValue || !isAllowedOfflineUri(attr.value)) {
        continue;
      }
      const normalizedUri = decodeHtmlEntitiesForUriCheck(attr.value).trim();
      kept.push(`${attr.name}="${escapeAttrValue(normalizedUri)}"`);
      continue;
    }
    // 3. Sanitize inline style attribute
    if (lowerName === "style") {
      const cleanStyle = sanitizeCssText(attr.hasValue ? attr.value : "", { fromAttribute: true });
      kept.push(`${attr.name}="${escapeAttrValue(cleanStyle)}"`);
      continue;
    }
    // 4. Check presentation attributes containing url(...) (e.g. fill="url(#grad)") against offline whitelist
    if (attr.hasValue && hasDisallowedCssUrlInAttr(attr.value)) {
      continue;
    }

    const serializedVal = attr.hasValue ? escapeAttrValue(attr.value) : "";
    kept.push(`${attr.name}="${serializedVal}"`);
  }

  const attrSuffix = kept.length > 0 ? " " + kept.join(" ") : "";
  return `<${tagNameRaw}${attrSuffix}${selfClosing ? "/>" : ">"}`;
}

/**
 * HTML5/XML-aligned lexical attribute-exact SVG sanitizer:
 * - Never calls Unicode `.toLowerCase()` on multi-char strings for index arithmetic.
 * - Preserves text nodes between `>` and `<` (such as `oncall=primary`, `online=24/7`) verbatim.
 * - Strips all comments (`<!-->`, `<!--->`, `<!-- ... -->`, `<!-- ... --!>`) and converts `<![CDATA[...]]>` to escaped text.
 * - Strips external/stylesheet processing instructions (`<?xml-stylesheet ...?>`).
 * - Strips dangerous elements (`script`, `iframe`, `object`, `embed`, `form`, `input`, `button`, SMIL `animate`/`set`, etc.).
 * - Validates closing tags strictly (`</tagName>`) and tokenizes opening tags with an HTML5-compatible attribute state machine.
 * - Enforces a strict offline URI and CSS `url(...)` whitelist (`#fragment` and base64 raster/font `data:` URIs only).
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
      out.push(src.slice(i, lt));
    }

    // 1. XML processing instruction <?...?>
    if (src.startsWith("<?", lt)) {
      const piEnd = src.indexOf("?>", lt + 2);
      const nextPos = piEnd === -1 ? src.length : piEnd + 2;
      const piText = src.slice(lt, nextPos);
      if (
        !inline &&
        /^<\?xml(?:\s|\?)/i.test(piText) &&
        !/^<\?xml-stylesheet\b/i.test(piText) &&
        !piText.slice(2, -2).includes(">")
      ) {
        out.push('<?xml version="1.0" encoding="UTF-8"?>');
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

    // 2. HTML/XML comments <!-- ... --> / <!--> / <!---> / --!> -> stripped completely
    if (src.startsWith("<!--", lt)) {
      if (src.startsWith("<!-->", lt)) {
        i = lt + 5;
        continue;
      }
      if (src.startsWith("<!--->", lt)) {
        i = lt + 6;
        continue;
      }
      const stdEnd = src.indexOf("-->", lt + 4);
      const bangEnd = src.indexOf("--!>", lt + 4);
      if (stdEnd === -1 && bangEnd === -1) {
        i = src.length;
        break;
      }
      if (stdEnd !== -1 && (bangEnd === -1 || stdEnd < bangEnd)) {
        i = stdEnd + 3;
      } else {
        i = bangEnd + 4;
      }
      continue;
    }

    // 3. CDATA <![CDATA[ ... ]]> -> converted to escaped XML/HTML text
    if (/^<!\[cdata\[/i.test(src.slice(lt, lt + 9))) {
      const cdataEnd = src.indexOf("]]>", lt + 9);
      const inner = cdataEnd === -1 ? src.slice(lt + 9) : src.slice(lt + 9, cdataEnd);
      out.push(escapeXmlText(inner));
      i = cdataEnd === -1 ? src.length : cdataEnd + 3;
      continue;
    }

    // 4. Other <! ... > declarations / bogus comments -> close at first '>' (HTML5 bogus comment semantics)
    if (src.startsWith("<!", lt)) {
      const firstGt = src.indexOf(">", lt + 2);
      i = firstGt === -1 ? src.length : firstGt + 1;
      continue;
    }

    // 5. Strict closing tag </tagName>
    if (src.startsWith("</", lt)) {
      const closeMatch = /^<\/([A-Za-z][A-Za-z0-9:._-]*)\s*>/.exec(src.slice(lt));
      if (!closeMatch) {
        // Malformed closing tag (e.g. </g a=1">): neutralize '<' so neither XML nor HTML5 parses it as a tag
        out.push("&lt;");
        i = lt + 1;
        continue;
      }
      const closeRaw = closeMatch[1];
      const closeLower = asciiLower(closeRaw);
      if (
        !CONTAINER_DANGEROUS_TAGS.has(closeLower) &&
        !VOID_DANGEROUS_TAGS.has(closeLower) &&
        closeLower !== "style"
      ) {
        out.push(`</${closeRaw}>`);
      }
      i = lt + closeMatch[0].length;
      continue;
    }

    // 6. Opening or self-closing tag <tagName ...>
    const tagMatch = /^<([A-Za-z][A-Za-z0-9:._-]*)/.exec(src.slice(lt));
    if (!tagMatch) {
      out.push("&lt;");
      i = lt + 1;
      continue;
    }

    const tagNameRaw = tagMatch[1];
    const tagLower = asciiLower(tagNameRaw);
    const parsedTag = parseOpeningTag(src, lt, tagNameRaw);

    if (!parsedTag.valid) {
      if (CONTAINER_DANGEROUS_TAGS.has(tagLower) || tagLower === "style") {
        i = findDangerousContainerEnd(src, lt + 1 + tagNameRaw.length, tagLower);
        continue;
      }
      if (VOID_DANGEROUS_TAGS.has(tagLower)) {
        const nextGt = src.indexOf(">", lt + 1 + tagNameRaw.length);
        i = nextGt === -1 ? src.length : nextGt + 1;
        continue;
      }
      out.push("&lt;");
      i = lt + 1;
      continue;
    }

    if (VOID_DANGEROUS_TAGS.has(tagLower)) {
      i = parsedTag.endIdx;
      continue;
    }

    if (CONTAINER_DANGEROUS_TAGS.has(tagLower)) {
      if (parsedTag.selfClosing) {
        i = parsedTag.endIdx;
      } else {
        i = findDangerousContainerEnd(src, parsedTag.endIdx, tagLower);
      }
      continue;
    }

    if (tagLower === "style") {
      const cleanOpen = serializeSanitizedTag(tagNameRaw, parsedTag.attrs, parsedTag.selfClosing);
      if (parsedTag.selfClosing) {
        out.push(cleanOpen);
        i = parsedTag.endIdx;
        continue;
      }
      const closeStyleRe = /<\/style(?=[\s/>])/gi;
      closeStyleRe.lastIndex = parsedTag.endIdx;
      const closeMatch = closeStyleRe.exec(src);
      if (!closeMatch) {
        i = src.length;
        continue;
      }
      const closeEnd = scanHtml5EndTagClose(src, closeMatch.index + 7);
      const cleanCss = sanitizeCssText(src.slice(parsedTag.endIdx, closeMatch.index));
      out.push(cleanOpen, cleanCss, "</style>");
      i = closeEnd;
      continue;
    }

    out.push(serializeSanitizedTag(tagNameRaw, parsedTag.attrs, parsedTag.selfClosing));
    i = parsedTag.endIdx;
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
  const rawSvg = await runVendorRenderSilencingOfflineNotice(() =>
    vendor.renderToString(validated.renderInput)
  );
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
  chromePath = null,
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
      rawSvg = await runVendorRenderSilencingOfflineNotice(() =>
        vendor.renderToString(spec.renderInput)
      );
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
