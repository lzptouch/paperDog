/**
 * Tracker: orchestrates interest → multi-source fetch → dedup → store.
 * Pure logic, no dsh imports; adapters are injected.
 */

const sleep = (ms) => (ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve())

export class Tracker {
  /**
   * @param {{ store: object, adapters: Array<object>, requestIntervalMs?: number }} deps
   */
  constructor({ store, adapters, requestIntervalMs = 3000 }) {
    this.store = store
    this.adapters = new Map(adapters.map(a => [a.key, a]))
    this.requestIntervalMs = requestIntervalMs
  }

  /**
   * Fetch one interest across its enabled sources and store new papers.
   * @returns {Promise<{ interestId: string, added: number, duplicates: number, papers: object[], sourceErrors: string[] }>}
   */
  async fetchInterest(interest, { maxResults = 20, maxPerRun = 100 } = {}) {
    const collected = []
    const sourceErrors = []
    const sources = (interest.sources ?? []).filter(s => this.adapters.has(s))
    for (let i = 0; i < sources.length; i += 1) {
      const source = sources[i]
      const adapter = this.adapters.get(source)
      try {
        const remaining = Math.max(1, maxPerRun - collected.length)
        const res = await adapter.search({ ...interest, maxResults: Math.min(maxResults, remaining) })
        for (const p of res.papers ?? []) collected.push(p)
      } catch (error) {
        sourceErrors.push(`${source}: ${error?.message ?? String(error)}`)
      }
      if (i < sources.length - 1) await sleep(this.requestIntervalMs)
      if (collected.length >= maxPerRun) break
    }
    const capped = collected.slice(0, maxPerRun)
    const { added, duplicates, papers } = await this.store.addPapers(capped)
    await this.store.setLastRun(interest.id)
    return { interestId: interest.id, added, duplicates, papers, sourceErrors }
  }

  /**
   * Run every enabled, non-empty interest in config.
   * @returns {Promise<{ interests: object[], totalAdded: number, sourceErrors: string[] }>}
   */
  async runAll(config) {
    const results = []
    for (const interest of config.interests ?? []) {
      if (interest.enabled === false) continue
      if ((interest.sources ?? []).length === 0) continue
      results.push(await this.fetchInterest(interest, {
        maxResults: config.fetch?.batchSize ?? 20,
        maxPerRun: config.fetch?.maxPerRun ?? 100,
      }))
    }
    return {
      interests: results,
      totalAdded: results.reduce((n, r) => n + r.added, 0),
      sourceErrors: results.flatMap(r => r.sourceErrors),
    }
  }

  /** Newest papers in the library, for digests and previews. */
  async buildLibraryDigest({ count = 5 } = {}) {
    const papers = await this.store.query({ limit: Math.max(count, 1) * 10 })
    return papers.slice(0, count)
  }
}
