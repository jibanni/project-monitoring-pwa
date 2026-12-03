import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

test('expired prevailing contracts override monthly/inspection tags, but completed projects clear risk', async () => {
  const server = await createServer({ configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false, watch: null } })
  try {
    const { getPmsRiskLevel } = await server.ssrLoadModule('/src/utils/projectStatus.ts')
    const { getContractExpirationInfo } = await server.ssrLoadModule('/src/utils/projectVariance.ts')
    const { getPmsHighRiskCauses, HIGH_RISK_CAUSE_META } = await server.ssrLoadModule('/src/utils/highRiskReasons.ts')
    assert.equal(HIGH_RISK_CAUSE_META.slippage.label, 'Negative Slippage (≥ 15%)')
    const { getExecutiveMonitoringAlerts } = await server.ssrLoadModule('/src/utils/executiveMonitoringAlerts.ts')
    const official = { id: 'official', subaybayan_project_code: 'SBDP-1', status: 'Ongoing', physical_accomplishment: 90, target_physical_accomplishment: 63, risk_level: 'None', subay_source_risk_details_raw: '1). High Risk 2). Ahead', subay_source_slippage_raw: '1). -20 2). 27', updated_at: '2026-12-03', contract_expiration_date: '2001-01-01' }
    const actual = { ...official, id: 'actual', pms10_progress_source: 'onsite', risk_level: 'Low', last_inspection_date: '2026-12-03' }
    for (const record of [official, actual, { ...official, subaybayan_project_code: null }]) {
      assert.equal(getPmsRiskLevel(record), 'High')
      assert.equal(getPmsHighRiskCauses(record)[0].key, 'expired')
      assert.equal(getPmsRiskLevel({ ...record, status: 'Completed' }), 'None')
      assert.equal(getPmsRiskLevel({ ...record, physical_accomplishment: 100 }), 'None')
      assert.equal(getPmsRiskLevel({ ...record, revised_contract_expiration_date: '2099-01-01' }) === 'High', false)
      assert.equal(getPmsRiskLevel({ ...record, revised_contract_expiration_date: 'invalid' }), 'High')
      assert.equal(getPmsRiskLevel({ ...record, contract_expiration_date: '2099-01-01', revised_contract_expiration_date: '2002-01-01' }), 'High')
    }
    assert.equal(getContractExpirationInfo({contract_expiration_date: '2026-12-03'}, '2026-12-03').isExpired, false)
    assert.equal(getContractExpirationInfo({contract_expiration_date: '2026-12-03'}, '2026-12-04').isExpired, true)
    assert.equal(getContractExpirationInfo({contract_expiration_date: '2026-12-01', revised_contract_expiration_date: '2026-02-31'}, '2026-12-03').officialExpirationDate, '2026-12-01')
    const now = Date.parse('2026-12-03T12:00:00Z')
    assert.deepEqual(getExecutiveMonitoringAlerts(official, 'official', now).map(a => a.key), ['expired'])
    assert.deepEqual(getExecutiveMonitoringAlerts(actual, 'onsite', now).map(a => a.key), ['expired'])
    assert.deepEqual(getExecutiveMonitoringAlerts({...official, status: 'Completed'}, 'official', now), [])
    const stale = {...official, id: 'stale', contract_expiration_date: '2099-01-01', updated_at: '2026-09-01'}
    assert.equal(getPmsRiskLevel(stale), 'None', 'old monthly flags stay historical')
    assert.deepEqual(getExecutiveMonitoringAlerts(stale, 'official', now).map(a => a.key), ['stale'])
    const critical = {...official, status:'Suspended', subay_source_risk_details_raw: '1). High Risk 2). High Risk'}
    assert.deepEqual(getExecutiveMonitoringAlerts(critical, 'official', now).map(a => a.key), ['expired', 'criticalStatus'])
    const other = {...official, contract_expiration_date: '2099-01-01', subay_source_risk_details_raw:'1). High Risk 2). High Risk', subay_source_slippage_raw:'1). -30 2). 0'}
    assert.deepEqual(getExecutiveMonitoringAlerts(other, 'official', now).map(a => a.key), ['other'])
    const actualNoSlippage = {...actual, contract_expiration_date:'2099-01-01', physical_accomplishment: 52, target_physical_accomplishment: 50, slippage: -25}
    assert.deepEqual(getExecutiveMonitoringAlerts(actualNoSlippage, 'onsite', now), [], 'imported slippage never leaks into Actual')
    const rows = [official, actual, stale, critical, other, actualNoSlippage]
    for (const row of rows.filter(r => getPmsRiskLevel(r) === 'High')) {
      assert.ok(getExecutiveMonitoringAlerts(row, row.pms10_progress_source === 'onsite' ? 'onsite' : 'official', now).length)
    }
  } finally { await server.close() }
})

test('executive network is desktop-only, behind the dashboard grid and non-interactive', () => {
  const source = readFileSync(new URL('../src/components/ExecutiveDashboard.tsx', import.meta.url), 'utf8')
  const css = readFileSync(new URL('../src/styles/networkBackdrop.css', import.meta.url), 'utf8')
  assert.match(source, /\{isDesktopExplorer && <NetworkBackdrop variant="executive" \/>\}/)
  assert.match(source, /matchMedia\('\(min-width: 1024px\)'\)/)
  assert.match(css, /\.exec13-shell \.exec13-canvas > \.pms-network-backdrop\.is-executive \{\s*z-index: -1;/)
  assert.match(css, /pointer-events: none;/)
})
