import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Smoke test: client.js must register the sidebar entry and the main page.
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

function loadClient() {
  const registered = []
  const window = {
    __ModuleLoader__: {
      load(def) {
        const React = {
          createElement: (...args) => args,
          useState: (v) => [v, () => {}],
          useEffect: () => {},
          useCallback: (fn) => fn,
        }
        const module = def.factory((name) => {
          if (name === 'react') return React
          throw new Error(`unexpected require: ${name}`)
        })
        const ctx = {
          slots: {
            inject: (slot, fn) => { const d = fn(); return d },
            register: (meta, component) => { registered.push({ meta, component }); return () => {} },
          },
        }
        module.apply(ctx)
        return { registered, module }
      },
    },
  }
  new Function('window', 'require', source)(window, () => { throw new Error('no top-level require') })
  return registered
}

test('client registers sidebar entry, main page and bundle config panel', () => {
  const registered = loadClient()
  const bySlot = (name) => registered.filter(r => r.meta.name === name)
  const sidebar = bySlot('sidebar.panellist')
  assert.equal(sidebar.length, 1)
  assert.equal(sidebar[0].meta.id, 'paperdog')
  assert.equal(typeof sidebar[0].meta.label, 'function')
  assert.equal(typeof sidebar[0].component, 'function')
  const main = bySlot('main')
  assert.equal(main.length, 1)
  assert.equal(main[0].meta.key, 'paperdog')
  const bundle = bySlot('plugins.bundle.config')
  assert.equal(bundle.length, 1)
  assert.equal(bundle[0].meta.key, 'paperdog')
})
