import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PaperStore } from '../src/store.js'

const PAPER = (over = {}) => ({
  id: 'arxiv:2512.12345',
  source: 'arxiv',
  externalId: '2512.12345',
  title: 'Electron Dynamics in Two-Dimensional Materials',
  authors: ['Alice Zhang', 'Bob Li'],
  abstract: 'We study electron transport. Mobility enhancement under strain.',
  publishedAt: '2026-12-17T14:30:00Z',
  url: 'http://arxiv.org/abs/2512.12345v1',
  pdfUrl: 'http://arxiv.org/pdf/2512.12345v1',
  doi: '10.1000/test.doi',
  categories: ['cond-mat.mtrl-sci'],
  fetchedAt: '2026-12-20T00:00:00.000Z',
  ...over,
})

function freshStore() {
  const dir = mkdtempSync(join(tmpdir(), 'paperrec-store-'))
  return { store: new PaperStore(dir), dir }
}

test('addPapers writes index.jsonl, markdown and seen.json; reports added/duplicates', async () => {
  const { store, dir } = freshStore()
  const r = await store.addPapers([PAPER()])
  assert.equal(r.added, 1)
  assert.equal(r.duplicates, 0)

  const index = readFileSync(join(dir, 'index.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
  assert.equal(index.length, 1)
  assert.equal(index[0].title, PAPER().title)

  const mdDir = join(dir, 'library', 'arxiv')
  const files = readdirSync(mdDir)
  assert.equal(files.length, 1)
  assert.ok(files[0].endsWith('.md'))
  const md = readFileSync(join(mdDir, files[0]), 'utf8')
  assert.match(md, /title: "Electron Dynamics in Two-Dimensional Materials"/)
  assert.match(md, /pdfUrl: "http:\/\/arxiv.org\/pdf\/2512.12345v1"/)
  assert.match(md, /mobility enhancement under strain/i)

  const seen = JSON.parse(readFileSync(join(dir, 'state', 'seen.json'), 'utf8'))
  assert.ok(seen.arxiv.includes('2512.12345'))
})

test('addPapers is idempotent (externalId dedup)', async () => {
  const { store } = freshStore()
  await store.addPapers([PAPER()])
  const r = await store.addPapers([PAPER()])
  assert.equal(r.added, 0)
  assert.equal(r.duplicates, 1)
})

test('addPapers dedups within a single batch', async () => {
  const { store } = freshStore()
  const r = await store.addPapers([PAPER(), PAPER()])
  assert.equal(r.added, 1)
  assert.equal(r.duplicates, 1)
})

test('query filters by keyword, author, source and date range', async () => {
  const { store } = freshStore()
  await store.addPapers([
    PAPER(),
    PAPER({ id: 'openalex:W1', source: 'openalex', externalId: 'W1', title: 'Graph Neural Networks Survey', authors: ['Dora Maar'], publishedAt: '2026-11-02', url: 'https://openalex.org/W1' }),
  ])
  const all = await store.query({})
  assert.equal(all.length, 2)

  assert.equal((await store.query({ keyword: 'graph' })).length, 1)
  assert.equal((await store.query({ keyword: 'graph' }))[0].source, 'openalex')
  assert.equal((await store.query({ author: 'alice' })).length, 1)
  assert.equal((await store.query({ source: 'arxiv' })).length, 1)
  assert.equal((await store.query({ dateFrom: '2026-12-01' })).length, 1)
  assert.equal((await store.query({ dateTo: '2026-11-30' }))[0].source, 'openalex')
  assert.equal((await store.query({ limit: 1 })).length, 1)
})

test('stats counts per source and totals', async () => {
  const { store } = freshStore()
  await store.addPapers([
    PAPER(),
    PAPER({ id: 'arxiv:2512.99999', externalId: '2512.99999', title: 'Second' }),
    PAPER({ id: 'openalex:W1', source: 'openalex', externalId: 'W1', title: 'Third', authors: ['Dora Maar'], publishedAt: '2026-11-02', url: 'https://openalex.org/W1' }),
  ])
  const s = await store.stats()
  assert.equal(s.total, 3)
  assert.equal(s.bySource.arxiv, 2)
  assert.equal(s.bySource.openalex, 1)
})

test('library markdown contains paper body and link', async () => {
  const { store, dir } = freshStore()
  await store.addPapers([PAPER()])
  const mdPath = join(dir, 'library', 'arxiv', '2512.12345.md')
  assert.ok(existsSync(mdPath))
  const md = readFileSync(mdPath, 'utf8')
  assert.match(md, /\[PDF\]\(http:\/\/arxiv.org\/pdf\/2512.12345v1\)/)
  assert.match(md, /## 摘要|## Abstract/)
})
