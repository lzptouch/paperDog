/**
 * paperDog plugin configuration — pure normalization helpers (no dsh imports).
 * The schemastery schema that validates the raw patch config lives in
 * `config-schema.js`; everything here assumes plain JSON.
 */

export const DEFAULT_CONFIG = {
  storageDir: './papers',
  interests: [],
  dailyDigest: { enabled: false, count: 5, time: '08:30', timezone: 'Asia/Shanghai' },
  fetch: { batchSize: 20, maxPerRun: 100, requestIntervalMs: 3000 },
}

const VALID_SOURCES = new Set(['arxiv', 'openalex', 's2', 'crossref'])

/** Parse "HH:mm" into { hour, minute } or null. */
export function parseDailyTime(time) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? '').trim())
  if (!m) return null
  const hour = Number(m[1])
  const minute = Number(m[2])
  if (hour > 23 || minute > 59) return null
  return { hour, minute }
}

function cleanStringList(value) {
  if (!Array.isArray(value)) return []
  return value.map(v => String(v).trim()).filter(v => v !== '')
}

function normalizeInterest(raw, index) {
  const keywords = cleanStringList(raw?.keywords)
  const authors = cleanStringList(raw?.authors)
  const categories = cleanStringList(raw?.categories)
  // An interest with no selector at all would match nothing meaningful.
  if (keywords.length === 0 && authors.length === 0 && categories.length === 0) return null
  return {
    id: String(raw?.id ?? `interest-${index + 1}`),
    name: String(raw?.name ?? '').trim() || `Interest ${index + 1}`,
    enabled: raw?.enabled !== false,
    keywords,
    authors,
    categories,
    dateFrom: typeof raw?.dateFrom === 'string' && raw.dateFrom ? raw.dateFrom : undefined,
    dateTo: typeof raw?.dateTo === 'string' && raw.dateTo ? raw.dateTo : undefined,
    sources: cleanStringList(raw?.sources).filter(s => VALID_SOURCES.has(s)),
  }
}

function clampInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

/**
 * Validate/normalize raw config (from the patch layer or the settings UI).
 * @returns {{ config: object, warnings: string[] }}
 */
export function normalizeConfig(raw) {
  const value = raw ?? {}
  const warnings = []

  const storageDir = String(value.storageDir ?? DEFAULT_CONFIG.storageDir).trim() || DEFAULT_CONFIG.storageDir

  const interests = []
  if (Array.isArray(value.interests)) {
    value.interests.forEach((item, index) => {
      const interest = normalizeInterest(item, index)
      if (interest) interests.push(interest)
      else warnings.push(`interest #${index + 1} dropped: no keywords/authors/categories`)
    })
  }

  const digestRaw = value.dailyDigest ?? {}
  const time = parseDailyTime(digestRaw.time) ? digestRaw.time.trim().padStart(5, '0') : DEFAULT_CONFIG.dailyDigest.time
  const dailyDigest = {
    enabled: digestRaw.enabled === true,
    count: clampInt(digestRaw.count, DEFAULT_CONFIG.dailyDigest.count, 1, 50),
    time,
    timezone: String(digestRaw.timezone ?? DEFAULT_CONFIG.dailyDigest.timezone).trim() || DEFAULT_CONFIG.dailyDigest.timezone,
  }

  const fetchRaw = value.fetch ?? {}
  const fetch = {
    batchSize: clampInt(fetchRaw.batchSize, DEFAULT_CONFIG.fetch.batchSize, 1, 200),
    maxPerRun: clampInt(fetchRaw.maxPerRun, DEFAULT_CONFIG.fetch.maxPerRun, 1, 500),
    requestIntervalMs: clampInt(fetchRaw.requestIntervalMs, DEFAULT_CONFIG.fetch.requestIntervalMs, 0, 60000),
  }

  return { config: { storageDir, interests, dailyDigest, fetch }, warnings }
}
