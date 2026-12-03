import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { canViewReportingProject, canEditRegistryCoordinates, filterReportingProjects, reportingScope, canUseActualDashboard, permittedDashboardSource } from '../src/utils/reportingAor.ts'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const auth = (role, fields = {}, assignments = {}) => ({profile:{role,approved:true,is_active:true,...fields},...assignments})
const records = [
  { id:'tubod', province:'Lanao del Norte', municipality:'Tubod' },
  { id:'balo', province:'Lanao del Norte', municipality:'Baloi' },
  { id:'iligan', province:'Lanao del Norte', municipality:'City of Iligan' },
  { id:'buk', province:'Bukidnon', municipality:'Valencia City' },
  { id:'lanaoTagoloan', province:'Lanao del Norte', municipality:'Tagoloan' },
  { id:'misorTagoloan', province:'Misamis Oriental', municipality:'Tagoloan' },
]
const ids = (a) => filterReportingProjects(records,a).map(row=>row.id)
test('PD province, MLGOO LGU, PEO province and HUC portfolios remain separate', () => {
  assert.deepEqual(ids(auth('PD',{province:'Lanao del Norte'})), ['tubod','balo','lanaoTagoloan'])
  assert.deepEqual(ids(auth('MLGOO',{province:'Lanao del Norte',municipality:'Tagoloan'})), ['lanaoTagoloan'])
  assert.deepEqual(ids(auth('PEO',{province:'Bukidnon'})), ['buk'])
  assert.deepEqual(ids(auth('CD',{huc:'Iligan City'})), ['iligan'])
})
test('field engineers use assigned LGUs; regional directors have regional access', () => {
  const engineer = auth('PO Engineer',{province:'Lanao del Norte'}, {poEngineerLguAssignments:[{province:'Lanao del Norte',municipality:'Tubod',is_active:true},{province:'Misamis Oriental',municipality:'Tagoloan',is_active:true},{province:'Bukidnon',municipality:'Valencia City',is_active:false}]})
  assert.deepEqual(ids(engineer), ['tubod','misorTagoloan'])
  assert.deepEqual(reportingScope(engineer).areas, ['Lanao del Norte','Misamis Oriental'])
  assert.deepEqual(reportingScope(engineer).lgus, ['Tubod','Tagoloan'])
  assert.equal(reportingScope(engineer).regional,false)
  assert.equal(reportingScope(auth('RD')).regional,true)
  assert.equal(ids(auth('RD')).length,records.length)
  assert.equal(reportingScope(auth('PD',{province:'Lanao del Norte'})).label,'Lanao del Norte')
  assert.equal(reportingScope(auth('MLGOO',{province:'Lanao del Norte',municipality:'Tubod'})).label,'Tubod')
})
test('RO assignments, viewer scope, empty or inactive accounts fail closed', () => {
  assert.deepEqual(ids(auth('RO Engineer',{province:'Bukidnon'},{roEngineerProvinceAssignments:[{province:'Lanao del Norte',is_active:true}]})),['tubod','balo','lanaoTagoloan'])
  assert.deepEqual(ids(auth('Viewer',{aor_level:'municipality',province:'Lanao del Norte',municipality:'Tubod'})),['tubod'])
  assert.deepEqual(ids(auth('PO Engineer',{province:'Lanao del Norte'})),[])
  assert.deepEqual(ids(auth('Admin',{is_active:false})),[])
  assert.equal(canViewReportingProject(records[0],null),false)
  assert.deepEqual(reportingScope(auth('PD')).areas,[])
})
test('coordinates: active engineers and PEOs in scope, plus admin, not PD/MLGOO', () => {
  assert.equal(canEditRegistryCoordinates(records[0],auth('Admin')),true)
  assert.equal(canEditRegistryCoordinates(records[0],auth('PEO',{province:'Lanao del Norte'})),true)
  assert.equal(canEditRegistryCoordinates(records[0],auth('PO Engineer',{province:'Lanao del Norte',municipality:'Tubod'})),true)
  assert.equal(canEditRegistryCoordinates(records[1],auth('PO Engineer',{province:'Lanao del Norte',municipality:'Tubod'})),false)
  assert.equal(canEditRegistryCoordinates(records[0],auth('PD',{province:'Lanao del Norte'})),false)
  assert.equal(canEditRegistryCoordinates(records[0],auth('MLGOO',{province:'Lanao del Norte',municipality:'Tubod'})),false)
  assert.equal(canEditRegistryCoordinates(records[2],auth('PEO',{province:'Lanao del Norte'})),false)
})
test('scoped dashboard uses visible pie and regional retains geographic bars', async () => {
  const server = await createServer({configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,ws:false,watch:null}})
  try {
    const {default:Chart} = await server.ssrLoadModule('/src/components/ProvinceStatusChart.tsx')
    const projects = [{area:'Lanao del Norte',status:'Completed'},{area:'Lanao del Norte',status:'Ongoing'}]
    const local = renderToStaticMarkup(React.createElement(Chart,{projects,scopeLabel:'Lanao del Norte'}))
    assert.match(local,/pms110-scope-pie/)
    assert.match(local,/50%/)
    assert.doesNotMatch(local,/pms110-province-row"/)
    assert.match(renderToStaticMarkup(React.createElement(Chart,{projects})),/pms110-province-row"/)
  } finally { await server.close() }
})
test('RPMES reads use server-controlled scope and shared settings; no client raw CSV fetch', () => {
  const source = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')
  const component = source('src/components/RpmesStatusComparison.tsx')
  const edge = source('supabase/functions/rpmes-shared/index.ts')
  const migration = source('supabase/migrations/20261203060441_pms10_shared_rpmes_links.sql')
  assert.match(component,/supabase\.functions\.invoke\('rpmes-shared'/)
  assert.doesNotMatch(component,/fetch\(rpmesCsvUrl/)
  assert.match(component,/auth\.isAdmin && <button[^>]+aria-label="Import RPMES Link"/)
  assert.match(component,/ignoreDuplicates: true/)
  assert.match(edge,/userClient\.auth\.getUser\(\)/)
  assert.match(edge,/!scope\.areas\.includes\(body\.area\)/)
  assert.match(edge,/\.filter\(row => canViewReportingProject\(row, auth\)\)/)
  assert.match(migration,/enable row level security/)
  assert.match(migration,/Admin inserts RPMES links/)
  assert.match(migration,/Only engineers, PEOs and administrators/)
})

test('executive and read-only roles cannot select Actual even with a saved Actual source', () => {
  for (const role of ['RD','ARD','PD','PDMU Chief','MLGOO','CD','CLGOO','Viewer','Provincial Director','Assistant Regional Director','Regional Director','unknown']) {
    assert.equal(canUseActualDashboard(auth(role)),false,role)
    assert.equal(permittedDashboardSource(auth(role),'onsite'),'official',role)
  }
  for (const role of ['Admin','RO Engineer','PO Engineer','PEO']) {
    assert.equal(canUseActualDashboard(auth(role)),true,role)
    assert.equal(permittedDashboardSource(auth(role),'onsite'),'onsite',role)
    assert.equal(permittedDashboardSource(auth(role),'official'),'official',role)
    assert.equal(canUseActualDashboard(auth(role,{is_active:false})),false,role)
  }
  assert.equal(permittedDashboardSource(null,'onsite'),'official')
  const dashboard = readFileSync(new URL('../src/pages/Dashboard.tsx',import.meta.url),'utf8')
  const layout = readFileSync(new URL('../src/components/Layout.tsx',import.meta.url),'utf8')
  const executive = readFileSync(new URL('../src/components/ExecutiveDashboard.tsx',import.meta.url),'utf8')
  assert.match(dashboard,/permittedDashboardSource\(executiveAuth, requestedSource\)/)
  assert.match(dashboard,/useOnsiteProjectSnapshots\(reportingMasterlist, showingActual\)/)
  assert.match(dashboard,/dataSource=\{activeSource\}/)
  assert.match(layout,/location.pathname === '\/dashboard' && allowsActual && \(/)
  assert.match(executive,/provinceOptions.length <= 1 \? \(\s*<h2 className="exec23-fixed-area-title">\{scope.label\}/)
})

test('RPMES assignment lookup uses the caller RLS instead of service role', () => {
  const edge = readFileSync(new URL('../supabase/functions/rpmes-shared/index.ts',import.meta.url),'utf8')
  for (const table of ['profiles','po_engineer_lgu_assignments','ro_engineer_province_assignments']) {
    assert.ok(edge.includes("userClient.from('"+table+"')"))
    assert.ok(!edge.includes("service.from('"+table+"')"))
  }
  assert.ok(edge.includes("service.from('pms10_rpmes_links')"))
  assert.match(edge,/userClient\.auth\.getUser\(\)/)
})
