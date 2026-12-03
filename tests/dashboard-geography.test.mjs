import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { geographicChartMode, geographicChartProjects } from '../src/utils/dashboardGeography.ts'
import { filterReportingProjects, reportingScope } from '../src/utils/reportingAor.ts'
import { getCanonicalProjectLgu, getCanonicalProjectProvinceOrHuc } from '../src/data/region10Directory.ts'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const auth = (role, fields={}, assignments={}) => ({profile:{role,approved:true,is_active:true,...fields},...assignments})
const projects = [
  {province:'Lanao del Norte', municipality:'Tubod', status:'Completed'},
  {province:'Lanao del Norte', municipality:'Tubod', status:'Ongoing'},
  {province:'Lanao del Norte', municipality:'Baloi', status:'Not Yet Started'},
  {province:'Lanao del Norte', municipality:'PLGU Lanao del Norte', status:'Completed'},
  {province:'Lanao del Norte', municipality:'City of Iligan', status:'Completed'},
  {province:'Misamis Oriental', municipality:'Tagoloan', status:'Ongoing'},
  {province:'Misamis Oriental', municipality:'Gingoog City', status:'Completed'},
  {province:'Misamis Oriental', municipality:'Cagayan de Oro City', status:'Ongoing'},
]
function chartsFor(account, area='All') {
  const scope = reportingScope(account)
  const mode = geographicChartMode(account,scope,area)
  const authorized = filterReportingProjects(projects,account).filter(p => area === 'All' || getCanonicalProjectProvinceOrHuc(p.province,p.municipality) === area)
  return {scope,mode,rows:geographicChartProjects(authorized.map(p => ({area:getCanonicalProjectProvinceOrHuc(p.province,p.municipality),lgu:getCanonicalProjectLgu(p.province,p.municipality),status:p.status})),mode,scope,area)}
}

test('PD and PEO provincial charts compare authorized LGUs and preserve PLGU totals', () => {
  for (const role of ['PD','PEO']) {
    const out = chartsFor(auth(role,{province:'Lanao del Norte'}))
    assert.equal(out.mode,'lgu')
    assert.deepEqual(out.rows.map(x=>x.area),['Tubod','Tubod','Baloi','PLGU Lanao del Norte'])
  }
  const misOr = chartsFor(auth('PD',{province:'Misamis Oriental'}))
  assert.deepEqual(misOr.rows.map(x=>x.area),['Tagoloan','Gingoog City'])
})

test('provincial engineers see only their assigned LGUs, including component cities; HUCs keep pies', () => {
  const po = auth('PO Engineer',{}, {poEngineerLguAssignments:[
    {province:'Lanao del Norte',municipality:'Tubod',is_active:true},
    {province:'Misamis Oriental',municipality:'Gingoog City',is_active:true},
    {province:'Iligan City',municipality:'Iligan City',is_active:true},
  ]})
  const chart = chartsFor(po)
  assert.equal(chart.mode,'lgu')
  assert.deepEqual(chart.rows.map(x=>x.area),['Tubod · Lanao del Norte','Tubod · Lanao del Norte','Gingoog City · Misamis Oriental'])
  assert.equal(chartsFor(po,'Iligan City').mode,'pie')
  assert.equal(chartsFor(auth('PO Engineer',{province:'Iligan City',municipality:'Iligan City'})).mode,'pie')
  assert.equal(chartsFor(auth('CD',{huc:'Iligan City'})).mode,'pie')
  assert.equal(chartsFor(auth('MLGOO',{province:'Lanao del Norte',municipality:'Tubod'})).mode,'pie')
  assert.equal(chartsFor(auth('MLGOO',{province:'Lanao del Norte',municipality:'Tubod'}),'Lanao del Norte').mode,'pie')
  assert.equal(chartsFor(auth('Admin')).mode,'province')
  assert.equal(chartsFor(auth('RD')).mode,'province')
})

test('filtering a province drills regional accounts into municipal and component-city bars', () => {
  for (const role of ['Admin','RD','ARD','PDMU Chief']) {
    const unfiltered = chartsFor(auth(role))
    assert.equal(unfiltered.mode,'province')
    const filtered = chartsFor(auth(role),'Misamis Oriental')
    assert.equal(filtered.mode,'lgu')
    assert.deepEqual(filtered.rows.map(x=>x.area),['Tagoloan','Gingoog City'])
    assert.equal(chartsFor(auth(role),'Iligan City').mode,'pie')
    const ldn = chartsFor(auth(role),'Lanao del Norte')
    assert.deepEqual(ldn.rows.map(x=>x.area),['Tubod','Tubod','Baloi','PLGU Lanao del Norte'])
    assert.equal(ldn.rows.length,4)
  }
  const pd = auth('PD',{province:'Lanao del Norte'})
  assert.equal(chartsFor(pd,'Misamis Oriental').rows.length,0,'AOR filter protects provincial accounts')
  const po = auth('PO Engineer',{}, {poEngineerLguAssignments:[
    {province:'Lanao del Norte',municipality:'Tubod',is_active:true},
    {province:'Misamis Oriental',municipality:'Gingoog City',is_active:true},
  ]})
  assert.deepEqual(chartsFor(po,'Misamis Oriental').rows.map(x=>x.area),['Gingoog City'])
})

test('LGU chart renders clickable stacked bars, while HUC chart keeps the pie', async () => {
  const server = await createServer({configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,ws:false,watch:null}})
  try {
    const {default:Chart} = await server.ssrLoadModule('/src/components/ProvinceStatusChart.tsx')
    const pd = chartsFor(auth('PD',{province:'Lanao del Norte'}))
    const html = renderToStaticMarkup(React.createElement(Chart,{projects:pd.rows,groupByLgu:true}))
    assert.match(html,/pms110-lgus-chart/)
    assert.equal((html.match(/class="pms110-province-row"/g)||[]).length,3)
    assert.match(html,/Tubod: 2 projects/)
    assert.match(html,/Select an LGU/)
    assert.doesNotMatch(html,/Iligan City|Gingoog City|pms110-scope-pie/)
    const huc = chartsFor(auth('CD',{huc:'Iligan City'}))
    const pie = renderToStaticMarkup(React.createElement(Chart,{projects:huc.rows,scopeLabel:huc.scope.label}))
    assert.match(pie,/pms110-scope-pie/)
  } finally { await server.close() }
  const css = readFileSync(new URL('../src/styles/gisDesktopEnhancements.css',import.meta.url),'utf8')
  assert.match(css,/container-type:inline-size/)
  assert.match(css,/width:clamp\(210px,26cqi,282px\)/)
  const map = readFileSync(new URL('../src/pages/ProjectMap.tsx',import.meta.url),'utf8')
  assert.match(map,/pm-gis-desktop-project-popup" minWidth=\{185\} maxWidth=\{282\} maxHeight=\{275\}/)
  assert.match(map,/minWidth=\{220\}\s+maxWidth=\{260\}/)
})
