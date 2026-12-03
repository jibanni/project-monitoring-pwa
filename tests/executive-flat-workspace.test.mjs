import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('executive frame is full-bleed and only the active program highlight remains', () => {
  const css = read('src/styles/executiveDashboardFlatWorkspace.css')
  assert.match(css, /@media \(min-width: 1024px\)/)
  assert.match(css, /\.pms-dashboard-view-stage\.is-executive \.exec13-shell \{\s*padding: 0 !important;/)
  assert.match(css, /\.pms-dashboard-view-stage\.is-executive \.exec13-board \{[^}]*border: 0 !important;\s*border-radius: 0 !important;\s*box-shadow: none !important;/)
  assert.match(css, /\.pms-dashboard-view-stage\.is-executive \.exec191-program-switcher \{[^}]*border-radius: 0 !important;\s*background: transparent !important;/)
  assert.doesNotMatch(css, /\.exec191-program-indicator\s*\{/)
  assert.doesNotMatch(css, /\.exec13-(panel|summary-card)\s*\{/)
  assert.ok(css.split('\n').filter(line => line.trim().startsWith('html body')).every(line => line.includes('.pms-dashboard-view-stage.is-executive')))
})

test('new desktop header uses the exact PMS10 vector identity with contrasting light-theme colors', () => {
  const source = read('src/components/ExecutiveDashboard.tsx')
  const original = read('src/assets/pms10-geospatial-wordmark.svg')
  const variant = read('src/assets/pms10-geospatial-wordmark-on-light.svg')
  assert.equal(variant, original.replace('fill="#fff"', 'fill="#0b376c"').replace('fill="#f4b54b"', 'fill="#d39827"'))
  assert.match(source, /\{isDesktopExplorer \? \(\s*<strong className="exec-brand-title">\s*<img src=\{pms10ExecutiveWordmark\} width=\{78\} height=\{18\} alt="PMS10"/)
  assert.match(source, /<span className="exec-brand-title-text">Executive Dashboard<\/span>\s*<\/strong>\s*\) : <strong>Executive Dashboard<\/strong>\}/)
  assert.match(source, /\{isDesktopExplorer && <NetworkBackdrop variant="executive" \/>\}/)
})

test('executive typography de-emphasizes explanations and legends while preserving KPI hierarchy', () => {
  const css = read('src/styles/executiveDashboardFlatWorkspace.css')
  assert.match(css, /\.exec13-summary-card > strong \{\s*font-weight: 700 !important;/)
  assert.match(css, /\.exec13-summary-card > span \{\s*font-weight: 600 !important;/)
  assert.match(css, /\.exec13-summary-card > small \{\s*font-weight: 400 !important;/)
  assert.match(css, /\.exec25-status-legend-name,[^}]*font-weight: 500 !important;/)
  assert.match(css, /\.exec21-nadai-year-label strong\) \{\s*font-weight: 650 !important;/)
})
