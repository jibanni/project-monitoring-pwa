import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { analyzeCoordinates } from '../utils/projectCoordinates'

export type GisCoordinateTarget = {
  id: string
  project_name: string | null
  latitude: string | number | null
  longitude: string | number | null
  registry_gps_override?: boolean
  subaybayan_project_code?: string | null
}

export default function GisCoordinateEditor({ project, onClose, onSave }: {
  project: GisCoordinateTarget
  onClose: () => void
  onSave: (latitude: number | null, longitude: number | null, preferRegistry: boolean) => Promise<void>
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [latitude, setLatitude] = useState(String(project.latitude ?? ''))
  const [longitude, setLongitude] = useState(String(project.longitude ?? ''))
  const [preferRegistry, setPreferRegistry] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const status = analyzeCoordinates(latitude, longitude)
  const valid = status.state === 'valid' || status.state === 'blank'

  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  async function save() {
    if (!valid || saving) return
    setSaving(true)
    setError('')
    try {
      await onSave(status.latitude, status.longitude, status.state === 'valid' && preferRegistry)
      onClose()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to save coordinates.')
      setSaving(false)
    }
  }

  return createPortal(
    <dialog ref={dialogRef} className="pm-gis-coordinate-dialog" aria-labelledby="pm-gis-coordinate-title"
      onCancel={event => { event.preventDefault(); if (!saving) onClose() }}>
      <form onSubmit={event => { event.preventDefault(); void save() }}>
        <header>
          <div><span>PROJECT LOCATION</span><h2 id="pm-gis-coordinate-title">Edit Coordinates</h2></div>
          <button type="button" aria-label="Close coordinate editor" disabled={saving} onClick={onClose}>×</button>
        </header>
        <p className="pm-gis-coordinate-project">{project.project_name || 'Untitled project'}</p>
        <p>Enter the project registry GPS in decimal degrees. Field inspection history will not be changed.</p>
        <div className="pm-gis-coordinate-inputs">
          <label>Latitude<input autoFocus inputMode="decimal" value={latitude} disabled={saving}
            onChange={event => setLatitude(event.target.value)} placeholder="8.454236" /></label>
          <label>Longitude<input inputMode="decimal" value={longitude} disabled={saving}
            onChange={event => setLongitude(event.target.value)} placeholder="124.631897" /></label>
        </div>
        <p role="status" className={valid ? 'pm-gis-coordinate-valid' : 'pm-gis-coordinate-invalid'}>{status.message}</p>
        {status.canSwap && <button type="button" disabled={saving} onClick={() => { setLatitude(longitude); setLongitude(latitude) }}>Swap coordinates</button>}
        <label className="pm-gis-coordinate-preference">
          <input type="checkbox" checked={preferRegistry} disabled={saving || status.state !== 'valid'} onChange={event => setPreferRegistry(event.target.checked)} />
          <span>Use corrected registry GPS on the map<small>Uncheck to retain the normal GPS source selection. Field GPS remains available for comparison.</small></span>
        </label>
        {project.subaybayan_project_code && <p className="pm-gis-coordinate-note">This is a PMS10 correction; the official SubayBAYAN source is not edited.</p>}
        {error && <p role="alert" className="pm-gis-coordinate-invalid">{error}</p>}
        <footer><button type="button" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={saving || !valid}>{saving ? 'Saving…' : 'Save coordinates'}</button></footer>
      </form>
    </dialog>, document.body,
  )
}
