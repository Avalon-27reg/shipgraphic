---
name: shipgraphic
description: Zero-dependency offline vector infographic generator turning a compact text DSL or JSON spec into sanitized SVG, strict-CSP HTML5 previews, and crisp headless Chromium PNGs. Trigger when the user asks to draw an infographic, architecture flow, conversion funnel, A vs B comparison, roadmap, pyramid, or org chart for docs, slides, or chat posts.
---

# ShipGraphic - Offline Vector Infographic Studio (`DSL -> SVG / HTML / PNG`)

Install this skill across 35+ AI coding agents via the `agentskills.io` CLI:

```bash
npx --yes skills add Avalon-27reg/shipgraphic
```

`ShipGraphic` runs on **Node.js >= 22.4.0** with **zero runtime npm dependencies** (`"dependencies": {}`) and **zero external network calls**. It turns a compact indentation-based DSL into sanitized `.svg` files, strict-CSP `index.html` galleries (with embedded offline `SIL OFL 1.1` `Montserrat` variable fonts supporting Latin and Cyrillic), and optional high-DPI `.png` images via native Chrome DevTools Protocol (`WebSocket`).

## Workflow

1. **Extract Structural Facts:** Gather concrete steps, components, metrics, or trade-offs from the user's codebase or document. Do not invent numbers.
2. **Select a Verified Template:** Read [`references/SYNTAX.md`](./references/SYNTAX.md) (or list templates via `templates --family <prefix>`) and pick the matching family:
   - Funnel -> `sequence-funnel-simple`
   - Architecture / pipeline -> `relation-dagre-flow-lr-compact-card` (`nodes` + `relations`)
   - Two-sided comparison (`A vs B`) -> `compare-hierarchy-left-right-circle-node-plain-text` (`compares` with `children`)
   - Vertical roadmap / steps -> `sequence-roadmap-vertical-simple` or `sequence-steps-simple`
   - Layered pyramid -> `sequence-pyramid-simple`
   - Org chart / hierarchy -> `hierarchy-tree-curved-line-compact-card` (`root` + `children`)
   - Feature grid / checklist -> `list-grid-badge-card` or `list-column-done-list`
3. **Write the `.dsl` File:** Indentation is 2 spaces per level (`data` at 0, `title`/`desc`/container at 2, `- label` at 4, item fields at 6).
4. **Render Offline (`SVG`, `HTML`, and/or `PNG`):**

   ```bash
   # Render a custom .dsl file (or directory of .dsl/.json files) to SVG + strict-CSP HTML (no browser required):
   npx --yes github:Avalon-27reg/shipgraphic render ./diagram.dsl --format svg,html --out ./out --lang en

   # Render SVG + HTML + @2x PNG (uses local Chrome/Chromium or Playwright/Puppeteer cache):
   npx --yes github:Avalon-27reg/shipgraphic render ./diagram.dsl --format all --scale 2 --out ./out

   # On unprivileged Linux hosts where Chromium userns sandbox is restricted, add --no-sandbox:
   npx --yes github:Avalon-27reg/shipgraphic render ./diagram.dsl --format png --scale 2 --no-sandbox --out ./out

   # Render built-in examples (funnel | architecture | compare | roadmap | pyramid | orgchart | all):
   npx --yes github:Avalon-27reg/shipgraphic render --example all --lang en --format svg,html --out ./out

   # Copy all 6 built-in .dsl examples into a local folder or list templates:
   npx --yes github:Avalon-27reg/shipgraphic examples --lang en ./examples
   npx --yes github:Avalon-27reg/shipgraphic templates --family sequence-
   ```

5. **Inspect Output:** Verify `./out/<name>.svg` and `./out/index.html` (and `./out/<name>.png` when requested) to confirm every label fits cleanly without truncation.

## Troubleshooting & Exit Codes

| Exit Code | Cause | Action |
|---|---|---|
| `exit 0` | Requested outputs rendered cleanly | Deliver `.svg`, `index.html`, or `.png` to the user |
| `exit 2` | Node `< 22.4.0`, unknown flag, empty input, or DSL/JSON validation error | Fix the reported line/template in the `.dsl` file (`0` partial files are written) |
| `exit 1` (missing browser) | `--format png` or `all` requested without Chrome/Chromium on the host | Install Chrome/Chromium or run `npx playwright install chromium` (in mixed `svg,html,png` mode, `.svg` and `index.html` are still saved) |
| `exit 1` (Linux sandbox) | Chromium failed to start userns/SUID sandbox on non-root Linux | Re-run with `--no-sandbox` or `SHIPGRAPHIC_NO_SANDBOX=1` |
