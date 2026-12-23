/**
 * Agent tools: search the local library, fetch from sources, manage
 * interests, build a digest. One implementation, two callers — the settings
 * UI drives the same tracker/config methods through the HTTP API (api.js).
 */

import { defineTool } from '@deepseek-ai/dsh-tools'

function paperView(p, storageDir) {
  return {
    id: p.id,
    title: p.title,
    authors: p.authors,
    source: p.source,
    publishedAt: p.publishedAt,
    url: p.url,
    file: `${storageDir}/library/${p.source}/${p.externalId}.md`,
  }
}

const topN = (papers, n = 10) => papers.slice(0, n).map(p => ({
  title: p.title, authors: p.authors, source: p.source, publishedAt: p.publishedAt, url: p.url,
}))

export function registerTools(ctx, { tracker, getConfig, saveConfig }) {
  const disposers = []

  disposers.push(ctx.tools.register(defineTool({
    name: 'paperdog_search',
    description: '在本地论文库中检索已入库的论文。按关键词/作者/来源/日期范围过滤，返回命中列表及每篇的本地 Markdown 文件路径。',
    parameters: {
      keyword: { type: 'string', description: '标题或摘要包含的关键词。' },
      author: { type: 'string', description: '作者名（不区分大小写，子串匹配）。' },
      source: { type: 'string', description: '限定来源：arxiv 或 openalex。' },
      dateFrom: { type: 'string', description: '起始日期（含），YYYY-MM-DD。' },
      dateTo: { type: 'string', description: '结束日期（含），YYYY-MM-DD。' },
      limit: { type: 'number', description: '返回条数，默认 20，最大 100。' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          count: { type: 'number' },
          papers: {
            type: 'array',
            items: {
              type: 'object', additionalProperties: false,
              properties: {
                id: { type: 'string' }, title: { type: 'string' },
                authors: { type: 'array', items: { type: 'string' } },
                source: { type: 'string' }, publishedAt: { type: 'string' },
                url: { type: 'string' }, file: { type: 'string' },
              },
            },
          },
        },
      },
      render: (_args, v) => {
        if (v.count === 0) return [{ type: 'text', text: '本地论文库中没有命中结果。' }]
        const lines = [`本地论文库命中 ${v.count} 篇：`]
        for (const p of v.papers.slice(0, 10)) {
          lines.push(`- ${p.title} — ${p.authors.join(', ')} · ${p.source} · ${String(p.publishedAt).slice(0, 10)}\n  ${p.url}\n  本地文件：${p.file}`)
        }
        if (v.papers.length > 10) lines.push(`- …（还有 ${v.papers.length - 10} 篇）`)
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      const config = getConfig()
      const papers = await tracker.store.query({
        keyword: args.keyword, author: args.author, source: args.source,
        dateFrom: args.dateFrom, dateTo: args.dateTo,
        limit: Math.min(Number(args.limit) || 20, 100),
      })
      return { count: papers.length, papers: papers.map(p => paperView(p, config.storageDir)) }
    },
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'paperdog_fetch',
    description: '按追踪画像从论文源（arXiv / OpenAlex）即时拉取新论文并存入本地论文库（自动去重）。不传 interestId 时执行所有启用的画像。',
    parameters: {
      interestId: { type: 'string', description: '只拉取指定画像（paperdog_track 可列出画像 id）。' },
      maxResults: { type: 'number', description: '每个源最多抓取的条数，默认取配置 batchSize。' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          added: { type: 'number' },
          duplicates: { type: 'number' },
          sourceErrors: { type: 'array', items: { type: 'string' } },
          papers: { type: 'array', items: { type: 'object', additionalProperties: true } },
        },
      },
      render: (_args, v) => {
        const lines = [`本次入库 ${v.added} 篇，去重跳过 ${v.duplicates} 篇。`]
        for (const p of v.papers.slice(0, 10)) {
          lines.push(`- ${p.title} — ${p.source} · ${String(p.publishedAt).slice(0, 10)}`)
        }
        if (v.papers.length > 10) lines.push(`- …（还有 ${v.papers.length - 10} 篇）`)
        for (const e of v.sourceErrors) lines.push(`- 源错误：${e}`)
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      const config = getConfig()
      const maxResults = Math.min(Number(args.maxResults) || config.fetch.batchSize, 200)
      if (args.interestId) {
        const interest = config.interests.find(i => i.id === args.interestId)
        if (!interest) throw new Error(`未找到画像 "${args.interestId}"，用 paperdog_track 工具查看可用画像。`)
        const r = await tracker.fetchInterest(interest, { maxResults, maxPerRun: config.fetch.maxPerRun })
        return { added: r.added, duplicates: r.duplicates, sourceErrors: r.sourceErrors, papers: topN(r.papers) }
      }
      const r = await tracker.runAll({ ...config, fetch: { ...config.fetch, batchSize: maxResults } })
      return {
        added: r.totalAdded,
        duplicates: r.interests.reduce((n, i) => n + i.duplicates, 0),
        sourceErrors: r.sourceErrors,
        papers: topN(r.interests.flatMap(i => i.papers)),
      }
    },
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'paperdog_track',
    description: '管理论文追踪画像：list 列出全部画像；add 新增；update 修改（按 id 覆盖所给字段）；remove 删除。画像维度包括关键词、作者、领域分类、时间范围和论文源，多值用英文逗号分隔。',
    parameters: {
      action: { type: 'string', required: true, description: 'list / add / update / remove。' },
      id: { type: 'string', description: '画像 id（add 可省略，自动生成；update/remove 必填）。' },
      name: { type: 'string', description: '画像名称。' },
      keywords: { type: 'string', description: '兴趣关键词，逗号分隔，如 "graph neural network, GNN"。' },
      authors: { type: 'string', description: '作者名，逗号分隔。' },
      categories: { type: 'string', description: '领域：arXiv 分类（cs.CL）或 OpenAlex topic id（T10732），逗号分隔。' },
      sources: { type: 'string', description: '论文源，逗号分隔：arxiv, openalex。缺省 add 时为两者。' },
      dateFrom: { type: 'string', description: '起始日期 YYYY-MM-DD。' },
      dateTo: { type: 'string', description: '结束日期 YYYY-MM-DD。' },
      enabled: { type: 'boolean', description: '启用/停用该画像。' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v, null, 2) }],
    },
    async execute(args) {
      const action = String(args.action ?? 'list')
      const current = getConfig()
      const interests = [...current.interests]
      const csv = (v) => String(v ?? '').split(/[,，]/).map(s => s.trim()).filter(Boolean)

      if (action === 'list') {
        if (interests.length === 0) return { text: '当前没有任何追踪画像。用 action=add 新增。' }
        const lines = interests.map(i =>
          `- ${i.id}「${i.name}」${i.enabled ? '（启用）' : '（停用）'} 关键词:${i.keywords.join('/') || '-'} 作者:${i.authors.join('/') || '-'} 源:${i.sources.join('/') || '-'}`)
        return { text: `共 ${interests.length} 个画像：\n${lines.join('\n')}` }
      }

      const id = args.id ? String(args.id) : undefined
      const patch = {}
      if (args.name !== undefined) patch.name = String(args.name)
      if (args.keywords !== undefined) patch.keywords = csv(args.keywords)
      if (args.authors !== undefined) patch.authors = csv(args.authors)
      if (args.categories !== undefined) patch.categories = csv(args.categories)
      if (args.sources !== undefined) patch.sources = csv(args.sources)
      if (args.dateFrom !== undefined) patch.dateFrom = args.dateFrom
      if (args.dateTo !== undefined) patch.dateTo = args.dateTo
      if (args.enabled !== undefined) patch.enabled = args.enabled === true

      if (action === 'add') {
        const newId = id ?? `i${Date.now().toString(36)}`
        if (interests.some(i => i.id === newId)) throw new Error(`画像 "${newId}" 已存在。`)
        const interest = {
          id: newId,
          name: patch.name ?? newId,
          enabled: patch.enabled ?? true,
          keywords: patch.keywords ?? [],
          authors: patch.authors ?? [],
          categories: patch.categories ?? [],
          dateFrom: patch.dateFrom ?? '',
          dateTo: patch.dateTo ?? '',
          sources: patch.sources ?? ['arxiv', 'openalex'],
        }
        if (interest.keywords.length + interest.authors.length + interest.categories.length === 0) {
          throw new Error('画像至少需要关键词、作者或领域之一。')
        }
        interests.push(interest)
        await saveConfig({ ...current, interests })
        return { text: `已新增画像 "${newId}"。` }
      }
      if (action === 'update') {
        const index = interests.findIndex(i => i.id === id)
        if (index < 0) throw new Error(`未找到画像 "${id}"。`)
        interests[index] = { ...interests[index], ...patch, id }
        await saveConfig({ ...current, interests })
        return { text: `已更新画像 "${id}"。` }
      }
      if (action === 'remove') {
        const next = interests.filter(i => i.id !== id)
        if (next.length === interests.length) throw new Error(`未找到画像 "${id}"。`)
        await saveConfig({ ...current, interests: next })
        return { text: `已删除画像 "${id}"。` }
      }
      throw new Error(`未知 action "${action}"，支持 list/add/update/remove。`)
    },
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'paperdog_digest',
    description: '从本地论文库生成最新论文摘要列表（按发表日期取最新 N 篇），用于每日速递或随时查看。',
    parameters: {
      count: { type: 'number', description: '篇数，默认 5，最大 20。' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          count: { type: 'number' },
          papers: { type: 'array', items: { type: 'object', additionalProperties: true } },
        },
      },
      render: (_args, v) => {
        if (v.count === 0) return [{ type: 'text', text: '论文库为空，先用 paperdog_fetch 拉取论文。' }]
        const lines = [`最新论文 ${v.count} 篇：`]
        v.papers.forEach((p, i) => lines.push(`${i + 1}. ${p.title}\n   ${p.authors.join(', ')} · ${p.source} · ${String(p.publishedAt).slice(0, 10)}\n   ${p.url}`))
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      const count = Math.min(Number(args.count) || 5, 20)
      const papers = await tracker.buildLibraryDigest({ count })
      return { count: papers.length, papers: topN(papers, count) }
    },
  })))

  return disposers
}
