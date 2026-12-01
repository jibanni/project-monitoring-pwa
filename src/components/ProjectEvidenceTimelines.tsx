import { useMemo, useState } from 'react'
import { getDriveImageOpenUrl, getDriveImagePreviewUrl } from '../utils/driveImageUrl'
import '../styles/desktopEvidenceTimelines.css'

type PhotoRecord = {
  id: string | number
  photo_url: string | null
  caption?: string | null
  uploaded_at?: string | null
  project_update_id?: string | null
}
type InspectionSnapshot = {
  id?: string | number
  online_update_id?: string | null
  inspection_date?: string | null
  created_at?: string | null
  physical_accomplishment?: number | string | null
}
type ContractValues = Record<string, unknown>

function timestamp(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null
  // Match existing PMS10 date handling: Postgres upload timestamps may be
  // timezone-naive UTC; date-only milestones represent Philippine local dates.
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T00:00:00+08:00`
    : /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)
      ? `${value.replace(' ', 'T')}Z`
      : value
  const date = Date.parse(normalized)
  return Number.isFinite(date) ? date : null
}

function readableDate(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return 'Not recorded'
  const date = timestamp(raw)
  if (date === null) return 'Not recorded'
  return new Intl.DateTimeFormat('en-PH', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila',
  }).format(new Date(date))
}
function numberValue(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const clean = String(value).trim().replace(/,/g, '').replace(/%$/, '')
  if (!clean) return null
  const number = Number(clean)
  return Number.isFinite(number) ? number : null
}
function percent(value: unknown): string {
  const valueNumber = numberValue(value)
  return valueNumber === null ? 'Not reported' : `${valueNumber.toLocaleString('en-PH', { maximumFractionDigits: 2 })}%`
}

export function ProjectPhotoTimeline({
  photos,
  updates,
  more,
  loading,
  loadMore,
}: {
  photos: PhotoRecord[]
  updates: InspectionSnapshot[]
  more: boolean
  loading: boolean
  loadMore: () => void
}) {
  const [firstChoice, setFirstChoice] = useState('')
  const [secondChoice, setSecondChoice] = useState('')

  const datedPhotos = useMemo(() => {
    const updatesById = new Map(updates
      .flatMap(update => [String(update.id ?? ''), String(update.online_update_id ?? '')]
        .filter(Boolean).map(id => [id, update] as const)))
    return photos.filter(photo => Boolean(photo.photo_url)).map(photo => {
      const relatedUpdate = photo.project_update_id
        ? updatesById.get(String(photo.project_update_id)) : undefined
      const inspectionDate = relatedUpdate?.inspection_date || null
      const eventDate = inspectionDate || photo.uploaded_at || null
      return { photo, eventDate, inspectionDate }
    }).sort((a, b) => (timestamp(a.eventDate) ?? 0) - (timestamp(b.eventDate) ?? 0) ||
      String(a.photo.id).localeCompare(String(b.photo.id)))
  }, [photos, updates])

  const earlierChoice = datedPhotos.find(row => String(row.photo.id) === firstChoice) ?? datedPhotos[0]
  const laterChoice = datedPhotos.find(row => String(row.photo.id) === secondChoice) ?? datedPhotos[datedPhotos.length - 1]
  const compared = [earlierChoice, laterChoice].filter(Boolean).sort((a, b) =>
    (timestamp(a.eventDate) ?? 0) - (timestamp(b.eventDate) ?? 0))
  const earlier = compared[0]
  const later = compared[1]

  if (!datedPhotos.length) return <p className="pdet-empty">
    No synchronized project photos are available for a timeline. Offline photos remain in Offline Sync until uploaded.
  </p>

  const optionText = (row: typeof datedPhotos[number]) =>
    `${readableDate(row.eventDate)} · ${String(row.photo.caption || 'Project photo').slice(0, 54)}`

  return <div className="pdet-photo-timeline">
    <p className="pdet-note">
      Field photo record, ordered by linked inspection date when available; otherwise by upload date.
      Photo dates are not evidence of physical progress on their own.
    </p>
    <div className="pdet-photo-events" role="list" aria-label="Chronological project photographs">
      {datedPhotos.map(row => {
        const key = String(row.photo.id)
        return <button key={key} role="listitem" type="button"
          className={`pdet-photo-event ${key === String(earlierChoice?.photo.id) || key === String(laterChoice?.photo.id) ? 'is-selected' : ''}`}
          onClick={() => { if (key !== String(earlierChoice?.photo.id)) setSecondChoice(key); else setFirstChoice(key) }}
          title={optionText(row)}>
          <img src={getDriveImagePreviewUrl(row.photo.photo_url || '', 180)} alt="" loading="lazy" decoding="async"/>
          <span><strong>{readableDate(row.eventDate)}</strong>
            <small>{row.inspectionDate ? 'Linked inspection' : 'Uploaded'}</small>
          </span>
        </button>
      })}
    </div>

    {datedPhotos.length >= 2 && <div className="pdet-photo-compare">
      <div className="pdet-photo-compare-header">
        <h3>Earlier / Later Comparison</h3>
        <small>Choose any two uploaded photos; dates determine their displayed order</small>
      </div>
      <div className="pdet-photo-compare-choices">
        <label>Photo A
          <select value={String(earlierChoice?.photo.id ?? '')} onChange={event => setFirstChoice(event.target.value)}>
            {datedPhotos.map(row => <option key={row.photo.id} value={String(row.photo.id)}>{optionText(row)}</option>)}
          </select>
        </label>
        <label>Photo B
          <select value={String(laterChoice?.photo.id ?? '')} onChange={event => setSecondChoice(event.target.value)}>
            {datedPhotos.map(row => <option key={row.photo.id} value={String(row.photo.id)}>{optionText(row)}</option>)}
          </select>
        </label>
      </div>
      {earlier && later && String(earlier.photo.id) !== String(later.photo.id)
        ? <div className="pdet-photo-pair">
          {[earlier, later].map((row, index) =>
            <figure key={row.photo.id}>
              <a href={getDriveImageOpenUrl(row.photo.photo_url || '')} target="_blank" rel="noreferrer">
                <img src={getDriveImagePreviewUrl(row.photo.photo_url || '', 900)}
                  alt={`${index === 0 ? 'Earlier' : 'Later'}: ${row.photo.caption || 'Project inspection photograph'}`}
                  loading="lazy" decoding="async"/>
              </a>
              <figcaption>
                <strong>{index === 0 ? 'Earlier photo' : 'Later photo'} · {readableDate(row.eventDate)}</strong>
                <span>{row.photo.caption || 'Project photo'}</span>
                <small>{row.inspectionDate ? 'Date from linked inspection record' : 'Upload date (inspection date unavailable in current records)'}</small>
              </figcaption>
            </figure>)}
        </div>
        : <p className="pdet-note">Select two different photos to compare.</p>}
    </div>}

    {more && <div className="pdet-photo-load"><button type="button" disabled={loading} onClick={loadMore}>
      {loading ? 'Loading earlier photos…' : 'Load earlier photos'}
    </button><small>Only {datedPhotos.length} loaded photos are included above.</small></div>}
    {!more && <p className="pdet-note">{datedPhotos.length} synchronized photos loaded.</p>}
  </div>
}

type Milestone = { id: string; date: number; label: string; kind: 'start' | 'target' | 'original' | 'revised' | 'inspection' }
function MilestoneLine({ milestones }: { milestones: Milestone[] }) {
  const times = milestones.map(x => x.date)
  const min = Math.min(...times)
  const max = Math.max(...times)
  const spread = Math.max(max - min, 86400000)
  const position = (time: number) => (time - min) / spread * 100
  const start = milestones.find(x => x.kind === 'start')
  const original = milestones.find(x => x.kind === 'original')
  const revised = milestones.find(x => x.kind === 'revised')
  return <div className="pdet-contract-chart" role="img"
    aria-label={milestones.map(x => `${x.label}: ${readableDate(new Date(x.date).toISOString())}`).join('; ')}>
    <div className="pdet-contract-axis">
      <span>{readableDate(new Date(min).toISOString())}</span>
      <span>{readableDate(new Date(max).toISOString())}</span>
    </div>
    <div className="pdet-contract-lanes">
      {start && original && <div className="pdet-contract-lane">
        <span>Original term</span>
        <div className="pdet-contract-track"><i className="pdet-term-original"
          style={{left:`${Math.min(position(start.date), position(original.date))}%`,
            width:`${Math.abs(position(original.date)-position(start.date))}%`}}/></div>
      </div>}
      {start && revised && <div className="pdet-contract-lane">
        <span>Revised term</span>
        <div className="pdet-contract-track"><i className="pdet-term-revised"
          style={{left:`${Math.min(position(start.date),position(revised.date))}%`,
            width:`${Math.abs(position(revised.date)-position(start.date))}%`}}/></div>
      </div>}
      <div className="pdet-contract-lane">
        <span>Milestones</span>
        <div className="pdet-contract-track">
          {milestones.filter(x => x.kind !== 'inspection').map(point =>
            <i key={point.id} className={`pdet-milestone pdet-${point.kind}`}
              style={{left:`${position(point.date)}%`}}
              title={`${point.label}: ${readableDate(new Date(point.date).toISOString())}`}/>)}
          {milestones.filter(x => x.kind === 'inspection').map(point =>
            <i key={point.id} className="pdet-milestone pdet-inspection"
              style={{left:`${position(point.date)}%`}}
              title={`${point.label}: ${readableDate(new Date(point.date).toISOString())}`}/>)}
        </div>
      </div>
    </div>
    <p className="pdet-note">Timeline positions reflect recorded dates; they do not measure physical accomplishment or imply an approved extension.</p>
  </div>
}

export function ContractImplementationTimeline({
  project,
  siteUpdates,
  latestSite,
}: {
  project: ContractValues
  siteUpdates: InspectionSnapshot[]
  latestSite: InspectionSnapshot | null | undefined
}) {
  const fields: { kind: Milestone['kind']; name: string; raw: unknown }[] = [
    {kind:'start', name:'Contract start', raw:project.start_date},
    {kind:'target', name:'Target completion', raw:project.target_completion_date},
    {kind:'original', name:'Original expiry', raw:project.contract_expiration_date},
    {kind:'revised', name:'Revised expiry', raw:project.revised_contract_expiration_date},
  ]
  const contractMilestones = fields.flatMap(field => {
    const date = timestamp(field.raw)
    return date === null ? [] : [{id:field.kind,kind:field.kind,label:field.name,date}]
  })
  const inspectionMilestones = siteUpdates.flatMap((update,index) => {
    const date = timestamp(update.inspection_date || update.created_at)
    return date === null ? [] : [{
      id:String(update.id ?? index),kind:'inspection' as const,
      label:'Field inspection',date,
    }]
  }).slice(0,35)
  const milestones: Milestone[] = [...contractMilestones, ...inspectionMilestones]
  const latestDate = latestSite?.inspection_date || latestSite?.created_at
  const uniqueDates = new Set(milestones.map(m => m.date))
  const expiry = timestamp(project.revised_contract_expiration_date) ?? timestamp(project.contract_expiration_date)
  const isClosed = /complet|terminat|cancel|suspend/i.test(String(project.status ?? '')) ||
    (numberValue(project.physical_accomplishment) ?? -1) >= 100

  return <section className="pdet-contract-section" aria-label="Contract and implementation timeline">
    <header className="pdet-heading">
      <h3>Contract & Implementation Timeline</h3>
      <span>Official contract dates + separate field observations</span>
    </header>
    {uniqueDates.size >= 2
      ? <MilestoneLine milestones={milestones}/>
      : <p className="pdet-empty">Not enough dated contract or inspection milestones to draw a reliable timeline.</p>}

    <div className="pdet-contract-dates">
      {fields.map(field => <div key={field.kind}>
        <span>{field.name}</span><strong>{readableDate(field.raw)}</strong>
      </div>)}
      <div><span>Contract modification</span><strong>{String(project.contract_modification_type || 'Not recorded')}</strong></div>
      {expiry !== null && expiry < Date.now() && !isClosed &&
        <p className="pdet-contract-warning">Recorded contract expiry has passed; verify extension documents and actual project status.</p>}
    </div>

    <div className="pdet-contract-progress">
      <div><span>SubayBAYAN / Registry reported physical</span><strong>{percent(project.physical_accomplishment)}</strong></div>
      <div><span>Actual On-Site physical (latest Site Update)</span><strong>{latestSite ? percent(latestSite.physical_accomplishment) : 'No site update'}</strong></div>
      <p className="pdet-note">Latest recorded site inspection: {latestSite ? readableDate(latestDate) : 'None'}. Official reported values are not replaced by field observations.</p>
    </div>
  </section>
}
