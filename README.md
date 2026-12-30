**English** | [Русский](./README.ru.md) | [简体中文](./README.zh-CN.md) | [Español](./README.es.md)

# ShipGraphic - Zero-Dependency Offline Vector Infographic Studio

**ShipGraphic** (`shipgraphic`) is a cross-platform Node.js `>= 22.4.0` ESM CLI (`"dependencies": {}`) that compiles a compact indentation-based text DSL or JSON specification into sanitized vector `.svg` files, strict-CSP `index.html` galleries with embedded offline `SIL OFL 1.1` variable fonts, and crisp high-DPI `.png` images via built-in `WebSocket` Chrome DevTools Protocol (CDP).

[Why ShipGraphic](#why-shipgraphic) · [Quick Start](#quick-start) · [DSL & Examples](#compact-text-dsl-and-built-in-examples) · [CLI & Exit Codes](#cli-reference-and-exit-codes) · [Offline Security](#offline-security-svg-sanitization-and-supply-chain) · [Ecosystem](#shipsense-ecosystem) · [Credits & License](#credits-and-license)

---

## Why ShipGraphic

AI coding agents and engineering teams routinely need publication-ready funnels, system architecture flows, `A vs B` trade-off matrices, roadmaps, verification pyramids, and org charts for technical specs, pull requests, slide decks, and release posts. Raw ASCII diagrams look rough in stakeholder decks, hand-authored SVG coordinates waste tokens, and cloud infographic tools leak private business numbers or require heavy `puppeteer` / `playwright` npm dependency trees.

ShipGraphic solves this in a single zero-dependency package:

- **Zero runtime npm dependencies (`"dependencies": {}`):** Ships a pre-bundled, license-audited `@antv/infographic` (`0.2.19`) SSR engine (`276` templates) that renders `.svg` and `index.html` instantaneously on Linux, macOS, and Windows with `0` transitive downloads and without a browser.
- **100% offline privacy (`0` external network calls):** `globalThis.fetch` is blocked before loading the SSR bundle so item labels and descriptions never leave your machine, external `<?xml-stylesheet ...?>` links are stripped, and CDP `Fetch.requestPaused` rejects any non-`data:` subresource inside headless Chromium.
- **Embedded offline typography (`Latin` + `Cyrillic`):** Bundles `Montserrat` (`SIL Open Font License 1.1`) as `data:font/woff2;base64,...` inside generated HTML5 previews and PNG renders so English and Russian diagrams look identical on air-gapped CI servers.
- **Zero-dependency high-DPI PNG export (`--scale 1..4`):** Uses Node `>= 22.4.0` native global `WebSocket` to drive any local Chrome/Chromium binary (system install or local Playwright/Puppeteer cache) with `captureBeyondViewport: true` so tall vertical roadmaps (`> 1200px`) never clip.
- **Portable `agentskills.io` skill:** One command teaches Claude Code, Codex, Antigravity, and 35+ coding agents the verified DSL templates and pitfalls.

---

## Quick Start

Requires **Node.js >= 22.4.0** (`SVG` and `HTML` need no browser; `PNG` uses any local Chrome/Chromium or cached Playwright/Puppeteer browser).

```bash
# 1. Render a built-in example offline to sanitized SVG + strict-CSP HTML5 (works without a browser):
npx --yes github:Avalon-27reg/shipgraphic render --example funnel --format svg,html --out ./out

# 2. Render all 6 built-in examples in English or Russian:
npx --yes github:Avalon-27reg/shipgraphic render --example all --lang en --format svg,html --out ./out-en
npx --yes github:Avalon-27reg/shipgraphic render --example all --lang ru --format svg,html --out ./out-ru

# 3. Export crisp @2x PNG alongside SVG and HTML (pass --no-sandbox on restricted non-root Linux):
npx --yes github:Avalon-27reg/shipgraphic render --example roadmap --format all --scale 2 --out ./out

# 4. Copy the 6 editable .dsl examples into your workspace or browse 276 template names:
npx --yes github:Avalon-27reg/shipgraphic examples --lang en ./examples
npx --yes github:Avalon-27reg/shipgraphic templates --family sequence-

# 5. Install the agentskills.io skill into Claude Code, Codex, Antigravity, or OpenCode:
npx --yes skills add Avalon-27reg/shipgraphic
```

---

## Compact Text DSL and Built-In Examples

Write a `.dsl` file using 2-space indentation (full syntax guide in [`docs/SYNTAX.md`](./docs/SYNTAX.md) and [`docs/SYNTAX.ru.md`](./docs/SYNTAX.ru.md)):

```text
infographic sequence-funnel-simple
data
  title B2B SaaS Self-Serve Conversion Funnel
  desc Monthly cohort progression from documentation visit to annual plan
  items
    - label Documentation Visitors
      desc 40,000 developers reading technical guides and API quickstarts
      value 40000
    - label Activated Pipelines
      desc 1,180 workspaces passing automated release gates in week one
      value 1180
    - label Paid Team Subscriptions
      desc 390 organizations upgrading to multi-environment production seats
      value 390
```

| `--example` Name | Template Used | Diagram Family |
|---|---|---|
| `funnel` | `sequence-funnel-simple` | Multi-stage conversion & pipeline funnel |
| `architecture` | `relation-dagre-flow-lr-compact-card` | Directed system architecture & event flow (`nodes` + `relations`) |
| `compare` | `compare-hierarchy-left-right-circle-node-plain-text` | Two-sided `A vs B` engineering trade-off comparison (`compares`) |
| `roadmap` | `sequence-roadmap-vertical-simple` | Multi-phase vertical delivery & migration roadmap |
| `pyramid` | `sequence-pyramid-simple` | Layered testing & verification pyramid |
| `orgchart` | `hierarchy-tree-curved-line-compact-card` | Multi-level engineering organization tree (`root` + `children`) |

---

## CLI Reference and Exit Codes

```bash
# Render a single .dsl / .txt / .json file or an entire directory of specs:
npx --yes github:Avalon-27reg/shipgraphic render ./specs/architecture.dsl \
  --format svg,html,png \
  --scale 2 \
  --title "Platform Architecture" \
  --lang en \
  --out ./out
```

| Exit Code | Condition | Disk Guarantee |
|---|---|---|
| `0` | All requested formats (`svg`, `html`, `png`) rendered cleanly | Sanitized `.svg`, `index.html`, and/or `.png` written to `--out` |
| `2` | Node `< 22.4.0`, unknown subcommand/flag, missing or empty input, invalid `--format`/`--lang`/`--scale`, or DSL/JSON syntax error | Fails in `< 1s` without stack traces; `0` output files or directories created |
| `1` | `--format png` failed (no Chrome/Chromium found, or Linux sandbox blocked without `--no-sandbox` / `SHIPGRAPHIC_NO_SANDBOX=1`) | `0` empty or partial `.png` files; in mixed `svg,html,png` mode, valid `.svg` and `index.html` are preserved |

---

## Offline Security, SVG Sanitization, and Supply Chain

- **Lexical Attribute-Exact SVG Sanitizer:** Strips `<script>`, `<iframe>`, `<object>`, `<embed>`, external `<?xml-stylesheet ...?>` declarations, opening-tag `on*` event attributes (quoted, single-quoted, unquoted, or spaced like `onload = "..."`), and `javascript:`, `vbscript:`, and `data:text/html` URIs (including HTML entity obfuscation) while leaving legitimate user labels such as `oncall=primary` and `online=24/7` untouched.
- **Strict HTML5 Content-Security-Policy:** Every generated `index.html` enforces `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;`.
- **Hardened CDP Headless Capture:** When rendering PNGs, Chromium runs with `Emulation.setScriptExecutionDisabled({ value: true })` and `Fetch.enable` allowing only `about:blank` and `data:`, terminating the entire browser process group and temporary `--user-data-dir` in `finally`.
- **Supply-Chain Hygiene:** `.npmrc` enforces `ignore-scripts=true`, runtime `dependencies` is `{}` (`0` install-time scripts), and `scripts/build-vendor.mjs` extracts every bundled module from `esbuild` metafile into [`vendor/antv-licenses.json`](./vendor/antv-licenses.json) verified against [`CREDITS.md`](./CREDITS.md).

---

## ShipSense Ecosystem

ShipGraphic is part of an open-source product line for disciplined AI-assisted engineering:

| Product | Focus | Status |
|---|---|---|
| **[ShipSense](https://github.com/Avalon-27reg/shipsense)** | Zero-dependency CLI toolkit, 66 production field rules, mechanical code guards, and 19 portable agent skills | Live (MIT) |
| **[ShipQueue](https://github.com/Avalon-27reg/shipqueue)** | Autonomous multi-model delivery harness and release queue executing audited ShipSense plans | Live (MIT) |
| **[ShipBench](https://github.com/Avalon-27reg/ship-bench)** | Visual two-tier TypeScript coding agent benchmark with hidden tests, offline Playwright verification, and Before/After scorecards | Live (MIT) |
| **[Founder-Mastery](https://github.com/Avalon-27reg/founder-mastery)** | Non-code founder advisory board (copywriting, GEO/AI search visibility, management, HR, service operations, finance) and `.docx` handover pack | Live (MIT) |
| **ShipGraphic** | Zero-dependency vector SVG, HTML, and PNG infographic CLI driven from a compact text DSL | This repository (MIT) |
| **[Local-Agent-Kit](https://github.com/Avalon-27reg/local-agent-kit)** | Infrastructure bridges for local vLLM/Qwen coding agents (multimodal image cap, header proxy, and mobile voice/thread Telegram remote) | Live (MIT) |

---

## Credits and License

- **License:** Released under the [MIT License](./LICENSE).
- **Third-Party Notices:** The pre-bundled offline SSR engine (`vendor/antv-infographic-ssr.mjs`) embeds `@antv/infographic@0.2.19` and permissive dependencies (`MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Unlicense`) listed in [`vendor/antv-licenses.json`](./vendor/antv-licenses.json), offline typography embeds `Montserrat` under `SIL Open Font License 1.1` ([`assets/fonts/OFL.txt`](./assets/fonts/OFL.txt)), and repository guards build on `ShipSense` / `addyosmani/agent-skills` (`MIT`). Full notices live in [CREDITS.md](./CREDITS.md).
