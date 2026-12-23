/**
 * arXiv source adapter: query construction, Atom feed parsing, search().
 * No dsh imports — fetch is injectable for tests.
 */

const ENDPOINT = 'https://export.arxiv.org/api/query'
const MAX_PAGE = 100

/** Build the raw (unencoded) arXiv `search_query` for one interest. */
export function buildArxivQuery(interest) {
  const parts = []
  for (const kw of interest.keywords ?? []) parts.push(`all:"${kw}"`)
  for (const author of interest.authors ?? []) parts.push(`au:"${author}"`)
  // Categories mix source-specific id shapes; keep only arXiv-style ones and
  // drop OpenAlex topic ids (T12345 / openalex.org URLs) that would break or
  // silently empty the query.
  for (const cat of (interest.categories ?? []).filter(isArxivCategory)) parts.push(`cat:${cat}`)
  if (interest.dateFrom || interest.dateTo) {
    const from = (interest.dateFrom ?? '1900-01-01').replaceAll('-', '')
    const to = (interest.dateTo ?? '2100-12-31').replaceAll('-', '')
    // '+TO+' is the arXiv-documented raw range form; the adapter encodes it
    // (%2B) so it survives as a literal plus after URL decoding.
    parts.push(`submittedDate:[${from}0000+TO+${to}2359]`)
  }
  return parts.length > 0 ? parts.join(' AND ') : 'all:*'
}

/** OpenAlex topic ids (T12345, or openalex.org URLs) are not arXiv categories. */
export function isArxivCategory(category) {
  const c = String(category).trim()
  return c !== '' && !/^T\d+$/.test(c) && !/openalex\.org/i.test(c)
}

/* ------------------------------------------------------------------ */
/* Minimal XML parser: enough for arXiv Atom feeds.                    */
/* ------------------------------------------------------------------ */

function decodeEntities(text) {
  return text
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"').replaceAll('&apos;', "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replaceAll('&amp;', '&')
}

function localName(tag) {
  const name = tag.replace(/^<\/?|\/?>$/g, '').trim().split(/\s+/)[0]
  return name.includes(':') ? name.split(':').pop() : name
}

function parseAttrs(tag) {
  const attrs = {}
  const re = /([\w:]+)\s*=\s*"([^"]*)"/g
  let m
  while ((m = re.exec(tag)) !== null) attrs[m[1]] = m[2]
  return attrs
}

/** Parse an XML document into a tree of { name, attrs, children, text }. */
export function parseXml(xml) {
  const root = { name: '#root', attrs: {}, children: [], text: '' }
  const stack = [root]
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<[^>]+>/g
  let m
  let lastIndex = 0
  while ((m = re.exec(xml)) !== null) {
    const parent = stack[stack.length - 1]
    const textBetween = xml.slice(lastIndex, m.index)
    if (textBetween) parent.text += decodeEntities(textBetween)
    lastIndex = re.lastIndex

    const token = m[0]
    if (token.startsWith('<![CDATA[')) {
      parent.text += m[1]
    } else if (token.startsWith('<!--') || token.startsWith('<?')) {
      // ignore
    } else if (token.startsWith('</')) {
      if (stack.length > 1) stack.pop()
    } else if (token.endsWith('/>')) {
      parent.children.push({ name: localName(token), attrs: parseAttrs(token), children: [], text: '' })
    } else {
      const node = { name: localName(token), attrs: parseAttrs(token), children: [], text: '' }
      parent.children.push(node)
      stack.push(node)
    }
  }
  const trailing = xml.slice(lastIndex)
  if (trailing) stack[stack.length - 1].text += decodeEntities(trailing)
  return root
}

function child(node, name) {
  return node.children.find(c => c.name === name)
}
function children(node, name) {
  return node.children.filter(c => c.name === name)
}
function textOf(node) {
  return node ? node.text.replace(/\s+/g, ' ').trim() : ''
}

/** Normalize one arXiv <entry> into the shared Paper shape. */
function normalizeEntry(entry) {
  const idUrl = textOf(child(entry, 'id'))
  const externalId = (idUrl.split('/abs/')[1] ?? idUrl).replace(/v\d+$/, '')
  const links = children(entry, 'link')
  const absLink = links.find(l => l.attrs.rel === 'alternate') ?? links[0]
  const pdfLink = links.find(l => l.attrs.type === 'application/pdf' || (l.attrs.rel === 'related' && l.attrs.href?.includes('/pdf/')))
  const categories = children(entry, 'category').map(c => c.attrs.term).filter(Boolean)
  const authors = children(entry, 'author').map(a => textOf(child(a, 'name'))).filter(Boolean)
  const doi = textOf(child(entry, 'doi')) || undefined
  return {
    id: `arxiv:${externalId}`,
    source: 'arxiv',
    externalId,
    title: textOf(child(entry, 'title')),
    authors,
    authorIds: [],
    abstract: textOf(child(entry, 'summary')),
    publishedAt: textOf(child(entry, 'published')),
    url: absLink?.attrs.href ?? idUrl,
    pdfUrl: pdfLink?.attrs.href,
    doi,
    categories,
    fetchedAt: new Date().toISOString(),
  }
}

/** Parse an arXiv Atom feed body into Papers. */
export function parseAtom(xml) {
  const doc = parseXml(xml)
  const feed = doc.children.find(c => c.name === 'feed') ?? doc
  return children(feed, 'entry').map(normalizeEntry)
}

/**
 * URL-encode an arXiv query the way export.arxiv.org accepts it: spaces and
 * AND become '+', quotes become %22, while range brackets and the +TO+
 * operator stay raw (full encodeURIComponent makes arXiv return HTTP 500).
 * Non-ASCII characters are percent-encoded per component.
 */
export function encodeArxivQuery(query) {
  return query
    .replaceAll(' AND ', '+AND+')
    .replaceAll('"', '%22')
    .replaceAll(' ', '+')
    .replace(/[^\x21-\x7E]/g, (ch) => encodeURIComponent(ch))
}

/** Create the arXiv adapter. `fetchImpl` is injectable for tests. */
export function createArxivAdapter({ fetchImpl, requestIntervalMs = 3000 } = {}) {
  const fetchFn = fetchImpl ?? ((...args) => fetch(...args))
  return {
    key: 'arxiv',
    async search(interest) {
      const maxResults = Math.min(Number(interest.maxResults ?? 20) || 20, MAX_PAGE)
      const query = encodeArxivQuery(buildArxivQuery(interest))
      const url = `${ENDPOINT}?search_query=${query}&start=0&max_results=${maxResults}&sortBy=submittedDate&sortOrder=descending`
      const res = await fetchFn(url)
      if (!res.ok) throw new Error(`arXiv HTTP ${res.status}`)
      const body = await res.text()
      return { papers: parseAtom(body), requestIntervalMs }
    },
  }
}
