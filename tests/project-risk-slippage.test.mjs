import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'vite'

test('current target/actual gaps classify missing or contradictory exported slippage without reusing old months', async () => {
  const server = await createServer({ configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false, watch: null } })
  try {
    const { getCurrentRiskSlippageEvidence } = await server.ssrLoadModule('/src/utils/projectRiskSlippage.ts')
    const { getPmsRiskLevel } = await server.ssrLoadModule('/src/utils/projectStatus.ts')
    const { getPmsHighRiskCauses } = await server.ssrLoadModule('/src/utils/highRiskReasons.ts')
    const { getExecutiveMonitoringAlerts } = await server.ssrLoadModule('/src/utils/executiveMonitoringAlerts.ts')
    const official = {
      subaybayan_project_code: 'SYNTH', status: 'Ongoing', risk_level: 'High',
      subay_source_risk_details_raw: '1). High Risk', updated_at: '2026-12-03',
    }
    const cases = [
      {physical_accomplishment: '1', target_physical_accomplishment: '25', subay_source_slippage_raw: '1). 0.00', gap: -24},
      {physical_accomplishment: '0', target_physical_accomplishment: '20', subay_source_slippage_raw: '1).', gap: -20},
      {physical_accomplishment: '0', target_physical_accomplishment: '20', subay_source_slippage_raw: '1).', status:'Not Yet Started', gap: -20},
      {physical_accomplishment: '10', target_physical_accomplishment: '25', subay_source_slippage_raw: '1). -10.00', gap: -15},
    ]
    for (const {gap, ...row} of cases) {
      const project = {...official, ...row}
      assert.equal(getPmsRiskLevel(project), 'High')
      assert.equal(getPmsHighRiskCauses(project)[0].key, 'slippage')
      assert.match(getPmsHighRiskCauses(project)[0].detail, /actual \d+% − target \d+%/)
      assert.equal(getCurrentRiskSlippageEvidence(project).value, gap)
      assert.equal(getCurrentRiskSlippageEvidence(project).source, 'calculated')
      assert.equal(getPmsRiskLevel({...project, risk_level: 'None', subay_source_risk_details_raw: '1). No Risk'}), 'High')
      assert.equal(getExecutiveMonitoringAlerts(project, 'official', Date.parse('2026-12-03T12:00:00Z'))[0].key, 'slippage')
      assert.equal(getPmsRiskLevel({...project, status:'Completed'}), 'None')
    }
    const ahead = {...official, physical_accomplishment:90, target_physical_accomplishment:63, subay_source_slippage_raw:'1). -40 2).', subay_source_risk_details_raw:'1). High Risk 2). Ahead', slippage:-40}
    assert.equal(getPmsRiskLevel(ahead), 'None')
    assert.equal(getCurrentRiskSlippageEvidence(ahead).value, 27)
    const noPair = {...ahead, target_physical_accomplishment:null}
    assert.equal(getCurrentRiskSlippageEvidence(noPair), null)
    assert.equal(getPmsRiskLevel(noPair), 'None')
    const actual = {...ahead, pms10_progress_source:'onsite', risk_level:'None', physical_accomplishment:20, target_physical_accomplishment:35}
    assert.equal(getPmsRiskLevel(actual), 'High')
    assert.equal(getPmsHighRiskCauses(actual)[0].key, 'slippage')
    assert.equal(getPmsRiskLevel({...actual, target_physical_accomplishment:10}), 'None')
    assert.equal(getPmsRiskLevel({...actual, target_physical_accomplishment:null}), 'None')
    assert.equal(getPmsRiskLevel({...actual, physical_accomplishment:100}), 'None')
  } finally { await server.close() }
})
