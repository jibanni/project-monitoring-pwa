import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('desktop Dashboard and Reports share a compact filter panel while retaining mobile wrappers', () => {
  for (const page of ['Dashboard', 'Reports']) {
    const source = readFileSync(new URL(`../src/pages/${page}.tsx`, import.meta.url), 'utf8')
    assert.match(source, /\{isDesktopViewport \? \(\s*<DesktopAnalysisFilters/)
    const mobileClass = page === 'Dashboard' ? 'dashboard-filter-panel' : 'reports-filter-card pm-unified-filter-panel'
    assert.ok(source.slice(source.indexOf('<DesktopAnalysisFilters')).includes(mobileClass))
    assert.match(source, /onClear=\{/)
  }
  const css = readFileSync(new URL('../src/styles/desktopAnalysisFilters.css', import.meta.url), 'utf8')
  assert.match(css, /@media \(min-width: 1024px\)/)
  assert.match(css, /background: #c45310 !important/)
  assert.match(css, /\.analysis-filter-fields\[hidden\] \{ display: none !important; \}/)
})

test('collapsed and expanded desktop filters render counts, search and removable active groups', async () => {
  const server = await createServer({
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  try {
    const { default: Panel } = await server.ssrLoadModule('/src/components/DesktopAnalysisFilters.tsx')
    const noop = () => {}
    const base = {
      title: 'Report filters', matched: 104, total: 1278, open: false,
      onToggle: noop, chips: [], onClear: noop,
      search: React.createElement('input', { type: 'search', 'aria-label': 'Search projects' }),
    }
    const filter = React.createElement('select', { 'aria-label': 'Funding Year' }, React.createElement('option', null, 'FY 2026'))
    const collapsed = renderToStaticMarkup(React.createElement(Panel, base, filter))
    assert.ok(collapsed.includes('104</strong> of 1,278 projects'))
    assert.ok(collapsed.includes('aria-expanded="false"'))
    assert.match(collapsed, /class="pms-filter-collapse pms-filter-collapse--analysis" data-open="false" inert="" aria-hidden="true"/)
    assert.ok(collapsed.includes('analysis-filter-search'))
    assert.ok(!collapsed.includes('Clear all'))
    const expanded = renderToStaticMarkup(React.createElement(Panel, {
      ...base, open: true, chips: [
        { key: 'province', label: 'Misamis Occidental', onRemove: noop },
        { key: 'years', label: 'FY: 2025, 2026', onRemove: noop },
      ],
    }, filter))
    assert.ok(expanded.includes('aria-expanded="true"'))
    assert.match(expanded, /class="pms-filter-collapse pms-filter-collapse--analysis" data-open="true" aria-hidden="false"/)
    assert.ok(expanded.includes('Remove filter Misamis Occidental'))
    assert.ok(expanded.includes('Remove filter FY: 2025, 2026'))
    assert.ok(expanded.includes('Clear all'))
    assert.ok(expanded.includes('>2 active filters<'))
    assert.ok(expanded.includes('analysis-filter-number">2<'))
  } finally {
    await server.close()
  }
})
