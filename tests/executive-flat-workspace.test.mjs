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

test('executive identity title matches the wordmark optical size and weight', () => {
  const css = read('src/styles/executiveDashboardFlatWorkspace.css')
  assert.match(css, /--exec-brand-size: clamp\(16px, 1\.25vw, 24px\)/)
  assert.match(css, /\.exec-brand-title \{[^}]*align-items: baseline;/)
  assert.match(css, /\.exec-brand-title \{[^}]*font-size: var\(--exec-brand-size\) !important;[^}]*font-weight: 850 !important;/)
  assert.match(css, /\.exec-brand-wordmark \{[^}]*height: calc\(var\(--exec-brand-size\) \* \.75\) !important;/)
  assert.match(css, /\.exec-brand-title-text \{[^}]*font-size: inherit !important;[^}]*font-weight: inherit !important;/)
})

test('NADAI review uses the same scoped data and date test as the coverage count', () => {
  const dashboard = read('src/components/ExecutiveDashboard.tsx')
  const explorer = read('src/components/ExecutivePortfolioExplorer.tsx')
  assert.match(dashboard, /hasNadaiDate: Boolean\(fundDownloadDate\(project\)\)/)
  assert.match(dashboard, /scopedProjects\.filter\(\(project\) => Boolean\(fundDownloadDate\(project\)\)\)/)
  assert.match(dashboard, /missingNadaiCount = scopedProjects\.length - nadaiProjects\.length/)
  assert.match(dashboard, /isDesktopExplorer && missingNadaiCount > 0/)
  assert.match(dashboard, /projects=\{explorerProjects\}/)
  assert.match(dashboard, /showMissingNadaiLink=\{isAllFundingYears\}/)
  assert.match(explorer, /if \(mode === 'missingNadai' && project\.hasNadaiDate\) return false/)
  assert.match(explorer, /A missing date does not prove that funds have not been downloaded/)
  assert.match(explorer, /Not recorded<\/td>/)
})

test('drawer scrim fades independently of its slide and preserves reduced motion', () => {
  const css = read('src/styles/executivePortfolioExplorer.css')
  const explorer = read('src/components/ExecutivePortfolioExplorer.tsx')
  assert.match(css, /\.exec-insights-overlay::before \{[^}]*backdrop-filter: blur\(5px\)[^}]*animation: execInsightsBackdropIn 420ms/)
  assert.match(css, /\.exec-insights-overlay\.is-closing::before \{\s*animation: execInsightsBackdropOut 340ms/)
  assert.match(css, /\.exec-insights-overlay\.is-closing \.exec-insights-drawer-shell \{\s*animation: execInsightsDrawerOut 340ms/)
  assert.match(explorer, /prefersReducedMotion \? 0 : 340/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^}]*\.exec-insights-overlay::before,[^}]*animation: none !important/)
})

test('project drawer isolates portal selection and keyboard input from dashboard area navigation', () => {
  const explorer = read('src/components/ExecutivePortfolioExplorer.tsx')
  const dashboard = read('src/components/ExecutiveDashboard.tsx')
  assert.match(explorer, /onPointerDown=\{\(event\) => \{[^}]*event\.stopPropagation\(\)/)
  assert.match(explorer, /onPointerUp=\{\(event\) => event\.stopPropagation\(\)\}/)
  assert.match(explorer, /onPointerCancel=\{\(event\) => event\.stopPropagation\(\)\}/)
  assert.match(explorer, /onKeyDown=\{\(event\) => \{\s*event\.stopPropagation\(\)\s*if \(event\.key === 'Escape'\) \{\s*event\.preventDefault\(\)\s*close\(\)/)
  assert.match(dashboard, /event\.currentTarget\.contains\(event\.target as Node\)\) handlePointerDown\(event\.clientX\)/)
  assert.match(dashboard, /event\.currentTarget\.contains\(event\.target as Node\)\) handlePointerUp\(event\.clientX\)/)
  assert.match(dashboard, /event\.currentTarget\.contains\(event\.target as Node\)\) handleKeyboard\(event\.key\)/)
  assert.match(explorer, /onChange=\{\(event\) => \{ setQuery\(event\.target\.value\); setVisible\(MAX_PROJECT_ROWS\) \}\}/)
})

test('desktop project drawer emphasizes orange codes and keeps project identities selectable', () => {
  const explorer = read('src/components/ExecutivePortfolioExplorer.tsx')
  const css = read('src/styles/executivePortfolioExplorer.css')
  assert.match(explorer, /<strong className="exec-insights-project-title">\{project.title\}<\/strong>/)
  assert.match(explorer, /<small className=\{project.code \? 'exec-insights-project-code'/)
  assert.match(css, /\.exec-insights-project-table \.exec-insights-project-code \{[^}]*color: #b45309;/)
  assert.match(css, /\.exec-insights-project-table \.exec-insights-project-identity,\s*\.exec-insights-project-table :is\(\.exec-insights-project-title, \.exec-insights-project-code\) \{[^}]*user-select: text;/)
  assert.match(explorer, /aria-live="polite"/)
})
