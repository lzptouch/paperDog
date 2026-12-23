/**
 * HTTP API for the settings UI (plugins.bundle.config page).
 *   GET  /paperdog/config  → { config, stats }
 *   POST /paperdog/config  → save interests/dailyDigest/storageDir
 *   POST /paperdog/fetch   → run one interest (or all) now
 *
 * The raw webServer registry does not inherit dsh Connection authentication,
 * so every request must pass a same-origin check (Fetch Metadata or
 * Origin/Referer vs Host) before it is served.
 */

const MAX_BODY = 256 * 1024

function sameOrigin(req) {
  const headers = req.headers ?? {}
  if (headers['sec-fetch-site'] === 'same-origin') return true
  const host = headers.host
  if (!host) return false
  for (const name of ['origin', 'referer']) {
    const value = headers[name]
    if (!value) continue
    try {
      if (new URL(value).host === host) return true
    } catch {
      return false
    }
  }
  // No Origin/Referer/SFM at all: only allow loopback Host values.
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

async function readBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_BODY) {
      const error = new Error('payload too large')
      error.status = 413
      throw error
    }
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function createApiRoute({ getConfig, saveConfig, runFetch }) {
  return {
    name: 'paperrec-api',
    kind: 'exact',
    path: '/paperdog/config',
    handler: async (req, res) => {
      if (!sameOrigin(req)) {
        send(res, 403, { error: 'forbidden: same-origin required' })
        return
      }
      try {
        if (req.method === 'GET') {
          send(res, 200, { config: getConfig() })
          return
        }
        if (req.method === 'POST') {
          const body = await readBody(req)
          const next = await saveConfig(body ?? {})
          send(res, 200, { config: next })
          return
        }
        send(res, 405, { error: 'method not allowed' })
      } catch (error) {
        send(res, error.status ?? 400, { error: String(error?.message ?? error) })
      }
    },
  }
}

export function createFetchRoute({ runFetch }) {
  return {
    name: 'paperrec-fetch',
    kind: 'exact',
    path: '/paperdog/fetch',
    handler: async (req, res) => {
      if (!sameOrigin(req)) {
        send(res, 403, { error: 'forbidden: same-origin required' })
        return
      }
      if (req.method !== 'POST') {
        send(res, 405, { error: 'method not allowed' })
        return
      }
      try {
        const body = await readBody(req)
        const result = await runFetch(body ?? {})
        send(res, 200, result)
      } catch (error) {
        send(res, error.status ?? 400, { error: String(error?.message ?? error) })
      }
    },
  }
}
