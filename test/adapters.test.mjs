import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createArxivAdapter, buildArxivQuery, parseAtom } from '../src/adapters/arxiv.js'
import { createOpenAlexAdapter, buildOpenAlexParams, normalizeWork } from '../src/adapters/openalex.js'

const ARXIV_ATOM = readFileSync(new URL('./fixtures/arxiv.atom.xml', import.meta.url), 'utf8')
const OPENALEX_JSON = JSON.parse(readFileSync(new URL('./fixtures/openalex.works.json', import.meta.url), 'utf8'))

test('buildArxivQuery combines keywords/categories/authors with AND', () => {
  const q = buildArxivQuery({
    keywords: ['electron transport', 'strain'],
    categories: ['cond-mat.mtrl-sci'],
    authors: ['Alice Zhang'],
  })
  assert.ok(q.includes('all:"electron transport"'))
  assert.ok(q.includes('AND'))
  assert.ok(q.includes('cat:cond-mat.mtrl-sci'))
  assert.ok(q.includes('au:"Alice Zhang"'))
})

test('buildArxivQuery encodes date range as submittedDate', () => {
  const q = buildArxivQuery({ dateFrom: '2026-01-01', dateTo: '2026-06-30' })
  assert.ok(q.includes('submittedDate:[202601010000+TO+202606302359]'))
})

test('buildArxivQuery is empty-safe', () => {
  assert.equal(buildArxivQuery({}), 'all:*')
})

test('parseAtom normalizes entries to Paper', () => {
  const papers = parseAtom(ARXIV_ATOM)
  assert.equal(papers.length, 2)
  const p = papers[0]
  assert.equal(p.source, 'arxiv')
  assert.equal(p.externalId, '2512.12345')
  assert.equal(p.title, 'Electron Dynamics in Two-Dimensional Materials')
  assert.deepEqual(p.authors, ['Alice Zhang', 'Bob Li'])
  assert.deepEqual(p.categories, ['cond-mat.mtrl-sci', 'physics.app-ph'])
  assert.equal(p.publishedAt, '2026-12-17T14:30:00Z')
  assert.equal(p.pdfUrl, 'http://arxiv.org/pdf/2512.12345v1')
  assert.equal(p.url, 'http://arxiv.org/abs/2512.12345v1')
  assert.equal(p.doi, '10.1000/test.doi')
  assert.match(p.abstract, /mobility under strain/)
  assert.ok(p.id.startsWith('arxiv:'))
  assert.ok(p.fetchedAt)
})

test('arxiv adapter.search uses injected fetch and parses the atom body', async () => {
  const calls = []
  const fetchImpl = async (url) => {
    calls.push(url)
    return { ok: true, status: 200, text: async () => ARXIV_ATOM }
  }
  const adapter = createArxivAdapter({ fetchImpl })
  const { papers } = await adapter.search({ keywords: ['electron'], maxResults: 2 })
  assert.equal(papers.length, 2)
  assert.ok(calls[0].startsWith('https://export.arxiv.org/api/query?'))
  assert.ok(calls[0].includes('search_query='))
  assert.ok(calls[0].includes('max_results=2'))
  assert.ok(calls[0].includes('sortBy=submittedDate'))
})

test('buildOpenAlexParams builds filter, search, cursor and mailto', () => {
  const params = buildOpenAlexParams({
    keywords: ['open access'],
    authors: ['A5023888391'],
    categories: ['T10732'],
    dateFrom: '2026-01-01',
    dateTo: '2026-02-01',
    cursor: 'NEXT',
  }, 'me@example.com', 50)
  const usp = new URLSearchParams(params)
  assert.equal(usp.get('search'), 'open access')
  const filter = usp.get('filter')
  assert.ok(filter.includes('publication_date:2026-01-01|2026-02-01'))
  assert.ok(filter.includes('authorships.author.id:A5023888391'))
  assert.ok(filter.includes('topics.id:T10732'))
  assert.equal(usp.get('per_page'), '50')
  assert.equal(usp.get('cursor'), 'NEXT')
  assert.equal(usp.get('mailto'), 'me@example.com')
})

test('normalizeWork maps OpenAlex work to Paper', () => {
  const p = normalizeWork(OPENALEX_JSON.results[0])
  assert.equal(p.source, 'openalex')
  assert.equal(p.externalId, 'W2981797963')
  assert.match(p.title, /state of OA/)
  assert.deepEqual(p.authors, ['Heather Piwowar', 'Jason Priem'])
  assert.deepEqual(p.categories, ['Open Access Publishing'])
  assert.equal(p.publishedAt, '2026-11-02')
  assert.equal(p.pdfUrl, 'https://peerj.com/articles/4375.pdf')
  assert.equal(p.doi, '10.7717/peerj.4375')
})

test('openalex adapter.search parses response and exposes nextCursor', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => OPENALEX_JSON })
  const adapter = createOpenAlexAdapter({ fetchImpl })
  const { papers, nextCursor } = await adapter.search({ keywords: ['open access'] })
  assert.equal(papers.length, 2)
  assert.equal(nextCursor, 'ABC123CURSOR')
  assert.equal(papers[1].externalId, 'W3123456789')
  assert.equal(papers[1].pdfUrl, undefined)
})

test('openalex adapter without keywords but with authors still queries', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ meta: {}, results: [] }) })
  const adapter = createOpenAlexAdapter({ fetchImpl })
  const { papers } = await adapter.search({ authors: ['A5023888391'] })
  assert.equal(papers.length, 0)
})

import { encodeArxivQuery } from '../src/adapters/arxiv.js'

test('encodeArxivQuery keeps brackets and +TO+ raw, encodes quotes and CJK', () => {
  const url = encodeArxivQuery('all:"graph neural network"+AND+submittedDate:[202612010000+TO+202612202359]')
  assert.ok(url.includes('all:%22graph+neural+network%22'))
  assert.ok(url.includes('+AND+'))
  assert.ok(url.includes('submittedDate:[202612010000+TO+202612202359]'))
  assert.ok(encodeArxivQuery('all:"图神经网络"').includes('%E5%9B%BE'))
})

test('arXiv query ignores OpenAlex-style topic ids in categories', () => {
  const q = buildArxivQuery({ categories: ['cs.LG', 'T10732', 'https://openalex.org/T114162'] })
  assert.ok(q.includes('cat:cs.LG'))
  assert.ok(!q.includes('T10732'))
  assert.ok(!q.includes('T114162'))
})

test('OpenAlex params ignore arXiv-style categories and normalize topic ids', () => {
  const params = buildOpenAlexParams({ categories: ['cs.LG', 'T10732', 'https://openalex.org/T114162'] }, undefined, 50)
  const filter = new URLSearchParams(params).get('filter') ?? ''
  assert.ok(!filter.includes('cs.LG'))
  assert.ok(filter.includes('topics.id:T10732'))
  assert.ok(filter.includes('topics.id:T114162'))
})
