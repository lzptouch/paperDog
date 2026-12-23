<div align="center">

<img src="icon.svg" alt="paperDog" width="96" height="96">

# paperDog

**你的论文猎犬 —— DeepSeek Harness 论文追踪插件**

按关键词、作者、研究领域和时间范围追踪 arXiv / OpenAlex 新论文，自动收录进本地论文库，每天定时把最值得看的送到你面前。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.1.0-green.svg)](https://github.com/lzptouch/paperDog)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-%5E0.3.0--rc.4-6f42c1.svg)](https://github.com/lzptouch/paperDog)

</div>

---

## ✨ 功能特性

- 🔍 **多维度追踪画像** — 自由组合兴趣关键词、感兴趣作者、领域分类（arXiv `cs.CL` / OpenAlex topic）与时间范围
- 📚 **本地论文库** — 每篇论文保存为 Markdown（摘要 + PDF/DOI 链接），自动生成 JSONL 索引，跨源去重
- 📬 **每日速递** — 设定时间与篇数，每天自动推送过去 24 小时的新论文中文摘要
- 🖱️ **左侧栏入口** — 点击侧栏图标进入 paperDog 页面，图形化管理画像、一键拉取
- 💬 **对话即用** — 在任意会话中用自然语言或工具检索、拉取、管理追踪

## 📦 安装

```bash
git clone https://github.com/lzptouch/paperDog.git
```

然后打开 DeepSeek Harness → **Plugins（插件）** → **添加插件** → 选择本地目录 `paperDog/`，安装并启用即可。

> 需要 DeepSeek Harness `0.3.0-rc.4` 或更高版本。

## 🚀 快速开始

1. **打开页面** — 点击 DSH 左侧栏的「论文追踪」📄 图标
2. **新建画像** — 点击「新增画像」，填入关键词（如 `graph neural network`）、作者、领域（如 `cs.LG`）、时间范围和论文源
3. **立即拉取** — 点击「立即拉取」，论文自动入库到 `papers/` 目录
4. **开启每日速递** — 设定每天的时间和篇数，保存后 paperDog 会自动创建每日定时任务
5. **坐等投喂** 🦴 — 每天到点自动收到一份新论文摘要速递

## 💬 对话中使用

在任意会话里直接说"帮我拉一下 GNN 方向的新论文"，或显式调用工具：

| 工具 | 作用 |
|---|---|
| `paperdog_search` | 在本地论文库中按关键词/作者/来源/日期检索 |
| `paperdog_fetch` | 按画像从 arXiv / OpenAlex 即时拉取新论文入库 |
| `paperdog_track` | 管理追踪画像（增删改查） |
| `paperdog_digest` | 生成最新论文速递列表 |

斜杠命令：`/paperdog stats`（库统计）、`/paperdog fetch [画像id]`、`/paperdog digest [篇数]`

## ⚙️ 配置说明

在 paperDog 页面或 `cordis.patch.yml` 中配置：

| 配置项 | 说明 | 默认值 |
|---|---|---|
| `storageDir` | 论文库目录（相对工作区） | `./papers` |
| `interests[]` | 追踪画像：关键词 / 作者 / 领域 / 起止日期 / 论文源 / 开关 | 空 |
| `dailyDigest.enabled` | 每日速递开关 | `false` |
| `dailyDigest.count` | 每日推送篇数（1–50） | `5` |
| `dailyDigest.time` | 推送时间（HH:mm） | `08:30` |
| `dailyDigest.timezone` | 时区 | `Asia/Shanghai` |
| `fetch.batchSize` | 每个论文源单次抓取条数 | `20` |

## 📁 论文库结构

```
papers/
├── index.jsonl        # 全部论文元数据索引
├── state/             # 去重与增量状态
└── library/           # 单篇 Markdown，按来源分目录
    ├── arxiv/
    └── openalex/
```

## ❓ 常见问题

**Q：支持哪些论文源？**
目前支持 arXiv（预印本）和 OpenAlex（全学科）；Semantic Scholar / Crossref 规划中。

**Q：会下载 PDF 全文吗？**
不会。paperDog 只保存元数据、摘要和 PDF/DOI 链接，需要全文时点击链接即可。

**Q：arXiv 拉取有点慢？**
arXiv 官方 API 限制约 3 秒一次请求，paperDog 已自动遵守该间隔；大批量拉取请耐心等待。

**Q：每日速递在哪里管理？**
开启后可在 DSH 的调度列表中看到「paperDog 每日论文速递」任务，可随时暂停或修改。

## 📄 License

[MIT](LICENSE) © 2026 [lzptouch](https://github.com/lzptouch)
