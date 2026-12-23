import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeConfig, parseDailyTime, DEFAULT_CONFIG } from '../src/config.js'

test('normalizeConfig fills defaults', () => {
  const { config, warnings } = normalizeConfig(undefined)
  assert.equal(config.storageDir, './papers')
  assert.deepEqual(config.dailyDigest, { enabled: false, count: 5, time: '08:30', timezone: 'Asia/Shanghai' })
  assert.deepEqual(config.interests, [])
  assert.equal(config.fetch.batchSize, 20)
  assert.ok(config.fetch.maxPerRun > 0)
  assert.equal(warnings.length, 0)
})

test('normalizeConfig normalizes interests: trims, drops empty, keeps fields', () => {
  const { config } = normalizeConfig({
    interests: [
      { id: 'i1', name: '  GNN ', keywords: [' graph ', ''], authors: [' Alice '], categories: ['cs.LG'], sources: ['arxiv'], dateFrom: '2026-01-01' },
      { id: 'i2', name: 'empty', keywords: [], authors: [], categories: [] },
    ],
  })
  assert.equal(config.interests.length, 1)
  const i = config.interests[0]
  assert.equal(i.name, 'GNN')
  assert.deepEqual(i.keywords, ['graph'])
  assert.deepEqual(i.authors, ['Alice'])
  assert.deepEqual(i.sources, ['arxiv'])
  assert.equal(i.dateFrom, '2026-01-01')
  assert.equal(i.enabled, true)
})

test('normalizeConfig clamps dailyDigest count and validates time', () => {
  const { config } = normalizeConfig({ dailyDigest: { enabled: true, count: 500, time: '8:30' } })
  assert.ok(config.dailyDigest.count <= 50)
  assert.equal(config.dailyDigest.time, '08:30')
})

test('parseDailyTime parses HH:mm and rejects bad input', () => {
  assert.deepEqual(parseDailyTime('08:30'), { hour: 8, minute: 30 })
  assert.deepEqual(parseDailyTime('23:05'), { hour: 23, minute: 5 })
  assert.equal(parseDailyTime('25:00'), null)
  assert.equal(parseDailyTime('abc'), null)
})

test('DEFAULT_CONFIG is self-consistent', () => {
  const { config } = normalizeConfig(DEFAULT_CONFIG)
  assert.equal(config.dailyDigest.time, '08:30')
})
