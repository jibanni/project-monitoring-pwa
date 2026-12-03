import AnimatedFilterBody from '../components/AnimatedFilterBody'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  CircleMarker,
  Marker,
  MapContainer,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import L from 'leaflet'
import MarkerClusterGroup from 'react-leaflet-cluster'
import 'leaflet/dist/leaflet.css'
import { supabase } from '../lib/supabase'
import { useSharedProjects } from '../lib/projectDataCache'
import { useAuth } from '../context/AuthContext'
import { useDesktopViewport } from '../hooks/useDesktopViewport'
import ActionMenu from '../components/ActionMenu'
import GisCoordinateEditor from '../components/GisCoordinateEditor'
import { chooseMapCoordinate } from '../utils/projectCoordinates'
import { canEditRegistryCoordinates } from '../utils/reportingAor'
import MultiSelectFilter from '../components/MultiSelectFilter'
import SingleSelectFilter from '../components/SingleSelectFilter'
import { matchesMultiFilter, normalizeMultiFilterValue } from '../utils/multiFilter'
import { readPageView, writePageView } from '../lib/pageViewMemory'
import { getComputedRiskLevel, getTargetPhysicalInfo } from '../utils/projectVariance'
import {
  MAX_INSPECTION_STOPS,
  suggestVisitOrder,
  type InspectionRouteStop,
} from '../utils/inspectionRoute'
import { reviewGisGps, getGisMonitoringAlerts, type GisGpsReview } from '../utils/gisDesktopAnalysis'
import {
  GisDesktopToolbar,
  GisDesktopSidebar,
  gisRiskLabel,
  type GisDeskGpsFilter,
  type GisDesktopRow,
  type GisDeskLayer,
} from '../components/GisDesktopInspector'
import { buildProgramFilterOptions, getProjectFundingProgram } from '../utils/program'
import {
  canUpdateProject as canUpdateProjectByAor,
  filterProjectsByAor,
} from '../utils/aorAccess'
import {
  getCanonicalProjectLgu,
  getCanonicalProjectProvinceOrHuc,
} from '../data/region10Directory'
import '../styles/projectMap.css'
import '../styles/unifiedFilters.css'
import '../styles/pageHero.css'
import '../styles/projectMapDesktop.css'
import '../styles/gisDesktopEnhancements.css'

import '../styles/filterUniformityV6.css'
const MINDANAO_BOUNDS = {
  minLat: 4,
  maxLat: 10.8,
  minLng: 119,
  maxLng: 127.8,
}

const MINDANAO_CENTER: [number, number] = [7.8, 124.8]
const DEFAULT_ZOOM = 7

type MapViewportMemory = {
  lat: number
  lng: number
  zoom: number
}

type MapPageMemory = {
  showFilters: boolean
  isMapFullscreen: boolean
  mapLayer: MapLayer
  searchTerm: string
  provinceFilter: string
  municipalityFilter: string
  fundingYearFilters: string[]
  programFilters: string[]
  fundingYearFilter?: string
  programFilter?: string
  statusFilter: string
  riskFilter: string
  gpsFilter?: GisDeskGpsFilter
}

const REGION_10_BOUNDS: [[number, number], [number, number]] = [
  [7.15, 123.25],
  [9.75, 125.85],
]

type ProjectRecord = {
  id: string
  project_name: string | null
  description: string | null
  status: string | null
  project_type: string | null
  funding_source: string | null
  funding_year?: number | string | null
  implementing_office: string | null
  contractor: string | null
  budget: number | string | null
  start_date: string | null
  target_completion_date: string | null
  barangay: string | null
  municipality: string | null
  province: string | null
  latitude: number | string | null
  longitude: number | string | null
  registry_gps_override?: boolean
  subaybayan_project_code?: string | null
  physical_accomplishment: number | string | null
  financial_accomplishment: number | string | null
  risk_level: string | null
  last_inspection_date: string | null
  target_physical_accomplishment?: number | string | null
  target_physical_as_of?: string | null
  target_physical_source?: string | null
  updated_at: string | null
}

type ProjectUpdateRecord = {
  id: string
  project_id: string
  inspection_date: string | null
  inspection_latitude: number | string | null
  inspection_longitude: number | string | null
  created_at: string | null
}

type CoordinateSource = 'project' | 'update' | 'none'
type MapLayer = GisDeskLayer

type MapProject = ProjectRecord & {
  displayLatitude: number | null
  displayLongitude: number | null
  coordinateSource: CoordinateSource
  coordinateLabel: string
  coordinateDate: string | null
  latestUpdateGps: ProjectUpdateRecord | null
  coordinateIssue: string | null
}

type CoordinateCandidate = {
  latitude: number
  longitude: number
  source: CoordinateSource
  label: string
  date: string | null
  timestamp: number
  latestUpdateGps: ProjectUpdateRecord | null
}

function normalizeText(value: unknown) {
  if (value === null || value === undefined) return ''
  return String(value).trim()
}

function toNumber(value: unknown) {
  if (value === null || value === undefined || value === '') return null

  const parsed = Number(String(value).replace(/,/g, '').trim())

  return Number.isFinite(parsed) ? parsed : null
}

function toTimestamp(value: string | null | undefined) {
  if (!value) return 0

  const parsed = new Date(value).getTime()

  return Number.isFinite(parsed) ? parsed : 0
}

function isValidMindanaoCoordinate(latitude: number | null, longitude: number | null) {
  if (latitude === null || longitude === null) return false
  if (latitude === 0 && longitude === 0) return false

  return (
    latitude >= MINDANAO_BOUNDS.minLat &&
    latitude <= MINDANAO_BOUNDS.maxLat &&
    longitude >= MINDANAO_BOUNDS.minLng &&
    longitude <= MINDANAO_BOUNDS.maxLng
  )
}

function getBestUpdateGps(updates: ProjectUpdateRecord[]) {
  const validUpdates = updates
    .map((update) => {
      const latitude = toNumber(update.inspection_latitude)
      const longitude = toNumber(update.inspection_longitude)

      return {
        update,
        latitude,
        longitude,
        timestamp: toTimestamp(update.created_at || update.inspection_date),
      }
    })
    .filter((item) => isValidMindanaoCoordinate(item.latitude, item.longitude))
    .sort((a, b) => b.timestamp - a.timestamp)

  return validUpdates[0] || null
}

function getCoordinateIssue(project: ProjectRecord, latestUpdateGps: ProjectUpdateRecord | null) {
  const projectLatitude = toNumber(project.latitude)
  const projectLongitude = toNumber(project.longitude)

  const updateLatitude = toNumber(latestUpdateGps?.inspection_latitude)
  const updateLongitude = toNumber(latestUpdateGps?.inspection_longitude)

  const hasProjectGps = projectLatitude !== null || projectLongitude !== null
  const hasUpdateGps = updateLatitude !== null || updateLongitude !== null

  if (!hasProjectGps && !hasUpdateGps) {
    return 'No project GPS or inspection GPS has been recorded.'
  }

  if (hasProjectGps && !isValidMindanaoCoordinate(projectLatitude, projectLongitude)) {
    return 'Saved project GPS is incomplete, invalid, or outside Mindanao.'
  }

  if (hasUpdateGps && !isValidMindanaoCoordinate(updateLatitude, updateLongitude)) {
    return 'Latest inspection GPS is incomplete, invalid, or outside Mindanao.'
  }

  return 'No usable coordinate found.'
}

function buildMapProject(
  project: ProjectRecord,
  projectUpdates: ProjectUpdateRecord[],
): MapProject {
  const projectLatitude = toNumber(project.latitude)
  const projectLongitude = toNumber(project.longitude)
  const latestValidUpdate = getBestUpdateGps(projectUpdates)

  const candidates: CoordinateCandidate[] = []

  if (isValidMindanaoCoordinate(projectLatitude, projectLongitude)) {
    candidates.push({
      latitude: projectLatitude as number,
      longitude: projectLongitude as number,
      source: 'project',
      label: project.registry_gps_override ? 'Corrected Registry GPS' : 'Project GPS',
      date: project.updated_at,
      timestamp: toTimestamp(project.updated_at),
      latestUpdateGps: null,
    })
  }

  if (latestValidUpdate) {
    candidates.push({
      latitude: latestValidUpdate.latitude as number,
      longitude: latestValidUpdate.longitude as number,
      source: 'update',
      label: 'Latest Update GPS',
      date: latestValidUpdate.update.created_at || latestValidUpdate.update.inspection_date,
      timestamp: latestValidUpdate.timestamp,
      latestUpdateGps: latestValidUpdate.update,
    })
  }

  const latestCoordinate = chooseMapCoordinate(
    candidates, !!project.registry_gps_override, Boolean(String(project.subaybayan_project_code ?? '').trim()),
  )

  if (latestCoordinate) {
    return {
      ...project,
      displayLatitude: latestCoordinate.latitude,
      displayLongitude: latestCoordinate.longitude,
      coordinateSource: latestCoordinate.source,
      coordinateLabel: latestCoordinate.label,
      coordinateDate: latestCoordinate.date,
      latestUpdateGps: latestCoordinate.latestUpdateGps,
      coordinateIssue: null,
    }
  }

  const newestUpdate =
    [...projectUpdates].sort(
      (a, b) =>
        toTimestamp(b.created_at || b.inspection_date) -
        toTimestamp(a.created_at || a.inspection_date),
    )[0] || null

  return {
    ...project,
    displayLatitude: null,
    displayLongitude: null,
    coordinateSource: 'none',
    coordinateLabel: 'No Valid GPS',
    coordinateDate: null,
    latestUpdateGps: newestUpdate,
    coordinateIssue: getCoordinateIssue(project, newestUpdate),
  }
}

