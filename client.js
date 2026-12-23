/**
 * paperDog settings panel — renders on the bundle's Plugins page
 * (`plugins.bundle.config`, keyed by the package name). Talks to the Host
 * half through the same-origin `/paperdog/*` HTTP API (see src/api.js).
 */
window.__ModuleLoader__.load({
  id: 'paperdog',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback } = React

    const splitCsv = (s) => String(s ?? '').split(/[,，]/).map(x => x.trim()).filter(Boolean)
    const joinCsv = (a) => (a ?? []).join(', ')

    const S = {
      panel: { display: 'flex', flexDirection: 'column', gap: 12, padding: '4px 0', color: 'var(--dsw-alias-label-primary)' },
      row: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
      card: { background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 },
      title: { fontSize: 13, fontWeight: 600 },
      muted: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
      input: { background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 6, padding: '4px 8px', fontSize: 12 },
      button: { background: 'var(--dsw-alias-brand-primary)', color: '#fff', border: 'none', borderRadius: 6, padding: '5px 12px', fontSize: 12, cursor: 'pointer' },
      buttonGhost: { background: 'transparent', color: 'var(--dsw-alias-label-primary)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 6, padding: '4px 10px', fontSize: 12, cursor: 'pointer' },
      danger: { color: 'var(--dsw-alias-state-error-primary)', background: 'none', border: 'none', cursor: 'pointer', fontSize: 12 },
      error: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 12 },
      ok: { color: 'var(--dsw-alias-state-success-primary)', fontSize: 12 },
      label: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', minWidth: 56 },
    }

    function Field({ label, children }) {
      return h('div', { style: S.row }, h('span', { style: S.label }, label), children)
    }

    function InterestCard({ draft, onChange, onRemove }) {
      const set = (patch) => onChange({ ...draft, ...patch })
      return h('div', { style: S.card },
        h('div', { style: S.row },
          h('input', {
            type: 'checkbox', checked: !!draft.enabled, 'aria-label': '启用画像',
            onChange: (e) => set({ enabled: e.target.checked }),
          }),
          h('input', { style: { ...S.input, flex: 1, minWidth: 140 }, value: draft.name, placeholder: '画像名称',
            onChange: (e) => set({ name: e.target.value }) }),
          h('button', { style: S.danger, onClick: onRemove }, '删除'),
        ),
        h(Field, { label: '关键词' }, h('input', { style: { ...S.input, flex: 1 }, value: draft.keywordsText, placeholder: '逗号分隔，如 graph, GNN',
          onChange: (e) => set({ keywordsText: e.target.value }) })),
        h(Field, { label: '作者' }, h('input', { style: { ...S.input, flex: 1 }, value: draft.authorsText, placeholder: '逗号分隔',
          onChange: (e) => set({ authorsText: e.target.value }) })),
        h(Field, { label: '领域' }, h('input', { style: { ...S.input, flex: 1 }, value: draft.categoriesText, placeholder: 'arXiv 分类 cs.CL 或 OpenAlex topic id',
          onChange: (e) => set({ categoriesText: e.target.value }) })),
        h(Field, { label: '时间' },
          h('input', { type: 'date', style: S.input, value: draft.dateFrom ?? '', onChange: (e) => set({ dateFrom: e.target.value }) }),
          h('span', { style: S.muted }, '至'),
          h('input', { type: 'date', style: S.input, value: draft.dateTo ?? '', onChange: (e) => set({ dateTo: e.target.value }) })),
        h(Field, { label: '论文源' },
          ['arxiv', 'openalex'].map(src =>
            h('label', { key: src, style: { ...S.muted, display: 'flex', gap: 4, alignItems: 'center' } },
              h('input', {
                type: 'checkbox', checked: (draft.sources ?? []).includes(src),
                onChange: (e) => set({
                  sources: e.target.checked
                    ? [...(draft.sources ?? []), src]
                    : (draft.sources ?? []).filter(s => s !== src),
                }),
              }), src))),
      )
    }

    function toDrafts(config) {
      return (config.interests ?? []).map(i => ({
        ...i,
        keywordsText: joinCsv(i.keywords),
        authorsText: joinCsv(i.authors),
        categoriesText: joinCsv(i.categories),
      }))
    }
    function fromDrafts(drafts) {
      return drafts.map(d => ({
        id: d.id, name: d.name, enabled: d.enabled !== false,
        keywords: splitCsv(d.keywordsText), authors: splitCsv(d.authorsText), categories: splitCsv(d.categoriesText),
        dateFrom: d.dateFrom ?? '', dateTo: d.dateTo ?? '', sources: d.sources ?? [],
      }))
    }

    function SettingsPanel() {
      const [state, setState] = useState({ loading: true })
      const [drafts, setDrafts] = useState([])
      const [digest, setDigest] = useState({ enabled: false, count: 5, time: '08:30', timezone: 'Asia/Shanghai' })
      const [storageDir, setStorageDir] = useState('./papers')
      const [notice, setNotice] = useState(null)

      const load = useCallback(async () => {
        setState({ loading: true })
        try {
          const res = await fetch('/paperdog/config')
          const body = await res.json()
          if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
          setDrafts(toDrafts(body.config))
          setDigest(body.config.dailyDigest)
          setStorageDir(body.config.storageDir)
          setState({ ready: true })
        } catch (error) {
          setState({ error: String(error?.message ?? error) })
        }
      }, [])
      useEffect(() => { load() }, [load])

      const save = async () => {
        setNotice({ kind: 'muted', text: '保存中…' })
        try {
          const res = await fetch('/paperdog/config', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ storageDir, interests: fromDrafts(drafts), dailyDigest: digest }),
          })
          const body = await res.json()
          if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
          setNotice({ kind: 'ok', text: '已保存。配置变更会触发插件重启，几秒后生效。' })
        } catch (error) {
          setNotice({ kind: 'error', text: `保存失败：${error?.message ?? error}` })
        }
      }

      const fetchNow = async () => {
        setNotice({ kind: 'muted', text: '正在拉取（论文源响应可能需要十几秒）…' })
        try {
          const res = await fetch('/paperdog/fetch', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
          })
          const body = await res.json()
          if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
          const errors = (body.sourceErrors ?? []).map(e => `源错误：${e}`).join('；')
          setNotice({ kind: 'ok', text: `拉取完成：新增 ${body.added ?? body.totalAdded ?? 0} 篇，去重 ${body.duplicates ?? 0} 篇。${errors}` })
        } catch (error) {
          setNotice({ kind: 'error', text: `拉取失败：${error?.message ?? error}` })
        }
      }

      if (state.loading) return h('div', { style: S.muted }, '加载 paperDog 配置…')
      if (state.error) return h('div', { style: S.error }, `无法连接 paperDog 插件：${state.error}`)

      return h('div', { style: S.panel },
        h('div', { style: S.row },
          h('span', { style: S.title }, '追踪画像'),
          h('button', { style: S.buttonGhost, onClick: () => setDrafts(ds => [...ds, {
            id: '', name: '', enabled: true, keywordsText: '', authorsText: '', categoriesText: '',
            dateFrom: '', dateTo: '', sources: ['arxiv', 'openalex'],
          }]) }, '新增画像'),
          h('span', { style: { flex: 1 } }),
          h('button', { style: S.buttonGhost, onClick: fetchNow }, '立即拉取'),
          h('button', { style: S.button, onClick: save }, '保存全部'),
        ),
        drafts.length === 0 ? h('div', { style: S.muted }, '暂无画像。点击“新增画像”创建：设置关键词、作者、领域、时间范围与论文源。') : null,
        drafts.map((d, i) => h(InterestCard, {
          key: i, draft: d,
          onChange: (next) => setDrafts(ds => ds.map((x, j) => (j === i ? next : x))),
          onRemove: () => setDrafts(ds => ds.filter((_, j) => j !== i)),
        })),
        h('div', { style: S.card },
          h('div', { style: S.title }, '每日论文速递'),
          h(Field, { label: '提醒' },
            h('input', {
              type: 'checkbox', role: 'switch', 'aria-checked': !!digest.enabled, checked: !!digest.enabled,
              onChange: (e) => setDigest({ ...digest, enabled: e.target.checked }),
            }),
            h('span', { style: S.muted }, `每天 ${digest.time} 推送前 ${digest.count} 篇新论文摘要`)),
          h(Field, { label: '篇数' },
            h('input', { type: 'number', min: 1, max: 50, style: { ...S.input, width: 64 }, value: digest.count,
              onChange: (e) => setDigest({ ...digest, count: Number(e.target.value) || 5 }) }),
            h('span', { style: S.muted }, '每日最多 50 篇')),
          h(Field, { label: '时间' },
            h('input', { type: 'time', style: S.input, value: digest.time,
              onChange: (e) => setDigest({ ...digest, time: e.target.value }) })),
        ),
        h(Field, { label: '存储目录' },
          h('input', { style: { ...S.input, flex: 1 }, value: storageDir,
            onChange: (e) => setStorageDir(e.target.value) })),
        notice ? h('div', { style: notice.kind === 'error' ? S.error : notice.kind === 'ok' ? S.ok : S.muted }, notice.text) : null,
      )
    }

    function BundleConfig(ownerProps) {
      if (ownerProps && ownerProps.view === 'summary') {
        return h('span', { style: S.muted }, '在左侧栏“论文追踪”入口管理画像与每日速递。')
      }
      return h(SettingsPanel)
    }

    /** Sidebar icon: receives { size, active } from the panel row owner. */
    function paperDogIcon({ size, active }) {
      const color = active ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-label-secondary)'
      const edge = size ?? 20
      return h('svg', {
        viewBox: '0 0 64 64', width: edge, height: edge, 'aria-hidden': true,
      },
        h('path', {
          d: 'M20 14h17l9 9v27a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z',
          fill: 'none', stroke: color, strokeWidth: 4, strokeLinejoin: 'round',
        }),
        h('path', { d: 'M37 14v9h9', fill: 'none', stroke: color, strokeWidth: 4, strokeLinejoin: 'round' }),
        h('path', {
          d: 'M23 32h14M23 40h14M23 48h9',
          stroke: color, strokeWidth: 4, strokeLinecap: 'round', fill: 'none',
        }))
    }

    /** Full page behind the sidebar entry: the whole paperDog console. */
    function paperDogPage() {
      return h('div', {
        style: { flex: 1, overflowY: 'auto', padding: 24, background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)' },
      },
        h('div', { style: { maxWidth: 780, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 12 } },
          h('div', { style: { fontSize: 18, fontWeight: 600 } }, '论文追踪 paperDog'),
          h('div', { style: S.muted }, '按追踪画像持续收录 arXiv / OpenAlex 新论文到本地论文库，并按设定每日推送速递。'),
          h(SettingsPanel)))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: 'paperdog',
        }, BundleConfig))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'paperdog',
          order: 40,
          label: () => '论文追踪',
        }, paperDogIcon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'paperdog',
        }, paperDogPage))
      },
    }
  },
})
