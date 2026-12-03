import assert from 'node:assert/strict'
import { test } from 'node:test'
import { identifyExportName, chooseLatestExportPair, compareOfficialPayload, changedOfficialPayload } from '../src/services/subaySmartImport.ts'

const file = (name, size = 1024, lastModified = 1000) => ({ name, size, lastModified })
const legacy = file('master_list_2026-12-03_091042.xlsx')
const recent = file('rbme_masterlist_2026_12_03_091143.xlsx')

test('identify the two actual export filename patterns and Windows duplicates', () => {
  assert.equal(identifyExportName(legacy.name).kind, 'legacy')
  assert.equal(identifyExportName(recent.name).kind, 'rbme')
  assert.equal(identifyExportName('rbme_masterlist_2026_12_03_091143 (1).XLSX').timestamp, identifyExportName(recent.name).timestamp)
  for (const name of ['project.xlsx','master_list_2026-02-30_091042.xlsx','rbme_masterlist_2026_12_03_251143.xlsx', legacy.name+'.crdownload']) {
    assert.equal(identifyExportName(name), null)
  }
})
test('latest complete pair is chosen by export time, ignoring unrelated files', () => {
  const duplicate = file('rbme_masterlist_2026_12_03_091143 (1).xlsx',1024,2000)
  const old = file('master_list_2026-12-02_091042.xlsx',1024,9000)
  const pair = chooseLatestExportPair([old, recent, file('other.xlsx'), legacy, duplicate])
  assert.deepEqual(pair.files, [legacy,duplicate])
  assert.notEqual(pair.key, chooseLatestExportPair([legacy,recent]).key)
})
test('do not pair mismatched sessions or zero-byte/incomplete exports', () => {
  assert.equal(chooseLatestExportPair([legacy]),null)
  assert.equal(chooseLatestExportPair([legacy, file(recent.name,0)]),null)
  assert.equal(chooseLatestExportPair([legacy,recent,file('master_list_2026-12-04_091042.xlsx')]),null)
  assert.equal(chooseLatestExportPair([legacy,file('rbme_masterlist_2026_12_03_100143.xlsx')]),null)
  assert.equal(chooseLatestExportPair([file('master_list_2026-12-03_235942.xlsx'),file('rbme_masterlist_2026_12_04_000143.xlsx')]),null)
})
test('only changed official fields are written; actual and timestamp excluded from comparison', () => {
  const existing = { status:'Ongoing', budget:'100.00', disbursement_amount:null, physical_accomplishment:50, actual_progress:77, updated_at:'old' }
  const payload = { status:'Completed', budget:100, disbursement_amount:0, physical_accomplishment:100, updated_at:'new' }
  const original = structuredClone(existing)
  const changes = compareOfficialPayload(existing,payload)
  assert.deepEqual(changedOfficialPayload(changes,'new'), { status:'Completed', disbursement_amount:0, physical_accomplishment:100, updated_at:'new' })
  assert.deepEqual(existing,original)
})
test('skip unchanged numeric-equivalent values; reject missing field rather than assume null', () => {
  assert.deepEqual(compareOfficialPayload({budget:'10.0',description:null,updated_at:'old'}, {budget:10,description:null,updated_at:'new'}),[])
  assert.throws(() => compareOfficialPayload({}, {description:null}),/Missing official comparison field/)
  assert.equal(compareOfficialPayload({budget:''},{budget:0}).length,1)
  assert.equal(compareOfficialPayload({description:'10'},{description:10}).length,1)
})
