import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildDigestPrompt, buildDailyRRule, syncDigestSchedule } from '../src/digest.js'

const TITLE = 'paperDog 每日论文速递'

function mockSchedule(existing = []) {
  const calls = { created: [], edited: [] }
  return {
    calls,
    async list() { return { entries: existing } },
    async create(req) { calls.created.push(req); return { id: 's1' } },
    async edit(req) { calls.edited.push(req); return { id: req.id } },
  }
}

const CONFIG = {
  storageDir: './papers',
  dailyDigest: { enabled: true, count: 5, time: '08:30', timezone: 'Asia/Shanghai' },
}

test('buildDigestPrompt mentions count and storage dir and daily window', () => {
  const p = buildDigestPrompt(CONFIG)
  assert.match(p, /前 5 篇/)
  assert.match(p, /\.\/papers/)
  assert.match(p, /24 小时/)
  assert.match(p, /中文/)
})

test('buildDailyRRule produces daily BYHOUR/BYMINUTE with timezone', () => {
  const { dtstart, rrule } = buildDailyRRule('08:30', 'Asia/Shanghai', new Date('2026-12-23T00:00:00+08:00'))
  assert.match(dtstart, /DTSTART;TZID=Asia\/Shanghai:20261223T083000/)
  assert.match(rrule, /RRULE:FREQ=DAILY;BYHOUR=8;BYMINUTE=30/)
})

test('syncDigestSchedule creates the task when enabled and missing', async () => {
  const schedule = mockSchedule()
  await syncDigestSchedule(schedule, CONFIG)
  assert.equal(schedule.calls.created.length, 1)
  assert.equal(schedule.calls.created[0].title, TITLE)
  assert.match(schedule.calls.created[0].prompt, /前 5 篇/)
  assert.equal(schedule.calls.edited.length, 0)
})

test('syncDigestSchedule is idempotent when an identical task exists', async () => {
  const schedule = mockSchedule([
    { id: 's1', title: TITLE, active: true, prompt: buildDigestPrompt(CONFIG), rrule: buildDailyRRule('08:30', 'Asia/Shanghai').rrule },
  ])
  await syncDigestSchedule(schedule, CONFIG)
  assert.equal(schedule.calls.created.length, 0)
  assert.equal(schedule.calls.edited.length, 0)
})

test('syncDigestSchedule edits when time or count changed', async () => {
  const schedule = mockSchedule([
    { id: 's1', title: TITLE, active: true, prompt: buildDigestPrompt(CONFIG), rrule: 'RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=0' },
  ])
  await syncDigestSchedule(schedule, CONFIG)
  assert.equal(schedule.calls.edited.length, 1)
  assert.match(schedule.calls.edited[0].rrule, /BYMINUTE=30/)
})

test('syncDigestSchedule deactivates an existing task when disabled', async () => {
  const schedule = mockSchedule([{ id: 's1', title: TITLE, active: true }])
  await syncDigestSchedule(schedule, { ...CONFIG, dailyDigest: { ...CONFIG.dailyDigest, enabled: false } })
  assert.equal(schedule.calls.created.length, 0)
  assert.equal(schedule.calls.edited.length, 1)
  assert.equal(schedule.calls.edited[0].active, false)
})

test('syncDigestSchedule does nothing when disabled and no task exists', async () => {
  const schedule = mockSchedule()
  await syncDigestSchedule(schedule, { ...CONFIG, dailyDigest: { ...CONFIG.dailyDigest, enabled: false } })
  assert.equal(schedule.calls.created.length, 0)
  assert.equal(schedule.calls.edited.length, 0)
})
