import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('all manual workspace logout controls open a confirmation instead of immediately signing out', () => {
  const source = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')
  const layout = source('src/components/Layout.tsx')
  const pending = source('src/pages/PendingApproval.tsx')
  const dialog = source('src/components/LogoutConfirmationDialog.tsx')
  assert.equal((layout.match(/onClick=\{handleLogout\}/g)||[]).length,3)
  assert.match(layout,/const handleLogout = \(\) => \{\s*if .*showModal\(\)/)
  assert.match(layout,/<LogoutConfirmationDialog dialogRef=\{logoutDialogRef\} onConfirm=\{confirmLogout\}/)
  assert.match(pending,/onClick=\{\(\) => logoutDialogRef.current\?\.showModal\(\)\}/)
  assert.match(dialog,/onClick=\{\(\) => dialogRef.current\?\.close\(\)\}>Cancel/)
  assert.match(dialog,/onClick=\{\(\) => void confirmLogout\(\)\}/)
  assert.match(dialog,/await onConfirm\(\)/)
  assert.match(dialog,/if \(busy.current\) return/)
})

test('logout dialog renders a closed accessible confirmation with clear cancel and log out actions', async () => {
  const server = await createServer({configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,ws:false,watch:null}})
  try {
    const {default:Dialog} = await server.ssrLoadModule('/src/components/LogoutConfirmationDialog.tsx')
    let called = 0
    const markup=renderToStaticMarkup(React.createElement(Dialog,{dialogRef:{current:null},onConfirm:async()=>{called++}}))
    assert.match(markup,/<dialog[^>]+role="alertdialog"/)
    assert.doesNotMatch(markup,/<dialog[^>]+\sopen=/)
    assert.match(markup,/Are you sure you want to log out\?/)
    assert.match(markup,/>Cancel<\/button>/)
    assert.match(markup,/>Log out<\/button>/)
    assert.equal(called,0)
  } finally { await server.close() }
})
