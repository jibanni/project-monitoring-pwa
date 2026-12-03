import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { analyzeCoordinates, chooseMapCoordinate } from '../src/utils/projectCoordinates.ts'

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
test('registry coordinate validation handles valid, missing, reversed and out-of-range GPS', () => {
  assert.deepEqual(analyzeCoordinates('8.454236', '124.631897').state, 'valid')
  assert.equal(analyzeCoordinates('124.631897', '8.454236').state, 'reversed')
  assert.equal(analyzeCoordinates('8.45', '').state, 'invalid')
  assert.equal(analyzeCoordinates('0','0').state, 'invalid')
  assert.equal(analyzeCoordinates('14.5','121.0').state, 'invalid')
  assert.equal(analyzeCoordinates('', '').state, 'blank')
})
test('corrected registry GPS wins only when explicitly preferred and valid', () => {
  const registry = {source:'project',timestamp:400}
  const field = {source:'update',timestamp:100}
  assert.equal(chooseMapCoordinate([registry,field],false,true),field)
  assert.equal(chooseMapCoordinate([registry,field],true,true),registry)
  assert.equal(chooseMapCoordinate([field],true,true),field)
  assert.equal(chooseMapCoordinate([registry,field],false,false),registry)
  assert.equal(chooseMapCoordinate([],true,true),undefined)
})
test('GIS starts unselected, does not restore marker selection, clears popup and cancels pending focus', () => {
  const page = source('src/pages/ProjectMap.tsx')
  assert.match(page, /\[selectedPopupProjectId, setSelectedPopupProjectId\] = useState\(''\)/)
  assert.doesNotMatch(page, /rememberedView\.selectedPopupProjectId/)
  assert.match(page, /function clearSelection\(\) \{\s*setSelectedPopupProjectId\(''\)\s*setMapFocusToken\(0\)/)
  assert.match(page, /if \(!selectedId\) map\.closePopup\(\)/)
  assert.match(page, /if \(!cancelled\) marker\.openPopup\(\)/)
  assert.match(page, /onClearSelection=\{clearSelection\}/)
})
test('linked-project editing is admin-only and project deletion checks the actual deleted row', () => {
  const edit = source('src/pages/EditProject.tsx')
  const details = source('src/pages/ProjectDetails.tsx')
  const migration = source('supabase/migrations/20261203060000_pms10_admin_project_management.sql')
  assert.match(edit, /sourceCheck\?\.subaybayan_project_code \|\| ''\)\.trim\(\) && !auth\.isAdmin/)
  assert.match(details, /\.from\('projects'\)\s*\.delete\(\)\s*\.eq\('id', id\)\s*\.select\('id'\)/)
  assert.match(details, /if \(error \|\| !deleted\)/)
  assert.ok(details.indexOf('await removeDeletedProjectPhotoFiles(photoPaths)') > details.indexOf("if (error || !deleted)"))
  assert.match(migration, /pms10_private\.active_account\(true\)/)
  assert.match(migration, /pms10_private\.allow_sensitive_admin_write\(\)/)
  assert.match(migration, /new\.latitude := old\.latitude/)
  assert.match(migration, /foreign key \(project_id\) references public\.projects\(id\) on delete cascade/)
})
