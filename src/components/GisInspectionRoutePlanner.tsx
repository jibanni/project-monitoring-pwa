import type { InspectionRouteStop } from '../utils/inspectionRoute'
import {
  MAX_INSPECTION_STOPS,
  googleMapsInspectionDirections,
  straightLineDistanceKm,
  straightLineRouteKm,
} from '../utils/inspectionRoute'

type Props = {
  stops: InspectionRouteStop[]
  onRemove: (id: string) => void
  onMove: (id: string, direction: -1 | 1) => void
  onClear: () => void
  onSuggestOrder: () => void
  onZoomRoute: () => void
  onClose: () => void
}

export default function GisInspectionRoutePlanner({
  stops, onRemove, onMove, onClear, onSuggestOrder, onZoomRoute, onClose,
}: Props) {
  const drivingLink = googleMapsInspectionDirections(stops)
  const totalDirectKm = straightLineRouteKm(stops)

  return <section className="pm-inspection-route-panel" aria-label="Field inspection route planner">
    <div className="pm-inspection-route-heading">
      <div>
        <span>FIELD MONITORING</span>
        <h3>Inspection Route Planner</h3>
      </div>
      <button type="button" onClick={onClose} aria-label="Close route planner">✕</button>
    </div>
    <p className="pm-inspection-route-help">
      Add mapped projects using <strong>+ Route</strong> in the Displayed list.
      Reorder stops below or use a suggested sequence.
    </p>

    <div className="pm-inspection-route-summary">
      <span><strong>{stops.length}</strong> / {MAX_INSPECTION_STOPS} stops</span>
      <span><strong>{stops.length >= 2 ? totalDirectKm.toFixed(1) : '—'}</strong> km direct-line total</span>
    </div>

    {stops.length === 0 && <p className="pm-inspection-route-empty">
      No stops selected. Choose at least two projects with usable GPS coordinates.
    </p>}

    {stops.length > 0 && <ol className="pm-inspection-route-stops">
      {stops.map((stop, index) => <li key={stop.id}>
        <div className="pm-inspection-route-stop-detail">
          <strong>{stop.title}</strong>
          <small>{stop.lgu}{stop.area && stop.area !== stop.lgu ? ` · ${stop.area}` : ''}</small>
          <small>{stop.gpsSource || 'GPS source not recorded'}</small>
          {index > 0 && <em>{straightLineDistanceKm(stops[index - 1], stop).toFixed(1)} km direct from prior stop</em>}
        </div>
        <div className="pm-inspection-route-stop-actions">
          <button type="button" onClick={() => onMove(stop.id, -1)} disabled={!index} aria-label={`Move ${stop.title} earlier`}>↑</button>
          <button type="button" onClick={() => onMove(stop.id, 1)} disabled={index === stops.length - 1} aria-label={`Move ${stop.title} later`}>↓</button>
          <button type="button" onClick={() => onRemove(stop.id)} aria-label={`Remove ${stop.title} from route`}>×</button>
        </div>
      </li>)}
    </ol>}

    <div className="pm-inspection-route-actions">
      <button type="button" onClick={onSuggestOrder} disabled={stops.length < 3}>Suggest order</button>
      <button type="button" onClick={onZoomRoute} disabled={stops.length < 2}>Fit map</button>
      <button type="button" onClick={onClear} disabled={!stops.length}>Clear</button>
    </div>

    {drivingLink && <a className="pm-inspection-route-directions"
      href={drivingLink} target="_blank" rel="noopener noreferrer">
      Open driving directions ↗
    </a>}
    <p className="pm-inspection-route-disclaimer">
      The map connects selected coordinates using straight lines, not a road network.
      The suggested order is a geographic heuristic, not optimized for road travel.
      Actual routes, access restrictions, distances, and travel time must be checked in Google Maps.
      The first stop is the starting point; no current location is accessed.
    </p>
  </section>
}
