import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'vite'
import * as XLSX from 'xlsx'

function syntheticWorkbook(legacy, overrides = {}) {
  const header = Array(legacy ? 68 : 145).fill('')
  const data = Array(header.length).fill('')
  const columns = legacy
    ? {0:'PROGRAM',1:'PROJECT CODE',2:'PROJECT TITLE',3:'REGION',4:'PROVINCE',5:'CITY/MUNICIPALITY',7:'EXACT LOCATION',9:'PROJECT DESCRIPTION',11:'FUNDING YEAR',17:'STATUS',28:'TOTAL PROJECT COST',36:'CONTRACT DETAILS',67:'DATE OF NADAI'}
    : {0:'PROJECT OWNER',1:'REGION',2:'PROVINCE',3:'CITY/MUNICIPALITY',5:'PROJECT CODE',6:'PROJECT TITLE',7:'COMPONENT DETAILS',8:'PROGRAM',10:'FUNDING YEAR',18:'APPROVAL STATUS',19:'PHYSICAL STATUS',20:'HAS NADAI?',42:'TOTAL PROGRAM/PROJECT COST',86:'TARGET OWPA TO DATE',88:'LATEST OWPA TO DATE',90:'RISK LEVEL'}
  const values = legacy
    ? {0:'FALGU',1:'SYNTH-2024-001',2:'Synthetic Project A',3:'REGION X - NORTHERN MINDANAO',4:'Bukidnon',5:'Baungon',11:2024,17:'Ongoing',28:1000000}
    : {0:'LGU',1:'REGION X - NORTHERN MINDANAO',2:'Camiguin',3:'Mambajao',5:'SYNTH-2025-001',6:'Synthetic Project B',8:'FALGU',10:2025,18:'Vetted',19:'Ongoing',42:1000000}
  for (const [index, value] of Object.entries(columns)) header[index] = value
  for (const [index, value] of Object.entries({ ...values, ...overrides })) data[index] = value
  const rows = legacy ? [['Synthetic report'], header, data] : [...Array.from({length:8},(_,i)=>['Synthetic report '+i]), header, ['Subheader'], data]
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Synthetic')
  return new File([XLSX.write(book, {bookType:'xlsx',type:'buffer'})], legacy ? 'legacy.xlsx' : 'rbme.xlsx')
}

test('both generated Excel files use the actual PMS10 parser and pass the pilot pair checks', async () => {
  // Vite resolves the unchanged parser's existing extensionless TypeScript imports.
  const server = await createServer({configFile:false,server:{middlewareMode:true,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}})
  try {
    const { parseSubayMasterlistFile } = await server.ssrLoadModule('/src/services/subayImportService.ts')
    const { validateAutoSyncPair } = await server.ssrLoadModule('/src/services/subayAutoSyncValidation.ts')
    const files = [syntheticWorkbook(true), syntheticWorkbook(false)]
    const inputs = []
    for (const file of files) inputs.push({name:file.name,parsed:await parseSubayMasterlistFile(file)})
    const result = validateAutoSyncPair(inputs)
    assert.deepEqual(result.errors,[])
    assert.deepEqual(result.files.map(file=>file.format),['fy2024_below','fy2025_above'])
    assert.equal(result.totalSourceRows,2)
    assert.equal(result.totalEligibleRows,2)
  } finally { await server.close() }
})

test('RBME import classifies the latest monthly report, not older high risk flags', async () => {
  const server = await createServer({configFile:false,server:{middlewareMode:true,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}})
  try {
    const { parseSubayMasterlistFile } = await server.ssrLoadModule('/src/services/subayImportService.ts')
    const { getPmsRiskLevel } = await server.ssrLoadModule('/src/utils/projectStatus.ts')
    const { getLatestSubayMonthlyUpdate } = await server.ssrLoadModule('/src/utils/subayMonthlyUpdate.ts')
    const { getHighRiskSlippageEvidence, getPmsHighRiskCauses } = await server.ssrLoadModule('/src/utils/highRiskReasons.ts')
    const data = {
      74:'1). September (2026)\n2). October (2026)\n3). November (2026)',
      86:'1). 21.00\n2). 41.00\n3). 63.00',
      87:'1). 0.00\n2). 0.00\n3). 90.00',
      88:90,
      89:'1). \n2). \n3). 27.00',
      90:'1). High Risk\n2). High Risk\n3). Ahead',
      93:'1). No submitted SWA for this month.\n2). No submitted SWA for this month.\n3). ',
    }
    const parsed = await parseSubayMasterlistFile(syntheticWorkbook(false, data))
    assert.equal(parsed.records.length, 1)
    const row = parsed.records[0]
    assert.equal(row.riskLevel, 'None')
    assert.equal(row.physicalAccomplishment, 90)
    assert.equal(row.targetPhysicalAccomplishment, 63)
    assert.ok(row.sourceData.values[90].includes('High Risk'))
    const existing = {
      subaybayan_project_code: 'SYNTH-2025-001', status: 'Ongoing',
      physical_accomplishment: 90, target_physical_accomplishment: 63, risk_level: 'High',
      subay_source_risk_details_raw: '1). High Risk 2). High Risk 3). Ahead',
      subay_source_slippage_raw: '1). -21.00 2). -41.00 3). 27.00',
      subay_source_remarks_raw: '1). Old SWA remark 2). Older remark 3).',
    }
    assert.equal(getPmsRiskLevel(existing), 'None')
    assert.deepEqual(getLatestSubayMonthlyUpdate(existing), {index:3, risk:'Ahead', slippage:27, remarks:''})
    assert.deepEqual(getHighRiskSlippageEvidence(existing), [])
    const currentHigh = {...existing, risk_level:'None', subay_source_risk_details_raw:'1). No Risk 2). Ahead 3). High Risk', subay_source_slippage_raw:'1). -50 2). 10 3). -17', subay_source_remarks_raw:'1). Old note 2). 3). Latest reason'}
    assert.equal(getPmsRiskLevel(currentHigh), 'High')
    assert.deepEqual(getHighRiskSlippageEvidence(currentHigh), [{index:3,value:-17}])
    assert.equal(getPmsRiskLevel({...currentHigh, physical_accomplishment:100}), 'None')
    assert.equal(getPmsRiskLevel({...existing, pms10_progress_source:'onsite', risk_level:'Low'}), 'Low')
    const legacy = {...existing, subay_source_risk_details_raw:null, subay_source_slippage_raw:null, subay_source_remarks_raw:'1). legacy remark 2). another'}
    assert.equal(getPmsRiskLevel(legacy), 'High')
    const blank = await parseSubayMasterlistFile(syntheticWorkbook(false, {...data, 86:'1). 21.00 2). 41.00 3).', 90:'1). High Risk 2). High Risk 3).'}))
    assert.equal(blank.records[0].targetPhysicalAccomplishment, null)
    assert.equal(blank.records[0].riskLevel, 'None')
    const noLatestSlippage = {...currentHigh, subay_source_slippage_raw:'1). -50 2). -41 3).', slippage:-41, target_physical_accomplishment:100}
    assert.deepEqual(getHighRiskSlippageEvidence(noLatestSlippage), [])
    assert.equal(getPmsHighRiskCauses(noLatestSlippage)[0].detail, 'Latest reason')
  } finally { await server.close() }
})
