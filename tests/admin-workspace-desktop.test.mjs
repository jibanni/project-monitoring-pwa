import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'

test('administration routes and account actions remain protected and available', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  for (const route of ['users', 'advisories', 'admin-security']) {
    assert.match(app, new RegExp(`path="${route}"\\s+element=\\{\\s*<RoleProtectedPage allowedRoles=\\{\\['Admin'\\]\\}>`))
  }
  const userPage = readFileSync(new URL('../src/pages/UserManagement.tsx', import.meta.url), 'utf8')
  const desktopRow = userPage.slice(userPage.indexOf('className="user-management-desktop-list"'), userPage.indexOf('className="user-management-table-wrap"'))
  for (const handler of ['updateUserRole(item, normalizeRole(event.target.value))', 'openRenameModal(item)', 'openPasswordModal(item)', 'updateApproval(item, false)', 'updateApproval(item, true)', 'to={`/users/${item.id}/access`}']) {
    assert.ok(desktopRow.includes(handler), handler)
  }
  assert.ok(desktopRow.includes('disabled={isCurrentUser || actionLoading === `revoke-${item.id}`}'))
  assert.ok(desktopRow.includes('disabled={isCurrentUser || actionLoading === `role-${item.id}`}'))
  const advisory = readFileSync(new URL('../src/pages/Advisories.tsx', import.meta.url), 'utf8')
  for (const action of ['void save()', 'startEdit(item)', 'void toggleActive(item)', 'void remove(item)', 'window.confirm(\'Permanently delete this advisory?\')']) {
    assert.ok(advisory.includes(action), action)
  }
  const css = readFileSync(new URL('../src/styles/adminWorkspaceDesktop.css', import.meta.url), 'utf8')
  assert.match(css, /^\/\*[\s\S]*?\*\/\s*@media \(min-width: 1024px\) \{/)
  assert.match(css, /@container user-register \(max-width: 890px\)/)
})

test('desktop and mobile administration workspaces render their respective controls', async () => {
  // Mock only the data/auth boundary: server rendering must not query or
  // mutate production data. The real page components render unchanged.
  const server = await createServer({
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
    plugins: [{
      name: 'admin-test-data-boundary',
      enforce: 'pre',
      resolveId(id) {
        if (id.endsWith('/context/AuthContext')) return '\0admin-test-auth'
        if (id.endsWith('/lib/supabase')) return '\0admin-test-supabase'
      },
      load(id) {
        if (id === '\0admin-test-auth') return 'export const useAuth = () => ({ user: { id: "test-admin" }, isAdmin: true, refreshProfile: () => {} })'
        if (id === '\0admin-test-supabase') return 'export const supabase = {}'
      },
    }],
  })
  try {
    const { default: Users } = await server.ssrLoadModule('/src/pages/UserManagement.tsx')
    const { default: Advisories } = await server.ssrLoadModule('/src/pages/Advisories.tsx')
    const render = page => renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(page)))
    globalThis.window = { matchMedia: () => ({ matches: true }), localStorage: { getItem: () => null } }
    const desktopUsers = render(Users)
    assert.ok(desktopUsers.includes('admin-user-counts'))
    assert.ok(desktopUsers.includes('admin-user-toolbar'))
    assert.ok(desktopUsers.includes('Authenticator setup'))
    assert.ok(desktopUsers.includes('Search users'))
    assert.ok(desktopUsers.includes('RO engineers'))
    assert.ok(!desktopUsers.includes('user-management-refresh-fab'))
    const desktopAdvisories = render(Advisories)
    assert.ok(desktopAdvisories.includes('admin-advisory-status-tabs'))
    assert.ok(desktopAdvisories.includes('Announcement workspace'))
    assert.ok(desktopAdvisories.includes('Post advisory'))
    assert.ok(desktopAdvisories.includes('Posted advisories'))
    assert.ok(desktopAdvisories.includes('Start date/time'))
    assert.ok(desktopAdvisories.includes('End date/time'))
    assert.ok(desktopAdvisories.includes('Destination link (optional)'))
    globalThis.window.matchMedia = () => ({ matches: false })
    const mobileUsers = render(Users)
    assert.ok(mobileUsers.includes('user-management-summary-grid'))
    assert.ok(mobileUsers.includes('user-management-filter-card'))
    assert.ok(mobileUsers.includes('user-management-refresh-fab'))
    assert.ok(!mobileUsers.includes('admin-user-toolbar'))
    const mobileAdvisories = render(Advisories)
    assert.ok(mobileAdvisories.includes('advisories-intro'))
    assert.ok(!mobileAdvisories.includes('admin-advisory-status-tabs'))
    assert.ok(mobileAdvisories.includes('Post advisory'))
  } finally {
    delete globalThis.window
    await server.close()
  }
})
