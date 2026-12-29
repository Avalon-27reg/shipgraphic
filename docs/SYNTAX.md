# ShipGraphic DSL Syntax Reference

`ShipGraphic` compiles a compact indentation-based text DSL (or structured JSON object) into sanitized standalone `.svg`, strict-CSP `index.html`, and high-DPI `.png` infographics completely offline (`0` runtime npm dependencies, `0` external network calls).

Verified against the pre-bundled `@antv/infographic@0.2.19` SSR engine (`276` built-in templates).

---

## 1. Document Structure & Indentation

Indentation is significant (`2` spaces per nesting level):

```text
infographic <template-name>
data
  title <Main Diagram Title>
  desc <Optional Subtitle or Context Line>
  <container>
    - label <Primary Item Title>
      desc <Optional Supporting Detail>
      value <Optional Numeric Value>
```

- Line 1 declares `infographic <template-name>` (run `npx --yes github:Avalon-27reg/shipgraphic templates` to list all `276` template names).
- `data` sits at column `0`.
- `title`, `desc`, and the family data container (`items`, `compares`, `root`, `nodes`, `relations`, or `values`) sit at `2` spaces.
- List entries start at `4` spaces (`- label ...`), with entry fields at `6` spaces.

---

## 2. Template Families & Required Data Containers

| Family Prefix | Data Container | Entry Fields | Best Used For |
|---|---|---|---|
| `sequence-*` | `items` | `label`, `desc`, `value` | Funnels, vertical roadmaps, step-by-step pipelines, pyramids, timelines |
| `list-*` | `items` | `label`, `desc`, `value` | Feature grids, checklists, scorecards, compact catalogs |
| `compare-*` | `compares` (2 sides) | `label`, `desc`, `children[]` | Side-by-side `A vs B` trade-offs, architecture comparisons, SWOT |
| `hierarchy-*` | `root` + `children[]` | `label`, `desc`, `children[]` | Org charts, ownership trees, mindmaps |
| `relation-*` | `nodes` + `relations` | `id`, `label`, `desc` / `from`, `to`, `label` | System architecture flows, event pipelines, directed graphs |
| `chart-*` | `values` | `label`, `value`, `category` | Simple bar, column, line, and pie summaries |

---

## 3. Battle-Tested Templates (Recommended Defaults)

- **Conversion Funnels (`sequence-funnel-simple`):** Clean tapered stages supporting `label`, `desc`, and `value`.
- **Roadmaps & Multi-Step Pipelines (`sequence-roadmap-vertical-simple`, `sequence-steps-simple`, `sequence-timeline-simple`):** Handles 4 to 16+ vertical steps without horizontal clipping.
- **Layered Pyramids (`sequence-pyramid-simple`):** True geometric pyramid tiers rendering every tier cleanly (`label` + `desc`). Avoid `list-pyramid-compact-card` when displaying 4+ tiers because compact list pyramids can clip the bottom tier.
- **Two-Sided Comparisons (`compare-hierarchy-left-right-circle-node-plain-text`, `compare-hierarchy-left-right-circle-node-pill-badge`, `compare-swot`):** Always include `children` bullets under each side in `compares`; note that `compare-binary-horizontal-*` templates omit column titles and render only child items.
- **Architecture & Directed Flows (`relation-dagre-flow-lr-compact-card`, `relation-dagre-flow-tb-compact-card`):** Left-to-right (`lr`) or top-to-bottom (`tb`) automatic Dagre layout over `nodes` (`id`, `label`, `desc`) and `relations` (`from`, `to`, `label`).
- **Org Charts & Trees (`hierarchy-tree-curved-line-compact-card`, `hierarchy-structure`):** Nested `root` -> `children` trees with automatic connector routing.
- **Card Grids (`list-grid-badge-card`, `list-grid-compact-card`, `list-column-done-list`):** Structured catalogs and status checklists.

---

## 4. JSON Specification Input

In addition to `.dsl` / `.txt` files, `shipgraphic render` accepts a `.json` file containing either a single specification object or an array of specifications:

```json
[
  {
    "id": "release-gates",
    "caption": "Release Gate Pipeline",
    "template": "sequence-steps-simple",
    "data": {
      "title": "Automated Release Pipeline",
      "items": [
        { "label": "Static & Hygiene Scan", "desc": "Secrets, licenses, and floor-guard diff check" },
        { "label": "Isolated Tarball Tests", "desc": "Unpack npm .tgz in empty temp folder outside git" },
        { "label": "Canary Verification", "desc": "60-second synthetic probes after rollout" }
      ]
    }
  }
]
```

---

## 5. Offline Rendering Notes & Pitfalls

1. **Strict Offline Execution (`0` Network Calls):** ShipGraphic blocks `globalThis.fetch` before loading the SSR engine and strips external `<?xml-stylesheet ...?>` processing instructions. Do not rely on remote icon search keywords or external image URLs; all diagrams render 100% locally.
2. **`<foreignObject>` Typography & PNG Capture:** Text labels inside generated SVGs use XHTML `<foreignObject>` spans for automatic multi-line wrapping. Standard non-browser SVG rasterizers (`resvg`, `sharp`) ignore `<foreignObject>`, so `--format png` uses zero-dependency Chrome DevTools Protocol (CDP) over Node's built-in `WebSocket` with embedded `Montserrat` (`SIL OFL 1.1`) fonts and `captureBeyondViewport: true`.
3. **Linux Sandboxes without Root:** On unprivileged Linux containers or hosts with restricted user namespaces, pass `--no-sandbox` (or set `SHIPGRAPHIC_NO_SANDBOX=1`) when rendering `--format png`.
