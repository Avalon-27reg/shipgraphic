[English](./README.md) | [Русский](./README.ru.md) | [简体中文](./README.zh-CN.md) | **Español**

# ShipGraphic - Estudio Offline de Infografías Vectoriales sin Dependencias

**ShipGraphic** (`shipgraphic`) es un CLI multiplataforma en Node.js `>= 22.4.0` ESM (`"dependencies": {}`) que compila un DSL de texto compacto basado en sangría o especificaciones JSON en archivos vectoriales `.svg` sanitizados, galerías `index.html` con CSP estricto y fuentes variables offline `SIL OFL 1.1` incrustadas, e imágenes `.png` de alta densidad mediante Chrome DevTools Protocol (CDP) sobre el `WebSocket` nativo de Node.

[Por qué ShipGraphic](#por-qué-shipgraphic) · [Inicio Rápido](#inicio-rápido) · [DSL y Ejemplos](#dsl-de-texto-compacto-y-ejemplos-integrados) · [CLI y Códigos de Salida](#referencia-del-cli-y-códigos-de-salida) · [Seguridad Offline](#seguridad-offline-sanitización-svg-y-cadena-de-suministro) · [Ecosistema](#ecosistema-shipsense) · [Créditos y Licencia](#créditos-y-licencia)

---

## Por qué ShipGraphic

Los agentes de código con IA y los equipos de ingeniería necesitan constantemente embudos de conversión, diagramas de arquitectura, comparativas `A vs B`, hojas de ruta, pirámides de verificación y organigramas listos para especificaciones técnicas, Pull Requests, presentaciones y notas de lanzamiento. Los diagramas ASCII lucen improvisados en presentaciones ejecutivas, escribir coordenadas SVG a mano desperdicia tokens y las herramientas en la nube exponen métricas privadas o arrastran pesadas dependencias de `puppeteer` / `playwright`.

ShipGraphic resuelve esto en un único paquete sin dependencias de ejecución:

- **Cero dependencias npm en ejecución (`"dependencies": {}`):** Incluye el motor SSR `@antv/infographic` (`0.2.19`, `276` plantillas) preempaquetado y auditado por licencias, generando `.svg` e `index.html` al instante en Linux, macOS y Windows sin navegador y con `0` descargas transitivas.
- **Privacidad 100% offline (`0` llamadas de red externas):** Bloquea `globalThis.fetch` antes de cargar el motor SSR para que etiquetas y descripciones jamás salgan de la máquina, elimina directivas externas `<?xml-stylesheet ...?>` y rechaza cualquier subrecurso distinto de `data:` mediante CDP `Fetch.requestPaused` en Chromium headless.
- **Tipografía offline incrustada (alfabeto latino y cirílico):** Integra `Montserrat` (`SIL Open Font License 1.1`) como `data:font/woff2;base64,...` dentro de las vistas HTML5 y capturas PNG para garantizar un renderizado idéntico en servidores CI aislados sin Internet.
- **Exportación PNG de alta densidad sin dependencias (`--scale 1..4`):** Usa el `WebSocket` global nativo de Node `>= 22.4.0` para controlar cualquier binario local de Chrome/Chromium (instalación del sistema o caché local de Playwright/Puppeteer) con `captureBeyondViewport: true`, evitando recortes en diagramas altos (`> 1200px`).
- **Skill portable `agentskills.io`:** Un solo comando instala las plantillas verificadas y buenas prácticas en Claude Code, Codex, Antigravity y más de 35 agentes de código.

---

## Inicio Rápido

Requiere **Node.js >= 22.4.0** (`SVG` y `HTML` no requieren navegador; `PNG` reutiliza Chrome/Chromium local o la caché de Playwright/Puppeteer).

```bash
# 1. Renderizar un ejemplo integrado offline a SVG sanitizado + HTML5 con CSP estricto (sin navegador):
npx --yes github:Avalon-27reg/shipgraphic render --example funnel --format svg,html --out ./out

# 2. Renderizar los 6 ejemplos integrados en inglés o ruso:
npx --yes github:Avalon-27reg/shipgraphic render --example all --lang en --format svg,html --out ./out-en
npx --yes github:Avalon-27reg/shipgraphic render --example all --lang ru --format svg,html --out ./out-ru

# 3. Exportar PNG nítido @2x junto con SVG y HTML (añadir --no-sandbox en Linux sin root restringido):
npx --yes github:Avalon-27reg/shipgraphic render --example roadmap --format all --scale 2 --out ./out

# 4. Copiar los 6 ejemplos .dsl editables al directorio de trabajo o listar las 276 plantillas:
npx --yes github:Avalon-27reg/shipgraphic examples --lang en ./examples
npx --yes github:Avalon-27reg/shipgraphic templates --family sequence-

# 5. Instalar el skill de agentskills.io en Claude Code, Codex, Antigravity u OpenCode:
npx --yes skills add Avalon-27reg/shipgraphic
```

---

## DSL de Texto Compacto y Ejemplos Integrados

Escribe un archivo `.dsl` con sangría de 2 espacios (guía completa en [`docs/SYNTAX.md`](./docs/SYNTAX.md) y [`docs/SYNTAX.ru.md`](./docs/SYNTAX.ru.md)):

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

| Nombre `--example` | Plantilla Utilizada | Familia de Diagrama |
|---|---|---|
| `funnel` | `sequence-funnel-simple` | Embudo multietapa de conversión o pipeline |
| `architecture` | `relation-dagre-flow-lr-compact-card` | Flujo dirigido de arquitectura de sistemas y eventos (`nodes` + `relations`) |
| `compare` | `compare-hierarchy-left-right-circle-node-plain-text` | Comparativa bilateral `A vs B` de decisiones técnicas (`compares`) |
| `roadmap` | `sequence-roadmap-vertical-simple` | Hoja de ruta vertical de entrega o migración por fases |
| `pyramid` | `sequence-pyramid-simple` | Pirámide por niveles de pruebas y verificación |
| `orgchart` | `hierarchy-tree-curved-line-compact-card` | Organigrama jerárquico de equipos de ingeniería (`root` + `children`) |

---

## Referencia del CLI y Códigos de Salida

```bash
# Renderizar un archivo .dsl / .txt / .json individual o una carpeta completa de especificaciones:
npx --yes github:Avalon-27reg/shipgraphic render ./specs/architecture.dsl \
  --format svg,html,png \
  --scale 2 \
  --title "Platform Architecture" \
  --lang en \
  --out ./out
```

| Código de Salida | Condición | Garantía en Disco |
|---|---|---|
| `0` | Todos los formatos solicitados (`svg`, `html`, `png`) se generaron correctamente | Archivos `.svg`, `index.html` y/o `.png` sanitizados escritos en `--out` |
| `2` | Node `< 22.4.0`, subcomando o flag desconocido, entrada inexistente o vacía, `--format`/`--lang`/`--scale` inválido o error de sintaxis DSL/JSON | Falla en `< 1s` sin trazas de pila crudas; `0` archivos o carpetas creados |
| `1` | Falló `--format png` (no se encontró Chrome/Chromium o el sandbox de Linux falló sin `--no-sandbox` / `SHIPGRAPHIC_NO_SANDBOX=1`) | `0` archivos `.png` vacíos o corruptos; en modo mixto `svg,html,png` se conservan `.svg` e `index.html` válidos |

---

## Seguridad Offline, Sanitización SVG y Cadena de Suministro

- **Sanitizador Léxico Exacto de Atributos SVG:** Elimina `<script>`, `<iframe>`, `<object>`, `<embed>`, declaraciones externas `<?xml-stylesheet ...?>`, atributos de eventos `on*` estrictamente dentro de etiquetas de apertura (con comillas dobles, simples, sin comillas o con espacios como `onload = "..."`) y esquemas `javascript:`, `vbscript:` y `data:text/html` (incluyendo ofuscación con entidades HTML), preservando intacto texto legítimo como `oncall=primary` y `online=24/7`.
- **Content-Security-Policy Estricto en HTML5:** Todo `index.html` generado impone `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;`.
- **Captura Headless CDP Aislada:** Durante el renderizado PNG, Chromium opera con `Emulation.setScriptExecutionDisabled({ value: true })` y `Fetch.enable` permitiendo solo `about:blank` y `data:`, terminando todo el grupo de procesos y borrando el `--user-data-dir` temporal en `finally`.
- **Higiene de Cadena de Suministro:** `.npmrc` fija `ignore-scripts=true`, `dependencies` está vacío (`{}`), y `scripts/build-vendor.mjs` extrae cada módulo incluido desde el metafile de `esbuild` hacia [`vendor/antv-licenses.json`](./vendor/antv-licenses.json), verificado frente a [`CREDITS.md`](./CREDITS.md).

---

## Ecosistema ShipSense

ShipGraphic forma parte de una línea de productos open-source para ingeniería disciplinada asistida por IA:

| Producto | Enfoque | Estado |
|---|---|---|
| **[ShipSense](https://github.com/Avalon-27reg/shipsense)** | Toolkit CLI sin dependencias, 66 reglas de producción, guardianes mecánicos de código y 19 skills portables | Disponible (MIT) |
| **[ShipQueue](https://github.com/Avalon-27reg/shipqueue)** | Arnés autónomo multimodelo y cola de entregas que ejecuta planes auditados de ShipSense | Disponible (MIT) |
| **[ShipBench](https://github.com/Avalon-27reg/ship-bench)** | Benchmark visual de dos niveles en TypeScript con tests ocultos, verificación offline en Playwright y tarjetas Before/After | Disponible (MIT) |
| **[Founder-Mastery](https://github.com/Avalon-27reg/founder-mastery)** | Consejo asesor no técnico para fundadores (copywriting, visibilidad GEO en IA, gestión, RR.HH., operaciones, finanzas) y paquete `.docx` | Disponible (MIT) |
| **ShipGraphic** | CLI sin dependencias de infografías vectoriales SVG, HTML y PNG a partir de un DSL de texto compacto | Este repositorio (MIT) |
| **[Local-Agent-Kit](https://github.com/Avalon-27reg/local-agent-kit)** | Puentes de infraestructura para agentes locales vLLM/Qwen (límite de imágenes multimodal, proxy de cabeceras y control remoto móvil en Telegram) | Disponible (MIT) |

---

## Créditos y Licencia

- **Licencia:** Publicado bajo la [Licencia MIT](./LICENSE).
- **Avisos de Terceros:** El motor SSR offline preempaquetado (`vendor/antv-infographic-ssr.mjs`) incluye `@antv/infographic@0.2.19` y dependencias permisivas (`MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Unlicense`) detalladas en [`vendor/antv-licenses.json`](./vendor/antv-licenses.json), la tipografía offline incrusta `Montserrat` bajo `SIL Open Font License 1.1` ([`assets/fonts/OFL.txt`](./assets/fonts/OFL.txt)), y los guardianes del repositorio se basan en `ShipSense` / `addyosmani/agent-skills` (`MIT`). Avisos completos en [CREDITS.md](./CREDITS.md).
