import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'vite'
import * as XLSX from 'xlsx'

function syntheticWorkbook(legacy) {
  const header = Array(legacy ? 68 : 145).fill('')
  const data = Array(header.length).fill('')
  const columns = legacy
    ? {0:'PROGRAM',1:'PROJECT CODE',2:'PROJECT TITLE',3:'REGION',4:'PROVINCE',5:'CITY/MUNICIPALITY',7:'EXACT LOCATION',9:'PROJECT DESCRIPTION',11:'FUNDING YEAR',17:'STATUS',28:'TOTAL PROJECT COST',36:'CONTRACT DETAILS',67:'DATE OF NADAI'}
    : {0:'PROJECT OWNER',1:'REGION',2:'PROVINCE',3:'CITY/MUNICIPALITY',5:'PROJECT CODE',6:'PROJECT TITLE',7:'COMPONENT DETAILS',8:'PROGRAM',10:'FUNDING YEAR',18:'APPROVAL STATUS',19:'PHYSICAL STATUS',20:'HAS NADAI?',42:'TOTAL PROGRAM/PROJECT COST',86:'TARGET OWPA TO DATE',88:'LATEST OWPA TO DATE',90:'RISK LEVEL'}
  const values = legacy
    ? {0:'FALGU',1:'SYNTH-2024-001',2:'Synthetic Project A',3:'REGION X - NORTHERN MINDANAO',4:'Bukidnon',5:'Baungon',11:2024,17:'Ongoing',28:1000000}
    : {0:'LGU',1:'REGION X - NORTHERN MINDANAO',2:'Camiguin',3:'Mambajao',5:'SYNTH-2025-001',6:'Synthetic Project B',8:'FALGU',10:2025,18:'Vetted',19:'Ongoing',42:1000000}
  for (const [index, value] of Object.entries(columns)) header[index] = value
  for (const [index, value] of Object.entries(values)) data[index] = value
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
