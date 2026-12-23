/**
 * Daily digest: prompt template + DSH schedule synchronization.
 * `syncDigestSchedule` talks to the injected schedule service facade only,
 * so it is unit-testable with a mock. No dsh imports.
 */

export const DIGEST_TITLE = 'paperDog 每日论文速递'

/** The prompt delivered to a session when the daily schedule fires. */
export function buildDigestPrompt(config) {
  const { count } = config.dailyDigest
  const dir = config.storageDir
  return [
    `你是 paperDog 论文追踪插件的执行任务。请按 paperDog 配置中启用的追踪画像（interests），`,
    `使用 paperdog_fetch 工具拉取过去 24 小时的新论文，跨源合并去重后按相关度和日期排序取前 ${count} 篇，`,
    `输出中文速递表格：标题 / 作者 / 来源 / 日期 / 一句话中文摘要 / 链接；`,
    `论文元数据会自动写入本地论文库（${dir}/index.jsonl），无需手动记录。`,
    `如果某个画像今日无新论文，请明确写出“今日无新论文”。`,
  ].join('')
}

/** Format a Date into parts of the given IANA timezone (via Intl). */
function zonedParts(date, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  const parts = Object.fromEntries(fmt.formatToParts(date).map(p => [p.type, p.value]))
  return {
    day: `${parts.year}${parts.month}${parts.day}`,
    hour: parts.hour === '24' ? 0 : Number(parts.hour),
    minute: Number(parts.minute),
  }
}

/**
 * Build an iCalendar daily rule for the given local wall time.
 * @returns {{ dtstart: string, rrule: string }}
 */
export function buildDailyRRule(time, timezone = 'Asia/Shanghai', now = new Date()) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? '').trim())
  if (!m) throw new Error(`invalid daily time: ${time}`)
  const hour = Number(m[1])
  const minute = Number(m[2])
  if (hour > 23 || minute > 59) throw new Error(`invalid daily time: ${time}`)
  const { day } = zonedParts(now, timezone)
  const hh = String(hour).padStart(2, '0')
  const mm = String(minute).padStart(2, '0')
  return {
    dtstart: `DTSTART;TZID=${timezone}:${day}T${hh}${mm}00`,
    rrule: `RRULE:FREQ=DAILY;BYHOUR=${hour};BYMINUTE=${minute}`,
  }
}

/**
 * Reconcile the desired daily-digest schedule with the schedule service:
 * create when missing, edit when changed, deactivate when disabled, and do
 * nothing when already in sync.
 *
 * @param {object} schedule facade with list/create/edit
 * @param {object} config normalized config (see src/config.js)
 */
export async function syncDigestSchedule(schedule, config) {
  const desired = config.dailyDigest ?? {}
  const res = await schedule.list({ query: 'paperDog' })
  const entries = Array.isArray(res) ? res : (res?.entries ?? [])
  const existing = entries.find(e => e?.title === DIGEST_TITLE)

  if (desired.enabled !== true) {
    if (existing && existing.active !== false) {
      await schedule.edit({ id: existing.id, active: false })
    }
    return
  }

  const prompt = buildDigestPrompt(config)
  const { dtstart, rrule } = buildDailyRRule(desired.time, desired.timezone)
  const fullRule = `${dtstart}\n${rrule}`

  if (!existing) {
    await schedule.create({
      title: DIGEST_TITLE,
      rrule: fullRule,
      prompt,
      target: 'new_once',
      active: true,
    })
    return
  }

  const changed = existing.prompt !== prompt
    || (existing.rrule !== rrule && existing.rrule !== fullRule)
    || existing.active === false
  if (changed) {
    await schedule.edit({ id: existing.id, title: DIGEST_TITLE, rrule: fullRule, prompt, active: true })
  }
}
