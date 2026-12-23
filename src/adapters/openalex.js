/**
 * OpenAlex source adapter: filter/search params, work normalization, search().
 * No dsh imports — fetch is injectable for tests.
 */

const ENDPOINT = 'https://api.openalex.org/works'
const DEFAULT_PER_PAGE = 50

/** Extract an OpenAlex topic id (T12345) from "T12345" or an openalex.org URL; null otherwise. */
export function openAlexTopicId(category) {
  const m = /(?:openalex\.org\/)?(T\d+)$/i.exec(String(category).trim())
  return m ? m[1] : null
}

/** Build URLSearchParams-compatible object for one interest query. */
export function buildOpenAlexParams(interest, mailto, perPage = DEFAULT_PER_PAGE) {
  const params = {}
  const filter = []
  if (interest.dateFrom || interest.dateTo) {
    filter.push(`publication_date:${interest.dateFrom ?? '1900-01-01'}|${interest.dateTo ?? '2100-12-31'}`)
  }
  for (const author of interest.authors ?? []) {
    filter.push(`authorships.author.id:${author}`)
  }
  // arXiv category names (cs.LG) are not valid OpenAlex topic ids — filter
  // them out instead of letting the API reject the whole request with 400.
  for (const topic of interest.categories ?? []) {
    const id = openAlexTopicId(topic)
    if (id) filter.push(`topics.id:${id}`)
  }
  if (filter.length > 0) params.filter = filter.join(',')
  const search = (interest.keywords ?? []).join(' ').trim()
  if (search) params.search = search
  if (interest.cursor) params.cursor = interest.cursor
  params.per_page = String(perPage)
  if (mailto) params.mailto = mailto
  return params
}

/** Normalize one OpenAlex work into the shared Paper shape. */
export function normalizeWork(work) {
  const externalId = String(work.id ?? '').split('/').pop() ?? ''
  const doi = typeof work.doi === 'string' ? work.doi.replace(/^https?:\/\/doi\.org\//, '') : undefined
  const pdfUrl = work.primary_location?.pdf_url ?? work.open_access?.oa_url ?? undefined
  return {
    id: `openalex:${externalId}`,
    source: 'openalex',
    externalId,
    title: String(work.title ?? ''),
    authors: (work.authorships ?? []).map(a => a?.author?.display_name).filter(Boolean),
    authorIds: (work.authorships ?? []).map(a => a?.author?.id).filter(Boolean).map(u => String(u).split('/').pop()),
    abstract: undefined, // OpenAlex abstract_inverted_index left for a later milestone
    publishedAt: String(work.publication_date ?? ''),
    url: work.doi ?? work.id ?? `https://openalex.org/${externalId}`,
    pdfUrl,
    doi,
    categories: (work.topics ?? []).map(t => t?.display_name).filter(Boolean),
    fetchedAt: new Date().toISOString(),
  }
}

/** Create the OpenAlex adapter. `fetchImpl` is injectable for tests. */
export function createOpenAlexAdapter({ fetchImpl, mailto, perPage = DEFAULT_PER_PAGE } = {}) {
  const fetchFn = fetchImpl ?? ((...args) => fetch(...args))
  return {
    key: 'openalex',
    async search(interest) {
      const params = buildOpenAlexParams({ ...interest, maxResults: undefined }, mailto, Math.min(Number(interest.maxResults) || perPage, 200))
      const url = `${ENDPOINT}?${new URLSearchParams(params).toString()}`
      const res = await fetchFn(url)
      if (!res.ok) throw new Error(`OpenAlex HTTP ${res.status}`)
      const body = await res.json()
      return {
        papers: (body.results ?? []).map(normalizeWork),
        nextCursor: body.meta?.next_cursor ?? undefined,
      }
    },
  }
}
