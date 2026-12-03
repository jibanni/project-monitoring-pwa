import { getCanonicalRole, type AorAuthLike } from './aorAccess.ts'
import { isRegion10Huc, REGION10_PROVINCE_NAMES } from '../data/region10Directory.ts'
import type { ReportingScope } from './reportingAor.ts'

export type GeographicChartMode = 'province' | 'lgu' | 'pie'
type GeographicStatusProject = { area: string; lgu: string; status: string }

export function geographicChartMode(auth: AorAuthLike, scope: ReportingScope, areaFilter: string): GeographicChartMode {
  if (scope.regional) return 'province'
  const role = getCanonicalRole(auth.profile?.role)
  const provincial = ['PD', 'PO Engineer', 'PEO'].includes(role)
  if (provincial && scope.areas.some(area => REGION10_PROVINCE_NAMES.includes(area)) && !isRegion10Huc(areaFilter)) {
    return 'lgu'
  }
  return 'pie'
}

/** The caller passes only AOR-authorized projects matching the current filters. */
export function geographicChartProjects(projects: GeographicStatusProject[], mode: GeographicChartMode, scope: ReportingScope) {
  if (mode !== 'lgu') return projects.map(({ area, status }) => ({ area, status }))
  const provinces = scope.areas.filter(area => REGION10_PROVINCE_NAMES.includes(area))
  const allowed = new Set(provinces)
  return projects.flatMap(({ area, lgu, status }) => {
    // HUCs are independent reporting areas even when the incoming province
    // label refers to a parent province. Do not include either HUC as an LGU.
    if (!allowed.has(area) || isRegion10Huc(lgu)) return []
    const label = lgu.trim() || 'LGU not recorded'
    // Keep provincial implementer (PLGU) records visible rather than silently
    // dropping them from the provincial project total.
    return [{ area: provinces.length > 1 ? `${label} · ${area}` : label, status }]
  })
}
