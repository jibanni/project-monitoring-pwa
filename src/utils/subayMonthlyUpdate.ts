// FY 2025+ Form 2 exports list monthly reports chronologically using a shared
// numbered index (1)., 2)., ...). These are months, not project components.
export type NumberedSourceEntry = { index: number; value: string }

export function parseNumberedSubaySource(value: unknown): NumberedSourceEntry[] {
  const source = typeof value === 'string' ? value : ''
  // Do not consume the separator before a following empty numbered entry.
  // Match each marker without consuming the following whitespace.
  const markers = Array.from(source.matchAll(/(?<!\S)(\d+)\)\./g))
  return markers.map((match, i) => ({
    index: Number(match[1]),
    value: source.slice(match.index! + match[0].length, markers[i + 1]?.index).trim(),
  }))
}

export function getLatestNumberedIndex(...fields: unknown[]): number | null {
  const indices = fields.flatMap(field => parseNumberedSubaySource(field).map(entry => entry.index))
  return indices.length ? Math.max(...indices) : null
}

export function getMonthlyValue(value: unknown, index: number | null): string {
  const rows = parseNumberedSubaySource(value)
  if (rows.length) {
    const current = index ?? Math.max(...rows.map(row => row.index))
    return rows.find(row => row.index === current)?.value ?? ''
  }
  return value == null ? '' : String(value).trim()
}

export function parseMonthlyPercentage(value: unknown): number | null {
  const raw = String(value ?? '').trim()
  if (!/^[+-]?\d+(?:\.\d+)?\s*%?$/.test(raw)) return null
  const parsed = Number(raw.replace('%', '').trim())
  return Number.isFinite(parsed) ? parsed : null
}

export function getLatestSubayMonthlyUpdate(project: Record<string, unknown>) {
  // Never carry official source records into an independent field snapshot.
  if (project.pms10_progress_source === 'onsite') return null
  const riskRaw = project.subay_source_risk_details_raw
  const slippageRaw = project.subay_source_slippage_raw
  const remarksRaw = project.subay_source_remarks_raw
  const index = getLatestNumberedIndex(riskRaw, slippageRaw)
  if (index === null) return null
  const risk = getMonthlyValue(riskRaw, index)
  return {
    index,
    risk,
    slippage: parseMonthlyPercentage(getMonthlyValue(slippageRaw, index)),
    remarks: getMonthlyValue(remarksRaw, index),
  }
}
