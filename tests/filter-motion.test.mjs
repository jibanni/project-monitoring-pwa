import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('all desktop expandable filter panels share the height transition and keep mobile paths', () => {
  for (const [path, variant] of [
    ['src/components/DesktopAnalysisFilters.tsx', 'analysis'],
    ['src/components/DesktopProjectRegistry.tsx', 'registry'],
    ['src/pages/ProjectMap.tsx', 'map'],
    ['src/pages/Dashboard.tsx', 'drilldown'],
  ]) {
    const source = read(path)
    assert.match(source, new RegExp('<AnimatedFilterBody[\\s\\S]*?variant="' + variant + '"'))
  }
  const css = read('src/styles/filterMotion.css')
  assert.match(css, /@media \(min-width: 1024px\)/)
  assert.match(css, /grid-template-rows: 0fr/)
  assert.match(css, /grid-template-rows: 1fr/)
  assert.match(css, /prefers-reduced-motion: reduce/)
  assert.match(css, /\.pms-filter-collapse--map[\s\S]*?position: absolute/)
  assert.match(css, /has-animated-filters:is\(\.is-open, \.is-collapsed\)/)
  for (const path of ['MultiSelectFilter', 'SingleSelectFilter']) {
    const source = read('src/components/' + path + '.tsx')
    assert.match(source, /useContext\(FilterCollapseContext\)/)
    assert.match(source, /open && panelOpen && placement/)
  }
})

test('collapsed desktop bodies are inert, while mobile retains immediate hidden/unmounted behavior', async () => {
  const server = await createServer({configFile:false, appType:'custom', optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, ws:false, watch:null}})
  try {
    const {default: Body} = await server.ssrLoadModule('/src/components/AnimatedFilterBody.tsx')
    const props = {variant:'map', id:'fields', className:'existing-map-body', open:false}
    const child = React.createElement('button', null, 'Filter choice')
    const render = extra => renderToStaticMarkup(React.createElement(Body, {...props, ...extra}, child))
    assert.match(render({}), /data-open="false" inert="" aria-hidden="true"/)
    assert.match(render({open:true}), /data-open="true" aria-hidden="false"/)
    assert.match(render({desktop:false}), /^<div id="fields" class="existing-map-body" hidden="">/)
    assert.match(render({desktop:false, open:true}), /^<div id="fields" class="existing-map-body">/)
    assert.equal(render({desktop:false, mobileUnmount:true}), '')
    assert.match(render({desktop:false, mobileUnmount:true, open:true}), /^<div id="fields" class="existing-map-body">/)
  } finally {
    await server.close()
  }
})
