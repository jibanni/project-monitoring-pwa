import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('GIS controls are in the desktop sidebar and remain above the map on mobile', () => {
  const page = readFileSync(new URL('../src/pages/ProjectMap.tsx', import.meta.url), 'utf8')
  const workspace = page.indexOf('<section className="pm-map-workspace">')
  const mapCard = page.indexOf('className="pm-map-card pm-map-main-card"', workspace)
  const sidePanel = page.indexOf('<aside className="pm-map-side-panel">', mapCard)
  const controlRegion = page.indexOf('<div className="pm-gis-side-controls">', sidePanel)
  const sidebar = page.indexOf('<GisDesktopSidebar', controlRegion)
  assert.ok(workspace > 0 && mapCard > workspace && sidePanel > mapCard && controlRegion > sidePanel && sidebar > controlRegion)
  assert.match(page.slice(sidePanel, sidebar), /\{isDesktopViewport && \(\s*<div className="pm-gis-side-controls">\s*\{mapFilterPanel\}\s*<GisDesktopToolbar/)
  assert.match(page.slice(0, workspace), /\{!isDesktopViewport && mapFilterPanel\}\s*$/)
  assert.equal((page.match(/<GisDesktopToolbar/g) || []).length, 1)
})

test('the compact desktop GIS toolbar retains all map options and route controls', async () => {
  const server = await createServer({
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  try {
    const { GisDesktopToolbar } = await server.ssrLoadModule('/src/components/GisDesktopInspector.tsx')
    const noop = () => {}
    const props = {
      mapLayer: 'satellite', onLayer: noop, gpsFilter: 'all', onGpsFilter: noop,
      showInspectionMarkers: false, onInspectionMarkers: noop,
      showClusters: true, onClusters: noop,
      routeOpen: false, routeCount: 2, onRouteToggle: noop,
    }
    const html = renderToStaticMarkup(React.createElement(GisDesktopToolbar, props))
    assert.ok(html.includes('Plan Route · 2'))
    assert.ok(html.includes('value="satellite" selected=""'))
    assert.ok(html.includes('value="all" selected=""'))
    for (const label of ['Satellite','Street','Topographic','All GPS records','Mapped projects','Missing / invalid','Needs GPS review','Inspection GPS available','Registry GPS available','Field GPS','Cluster']) {
      assert.ok(html.includes(label), label)
    }
    assert.equal((html.match(/type="checkbox"/g) || []).length, 2)
    assert.ok(!html.includes('pm-gis-tools-counts'))
    const routeOpen = renderToStaticMarkup(React.createElement(GisDesktopToolbar, {...props, routeOpen: true}))
    assert.ok(routeOpen.includes('Close Route'))
    assert.ok(routeOpen.includes('aria-pressed="true"'))
  } finally {
    await server.close()
  }
})
