[English](./README.md) | [Русский](./README.ru.md) | **简体中文** | [Español](./README.es.md)

# ShipGraphic - 零依赖离线矢量信息图工作室

**ShipGraphic** (`shipgraphic`) 是跨平台的 Node.js `>= 22.4.0` ESM 命令行工具（`"dependencies": {}`），可将紧凑的缩进文本 DSL 或 JSON 规范离线编译为经过安全净化的矢量 `.svg` 文件、内嵌 `SIL OFL 1.1` 可变字体并启用严格 CSP 的 `index.html` 预览画廊，以及通过内置 `WebSocket` Chrome DevTools Protocol (CDP) 渲染的高清 `.png` 图像。

[为什么选择 ShipGraphic](#为什么选择-shipgraphic) · [快速开始](#快速开始) · [DSL 与内置示例](#紧凑文本-dsl-与内置示例) · [CLI 与退出码](#cli-命令参考与退出码) · [离线安全与供应链](#离线安全svg-净化与供应链防护) · [生态系统](#shipsense-生态系统) · [致谢与许可证](#致谢与许可证)

---

## 为什么选择 ShipGraphic

AI 编码智能体与研发团队在技术方案、Pull Request、演示文稿与发布日志中经常需要漏斗图、系统架构流向图、`A vs B` 方案对比、路线图、测试金字塔和组织架构图。纯文本 ASCII 图不适合对外演示，手写 SVG 坐标浪费大量上下文 Token，而在线信息图服务会外传业务数据，或引入庞大的 `puppeteer` / `playwright` npm 依赖树。

ShipGraphic 用单个零运行时依赖包解决上述痛点：

- **零运行时 npm 依赖（`"dependencies": {}`）：** 内置预打包并通过许可证审计的 `@antv/infographic` (`0.2.19`) SSR 引擎（`276` 套模板），在 Linux、macOS 与 Windows 上无需浏览器、零传递下载即可即时生成 `.svg` 与 `index.html`。
- **100% 离线隐私保护（`0` 外部网络请求）：** 在加载 SSR 引擎前拦截 `globalThis.fetch`，杜绝节点标题或描述外发；自动剥离外部 `<?xml-stylesheet ...?>` 引用，并在无头 Chromium 截图中通过 CDP `Fetch.requestPaused` 拒绝一切非 `data:` 请求。
- **内嵌离线字体排版（拉丁文与西里尔文）：** 将 `Montserrat`（`SIL Open Font License 1.1`）以 `data:font/woff2;base64,...` 内嵌至 HTML5 预览与 PNG 渲染页面，在完全断网的 CI 主机上也能保持一致排版。
- **零依赖高分屏 PNG 导出（`--scale 1..4`）：** 基于 Node `>= 22.4.0` 原生全局 `WebSocket` 驱动本机 Chrome/Chromium（系统浏览器或 Playwright/Puppeteer 本地缓存），开启 `captureBeyondViewport: true`，超过 `1200px` 的长路线图也不会被裁切。
- **标准 `agentskills.io` 技能包：** 一条命令即可接入 Claude Code、Codex、Antigravity 等 35+ 款编码智能体。

---

## 快速开始

环境要求：**Node.js >= 22.4.0**（生成 `SVG` 与 `HTML` 无需浏览器；导出 `PNG` 复用本机 Chrome/Chromium 或已缓存的 Playwright/Puppeteer 浏览器）。

```bash
# 1. 离线渲染内置漏斗图示例为净化后的 SVG + 严格 CSP HTML5（无需安装浏览器）：
npx --yes github:Avalon-27reg/shipgraphic render --example funnel --format svg,html --out ./out

# 2. 一次性渲染全部 6 个英文或俄文内置示例：
npx --yes github:Avalon-27reg/shipgraphic render --example all --lang en --format svg,html --out ./out-en
npx --yes github:Avalon-27reg/shipgraphic render --example all --lang ru --format svg,html --out ./out-ru

# 3. 同时输出 SVG + HTML + @2x 高清 PNG（受限非 root Linux 环境可追加 --no-sandbox）：
npx --yes github:Avalon-27reg/shipgraphic render --example roadmap --format all --scale 2 --out ./out

# 4. 将 6 个可编辑的 .dsl 示例复制到本地目录，或查看全部 276 个模板名称：
npx --yes github:Avalon-27reg/shipgraphic examples --lang en ./examples
npx --yes github:Avalon-27reg/shipgraphic templates --family sequence-

# 5. 将 agentskills.io 技能安装到 Claude Code、Codex、Antigravity 或 OpenCode：
npx --yes skills add Avalon-27reg/shipgraphic
```

---

## 紧凑文本 DSL 与内置示例

使用 2 空格缩进编写 `.dsl` 文件（完整语法参考 [`docs/SYNTAX.md`](./docs/SYNTAX.md) 与 [`docs/SYNTAX.ru.md`](./docs/SYNTAX.ru.md)）：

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

| `--example` 名称 | 使用模板 | 图表家族 |
|---|---|---|
| `funnel` | `sequence-funnel-simple` | 多阶段转化与流程漏斗图 |
| `architecture` | `relation-dagre-flow-lr-compact-card` | 系统架构与事件流有向图（`nodes` + `relations`） |
| `compare` | `compare-hierarchy-left-right-circle-node-plain-text` | 双侧 `A vs B` 架构方案权衡对比（`compares`） |
| `roadmap` | `sequence-roadmap-vertical-simple` | 多阶段纵向交付与迁移路线图 |
| `pyramid` | `sequence-pyramid-simple` | 分层软件验证与质量门禁金字塔 |
| `orgchart` | `hierarchy-tree-curved-line-compact-card` | 多层级研发组织架构树（`root` + `children`） |

---

## CLI 命令参考与退出码

```bash
# 渲染单个 .dsl / .txt / .json 文件或包含多个规范文件的整个目录：
npx --yes github:Avalon-27reg/shipgraphic render ./specs/architecture.dsl \
  --format svg,html,png \
  --scale 2 \
  --title "Platform Architecture" \
  --lang en \
  --out ./out
```

| 退出码 | 触发条件 | 磁盘状态保证 |
|---|---|---|
| `0` | 所请求的全部格式（`svg`、`html`、`png`）成功生成 | 净化后的 `.svg`、`index.html` 与 `.png` 已写入 `--out` |
| `2` | Node `< 22.4.0`、未知子命令或标志、输入缺失或为空、无效 `--format`/`--lang`/`--scale` 或 DSL/JSON 语法错误 | `< 1s` 快速失败且无堆栈泄露；`0` 输出文件或空目录产生 |
| `1` | `--format png` 失败（未找到 Chrome/Chromium，或非 root Linux 沙箱受限且未传 `--no-sandbox` / `SHIPGRAPHIC_NO_SANDBOX=1`） | `0` 空文件或损坏 `.png`；在 `svg,html,png` 混合模式下保留有效的 `.svg` 与 `index.html` |

---

## 离线安全、SVG 净化与供应链防护

- **属性级精确词法 SVG 净化器：** 移除 `<script>`、`<iframe>`、`<object>`、`<embed>`、外部 `<?xml-stylesheet ...?>` 声明、起始标签内的 `on*` 事件属性（兼容单双引号、无引号及 `onload = "..."` 空格形式）以及 `javascript:`、`vbscript:`、`data:text/html` 危险协议（含 HTML 实体混淆解码），同时完整保留 `oncall=primary`、`online=24/7` 等正常业务文本。
- **严格 HTML5 内容安全策略（CSP）：** 生成的 `index.html` 强制声明 `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;`。
- **加固的 CDP 无头截图：** PNG 渲染期开启 `Emulation.setScriptExecutionDisabled({ value: true })` 与 `Fetch.enable`（仅放行 `about:blank` 与 `data:`），并在 `finally` 中彻底清理浏览器进程组与临时 `--user-data-dir`。
- **供应链卫生：** `.npmrc` 锁定 `ignore-scripts=true`，运行时 `dependencies` 为 `{}`，`scripts/build-vendor.mjs` 从 `esbuild` metafile 自动生成 [`vendor/antv-licenses.json`](./vendor/antv-licenses.json) 并与 [`CREDITS.md`](./CREDITS.md) 逐项核对。

---

## ShipSense 生态系统

ShipGraphic 是围绕严谨 AI 辅助工程构建的开源产品线成员：

| 产品 | 定位 | 状态 |
|---|---|---|
| **[ShipSense](https://github.com/Avalon-27reg/shipsense)** | 零依赖 CLI 工具集、66 条生产工程规则、机械化代码守卫与 19 个可移植智能体技能 | 已发布 (MIT) |
| **[ShipQueue](https://github.com/Avalon-27reg/shipqueue)** | 自主多模型交付编排框架与发布队列，按阶段执行经审计的 ShipSense 技术计划 | 已发布 (MIT) |
| **[ShipBench](https://github.com/Avalon-27reg/ship-bench)** | 结合隐藏测试、离线 Playwright 校验与 Before/After 评分卡的双层 TypeScript 编码智能体基准 | 已发布 (MIT) |
| **[Founder-Mastery](https://github.com/Avalon-27reg/founder-mastery)** | 面向创始人的非代码顾问委员会（文案、GEO 搜索可见性、管理、HR、服务运营、财务）与 `.docx` 交付包 | 已发布 (MIT) |
| **ShipGraphic** | 基于紧凑文本 DSL 的零依赖离线矢量 SVG、HTML 与 PNG 信息图生成器 | 本仓库 (MIT) |
| **[Local-Agent-Kit](https://github.com/Avalon-27reg/local-agent-kit)** | 本地 vLLM/Qwen 编码智能体基础设施桥接套件（多模态图片限流、请求头代理与移动端语音 Telegram 遥控器） | 已发布 (MIT) |

---

## 致谢与许可证

- **许可证：** 本项目采用 [MIT License](./LICENSE) 开源发布。
- **第三方声明：** 预打包离线 SSR 引擎（`vendor/antv-infographic-ssr.mjs`）内嵌 `@antv/infographic@0.2.19` 及宽松开源依赖（`MIT`、`ISC`、`BSD-2-Clause`、`BSD-3-Clause`、`Unlicense`，详见 [`vendor/antv-licenses.json`](./vendor/antv-licenses.json)），离线字体采用 `SIL Open Font License 1.1` 授权的 `Montserrat`（[`assets/fonts/OFL.txt`](./assets/fonts/OFL.txt)），仓库守卫构建于 `ShipSense` / `addyosmani/agent-skills`（`MIT`）之上。完整声明见 [CREDITS.md](./CREDITS.md)。
