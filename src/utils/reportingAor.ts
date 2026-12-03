import {
  canonicalizeRegion10ProvinceOrHuc, canonicalizeRegion10Lgu,
  getCanonicalProjectLgu, getCanonicalProjectProvinceOrHuc,
  getRegion10LgusByProvinceOrHuc, REGION10_PROVINCE_OR_HUC_NAMES,
} from '../data/region10Directory.ts'
import {
  getCanonicalRole, getPoEngineerAllowedLgus, getRoEngineerAllowedProvinces, textKey,
  type AorAuthLike, type AorProjectLike,
} from './aorAccess.ts'

const regionalRoles = new Set(['Admin', 'RD', 'ARD', 'PDMU Chief'])
const same = (a: unknown, b: unknown) => !!textKey(a) && textKey(a) === textKey(b)

export function hasRegionalReportingAccess(auth: AorAuthLike | null | undefined) {
  const p = auth?.profile
  if (p?.approved !== true || p.is_active === false) return false
  const role = getCanonicalRole(p.role)
  return regionalRoles.has(role) || (role === 'Viewer' && textKey(p.aor_level) === 'regional')
}

// Independent HUC portfolios are not included in parent-province totals.
// Field/PO engineers report on their explicitly assigned LGUs, not every
// municipality in their provincial registry read scope.
export function canViewReportingProject(project: AorProjectLike, auth: AorAuthLike | null | undefined) {
  const p = auth?.profile
  if (p?.approved !== true || p.is_active === false) return false
  if (hasRegionalReportingAccess(auth)) return true
  const role = getCanonicalRole(p.role)
  const rawLgu = project.municipality ?? project.city ?? project.huc
  const area = getCanonicalProjectProvinceOrHuc(project.province, rawLgu)
  const lgu = getCanonicalProjectLgu(project.province, rawLgu)
  const matchesArea = (value: unknown) => same(area, canonicalizeRegion10ProvinceOrHuc(value))
  const matchesPair = (province: unknown, municipality: unknown) =>
    !!textKey(province) && !!textKey(municipality) &&
    same(area, getCanonicalProjectProvinceOrHuc(province, municipality)) &&
    same(lgu, getCanonicalProjectLgu(province, municipality))
  const matchesCity = (value: unknown) => !!textKey(value) &&
    same(lgu, canonicalizeRegion10Lgu(value, p.province || undefined)) &&
    (!p.province || matchesArea(p.province) || matchesArea(value))

  if (role === 'RO Engineer') return getRoEngineerAllowedProvinces(auth).some(matchesArea)
  if (role === 'PO Engineer' || role === 'MLGOO') return getPoEngineerAllowedLgus(auth)
    .some(a => matchesPair(a.province, a.municipality))
  if (role === 'PD' || role === 'PEO') return matchesArea(p.province)
  if (role === 'CD') return matchesArea(p.huc)
  if (role === 'CLGOO') return matchesCity(p.city)
  if (role !== 'Viewer') return false
  const level = textKey(p.aor_level)
  if (level === 'province' || level === 'provincial') return matchesArea(p.province)
  if (level === 'huc') return matchesArea(p.huc)
  if (level === 'city') return matchesCity(p.city)
  if (['municipality', 'municipality / lgu', 'assigned lgu', 'assigned lgu/s'].includes(level)) {
    return p.province ? matchesPair(p.province, p.municipality) :
      !!textKey(p.municipality) && same(lgu, canonicalizeRegion10Lgu(p.municipality))
  }
  return false
}

export function filterReportingProjects<T extends AorProjectLike>(projects: T[], auth: AorAuthLike | null | undefined) {
  return projects.filter(project => canViewReportingProject(project, auth))
}

export type ReportingScope = { regional: boolean; areas: string[]; label: string; lgus: string[]; lguScoped: boolean }

export function reportingScope(auth: AorAuthLike | null | undefined): ReportingScope {
  const regional = hasRegionalReportingAccess(auth)
  if (regional) return { regional, areas: [...REGION10_PROVINCE_OR_HUC_NAMES], label: 'Region X', lgus: [], lguScoped: false }
  const role = getCanonicalRole(auth?.profile?.role)
  const level = textKey(auth?.profile?.aor_level)
  const lguScoped = ['PO Engineer', 'MLGOO', 'CLGOO'].includes(role) ||
    (role === 'Viewer' && ['municipality', 'municipality / lgu', 'assigned lgu', 'assigned lgu/s', 'city'].includes(level))
  const locations = REGION10_PROVINCE_OR_HUC_NAMES.flatMap(area =>
    getRegion10LgusByProvinceOrHuc(area).filter(municipality =>
      canViewReportingProject({ province: area, municipality }, auth))
      .map(municipality => ({ area, municipality })))
  const areas = [...new Set(locations.map(location => location.area))]
  const lgus = lguScoped ? [...new Set(locations.map(location => location.municipality))] : []
  const label = !areas.length ? 'No assigned AOR' : lguScoped
    ? lgus.length === 1 ? lgus[0] : 'Assigned LGUs'
    : areas.length === 1 ? areas[0] : 'Assigned AOR'
  return { regional, areas, label, lgus, lguScoped }
}

export function canEditRegistryCoordinates(project: AorProjectLike, auth: AorAuthLike | null | undefined) {
  const role = getCanonicalRole(auth?.profile?.role)
  return ['Admin', 'RO Engineer', 'PO Engineer', 'PEO'].includes(role) && canViewReportingProject(project, auth)
}

// Only technical monitoring accounts can switch the dashboard to field observations.
// Derive this from the approved profile, never a saved browser preference.
export function canUseActualDashboard(auth: AorAuthLike | null | undefined) {
  const p = auth?.profile
  return p?.approved === true && p.is_active !== false &&
    ['Admin', 'RO Engineer', 'PO Engineer', 'PEO'].includes(getCanonicalRole(p.role))
}

export function permittedDashboardSource(auth: AorAuthLike | null | undefined, requested: 'official' | 'onsite'): 'official' | 'onsite' {
  return requested === 'onsite' && canUseActualDashboard(auth) ? 'onsite' : 'official'
}