function formatPhpCompact(value: unknown) {
  const amount = Number(value || 0)

  if (!Number.isFinite(amount) || amount <= 0) return 'Php 0'

  if (amount >= 1_000_000_000) {
    return `Php ${(amount / 1_000_000_000).toFixed(2)}B`
  }

  if (amount >= 1_000_000) {
    return `Php ${(amount / 1_000_000).toFixed(2)}M`
  }

  if (amount >= 1_000) {
    return `Php ${(amount / 1_000).toFixed(2)}K`
  }

  return `Php ${amount.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function formatPhpFull(value: unknown) {
  const amount = Number(value || 0)

  if (!Number.isFinite(amount) || amount <= 0) return 'Php 0.00'

  return `Php ${amount.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function formatPercent(value: unknown) {
  const amount = Number(value || 0)

  if (!Number.isFinite(amount)) return '0%'

  return `${Math.min(100, Math.max(0, amount)).toLocaleString('en-PH', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}%`
}

function formatFundingYear(value: unknown) {
  const rawValue = String(value ?? '').trim()

  if (!rawValue) return ''

  const cleanValue = rawValue.replace(/^FY\s*/i, '').trim()
  const yearNumber = Number(cleanValue)

  if (Number.isFinite(yearNumber)) {
    return `FY ${Math.trunc(yearNumber)}`
  }

  return rawValue.toUpperCase().startsWith('FY') ? rawValue : `FY ${rawValue}`
}

function getFundingLabel(project: ProjectRecord) {
  const year = formatFundingYear(project.funding_year)
  const source = getProjectFundingProgram(project)

  if (year && source) return `${year} · ${source}`
  if (year) return year
  if (source) return source

  return 'Not specified'
}

function getProjectLocation(project: ProjectRecord) {
  const parts = [
    normalizeText(project.barangay),
    normalizeText(project.municipality),
    normalizeText(project.province),
  ].filter(Boolean)

  return parts.length > 0 ? parts.join(', ') : 'Location not specified'
}

function getRiskClass(riskLevel: string | null | undefined) {
  const risk = normalizeText(riskLevel).toLowerCase()

  if (risk.includes('high')) return 'pm-risk-high'
  if (risk.includes('moderate')) return 'pm-risk-moderate'
  if (risk.includes('low')) return 'pm-risk-low'

  return 'pm-risk-neutral'
}

function getStatusClass(status: string | null | undefined) {
  const value = normalizeText(status).toLowerCase()

  if (value.includes('completed')) return 'pm-status-completed'
  if (value.includes('ongoing')) return 'pm-status-ongoing'
  if (value.includes('not yet') || value.includes('not started')) {
    return 'pm-status-not-started'
  }
  if (value.includes('suspended')) return 'pm-status-suspended'
  if (value.includes('cancelled') || value.includes('terminated')) {
    return 'pm-status-cancelled'
  }

  return 'pm-status-neutral'
}

function pms10CenterPressedMapMarker(event: any) {
  const layer = event?.target
  const map = layer?._map as L.Map | undefined
  const latLng = layer?.getLatLng?.() ?? event?.latlng

  if (!map || !latLng) return

  const centerMarkerWithPopup = () => {
    try {
      map.invalidateSize({ pan: false })

      const zoom = map.getZoom()
      const mapSize = map.getSize()
      const markerPoint = map.project(latLng, zoom)

      /*
        Put the selected marker slightly below the map center.
        This centers the marker + popup together so the popup is not cut off.
      */
      const verticalOffset = Math.min(Math.max(mapSize.y * 0.12, 46), 88)
      const targetPoint = markerPoint.subtract([0, verticalOffset])
      const targetLatLng = map.unproject(targetPoint, zoom)

      map.panTo(targetLatLng, {
        animate: true,
        duration: 0.25,
        easeLinearity: 0.25,
      })
    } catch {
      // Keep marker click working even if the map is not ready.
    }
  }

  centerMarkerWithPopup()
  window.setTimeout(centerMarkerWithPopup, 80)
}

function getProjectMarkerColor(project: MapProject) {
  const risk = getComputedRiskLevel(project).toLowerCase()

  if (risk.includes('high') || risk.includes('critical')) return '#dc2626'
  if (risk.includes('moderate') || risk.includes('medium')) return '#f97316'
  if (risk.includes('low')) return '#facc15'

  return '#16a34a'
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="10.5" cy="10.5" r="5.75" />
      <path d="m15 15 4.25 4.25" />
    </svg>
  )
}

function FilterIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 6h16" />
      <path d="M7 12h10" />
      <path d="M10 18h4" />
    </svg>
  )
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M20 12a8 8 0 1 1-2.35-5.65" />
      <path d="M20 4v6h-6" />
    </svg>
  )
}

function RefocusIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3v3" />
      <path d="M12 18v3" />
      <path d="M3 12h3" />
      <path d="M18 12h3" />
      <circle cx="12" cy="12" r="5.5" />
      <circle cx="12" cy="12" r="1.4" />
    </svg>
  )
}

function FullscreenIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 10V4h6" />
      <path d="M14 4h6v6" />
      <path d="M20 14v6h-6" />
      <path d="M10 20H4v-6" />
    </svg>
  )
}

function ExitFullscreenIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M9 4v5H4" />
      <path d="M15 4v5h5" />
      <path d="M20 15h-5v5" />
      <path d="M4 15h5v5" />
    </svg>
  )
}

function SatelliteIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 6.5 12 3l8 3.5-8 3.5-8-3.5Z" />
      <path d="m4 11 8 3.5 8-3.5" />
      <path d="m4 15.5 8 3.5 8-3.5" />
    </svg>
  )
}

function StreetMapIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M9 18 4 20V6l5-2 6 2 5-2v14l-5 2-6-2Z" />
      <path d="M9 4v14" />
      <path d="M15 6v14" />
    </svg>
  )
}


function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M15 18 9 12l6-6" />
      <path d="M9 12h10" />
    </svg>
  )
}

function focusMapToProjectSet(map: L.Map, projects: MapProject[]) {
  map.invalidateSize()

  const validProjects = projects.filter(
    (project) => project.displayLatitude !== null && project.displayLongitude !== null,
  )

  if (validProjects.length === 0) {
    map.fitBounds(REGION_10_BOUNDS, {
      padding: [28, 28],
      maxZoom: 9,
    })
    return
  }

  if (validProjects.length === 1) {
    const project = validProjects[0]

    map.setView(
      [project.displayLatitude as number, project.displayLongitude as number],
      13,
    )
    return
  }

  const bounds = L.latLngBounds(
    validProjects.map((project) => [
      project.displayLatitude as number,
      project.displayLongitude as number,
    ]),
  )

  map.fitBounds(bounds, {
    padding: [38, 38],
    maxZoom: 13,
  })
}

function FitMapToMarkers({
  projects,
  focusSignal,
  filterKey,
  preserveInitialView,
}: {
  projects: MapProject[]
  focusSignal: number
  filterKey: string
  preserveInitialView: boolean
}) {
  const map = useMap()
  const initialFilterKeyRef = useRef(filterKey)

  useEffect(() => {
    const shouldPreserveRememberedView =
      preserveInitialView &&
      focusSignal === 0 &&
      filterKey === initialFilterKeyRef.current

    if (shouldPreserveRememberedView) return

    const timeout = window.setTimeout(() => {
      focusMapToProjectSet(map, projects)
    }, 180)

    return () => {
      window.clearTimeout(timeout)
    }
  }, [map, projects, focusSignal, filterKey, preserveInitialView])

  return null
}

