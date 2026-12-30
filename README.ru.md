[English](./README.md) | **Русский** | [简体中文](./README.zh-CN.md) | [Español](./README.es.md)

# ShipGraphic - офлайн-студия векторной инфографики без зависимостей

**ShipGraphic** (`shipgraphic`) - кроссплатформенный CLI на Node.js `>= 22.4.0` ESM (`"dependencies": {}`), который превращает компактный текстовый DSL или JSON-спецификацию в очищенные векторные файлы `.svg`, HTML5-витрину `index.html` со строгим `Content-Security-Policy` и встроенным офлайн-шрифтом `SIL OFL 1.1`, а также чёткие `.png` высокой плотности через встроенный `WebSocket` и Chrome DevTools Protocol (CDP).

[Зачем нужен ShipGraphic](#зачем-нужен-shipgraphic) · [Быстрый старт](#быстрый-старт) · [DSL и примеры](#компактный-текстовый-dsl-и-встроенные-примеры) · [CLI и коды возврата](#справочник-cli-и-коды-возврата) · [Офлайн-защита](#офлайн-безопасность-санитизация-svg-и-цепочка-поставок) · [Экосистема](#экосистема-shipsense) · [Авторы и лицензия](#авторы-и-лицензия)

---

## Зачем нужен ShipGraphic

ИИ-агентам и инженерным командам постоянно нужны аккуратные воронки, схемы архитектуры, сравнения «А против Б», дорожные карты, пирамиды тестирования и оргструктуры для ТЗ, документации, презентаций и постов о релизах. Текстовые ASCII-схемы плохо смотрятся в презентациях, ручная разметка координат в SVG тратит тысячи токенов, а облачные сервисы отправляют чувствительные данные наружу или тянут гигабайтные зависимости `puppeteer` / `playwright`.

ShipGraphic закрывает задачу одним автономным пакетом:

- **Ноль runtime-зависимостей в npm (`"dependencies": {}`):** включает предсобранный и проверенный по лицензиям SSR-бандл `@antv/infographic` (`0.2.19`, `276` шаблонов), который мгновенно строит `.svg` и `index.html` на Linux, macOS и Windows без браузера и без транзитивных скачиваний.
- **Строгий 100% офлайн-режим (`0` сетевых вызовов):** перехватчик `globalThis.fetch` блокирует сеть ещё до загрузки SSR-движка (ни один заголовок или текст не уходит наружу), внешние ссылки `<?xml-stylesheet ...?>` вырезаются, а при съёмке PNG фильтр CDP `Fetch.requestPaused` отклоняет любые схемы кроме `about:blank` и `data:`.
- **Встроенная офлайн-типографика (латиница и кириллица):** переменный шрифт `Montserrat` (`SIL Open Font License 1.1`) вшивается как `data:font/woff2;base64,...` прямо в `index.html` и документ рендера PNG, обеспечивая одинаково чистую кириллицу и латиницу даже на изолированных CI-серверах без интернета.
- **Экспорт PNG высокой чёткости без npm-обёрток (`--scale 1..4`):** встроенный в Node `>= 22.4.0` глобальный `WebSocket` напрямую управляет локальным Chrome/Chromium (системным или из кэша Playwright/Puppeteer) с `captureBeyondViewport: true`, не обрезая высокие схемы (`> 1200px`).
- **Переносимый скилл `agentskills.io`:** устанавливается одной командой в Claude Code, Codex, Antigravity и ещё 35+ кодинг-агентов.

---

## Быстрый старт

Требуется **Node.js >= 22.4.0** (для `SVG` и `HTML` браузер не нужен; для `PNG` используется локальный Chrome/Chromium или кэш Playwright/Puppeteer).

```bash
# 1. Отрендерить встроенный пример офлайн в SVG + HTML5 со строгим CSP (без браузера):
npx --yes github:Avalon-27reg/shipgraphic render --example funnel --format svg,html --out ./out

# 2. Собрать все 6 встроенных примеров на русском или английском языке:
npx --yes github:Avalon-27reg/shipgraphic render --example all --lang ru --format svg,html --out ./out-ru
npx --yes github:Avalon-27reg/shipgraphic render --example all --lang en --format svg,html --out ./out-en

# 3. Выгрузить SVG + HTML + чёткий @2x PNG (на Linux без root при необходимости добавьте --no-sandbox):
npx --yes github:Avalon-27reg/shipgraphic render --example roadmap --format all --scale 2 --out ./out

# 4. Скопировать 6 готовых .dsl-примеров в рабочую папку или посмотреть список из 276 шаблонов:
npx --yes github:Avalon-27reg/shipgraphic examples --lang ru ./examples
npx --yes github:Avalon-27reg/shipgraphic templates --family sequence-

# 5. Установить скилл agentskills.io в Claude Code, Codex, Antigravity или OpenCode:
npx --yes skills add Avalon-27reg/shipgraphic
```

---

## Компактный текстовый DSL и встроенные примеры

Спецификация `.dsl` использует отступы по 2 пробела (полный справочник - в [`docs/SYNTAX.ru.md`](./docs/SYNTAX.ru.md) и [`docs/SYNTAX.md`](./docs/SYNTAX.md)):

```text
infographic sequence-funnel-simple
data
  title Воронка конверсии B2B SaaS-платформы
  desc Движение месячной когорты от чтения документации до годовой подписки
  items
    - label Посетители документации
      desc 40 000 разработчиков изучают руководства и быстрый старт API
      value 40000
    - label Активированные конвейеры релизов
      desc 1 180 команд проходят автоматические гейты качества в первую неделю
      value 1180
    - label Платные командные тарифы
      desc 390 организаций переходят на промышленный контур с несколькими средами
      value 390
```

| Имя `--example` | Шаблон движка | Тип диаграммы |
|---|---|---|
| `funnel` | `sequence-funnel-simple` | Многоступенчатая воронка конверсии или отбора |
| `architecture` | `relation-dagre-flow-lr-compact-card` | Архитектура сервисов и поток событий (`nodes` + `relations`) |
| `compare` | `compare-hierarchy-left-right-circle-node-plain-text` | Двустороннее сравнение решений «А против Б» (`compares`) |
| `roadmap` | `sequence-roadmap-vertical-simple` | Вертикальная поэтапная дорожная карта релиза или миграции |
| `pyramid` | `sequence-pyramid-simple` | Ярусная пирамида тестирования и приоритетов |
| `orgchart` | `hierarchy-tree-curved-line-compact-card` | Многоуровневая оргструктура и дерево команд (`root` + `children`) |

---

## Справочник CLI и коды возврата

```bash
# Рендер одного файла (.dsl / .txt / .json) или целой папки со спецификациями:
npx --yes github:Avalon-27reg/shipgraphic render ./specs/architecture.dsl \
  --format svg,html,png \
  --scale 2 \
  --title "Архитектура платформы" \
  --lang ru \
  --out ./out
```

| Код выхода | Ситуация | Гарантия на диске |
|---|---|---|
| `0` | Все запрошенные форматы (`svg`, `html`, `png`) успешно собраны | Очищенные `.svg`, `index.html` и/или `.png` записаны в `--out` |
| `2` | Node `< 22.4.0`, неизвестная подкоманда/флаг, пустой или отсутствующий вход, невалидный `--format`/`--lang`/`--scale`, ошибка DSL или JSON | Завершение за `< 1 с` без стектрейса; `0` созданных файлов или папок |
| `1` | Ошибка рендера `--format png` (не найден Chrome/Chromium или заблокирована песочница Linux без `--no-sandbox` / `SHIPGRAPHIC_NO_SANDBOX=1`) | `0` пустых или битых `.png`; в смешанном режиме `svg,html,png` валидные `.svg` и `index.html` сохраняются |

---

## Офлайн-безопасность, санитизация SVG и цепочка поставок

- **Атрибутно-точная лексическая санитизация SVG:** удаляет теги `<script>`, `<iframe>`, `<object>`, `<embed>`, внешние директивы `<?xml-stylesheet ...?>`, обработчики событий `on*` строго внутри открывающих тегов (в двойных, одинарных кавычках, без кавычек и с пробелами вроде `onload = "..."`), а также схемы `javascript:`, `vbscript:` и `data:text/html` (с декодированием HTML-сущностей), полностью сохраняя обычный пользовательский текст вроде `oncall=primary` и `online=24/7`.
- **Строгий Content-Security-Policy в HTML5:** каждая витрина `index.html` содержит `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;`.
- **Изолированный CDP-захват PNG:** Chromium запускается с `Emulation.setScriptExecutionDisabled({ value: true })` и перехватом `Fetch.enable` (пропускающим только `about:blank` и `data:`), а группа процессов браузера и временный профиль гарантированно очищаются в `finally`.
- **Защита цепочки поставок:** `.npmrc` фиксирует `ignore-scripts=true`, поле `dependencies` пустое (`{}`), а `scripts/build-vendor.mjs` извлекает все пакеты бандла из `esbuild` metafile в [`vendor/antv-licenses.json`](./vendor/antv-licenses.json) и сверяет их с [`CREDITS.md`](./CREDITS.md).

---

## Экосистема ShipSense

ShipGraphic входит в открытую линейку инструментов вокруг `ShipSense` и `ShipQueue`:

| Продукт | Назначение | Статус |
|---|---|---|
| **[ShipSense](https://github.com/Avalon-27reg/shipsense)** | Zero-dependency CLI-тулкит, 66 правил продакшена, механические кодовые сторожа и 19 переносимых скиллов для ИИ-агентов | Доступен (MIT) |
| **[ShipQueue](https://github.com/Avalon-27reg/shipqueue)** | Автономный мультимодельный харнес и очередь выката, исполняющая проверенные планы ShipSense | Доступен (MIT) |
| **[ShipBench](https://github.com/Avalon-27reg/ship-bench)** | Визуальный двухуровневый TypeScript-бенчмарк кодинг-моделей со скрытыми тестами, Playwright-проверкой и карточкой «было - стало» | Доступен (MIT) |
| **[Founder-Mastery](https://github.com/Avalon-27reg/founder-mastery)** | Предпринимательский «совет директоров» (копирайтинг, GEO-видимость в ответах ИИ, менеджмент, HR, сервис, финансы) и сборка `.docx` пакета сдачи проекта | Доступен (MIT) |
| **ShipGraphic** | Zero-dependency генератор векторных SVG, HTML и PNG-инфографик из компактного текстового DSL | Этот репозиторий (MIT) |
| **[Local-Agent-Kit](https://github.com/Avalon-27reg/local-agent-kit)** | Инфраструктурные мосты для локальных моделей vLLM/Qwen (лимит картинок CCR, прокси заголовков и мобильный Telegram-пульт с голосом) | Доступен (MIT) |

---

## Авторы и лицензия

- **Лицензия:** проект распространяется под лицензией [MIT License](./LICENSE).
- **Сторонние компоненты:** предсобранный офлайн SSR-движок (`vendor/antv-infographic-ssr.mjs`) включает `@antv/infographic@0.2.19` и пермиссивные пакеты (`MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Unlicense`) из [`vendor/antv-licenses.json`](./vendor/antv-licenses.json), офлайн-типографика использует шрифт `Montserrat` по лицензии `SIL Open Font License 1.1` ([`assets/fonts/OFL.txt`](./assets/fonts/OFL.txt)), а кодовые сторожа основаны на `ShipSense` / `addyosmani/agent-skills` (`MIT`). Полный перечень - в [CREDITS.md](./CREDITS.md).
