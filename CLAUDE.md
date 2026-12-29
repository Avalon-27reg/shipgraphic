# ShipGraphic - Repository Map

`ShipGraphic` (`shipgraphic`) is an open-source (MIT) zero-dependency Node.js `>= 22.4.0` ESM CLI and offline SSR engine that turns a compact text DSL (or JSON spec) into sanitized vector `SVG`, strict-CSP `HTML5` previews, and crisp high-DPI `PNG` graphics via Chrome DevTools Protocol (`WebSocket`).

## Layout

- `bin/shipgraphic.mjs`, `src/{cli,render,validate,png-cdp,offline-guard}.mjs`: Preflight check, CLI commands (`render`, `examples`, `templates`), fail-closed DSL/JSON validation, strict offline `fetch` blocker, attribute-context SVG sanitizer, CSP HTML5 builder, and zero-dependency CDP PNG renderer.
- `vendor/antv-infographic-ssr.mjs`, `vendor/antv-licenses.json`: Pre-bundled offline SSR engine built from `@antv/infographic` via `scripts/build-vendor.mjs` (`0` runtime npm dependencies) and deterministic bundle license map.
- `assets/fonts/`: Embedded `Montserrat` variable fonts (`montserrat-latin-wght.woff2`, `montserrat-cyrillic-wght.woff2`) and `OFL.txt` (`SIL Open Font License 1.1`).
- `examples/{en,ru}/{funnel,architecture,compare,roadmap,pyramid,orgchart}.dsl`: Built-in bilingual example specs (`0` Cyrillic in `examples/en/`; `0` `U+2014` in `examples/ru/`).
- `docs/{SYNTAX.md,SYNTAX.ru.md}`: Complete DSL syntax and template family reference in English and Russian.
- `skills/shipgraphic/{SKILL.md,references/SYNTAX.md,agents/openai.yaml}`: Portable `agentskills.io` skill package (`npx --yes skills add Avalon-27reg/shipgraphic`).
- `scripts/{build-vendor,oss-hygiene-check,floor-guard}.mjs`: Vendor bundler with license/CREDITS verification, secret/privacy scanner, and diff-quality guard.
- `tests/*.test.mjs`: Automated test suite (`node:test`).

## Invariants & Gates

- Zero runtime npm dependencies (`"dependencies": {}`) and `100%` offline execution (`0` external `fetch` requests, `0` external stylesheet links in SVG, strict CSP in HTML, and CDP `Fetch.failRequest` for non-`data:`/`about:blank` URLs).
- Keep `.npmrc` set to `ignore-scripts=true`; never commit secrets, private IPs, or local home directory paths.
- Run `npm test && npm run check:oss-hygiene && npm run check:floor-guard` before committing changes.
