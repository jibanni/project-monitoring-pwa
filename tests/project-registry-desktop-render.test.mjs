import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('desktop registry renders a paginated list and table with permitted actions', async () => {
  const server = await createServer({
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  try {
    const { default: Registry } = await server.ssrLoadModule('/src/components/DesktopProjectRegistry.tsx')
    const rows = Array.from({ length: 1278 }, (_, i) => ({
      id: String(i), title: 'Test project ' + i, updatedAt: null, fundingYear: 2026,
      physical: i === 0 ? null : 49, funding: 'FY 2026 · TEST', code: 'TEST-' + i, location: 'Region X',
      status: 'Ongoing', statusTone: 'ongoing', risk: i === 2 ? 'High' : 'None', riskTone: i === 2 ? 'high' : 'none',
      riskLabel: i === 1 ? 'Ahead' : null, riskDetail: i === 2 ? 'Latest SWA remark' : null,
      variance: i === 0 ? null : '+9%', varianceTone: 'ahead', canUpdate: i === 1,
    }))
    const noop = () => {}
    const props = {
      rows, total: rows.length, search: '', onSearch: noop, filtersOpen: false,
      onToggleFilters: noop, onClearFilters: noop, filterChips: [], filterSignature: '[]',
      filterFields: null, loading: false, refreshing: false, onRefresh: noop,
      onView: noop, onUpdate: noop,
    }
    const list = renderToStaticMarkup(React.createElement(Registry, props))
    assert.equal((list.match(/role="listitem"/g) || []).length, 50)
    assert.equal((list.match(/aria-label="Update Test project/g) || []).length, 1)
    assert.ok(list.includes('1–50 of 1,278 projects'))
    assert.ok(list.includes('Not recorded'))
    assert.ok(list.includes('>Ahead<'))
    assert.ok(list.includes('Latest SWA remark'))
    assert.ok(!list.includes('Add project'))
    assert.ok(!list.includes('>Import<'))
    assert.ok(list.includes('1,278</strong> projects'))
    assert.ok(list.includes('No filters applied'))
    assert.match(list, /class="pms-filter-collapse pms-filter-collapse--registry" data-open="false" inert="" aria-hidden="true"/)
    const filtered = renderToStaticMarkup(React.createElement(Registry, {
      ...props, rows: rows.slice(0, 2), filtersOpen: true,
      filterChips: [{key:'year:2026', label:'FY 2026', onRemove:noop}],
      filterFields: React.createElement('fieldset', {className:'registry-filter-group'}, React.createElement('legend', null, 'Funding')),
    }))
    assert.ok(filtered.includes('2</strong> of 1,278 projects'))
    assert.ok(filtered.includes('Refine projects'))
    assert.ok(filtered.includes('Remove filter FY 2026'))
    assert.ok(filtered.includes('aria-expanded="true"'))
    assert.match(filtered, /class="pms-filter-collapse pms-filter-collapse--registry" data-open="true" aria-hidden="false"/)
    assert.ok(filtered.includes('>Funding</legend>'))
    assert.ok(filtered.includes('> Clear all</button>'))
    assert.ok(!filtered.includes('No filters applied'))
    const pageKey = JSON.stringify(['[]', 'default', 25])
    globalThis.window = { localStorage: { getItem: () => JSON.stringify({ view: 'table', sort: 'default', pageSize: 25, pageKey, pageIndex: 1 }) } }
    const table = renderToStaticMarkup(React.createElement(Registry, { ...props, onImport: noop, onAdd: noop }))
    assert.ok(table.includes('<table class="registry-table"'))
    assert.equal((table.match(/<tbody><tr|<\/tr><tr/g) || []).length, 25)
    assert.ok(table.includes('Add project'))
    assert.ok(table.includes('>Import<'))
    assert.ok(table.includes('26–50 of 1,278 projects'))
    assert.ok(!table.includes('aria-label="Update Test project'))
  } finally {
    delete globalThis.window
    await server.close()
  }
})
