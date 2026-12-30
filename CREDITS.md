# Credits & Third-Party Notices

`ShipGraphic` (`shipgraphic`, `https://github.com/Avalon-27reg/shipgraphic`) is released under the **MIT License** (Copyright (c) 2026 Avalon).

ShipGraphic has zero runtime npm `dependencies` (`{}`). It distributes a pre-bundled offline SSR visualization engine (`vendor/antv-infographic-ssr.mjs`), permissive open-source fonts (`assets/fonts/`), and repository quality guards under their respective permissive licenses (`MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Unlicense`, `SIL Open Font License 1.1`), itemized below, machine-verified in [`vendor/antv-licenses.json`](./vendor/antv-licenses.json), and shipped with full copyright notices, permission conditions, and disclaimers in [`vendor/THIRD_PARTY_NOTICES.txt`](./vendor/THIRD_PARTY_NOTICES.txt).

---

## 1. Core CLI, Offline Sanitizer, CDP PNG Renderer & Guards (MIT)

- **ShipGraphic Core (`Avalon-27reg/shipgraphic`)** - `MIT`, Copyright (c) 2026 Avalon.
  - Zero-dependency Node.js `>= 22.4.0` ESM CLI (`render`, `examples`, `templates`), offline `globalThis.fetch` blocker, lexical attribute-exact SVG sanitizer, strict-CSP HTML5 preview builder, and native `WebSocket` Chrome DevTools Protocol (CDP) PNG renderer.
- **ShipSense Mechanical Guards (`Avalon-27reg/shipsense`)** - `MIT`, Copyright (c) 2026 Avalon.
  - `scripts/oss-hygiene-check.mjs` staged and full-history secret, path, and license scanner.
- **`addyosmani/agent-skills` (v0.6.13)** - `MIT`, Copyright (c) 2025 Addy Osmani (`https://github.com/addyosmani/agent-skills`).
  - Reference design for `scripts/floor-guard.mjs`, extended in ShipSense with `--self-check`, rename-safe git diffing, multi-language stub/config checks, and token masking.

---

## 2. Bundled Fonts (SIL Open Font License 1.1)

- **Montserrat Variable Font (`assets/fonts/montserrat-latin-wght.woff2`, `assets/fonts/montserrat-cyrillic-wght.woff2`)** - `SIL Open Font License, Version 1.1`, Copyright 2024 The Montserrat Project Authors (`https://github.com/JulietaUla/Montserrat`).
  - Embedded offline as `data:font/woff2;base64,...` inside generated `index.html` previews and CDP PNG documents for consistent Latin and Cyrillic typography without network access.
  - Full license text: [`assets/fonts/OFL.txt`](./assets/fonts/OFL.txt).

---

## 3. Pre-Bundled Offline SSR Visualization Engine (`vendor/antv-infographic-ssr.mjs`)

Generated deterministically via `scripts/build-vendor.mjs` (`esbuild` metafile audit -> [`vendor/antv-licenses.json`](./vendor/antv-licenses.json) and [`vendor/THIRD_PARTY_NOTICES.txt`](./vendor/THIRD_PARTY_NOTICES.txt)).

