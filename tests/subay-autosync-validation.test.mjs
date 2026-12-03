import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateAutoSyncPair, isAutoSyncSpreadsheet, AUTOSYNC_MAX_FILE_BYTES } from '../src/services/subayAutoSyncValidation.ts'

const legacy = 'fy2024_below'
const rbme = 'fy2025_above'
function parsed(format, rows, { issues = [], records = undefined } = {}) {
  const sourceRows = rows.map(([code, region, year]) => {
    const values = Array(12).fill('')
    values[format === legacy ? 3 : 1] = region
    values[format === legacy ? 11 : 10] = String(year)
    return { projectCode: code, sourceFormat: format, sourceData: { formatId: format, values } }
  })
  return { detectedFormat: {id: format}, sourceRows, issues, records: records ?? sourceRows.map(() => ({ subayFormat: format })) }
}
function pair(a,b) { return [{ name: 'legacy.xlsx', parsed: a }, { name: 'rbme.xlsx', parsed: b }] }
const old = parsed(legacy, [['TEST-2024-1','REGION X - NORTHERN MINDANAO',2024]])
const recent = parsed(rbme, [['TEST-2025-1','Region 10',2025]])

test('accept complementary workbooks and retain totals without mutating source objects', () => {
  const input=pair(old,recent)
  const before=structuredClone(input)
  const result=validateAutoSyncPair(input)
  assert.equal(result.errors.length,0)
  assert.equal(result.totalSourceRows,2)
  assert.equal(result.totalEligibleRows,2)
  assert.deepEqual(input,before)
  assert.equal(validateAutoSyncPair(input.reverse()).errors.length,0)
})
test('block duplicate formats, wrong/unknown templates, and empty input', () => {
  assert.ok(validateAutoSyncPair(pair(old,old)).errors.length)
  assert.ok(validateAutoSyncPair(pair(old,parsed('sglgif_portal',[]))).errors.length)
  assert.ok(validateAutoSyncPair([]).errors.length)
  assert.ok(validateAutoSyncPair(pair(old,parsed(rbme,[]))).errors.length)
})
test('block cross-file duplicate codes, out-of-region data and wrong funding cohort', () => {
  const result=validateAutoSyncPair(pair(old,parsed(rbme,[['test-2024-1','Region XI',2024]])))
  assert.equal(result.files[1].duplicateCodes,1)
  assert.equal(result.files[1].outsideRegion,1)
  assert.equal(result.files[1].wrongFundingYear,1)
  assert.ok(result.errors.length>=3)
})
test('check genuine archived rows even when parser excludes individual records', () => {
  const rows=parsed(legacy,[['OLD-1','Region X',2013],['OLD-2','Region X',2024]],{records:[{subayFormat:legacy}]})
  const result=validateAutoSyncPair(pair(rows,recent))
  assert.equal(result.errors.length,0)
  assert.equal(result.totalSourceRows,3)
  assert.equal(result.totalEligibleRows,2)
  const invalid=parsed(legacy,[['OLD-1','',2013],['OLD-2','Region X',2024]],{records:[{subayFormat:legacy}]})
  assert.equal(validateAutoSyncPair(pair(invalid,recent)).files[0].outsideRegion,1)
})
test('block skipped sheets and mixed templates; keep ordinary parser notices in summary', () => {
  const withWarnings=parsed(rbme,[['RECENT-2','Northern Mindanao',2026]],{issues:[{message:'A warning'}]})
  assert.equal(validateAutoSyncPair(pair(old,withWarnings)).totalWarnings,1)
  const skipped=parsed(rbme,[['RECENT-2','Northern Mindanao',2026]],{issues:[{message:'Skipped sheet because format not recognized'}]})
  assert.ok(validateAutoSyncPair(pair(old,skipped)).errors.length)
  const mixed=structuredClone(recent)
  mixed.sourceRows[0].sourceFormat=legacy
  assert.ok(validateAutoSyncPair(pair(old,mixed)).errors.length)
})
test('file cap and spreadsheet extension guards', () => {
  assert.ok(isAutoSyncSpreadsheet({name:'x.XLSX',size:500}))
  assert.ok(isAutoSyncSpreadsheet({name:'x.xls',size:AUTOSYNC_MAX_FILE_BYTES}))
  assert.ok(!isAutoSyncSpreadsheet({name:'x.xlsx',size:AUTOSYNC_MAX_FILE_BYTES+1}))
  assert.ok(!isAutoSyncSpreadsheet({name:'x.xlsx',size:0}))
  assert.ok(!isAutoSyncSpreadsheet({name:'x.xlsx.exe',size:1}))
})
