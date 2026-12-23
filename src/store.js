/**
 * PaperStore: local on-disk paper library.
 *   <dir>/index.jsonl          one JSON line per paper (append)
 *   <dir>/state/seen.json      { source: [externalId...] } dedup sets
 *   <dir>/state/lastRun.json   { interestId: ISO timestamp }
 *   <dir>/library/<source>/<externalId>.md
 * Pure Node, no dsh imports.
 */

import { promises as fs } from 'node:fs'
import { join } from 'node:path'

function safeFileName(id) {
  return String(id).replace(/[/\\:*?"<>|]/g, '_')
}

function renderMarkdown(p) {
  const lines = [
    '---',
    `title: "${String(p.title).replaceAll('"', "'")}"`,
    `authors: [${p.authors.map(a => `"${String(a).replaceAll('"', "'")}"`).join(', ')}]`,
    `source: ${p.source}`,
    `externalId: ${p.externalId}`,
    `published: ${p.publishedAt}`,
    `url: "${p.url}"`,
  ]
  if (p.pdfUrl) lines.push(`pdfUrl: "${p.pdfUrl}"`)
  if (p.doi) lines.push(`doi: "${p.doi}"`)
  if (p.categories?.length) lines.push(`categories: [${p.categories.join(', ')}]`)
  lines.push('---', '', `# ${p.title}`, '',
    `> ${p.authors.join(', ')} · ${p.publishedAt?.slice(0, 10) ?? 'unknown date'} · ${p.source}`, '')
  const links = []
  if (p.pdfUrl) links.push(`[PDF](${p.pdfUrl})`)
  if (p.doi) links.push(`[DOI](https://doi.org/${p.doi})`)
  if (links.length) lines.push(links.join(' · '), '')
  if (p.abstract) lines.push('## 摘要', '', p.abstract, '')
  return lines.join('\n')
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await fs.readFile(path, 'utf8'))
  } catch {
    return fallback
  }
}

async function writeJsonAtomic(path, value) {
  const tmp = `${path}.${process.pid}.tmp`
  await fs.writeFile(tmp, JSON.stringify(value, null, 2))
  await fs.rename(tmp, path)
}

export class PaperStore {
  constructor(dir) {
    this.dir = dir
    this.indexPath = join(dir, 'index.jsonl')
    this.stateDir = join(dir, 'state')
    this.libraryDir = join(dir, 'library')
    this.seenPath = join(this.stateDir, 'seen.json')
    this.lastRunPath = join(this.stateDir, 'lastRun.json')
    this._seen = null
    this._indexCache = null
  }

  async _ensure() {
    await fs.mkdir(this.stateDir, { recursive: true })
    await fs.mkdir(this.libraryDir, { recursive: true })
  }

  async _loadSeen() {
    if (!this._seen) {
      const raw = await readJson(this.seenPath, {})
      this._seen = new Map(Object.entries(raw).map(([k, v]) => [k, new Set(v)]))
    }
    return this._seen
  }

  async _loadIndex() {
    if (this._indexCache) return this._indexCache
    let text = ''
    try {
      text = await fs.readFile(this.indexPath, 'utf8')
    } catch {
      this._indexCache = []
      return this._indexCache
    }
    this._indexCache = text.split('\n').filter(line => line.trim()).map(line => {
      try {
        return JSON.parse(line)
      } catch {
        return null
      }
    }).filter(Boolean)
    return this._indexCache
  }

  /** Add papers, skipping ones whose (source, externalId) is already known. */
  async addPapers(papers) {
    await this._ensure()
    const seen = await this._loadSeen()
    const index = await this._loadIndex()
    let added = 0
    let duplicates = 0
    const fresh = []
    for (const p of papers) {
      if (!p || !p.source || !p.externalId) continue
      let bucket = seen.get(p.source)
      if (!bucket) {
        bucket = new Set()
        seen.set(p.source, bucket)
      }
      if (bucket.has(p.externalId)) {
        duplicates += 1
        continue
      }
      bucket.add(p.externalId)
      index.push(p)
      fresh.push(p)
      added += 1
    }
    if (added > 0) {
      const append = fresh.map(p => JSON.stringify(p)).join('\n') + '\n'
      await fs.appendFile(this.indexPath, append)
      for (const p of fresh) {
        const dir = join(this.libraryDir, safeFileName(p.source))
        await fs.mkdir(dir, { recursive: true })
        await fs.writeFile(join(dir, `${safeFileName(p.externalId)}.md`), renderMarkdown(p))
      }
      const seenObj = Object.fromEntries([...seen.entries()].map(([k, v]) => [k, [...v]]))
      await writeJsonAtomic(this.seenPath, seenObj)
    }
    return { added, duplicates, papers: fresh }
  }

  /**
   * Query the library. Filters: keyword, author, source, dateFrom, dateTo, limit.
   */
  async query({ keyword, author, source, dateFrom, dateTo, limit = 50 } = {}) {
    const index = await this._loadIndex()
    const kw = keyword?.toLowerCase()
    const au = author?.toLowerCase()
    const hits = index.filter(p => {
      if (source && p.source !== source) return false
      if (kw && !(`${p.title ?? ''} ${p.abstract ?? ''}`.toLowerCase().includes(kw))) return false
      if (au && !(p.authors ?? []).join(' ').toLowerCase().includes(au)) return false
      const day = (p.publishedAt ?? '').slice(0, 10)
      if (dateFrom && day < dateFrom) return false
      if (dateTo && day > dateTo) return false
      return true
    })
    hits.sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)))
    return hits.slice(0, limit)
  }

  async stats() {
    const index = await this._loadIndex()
    const bySource = {}
    for (const p of index) bySource[p.source] = (bySource[p.source] ?? 0) + 1
    return { total: index.length, bySource }
  }

  /** Incremental-fetch bookkeeping per interest. */
  async getLastRun(interestId) {
    const all = await readJson(this.lastRunPath, {})
    return all[interestId]
  }

  async setLastRun(interestId, iso = new Date().toISOString()) {
    await this._ensure()
    const all = await readJson(this.lastRunPath, {})
    all[interestId] = iso
    await writeJsonAtomic(this.lastRunPath, all)
  }
}
