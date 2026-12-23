# paperDog 论文追踪

按你的追踪画像（兴趣关键词、感兴趣作者、研究领域、时间范围）持续追踪 arXiv 与 OpenAlex 的新论文，一次性批量拉取并存入本地论文库，每天按设定篇数推送速递摘要。

## 功能

- **追踪画像**：在插件设置页（Plugins → 本插件 → 配置区）创建多个画像，每个画像可设置关键词、作者、领域分类（arXiv `cs.CL` 或 OpenAlex topic id）、起止日期和论文源。
- **本地论文库**：默认写入 `<workspace>/papers/`：`index.jsonl`（元数据索引）、`library/<源>/<论文ID>.md`（单篇 Markdown，含摘要与 PDF/DOI 链接）。只存元数据与摘要，不下载 PDF 全文。
- **每日速递**：设置每日时间与篇数后，插件通过 DSH 调度服务在每天指定时间自动创建一个会话，拉取过去 24 小时的新论文并输出中文摘要表格。
- **对话工具**：`paperdog_search`（检索本地库）、`paperdog_fetch`（按画像即时拉取入库）、`paperdog_track`（管理画像）、`paperdog_digest`（最新论文速递）。
- **斜杠命令**：`/paperrec stats`、`/paperrec fetch [画像id]`、`/paperrec digest [篇数]`。

## 使用

1. 打开 **Plugins** 页面，找到 Paper tracking（论文追踪）→ 在配置区新增画像并保存。
2. 点击 **立即拉取** 验证入库；`papers/` 目录下会出现索引与 Markdown 文件。
3. 打开 **每日论文速递**，设定篇数与时间，保存后自动创建每日定时任务（在 DSH 的调度列表可见，标题为“paperDog 每日论文速递”）。

## 配置（cordis.patch.yml 行配置）

| 字段 | 说明 |
|---|---|
| `storageDir` | 论文库目录，相对路径基于工作区（默认 `./papers`） |
| `interests[]` | 画像数组：`keywords` / `authors` / `categories` / `dateFrom` / `dateTo` / `sources` / `enabled` |
| `dailyDigest` | `enabled` / `count`（1–50）/ `time`（HH:mm）/ `timezone`（IANA 时区） |
| `fetch` | `batchSize`（每源条数）/ `maxPerRun`（单次上限）/ `requestIntervalMs`（源间间隔，arXiv 需 ≥3000） |

## 限制

- 仅支持 arXiv 与 OpenAlex 两个论文源；Semantic Scholar / Crossref 为后续扩展。
- arXiv API 约 3 秒一次请求，大批量拉取需要时间；单源失败不会阻塞其他源，错误会列在结果中。
- OpenAlex 摘要不包含在免费 works 响应中，单篇 Markdown 可能只有标题与链接。
