import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
test('desktop detail and update routes use the same single workspace gutter as the dashboard', () => {
  const details = read('src/styles/desktopProjectDetails.css')
  const update = read('src/styles/projectUpdateWorkspace.css')
  for (const css of [details, update]) {
    assert.match(css, /@media \(min-width: 1024px\)/)
    assert.match(css, /padding: 10px 16px 28px !important;/)
    assert.match(css, /@media \(min-width: 1440px\)[\s\S]*?padding: 12px 18px 30px !important;/)
  }
  assert.match(details, /\.app-project-details-route \.pdd-workspace\s*\{[\s\S]*?padding: 0 0 24px;/)
  assert.match(update, /\.pu-page\.is-pu-scrolled \{[\s\S]*?padding: 0 !important;/)
})

test('desktop update stepper uses the actual visible site or office steps and retains mobile labels', () => {
  const source = read('src/pages/ProjectUpdates.tsx')
  const css = read('src/styles/projectUpdateWorkspace.css')
  assert.match(source, /'--pu-step-count': visibleWizardSteps.length/)
  assert.match(source, /style=\{isDesktopViewport \?/)
  assert.match(source, /\(isCurrent \|\| isDesktopViewport\) &&/)
  assert.match(css, /grid-template-columns: repeat\(var\(--pu-step-count, 8\), minmax\(0, 1fr\)\)/)
  assert.match(css, /pu-quick-grid:has\(\.pu-action-gps\)/)
  assert.match(css, /pu-choice-card\[aria-checked="true"\]/)
  assert.match(css, /pu-flat-monitoring__value\[data-tone="neutral"\]/)
})

test('Dashboard and Reports filters reserve exact aligned control heights and complete borders', () => {
  const css = read('src/styles/desktopAnalysisFilters.css')
  assert.match(css, /--pms-filter-h: 40px;/)
  assert.match(css, /padding-bottom: 2px;/)
  assert.match(css, /grid-template-rows: 16px 40px !important;/)
  assert.match(css, /height: 61px !important;\s*min-height: 61px !important;\s*max-height: 61px !important;/)
  assert.match(css, /height: 40px !important;\s*min-height: 40px !important;\s*max-height: 40px !important;/)
  assert.match(css, /border: 1px solid #cbd8e6 !important;/)
})
