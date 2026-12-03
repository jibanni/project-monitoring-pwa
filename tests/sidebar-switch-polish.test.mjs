import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const layout = read('src/components/Layout.tsx')
const sidebar = read('src/styles/sidebarInstitutionalRefresh.css')
const switches = read('src/styles/dashboardDataSourceSwitch.css')

test('desktop switch captions correspond to their own authorized controls', () => {
  assert.match(layout, /location.pathname === '\/dashboard' && allowsActual && \([\s\S]*?S - SubayBAYAN[\s\S]*?A - Actual[\s\S]*?<\/nav>/)
  assert.match(layout, /<nav className="pms10-floating-view-switch__track"[\s\S]*?E - Executive[\s\S]*?D - Dashboard[\s\S]*?<\/nav>/)
  assert.match(switches, /pms10-floating-switch-caption\s*\{\s*position: absolute;\s*top: calc\(100% \+ 4px\)/)
})

test('wordmark uses native compact dimensions and unscaled filled vector paths', () => {
  const logo = read('src/assets/pms10-geospatial-wordmark.svg')
  assert.match(logo, /viewBox="0 0 78 18" width="78" height="18"/)
  assert.doesNotMatch(logo, /\bstroke(?:-|=)|\btransform=/)
  assert.match(sidebar, /\.app-sidebar-wordmark\s*\{[\s\S]*?width: 78px !important;[\s\S]*?height: 18px !important;/)
})

test('one measured desktop highlight travels between rows with reduced motion support', () => {
  assert.equal((layout.match(/className="app-sidebar-sliding-highlight"/g) || []).length, 1)
  assert.match(layout, /link\.top - container\.top - nav\.clientTop \+ nav\.scrollTop/)
  assert.match(layout, /\[activeDesktopKey, isDesktopViewport, desktopSidebarCollapsed, visibleNavItems\]/)
  assert.match(sidebar, /transition: transform 520ms cubic-bezier/)
  assert.match(sidebar, /prefers-reduced-motion: reduce\)[\s\S]*?\.app-sidebar-nav\[data-highlight-ready='true'\] > \.app-sidebar-sliding-highlight\s*\{\s*transition: none !important/)
})