/** Desktop-only: focus a selected row and reveal a clustered marker popup. */
function FocusSelectedDesktopGisProject({
  project, token, markerRefs, clusterRef,
}: {
  project: MapProject | null
  token: number
  markerRefs: { current: Map<string, L.Marker> }
  clusterRef: { current: any }
}) {
  const map = useMap()
  useEffect(() => {
    if (!token || !project || project.displayLatitude === null || project.displayLongitude === null) return
    const center: L.LatLngExpression = [project.displayLatitude, project.displayLongitude]
    map.flyTo(center, Math.max(map.getZoom(), 14), { animate: true, duration: .7 })
    let cancelled = false
    const timer = window.setTimeout(() => {
      const marker = markerRefs.current.get(project.id)
      if (!marker) return
      try {
        const group = clusterRef.current
        if (group && typeof group.zoomToShowLayer === 'function') {
          group.zoomToShowLayer(marker, () => { if (!cancelled) marker.openPopup() })
        } else marker.openPopup()
      } catch { /* Marker may be refreshing as filters change. */ }
    }, 750)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [map, project?.id, project?.displayLatitude, project?.displayLongitude, token])
  return null
}

function CloseDeselectedPopup({ selectedId }: { selectedId: string }) {
  const map = useMap()
  useEffect(() => {
    if (!selectedId) map.closePopup()
  }, [map, selectedId])
  return null
}

function desktopClusterIcon(group: { getChildCount: () => number }) {
  const count = group.getChildCount()
  const dimension = count >= 100 ? 44 : 38
  return L.divIcon({
    className: 'pm-gis-cluster-marker',
    html: `<span>${count}</span>`,
    iconSize: [dimension, dimension],
    iconAnchor: [dimension / 2, dimension / 2],
  })
}

/** Fit the selected desktop inspection stops when the user requests it. */
function FocusInspectionRoute({
  coordinates,
  token,
}: {
  coordinates: [number, number][]
  token: number
}) {
  const map = useMap()
  useEffect(() => {
    if (!token || coordinates.length < 2) return
    const bounds = L.latLngBounds(coordinates)
    if (!bounds.isValid()) return
    map.fitBounds(bounds, {
      animate: true,
      duration: .65,
      padding: [35, 35],
      maxZoom: 13,
    })
  }, [map, token, coordinates])
  return null
}

function MapResizeWatcher({ trigger }: { trigger: unknown }) {
  const map = useMap()

  useEffect(() => {
    let animationFrame = 0

    const resizeMap = () => {
      if (animationFrame) return

      animationFrame = window.requestAnimationFrame(() => {
        map.invalidateSize({ pan: false })
        animationFrame = 0
      })
    }

    resizeMap()

    const timeoutOne = window.setTimeout(resizeMap, 180)
    const timeoutTwo = window.setTimeout(resizeMap, 520)

    const container = map.getContainer()
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => resizeMap())
        : null

    observer?.observe(container)

    window.addEventListener('resize', resizeMap)
    window.addEventListener('orientationchange', resizeMap)
    window.visualViewport?.addEventListener('resize', resizeMap)

    return () => {
      if (animationFrame) window.cancelAnimationFrame(animationFrame)
      window.clearTimeout(timeoutOne)
      window.clearTimeout(timeoutTwo)
      observer?.disconnect()
      window.removeEventListener('resize', resizeMap)
      window.removeEventListener('orientationchange', resizeMap)
      window.visualViewport?.removeEventListener('resize', resizeMap)
    }
  }, [map, trigger])

  return null
}

