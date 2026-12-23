import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Tracker } from '../src/tracker.js'
import { PaperStore } from '../src/store.js'

function fakeAdapter(key, papers, fail = false) {
  return {
    key,
    async search() {
      if (fail) throw new Error(`${key} exploded`)
      return { papers: papers.map(p => ({ source: key, fetchedAt: '2026-12-20T00:00:00.000Z', ...p })) }
    },
  }
}

function setup({ adapters, interest }) {
  const dir = mkdtempSync(join(tmpdir(), 'paperrec-tracker-'))
  const store = new PaperStore(dir)
  const tracker = new Tracker({ store, adapters, requestIntervalMs: 0 })
  return { tracker, store }
}

const INTEREST = {
  id: 'i1', name: 'GNN', enabled: true,
  keywords: ['graph'], authors: [], categories: [],
  sources: ['arxiv', 'openalex'], dateFrom: '2026-01-01', dateTo: '2026-12-31',
}

test('fetchInterest merges results from all enabled sources and stores them', async () => {
  const { tracker, store } = setup({
    adapters: [
      fakeAdapter('arxiv', [{ externalId: 'a1', title: 'A1', authors: [], publishedAt: '2026-12-01', url: 'u1' }]),
      fakeAdapter('openalex', [{ externalId: 'W1', title: 'W1', authors: [], publishedAt: '2026-12-02', url: 'u2' }]),
    ],
  })
  const r = await tracker.fetchInterest(INTEREST, { maxResults: 10 })
  assert.equal(r.added, 2)
  assert.equal(r.papers.length, 2)
  assert.deepEqual(r.sourceErrors, [])
  assert.equal((await store.stats()).total, 2)
})

test('fetchInterest skips disabled sources and records source errors without failing the run', async () => {
  const { tracker } = setup({
    adapters: [
      fakeAdapter('arxiv', [{ externalId: 'a1', title: 'A1', authors: [], publishedAt: '2026-12-01', url: 'u1' }]),
      fakeAdapter('openalex', [], true),
    ],
  })
  const r = await tracker.fetchInterest({ ...INTEREST, sources: ['arxiv', 'openalex'] }, { maxResults: 10 })
  assert.equal(r.added, 1)
  assert.equal(r.sourceErrors.length, 1)
  assert.match(r.sourceErrors[0], /openalex.*exploded/)
})

test('fetchInterest reuses the interest date range as since filter for adapters', async () => {
  let seenQuery
  const adapter = {
    key: 'arxiv',
    async search(q) { seenQuery = q; return { papers: [] } },
  }
  const { tracker } = setup({ adapters: [adapter] })
  await tracker.fetchInterest(INTEREST, { maxResults: 5 })
  assert.equal(seenQuery.keywords[0], 'graph')
  assert.equal(seenQuery.dateFrom, '2026-01-01')
  assert.equal(seenQuery.dateTo, '2026-12-31')
  assert.equal(seenQuery.maxResults, 5)
})

test('fetchInterest caps results at maxPerRun across sources', async () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ externalId: `a${i}`, title: `T${i}`, authors: [], publishedAt: '2026-12-01', url: `u${i}` }))
  const { tracker } = setup({ adapters: [fakeAdapter('arxiv', many), fakeAdapter('openalex', many)] })
  const r = await tracker.fetchInterest({ ...INTEREST, sources: ['arxiv', 'openalex'] }, { maxResults: 100, maxPerRun: 15 })
  assert.equal(r.papers.length, 15)
})

test('runAll iterates enabled interests and aggregates', async () => {
  const { tracker } = setup({
    adapters: [fakeAdapter('arxiv', [{ externalId: 'a1', title: 'A1', authors: [], publishedAt: '2026-12-01', url: 'u1' }])],
  })
  const config = {
    interests: [
      INTEREST,
      { ...INTEREST, id: 'i2', name: 'off', enabled: false },
      { ...INTEREST, id: 'i3', name: 'empty', sources: [] },
    ],
    fetch: { maxPerRun: 50, batchSize: 20 },
  }
  const r = await tracker.runAll(config)
  assert.equal(r.interests.length, 1) // only the enabled, non-empty one ran
  assert.equal(r.totalAdded, 1)
})

test('buildLibraryDigest picks newest papers by publishedAt', async () => {
  const { tracker, store } = setup({
    adapters: [fakeAdapter('arxiv', [
      { externalId: 'a1', title: 'Old', authors: ['X'], publishedAt: '2026-01-01', url: 'u1' },
      { externalId: 'a2', title: 'New', authors: ['Y'], publishedAt: '2026-12-01', url: 'u2' },
    ])],
  })
  await tracker.fetchInterest(INTEREST, { maxResults: 10 })
  const digest = await tracker.buildLibraryDigest({ count: 1 })
  assert.equal(digest.length, 1)
  assert.equal(digest[0].title, 'New')
})
