import { getCanonicalRole, type AorAuthLike } from './aorAccess.ts'
import { canonicalizeRegion10ProvinceOrHuc, isRegion10Huc, REGION10_PROVINCE_NAMES } from '../data/region10Directory.ts'
import type { ReportingScope } from './reportingAor.ts'

export type GeographicChartMode = 'province' | 'lgu' | 'pie'
type GeographicStatusProject = { area: string; lgu: string; status: string }

export function geographicChartMode(auth: AorAuthLike, scope: ReportingScope, areaFilter: string): GeographicChartMode {
  const selectedArea = canonicalizeRegion10ProvinceOrHuc(areaFilter)
  const role = getCanonicalRole(auth.profile?.role)
  const provincial = ['PD', 'PO Engineer', 'PEO'].includes(role)
  const selectedProvince = REGION10_PROVINCE_NAMES.includes(selectedArea) && scope.areas.includes(selectedArea)

  // A province filter is a geographic drill-down, not a single provincial bar.
  // Regional and province-wide accounts see the constituent LGUs; an account
  // restricted to one municipality still keeps its AOR status pie.
  if (selectedProvince && (!scope.lguScoped || provincial)) return 'lgu'
  if (isRegion10Huc(selectedArea) && scope.areas.includes(selectedArea)) return 'pie'
  if (scope.regional) return 'province'
  if (provincial && scope.areas.some(area => REGION10_PROVINCE_NAMES.includes(area))) {
    return 'lgu'
  }
  return 'pie'
}

/** The caller passes only AOR-authorized projects matching the current filters. */
export function geographicChartProjects(projects: GeographicStatusProject[], mode: GeographicChartMode, scope: ReportingScope, areaFilter = '') {
  if (mode !== 'lgu') return projects.map(({ area, status }) => ({ area, status }))
  const selectedArea = canonicalizeRegion10ProvinceOrHuc(areaFilter)
  const provinces = scope.areas.filter(area => REGION10_PROVINCE_NAMES.includes(area) &&
    (!REGION10_PROVINCE_NAMES.includes(selectedArea) || area === selectedArea))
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