- **Full License Texts, Copyrights & Disclaimers (`68` bundled packages):** Shipped in [`vendor/THIRD_PARTY_NOTICES.txt`](./vendor/THIRD_PARTY_NOTICES.txt) (included in every npm package tarball under `vendor/`) covering all `MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, and `Unlicense` modules listed below. Each permissive license grants redistribution in source and bundled form subject to retaining the copyright notice, permission conditions, and standard no-warranty disclaimer reproduced verbatim in [`vendor/THIRD_PARTY_NOTICES.txt`](./vendor/THIRD_PARTY_NOTICES.txt).

### MIT Licensed Packages

- `@antv/infographic` (`0.2.19`) - AntV / Aarebecca (`https://github.com/antvis/Infographic`)
- `@antv/hierarchy` (`0.7.1`) - AntV (`https://github.com/antvis/hierarchy`)
- `@antv/layout` (`2.0.0`) - AntV (`https://github.com/antvis/layout`)
- `cssom` (`0.5.0`) - Nikita Vasilyev
- `culori` (`4.0.2`) - Dan Burzo (`https://github.com/Evercoder/culori`)
- `dom-serializer` (`2.0.0`, `3.1.1`) - Felix Boehm (`https://github.com/cheeriojs/dom-serializer`)
- `eventemitter3` (`5.0.4`) - Arnout Kazemier (`https://github.com/primus/eventemitter3`)
- `flru` (`1.0.2`) - Luke Edwards (`https://github.com/lukeed/flru`)
- `htmlparser2` (`10.1.0`) - Felix Boehm (`https://github.com/fb55/htmlparser2`)
- `lodash-es` (`4.18.1`) - John-David Dalton (`https://github.com/lodash/lodash`)
- `measury` (`0.1.5`) - Aarebecca (`https://github.com/Aarebecca/measury`)
- `nanoid` (`3.3.15`) - Andrey Sitnik (`https://github.com/ai/nanoid`)
- `postcss` (`8.5.16`) - Andrey Sitnik (`https://github.com/postcss/postcss`)
- `roughjs` (`4.6.6`) - Preet Shihn (`https://github.com/pshihn/rough`)
- `round-polygon` (`0.6.7`) - Sergey Borovikov (`https://github.com/foretoo/round-polygon`)
- `tinycolor2` (`1.6.0`) - Brian Grinstead (`https://github.com/bgrins/TinyColor`)

### ISC Licensed Packages

- `boolbase` (`2.0.0`) - Felix Boehm (`https://github.com/fb55/boolbase`)
- `d3` (`7.9.0`) and D3 modules by Mike Bostock (`https://github.com/d3`): `d3-array` (`3.2.4`), `d3-axis` (`3.0.0`), `d3-brush` (`3.0.0`), `d3-chord` (`3.0.1`), `d3-color` (`3.1.0`), `d3-contour` (`4.0.2`), `d3-delaunay` (`6.0.4`), `d3-dispatch` (`3.0.1`), `d3-drag` (`3.0.0`), `d3-dsv` (`3.0.1`), `d3-fetch` (`3.0.1`), `d3-force` (`3.0.0`), `d3-format` (`3.1.2`), `d3-geo` (`3.1.1`), `d3-hierarchy` (`3.1.2`), `d3-interpolate` (`3.0.1`), `d3-path` (`3.1.0`), `d3-polygon` (`3.0.1`), `d3-quadtree` (`3.0.1`), `d3-random` (`3.0.1`), `d3-scale` (`4.0.2`), `d3-scale-chromatic` (`3.1.0`), `d3-selection` (`3.0.0`), `d3-shape` (`3.2.0`), `d3-time` (`3.1.0`), `d3-time-format` (`4.1.0`), `d3-timer` (`3.0.1`), `d3-transition` (`3.0.1`), `d3-zoom` (`3.0.0`)
- `delaunator` (`5.1.0`) - Vladimir Agafonkin (`https://github.com/mapbox/delaunator`)
- `internmap` (`2.0.3`) - Mike Bostock (`https://github.com/mbostock/internmap`)
- `linkedom` (`0.18.13`) - Andrea Giammarchi (`https://github.com/WebReflection/linkedom`)
- `picocolors` (`1.1.1`) - Alexey Raspopov (`https://github.com/alexeyraspopov/picocolors`)
- `uhyphen` (`0.2.0`) - Andrea Giammarchi (`https://github.com/WebReflection/uhyphen`)

### BSD-2-Clause Licensed Packages

- `css-select` (`7.0.0`), `css-what` (`8.0.0`), `domelementtype` (`2.3.0`, `3.0.0`), `domhandler` (`5.0.3`, `6.0.1`), `domutils` (`3.2.2`, `4.0.2`), `entities` (`4.5.0`, `7.0.1`, `8.0.0`), `nth-check` (`3.0.1`) - Felix Boehm (`https://github.com/fb55`)

### BSD-3-Clause Licensed Packages

- `d3-ease` (`3.0.1`) - Mike Bostock (`https://github.com/d3/d3-ease`)
- `source-map-js` (`1.2.1`) - Valentin Semirulnik (`https://github.com/7rulnik/source-map-js`)

### Unlicense Packages

- `robust-predicates` (`3.0.3`) - Vladimir Agafonkin (`https://github.com/mourner/robust-predicates`)