function PersistMapViewport({ remembered }: { remembered: MapViewportMemory | null }) {
  const restoreFinishedRef = useRef(false)
  const map = useMapEvents({
    moveend() {
      if (!restoreFinishedRef.current) return
      const center = map.getCenter()
      writePageView<MapViewportMemory>('map:viewport', {
        lat: center.lat,
        lng: center.lng,
        zoom: map.getZoom(),
      })
    },
    zoomend() {
      if (!restoreFinishedRef.current) return
      const center = map.getCenter()
      writePageView<MapViewportMemory>('map:viewport', {
        lat: center.lat,
        lng: center.lng,
        zoom: map.getZoom(),
      })
    },
  })

  useEffect(() => {
    const timers: number[] = []

    const restore = () => {
      if (!remembered) return
      if (!Number.isFinite(remembered.lat) || !Number.isFinite(remembered.lng)) return
      if (!Number.isFinite(remembered.zoom)) return

      map.setView([remembered.lat, remembered.lng], remembered.zoom, {
        animate: false,
      })
    }

    // FitMapToMarkers also runs during the first data paint. Restore the exact
    // user's map viewport after that automatic fit has completed.
    restore()
    timers.push(window.setTimeout(restore, 260))
    timers.push(
      window.setTimeout(() => {
        restore()
        restoreFinishedRef.current = true
      }, 720),
    )

    if (!remembered) {
      restoreFinishedRef.current = true
    }

    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [map, remembered])

  return null
}

export default function ProjectMap() {
  const isDesktopViewport = useDesktopViewport()
  const auth = useAuth()
  const location = useLocation()
  const navigate = useNavigate()

  const {
    projects: sharedProjects,
    loading,
    refreshing,
    errorMessage: sharedProjectError,
    refreshProjects,
  } = useSharedProjects<ProjectRecord>()
  const rememberedView = readPageView<MapPageMemory>('map', {
    showFilters: false,
    isMapFullscreen: false,
    mapLayer: 'street',
    searchTerm: '',
    provinceFilter: 'All',
    municipalityFilter: 'All',
    fundingYearFilters: [],
    programFilters: [],
    fundingYearFilter: 'All',
    programFilter: 'All',
    statusFilter: 'All',
    riskFilter: 'All',
  })
  const rememberedViewportRef = useRef(
    readPageView<MapViewportMemory | null>('map:viewport', null),
  )
  const rememberedViewport = rememberedViewportRef.current

  const [updateMap, setUpdateMap] = useState<Map<string, ProjectUpdateRecord[]>>(new Map())
  const [gpsErrorMessage, setGpsErrorMessage] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const [portalReady, setPortalReady] = useState(false)
  const [isMapScrolled, setIsMapScrolled] = useState(false)
  const [focusSignal, setFocusSignal] = useState(0)
  const [isMapFullscreen, setIsMapFullscreen] = useState(Boolean(rememberedView.isMapFullscreen))
  const [mapLayer, setMapLayer] = useState<MapLayer>(
    rememberedView.mapLayer === 'satellite' || rememberedView.mapLayer === 'terrain'
      ? rememberedView.mapLayer : 'street',
  )
  const [gpsFilter, setGpsFilter] = useState<GisDeskGpsFilter>(rememberedView.gpsFilter || 'all')
  const [showInspectionLayer, setShowInspectionLayer] = useState(false)
  const [showClusters, setShowClusters] = useState(true)
  const [routePlannerOpen, setRoutePlannerOpen] = useState(false)
  const [routeStopIds, setRouteStopIds] = useState<string[]>(() =>
    readPageView<string[]>('map:inspection-route-stops', []))
  const [routeFitToken, setRouteFitToken] = useState(0)
  const [desktopPanelWidth, setDesktopPanelWidth] = useState(() => {
    const saved = Number(readPageView<number>('map:desktop-panel-width', 330))
    return Number.isFinite(saved) ? Math.max(290, Math.min(520, saved)) : 330
  })
  const [mapFocusToken, setMapFocusToken] = useState(0)
  useEffect(() => {
    if (isDesktopViewport) writePageView<string[]>('map:inspection-route-stops', routeStopIds)
  }, [routeStopIds, isDesktopViewport])
  const desktopMarkerRefs = useRef<Map<string, L.Marker>>(new Map())
  const desktopClusterRef = useRef<any>(null)
  // Persist filters and viewport, never a transient marker selection.
  const [selectedPopupProjectId, setSelectedPopupProjectId] = useState('')
  const [coordinateEditorProject, setCoordinateEditorProject] = useState<MapProject | null>(null)
  const [coordinateNotice, setCoordinateNotice] = useState('')

  const [searchTerm, setSearchTerm] = useState(rememberedView.searchTerm || '')
  const [provinceFilter, setProvinceFilter] = useState(rememberedView.provinceFilter || 'All')
  const [municipalityFilter, setMunicipalityFilter] = useState(rememberedView.municipalityFilter || 'All')
  const [fundingYearFilters, setFundingYearFilters] = useState<string[]>(
    normalizeMultiFilterValue(rememberedView.fundingYearFilters ?? rememberedView.fundingYearFilter),
  )
  const [programFilters, setProgramFilters] = useState<string[]>(
    normalizeMultiFilterValue(rememberedView.programFilters ?? rememberedView.programFilter),
  )
  const [statusFilter, setStatusFilter] = useState(rememberedView.statusFilter || 'All')
  const [riskFilter, setRiskFilter] = useState(rememberedView.riskFilter || 'All')

  useEffect(() => {
    writePageView<MapPageMemory>('map', {
      showFilters,
      isMapFullscreen,
      mapLayer,
      searchTerm,
      provinceFilter,
      municipalityFilter,
      fundingYearFilters,
      programFilters,
      statusFilter,
      riskFilter,
      gpsFilter,
    })
  }, [
    showFilters,
    isMapFullscreen,
    mapLayer,
    searchTerm,
    provinceFilter,
    municipalityFilter,
    fundingYearFilters,
    programFilters,
    statusFilter,
    riskFilter,
    gpsFilter,
  ])

  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search])
  const selectedProjectId = searchParams.get('projectId') || ''
  const selectedProjectMode = selectedProjectId.trim().length > 0

  useEffect(() => {
    // An explicit project link scopes the view, but normal entry is unselected.
    setSelectedPopupProjectId('')
    setMapFocusToken(0)
  }, [selectedProjectId])

  function clearSelection() {
    setSelectedPopupProjectId('')
    setMapFocusToken(0)
    if (selectedProjectMode) navigate('/map', { replace: true })
  }

  function openCoordinateEditor(project: MapProject) {
    if (!canEditRegistryCoordinates(project, auth)) return
    setCoordinateNotice('')
    setCoordinateEditorProject(project)
  }

  async function saveRegistryCoordinates(latitude: number | null, longitude: number | null, preferRegistry: boolean) {
    if (!coordinateEditorProject || !canEditRegistryCoordinates(coordinateEditorProject, auth)) throw new Error('Coordinate editing is restricted to approved engineers, PEOs and administrators within their AOR.')
    if (!navigator.onLine) throw new Error('Reconnect to the internet to save coordinates.')
    const { data: saved, error } = await supabase.rpc('pms10_correct_registry_gps', { p_id: coordinateEditorProject.id, p_lat: latitude, p_lng: longitude, p_prefer: preferRegistry })
      .maybeSingle().overrideTypes<{ id: string; latitude: number | null; longitude: number | null; registry_gps_override: boolean }>()
    if (error || !saved) throw new Error(error?.message || 'Coordinates were not saved. Check your access and Admin Security.')
    if (toNumber(saved.latitude) !== latitude || toNumber(saved.longitude) !== longitude || saved.registry_gps_override !== preferRegistry) {
      throw new Error('The database did not accept the coordinate correction.')
    }
    await refreshProjects()
    setCoordinateNotice('Registry coordinates saved.')
    clearSelection()
  }

  useEffect(() => {
    setPortalReady(true)
  }, [])


  useEffect(() => {
    let ticking = false
    const scrollThreshold = 44

    function handleScroll() {
      if (ticking) return

      ticking = true

      window.requestAnimationFrame(() => {
        const nextScrolled = window.scrollY > scrollThreshold

        setIsMapScrolled((current) =>
          current === nextScrolled ? current : nextScrolled,
        )

        ticking = false
      })
    }

    handleScroll()

    window.addEventListener('scroll', handleScroll, { passive: true })

    return () => {
      window.removeEventListener('scroll', handleScroll)
    }
  }, [])

  async function loadInspectionGps() {
    const cacheKey = 'pms10:map-update-gps-cache:v1'

    try {
      const cached = window.localStorage.getItem(cacheKey)
      if (cached && updateMap.size === 0) {
        const parsed = JSON.parse(cached) as ProjectUpdateRecord[]
        const cachedMap = new Map<string, ProjectUpdateRecord[]>()

        if (Array.isArray(parsed)) {
          parsed.forEach((update) => {
            if (!update.project_id) return
            const rows = cachedMap.get(update.project_id) || []
            rows.push(update)
            cachedMap.set(update.project_id, rows)
          })
          setUpdateMap(cachedMap)
        }
      }
    } catch (error) {
      console.warn('Unable to read cached map GPS records.', error)
    }

    if (!navigator.onLine) return

    try {
      setGpsErrorMessage('')
      // The Data API may cap a response below a requested limit. Page the
      // inspection GPS records because linked projects no longer copy them
      // into the masterlist as a fallback.
      const rows: ProjectUpdateRecord[] = []
      const pageSize = 500
      for (let start = 0; ; start += pageSize) {
        const { data, error } = await supabase
          .from('project_updates')
          .select('id, project_id, inspection_date, inspection_latitude, inspection_longitude, created_at')
          .not('inspection_latitude', 'is', null)
          .not('inspection_longitude', 'is', null)
          .order('created_at', { ascending: false, nullsFirst: false })
          .order('id', { ascending: false })
          .range(start, start + pageSize - 1)
        if (error) throw error
        const page = (data || []) as ProjectUpdateRecord[]
        rows.push(...page)
        if (page.length < pageSize) break
      }
      const nextMap = new Map<string, ProjectUpdateRecord[]>()

      rows.forEach((update) => {
        if (!update.project_id) return
        const current = nextMap.get(update.project_id) || []
        current.push(update)
        nextMap.set(update.project_id, current)
      })

      setUpdateMap(nextMap)
      window.localStorage.setItem(cacheKey, JSON.stringify(rows))
    } catch (error: any) {
      console.warn('Unable to refresh inspection GPS records.', error)
      setGpsErrorMessage(updateMap.size > 0 ? '' : (error?.message || 'Inspection GPS refresh failed.'))
    }
  }

  async function loadProjects() {
    await refreshProjects()
    void loadInspectionGps()
  }

  useEffect(() => {
    void loadInspectionGps()
    // Inspection GPS enriches cached project coordinates in the background.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!isDesktopViewport) return
    writePageView<number>('map:desktop-panel-width', desktopPanelWidth)
  }, [desktopPanelWidth, isDesktopViewport])

  const projects = useMemo(() => {
    const mappedProjects = sharedProjects.map((project) =>
      buildMapProject(project, updateMap.get(project.id) || []),
    )

    return filterProjectsByAor(mappedProjects, auth)
  }, [auth, sharedProjects, updateMap])

  const gpsReviews = useMemo(() => new Map<string, GisGpsReview>(
    isDesktopViewport
      ? projects.map(project => [project.id, reviewGisGps(project, updateMap.get(project.id) || [])])
      : [],
  ), [isDesktopViewport, projects, updateMap])

  function matchesDesktopGpsFilter(project: MapProject): boolean {
    if (!isDesktopViewport || gpsFilter === 'all') return true
    const review = gpsReviews.get(project.id)
    if (gpsFilter === 'mapped') return project.displayLatitude !== null && project.displayLongitude !== null
    if (gpsFilter === 'missing') return !review?.projectCoords && !review?.inspectionCoords
    if (gpsFilter === 'review') return Boolean(review?.needsReview)
    if (gpsFilter === 'inspection') return Boolean(review?.inspectionCoords)
    if (gpsFilter === 'registry') return Boolean(review?.projectCoords)
    return true
  }

  function clearFilters() {
    setSearchTerm('')
    setProvinceFilter('All')
    setMunicipalityFilter('All')
    setFundingYearFilters([])
    setProgramFilters([])
    setStatusFilter('All')
    setRiskFilter('All')
    if (isDesktopViewport) setGpsFilter('all')
  }

  const filterOptions = useMemo(() => {
    const provinces = new Set<string>()
    const municipalities = new Set<string>()
    const fundingYears = new Set<string>()
    const programs = new Set<string>()
    const statuses = new Set<string>()
    const risks = new Set<string>()

    projects.forEach((project) => {
      const provinceOrHuc = getCanonicalProjectProvinceOrHuc(
        project.province,
        project.municipality,
      )
      const municipalityOrLgu = getCanonicalProjectLgu(
        project.province,
        project.municipality,
      )

      if (provinceOrHuc) provinces.add(provinceOrHuc)
      if (
        municipalityOrLgu &&
        (provinceFilter === 'All' || provinceOrHuc === provinceFilter)
      ) {
        municipalities.add(municipalityOrLgu)
      }

      const fundingYear = formatFundingYear(project.funding_year)
      if (fundingYear) fundingYears.add(fundingYear)

      const program = getProjectFundingProgram(project)
      if (program) programs.add(program)

      if (normalizeText(project.status)) statuses.add(normalizeText(project.status))

      risks.add(getComputedRiskLevel(project))
    })

    return {
      provinces: ['All', ...Array.from(provinces).sort()],
      municipalities: ['All', ...Array.from(municipalities).sort()],
      fundingYears: Array.from(fundingYears).sort(),
      programs: buildProgramFilterOptions(programs, false),
      statuses: ['All', ...Array.from(statuses).sort()],
      risks: ['All', ...Array.from(risks).sort()],
    }
  }, [projects, provinceFilter])

  const selectedProject = useMemo(() => {
    if (!selectedProjectId) return null
    return projects.find((project) => project.id === selectedProjectId) || null
  }, [projects, selectedProjectId])

  const filteredProjects = useMemo(() => {
    if (selectedProjectMode) {
      return selectedProject ? [selectedProject] : []
    }

    const query = searchTerm.trim().toLowerCase()

    return projects.filter((project) => {
      const projectFundingYear = formatFundingYear(project.funding_year)

      const searchable = [
        project.project_name,
        project.description,
        project.project_type,
        projectFundingYear,
        project.funding_source,
        getProjectFundingProgram(project),
        project.implementing_office,
        project.contractor,
        project.barangay,
        project.municipality,
        project.province,
        project.status,
        getComputedRiskLevel(project),
      ]
        .map((value) => normalizeText(value).toLowerCase())
        .join(' ')

      const matchesSearch = !query || searchable.includes(query)
      const matchesProvince =
        provinceFilter === 'All' ||
        getCanonicalProjectProvinceOrHuc(
          project.province,
          project.municipality,
        ) === provinceFilter
      const matchesMunicipality =
        municipalityFilter === 'All' ||
        getCanonicalProjectLgu(project.province, project.municipality) ===
          municipalityFilter
      const matchesFundingYear = matchesMultiFilter(
        projectFundingYear,
        fundingYearFilters,
      )
      const matchesProgram = matchesMultiFilter(
        getProjectFundingProgram(project),
        programFilters,
      )
      const matchesStatus =
        statusFilter === 'All' || normalizeText(project.status) === statusFilter
      const matchesRisk =
        riskFilter === 'All' || getComputedRiskLevel(project) === riskFilter
      const matchesGps = matchesDesktopGpsFilter(project)

      return (
        matchesSearch &&
        matchesProvince &&
        matchesMunicipality &&
        matchesFundingYear &&
        matchesProgram &&
        matchesStatus &&
        matchesRisk &&
        matchesGps
      )
    })
  }, [
    projects,
    selectedProject,
    selectedProjectMode,
    searchTerm,
    provinceFilter,
    municipalityFilter,
    fundingYearFilters,
    programFilters,
    statusFilter,
    riskFilter,
    gpsFilter,
    gpsReviews,
    isDesktopViewport,
  ])

  const displayedProjects = useMemo(() => {
    return filteredProjects.filter(
      (project) => project.displayLatitude !== null && project.displayLongitude !== null,
    )
  }, [filteredProjects])

  // The route can retain selected authorized projects when the user changes
  // display filters. Only records with a usable mapped coordinate are planned.
  const routeStops = useMemo<InspectionRouteStop[]>(() => routeStopIds.flatMap(id => {
    const project = projects.find(item => item.id === id)
    if (!project || project.displayLatitude === null || project.displayLongitude === null) return []
    return [{
      id: project.id,
      title: project.project_name || 'Untitled Project',
      area: getCanonicalProjectProvinceOrHuc(project.province, project.municipality) || project.province || '',
      lgu: getCanonicalProjectLgu(project.province, project.municipality) || project.municipality || '',
      latitude: project.displayLatitude,
      longitude: project.displayLongitude,
      gpsSource: project.coordinateSource === 'update' ? 'Field inspection GPS' : 'Project registry GPS',
    }]
  }), [projects, routeStopIds])

  const routeCoordinates = useMemo<[number, number][]>(() =>
    routeStops.map(stop => [stop.latitude, stop.longitude]), [routeStops])

  useEffect(() => {
    if (loading) return
    const allowedIds = new Set(projects.filter(item =>
      item.displayLatitude !== null && item.displayLongitude !== null).map(item => item.id))
    setRouteStopIds(current => current.every(id => allowedIds.has(id))
      ? current : current.filter(id => allowedIds.has(id)))
  }, [projects, loading])

  function toggleRouteStop(id: string) {
    const project = projects.find(item => item.id === id)
    if (!project || project.displayLatitude === null || project.displayLongitude === null) return
    setRouteStopIds(current => current.includes(id) ? current.filter(item => item !== id)
      : current.length >= MAX_INSPECTION_STOPS ? current : [...current, id])
  }

  function moveRouteStop(id: string, direction: -1 | 1) {
    setRouteStopIds(current => {
      const index = current.indexOf(id)
      const next = index + direction
      if (index < 0 || next < 0 || next >= current.length) return current
      const changed = [...current]
      ;[changed[index], changed[next]] = [changed[next], changed[index]]
      return changed
    })
  }

  const coordinateIssueProjects = useMemo(() => {
    return filteredProjects.filter(
      (project) => project.displayLatitude === null || project.displayLongitude === null,
    )
  }, [filteredProjects])

  const desktopRows = useMemo<GisDesktopRow[]>(() => isDesktopViewport ? filteredProjects.map(project => {
    const gps = gpsReviews.get(project.id) || reviewGisGps(project, updateMap.get(project.id) || [])
    return {
      id: project.id,
      title: project.project_name || 'Untitled Project',
      code: String(project.subaybayan_project_code || ''),
      area: getCanonicalProjectProvinceOrHuc(project.province, project.municipality) || project.province || 'Unassigned',
      lgu: getCanonicalProjectLgu(project.province, project.municipality) || project.municipality || 'Unknown LGU',
      barangay: project.barangay || '',
      year: formatFundingYear(project.funding_year),
      program: getProjectFundingProgram(project),
      status: project.status || 'Unspecified',
      risk: getComputedRiskLevel(project),
      cost: formatPhpFull(project.budget),
      latitude: project.displayLatitude,
      longitude: project.displayLongitude,
      locationSource: project.coordinateLabel,
      canUpdate: canUpdateProjectByAor(project, auth),
      canEditCoordinates: canEditRegistryCoordinates(project, auth),
      gps,
      alerts: getGisMonitoringAlerts(project),
    }
  }) : [], [filteredProjects, gpsReviews, updateMap, auth, isDesktopViewport])


  const hasActiveFilters =
    !selectedProjectMode &&
    (searchTerm.trim() !== '' ||
    provinceFilter !== 'All' ||
    municipalityFilter !== 'All' ||
    fundingYearFilters.length > 0 ||
    programFilters.length > 0 ||
    statusFilter !== 'All' ||
    riskFilter !== 'All' ||
    (isDesktopViewport && gpsFilter !== 'all'))

  const activeMapFilterCount = [
    searchTerm.trim(),
    provinceFilter !== 'All' ? provinceFilter : '',
    municipalityFilter !== 'All' ? municipalityFilter : '',
    fundingYearFilters.length ? 'years' : '',
    programFilters.length ? 'programs' : '',
    statusFilter !== 'All' ? statusFilter : '',
    riskFilter !== 'All' ? riskFilter : '',
    isDesktopViewport && gpsFilter !== 'all' ? gpsFilter : '',
  ].filter(Boolean).length

  const desktopMarkers = isDesktopViewport
    ? displayedProjects.map(project => {
      const variance = getTargetPhysicalInfo(project)
      const selected = selectedPopupProjectId === project.id
      const color = getProjectMarkerColor(project)
      return <Marker
        key={project.id}
        position={[project.displayLatitude as number, project.displayLongitude as number]}
        icon={L.divIcon({
          className: `pm-gis-pin${selected ? ' is-selected' : ''}`,
          html: `<span style="--pm-gis-pin-color:${color}"></span>`,
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        })}
        ref={marker => {
          if (marker) desktopMarkerRefs.current.set(project.id, marker)
          else desktopMarkerRefs.current.delete(project.id)
        }}
        eventHandlers={{
          click: () => setSelectedPopupProjectId(project.id),
          popupopen: () => setSelectedPopupProjectId(project.id),
          popupclose: () => setSelectedPopupProjectId(current => current === project.id ? '' : current),
        }}
      >
        <Popup className="pm-map-project-popup pm-gis-desktop-project-popup" minWidth={185} maxWidth={282} maxHeight={275}>
          <div className="pm-gis-popup-card">
            <header className="pm-gis-popup-heading">
              <h3>{project.project_name || 'Untitled Project'}</h3>
              <p>{getProjectLocation(project)}</p>
            </header>
            <div className="pm-gis-popup-chips">
              <span className={getStatusClass(project.status)}>{project.status || 'No Status'}</span>
              <span className={getRiskClass(getComputedRiskLevel(project))}>{gisRiskLabel(getComputedRiskLevel(project))}</span>
            </div>
            <dl className="pm-gis-popup-facts">
              <div><dt>Program</dt><dd>{getFundingLabel(project)}</dd></div>
              <div><dt>Project cost</dt><dd>{formatPhpFull(project.budget)}</dd></div>
              <div><dt>Variance</dt><dd className={`pm-map-variance ${variance.className}`}>{variance.compactLabel}</dd></div>
              <div><dt>Map GPS</dt><dd>{project.coordinateLabel}</dd></div>
            </dl>
            <footer className="pm-gis-popup-actions">
              <Link to={`/projects/${encodeURIComponent(project.id)}`}>View details</Link>
              {canEditRegistryCoordinates(project, auth) && <button type="button" onClick={() => openCoordinateEditor(project)}>Edit coordinates</button>}
            </footer>
          </div>
        </Popup>
      </Marker>
    })
    : null

  const mapFabs = (
    <div className="pm-map-floating-actions" aria-label="GIS map actions">
      {(selectedPopupProjectId || selectedProjectMode) && (
        <button type="button" className="pm-map-fab pm-map-fab-clear" aria-label="Clear project selection" title="Clear selection" onClick={clearSelection}>
          <span aria-hidden="true">×</span>
        </button>
      )}
      {selectedProjectMode && (
        <button
          type="button"
          className="pm-map-fab pm-map-fab-back"
          onClick={() => navigate(`/projects/${selectedProjectId}`)}
          aria-label="Back to project details"
          title="Back to Project Details"
        >
          <BackIcon />
        </button>
      )}

      <button
        type="button"
        className="pm-map-fab pm-map-fab-fullscreen"
        onClick={() => setIsMapFullscreen((current) => !current)}
        aria-label={isMapFullscreen ? 'Exit fullscreen map' : 'Open fullscreen map'}
        title={isMapFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
      >
        {isMapFullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
      </button>

      <button
        type="button"
        className={`pm-map-fab pm-map-fab-satellite ${mapLayer === 'satellite' ? 'is-active' : ''}`}
        onClick={() => setMapLayer((current) => (current === 'satellite' ? 'street' : 'satellite'))}
        aria-label={mapLayer === 'satellite' ? 'Switch to street map' : 'Switch to satellite view'}
        title={mapLayer === 'satellite' ? 'Street Map' : 'Satellite View'}
      >
        {mapLayer === 'satellite' ? <StreetMapIcon /> : <SatelliteIcon />}
      </button>

      <button
        type="button"
        className="pm-map-fab pm-map-fab-refocus"
        onClick={() => setFocusSignal((current) => current + 1)}
        aria-label="Refocus map"
        title="Refocus map"
      >
        <RefocusIcon />
      </button>

      <button
        type="button"
        className="pm-map-fab pm-map-fab-refresh"
        onClick={loadProjects}
        disabled={refreshing}
        aria-label="Refresh GIS map"
        title="Refresh"
      >
        <RefreshIcon />
      </button>
    </div>
  )


  const mobileMapActionMenu = !isDesktopViewport ? (
    <ActionMenu
      ariaLabel="GIS map actions"
      launcherLabel="GIS map actions"
      className="pm-map-collapsible-action-menu"
      items={[
        {
          id: 'back-to-project',
          label: 'Back to Project',
          icon: <BackIcon />,
          tone: 'neutral',
          hidden: !selectedProjectMode,
          onSelect: () => navigate(`/projects/${selectedProjectId}`),
        },
        {
          id: 'clear-selection',
          label: 'Clear Selection',
          icon: <span aria-hidden="true">×</span>,
          tone: 'neutral',
          hidden: !selectedPopupProjectId && !selectedProjectMode,
          onSelect: clearSelection,
        },
        {
          id: 'fullscreen',
          label: isMapFullscreen ? 'Exit Fullscreen' : 'Fullscreen',
          icon: isMapFullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />,
          tone: 'primary',
          onSelect: () => setIsMapFullscreen((current) => !current),
        },
        {
          id: 'map-layer',
          label: mapLayer === 'satellite' ? 'Street Map' : 'Satellite View',
          icon: mapLayer === 'satellite' ? <StreetMapIcon /> : <SatelliteIcon />,
          tone: 'primary',
          onSelect: () =>
            setMapLayer((current) => (current === 'satellite' ? 'street' : 'satellite')),
        },
        {
          id: 'refocus',
          label: 'Refocus Map',
          icon: <RefocusIcon />,
          tone: 'primary',
          onSelect: () => setFocusSignal((current) => current + 1),
        },
        {
          id: 'refresh',
          label: refreshing ? 'Refreshing…' : 'Refresh Map',
          icon: <RefreshIcon />,
          tone: 'accent',
          disabled: refreshing,
          onSelect: () => void loadProjects(),
        },
      ]}
    />
  ) : null

  const mapFilterPanel = selectedProjectMode ? (
    <section className="pm-map-selected-card">
      <div>
        <span>Selected Project Map</span>
        <strong>{selectedProject?.project_name || 'Selected project not found'}</strong>
        <p>{selectedProject ? getProjectLocation(selectedProject) : 'The selected project may have been deleted, is not available, or is outside your assigned AOR.'}</p>
      </div>

      <button type="button" onClick={clearSelection}>
        Show All GIS Records
      </button>
    </section>
  ) : (
    <section
      className={`pm-map-filter-card pm-unified-filter-panel ${
        showFilters ? 'is-open' : ''
      } ${hasActiveFilters ? 'has-active-filters' : ''}`}
      aria-label="GIS Map filters"
    >
      <div className="pm-unified-filter-bar">
        <div className="pm-unified-filter-summary">
          <span className="pm-unified-filter-icon" aria-hidden="true">
            <FilterIcon />
          </span>

          <div className="pm-unified-filter-text">
            <p>Map filters</p>
            <strong>
              {[
                searchTerm.trim() ? `Search: ${searchTerm.trim()}` : '',
                programFilters.length
                  ? `Programs: ${programFilters.join(', ')}`
                  : '',
                fundingYearFilters.length
                  ? `Funding Years: ${fundingYearFilters.join(', ')}`
                  : '',
                provinceFilter !== 'All' ? provinceFilter : '',
                municipalityFilter !== 'All' ? municipalityFilter : '',
                statusFilter !== 'All' ? statusFilter : '',
                riskFilter !== 'All' ? riskFilter : '',
              ]
                .filter(Boolean)
                .join(' · ') || 'All mapped projects'}
            </strong>
          </div>
        </div>

        <div className="pm-unified-filter-actions">
          <span>
            {displayedProjects.length} / {filteredProjects.length}
          </span>

          <button
            type="button"
            className="pm-unified-filter-toggle"
            onClick={() => setShowFilters((current) => !current)}
            aria-expanded={showFilters}
            aria-controls={isDesktopViewport ? "gis-map-filter-fields" : undefined}
          >
            {showFilters ? 'Hide' : 'Filter'}
          </button>
        </div>
      </div>

      <AnimatedFilterBody id={isDesktopViewport ? "gis-map-filter-fields" : undefined} className="pm-unified-filter-body" open={showFilters} variant="map" desktop={isDesktopViewport}>
        <label className="pm-unified-search-field">
          <SearchIcon />
          <input
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Search project, LGU, FY, program..."
            aria-label="Search mapped projects"
          />
        </label>

        <div className="pm-map-filter-grid pm-unified-filter-grid">
          <SingleSelectFilter
            label="Province/HUC"
            value={provinceFilter}
            options={filterOptions.provinces.map((province) => ({
              value: province,
              label:
                province === 'All'
                  ? 'All Provinces/HUCs'
                  : province,
            }))}
            onChange={(value) => {
              setProvinceFilter(value)
              setMunicipalityFilter('All')
            }}
          />

          <SingleSelectFilter
            label="Municipality / LGU"
            value={municipalityFilter}
            options={filterOptions.municipalities.map((municipality) => ({
              value: municipality,
              label: municipality === 'All' ? 'All LGUs' : municipality,
            }))}
            onChange={setMunicipalityFilter}
          />

          <MultiSelectFilter
            label="Funding Year"
            options={filterOptions.fundingYears}
            values={fundingYearFilters}
            onChange={setFundingYearFilters}
            allLabel="All Funding Years"
          />

          <MultiSelectFilter
            label="Program"
            options={filterOptions.programs}
            values={programFilters}
            onChange={setProgramFilters}
            allLabel="All Programs"
          />

          <SingleSelectFilter
            label="Status"
            value={statusFilter}
            options={filterOptions.statuses.map((status) => ({
              value: status,
              label: status,
            }))}
            onChange={setStatusFilter}
          />

          <SingleSelectFilter
            label="Risk"
            value={riskFilter}
            options={filterOptions.risks.map((risk) => ({
              value: risk,
              label: risk,
            }))}
            onChange={setRiskFilter}
          />

          {activeMapFilterCount > 0 && (
            <button
              type="button"
              className="pm-map-clear-button pm-unified-clear"
              onClick={clearFilters}
            >
              Clear Filters
            </button>
          )}
        </div>
      </AnimatedFilterBody>
    </section>
  )

  return (
    <>
      <main
        className={`pm-map-page ${isMapScrolled ? 'is-map-scrolled' : ''} ${isDesktopViewport ? 'pm-gis-enhanced-desktop' : ''}`}
        style={isDesktopViewport ? { ['--pm-map-desktop-panel-w' as string]: `${desktopPanelWidth}px` } : undefined}
      >
        {!isDesktopViewport && (
          <section className="pm-map-hero">
            <div>
              <p className="pm-map-eyebrow">{selectedProjectMode ? 'Selected GIS View' : 'GIS Mapping'}</p>
              <h1>{selectedProjectMode ? selectedProject?.project_name || 'Selected Project Map' : 'Project GIS Map'}</h1>
              <p>
                {selectedProjectMode
                  ? 'Focused map view for the selected project record.'
                  : 'View mapped infrastructure projects using the latest project or inspection GPS coordinates.'}
              </p>
            </div>
          </section>
        )}

        {(sharedProjectError || gpsErrorMessage) && sharedProjects.length === 0 && (
          <div className="pm-map-alert pm-map-alert-error">
            {sharedProjectError || gpsErrorMessage}
          </div>
        )}

        <section className="pm-map-summary-grid">
          <div className="pm-map-summary-card">
            <span>{selectedProjectMode ? 'Selected Project' : 'Total Projects'}</span>
            <strong>{selectedProjectMode ? (selectedProject ? 1 : 0) : projects.length}</strong>
          </div>

          <div className="pm-map-summary-card">
            <span>Displayed</span>
            <strong>{displayedProjects.length}</strong>
          </div>
        </section>

        {!isDesktopViewport && mapFilterPanel}

        <section className="pm-map-workspace">
          <div className="pm-map-card pm-map-main-card">
            <div className="pm-map-card-header">
              <div>
                <p>GIS View</p>
                <h2>{selectedProjectMode ? 'Selected Project' : 'Displayed Projects'}</h2>
              </div>

              <span>
                {displayedProjects.length} of {filteredProjects.length} mapped
              </span>
            </div>

            <div className="pm-map-legend">
              <span>
                <i className="pm-legend-dot pm-legend-neutral" />
                No Risk
              </span>
              <span>
                <i className="pm-legend-dot pm-legend-low" />
                Low Risk
              </span>
              <span>
                <i className="pm-legend-dot pm-legend-moderate" />
                Moderate Risk
              </span>
              <span>
                <i className="pm-legend-dot pm-legend-high" />
                High Risk
              </span>
            </div>

            {isDesktopViewport && !isMapFullscreen ? mapFabs : null}

            <div className={`pm-map-shell ${isMapFullscreen ? 'is-map-fullscreen' : ''}`}>
              <div className="pm-map-mobile-floating-summary" aria-hidden="true">
                <div className="pm-map-mobile-floating-heading">
                  <span>GIS View</span>
                  <strong>{selectedProjectMode ? 'Selected Project' : 'Displayed Projects'}</strong>
                  <em>{displayedProjects.length}/{filteredProjects.length}</em>
                </div>

                <div className="pm-map-mobile-floating-legend">
                  <span>
                    <i className="pm-legend-dot pm-legend-neutral" />
                    No Risk
                  </span>
                  <span>
                    <i className="pm-legend-dot pm-legend-low" />
                    Low
                  </span>
                  <span>
                    <i className="pm-legend-dot pm-legend-moderate" />
                    Moderate
                  </span>
                  <span>
                    <i className="pm-legend-dot pm-legend-high" />
                    High
                  </span>
                </div>
              </div>

              <MapContainer
                  center={MINDANAO_CENTER}
                  zoom={DEFAULT_ZOOM}
                  scrollWheelZoom
                  className="pm-leaflet-map"
                  zoomControl
                  closePopupOnClick={false}
                >
                  {isDesktopViewport && mapLayer === 'terrain' ? (
                    <TileLayer
                      key="terrain"
                      attribution="Tiles &copy; Esri — Sources: Esri, HERE, Garmin, USGS, Intermap, and contributors"
                      url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"
                      maxZoom={18}
                    />
                  ) : mapLayer === 'satellite' ? (
                    <TileLayer
                      key="satellite"
                      attribution="Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community"
                      url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                      maxZoom={19}
                    />
                  ) : (
                    <TileLayer
                      key="street"
                      attribution="&copy; OpenStreetMap contributors"
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                      detectRetina
                      maxZoom={19}
                    />
                  )}

                  <MapResizeWatcher
                    trigger={`${displayedProjects.length}-${searchTerm}-${showFilters}-${isMapFullscreen}-${mapLayer}-${desktopPanelWidth}`}
                  />

                  <PersistMapViewport remembered={rememberedViewport} />
                  <CloseDeselectedPopup selectedId={selectedPopupProjectId} />

                  <FitMapToMarkers
                    projects={displayedProjects}
                    focusSignal={focusSignal}
                    filterKey={`${selectedProjectId}-${searchTerm}-${provinceFilter}-${municipalityFilter}-${fundingYearFilters.join(',')}-${programFilters.join(',')}-${statusFilter}-${riskFilter}-${isDesktopViewport ? gpsFilter : ''}`}
                    preserveInitialView={Boolean(rememberedViewport) && !selectedProjectMode}
                  />

                  {isDesktopViewport && routePlannerOpen && (
                    <FocusInspectionRoute coordinates={routeCoordinates} token={routeFitToken} />
                  )}

                  {isDesktopViewport && (
                    <FocusSelectedDesktopGisProject
                      project={displayedProjects.find(p => p.id === selectedPopupProjectId) || null}
                      token={mapFocusToken}
                      markerRefs={desktopMarkerRefs}
                      clusterRef={desktopClusterRef}
                    />
                  )}

                  {isDesktopViewport && routePlannerOpen && routeCoordinates.length >= 2 && (
                    <Polyline
                      positions={routeCoordinates}
                      pathOptions={{ color: '#cf8b29', weight: 4, opacity: .9, dashArray: '7 6' }}
                    />
                  )}

                  {isDesktopViewport && routePlannerOpen && routeStops.map((stop, index) => (
                    <Marker key={`route-stop-${stop.id}`}
                      position={[stop.latitude, stop.longitude]}
                      zIndexOffset={1000}
                      icon={L.divIcon({
                        className: 'pm-inspection-route-map-marker',
                        html: `<span>${index + 1}</span>`,
                        iconSize: [29, 29],
                        iconAnchor: [14, 14],
                      })}
                    >
                      <Popup>
                        <strong>Stop {index + 1}: {stop.title}</strong>
                        <p>{stop.lgu}{stop.area && stop.area !== stop.lgu ? ` · ${stop.area}` : ''}</p>
                        <small>Inspection itinerary: direct-line sequence only</small>
                      </Popup>
                    </Marker>
                  ))}

                  {isDesktopViewport ? (
                    <>
                      {showClusters ? (
                        <MarkerClusterGroup
                          ref={(value: any) => { desktopClusterRef.current = value }}
                          chunkedLoading
                          maxClusterRadius={42}
                          disableClusteringAtZoom={16}
                          showCoverageOnHover={false}
                          spiderfyOnMaxZoom
                          iconCreateFunction={desktopClusterIcon}
                        >
                          {desktopMarkers}
                        </MarkerClusterGroup>
                      ) : desktopMarkers}
                      {showInspectionLayer && displayedProjects.map(project => {
                        const gps = gpsReviews.get(project.id)
                        if (!gps?.inspectionCoords) return null
                        return <CircleMarker
                          key={`inspection-${project.id}`}
                          center={gps.inspectionCoords}
                          radius={9}
                          pathOptions={{
                            color:'#1a70bc',
                            weight:2,
                            opacity:.86,
                            fillOpacity:.1,
                            fillColor:'#5eb7ff',
                          }}
                        >
                          <Popup>
                            <strong>Actual Field GPS</strong>
                            <p>{project.project_name || 'Untitled Project'}</p>
                            <small>{gps.inspectionAt?.slice(0,10) || 'Inspection date unavailable'} · Coordinates remain unchanged</small>
                          </Popup>
                        </CircleMarker>
                      })}
                    </>
                  ) : (
                    <>
                  {displayedProjects.map((project) => {
                    const varianceInfo = getTargetPhysicalInfo(project)

                    return (
                      <CircleMarker
                        key={project.id}
                        center={[
                          project.displayLatitude as number,
                          project.displayLongitude as number,
                        ]}
                        radius={5}
                        pathOptions={{
                          color: '#ffffff',
                          fillColor: getProjectMarkerColor(project),
                          fillOpacity: 1,
                          opacity: 1,
                          weight: 3,
                        }}
                      
                        bubblingMouseEvents={false}
                        eventHandlers={{
                          click: (event) => {
                            setSelectedPopupProjectId(project.id)
                            pms10CenterPressedMapMarker(event)
                          },
                          popupopen: (event) => {
                            setSelectedPopupProjectId(project.id)
                            pms10CenterPressedMapMarker(event)
                          },
                          popupclose: () => {
                            setSelectedPopupProjectId((current) =>
                              current === project.id ? '' : current,
                            )
                          },
                        }}>
                        <Popup
                          className="pm-map-project-popup"
                          minWidth={220}
                          maxWidth={260}
                          autoPan={false}
                          keepInView={false}
                          closeButton
                          autoClose={true}
                          offset={[0, -1]}
                        >
                          <div className="pm-map-popup">
                            <h3>{project.project_name || 'Untitled Project'}</h3>
                            <p>{getProjectLocation(project)}</p>

                            <div className="pm-map-popup-badges">
                              <span className={getStatusClass(project.status)}>
                                {project.status || 'No Status'}
                              </span>

                              <span className={getRiskClass(getComputedRiskLevel(project))}>
                                {getComputedRiskLevel(project)}
                              </span>
                            </div>

                            <dl>
                              <div>
                                <dt>Program</dt>
                                <dd>{getFundingLabel(project)}</dd>
                              </div>

                              <div>
                                <dt>Project Cost</dt>
                                <dd>{formatPhpFull(project.budget)}</dd>
                              </div>

                              <div>
                                <dt>Physical</dt>
                                <dd>{formatPercent(project.physical_accomplishment)}</dd>
                              </div>

                              <div>
                                <dt>Financial</dt>
                                <dd>{formatPercent(project.financial_accomplishment)}</dd>
                              </div>

                              <div>
                                <dt>Variance</dt>
                                <dd className={`pm-map-variance ${varianceInfo.className}`}>
                                  {varianceInfo.compactLabel}
                                </dd>
                              </div>

                              <div>
                                <dt>As of</dt>
                                <dd>{varianceInfo.asOfLabel.replace('As of ', '')}</dd>
                              </div>
                            </dl>

                            <Link to={`/projects/${project.id}`}>View Details</Link>
                            {canEditRegistryCoordinates(project, auth) && <button type="button" className="pm-gis-popup-edit" onClick={() => openCoordinateEditor(project)}>Edit coordinates</button>}
                          </div>
                        </Popup>
                      </CircleMarker>
                    )
                  })}
                    </>
                  )}
                </MapContainer>
            </div>
          </div>

          {isDesktopViewport && !isMapFullscreen && (
            <div
              className="pm-gis-resize-grip"
              role="separator"
              aria-label="Resize GIS project panel"
              aria-orientation="vertical"
              aria-valuemin={290}
              aria-valuemax={520}
              aria-valuenow={desktopPanelWidth}
              tabIndex={0}
              onKeyDown={event => {
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                event.preventDefault()
                setDesktopPanelWidth(width => Math.max(290, Math.min(520, width + (event.key === 'ArrowLeft' ? 22 : -22))))
              }}
              onPointerDown={event => {
                if (event.button !== 0) return
                event.preventDefault()
                const handle = event.currentTarget
                handle.setPointerCapture(event.pointerId)
                const startX = event.clientX
                const originalWidth = desktopPanelWidth
                const onPointerMove = (moveEvent: PointerEvent) =>
                  setDesktopPanelWidth(Math.max(290, Math.min(520, originalWidth + startX - moveEvent.clientX)))
                const onPointerEnd = () => {
                  handle.removeEventListener('pointermove', onPointerMove)
                  handle.removeEventListener('pointerup', onPointerEnd)
                  handle.removeEventListener('pointercancel', onPointerEnd)
                }
                handle.addEventListener('pointermove', onPointerMove)
                handle.addEventListener('pointerup', onPointerEnd, { once: true })
                handle.addEventListener('pointercancel', onPointerEnd, { once: true })
              }}
            />
          )}

          <aside className="pm-map-side-panel">
            {isDesktopViewport && (
              <div className="pm-gis-side-controls">
                {mapFilterPanel}
                <GisDesktopToolbar
                  mapLayer={mapLayer}
                  onLayer={setMapLayer}
                  gpsFilter={gpsFilter}
                  onGpsFilter={setGpsFilter}
                  showInspectionMarkers={showInspectionLayer}
                  onInspectionMarkers={setShowInspectionLayer}
                  showClusters={showClusters}
                  onClusters={setShowClusters}
                  routeOpen={routePlannerOpen}
                  routeCount={routeStops.length}
                  onRouteToggle={() => setRoutePlannerOpen(value => !value)}
                />
              </div>
            )}
            {isDesktopViewport && <GisDesktopSidebar
              rows={desktopRows}
              selectedId={selectedPopupProjectId}
              canClearSelection={Boolean(selectedPopupProjectId || selectedProjectMode)}
              onClearSelection={clearSelection}
              onEditCoordinates={id => {
                const project = projects.find(row => row.id === id)
                if (project) openCoordinateEditor(project)
              }}
              gpsOnly={gpsFilter !== 'all'}
              routeOpen={routePlannerOpen}
              routeStops={routeStops}
              onRouteToggleStop={toggleRouteStop}
              onRouteMove={moveRouteStop}
              onRouteClear={() => setRouteStopIds([])}
              onRouteSuggest={() => setRouteStopIds(suggestVisitOrder(routeStops).map(stop => stop.id))}
              onRouteFit={() => setRouteFitToken(value => value + 1)}
              onRouteClose={() => setRoutePlannerOpen(false)}
              onSelect={id => {
                setSelectedPopupProjectId(id)
                setMapFocusToken(current => current + 1)
              }}
            />}
            <section className="pm-map-list-card">
              <div className="pm-map-card-header">
                <div>
                  <p>{selectedProjectMode ? 'Selected Record' : 'Mapped Records'}</p>
                  <h2>{selectedProjectMode ? 'Selected Project' : 'Displayed Projects'}</h2>
                </div>
              </div>

              <div className="pm-map-project-list">
                {displayedProjects.length === 0 && !loading ? (
                  <div className="pm-map-empty">No projects match the selected filters.</div>
                ) : (
                  displayedProjects.map((project) => {
                    const varianceInfo = getTargetPhysicalInfo(project)

                    return (
                      <article className="pm-map-project-card" key={project.id}>
                        <div>
                          <span>{project.province || 'No Province'}</span>
                          <h3>{project.project_name || 'Untitled Project'}</h3>
                          <p>{getProjectLocation(project)}</p>
                          <p>{getFundingLabel(project)}</p>
                        </div>

                        <div className="pm-map-project-meta">
                          <span className={getStatusClass(project.status)}>
                            {project.status || 'No Status'}
                          </span>

                          <span className={getRiskClass(getComputedRiskLevel(project))}>
                            {getComputedRiskLevel(project)}
                          </span>
                        </div>

                        <dl>
                          <div>
                            <dt>Variance</dt>
                            <dd className={`pm-map-variance ${varianceInfo.className}`}>
                              {varianceInfo.compactLabel}
                            </dd>
                          </div>

                          <div>
                            <dt>As of</dt>
                            <dd>{varianceInfo.asOfLabel.replace('As of ', '')}</dd>
                          </div>

                          <div>
                            <dt>Project Cost</dt>
                            <dd>{formatPhpCompact(project.budget)}</dd>
                          </div>
                        </dl>

                        <div className="pm-map-project-actions">
                          <Link to={`/projects/${project.id}`}>View</Link>
                          {canEditRegistryCoordinates(project, auth) ? <button type="button" className="pm-gis-inline-edit" onClick={() => openCoordinateEditor(project)}>Edit coordinates</button> : canUpdateProjectByAor(project, auth) && (
                            <Link to={`/projects/${project.id}/updates`}>Update GPS</Link>
                          )}
                        </div>
                      </article>
                    )
                  })
                )}
              </div>
            </section>

            <section className="pm-map-review-card">
              <div className="pm-map-card-header">
                <div>
                  <p>Coordinate Check</p>
                  <h2>Needs GPS Review</h2>
                </div>

                <strong>{coordinateIssueProjects.length}</strong>
              </div>

              <div className="pm-map-review-list">
                {coordinateIssueProjects.length === 0 ? (
                  <div className="pm-map-empty">
                    All filtered projects have usable coordinates.
                  </div>
                ) : (
                  coordinateIssueProjects.map((project) => (
                    <article className="pm-map-review-item" key={project.id}>
                      <div>
                        <span>{project.province || 'No Province'}</span>
                        <h3>{project.project_name || 'Untitled Project'}</h3>
                        <p>{project.coordinateIssue || 'GPS needs review.'}</p>
                      </div>

                      <div className="pm-gis-review-actions">
                        <Link to={`/projects/${project.id}`}>Open</Link>
                        {canEditRegistryCoordinates(project, auth) && <button type="button" className="pm-gis-inline-edit" onClick={() => openCoordinateEditor(project)}>Edit coordinates</button>}
                      </div>
                    </article>
                  ))
                )}
              </div>
            </section>
          </aside>
        </section>
      </main>

      {coordinateEditorProject && canEditRegistryCoordinates(coordinateEditorProject, auth) && <GisCoordinateEditor
        key={coordinateEditorProject.id}
        project={coordinateEditorProject}
        onClose={() => setCoordinateEditorProject(null)}
        onSave={saveRegistryCoordinates}
      />}
      {coordinateNotice && <div className="pm-gis-coordinate-toast" role="status">{coordinateNotice}
        <button type="button" onClick={() => setCoordinateNotice('')} aria-label="Dismiss message">×</button>
      </div>}
      {mobileMapActionMenu}

      {portalReady && isDesktopViewport && isMapFullscreen
        ? createPortal(mapFabs, document.body)
        : null}
    </>
  )
}
