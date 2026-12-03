/** Pure filename-pairing and official-field comparison helpers for the desktop Smart Import flow. */
const PAIR_MAX_GAP_MS = 45 * 60 * 1000
export type ExtractKind = 'legacy' | 'rbme'
export type ExtractFile = Pick<File, 'name' | 'size' | 'lastModified'>

export function identifyExportName(name: string): { kind: ExtractKind; timestamp: number } | null {
  const legacy = /^master_list_(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})(?: \(\d+\))?\.xlsx?$/i.exec(name)
  const rbme = /^rbme_masterlist_(\d{4})_(\d{2})_(\d{2})_(\d{2})(\d{2})(\d{2})(?: \(\d+\))?\.xlsx?$/i.exec(name)
  const match = legacy || rbme
  if (!match) return null
  // Treat filename wall-clock timestamps consistently regardless of the device's time zone.
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number)
  const timestamp = Date.UTC(year, month - 1, day, hour, minute, second)
  const date = new Date(timestamp)
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || date.getUTCHours() !== hour || date.getUTCMinutes() !== minute || date.getUTCSeconds() !== second) return null
  return { kind: legacy ? 'legacy' : 'rbme', timestamp }
}

export function chooseLatestExportPair<T extends ExtractFile>(files: T[]): { files: [T,T]; key: string } | null {
  const candidates = files.flatMap(file => {
    const info = identifyExportName(file.name)
    return info ? [{ file, ...info }] : []
  }).sort((a, b) => b.timestamp - a.timestamp || b.file.lastModified - a.file.lastModified || b.file.name.localeCompare(a.file.name))
  const legacy = candidates.find(item => item.kind === 'legacy')
  const rbme = candidates.find(item => item.kind === 'rbme')
  // Never pair a new report with an older reporting session or choose an older
  // matching set when one of the newest reports has not yet been exported.
  if (!legacy || !rbme || Math.abs(legacy.timestamp - rbme.timestamp) > PAIR_MAX_GAP_MS || legacy.file.size <= 0 || rbme.file.size <= 0) return null
  if (new Date(legacy.timestamp).toISOString().slice(0, 10) !== new Date(rbme.timestamp).toISOString().slice(0, 10)) return null
  const pair: [T,T] = [legacy.file, rbme.file]
  return { files: pair, key: JSON.stringify(pair.map(file => [file.name, file.size, file.lastModified])) }
}

const NUMERIC_FIELDS = new Set(['funding_year', 'physical_accomplishment', 'budget', 'disbursement_amount', 'reverted_funds', 'financial_accomplishment', 'target_physical_accomplishment'])
export type OfficialFieldChange = { field: string; before: unknown; after: unknown }

export function compareOfficialPayload(existing: Record<string, unknown>, payload: Record<string, unknown>): OfficialFieldChange[] {
  const changes: OfficialFieldChange[] = []
  for (const [field, after] of Object.entries(payload)) {
    if (field === 'updated_at') continue
    if (!Object.hasOwn(existing, field)) throw new Error(`Missing official comparison field: ${field}`)
    const before = existing[field]
    const numericEqual = NUMERIC_FIELDS.has(field) && before !== null && after !== null && before !== undefined && after !== undefined && typeof before !== 'boolean' && typeof after !== 'boolean' && String(before).trim() !== '' && String(after).trim() !== '' && Number.isFinite(Number(before)) && Number.isFinite(Number(after)) && Number(before) === Number(after)
    if (!Object.is(before, after) && !numericEqual) changes.push({ field, before, after })
  }
  return changes
}

export function changedOfficialPayload(changes: OfficialFieldChange[], updatedAt: string): Record<string, unknown> {
  // Only changed official fields are written for matched records, never actual field data.
  return Object.fromEntries([...changes.map(change => [change.field, change.after]), ['updated_at', updatedAt]])
}
